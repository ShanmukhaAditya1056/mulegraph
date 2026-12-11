#!/usr/bin/env node
// Runs the Appium suite inside the QA environment (started by automation/env/qa-env.mjs):
//   1. checks the one booted Android device and installs the QA APK (scripts/build-apk.mjs),
//   2. starts the pinned Appium server (APPIUM_HOME=automation/appium/.appium),
//   3. runs the Mocha specs in tests/ in name order (retry 1), optionally one shard of them, and
//   4. writes <QA_RESULTS_DIR>/appium[-shard-i-of-n].results.json in result contract v1.0.
//
//   node scripts/run.mjs [--grep @smoke] [--shard 1/3]
// Exit: 0 all passed/skipped/blocked, 1 failures, 2 result file invalid, 3 infrastructure error.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Mocha from 'mocha';

const argv = process.argv.slice(2);
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const grep = opt('--grep');
if (opt('--shard')) process.env.QA_SHARD = opt('--shard');

const { cfg, ROOT, SUITE_DIR, APP_ID, resultsPath } = await import('../config/index.mjs');
const { meta, actuals, blocked, quarantined, evidence, outcomes, hookFailures } = await import('../utils/registry.mjs');
const { captureEvidence, clearDeviceLog } = await import('../utils/session.mjs');
const { deviceSerial, adb, startAppium, appVersion, launchActivity } = await import('../utils/driver.mjs');
const { tz } = await import('../utils/format.mjs');
const { validateResult } = await import('./validate-results.mjs');

const shardLabel = cfg.shard ? `${cfg.shard.index}/${cfg.shard.total}` : null;
const resultName = cfg.shard ? `appium-shard-${cfg.shard.index}-of-${cfg.shard.total}.results.json` : 'appium.results.json';
const startedAt = new Date();
fs.mkdirSync(cfg.resultsDir, { recursive: true });
const firstLine = (s, n = 600) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, n);

// ---------- 1. device and app ----------
function prepareDevice() {
  const serial = deviceSerial();
  if (!fs.existsSync(cfg.apk)) throw new Error(`QA APK not found at ${path.relative(ROOT, cfg.apk)}: run npm run build:apk`);
  adb(['install', '-r', '-t', cfg.apk], { timeout: 300_000 });
  // The Pixel Launcher is not under test and, on a busy CI emulator, keeps raising "isn't responding"
  // dialogs over the app. The app is started explicitly, so the launcher is switched off.
  try { adb(['shell', 'pm', 'disable-user', '--user', '0', 'com.google.android.apps.nexuslauncher']); } catch (e) { console.warn(`[appium] launcher not disabled: ${firstLine(e.message)}`); }
  // Warm-up: the first launch after install compiles and initialises the app; doing it here, with a
  // generous limit, keeps that cost out of the first test's setup. A slow warm-up is not an error.
  try { adb(['shell', 'am', 'start', '-W', '-n', `${APP_ID}/${launchActivity()}`], { timeout: 180_000 }); } catch (e) { console.warn(`[appium] warm-up launch: ${firstLine(e.message)}`); }
  adb(['shell', 'am', 'force-stop', APP_ID]);
  const model = adb(['shell', 'getprop', 'ro.product.model']);
  const release = adb(['shell', 'getprop', 'ro.build.version.release']);
  const sdk = adb(['shell', 'getprop', 'ro.build.version.sdk']);
  tz(adb(['shell', 'getprop', 'persist.sys.timezone']) || 'UTC'); // the app shows times in the device zone
  return { serial, device: `${model} (Android ${release}, API ${sdk}, ${serial}, tz ${tz()})`, appVersion: appVersion() };
}

// ---------- 2-3. run ----------
async function loadMocha() {
  const mocha = new Mocha({
    timeout: cfg.timeouts.test, retries: cfg.retries, grep: grep ?? undefined, reporter: 'spec',
    rootHooks: {
      beforeEach() { clearDeviceLog(); },
      async afterEach() { await captureEvidence(this.currentTest); },
    },
  });
  const files = fs.readdirSync(path.join(SUITE_DIR, 'tests')).filter((f) => f.endsWith('.spec.mjs')).sort();
  for (const f of files) mocha.addFile(path.join(SUITE_DIR, 'tests', f));
  await mocha.loadFilesAsync();
  return mocha;
}

function runMocha(mocha) {
  return new Promise((resolve) => {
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
  });
}

