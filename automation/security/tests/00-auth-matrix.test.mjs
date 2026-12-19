// Endpoint x role matrix: every protected endpoint, read from the API source, must refuse a
// guest (401) and an account whose email is not verified (403 email_not_verified). One case
// per endpoint and role: a route registered before the auth gate would fail exactly one case.
import { describe, expect } from 'vitest';
import { buildInventory, samplePath } from '../lib/inventory.mjs';
import { kase, call, tokenFor, closeAll } from '../lib/qa.mjs';
import { afterAll } from 'vitest';

const { endpoints } = buildInventory();
const isProtected = (e) => e.auth !== 'none';
// For machines, not people: each has its own key (or, for /metrics, a token or a local caller).
const isMachine = (e) => e.path.startsWith('/api/ingest') || e.path.startsWith('/api/partner') || e.path === '/metrics';
/** Stable id part from the route, e.g. GET /api/accounts/:id/network -> GET-ACCOUNTS-ID-NETWORK. */
const slug = (e) => `${e.method}-${e.path.replace(/^\/api\//, '').replace(/:/g, '').split(/[/-]/).filter(Boolean).join('-')}`.toUpperCase();
const send = (e, as) => call(e.method, samplePath(e.path, e.path.includes('incidents') ? 'CASE-QA-001' : 'MULE01'), { as, body: e.method === 'GET' ? undefined : {} });

afterAll(closeAll);

describe('auth matrix: guest', () => {
  for (const e of endpoints.filter(isProtected)) {
    kase({
      id: `API-GUEST-${slug(e)}-001`, feature: 'API-AUTH', module: 'Auth', priority: 'P1',
      title: `Guest gets 401 from ${e.method} ${e.path}`, tags: ['security', 'critical', 'regression'], roles: ['guest'],
      preconditions: 'No Authorization header', steps: [`${e.method} ${e.path} without a token`],
      fixtureRef: null, expected: '401 with an error message, no data',
    }, async (_ctx, observe) => {
      const r = await send(e, null);
      observe(`HTTP ${r.status} ${r.text.slice(0, 120)}`);
      expect(r.status).toBe(401);
      expect(r.body?.error).toBeTruthy();
    });
  }
});

describe('auth matrix: unverified email', () => {
  for (const e of endpoints.filter(isProtected)) {
    kase({
      id: `API-UNVERIFIED-${slug(e)}-001`, feature: 'API-AUTH', module: 'Auth', priority: 'P1',
      title: `Unverified account gets 403 from ${e.method} ${e.path}`, tags: ['security', 'critical', 'regression'], roles: ['unverified'],
      preconditions: 'Emulator user with emailVerified=false', steps: [`${e.method} ${e.path} with the unverified user's ID token`],
      fixtureRef: 'user:unverified', expected: '403 with code email_not_verified',
    }, async (_ctx, observe) => {
      const r = await send(e, 'unverified');
      observe(`HTTP ${r.status} ${r.text.slice(0, 120)}`);
      expect(r.status).toBe(403);
      expect(r.body?.code).toBe('email_not_verified');
    });
  }
});

describe('auth matrix: open endpoints', () => {
  for (const e of endpoints.filter((x) => !isProtected(x) && !isMachine(x))) {
    kase({
      id: `API-OPEN-${slug(e)}-001`, feature: 'API-HEALTH', module: 'Platform', priority: 'P2',
      title: `${e.method} ${e.path} is reachable without signing in`, tags: ['smoke', 'regression'], roles: ['guest'],
      steps: [`${e.method} ${e.path} without a token`], fixtureRef: null, expected: '200 with status ok',
    }, async (_ctx, observe) => {
      const r = await send(e, null);
      observe(`HTTP ${r.status} ${r.text.slice(0, 120)}`);
      expect(r.status).toBe(200);
      expect(r.body?.status).toBe('ok');
    });
  }
});

describe('auth matrix: machine endpoints', () => {
  for (const e of endpoints.filter((x) => isMachine(x) && x.path !== '/metrics')) {
    kase({
      id: `API-KEY-${slug(e)}-001`, feature: 'API-AUTH', module: 'Auth', priority: 'P1',
      title: `${e.method} ${e.path} refuses a caller without its key`, tags: ['security', 'critical', 'regression'], roles: ['guest'],
      steps: [`${e.method} ${e.path} without a key`], fixtureRef: null, expected: '401 (wrong key) or 503 (no key configured), no data',
    }, async (_ctx, observe) => {
      const r = await send(e, null);
      observe(`HTTP ${r.status} ${r.text.slice(0, 120)}`);
      expect([401, 503]).toContain(r.status);
      expect(r.body?.error).toBeTruthy();
    });
  }
});

// Sanity: the matrix covers what the source declares (guards against a parser regression).
kase({
  id: 'API-INVENTORY-PARSE-001', feature: 'API-AUTH', module: 'Auth', priority: 'P2',
  title: 'Endpoint inventory parsed from source matches the routes the API serves', tags: ['regression'], roles: ['analyst'],
  steps: ['Parse api/src for routes', 'Call each GET route as a verified analyst', 'No parsed route returns 404 "Cannot GET"'],
  fixtureRef: 'seed:MULE01', expected: 'Every parsed GET route is registered (no Express "Cannot GET" 404)',
}, async (_ctx, observe) => {
  await tokenFor('analystA');
  const unknown = [];
  for (const e of endpoints.filter((x) => x.method === 'GET')) {
    const r = await send(e, 'analystA');
    if (r.status === 404 && /Cannot GET/.test(r.text)) unknown.push(e.path);
  }
  observe(`${endpoints.length} routes parsed; unregistered: ${unknown.join(', ') || 'none'}`);
  expect(endpoints.length).toBeGreaterThan(30);
  expect(unknown).toEqual([]);
});
