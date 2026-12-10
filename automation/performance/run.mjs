#!/usr/bin/env node
// Performance suite runner. Runs INSIDE the QA environment (see perf.mjs, which starts it):
//
//   node run.mjs --profile <smoke|baseline|stress|spike|endurance>
//
// 1. validates the profile, 2. mints a pool of emulator ID tokens (kept out of results and
// logs), 3. target validation: each endpoint returns 200 and a seeded value (outside the
// window), 4. k6: warm-up scenario then the measured scenario, 5. parses the k6 summary
// export and raw JSON output, 6. writes performance.results.json (contract v1.0),
// Performance_Analysis.xlsx, performance-report.md and the GitHub step summary.
//
// Exit codes: 0 every check passed, 1 a check failed, 3 infrastructure error.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signIn } from '../env/lib/auth.mjs';
import { expected } from '../env/seed/data.mjs';
import { ENDPOINTS, resolveProfile, planUsers, seconds } from './lib/profiles.mjs';
import { readRaw, analyze } from './lib/analyze.mjs';
import { Telemetry, findPidByPort, qaContainers } from './lib/telemetry.mjs';
import { buildResult, writeReports } from './lib/report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
export const K6_IMAGE = 'grafana/k6:2.4.0';
const CI = process.env.GITHUB_ACTIONS === 'true';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? def : process.argv[i + 1]; };
const profileName = arg('profile', process.env.PERF_PROFILE || 'smoke');
const resultsDir = path.resolve(process.env.QA_RESULTS_DIR || arg('results', path.join(ROOT, 'qa-results', 'performance')));
const workDir = path.join(resultsDir, 'k6');
fs.mkdirSync(workDir, { recursive: true });
const log = (m) => console.log(`[perf ${profileName}] ${m}`);
const startedAt = new Date();

// ---------- thresholds (PROVISIONAL, configurable) ----------
function loadThresholds() {
  const src = process.env.PERF_THRESHOLDS;
  let cfg = JSON.parse(fs.readFileSync(path.join(HERE, 'config', 'thresholds.json'), 'utf8'));
  let source = 'automation/performance/config/thresholds.json';
  if (src) {
    cfg = JSON.parse(src.trim().startsWith('{') ? src : fs.readFileSync(path.resolve(src), 'utf8'));
    source = src.trim().startsWith('{') ? 'PERF_THRESHOLDS (inline JSON)' : `PERF_THRESHOLDS=${src}`;
  }
  const t = { ...cfg.default, ...(cfg.profiles?.[profileName] ?? {}) };
  return { ...t, endpoints: t.endpoints ?? {}, provisional: cfg.provisional !== false, source, note: cfg.note ?? null };
}

/** k6 threshold expressions; empty arrays only create the tagged sub-metrics the summary reports. */
function k6Thresholds(t) {
  const th = {
    'http_reqs{scenario:measure}': ['count>0'],
    'http_req_duration{scenario:measure}': [],
    'http_req_failed{scenario:measure}': [],
    'checks{scenario:measure}': [],
    'http_reqs{scenario:measure,status:429}': [],
  };
  if (t.errorRateMax != null) th['http_req_failed{scenario:measure}'].push(`rate<=${t.errorRateMax}`);
  if (t.checksRateMin != null) th['checks{scenario:measure}'].push(`rate>=${t.checksRateMin}`);
  if (t.p95MsMax != null) th['http_req_duration{scenario:measure}'].push(`p(95)<=${t.p95MsMax}`);
  if (t.p99MsMax != null) th['http_req_duration{scenario:measure}'].push(`p(99)<=${t.p99MsMax}`);
  if (t.rateLimitedMax != null) th['http_reqs{scenario:measure,status:429}'].push(`count<=${t.rateLimitedMax}`);
  for (const e of ENDPOINTS) {
    th[`http_req_duration{scenario:measure,endpoint:${e.key}}`] = t.endpoints[e.key]?.p95MsMax != null ? [`p(95)<=${t.endpoints[e.key].p95MsMax}`] : [];
    th[`http_reqs{scenario:measure,endpoint:${e.key}}`] = [];
  }
  return th;
}

