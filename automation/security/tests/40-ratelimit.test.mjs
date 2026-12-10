// Per-investigator rate limit (api/src/app.ts: 300 requests per 15 minutes, keyed by Firebase uid).
// Uses the dedicated "limiter" QA user, whose budget no other file spends. Runs last.
import { describe, expect, afterAll } from 'vitest';
import { kase, get, tokenFor, newAnalyst, closeAll } from '../lib/qa.mjs';

const LIMIT = 300;
afterAll(closeAll);

describe('rate limit', () => {
  let limited;
  kase({
    id: 'API-RATELIMIT-THRESHOLD-001', feature: 'API-RATELIMIT', module: 'Platform', priority: 'P1', tags: ['security', 'critical', 'regression'], roles: ['analyst'],
    title: `Request ${LIMIT + 1} in the window is refused with 429 and rate-limit headers`, timeout: 120_000,
    steps: [`Send ${LIMIT} GET /api/me requests as the limiter user`, 'Send one more'], fixtureRef: 'user:limiter',
    expected: `first ${LIMIT} return 200 with RateLimit headers counting down; request ${LIMIT + 1} returns 429 with a message`,
  }, async (_c, observe) => {
    const token = await tokenFor('limiter');
    const statuses = [];
    let lastHeaders;
    for (let i = 0; i < LIMIT; i += 25) {
      const batch = await Promise.all(Array.from({ length: Math.min(25, LIMIT - i) }, () => get('/api/me', { as: token })));
      statuses.push(...batch.map((r) => r.status));
      lastHeaders = batch.at(-1).headers;
    }
    limited = await get('/api/me', { as: token });
    observe({ ok: statuses.filter((s) => s === 200).length, other: statuses.filter((s) => s !== 200), ratelimit: lastHeaders.get('ratelimit'), final: limited.status, body: limited.body });
    expect(statuses.filter((s) => s === 200)).toHaveLength(LIMIT);
    expect(lastHeaders.get('ratelimit') ?? lastHeaders.get('ratelimit-remaining')).toBeTruthy();
    expect(limited.status).toBe(429);
    expect(limited.body.error).toMatch(/Too many requests/);
  });

  kase({
    id: 'API-RATELIMIT-PER-USER-001', feature: 'API-RATELIMIT', module: 'Platform', priority: 'P1', tags: ['security', 'regression'], roles: ['analyst'],
    title: 'One investigator hitting the limit does not block another on the same network',
    steps: ['After the limiter user is refused', 'GET /api/me as a different analyst from the same IP'], fixtureRef: 'user:limiter',
    expected: 'the other analyst gets 200',
  }, async (_c, observe) => {
    expect(limited?.status, 'depends on API-RATELIMIT-THRESHOLD-001').toBe(429);
    const other = await newAnalyst('ratelimit-other');
    const r = await get('/api/me', { as: other.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(200);
  });

  kase({
    id: 'API-RATELIMIT-AUTH-FIRST-001', feature: 'API-RATELIMIT', module: 'Platform', priority: 'P3', tags: ['security', 'regression'], roles: ['guest'],
    title: 'Unauthenticated requests are refused before they reach the limiter',
    steps: ['GET /api/me without a token while the limiter user is limited'], fixtureRef: null,
    expected: '401 (not 429): guests cannot consume or probe an investigator budget',
  }, async (_c, observe) => {
    const r = await get('/api/me');
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(401);
  });
});
