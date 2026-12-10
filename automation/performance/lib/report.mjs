// Turns one load run (ctx from run.mjs) into the QA result contract and the performance reports:
// performance.results.json, Performance_Analysis.xlsx, performance-report.md, summary.json and
// the GitHub step summary. Every number comes from the k6 raw samples of the measurement window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import ExcelJS from 'exceljs';
import { validateResult } from '../../reporting/lib/validate.mjs';
import { cellText } from '../../reporting/lib/sanitize.mjs';
import { ENDPOINTS } from './profiles.mjs';

const r2 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 100) / 100);
const pctStr = (x) => (x === null || x === undefined ? 'N/A' : `${(x * 100).toFixed(2)}%`);
const msStr = (x) => (x === null || x === undefined ? 'N/A' : `${x.toFixed(1)} ms`);
const sha = () => process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() || null;

/** Builds the PERF-* cases; each is decided by a measured value or recorded as blocked/skipped with why. */
function cases(ctx) {
  const out = [];
  const a = ctx.analysis;
  const t = ctx.thresholds;
  const base = { module: 'Performance', feature: 'API-PERF', roles: ['analyst'], file: 'automation/performance/run.mjs', evidence: [] };
  const add = (c) => out.push({ ...base, priority: 'P2', tags: ['perf', 'regression'], preconditions: `QA environment seeded; profile ${ctx.profileName}`, steps: [], fixtureRef: 'seed:all', actual: null, reason: null, attempts: 1, flaky: false, firstAttemptStatus: null, durationMs: 0, ...c });
  const noRun = ctx.profileProblems.length ? `profile invalid: ${ctx.profileProblems.join('; ')}`
    : ctx.outcome === 'infrastructure_error' ? `infrastructure error: ${ctx.infrastructureError}`
      : ctx.validation?.some((v) => !v.ok) ? 'target validation failed, so the load run was skipped' : !a ? 'k6 produced no samples' : null;

  add({
    id: `PERF-PROFILE-${ctx.profileName.toUpperCase()}-001`, title: `Profile "${ctx.profileName}" is configured as specified`, priority: 'P1', tags: ['perf', 'critical', 'regression'],
    steps: ['Resolve the profile and overrides', 'Compare peak VUs, measured duration and holds with the specification'],
    expected: ctx.profile.description, actual: `peak ${ctx.shape.peakVUs} VUs, ${ctx.shape.measureS} s measured, holds ${ctx.shape.holds.join('/')}`,
    status: ctx.profileProblems.length ? 'failed' : 'passed', reason: ctx.profileProblems.length ? ctx.profileProblems.join('; ') : null,
  });

  for (const v of ctx.validation ?? []) {
    add({
      id: `PERF-TARGET-${v.key.toUpperCase().replace(/_/g, '-')}-001`, title: `Target ${v.path} answers with seeded data before load`, steps: [`GET ${v.path} once, outside the measurement window`],
      fixtureRef: v.fixture, expected: v.expect, actual: v.actual, status: v.ok ? 'passed' : 'failed', reason: v.ok ? null : `target validation: ${v.actual}`, durationMs: r2(v.durationMs),
    });
  }
  if (!ctx.validation && !ctx.profileProblems.length) {
    add({ id: 'PERF-TARGET-ALL-001', title: 'Targets answer with seeded data before load', expected: 'every target 200 with seeded values', status: 'blocked', reason: noRun ?? 'not run' });
  }

  const loadCase = (c, decide) => {
    if (noRun) return add({ ...c, status: 'blocked', reason: noRun });
    const d = decide();
    return add({ ...c, ...d, reason: d.status === 'passed' ? null : d.reason });
  };
  const thresholdCase = (key, title, limit, value, fmt, cmp) => {
    if (limit === null || limit === undefined) return add({ id: key, title, expected: 'threshold disabled (null)', status: 'skipped', reason: 'threshold disabled in configuration' });
    return loadCase({ id: key, title, tags: ['perf', 'critical', 'regression'], priority: 'P1', expected: `${cmp === 'max' ? '<=' : '>='} ${fmt(limit)}${t.provisional ? ' (PROVISIONAL threshold)' : ''}` },
      () => {
        const ok = value() !== null && (cmp === 'max' ? value() <= limit : value() >= limit);
        return { actual: fmt(value()), status: ok ? 'passed' : 'failed', reason: `measured ${fmt(value())}, limit ${fmt(limit)}` };
      });
  };

  loadCase({ id: 'PERF-REQUESTS-SENT-001', title: 'The measurement window sent requests', priority: 'P1', tags: ['perf', 'critical', 'regression'], expected: '> 0 requests in scenario=measure' },
    () => ({ actual: `${a.all.requests} requests`, status: a.all.requests > 0 ? 'passed' : 'failed', reason: 'no requests in the window' }));
  loadCase({ id: 'PERF-RECONCILE-001', title: 'Raw samples reconcile with the k6 summary', expected: 'request count from raw samples equals k6 http_reqs{scenario:measure}' },
    () => {
      const k = ctx.k6.summary?.metrics?.['http_reqs{scenario:measure}']?.count;
      return { actual: `raw ${a.all.requests}, k6 summary ${k ?? 'missing'}`, status: k === a.all.requests ? 'passed' : 'failed', reason: `raw ${a.all.requests} vs summary ${k ?? 'missing'}` };
    });
  loadCase({ id: 'PERF-WINDOW-001', title: 'Measured interval matches the profile', expected: `first-to-last request spans ${ctx.shape.measureS} s (-5 s / +10 s for start-up and graceful stop)` },
    () => {
      const s = a.window.seconds;
      const ok = s >= ctx.shape.measureS - 5 && s <= ctx.shape.measureS + 10;
      return { actual: `${s.toFixed(1)} s`, status: ok ? 'passed' : 'failed', reason: `window ${s.toFixed(1)} s for a ${ctx.shape.measureS} s profile` };
    });
  // Iteration i uses slot i % 20, so after N iterations an endpoint of weight w has w*N/20 requests
  // give or take w (partial last cycle) plus the iterations still in flight at the end (<= peak VUs).
  loadCase({ id: 'PERF-MIX-001', title: 'Request mix follows the configured weights', expected: 'each endpoint count within weight + peak VUs of N x weight/20' },
    () => {
      const n = a.all.requests;
      const off = a.perEndpoint.filter((e) => Math.abs(e.requests - (n * e.weight) / 20) > e.weight + ctx.shape.peakVUs)
        .map((e) => `${e.key} ${e.requests} vs ${((n * e.weight) / 20).toFixed(1)} (allowed +/-${e.weight + ctx.shape.peakVUs})`);
      return { actual: a.perEndpoint.map((e) => `${e.key} ${e.requests} (${pctStr(e.share)})`).join(', '), status: off.length ? 'failed' : 'passed', reason: off.join('; ') };
    });
  thresholdCase('PERF-ERROR-RATE-001', 'Error rate within threshold', t.errorRateMax, () => a.all.errorRate, pctStr, 'max');
  thresholdCase('PERF-CHECKS-001', 'Response checks (status 200) pass rate within threshold', t.checksRateMin, () => a.checks.measure.rate, pctStr, 'min');
  thresholdCase('PERF-P95-001', 'p95 latency within threshold', t.p95MsMax, () => a.all.p95Ms, msStr, 'max');
  thresholdCase('PERF-P99-001', 'p99 latency within threshold', t.p99MsMax, () => a.all.p99Ms, msStr, 'max');
  thresholdCase('PERF-RPS-001', 'Throughput within threshold', t.rpsMin, () => a.all.rps, (x) => (x === null ? 'N/A' : `${x.toFixed(1)} req/s`), 'min');
  thresholdCase('PERF-RATE-LIMITED-001', 'No request was rate limited (429)', t.rateLimitedMax, () => a.all.rateLimited, (x) => `${x}`, 'max');
  for (const e of ENDPOINTS) {
    const ep = () => a.perEndpoint.find((x) => x.key === e.key);
    loadCase({ id: `PERF-ENDPOINT-${e.key.toUpperCase().replace(/_/g, '-')}-001`, title: `${e.name} served its share without errors`,
      expected: `requests > 0 and error rate <= ${pctStr(t.errorRateMax ?? 0)}${t.endpoints[e.key]?.p95MsMax != null ? `, p95 <= ${t.endpoints[e.key].p95MsMax} ms` : ''}` },
    () => {
      const s = ep();
      const p95Limit = t.endpoints[e.key]?.p95MsMax;
      const problems = [];
      if (!s.requests) problems.push('no requests');
      if (s.errorRate !== null && s.errorRate > (t.errorRateMax ?? 0)) problems.push(`error rate ${pctStr(s.errorRate)}`);
      if (p95Limit != null && s.p95Ms > p95Limit) problems.push(`p95 ${msStr(s.p95Ms)}`);
      return { actual: `${s.requests} requests, errors ${pctStr(s.errorRate)}, p95 ${msStr(s.p95Ms)}`, status: problems.length ? 'failed' : 'passed', reason: problems.join('; ') };
    });
  }
  return out;
}

