#!/usr/bin/env node
// Disposable QA environment for the MuleGraph automation suites.
//
//   node qa-env.mjs run --suite <security|performance|selenium|appium> [--slot N] [--results DIR]
//        [--require neo4j,ml] [--perf-users N] -- <command...>
//   node qa-env.mjs up   --suite <s> [--slot N] ...   (start, print env, wait for Ctrl+C)
//
// Starts, in order: Firebase Auth emulator, a throwaway Postgres database (schema +
// migrations + seed), Neo4j (QA_NEO4J_URI, or a Docker container), the ML service and the
// API, then creates emulator users, runs the command with QA_* variables, and tears it all
// down. It never touches the developer's real database or Neo4j. If a required service
// fails to start, it writes an infrastructure_error result file and exits 3.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import neo4j from 'neo4j-driver';
import { postgresSeedSql, neo4jSeedStatements } from './seed/data.mjs';
import { createUser, clearUsers, standardUsers, perfUser, PROJECT_ID } from './lib/auth.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CI = process.env.GITHUB_ACTIONS === 'true';
const WIN = process.platform === 'win32';
const SURFACE = { security: 'api', performance: 'api', selenium: 'web', appium: 'android' };

// ---------- arguments ----------
const argv = process.argv.slice(2);
const mode = argv[0];
const dd = argv.indexOf('--');
const opts = argv.slice(1, dd === -1 ? undefined : dd);
const command = dd === -1 ? [] : argv.slice(dd + 1);
const opt = (name, def) => {
  const i = opts.indexOf(`--${name}`);
  return i === -1 ? def : opts[i + 1];
};
const suite = opt('suite');
if (!['run', 'up'].includes(mode) || !SURFACE[suite] || (mode === 'run' && !command.length)) {
  console.error('Usage: node qa-env.mjs run --suite <security|performance|selenium|appium> [--slot N] [--results DIR] [--require neo4j,ml] [--perf-users N] -- <command...>');
  process.exit(2);
}
const slot = parseInt(opt('slot', '0'), 10);
const resultsDir = path.resolve(opt('results', path.join(ROOT, 'qa-results', suite)));
const required = new Set(['postgres', 'authEmulator', 'api', ...(opt('require', CI ? 'neo4j,ml' : '') || '').split(',').filter(Boolean)]);
const perfUsers = parseInt(opt('perf-users', '0'), 10);
const logDir = path.join(resultsDir, 'logs');
fs.mkdirSync(logDir, { recursive: true });

const ports = { api: 5100 + slot * 10, ml: 8100 + slot * 10, auth: 9099 + slot * 10, web: 5200 + slot * 10, neo4j: 7700 + slot * 10 };
const startedAt = new Date();
const services = { postgres: false, neo4j: false, authEmulator: false, ml: false, api: false };
const children = [];
let container = null;
const secretsToRedact = [];

