// Reads k6's raw JSON output (one line per sample, gzipped) and computes the reported numbers
// for the measurement window (scenario=measure) only. Percentiles use k6's own method (linear
// interpolation between closest ranks), so they can be reconciled with the k6 summary export.
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';

export function percentile(sorted, p) {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const i = p * (sorted.length - 1);
  const lo = sorted[Math.floor(i)], hi = sorted[Math.ceil(i)];
  return lo + (hi - lo) * (i - Math.floor(i));
}

export async function readRaw(file) {
  const stream = fs.createReadStream(file);
  const input = file.endsWith('.gz') ? stream.pipe(zlib.createGunzip()) : stream;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  const requests = []; // { t, ms, status, endpoint, scenario, ok, url, method, error }
  const checks = { warmup: [0, 0], measure: [0, 0] }; // [passes, total]
  for await (const line of rl) {
    if (!line.includes('"type":"Point"')) continue;
    const s = JSON.parse(line);
    if (s.type !== 'Point') continue;
    const tags = s.data.tags || {};
    if (s.metric === 'http_req_duration') {
      requests.push({
        t: Date.parse(s.data.time), ms: s.data.value, status: Number(tags.status), endpoint: tags.endpoint,
        scenario: tags.scenario, ok: tags.expected_response === 'true', url: tags.url, method: tags.method, error: tags.error_code ?? null,
        time: s.data.time,
      });
    } else if (s.metric === 'checks' && checks[tags.scenario]) {
      checks[tags.scenario][0] += s.data.value;
      checks[tags.scenario][1] += 1;
    }
  }
  return { requests, checks };
}

function stats(reqs, windowS) {
  const ms = reqs.map((r) => r.ms).sort((a, b) => a - b);
  const errors = reqs.filter((r) => !r.ok).length;
  const statuses = {};
  for (const r of reqs) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  return {
    requests: reqs.length,
    rps: windowS > 0 ? reqs.length / windowS : null,
    meanMs: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null,
    minMs: ms.length ? ms[0] : null,
    medMs: percentile(ms, 0.5),
    p90Ms: percentile(ms, 0.9),
    p95Ms: percentile(ms, 0.95),
    p99Ms: percentile(ms, 0.99),
    maxMs: ms.length ? ms[ms.length - 1] : null,
    errors,
    errorRate: reqs.length ? errors / reqs.length : null,
    rateLimited: statuses[429] ?? 0,
    statuses,
  };
}

export function analyze({ requests, checks }, endpoints) {
  const measure = requests.filter((r) => r.scenario === 'measure');
  const warmup = requests.filter((r) => r.scenario === 'warmup');
  // reduce, not Math.min(...xs): an endurance run has too many samples to spread.
  const t0 = measure.length ? measure.reduce((m, r) => Math.min(m, r.t), Infinity) : null;
  const t1 = measure.length ? measure.reduce((m, r) => Math.max(m, r.t), -Infinity) : null;
  const windowS = measure.length > 1 ? (t1 - t0) / 1000 : 0;
  const all = stats(measure, windowS);
  const perEndpoint = endpoints.map((e) => {
    const s = stats(measure.filter((r) => r.endpoint === e.key), windowS);
    return { key: e.key, name: e.name, weight: e.weight, share: all.requests ? s.requests / all.requests : null, ...s };
  });
  return {
    window: { start: t0 ? new Date(t0).toISOString() : null, end: t1 ? new Date(t1).toISOString() : null, seconds: windowS },
    all, perEndpoint,
    checks: { measure: { passes: checks.measure[0], total: checks.measure[1], rate: checks.measure[1] ? checks.measure[0] / checks.measure[1] : null },
      warmup: { passes: checks.warmup[0], total: checks.warmup[1] } },
    warmup: { requests: warmup.length, errors: warmup.filter((r) => !r.ok).length },
    sample: measure.slice(0, 300).concat(measure.filter((r) => !r.ok).slice(0, 100)),
  };
}