// ---------- token pool ----------
async function mintTokens(users) {
  const tokens = new Array(users.length);
  let next = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < users.length) {
      const i = next++;
      tokens[i] = (await signIn(users[i].email, users[i].password)).idToken;
    }
  }));
  return tokens;
}

// ---------- target validation (outside the measurement window) ----------
const num = (x) => Number(x);
const VALIDATIONS = [
  { key: 'health', path: '/api/health', auth: false, expect: 'status "ok"', check: (b) => b.status === 'ok', fixture: null },
  { key: 'accounts_search', path: '/api/accounts/search?q=MULE01&tier=all', expect: 'results include seeded account MULE01',
    check: (b) => b.accounts?.some((a) => a.accountId === 'MULE01'), fixture: 'seed:MULE01' },
  { key: 'account_by_id', path: '/api/accounts/MULE01', expect: `stats.total_inflow = ${expected.mule.inflow}, total_outflow = ${expected.mule.outflow}, unique_senders = ${expected.mule.senders}, is_mule = true (Neo4j)`,
    check: (b) => num(b.stats?.total_inflow) === expected.mule.inflow && num(b.stats?.total_outflow) === expected.mule.outflow && b.stats?.unique_senders === expected.mule.senders && b.is_mule === true, fixture: 'seed:MULE01' },
  { key: 'transactions', path: '/api/transactions?page=1&search=', expect: `total = ${expected.totalTransactions} seeded payments`,
    check: (b) => b.total === expected.totalTransactions && Array.isArray(b.transactions), fixture: 'seed:transactions' },
  { key: 'incidents', path: '/api/incidents?page=1', expect: `total = ${expected.cases} seeded cases`, check: (b) => b.total === expected.cases, fixture: 'seed:CASE-QA-001..003' },
  { key: 'dashboard_stats', path: '/api/dashboard/stats', expect: `kpis.totalTransactions = ${expected.totalTransactions}, totalAccounts = ${expected.totalAccounts}, riskAccounts = ${expected.muleAccounts} (Neo4j)`,
    check: (b) => b.kpis?.totalTransactions === expected.totalTransactions && b.kpis?.totalAccounts === expected.totalAccounts && b.kpis?.riskAccounts === expected.muleAccounts, fixture: 'seed:graph' },
  { key: 'me_summary', path: '/api/me/summary', expect: 'casesByStatus and recentAccounts are lists, reportsShared = 0 for a fresh perf user',
    check: (b) => Array.isArray(b.casesByStatus) && Array.isArray(b.recentAccounts) && b.reportsShared === 0, fixture: 'qa user perf1' },
];