function metrics(ctx) {
  const a = ctx.analysis;
  if (!a) return [];
  const t = ctx.thresholds;
  const m = (scope, name, value, unit, threshold = null) => ({ testId: null, scope, name, value: r2(value), unit, threshold, provisional: Boolean(threshold) && t.provisional });
  const rows = [
    m('all', 'requests', a.all.requests, 'count'), m('all', 'throughput', a.all.rps, 'req/s', t.rpsMin != null ? `>= ${t.rpsMin}` : null),
    m('all', 'latency_min', a.all.minMs, 'ms'), m('all', 'latency_mean', a.all.meanMs, 'ms'), m('all', 'latency_max', a.all.maxMs, 'ms'),
    m('all', 'latency_p95', a.all.p95Ms, 'ms', t.p95MsMax != null ? `<= ${t.p95MsMax}` : null), m('all', 'latency_p99', a.all.p99Ms, 'ms', t.p99MsMax != null ? `<= ${t.p99MsMax}` : null),
    m('all', 'error_rate', a.all.errorRate === null ? null : a.all.errorRate * 100, '%', t.errorRateMax != null ? `<= ${t.errorRateMax * 100}` : null),
    m('all', 'measured_duration', a.window.seconds, 's'), m('all', 'peak_vus', ctx.shape.peakVUs, 'VUs'),
  ];
  for (const e of a.perEndpoint) {
    rows.push(m(e.key, 'requests', e.requests, 'count'), m(e.key, 'throughput', e.rps, 'req/s'), m(e.key, 'latency_mean', e.meanMs, 'ms'),
      m(e.key, 'latency_p95', e.p95Ms, 'ms'), m(e.key, 'latency_p99', e.p99Ms, 'ms'), m(e.key, 'latency_max', e.maxMs, 'ms'), m(e.key, 'error_rate', e.errorRate === null ? null : e.errorRate * 100, '%'));
  }
  return rows;
}

