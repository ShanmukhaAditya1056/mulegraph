import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { api, as, db } from './helpers';

// Every route that reads or changes data. All must refuse requests without a sign-in.
const PROTECTED: [method: 'get' | 'post', path: string][] = [
  ['get', '/api/me'],
  ['get', '/api/me/summary'],
  ['get', '/api/me/activity'],
  ['post', '/api/me/activity'],
  ['get', '/api/dashboard/stats'],
  ['get', '/api/dashboard/recent-transactions'],
  ['get', '/api/dashboard/weekly-volume'],
  ['get', '/api/dashboard/alerts'],
  ['get', '/api/transactions'],
  ['get', '/api/accounts/search'],
  ['get', '/api/accounts/lookup?q=MULE01'],
  ['get', '/api/accounts/MULE01'],
  ['get', '/api/accounts/MULE01/network'],
  ['get', '/api/incidents'],
  ['post', '/api/incidents'],
  ['get', '/api/incidents/CAS-1000'],
  ['get', '/api/networks/1'],
  ['get', '/api/evidence/1'],
  ['post', '/api/evidence'],
  ['get', '/api/admin/users'],
  ['get', '/api/admin/organizations'],
  ['post', '/api/admin/organizations'],
  ['post', '/api/simulate/start'],
  ['post', '/api/simulate/stop'],
];

describe('Sign-in is required', () => {
  it('health check is open', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it.each(PROTECTED)('%s %s returns 401 without a token', async (method, path) => {
    const res = await api()[method](path);
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });

  it('an invalid or expired token returns 401', async () => {
    const res = await api().get('/api/me').set('Authorization', 'Bearer forged-token');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/expired or invalid/i);
  });

  it('a non-Bearer authorization header is treated as signed out', async () => {
    const res = await api().get('/api/me').set('Authorization', 'Basic dXNlcjpwYXNz');
    expect(res.status).toBe(401);
  });

  it('an unverified email gets 403 email_not_verified', async () => {
    const res = await api().get('/api/me').set('Authorization', 'Bearer unverified:sec-unverified');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('email_not_verified');
    const users = await db('SELECT 1 FROM users WHERE firebase_uid = $1', ['sec-unverified']);
    expect(users.rowCount).toBe(0);
  });

  it('a verified user is let in and stored once, without a role', async () => {
    const first = await api().get('/api/me').set(as('new-sec-ok'));
    const second = await api().get('/api/me').set(as('new-sec-ok'));
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ uid: 'new-sec-ok', email: 'new-sec-ok@test.local', role: null, orgId: null, active: true });
    expect(second.body.id).toBe(first.body.id);
    const users = await db('SELECT COUNT(*)::int AS n FROM users WHERE firebase_uid = $1', ['new-sec-ok']);
    expect(users.rows[0].n).toBe(1);
  });

  it('several first requests at once all succeed and store one user', async () => {
    for (const round of [1, 2, 3, 4, 5]) {
      const uid = `sec-parallel-${round}`;
      const all = await Promise.all([1, 2, 3, 4, 5, 6].map(() => api().get('/api/me').set(as(uid))));
      expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
      expect(new Set(all.map((r) => r.body.id)).size).toBe(1);
    }
  });
});

describe('Abuse protection', () => {
  it('rejects request bodies over 100kb with 413', async () => {
    const res = await api()
      .post('/api/incidents')
      .set(as('sec-big'))
      .send({ user_id: 'X', incident_type: 'Fraud', description: 'x'.repeat(150_000) });
    expect(res.status).toBe(413);
  });

  it('rate limits each investigator separately (429 after the limit)', async () => {
    const limited = request(createApp({ rateLimitPerWindow: 5 }));
    for (let i = 0; i < 5; i++) {
      expect((await limited.get('/api/me').set(as('sec-rl-a'))).status).toBe(200);
    }
    const blocked = await limited.get('/api/me').set(as('sec-rl-a'));
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/too many requests/i);
    // Someone else on the same network is unaffected.
    expect((await limited.get('/api/me').set(as('sec-rl-b'))).status).toBe(200);
  });

  it('sends security headers (helmet)', async () => {
    const res = await api().get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows the web app origin and no other (CORS)', async () => {
    const ok = await api().get('/api/health').set('Origin', 'http://localhost:5173');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    const evil = await api().get('/api/health').set('Origin', 'https://evil.example');
    expect(evil.headers['access-control-allow-origin']).not.toBe('https://evil.example');
  });

  it.each([
    "' OR 1=1 --",
    "MULE01'; DROP TABLE transactions; --",
    '%_\\',
  ])('search text is never run as SQL: %s', async (q) => {
    const res = await api().get('/api/accounts/search').query({ q }).set(as('sec-sql'));
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
    const still = await db('SELECT COUNT(*)::int AS n FROM transactions');
    expect(still.rows[0].n).toBeGreaterThan(0);
  });
});