async function validateTargets(apiUrl, token) {
  const out = [];
  for (const v of VALIDATIONS) {
    const t0 = performance.now();
    let status = null, ok = false, actual;
    try {
      const res = await fetch(`${apiUrl}${v.path}`, { headers: v.auth === false ? {} : { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
      status = res.status;
      const body = await res.json().catch(() => null);
      ok = status === 200 && body !== null && v.check(body) === true;
      actual = ok ? `200, seeded value matched` : `HTTP ${status}; body ${JSON.stringify(body)?.slice(0, 300)}`;
    } catch (e) { actual = `request failed: ${e.message}`; }
    out.push({ ...v, status, ok, actual, durationMs: performance.now() - t0 });
  }
  return out;
}

// ---------- k6 ----------
function k6Mode() {
  if (process.env.PERF_K6 === 'docker' || process.env.PERF_K6 === 'native') return process.env.PERF_K6;
  return spawnSync('k6', ['version'], { encoding: 'utf8', shell: process.platform === 'win32' }).status === 0 ? 'native' : 'docker';
}

/** Docker Desktop forwards host.docker.internal to the host's loopback; if not, relay through 0.0.0.0. */
async function dockerApiUrl(port) {
  const probe = (p) => spawnSync('docker', ['run', '--rm', '--entrypoint', 'wget', K6_IMAGE, '-q', '-T', '5', '-O', '-', `http://host.docker.internal:${p}/api/health`], { encoding: 'utf8' }).status === 0;
  if (probe(port)) return { url: `http://host.docker.internal:${port}`, via: 'host.docker.internal (direct)' };
  const relayPort = Number(port) + 7;
  const relay = net.createServer((c) => { const u = net.connect(Number(port), '127.0.0.1'); c.pipe(u).pipe(c); c.on('error', () => u.destroy()); u.on('error', () => c.destroy()); });
  await new Promise((r) => relay.listen(relayPort, '0.0.0.0', r));
  relay.unref();
  if (probe(relayPort)) return { url: `http://host.docker.internal:${relayPort}`, via: `TCP relay 0.0.0.0:${relayPort} -> 127.0.0.1:${port}`, relay };
  relay.close();
  throw new Error(`k6 container cannot reach the API on host.docker.internal:${port} (also tried a relay on ${relayPort})`);
}

function runK6({ mode, apiUrl, tokenFile, configFile, containerName, telemetry }) {
  const files = { summary: path.join(workDir, 'k6-summary.json'), raw: path.join(workDir, 'k6-raw.json.gz'), console: path.join(workDir, 'k6-console.log') };
  for (const f of Object.values(files)) fs.rmSync(f, { force: true });
  const k6Args = (p) => ['run', '--no-color', '--quiet', '--summary-export', p.summary, '--out', `json=${p.raw}`, p.script];
  let cmd, args, display;
  if (mode === 'native') {
    cmd = 'k6';
    args = k6Args({ summary: files.summary, raw: files.raw, script: path.join(HERE, 'k6', 'api-load.js') });
    display = `k6 ${args.join(' ')}`;
  } else {
    const tokenDir = path.dirname(tokenFile);
    cmd = 'docker';
    args = ['run', '--rm', '--name', containerName,
      '--mount', `type=bind,source=${workDir},target=/work`,
      '--mount', `type=bind,source=${path.join(HERE, 'k6')},target=/scripts,readonly`,
      '--mount', `type=bind,source=${tokenDir},target=/secrets,readonly`,
      '-e', 'PERF_CONFIG=/work/run-config.json', '-e', `PERF_TOKENS=/secrets/${path.basename(tokenFile)}`, '-e', `PERF_API_URL=${apiUrl}`,
      K6_IMAGE, ...k6Args({ summary: '/work/k6-summary.json', raw: '/work/k6-raw.json.gz', script: '/scripts/api-load.js' })];
    display = `docker ${args.join(' ')}`;
    telemetry.addContainer(containerName);
  }
  const env = mode === 'native' ? { ...process.env, PERF_CONFIG: configFile, PERF_TOKENS: tokenFile, PERF_API_URL: apiUrl } : process.env;
  return new Promise((resolve) => {
    const out = fs.createWriteStream(files.console);
    const child = spawn(cmd, args, { env, windowsHide: true });
    const t0 = Date.now();
    child.stdout.on('data', (d) => { process.stdout.write(d); out.write(d); });
    child.stderr.on('data', (d) => { process.stderr.write(d); out.write(d); });
    child.on('error', (e) => { out.end(); resolve({ code: 127, error: e.message, files, display, startedMs: t0, endedMs: Date.now() }); });
    child.on('exit', (code) => { out.end(); resolve({ code: code ?? 1, files, display, startedMs: t0, endedMs: Date.now() }); });
  });
}

function k6Version(mode) {
  const r = mode === 'native' ? spawnSync('k6', ['version'], { encoding: 'utf8', shell: process.platform === 'win32' })
    : spawnSync('docker', ['run', '--rm', K6_IMAGE, 'version'], { encoding: 'utf8' });
  return (r.stdout || '').trim().split(/\r?\n/)[0] || null;
}

// ---------- main ----------
async function main() {
  const ctx = { profileName, resultsDir, workDir, startedAt, cases: [], k6: {}, notes: [], command: `node automation/performance/run.mjs --profile ${profileName}` };
  ctx.thresholds = loadThresholds();
  const { profile, shape, problems } = resolveProfile(profileName, process.env.PERF_PROFILE_OVERRIDES);
  Object.assign(ctx, { profile, shape, profileProblems: problems, plan: planUsers(profile, shape) });
  const apiUrl = process.env.QA_API_URL;
  const services = process.env.QA_SERVICES ? JSON.parse(process.env.QA_SERVICES) : {};
  ctx.services = services;
  log(`profile: ${profile.description}`);
  log(`user pool: ${ctx.plan.math}`);

  const finish = async (outcome, infraError) => {
    ctx.outcome = outcome; ctx.infrastructureError = infraError ?? null; ctx.finishedAt = new Date();
    const result = buildResult(ctx);
    const code = await writeReports(ctx, result);
    process.exit(code);
  };

  if (problems.length) { log(`profile invalid: ${problems.join('; ')}`); return finish('completed'); }
  if (!apiUrl) return finish('infrastructure_error', 'QA_API_URL not set: run through perf.mjs / qa-env.mjs');
  // Load only a disposable QA environment: loopback API, throwaway database, started by qa-env.
  const host = new URL(apiUrl).hostname;
  const qaTarget = ['127.0.0.1', 'localhost', '::1'].includes(host) && /^mulegraph_qa_performance_\d+$/.test(process.env.QA_PG_DATABASE ?? '') && process.env.QA_SUITE === 'performance';
  ctx.targetCheck = `API host ${host}, database ${process.env.QA_PG_DATABASE ?? 'unset'}, suite ${process.env.QA_SUITE ?? 'unset'}`;
  if (!qaTarget) return finish('infrastructure_error', `refusing to load a target that is not the disposable QA environment (${ctx.targetCheck})`);

  // token pool
  const all = process.env.QA_USERS ? JSON.parse(process.env.QA_USERS) : {};
  const perf = Object.keys(all).filter((k) => /^perf\d+$/.test(k)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))).map((k) => all[k]);
  ctx.poolSize = perf.length;
  if (perf.length < ctx.plan.users) return finish('infrastructure_error', `QA environment created ${perf.length} perf users; this profile needs ${ctx.plan.users} (start it with --perf-users ${ctx.plan.users})`);
  const pool = perf.slice(0, ctx.plan.users);
  const tokenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-perf-'));
  const tokenFile = path.join(tokenDir, 'tokens.json');
  try {
    const t0 = Date.now();
    let tokens;
    try { tokens = await mintTokens(pool); } catch (e) { return finish('infrastructure_error', `could not mint tokens from the Auth emulator: ${e.message}`); }
    fs.writeFileSync(tokenFile, JSON.stringify(tokens), { mode: 0o600 });
    ctx.tokenMintMs = Date.now() - t0;
    log(`minted ${tokens.length} ID tokens in ${ctx.tokenMintMs} ms (kept in a temp file, deleted after the run)`);

    ctx.validation = await validateTargets(apiUrl, tokens[0]);
    for (const v of ctx.validation) log(`target ${v.ok ? 'OK  ' : 'FAIL'} ${v.path} -> ${v.actual}`);
    if (ctx.validation.every((v) => v.status === null)) return finish('infrastructure_error', `API at ${apiUrl} did not answer target validation`);
    if (ctx.validation.some((v) => !v.ok)) { log('target validation failed: the load run is skipped'); return finish('completed'); }

    // k6 configuration (no secrets)
    const warmS = seconds(profile.warmup.duration);
    const configFile = path.join(workDir, 'run-config.json');
    fs.writeFileSync(configFile, JSON.stringify({
      profile: profile.name, endpoints: ENDPOINTS, pacing: profile.pacing,
      k6: {
        warmup: { executor: 'constant-vus', vus: profile.warmup.vus, duration: profile.warmup.duration, gracefulStop: '2s' },
        // Starts 3 s after warm-up ends (warm-up gracefulStop is 2 s), so the windows never overlap.
        measure: { ...profile.measure, startTime: `${warmS + 3}s`, gracefulStop: '10s', ...(profile.measure.executor === 'ramping-vus' ? { gracefulRampDown: '10s' } : {}) },
        thresholds: k6Thresholds(ctx.thresholds),
      },
    }, null, 2));

    const mode = k6Mode();
    ctx.k6.mode = mode;
    ctx.k6.version = k6Version(mode);
    let target = { url: apiUrl, via: 'direct (native k6)' };
    if (mode === 'docker') {
      try { target = await dockerApiUrl(process.env.QA_API_PORT || new URL(apiUrl).port); } catch (e) { return finish('infrastructure_error', e.message); }
    }
    ctx.k6.apiUrl = target.url; ctx.k6.apiVia = target.via;
    log(`k6 ${mode} (${ctx.k6.version}); API reached via ${target.via}`);

    // telemetry
    const apiPid = findPidByPort(process.env.QA_API_PORT || new URL(apiUrl).port);
    const telemetry = new Telemetry({ apiPid, logFile: path.join(workDir, 'telemetry.csv') });
    const containerName = `mg-perf-k6-${process.env.QA_SLOT ?? '0'}`;
    spawnSync('docker', ['rm', '-f', containerName], { stdio: 'ignore' });
    const containers = qaContainers().map((c) => c.name);
    telemetry.start(containers);
    ctx.telemetryTargets = { apiPid, containers: mode === 'docker' ? [...containers, containerName] : containers };

    log(`running k6 (${profile.measure.executor}, peak ${shape.peakVUs} VUs, measurement ${shape.measureS} s after ${warmS} s warm-up)`);
    const run = await runK6({ mode, apiUrl: target.url, tokenFile, configFile, containerName, telemetry });
    telemetry.stop();
    target.relay?.close();
    ctx.k6.exitCode = run.code; ctx.k6.command = run.display.replaceAll(path.dirname(tokenFile), '<temp token dir>');
    ctx.k6.durationS = (run.endedMs - run.startedMs) / 1000;
    ctx.telemetry = telemetry;
    log(`k6 exited with code ${run.code}`);

    if (!fs.existsSync(run.files.raw)) return finish('infrastructure_error', `k6 exited with code ${run.code} without raw output${run.error ? ` (${run.error})` : ''}; see k6/k6-console.log`);
    ctx.k6.summary = fs.existsSync(run.files.summary) ? JSON.parse(fs.readFileSync(run.files.summary, 'utf8')) : null;
    ctx.analysis = analyze(await readRaw(run.files.raw), ENDPOINTS);
    ctx.telemetrySummary = telemetry.summarize(Date.parse(ctx.analysis.window.start ?? 0), Date.parse(ctx.analysis.window.end ?? 0));
    ctx.telemetryNotes = telemetry.notes;
    if (ctx.analysis.all.requests === 0) return finish('infrastructure_error', `the measurement window sent 0 requests (k6 exit ${run.code}): load generator or network failure`);
    if (![0, 99].includes(run.code)) ctx.notes.push(`k6 exited with code ${run.code} (not 0 or 99): results may be partial; see k6/k6-console.log`);
    return finish('completed');
  } finally {
    fs.rmSync(tokenDir, { recursive: true, force: true });
  }
}

main().catch(async (e) => {
  console.error(e);
  process.exit(3);
});