export function buildResult(ctx) {
  const tests = cases(ctx);
  const raw = { source: 'performance run.mjs (k6 measurement + validation)', total: tests.length, passed: 0, failed: 0, skipped: 0 };
  for (const c of tests) raw[c.status === 'blocked' ? 'skipped' : c.status] += 1;
  return {
    schemaVersion: '1.0', suite: 'performance', surface: 'api', shard: null,
    run: {
      startedAt: ctx.startedAt.toISOString(), finishedAt: (ctx.finishedAt ?? new Date()).toISOString(), commit: sha(), ref: process.env.GITHUB_REF || null,
      runner: process.env.GITHUB_ACTIONS === 'true' ? 'github-actions' : 'local', runId: process.env.GITHUB_RUN_ID || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ? Number(process.env.GITHUB_RUN_ATTEMPT) : null, workflow: process.env.GITHUB_WORKFLOW || null,
      githubRunUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
      command: ctx.command, retriesAllowed: 0,
    },
    outcome: ctx.outcome, infrastructureError: ctx.infrastructureError,
    environment: {
      os: `${os.platform()} ${os.release()}`, node: process.version, services: ctx.services ?? {}, browser: null, device: null, appVersion: null,
      cpus: os.cpus().length, memoryGiB: r2(os.totalmem() / 2 ** 30), k6: ctx.k6.version ?? null, k6Mode: ctx.k6.mode ?? null, apiVia: ctx.k6.apiVia ?? null,
      profile: ctx.profileName, thresholdsSource: ctx.thresholds.source, thresholdsProvisional: ctx.thresholds.provisional,
    },
    rawTotals: raw, tests, metrics: metrics(ctx),
    artifacts: ['k6/k6-summary.json', 'k6/k6-raw.json.gz', 'k6/k6-console.log', 'k6/run-config.json', 'k6/telemetry.csv'].filter((f) => fs.existsSync(path.join(ctx.resultsDir, f))),
  };
}

