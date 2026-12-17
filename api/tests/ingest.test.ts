import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, db } from './helpers';

// The stream is replaced by a recorder: these tests are about what the endpoint accepts and stores.
const published = vi.hoisted(() => ({ events: [] as any[], fail: false }));
vi.mock('../src/lib/streams', async (orig) => ({
  ...(await orig<typeof import('../src/lib/streams')>()),
  publishPayment: async (e: any) => {
    if (published.fail) throw new Error('Redis is down');
    published.events.push(e);
  },
}));

const KEY = { 'X-Ingest-Key': 'test-ingest-key' };
let n = 0;
const payment = (over: object = {}) => ({
  txn_id: `ING-${Date.now()}-${n++}`, sender_id: 'ING_A', receiver_id: 'ING_B', amount: 2500,
  event_time: '2026-12-01T10:00:00+05:30', upi_id: 'ing_a@okaxis', channel: 'upi', ...over,
});

afterAll(async () => {
  await db(`DELETE FROM transaction_scores WHERE txn_id LIKE 'ING-%'`);
  await db(`DELETE FROM transactions WHERE transaction_id LIKE 'ING-%'`);
  await db(`DELETE FROM accounts WHERE account_id IN ('ING_A', 'ING_B')`);
});

beforeEach(() => {
  published.events.length = 0;
  published.fail = false;
});

describe('POST /api/ingest/transactions', () => {
  it('needs the ingest key, not a person signing in', async () => {
    await api().post('/api/ingest/transactions').send(payment()).expect(401);
    await api().post('/api/ingest/transactions').set('X-Ingest-Key', 'wrong').send(payment()).expect(401);
    await api().post('/api/ingest/transactions').set('Authorization', 'Bearer verified:someone').send(payment()).expect(401);
    expect(published.events).toHaveLength(0);
  });

  it('is switched off when no key is configured', async () => {
    const key = process.env.INGEST_API_KEY;
    delete process.env.INGEST_API_KEY;
    try {
      await api().post('/api/ingest/transactions').set(KEY).send(payment()).expect(503);
    } finally {
      process.env.INGEST_API_KEY = key;
    }
  });

  it('refuses payments that make no sense', async () => {
    for (const bad of [{ amount: -5 }, { amount: 0 }, { sender_id: 'ING_B' }, { txn_id: '' }, { event_time: 'yesterday' }]) {
      await api().post('/api/ingest/transactions').set(KEY).send(payment(bad)).expect(400);
    }
    await api().post('/api/ingest/transactions').set(KEY).send({ transactions: [] }).expect(400);
    expect(published.events).toHaveLength(0);
  });

  it('stores the payment once, registers its accounts and puts it on the stream', async () => {
    const p = payment();
    const res = await api().post('/api/ingest/transactions').set(KEY).send(p).expect(202);
    expect(res.body).toEqual({ accepted: 1, duplicate: 0, republished: 0 });
    const row = (await db('SELECT * FROM transactions WHERE transaction_id = $1', [p.txn_id])).rows[0];
    expect(Number(row.amount)).toBe(2500);
    expect(row.ingested_at).not.toBeNull();
    expect(row.channel).toBe('upi');
    expect((await db(`SELECT count(*)::int AS n FROM accounts WHERE account_id IN ('ING_A', 'ING_B')`)).rows[0].n).toBe(2);
    expect(published.events).toHaveLength(1);
    expect(published.events[0]).toMatchObject({ txn_id: p.txn_id, sender_id: 'ING_A', amount: 2500, ts: new Date(p.event_time).getTime() });
  });

  it('scores a payment sent twice once: the second is a duplicate once it has a score', async () => {
    const p = payment();
    await api().post('/api/ingest/transactions').set(KEY).send(p).expect(202);
    // Not scored yet: the first publish may have been lost, so it goes on the stream again.
    const again = await api().post('/api/ingest/transactions').set(KEY).send(p).expect(202);
    expect(again.body.republished).toBe(1);
    await db(`INSERT INTO transaction_scores (txn_id, account_id, side, rule_score, blended, tier, config_version, score_source)
              VALUES ($1, 'ING_A', 'sender', 0, 0, 'Low', 1, 'rules_only')`, [p.txn_id]);
    const third = await api().post('/api/ingest/transactions').set(KEY).send(p).expect(202);
    expect(third.body).toEqual({ accepted: 0, duplicate: 1, republished: 0 });
    expect((await db('SELECT count(*)::int AS n FROM transactions WHERE transaction_id = $1', [p.txn_id])).rows[0].n).toBe(1);
    expect(published.events).toHaveLength(2);
  });

  it('takes a batch', async () => {
    const batch = [payment(), payment(), payment()];
    const res = await api().post('/api/ingest/transactions').set(KEY).send({ transactions: batch }).expect(202);
    expect(res.body.accepted).toBe(3);
    expect(published.events).toHaveLength(3);
  });

  it('answers 503 when the stream is down, keeps the payment, and publishes it on the retry', async () => {
    const p = payment();
    published.fail = true;
    await api().post('/api/ingest/transactions').set(KEY).send(p).expect(503);
    expect((await db('SELECT count(*)::int AS n FROM transactions WHERE transaction_id = $1', [p.txn_id])).rows[0].n).toBe(1);
    published.fail = false;
    const retry = await api().post('/api/ingest/transactions').set(KEY).send(p).expect(202);
    expect(retry.body.republished).toBe(1);
    expect(published.events).toHaveLength(1);
  });
});
