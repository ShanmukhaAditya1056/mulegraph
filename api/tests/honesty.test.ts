import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, as, db } from './helpers';
import { groupRings } from '../src/lib/rings';

const me = as('honesty-user');
const mlAnswers = (status: number, body: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
afterEach(() => vi.unstubAllGlobals());

describe('Rings', () => {
  it('are groups of 3 or more linked accounts, biggest first', () => {
    expect(groupRings([['a', 'b'], ['x', 'y'], ['y', 'z'], ['p', 'q'], ['z', 'w'], ['b', 'c'], ['a', 'c'], ['s', 's']]).map((g) => [...g].sort())).toEqual([
      ['w', 'x', 'y', 'z'],
      ['a', 'b', 'c'],
    ]);
    expect(groupRings([])).toEqual([]);
  });
});

describe('Dashboard figures', () => {
  it('count High accounts and real rings of suspects', async () => {
    const stats = async () => (await api().get('/api/dashboard/stats').set(me).expect(200)).body.kpis;
    expect(await stats()).toMatchObject({ riskAccounts: 1, suspiciousNetworks: 0 });
    // Three Medium accounts (0.9 from the model) paying each other on the newest day.
    try {
      await db(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
                SELECT 'RING' || s, s, r, 10, (SELECT MAX(timestamp) FROM transactions), s || '@upi', 'P2P', 'ring-test'
                FROM (VALUES ('R1', 'R2'), ('R2', 'R3')) v(s, r)`);
      await db(`INSERT INTO model_results (account_id, fusion_score, is_anomaly) SELECT a, 0.9, true FROM unnest(ARRAY['R1', 'R2', 'R3']) a`);
      await db('REFRESH MATERIALIZED VIEW account_risk');
      expect(await stats()).toMatchObject({ riskAccounts: 1, suspiciousNetworks: 1 });
    } finally {
      await db(`DELETE FROM transactions WHERE source = 'ring-test'`);
      await db(`DELETE FROM model_results WHERE account_id IN ('R1', 'R2', 'R3')`);
      await db(`DELETE FROM accounts WHERE account_id IN ('R1', 'R2', 'R3')`);
      await db('REFRESH MATERIALIZED VIEW account_risk');
    }
  });
});

describe('Account data', () => {
  it('never returns the answer key, and gives network accounts their tier', async () => {
    const account = await api().get('/api/accounts/MULE01').set(me).expect(200);
    const network = await api().get('/api/accounts/MULE01/network').set(me).expect(200);
    expect(JSON.stringify([account.body, network.body])).not.toMatch(/is_?mule/i);
    const ends = network.body.edges.flatMap((e: any) => [e.source, e.target]);
    expect(ends.find((n: any) => n.id === 'MULE01').tier).toBe('high');
    expect(ends.find((n: any) => n.id === 'S01').tier).toBe('low');
  });
});

describe('Model results', () => {
  it('pass on what the ML service reports', async () => {
    mlAnswers(200, { model: 'Test Forest', comparison: [] });
    expect((await api().get('/api/model/metrics').set(me).expect(200)).body).toEqual({ model: 'Test Forest', comparison: [] });
  });

  it('are refused, not made up, when the ML service is down', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('refused'); });
    await api().get('/api/model/metrics').set(me).expect(503);
    await api().get('/api/analysis/MULE01').set(me).expect(500);
  });

  it('give no score for an account that was not scored', async () => {
    mlAnswers(404, { detail: 'unknown' });
    expect((await api().get('/api/analysis/N01').set(me).expect(200)).body).toEqual({ id: 'N01', scored: false, explanations: [] });
  });
});

describe('Removed fakes', () => {
  it.each([
    ['post', '/api/analysis/transaction'],
    ['post', '/api/analysis/account'],
    ['post', '/api/analysis/network'],
    ['post', '/api/analysis/fast-scan'],
    ['post', '/api/incidents/1/evidence'],
    ['get', '/api/networks/1/money-flow'],
    ['post', '/api/transactions/analyze'],
    ['get', '/api/alerts'],
    ['get', '/api/reports'],
    ['get', '/api/investigations'],
  ] as const)('%s %s is gone', async (method, path) => {
    await (api() as any)[method](path).set(me).send({}).expect(404);
  });
});