const log = (msg) => console.log(`[qa-env ${suite}#${slot}] ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- configuration (never printed) ----------
function readDotEnv(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs.readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^['"]|['"]$/g, '')]),
  );
}
// Locally, reuse only the Postgres connection settings of the dev API (not its database).
const devEnv = CI ? {} : readDotEnv(path.join(ROOT, 'api', '.env'));
const pgConf = {
  host: process.env.QA_PG_HOST || process.env.PG_HOST || devEnv.PG_HOST || 'localhost',
  port: parseInt(process.env.QA_PG_PORT || process.env.PG_PORT || devEnv.PG_PORT || '5432', 10),
  user: process.env.QA_PG_USER || process.env.PG_USER || devEnv.PG_USER || 'postgres',
  password: process.env.QA_PG_PASSWORD || process.env.PG_PASSWORD || devEnv.PG_PASSWORD || 'password',
};
secretsToRedact.push(pgConf.password);
const qaDb = `mulegraph_qa_${suite}_${slot}`;
if ([devEnv.PG_DATABASE, process.env.PG_DATABASE, 'mulegraph'].includes(qaDb)) throw new Error('QA database must not be the real database');

// ---------- local lock: one environment at a time on this machine ----------
const lockFile = path.join(HERE, '.qa-env.lock');
async function acquireLock() {
  if (CI || process.env.QA_NO_LOCK === '1') return;
  const deadline = Date.now() + 60 * 60_000;
  for (;;) {
    try {
      fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, suite, slot, since: new Date().toISOString() }), { flag: 'wx' });
      return;
    } catch {
      const held = JSON.parse(fs.readFileSync(lockFile, 'utf8') || '{}');
      let alive = false;
      try { process.kill(held.pid, 0); alive = true; } catch { /* stale */ }
      if (!alive) { fs.rmSync(lockFile, { force: true }); continue; }
      if (Date.now() > deadline) throw new Error(`QA environment busy (held by ${held.suite}#${held.slot}, pid ${held.pid})`);
      log(`waiting for the local QA lock held by ${held.suite}#${held.slot} (pid ${held.pid})...`);
      await sleep(15_000);
    }
  }
}
const releaseLock = () => {
  try { if (JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid === process.pid) fs.rmSync(lockFile); } catch { /* none */ }
};

// ---------- helpers ----------
function startProcess(name, cmd, args, { cwd, env }) {
  const out = fs.openSync(path.join(logDir, `${name}.log`), 'w');
  const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', out, out], shell: false, detached: !WIN, windowsHide: true });
  child.on('error', (e) => fs.appendFileSync(path.join(logDir, `${name}.log`), `\nspawn error: ${e.message}\n`));
  children.push({ name, child });
  return child;
}
function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch { /* gone */ } } }
}
async function waitFor(name, check, timeoutMs, child) {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) throw new Error(`${name} exited with code ${child.exitCode} during start-up (see logs/${name}.log)`);
    try { if (await check()) return; } catch (e) { lastError = e.message; }
    await sleep(1000);
  }
  throw new Error(`${name} not ready within ${Math.round(timeoutMs / 1000)} s${lastError ? `: ${lastError}` : ''} (see logs/${name}.log)`);
}
const httpOk = (url, pred = () => true) => async () => {
  const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
  return r.ok && pred(await r.json().catch(() => ({})));
};
const pythonExe = () => {
  if (process.env.QA_PYTHON) return process.env.QA_PYTHON;
  const venv = path.join(ROOT, 'ml', 'venv', WIN ? 'Scripts/python.exe' : 'bin/python');
  return fs.existsSync(venv) ? venv : WIN ? 'python' : 'python3';
};
const dockerAvailable = () => spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8' }).status === 0;

// ---------- services ----------
// In the real app a new user waits until an Admin gives them a role. Here new users get one at once:
// investigator of the default organisation, or the role named in their email address ("role-auditor...");
// "role-none..." keeps them waiting. This exists only in the throwaway database.
const GIVE_ROLES = `
CREATE FUNCTION qa_give_role() RETURNS trigger AS $$
DECLARE wanted TEXT := substring(NEW.email from 'role-([a-z_]+)');
BEGIN
  IF wanted IS DISTINCT FROM 'none' THEN
    NEW.role := COALESCE(wanted, 'investigator');
    NEW.org_id := (SELECT id FROM organizations WHERE is_default);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER qa_give_role BEFORE INSERT ON users FOR EACH ROW EXECUTE FUNCTION qa_give_role();`;
