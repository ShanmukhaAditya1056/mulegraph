#!/usr/bin/env node
// Runs the Selenium suite inside the QA environment (started by automation/env/qa-env.mjs):
//   1. builds the web app in QA mode (API = QA_API_URL, auth = emulator, VITE_QA=true) into a temp dir,
//   2. serves it on http://localhost:<QA_WEB_PORT> (the API's only CORS origin) with an SPA fallback,
//   3. runs the Mocha specs in tests/ in name order (retry 1) and
//   4. writes <QA_RESULTS_DIR>/selenium.results.json in result contract v1.0.
//
//   node scripts/run.mjs [--grep @smoke] [--headed]
// Exit: 0 all passed/skipped/blocked, 1 failures, 2 result file invalid, 3 infrastructure error.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import Mocha from 'mocha';
import { cfg, ROOT, SUITE_DIR, resultsPath } from '../config/index.mjs';
import { meta, actuals, blocked, evidence, outcomes, hookFailures } from '../utils/registry.mjs';
import { captureEvidence, releasePerTestBrowser } from '../utils/browser.mjs';
import { createDriver, browserVersion } from '../utils/driver.mjs';
import { validateResult } from './validate-results.mjs';

const argv = process.argv.slice(2);
const grep = argv.includes('--grep') ? argv[argv.indexOf('--grep') + 1] : null;
if (argv.includes('--headed')) process.env.SELENIUM_HEADED = '1';
const startedAt = new Date();
fs.mkdirSync(cfg.resultsDir, { recursive: true });
const firstLine = (s, n = 600) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, n);

// ---------- 1. build ----------
function buildWeb() {
  const web = path.join(ROOT, 'web');
  const vite = path.join(web, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) throw new Error('web/node_modules is missing: run npm ci in web/');
  const out = path.join(os.tmpdir(), `mg-web-qa-${cfg.webPort}`);
  const env = {
    ...process.env,
    VITE_API_URL: cfg.apiUrl,
    VITE_FIREBASE_AUTH_EMULATOR_HOST: cfg.authHost,
    VITE_FIREBASE_API_KEY: '', // forces the demo-project config, whatever web/.env holds
    VITE_QA: 'true',
  };
  const r = spawnSync(process.execPath, [vite, 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], { cwd: web, env, encoding: 'utf8' });
  fs.writeFileSync(resultsPath('web-build.log'), `${r.stdout ?? ''}${r.stderr ?? ''}`);
  if (r.status !== 0) throw new Error(`web build failed (exit ${r.status}); see web-build.log`);
  return out;
}

// ---------- 2. serve ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
async function serve(dir) {
  const handler = (req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(dir, path.normalize(urlPath).replace(/^([/\\])+/, ''));
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  };
  const servers = [];
  for (const host of ['127.0.0.1', '::1']) {
    const s = http.createServer(handler);
    try {
      await new Promise((resolve, reject) => { s.once('error', reject); s.listen(cfg.webPort, host, resolve); });
      servers.push(s);
    } catch (e) { if (host === '127.0.0.1') throw e; } // no IPv6 loopback is fine
  }
  return () => Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
}

// ---------- 3. run ----------
function runMocha() {
  const mocha = new Mocha({
    timeout: cfg.timeouts.test, retries: cfg.retries, grep: grep ?? undefined, reporter: 'spec',
    rootHooks: {
      async afterEach() { await captureEvidence(this.currentTest); await releasePerTestBrowser(); },
    },
  });
  const files = fs.readdirSync(path.join(SUITE_DIR, 'tests')).filter((f) => f.endsWith('.spec.mjs')).sort();
  for (const f of files) mocha.addFile(path.join(SUITE_DIR, 'tests', f));
  return mocha.loadFilesAsync().then(() => new Promise((resolve) => {
    const idOf = (t) => t.title.split(' ')[0];
    const runner = mocha.run(() => resolve());
    runner.on('retry', (t, err) => {
      const o = outcomes.get(idOf(t)) ?? {};
      if (!o.firstError) outcomes.set(idOf(t), { ...o, firstAttemptStatus: 'failed', firstError: firstLine(err?.message) });
    });
    const end = (status) => (t, err) => {
      const id = idOf(t);
      const prev = outcomes.get(id) ?? {};
      outcomes.set(id, { ...prev, status, error: err ? firstLine(err.message) : null, attempts: (t.currentRetry?.() ?? 0) + 1, durationMs: t.duration ?? 0 });
    };
    runner.on('pass', end('passed'));
    runner.on('pending', end('skipped'));
    runner.on('fail', (t, err) => {
      if (t.type === 'hook') { hookFailures.push({ suite: t.parent?.fullTitle() ?? '', title: t.title, message: firstLine(err?.message) }); return; }
      end('failed')(t, err);
    });
  }));
}

