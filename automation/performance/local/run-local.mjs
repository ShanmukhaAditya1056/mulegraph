#!/usr/bin/env node
// Local cross-check of the k6 baseline with Artillery or JMeter (both in pinned Docker images).
//
//   node automation/performance/local/run-local.mjs --tool <artillery|jmeter> [--vus 100] [--duration 60]
//
// Starts the disposable QA environment (performance slot 6, separate from k6's slot 5), mints
// emulator tokens into a temporary folder that is deleted afterwards, runs the tool and writes
// qa-results/performance-local/<tool>/summary.json and summary.md from the tool's raw output.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { signIn } from '../../env/lib/auth.mjs';
import { percentile } from '../lib/analyze.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const IMAGES = { artillery: 'artilleryio/artillery:2.0.31', jmeter: 'alpine/jmeter:5.6.3' };
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? d : process.argv[i + 1]; };
const tool = arg('tool');
const vus = Number(arg('vus', '100'));
const duration = Number(arg('duration', '60'));
if (!IMAGES[tool] || !(vus > 0) || !(duration > 0)) { console.error('Usage: run-local.mjs --tool <artillery|jmeter> [--vus N] [--duration S]'); process.exit(2); }
const OUT = path.join(ROOT, 'qa-results', 'performance-local', tool);
const USERS = Math.max(2, Math.ceil((vus * duration + vus) / 250)); // <= 250 requests per user (API limit 300 / 15 min)

if (!process.argv.includes('--inner')) {
  fs.rmSync(OUT, { recursive: true, force: true });
  const r = spawnSync(process.execPath, [path.join(ROOT, 'automation', 'env', 'qa-env.mjs'), 'run', '--suite', 'performance', '--slot', '6', '--results', OUT,
    '--perf-users', String(USERS), '--', process.execPath, fileURLToPath(import.meta.url), '--inner', '--tool', tool, '--vus', String(vus), '--duration', String(duration)], { stdio: 'inherit' });
  process.exit(r.status ?? 3);
}