async function startPostgres() {
  const admin = new pg.Client({ ...pgConf, database: 'postgres' });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${qaDb}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${qaDb}"`);
  await admin.end();
  const db = new pg.Client({ ...pgConf, database: qaDb });
  await db.connect();
  try {
    const migDir = path.join(ROOT, 'api', 'db', 'migrations');
    const files = ['api/db/schema.sql', ...fs.readdirSync(migDir).sort().map((f) => `api/db/migrations/${f}`)];
    for (const f of files) await db.query(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    await db.query(GIVE_ROLES);
    await db.query(postgresSeedSql());
    await db.query('REFRESH MATERIALIZED VIEW account_risk');
  } finally {
    await db.end();
  }
  services.postgres = true;
  log(`Postgres database ${qaDb} created, migrated and seeded`);
}

async function startNeo4j() {
  let uri = process.env.QA_NEO4J_URI;
  const user = process.env.QA_NEO4J_USER || 'neo4j';
  const password = process.env.QA_NEO4J_PASSWORD || 'qa-neo4j-password';
  if (!uri) {
    if (!dockerAvailable()) throw new Error('no QA_NEO4J_URI and Docker is not running');
    container = `mg-qa-neo4j-${suite}-${slot}`;
    spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
    const r = spawnSync('docker', ['run', '-d', '--rm', '--name', container, '-p', `${ports.neo4j}:7687`,
      '-e', `NEO4J_AUTH=${user}/${password}`, '-e', 'NEO4J_server_memory_heap_max__size=512m', 'neo4j:5.26-community'], { encoding: 'utf8' });
    if (r.status !== 0) { container = null; throw new Error(`docker run neo4j failed: ${r.stderr.trim()}`); }
    uri = `bolt://127.0.0.1:${ports.neo4j}`;
  }
  const devUri = devEnv.NEO4J_URI;
  if (devUri && devUri.replace('localhost', '127.0.0.1') === uri.replace('localhost', '127.0.0.1')) {
    throw new Error('refusing to use the development Neo4j for QA');
  }
  secretsToRedact.push(password);
  const driver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  try {
    await waitFor('neo4j', async () => { await driver.getServerInfo(); return true; }, 180_000);
    const session = driver.session();
    try {
      for (const s of neo4jSeedStatements()) await session.run(s.cypher, s.params);
    } finally { await session.close(); }
  } finally { await driver.close(); }
  services.neo4j = true;
  log(`Neo4j ready at ${uri} and seeded`);
  return { uri, user, password };
}

async function startAuthEmulator() {
  const runDir = path.join(os.tmpdir(), `mg-qa-${suite}-${slot}`);
  fs.mkdirSync(runDir, { recursive: true });
  const config = path.join(runDir, 'firebase.json');
  fs.writeFileSync(config, JSON.stringify({ emulators: { auth: { host: '127.0.0.1', port: ports.auth }, ui: { enabled: false }, singleProjectMode: true } }));
  const cli = path.join(HERE, 'node_modules', 'firebase-tools', 'lib', 'bin', 'firebase.js');
  const child = startProcess('auth-emulator', process.execPath, [cli, 'emulators:start', '--only', 'auth', '--project', PROJECT_ID, '--config', config], {
    cwd: runDir, env: { ...process.env, FIREBASE_CLI_DISABLE_UPDATE_CHECK: 'true', CI: 'true' },
  });
  await waitFor('auth-emulator', httpOk(`http://127.0.0.1:${ports.auth}/`), 120_000, child);
  process.env.QA_AUTH_EMULATOR_HOST = `127.0.0.1:${ports.auth}`;
  services.authEmulator = true;
  log(`Firebase Auth emulator on 127.0.0.1:${ports.auth} (project ${PROJECT_ID})`);
}

async function createUsers() {
  await clearUsers();
  const users = {};
  for (const u of [...standardUsers, ...Array.from({ length: perfUsers }, (_, i) => perfUser(i + 1))]) {
    const created = await createUser(u);
    users[u.key] = { ...u, uid: created.uid };
  }
  log(`created ${Object.keys(users).length} emulator users`);
  return users;
}

async function startMl() {
  const child = startProcess('ml', pythonExe(), ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(ports.ml)], {
    cwd: path.join(ROOT, 'ml'),
    env: { ...process.env, PG_HOST: pgConf.host, PG_PORT: String(pgConf.port), PG_USER: pgConf.user, PG_PASSWORD: pgConf.password, PG_DATABASE: qaDb, PYTHONUNBUFFERED: '1' },
  });
  await waitFor('ml', httpOk(`http://127.0.0.1:${ports.ml}/health`, (h) => h.accounts_scored > 0), 240_000, child);
  services.ml = true;
  log(`ML service on 127.0.0.1:${ports.ml}`);
}

