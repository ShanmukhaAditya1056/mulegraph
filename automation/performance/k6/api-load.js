// MuleGraph API load script. Run by run.mjs, which writes PERF_CONFIG (profile, request mix,
// pacing, thresholds; no secrets) and PERF_TOKENS (a JSON array of emulator ID tokens, kept
// outside the results directory and deleted after the run).
//
// Two scenarios: `warmup` (excluded from every reported number) and `measure` (starts after
// warm-up ends). Every request is tagged with endpoint=<key>, so per-endpoint numbers come
// from tags, and scenario=<name>, so the measurement window is exactly the measure scenario.
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { SharedArray } from 'k6/data';

const config = JSON.parse(open(__ENV.PERF_CONFIG));
const tokens = new SharedArray('tokens', () => JSON.parse(open(__ENV.PERF_TOKENS)));
const API = __ENV.PERF_API_URL;

// 20 slots in proportion to the endpoint weights; iteration i uses slot i % 20.
const slots = [];
for (const e of config.endpoints) for (let i = 0; i < e.weight; i++) slots.push(e);

export const options = {
  scenarios: {
    warmup: { ...config.k6.warmup, exec: 'traffic', tags: { phase: 'warmup' } },
    measure: { ...config.k6.measure, exec: 'traffic', tags: { phase: 'measure' } },
  },
  thresholds: config.k6.thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)', 'count'],
  discardResponseBodies: true, // bodies are checked by target validation, outside the window
  userAgent: 'mulegraph-qa-perf/1.0',
};

export function traffic() {
  const it = exec.scenario.iterationInTest;
  const ep = slots[it % slots.length];
  const path = ep.paths[Math.floor(it / slots.length) % ep.paths.length];
  const params = { tags: { endpoint: ep.key, name: ep.name }, headers: {}, timeout: '30s' };
  // Round-robin over the token pool by global iteration number keeps every user far below
  // the API's per-user limit (300 requests / 15 min); see planUsers() in lib/profiles.mjs.
  if (ep.auth !== false) params.headers.Authorization = `Bearer ${tokens[it % tokens.length]}`;
  const res = http.get(`${API}${path}`, params);
  check(res, { 'status is 200': (r) => r.status === 200 }, { endpoint: ep.key });
  const p = config.pacing;
  sleep(p.thinkMinS + Math.random() * (p.thinkMaxS - p.thinkMinS));
}
