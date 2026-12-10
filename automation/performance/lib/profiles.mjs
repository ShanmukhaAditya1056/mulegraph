// Load profiles, request mix and pacing. One source for the runner, the user-pool plan and
// the k6 script (the runner writes the resolved profile to run-config.json for k6).

/** Closed model: each VU sends one request, then sleeps a uniform random think time. */
export const PACING = { thinkMinS: 0.5, thinkMaxS: 1.5 };

/**
 * Request mix: 20 slots, iteration i uses slot i % 20, so the mix is exact, not sampled.
 * Weights are an assumption about analyst usage (dashboard, search, account and case
 * views), not measured production traffic.
 */
export const ENDPOINTS = [
  { key: 'health', method: 'GET', name: '/api/health', weight: 1, auth: false, paths: ['/api/health'] },
  { key: 'accounts_search', method: 'GET', name: '/api/accounts/search', weight: 4,
    paths: ['/api/accounts/search?q=&tier=all', '/api/accounts/search?q=MULE&tier=high', '/api/accounts/search?q=okaxis&tier=all', '/api/accounts/search?q=V0&tier=low'] },
  { key: 'account_by_id', method: 'GET', name: '/api/accounts/:id', weight: 3, paths: ['/api/accounts/MULE01'] },
  { key: 'transactions', method: 'GET', name: '/api/transactions', weight: 4,
    paths: ['/api/transactions?page=1&search=', '/api/transactions?page=2&search=', '/api/transactions?page=1&search=MULE01'] },
  { key: 'incidents', method: 'GET', name: '/api/incidents', weight: 3, paths: ['/api/incidents?page=1'] },
  { key: 'dashboard_stats', method: 'GET', name: '/api/dashboard/stats', weight: 3, paths: ['/api/dashboard/stats'] },
  { key: 'me_summary', method: 'GET', name: '/api/me/summary', weight: 2, paths: ['/api/me/summary'] },
];

const constant = (vus, duration) => ({ executor: 'constant-vus', vus, duration });
const ramping = (stages) => ({ executor: 'ramping-vus', startVUs: 0, stages });
const WARMUP = { vus: 20, duration: '15s' };

/**
 * `expect` is what the profile must be; the configured profile is checked against it
 * before the run (PERF-<P>-001), so a run labelled "baseline" really is 100 VUs for 60 s.
 */
export const PROFILES = {
  smoke: {
    description: 'Pull-request check: 5 VUs for 15 s',
    warmup: { vus: 2, duration: '5s' }, measure: constant(5, '15s'), expect: { peakVUs: 5, measureS: 15 },
  },
  baseline: {
    description: '100 concurrent VUs continuously for a 60 s measurement window (seed and warm-up excluded)',
    warmup: WARMUP, measure: constant(100, '60s'), expect: { peakVUs: 100, measureS: 60 },
  },
  stress: {
    description: 'Manual only: steps of 200, 500 and 1000 VUs (60 s hold each, 30 s ramps)',
    warmup: WARMUP,
    measure: ramping([
      { duration: '30s', target: 200 }, { duration: '60s', target: 200 },
      { duration: '30s', target: 500 }, { duration: '60s', target: 500 },
      { duration: '30s', target: 1000 }, { duration: '60s', target: 1000 },
      { duration: '30s', target: 0 },
    ]),
    expect: { peakVUs: 1000, holds: [200, 500, 1000] },
  },
  spike: {
    description: 'Manual only: 50 VUs, spike to 500 in 10 s, hold 30 s, drop to 50 and watch recovery for 60 s',
    warmup: WARMUP,
    measure: ramping([
      { duration: '10s', target: 50 }, { duration: '30s', target: 50 },
      { duration: '10s', target: 500 }, { duration: '30s', target: 500 },
      { duration: '10s', target: 50 }, { duration: '60s', target: 50 },
      { duration: '10s', target: 0 },
    ]),
    expect: { peakVUs: 500, holds: [50, 500, 50] },
  },
  endurance: {
    description: 'Manual only: 100 VUs for 30 minutes',
    warmup: WARMUP, measure: constant(100, '30m'), expect: { peakVUs: 100, measureS: 1800 },
  },
};

export const seconds = (d) => {
  const m = String(d).match(/^(\d+(?:\.\d+)?)(ms|s|m|h)$/);
  if (!m) throw new Error(`bad duration "${d}"`);
  return Number(m[1]) * { ms: 0.001, s: 1, m: 60, h: 3600 }[m[2]];
};