// ---------- 4. results ----------
function buildDoc(env, infraError) {
  const tests = [];
  for (const [id, m] of meta) {
    const o = outcomes.get(id);
    let status, reason = null;
    let attempts = 1, durationMs = 0, flaky = false, firstAttemptStatus = null;
    if (!o) {
      if (grep && !new RegExp(grep).test(`${id} ${m.title} ${m.tags.map((t) => `@${t}`).join(' ')}`)) continue; // not selected
      const hook = hookFailures.find((h) => m.suiteTitle.startsWith(h.suite));
      status = 'blocked';
      reason = hook ? `Setup failed (${hook.title}): ${hook.message}` : infraError ?? 'The run stopped before this case';
    } else {
      attempts = o.attempts; durationMs = Math.round(o.durationMs);
      firstAttemptStatus = o.firstAttemptStatus ?? o.status;
      if (o.status === 'skipped' && quarantined.has(id)) { status = 'skipped'; reason = quarantined.get(id); }
      else if (o.status === 'skipped' && blocked.has(id)) { status = 'blocked'; reason = blocked.get(id); }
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
      durationMs, file: `automation/appium/tests/${m.file}`, evidence: last?.files ?? [],
    });
  }
  const sha = process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout?.trim() || null;
  const infra = infraError || (hookFailures.length ? `${hookFailures.length} Appium hooks failed` : null) ||
    (tests.some((test) => test.status === 'passed' || test.status === 'failed') ? null : 'no test assertions completed');
  const logDir = process.env.QA_LOG_DIR;
  return {
    schemaVersion: '1.0', suite: 'appium', surface: 'android', shard: shardLabel,
    run: {
      startedAt: startedAt.toISOString(), finishedAt: new Date().toISOString(), commit: sha, ref: process.env.GITHUB_REF || null,
      runner: process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local', runId: process.env.GITHUB_RUN_ID || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ? parseInt(process.env.GITHUB_RUN_ATTEMPT, 10) : null,
      workflow: process.env.GITHUB_WORKFLOW || null,
      githubRunUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
      command: `node scripts/run.mjs${grep ? ` --grep ${grep}` : ''}${shardLabel ? ` --shard ${shardLabel}` : ''} (automation/appium)`, retriesAllowed: cfg.retries,
    },
    outcome: infra ? 'infrastructure_error' : 'completed',
    infrastructureError: infra,
    environment: {
      os: `${os.platform()} ${os.release()}`, node: process.version, services: cfg.services,
      browser: null, device: env?.device ?? null, appVersion: env?.appVersion ?? null, appId: APP_ID, apiUrl: cfg.apiUrl,
    },
    rawTotals: { source: 'mocha', passed: [...outcomes.values()].filter((o) => o.status === 'passed').length,
      failed: [...outcomes.values()].filter((o) => o.status === 'failed').length,
      ...(infra ? {} : { total: outcomes.size, skipped: [...outcomes.values()].filter((o) => o.status === 'skipped').length }) },
    tests, metrics: [],
    artifacts: [...(logDir && fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => `logs/${f}`) : []), 'appium-server.log'].filter((a) => fs.existsSync(resultsPath(a))),
  };
}

let infraError = null;
let env = null;
let stopAppium = () => {};
try {
  const mocha = await loadMocha();
  env = prepareDevice();
  stopAppium = await startAppium();
  console.log(`[appium] ${env.device}; app ${APP_ID} ${env.appVersion ?? '?'}; API ${cfg.apiUrl}${shardLabel ? `; shard ${shardLabel}` : ''}`);
  await runMocha(mocha);
  if (hookFailures.length) console.error(`[appium] ${hookFailures.length} setup hook(s) failed: ${hookFailures.map((h) => `${h.suite}: ${h.message}`).join('; ')}`);
} catch (e) {
  infraError = firstLine(e.stack ?? e.message, 1000);
  console.error(`[appium] infrastructure error: ${infraError}`);
} finally {
  stopAppium();
}
const doc = buildDoc(env, infraError);
const errors = validateResult(doc);
const file = resultsPath(resultName);
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
const count = (s) => doc.tests.filter((t) => t.status === s).length;
console.log(`\n[contract] ${file}: ${doc.tests.length} cases, ${count('passed')} passed, ${count('failed')} failed, ${count('blocked')} blocked, ${count('skipped')} skipped, ${doc.tests.filter((t) => t.flaky).length} flaky; outcome ${doc.outcome}`);
if (errors.length) { console.error(`[contract] result file does NOT match the schema:\n  ${errors.join('\n  ')}`); process.exit(2); }
process.exit(doc.outcome !== 'completed' ? 3 : count('failed') ? 1 : 0);