function readHistory() {
  const f = process.env.PERF_HISTORY;
  if (!f || !fs.existsSync(f)) return null;
  try {
    const h = JSON.parse(fs.readFileSync(f, 'utf8'));
    return (Array.isArray(h) ? h : [h]).filter((x) => x.profile && x.all);
  } catch { return null; }
}

async function workbook(ctx, result, summary, history) {
  const wb = new ExcelJS.Workbook();
  const sheet = (name, columns, rows) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = columns.map(([header, width]) => ({ header, width }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) ws.addRow(columns.map(([, , get]) => { const v = get(r); return typeof v === 'number' ? v : cellText(v ?? ''); }));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  };
  const a = ctx.analysis;
  const kv = [['Measure', 40, (r) => r[0]], ['Value', 24, (r) => r[1]], ['Unit / note', 60, (r) => r[2]]];
  sheet('Summary', kv, [
    ['Status', summary.status, `exit ${summary.exitCode}`], ['Profile', ctx.profileName, ctx.profile.description],
    ['Commit', result.run.commit, result.run.runner], ['Run', result.run.runId ?? 'local', result.run.githubRunUrl ?? ''],
    ['Measured window', a ? r2(a.window.seconds) : 'N/A', `s (${a?.window.start ?? '-'} to ${a?.window.end ?? '-'})`],
    ['Total requests', a?.all.requests ?? 'N/A', 'count, measurement window only'], ['Requests per second', a ? r2(a.all.rps) : 'N/A', 'req/s = requests / window'],
    ['Latency min', a ? r2(a.all.minMs) : 'N/A', 'ms'], ['Latency mean', a ? r2(a.all.meanMs) : 'N/A', 'ms'], ['Latency max', a ? r2(a.all.maxMs) : 'N/A', 'ms'],
    ['Latency p95', a ? r2(a.all.p95Ms) : 'N/A', 'ms'], ['Latency p99', a ? r2(a.all.p99Ms) : 'N/A', 'ms'],
    ['Error rate', a ? pctStr(a.all.errorRate) : 'N/A', `${a?.all.errors ?? 0} errors / ${a?.all.requests ?? 0} requests`],
    ['Checks passed', a ? pctStr(a.checks.measure.rate) : 'N/A', `${a?.checks.measure.passes ?? 0} / ${a?.checks.measure.total ?? 0}`],
    ['Warm-up requests (excluded)', a?.warmup.requests ?? 'N/A', `${ctx.profile.warmup.vus} VUs for ${ctx.profile.warmup.duration}`],
    ['Pacing', `${ctx.profile.pacing.thinkMinS}-${ctx.profile.pacing.thinkMaxS} s`, 'uniform think time after each request (closed model)'],
    ['Peak VUs', ctx.shape.peakVUs, 'virtual users'], ['User pool', ctx.plan.users, ctx.plan.math],
    ['k6', ctx.k6.version ?? 'not run', `${ctx.k6.mode ?? ''} ${ctx.k6.apiVia ?? ''}`], ['Thresholds', ctx.thresholds.provisional ? 'PROVISIONAL' : 'agreed', ctx.thresholds.source],
    ['Cases', `${summary.totals.passed} passed / ${summary.totals.failed} failed / ${summary.totals.blocked} blocked / ${summary.totals.skipped} skipped`, `of ${summary.totals.total}`],
  ]);
  sheet('Endpoints', [['Endpoint', 26, (e) => e.name], ['Weight', 8, (e) => e.weight], ['Share', 9, (e) => pctStr(e.share)], ['Requests', 10, (e) => e.requests],
    ['Req/s', 9, (e) => r2(e.rps)], ['Min (ms)', 10, (e) => r2(e.minMs)], ['Mean (ms)', 10, (e) => r2(e.meanMs)], ['p95 (ms)', 10, (e) => r2(e.p95Ms)],
    ['p99 (ms)', 10, (e) => r2(e.p99Ms)], ['Max (ms)', 10, (e) => r2(e.maxMs)], ['Errors', 8, (e) => e.errors], ['Error rate', 10, (e) => pctStr(e.errorRate)],
    ['Statuses', 24, (e) => JSON.stringify(e.statuses)]], a?.perEndpoint ?? []);
  sheet('Cases', [['ID', 34, (c) => c.id], ['Title', 50, (c) => c.title], ['Expected', 44, (c) => c.expected], ['Actual', 50, (c) => c.actual], ['Status', 9, (c) => c.status], ['Reason', 50, (c) => c.reason]], result.tests);
  sheet('Thresholds', [['Check', 22, (r) => r[0]], ['Limit', 14, (r) => r[1]], ['Source', 40, (r) => r[2]], ['Provisional', 11, (r) => r[3]]],
    Object.entries(ctx.thresholds).filter(([k]) => !['endpoints', 'provisional', 'source', 'note'].includes(k)).map(([k, v]) => [k, v === null ? 'disabled' : v, ctx.thresholds.source, ctx.thresholds.provisional ? 'yes' : 'no']));
  sheet('Target Validation', [['Path', 40, (v) => v.path], ['Expected', 60, (v) => v.expect], ['Actual', 60, (v) => v.actual], ['OK', 6, (v) => (v.ok ? 'yes' : 'no')]], ctx.validation ?? []);
  sheet('Telemetry', [['Source', 30, (s) => s.source], ['Samples', 9, (s) => s.samples], ['CPU avg %', 10, (s) => r2(s.cpuAvgPct)], ['CPU max %', 10, (s) => r2(s.cpuMaxPct)], ['Mem max MiB', 12, (s) => r2(s.memMaxMiB)]],
    ctx.telemetrySummary?.length ? ctx.telemetrySummary : [{ source: `UNAVAILABLE: ${(ctx.telemetryNotes ?? ['not collected']).join('; ')}` }]);
  sheet('Errors', [['Time', 26, (r) => r.time], ['Endpoint', 18, (r) => r.endpoint], ['Status', 8, (r) => r.status], ['Error code', 12, (r) => r.error], ['Latency (ms)', 12, (r) => r2(r.ms)]],
    (a?.sample ?? []).filter((r) => !r.ok));
  sheet('Run History', [['Run', 16, (h) => h.runId ?? 'local'], ['Commit', 14, (h) => String(h.commit ?? '').slice(0, 12)], ['Profile', 10, (h) => h.profile], ['Requests', 10, (h) => h.all.requests],
    ['Req/s', 9, (h) => r2(h.all.rps)], ['p95 (ms)', 10, (h) => r2(h.all.p95Ms)], ['p99 (ms)', 10, (h) => r2(h.all.p99Ms)], ['Error rate', 10, (h) => pctStr(h.all.errorRate)]],
  [...(history ?? []), ...(a ? [{ runId: result.run.runId ?? 'this run', commit: result.run.commit, profile: ctx.profileName, all: a.all }] : [])]);
  await wb.xlsx.writeFile(path.join(ctx.resultsDir, 'Performance_Analysis.xlsx'));
}