// ---------- inside the QA environment ----------
const api = new URL(process.env.QA_API_URL);
if (!['127.0.0.1', 'localhost'].includes(api.hostname) || !/^mulegraph_qa_performance_\d+$/.test(process.env.QA_PG_DATABASE ?? '')) {
  console.error('refusing to load a target that is not the disposable QA environment'); process.exit(3);
}
const users = Object.entries(JSON.parse(process.env.QA_USERS)).filter(([k]) => /^perf\d+$/.test(k)).map(([, u]) => u);
const work = fs.mkdtempSync(path.join(os.tmpdir(), `mg-${tool}-`));
fs.mkdirSync(OUT, { recursive: true });
const write = (name, data) => fs.writeFileSync(path.join(OUT, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
const sumUp = (ms, codes, windowS, raw) => {
  const sorted = [...ms].sort((a, b) => a - b);
  const errors = Object.entries(codes).filter(([c]) => c !== '200').reduce((n, [, v]) => n + v, 0);
  return { tool, image: IMAGES[tool], vus, durationS: duration, requests: sorted.length, windowS, rps: windowS ? sorted.length / windowS : null,
    minMs: sorted[0] ?? null, meanMs: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null, maxMs: sorted.at(-1) ?? null,
    p95Ms: percentile(sorted, 0.95), p99Ms: percentile(sorted, 0.99), errors, errorRate: sorted.length ? errors / sorted.length : null, statusCodes: codes, raw };
};
let summary;
try {
  const tokens = [];
  for (const u of users) tokens.push((await signIn(u.email, u.password)).idToken);
  fs.writeFileSync(path.join(work, 'tokens.csv'), `token\n${tokens.join('\n')}\n`, { mode: 0o600 });
  const docker = (args) => spawnSync('docker', ['run', '--rm', '--add-host', 'host.docker.internal:host-gateway', ...args], { stdio: 'inherit', timeout: (duration + 600) * 1000 });
  const target = `host.docker.internal`;

  if (tool === 'artillery') {
    const cycles = Math.max(1, Math.round(duration / 20)); // a 20-request cycle takes ~20 s at 1 s think time
    const yml = fs.readFileSync(path.join(HERE, 'artillery-baseline.yml'), 'utf8').replaceAll('__VUS__', String(vus)).replaceAll('__CYCLES__', String(cycles));
    if (/__\w+__/.test(yml)) throw new Error('unfilled placeholder in the Artillery plan');
    fs.writeFileSync(path.join(work, 'artillery.yml'), yml);
    write('artillery.yml', yml);
    const t0 = Date.now();
    const r = docker(['-e', `API_URL=http://${target}:${api.port}`, '--mount', `type=bind,source=${work},target=/scripts,readonly`,
      '--mount', `type=bind,source=${OUT},target=/out`, IMAGES.artillery, 'run', '--output', '/out/artillery-report.json', '/scripts/artillery.yml']);
    const rep = JSON.parse(fs.readFileSync(path.join(OUT, 'artillery-report.json'), 'utf8'));
    const agg = rep.aggregate;
    const codes = Object.fromEntries(Object.entries(agg.counters).filter(([k]) => k.startsWith('http.codes.')).map(([k, v]) => [k.slice(11), v]));
    const rt = agg.summaries['http.response_time'];
    const firstLast = agg.firstMetricAt && agg.lastMetricAt ? (agg.lastMetricAt - agg.firstMetricAt) / 1000 : null;
    summary = { tool, image: IMAGES.artillery, vus, durationS: duration, cycles, exitCode: r.status, requests: agg.counters['http.requests'] ?? 0, windowS: firstLast,
      rps: firstLast ? (agg.counters['http.requests'] ?? 0) / firstLast : null, minMs: rt?.min ?? null, meanMs: rt?.mean ?? null, maxMs: rt?.max ?? null,
      p95Ms: rt?.p95 ?? null, p99Ms: rt?.p99 ?? null, errors: Object.entries(codes).filter(([c]) => c !== '200').reduce((n, [, v]) => n + v, 0) + (agg.counters['vusers.failed'] ?? 0),
      statusCodes: codes, wallS: (Date.now() - t0) / 1000, note: 'Artillery reports percentiles from its own histograms; warm-up is not separated.' };
    summary.errorRate = summary.requests ? summary.errors / summary.requests : null;
  } else {
    const r = docker(['--mount', `type=bind,source=${work},target=/scripts,readonly`, '--mount', `type=bind,source=${HERE},target=/plan,readonly`,
      '--mount', `type=bind,source=${OUT},target=/out`, IMAGES.jmeter, '-n', '-t', '/plan/jmeter-baseline.jmx', '-l', '/out/results.jtl', '-j', '/out/jmeter.log',
      `-Jhost=${target}`, `-Jport=${api.port}`, `-Jvus=${vus}`, `-Jduration=${duration}`, '-Jtokens=/scripts/tokens.csv',
      '-Jjmeter.save.saveservice.output_format=csv', '-Jjmeter.save.saveservice.print_field_names=true']);
    const [header, ...lines] = fs.readFileSync(path.join(OUT, 'results.jtl'), 'utf8').trim().split(/\r?\n/);
    const cols = header.split(',');
    const iT = cols.indexOf('timeStamp'), iE = cols.indexOf('elapsed'), iC = cols.indexOf('responseCode');
    const rows = lines.map((l) => l.split(',')).filter((c) => c.length >= cols.length - 2);
    const codes = {};
    for (const c of rows) codes[c[iC]] = (codes[c[iC]] ?? 0) + 1;
    const ts = rows.map((c) => Number(c[iT]));
    const windowS = ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / 1000 : 0;
    summary = { ...sumUp(rows.map((c) => Number(c[iE])), codes, windowS, 'results.jtl'), exitCode: r.status, note: 'JMeter elapsed time per sample; warm-up is not separated.' };
  }
  if (!summary.requests) throw new Error(`${tool} sent no requests (exit code ${summary.exitCode})`);
} catch (e) {
  summary = { tool, image: IMAGES[tool], error: e.message };
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

// A qa-env results file so the orchestrator sees this run produced output.
write('summary.json', summary);
const f = (x, d = 1) => (x === null || x === undefined ? 'N/A' : Number(x).toFixed(d));
write('summary.md', `# ${tool} local baseline cross-check

${summary.error ? `Failed: ${summary.error}` : `| Measure | Value |
|---|---|
| Image | ${summary.image} |
| Virtual users | ${vus} |
| Requests | ${summary.requests} |
| First-to-last request | ${f(summary.windowS)} s |
| Requests per second | ${f(summary.rps)} |
| Latency min / mean / max | ${f(summary.minMs)} / ${f(summary.meanMs)} / ${f(summary.maxMs)} ms |
| Latency p95 / p99 | ${f(summary.p95Ms)} / ${f(summary.p99Ms)} ms |
| Errors | ${summary.errors} (${f((summary.errorRate ?? 0) * 100, 2)}%) |
| Status codes | ${JSON.stringify(summary.statusCodes)} |

${summary.note} The reported baseline is k6 (api-baseline.yml).`}
`);
fs.writeFileSync(path.join(OUT, `${tool}.results.json`), JSON.stringify({ note: 'local cross-check marker; not a QA contract result' }));
console.log(fs.readFileSync(path.join(OUT, 'summary.md'), 'utf8'));
process.exit(summary.error ? 3 : summary.errors ? 1 : 0);