/** Peak VUs, measurement length and VU-seconds of a scenario. */
export function shape(scenario) {
  if (scenario.executor === 'constant-vus') {
    const s = seconds(scenario.duration);
    return { peakVUs: scenario.vus, measureS: s, vuSeconds: scenario.vus * s, holds: [scenario.vus] };
  }
  let vus = scenario.startVUs ?? 0, total = 0, vuSeconds = 0, peak = vus;
  const holds = [];
  for (const st of scenario.stages) {
    const s = seconds(st.duration);
    vuSeconds += ((vus + st.target) / 2) * s;
    if (st.target === vus && s > 0) holds.push(vus);
    vus = st.target; total += s; peak = Math.max(peak, vus);
  }
  return { peakVUs: peak, measureS: total, vuSeconds, holds };
}

/** Applies optional overrides (PERF_PROFILE_OVERRIDES JSON) and checks the result against `expect`. */
export function resolveProfile(name, overridesJson) {
  const base = PROFILES[name];
  if (!base) throw new Error(`unknown profile "${name}" (use ${Object.keys(PROFILES).join(', ')})`);
  const overrides = overridesJson ? JSON.parse(overridesJson) : {};
  const profile = {
    name, description: base.description, expect: base.expect,
    warmup: { ...base.warmup, ...(overrides.warmup ?? {}) },
    measure: { ...base.measure, ...(overrides.measure ?? {}) },
    pacing: { ...PACING, ...(overrides.pacing ?? {}) },
    overridden: Object.keys(overrides).length > 0,
  };
  const s = shape(profile.measure);
  const problems = [];
  if (s.peakVUs !== base.expect.peakVUs) problems.push(`peak VUs ${s.peakVUs}, expected ${base.expect.peakVUs}`);
  if (base.expect.measureS !== undefined && s.measureS !== base.expect.measureS) problems.push(`measurement ${s.measureS} s, expected ${base.expect.measureS} s`);
  if (base.expect.holds && JSON.stringify(s.holds) !== JSON.stringify(base.expect.holds)) problems.push(`holds at ${s.holds.join('/')} VUs, expected ${base.expect.holds.join('/')}`);
  if (!(profile.pacing.thinkMinS > 0) || profile.pacing.thinkMaxS < profile.pacing.thinkMinS) problems.push('think time must be > 0 and min <= max');
  if (!(profile.warmup.vus >= 1) || !(seconds(profile.warmup.duration) > 0)) problems.push('warm-up needs >= 1 VU and a duration');
  return { profile, shape: s, problems };
}

// ---------- user pool: keep every user under the per-user rate limit ----------
export const RATE_LIMIT = { perUser: 300, windowS: 15 * 60 };
/** Requests per user reserved for target validation and slack (round-robin is not perfectly even). */
export const PER_USER_BUDGET = 250;

/**
 * Upper bound of requests in any 15-minute window. Every iteration sleeps at least thinkMinS,
 * so one VU sends at most 1/thinkMinS requests per second, whatever the latency. Requests are
 * spread round-robin over the pool by global iteration number, so the busiest user gets at most
 * ceil(total / N) requests.
 */
export function planUsers(profile, shp) {
  const warmVuS = profile.warmup.vus * seconds(profile.warmup.duration);
  const totalVuS = warmVuS + shp.vuSeconds;
  const windowVuS = Math.min(totalVuS, Math.max(shp.peakVUs, profile.warmup.vus) * RATE_LIMIT.windowS);
  const inFlight = Math.max(shp.peakVUs, profile.warmup.vus);
  const maxRequests = Math.ceil(windowVuS / profile.pacing.thinkMinS) + inFlight;
  const users = Math.max(2, Math.ceil(maxRequests / PER_USER_BUDGET));
  return {
    users, maxRequestsPerWindow: maxRequests, perUserBudget: PER_USER_BUDGET, rateLimit: RATE_LIMIT,
    math: `VU-seconds in any 15-min window <= min(${totalVuS.toFixed(0)} total, ${inFlight} VUs x 900 s) = ${windowVuS.toFixed(0)}; `
      + `/ min think ${profile.pacing.thinkMinS} s + ${inFlight} in flight = ${maxRequests} requests max; `
      + `/ ${PER_USER_BUDGET} per user (limit ${RATE_LIMIT.perUser}/15 min, rest reserved) = ${users} users`,
  };
}