function markdown(ctx, result, summary, history) {
  const a = ctx.analysis;
  const t = ctx.thresholds;
  const comparable = (history ?? []).filter((h) => h.profile === ctx.profileName);
  const prev = comparable.at(-1);
  const delta = (cur, old) => (cur == null || old == null ? '' : ` (${cur >= old ? '+' : ''}${(((cur - old) / old) * 100).toFixed(1)}% vs previous)`);
  return `# API performance: ${ctx.profileName}

**${summary.status.toUpperCase()}** (exit ${summary.exitCode}). Commit \`${String(result.run.commit ?? '').slice(0, 12)}\`, ${result.run.runner}${result.run.runId ? ` run ${result.run.runId} attempt ${result.run.runAttempt}` : ''}.
${ctx.infrastructureError ? `\nInfrastructure error: ${ctx.infrastructureError}\n` : ''}
Profile: ${ctx.profile.description}. Warm-up (${ctx.profile.warmup.vus} VUs for ${ctx.profile.warmup.duration}) and seeding are outside the measured interval. Pacing: one request, then ${ctx.profile.pacing.thinkMinS}-${ctx.profile.pacing.thinkMaxS} s think time (closed model). Load generator: k6 ${ctx.k6.version ?? 'not run'} (${ctx.k6.mode ?? '-'}), API on the same runner (disposable QA environment, synthetic seed data).

${a ? `| Measure | Value |
|---|---|
| Measured duration | ${a.window.seconds.toFixed(1)} s |
| Total requests | ${a.all.requests} |
| Requests per second | ${a.all.rps?.toFixed(1)}${delta(a.all.rps, prev?.all.rps)} |
| Latency min / mean / max | ${msStr(a.all.minMs)} / ${msStr(a.all.meanMs)} / ${msStr(a.all.maxMs)} |
| Latency p95 | ${msStr(a.all.p95Ms)}${delta(a.all.p95Ms, prev?.all.p95Ms)} |
| Latency p99 | ${msStr(a.all.p99Ms)} |
| Error rate | ${pctStr(a.all.errorRate)} (${a.all.errors} of ${a.all.requests}) |
| Rate limited (429) | ${a.all.rateLimited} |

## Per endpoint

| Endpoint | Share (target) | Requests | Req/s | Mean | p95 | p99 | Max | Errors |
|---|---|---|---|---|---|---|---|---|
${a.perEndpoint.map((e) => `| \`${e.name}\` | ${pctStr(e.share)} (${pctStr(e.weight / 20)}) | ${e.requests} | ${e.rps?.toFixed(1)} | ${msStr(e.meanMs)} | ${msStr(e.p95Ms)} | ${msStr(e.p99Ms)} | ${msStr(e.maxMs)} | ${e.errors} |`).join('\n')}
` : 'No measurement: the load run did not produce samples.\n'}
## Checks (${summary.totals.passed} passed, ${summary.totals.failed} failed, ${summary.totals.blocked} blocked, ${summary.totals.skipped} skipped of ${summary.totals.total})

| ID | Check | Expected | Actual | Status |
|---|---|---|---|---|
${result.tests.map((c) => `| ${c.id} | ${c.title} | ${String(c.expected).replace(/\|/g, '\\|')} | ${String(c.actual ?? c.reason ?? '').replace(/\|/g, '\\|')} | ${c.status} |`).join('\n')}

Thresholds${t.provisional ? ' are **PROVISIONAL**' : ''} (${t.source}): ${t.note ?? ''}

## Server telemetry

${ctx.telemetrySummary?.length ? ctx.telemetrySummary.map((s) => `- ${s.source}: CPU avg ${s.cpuAvgPct.toFixed(1)}%, max ${s.cpuMaxPct.toFixed(1)}%, memory max ${s.memMaxMiB.toFixed(0)} MiB (${s.samples} samples)`).join('\n') : `Unavailable: ${(ctx.telemetryNotes ?? ['not collected']).join('; ')}`}

## History

${comparable.length ? `${comparable.length} earlier ${ctx.profileName} run(s) compared; deltas above are against run ${prev.runId ?? 'local'} (commit ${String(prev.commit ?? '').slice(0, 12)}).` : 'No comparable earlier run available.'}
${ctx.notes.length ? `\n## Notes\n\n${ctx.notes.map((n) => `- ${n}`).join('\n')}\n` : ''}`;
}