// ---------- 4. results ----------
function buildDoc(browser, infraError) {
  const tests = [];
  for (const [id, m] of meta) {
    const o = outcomes.get(id);
    let status, reason = null;
    let attempts = 1, durationMs = 0, flaky = false, firstAttemptStatus = null;
    if (!o) {
      if (grep && !new RegExp(grep).test(`${id} ${m.title} ${m.tags.map((t) => `@${t}`).join(' ')}`)) continue; // not selected
      const hook = hookFailures.find((h) => m.suiteTitle.startsWith(h.suite));
      status = 'failed';
      reason = hook ? `Not executed: setup failed (${hook.title}): ${hook.message}` : 'Not executed: the run stopped before this case';
    } else {
      attempts = o.attempts; durationMs = Math.round(o.durationMs);
      firstAttemptStatus = o.firstAttemptStatus ?? o.status;
      if (o.status === 'skipped' && blocked.has(id)) { status = 'blocked'; reason = blocked.get(id); }
      else if (o.status === 'skipped') { status = 'skipped'; reason = 'Skipped by the test'; }
      else if (o.status === 'failed') {
        status = 'failed';
        reason = m.defect ? `Known defect (${m.defect.where}): ${m.defect.summary}. Assertion: ${o.error}` : `Assertion failed: ${o.error}`;
      } else status = 'passed';
      flaky = status === 'passed' && attempts > 1;
    }
    const ev = evidence.get(id) ?? [];
    const last = ev.at(-1);
    tests.push({
      id, module: m.module, feature: m.feature, title: m.title, priority: m.priority, tags: m.tags, roles: m.roles,
      preconditions: m.preconditions ?? null, steps: m.steps, fixtureRef: m.fixtureRef ?? null, expected: m.expected,
      actual: actuals.get(id) ?? (o?.error || null), status, reason, attempts, flaky, firstAttemptStatus,
      firstAttemptEvidence: attempts > 1 ? (ev.find((e) => e.attempt === 1)?.files ?? []) : [],
      durationMs, file: `automation/selenium/tests/${m.file}`, evidence: last?.files ?? [],
    });
  }
  const sha = process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() || null;
  const infra = infraError || (tests.length === 0 ? 'no tests were selected or collected' : null);
  const logDir = process.env.QA_LOG_DIR;
  return {
    schemaVersion: '1.0', suite: 'selenium', surface: 'web', shard: null,
    run: {
      startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), commit: sha, ref: process.env.GITHUB_REF || null,
      runner: process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local', runId: process.env.GITHUB_RUN_ID || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ? parseInt(process.env.GITHUB_RUN_ATTEMPT, 10) : null,
      workflow: process.env.GITHUB_WORKFLOW || null,
      githubRunUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
      command: `node scripts/run.mjs${grep ? ` --grep ${grep}` : ''} (automation/selenium)`, retriesAllowed: cfg.retries,
    },
    outcome: infra ? 'infrastructure_error' : 'completed',
    infrastructureError: infra,
    environment: {
      os: `${os.platform()} ${os.release()}`, node: process.version, services: cfg.services,
      browser, device: null, appVersion: null, apiUrl: cfg.apiUrl, webOrigin: cfg.baseUrl, firebaseProject: cfg.firebaseProject,
    },
    rawTotals: { source: 'mocha', total: outcomes.size, passed: [...outcomes.values()].filter((o) => o.status === 'passed').length,
      failed: [...outcomes.values()].filter((o) => o.status === 'failed').length, skipped: [...outcomes.values()].filter((o) => o.status === 'skipped').length },
    tests, metrics: [],
    artifacts: [...(logDir && fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => `logs/${f}`) : []), 'web-build.log'].filter((a) => fs.existsSync(resultsPath(a))),
  };
}

let infraError = null;
let browser = null;
let stop = async () => {};
try {
  const dir = buildWeb();
  stop = await serve(dir);
  console.log(`[selenium] web app (QA build) on ${cfg.baseUrl}; API ${cfg.apiUrl}; auth emulator ${cfg.authHost}`);
  const d = await createDriver();
  browser = await browserVersion(d);
  await d.quit();
  await runMocha();
  if (hookFailures.length) console.error(`[selenium] ${hookFailures.length} setup hook(s) failed: ${hookFailures.map((h) => `${h.suite}: ${h.message}`).join('; ')}`);
} catch (e) {
  infraError = firstLine(e.stack ?? e.message, 1000);
  console.error(`[selenium] infrastructure error: ${infraError}`);
} finally {
  await stop();
}
const doc = buildDoc(browser, infraError);
const errors = validateResult(doc);
const file = resultsPath('selenium.results.json');
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
const count = (s) => doc.tests.filter((t) => t.status === s).length;
console.log(`\n[contract] ${file}: ${doc.tests.length} cases, ${count('passed')} passed, ${count('failed')} failed, ${count('blocked')} blocked, ${count('skipped')} skipped, ${doc.tests.filter((t) => t.flaky).length} flaky; outcome ${doc.outcome}`);
if (errors.length) { console.error(`[contract] result file does NOT match the schema:\n  ${errors.join('\n  ')}`); process.exit(2); }
process.exit(doc.outcome !== 'completed' ? 3 : count('failed') ? 1 : 0);