async function startApi(neo) {
  const entry = path.join(ROOT, 'api', 'dist', 'index.js');
  if (!fs.existsSync(entry)) throw new Error('api/dist/index.js missing: run "npm run build" in api/ first');
  const runDir = path.join(os.tmpdir(), `mg-qa-${suite}-${slot}`); // outside api/, so api/.env is never loaded
  const child = startProcess('api', process.execPath, [entry], {
    cwd: runDir,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'test',
      PORT: String(ports.api), WEB_ORIGIN: `http://localhost:${ports.web}`,
      PG_HOST: pgConf.host, PG_PORT: String(pgConf.port), PG_USER: pgConf.user, PG_PASSWORD: pgConf.password, PG_DATABASE: qaDb,
      // Without a QA Neo4j, point at a closed port so the API can never reach a real graph.
      NEO4J_URI: neo ? neo.uri : 'bolt://127.0.0.1:1', NEO4J_USER: neo ? neo.user : 'none', NEO4J_PASSWORD: neo ? neo.password : 'none',
      FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${ports.auth}`, FIREBASE_PROJECT_ID: PROJECT_ID,
      ML_SERVICE_URL: `http://127.0.0.1:${ports.ml}`,
    },
  });
  await waitFor('api', httpOk(`http://127.0.0.1:${ports.api}/api/health`), 120_000, child);
  services.api = true;
  log(`API on http://127.0.0.1:${ports.api}`);
}