/** Writes every output and returns the process exit code (0 ok, 1 check failed, 3 infrastructure). */
export async function writeReports(ctx, result) {
  const dir = ctx.resultsDir;
  const errors = validateResult(result);
  if (errors.length) {
    result.outcome = 'infrastructure_error';
    result.infrastructureError = `result failed schema validation: ${errors.join('; ')}`;
  }
  fs.writeFileSync(path.join(dir, 'performance.results.json'), JSON.stringify(result, null, 2) + '\n');
  const count = (s) => result.tests.filter((c) => c.status === s).length;
  const totals = { total: result.tests.length, passed: count('passed'), failed: count('failed'), blocked: count('blocked'), skipped: count('skipped') };
  const exitCode = result.outcome === 'infrastructure_error' ? 3 : totals.failed ? 1 : 0;
  const summary = { suite: 'performance', profile: ctx.profileName, status: exitCode === 3 ? 'infrastructure_failure' : exitCode ? 'failed' : 'passed', exitCode, totals,
    run: result.run, all: ctx.analysis?.all ?? null, window: ctx.analysis?.window ?? null, perEndpoint: ctx.analysis?.perEndpoint?.map(({ statuses, ...e }) => e) ?? [],
    thresholds: ctx.thresholds, commit: result.run.commit, runId: result.run.runId };
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  const history = readHistory();
  const md = markdown(ctx, result, summary, history);
  fs.writeFileSync(path.join(dir, 'performance-report.md'), md);
  try { await workbook(ctx, result, summary, history); } catch (e) { console.error(`Performance_Analysis.xlsx not written: ${e.message}`); }
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
  console.log(`[perf ${ctx.profileName}] ${summary.status}: ${totals.passed} passed, ${totals.failed} failed, ${totals.blocked} blocked, ${totals.skipped} skipped -> ${dir}`);
  return exitCode;
}