// ---------- results on infrastructure failure ----------
function hasResults() {
  // Only files written by this run count: a stale file from an earlier run must not hide an empty run.
  return fs.existsSync(resultsDir) && fs.readdirSync(resultsDir).some((f) => f.endsWith('.results.json')
    && fs.statSync(path.join(resultsDir, f)).mtimeMs >= startedAt.getTime());
}
function writeInfraResult(message) {
  const file = path.join(resultsDir, `${suite}${slot ? `-slot${slot}` : ''}.results.json`);
  const logs = fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => `logs/${f}`) : [];
  fs.writeFileSync(file, JSON.stringify({
    schemaVersion: '1.0', suite, surface: SURFACE[suite], shard: null,
    run: {
      startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(),
      commit: process.env.GITHUB_SHA || gitSha(), ref: process.env.GITHUB_REF || null,
      runner: CI ? 'github-actions' : 'local', runId: process.env.GITHUB_RUN_ID || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ? parseInt(process.env.GITHUB_RUN_ATTEMPT, 10) : null,
      workflow: process.env.GITHUB_WORKFLOW || null,
      githubRunUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
      command: command.join(' ') || 'qa-env up', retriesAllowed: 0,
    },
    outcome: 'infrastructure_error', infrastructureError: message,
    environment: { os: `${os.platform()} ${os.release()}`, node: process.version, services },
    tests: [], metrics: [], artifacts: logs,
  }, null, 2) + '\n');
  log(`wrote infrastructure_error result: ${path.relative(ROOT, file)}`);
}
function gitSha() {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

// ---------- teardown ----------
let tornDown = false;
async function teardown() {
  if (tornDown) return;
  tornDown = true;
  for (const { child } of children.reverse()) killTree(child);
  if (container) spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
  try {
    const admin = new pg.Client({ ...pgConf, database: 'postgres' });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS "${qaDb}" WITH (FORCE)`);
    await admin.end();
  } catch { /* postgres may be the thing that failed */ }
  // Logs are uploaded as artifacts: strip any password that might have been echoed.
  for (const f of fs.existsSync(logDir) ? fs.readdirSync(logDir) : []) {
    const p = path.join(logDir, f);
    let text = fs.readFileSync(p, 'utf8');
    for (const s of secretsToRedact.filter((x) => x && x.length >= 4)) text = text.split(s).join('[REDACTED]');
    fs.writeFileSync(p, text);
  }
  releaseLock();
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await teardown(); process.exit(130); });

// ---------- main ----------
async function main() {
  await acquireLock();
  let neo = null;
  let users;
  try {
    await startAuthEmulator();
    await startPostgres();
    try { neo = await startNeo4j(); } catch (e) {
      if (required.has('neo4j')) throw new Error(`Neo4j: ${e.message}`);
      log(`Neo4j unavailable (${e.message}); dependent cases will be BLOCKED`);
    }
    try { await startMl(); } catch (e) {
      if (required.has('ml')) throw new Error(`ML service: ${e.message}`);
      log(`ML service unavailable (${e.message}); dependent cases will be BLOCKED`);
    }
    await startApi(neo);
    users = await createUsers();
  } catch (e) {
    log(`START-UP FAILED: ${e.message}`);
    writeInfraResult(`QA environment start-up failed: ${e.message}`);
    await teardown();
    process.exit(3);
  }

  const qaEnv = {
    QA_SUITE: suite, QA_SLOT: String(slot), QA_RESULTS_DIR: resultsDir, QA_LOG_DIR: logDir,
    QA_API_URL: `http://127.0.0.1:${ports.api}`, QA_API_PORT: String(ports.api),
    QA_WEB_PORT: String(ports.web), QA_WEB_ORIGIN: `http://localhost:${ports.web}`,
    QA_ML_URL: `http://127.0.0.1:${ports.ml}`,
    QA_AUTH_EMULATOR_HOST: `127.0.0.1:${ports.auth}`, QA_FIREBASE_PROJECT: PROJECT_ID, QA_FIREBASE_API_KEY: 'demo-api-key',
    QA_PG_HOST: pgConf.host, QA_PG_PORT: String(pgConf.port), QA_PG_USER: pgConf.user, QA_PG_PASSWORD: pgConf.password, QA_PG_DATABASE: qaDb,
    QA_NEO4J_URI: neo?.uri ?? '', QA_NEO4J_USER: neo?.user ?? '', QA_NEO4J_PASSWORD: neo?.password ?? '',
    QA_SERVICES: JSON.stringify(services), QA_USERS: JSON.stringify(users),
  };

  if (mode === 'up') {
    log('environment is up. Variables for a separate shell (passwords omitted):');
    for (const [k, v] of Object.entries(qaEnv)) if (!/PASSWORD|USERS/.test(k)) console.log(`  ${k}=${v}`);
    log('press Ctrl+C to tear down');
    await new Promise(() => {});
  }

  log(`running: ${command.join(' ')}`);
  const code = await new Promise((resolve) => {
    // Windows needs a shell to run npx/npm (.cmd files); quote each argument so spaces survive.
    const quote = (a) => (/[\s"&|<>^()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
    const child = WIN
      ? spawn(command.map(quote).join(' '), { stdio: 'inherit', shell: true, env: { ...process.env, ...qaEnv } })
      : spawn(command[0], command.slice(1), { stdio: 'inherit', env: { ...process.env, ...qaEnv } });
    child.on('exit', (c, s) => resolve(c ?? (s ? 1 : 0)));
    child.on('error', (e) => { log(`could not start command: ${e.message}`); resolve(127); });
  });
  // A suite that wrote no results is an infrastructure failure, whatever its exit code.
  const missing = !hasResults();
  if (missing) writeInfraResult(`Suite command exited with code ${code} without writing a results file`);
  await teardown();
  log(`suite exit code ${code}${missing ? ' (no results: infrastructure failure)' : ''}`);
  process.exit(missing ? 3 : code);
}

main().catch(async (e) => {
  console.error(e);
  try { writeInfraResult(`qa-env crashed: ${e.message}`); } catch { /* best effort */ }
  await teardown();
  process.exit(3);
});
