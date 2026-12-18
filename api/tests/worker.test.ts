import Redis from 'ioredis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pool from '../src/db/postgres';
import { ALERT_STREAM, DEAD_STREAM, newRedis, PaymentEvent, publishPayment, TXN_STREAM } from '../src/lib/streams';
import { ensureGroup, startConsumer } from '../src/worker/consumer';
import { writePayments } from '../src/worker/graphWriter';
import { MlScorer, resetMlBreaker, scoreWithMl } from '../src/worker/ml';
import { republishUnscored } from '../src/worker/reconcile';
import { forgetConfig, processPayment } from '../src/worker/scorer';

const waitFor = async (check: () => Promise<unknown>, ms = 3000) => {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
};
/** The test database is shared by every test file: leave nothing of this file's payments, accounts or alerts behind. */
afterAll(async () => {
  await pool.query(`DELETE FROM alerts WHERE account_id ~ '^W[A-Z]_'`);
  await pool.query(`DELETE FROM transaction_scores WHERE txn_id LIKE 'W-%'`);
  await pool.query(`DELETE FROM transactions WHERE transaction_id LIKE 'W-%'`);
  await pool.query(`DELETE FROM accounts WHERE account_id ~ '^W[A-Z]_'`);
  await pool.end();
});

/** Needs Redis (docker compose up -d redis). Without it these tests are skipped, and CI starts one. */
let redisUp = false;
beforeAll(async () => {
  const probe = new Redis(process.env.REDIS_URL!, { lazyConnect: true, maxRetriesPerRequest: 0, retryStrategy: () => null });
  redisUp = await probe.connect().then(() => true, () => false);
  probe.disconnect();
  if (!redisUp) console.warn('Redis is not running: worker tests skipped');
});

/** An `it` that skips itself when there is no Redis. */
const itRedis = (name: string, fn: () => Promise<void>) =>
  it(name, async (ctx) => {
    if (!redisUp) return ctx.skip();
    await fn();
  });

const T0 = Date.UTC(2026, 11, 1, 10, 0);
const min = 60_000;
let redis: Redis;
let seq = 0;

/** Saves the payment, as the ingest endpoint does, and returns its stream event. */
const save = async (s: string, r: string, amount: number, t: number, ing = Date.now()): Promise<PaymentEvent> => {
  const txn_id = `W-${Date.now()}-${seq++}`;
  await pool.query(
    `INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, ingested_at)
     VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
    [txn_id, s, r, amount, new Date(t), `${s.toLowerCase()}@okaxis`, ing]
  );
  return { txn_id, sender_id: s, receiver_id: r, amount, ts: t, ing };
};

const mlSays = (probability: number): MlScorer => async () => ({ probability, model_version: 'test-model@1' });
const mlDown: MlScorer = async () => null;
/** The model finds only `suspect` suspicious; everyone else looks ordinary to it. */
const mlSuspects = (suspect: string): MlScorer => async (id) => ({ probability: id === suspect ? 0.95 : 0.03, model_version: 'test-model@1' });

/** A hub account that ten people pay and that passes the money straight on. Returns the last event. */
const ring = async (hub: string, ml: MlScorer, payers = 10) => {
  let last: PaymentEvent | undefined;
  for (let k = 0; k < payers; k++) {
    const inbound = await save(`${hub}_P${k}`, hub, 5000, T0 + k * 5 * min);
    await processPayment({ pool, redis, ml }, inbound);
    last = await save(hub, `${hub}_EXIT`, 4750, T0 + (k * 5 + 3) * min);
    await processPayment({ pool, redis, ml }, last);
  }
  return last!;
};

const alertsFor = async (account: string) => (await pool.query('SELECT * FROM alerts WHERE account_id = $1', [account])).rows;
const streamTypes = async () => (await redis.xrange(ALERT_STREAM, '-', '+')).map(([, f]) => f[1]);

describe('scoring worker', () => {
  beforeAll(async () => {
    redis = newRedis();
    if (redisUp) await redis.connect();
  });
  beforeEach(async () => {
    if (!redisUp) return;
    await redis.flushdb();
    forgetConfig();
    resetMlBreaker();
  });

  itRedis('does not rate a tagged shop High for many payers when it keeps the money (section 15.9)', async () => {
    const shop = 'WT_SHOP';
    let last = await save('WT_C0', shop, 100, T0);
    await processPayment({ pool, redis, ml: mlSuspects(shop) }, last);
    const user = (await pool.query(`INSERT INTO users (firebase_uid, email, name) VALUES ('w-tagger', 'w-tagger@test.local', 'Tagger')
      ON CONFLICT (firebase_uid) DO UPDATE SET name = 'Tagger' RETURNING id`)).rows[0].id;
    await pool.query(`INSERT INTO account_tags (account_id, tag, reason, set_by, expires_at) VALUES ($1, 'merchant', 'Tea shop', $2, now() + interval '1 day')`, [shop, user]);
    await pool.query('DELETE FROM alerts WHERE account_id = $1', [shop]);
    for (let k = 1; k < 200; k++) {
      last = await save(`WT_C${k}`, shop, 100, T0 + k * min);
      await processPayment({ pool, redis, ml: mlSuspects(shop) }, last);
    }
    expect((await alertsFor(shop)).filter((a) => a.tier === 'High')).toEqual([]);
    await pool.query('DELETE FROM account_tags WHERE account_id = $1', [shop]);
  }, 60_000);
  afterAll(async () => {
    if (redisUp) await redis.flushdb();
    redis.disconnect();
  });

  itRedis('scores both accounts of a payment and saves how it got there', async () => {
    let e!: PaymentEvent;
    for (let k = 0; k < 3; k++) {
      e = await save('WA_SENDER', 'WA_RECEIVER', 1200, T0 + k * min);
      await processPayment({ pool, redis, ml: mlSays(0.2) }, e);
    }
    const rows = (await pool.query('SELECT * FROM transaction_scores WHERE txn_id = $1 ORDER BY side', [e.txn_id])).rows;
    expect(rows.map((r) => r.account_id)).toEqual(['WA_RECEIVER', 'WA_SENDER']);
    expect(rows[0]).toMatchObject({ side: 'receiver', tier: 'Low', score_source: 'blend', model_version: 'test-model@1', config_version: 1 });
    expect(Number(rows[0].ml_prob)).toBe(0.2);
    expect(rows[0].latency_ms).toBeGreaterThanOrEqual(0);
  });

  itRedis('asks the model about a busy account once every 5 seconds, not once per payment', async () => {
    const ml = vi.fn(mlSuspects('WJ_HUB'));
    await ring('WJ_HUB', ml, 6);
    const calls = ml.mock.calls.filter(([id]) => id === 'WJ_HUB').length;
    expect(calls).toBeLessThan(6); // the ring sends 12 payments through the hub in well under 5 s
    expect(calls).toBeGreaterThanOrEqual(1);
  });

  itRedis('does not ask the model about an account with fewer than 3 payments', async () => {
    const ml = vi.fn(mlSays(0.9));
    const first = await save('WI_A', 'WI_B', 500, T0);
    await processPayment({ pool, redis, ml }, first);
    expect(ml).not.toHaveBeenCalled();
    const row = (await pool.query('SELECT * FROM transaction_scores WHERE txn_id = $1 AND account_id = $2', [first.txn_id, 'WI_A'])).rows[0];
    expect(row).toMatchObject({ score_source: 'little_history', ml_prob: null, model_version: null });
  });

  itRedis('raises one alert for a mule hub, then updates it instead of adding another', async () => {
    await ring('WB_HUB', mlSuspects('WB_HUB'));
    const alerts = await alertsFor('WB_HUB');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ tier: 'High', status: 'open' });
    expect(alerts[0].hit_count).toBeGreaterThan(1);
    expect(Number(alerts[0].priority)).toBeGreaterThan(0);
    const types = await streamTypes();
    expect(types.filter((t) => t === 'alert.created')).toHaveLength(1);
    expect(types).toContain('alert.updated');
    expect(types).toContain('txn.scored');
  });

  itRedis('puts the alert in the account\'s organisation and nothing in the queue for ordinary payments', async () => {
    const e = await save('WC_A', 'WC_B', 300, T0);
    await processPayment({ pool, redis, ml: mlSays(0.05) }, e);
    expect(await alertsFor('WC_A')).toHaveLength(0);
    await ring('WC_HUB', mlSuspects('WC_HUB'));
    const org = (await pool.query(`SELECT org_id FROM accounts WHERE account_id = 'WC_HUB'`)).rows[0].org_id;
    expect((await alertsFor('WC_HUB'))[0].org_id).toBe(org);
  });

  itRedis('falls back to rule scores when the ML service is down, without an error', async () => {
    const last = await ring('WD_HUB', mlDown);
    const row = (await pool.query(`SELECT * FROM transaction_scores WHERE txn_id = $1 AND account_id = 'WD_HUB'`, [last.txn_id])).rows[0];
    expect(row.score_source).toBe('rules_only'); // not 'little_history': the hub had plenty of payments
    expect(row.ml_prob).toBeNull();
    expect(row.model_version).toBeNull();
    expect(Number(row.blended)).toBe(Number(row.rule_score));
    expect(row.tier).toBe('High'); // the rules alone catch the textbook hub
  });

  itRedis('falls back when the real ML client gets no answer in time', async () => {
    const original = process.env.ML_URL;
    process.env.ML_URL = 'http://127.0.0.1:9'; // nothing listens here
    try {
      expect(await scoreWithMl('X', [{ i: 'a', s: 'X', r: 'Y', a: 1, t: T0 }], T0)).toBeNull();
    } finally {
      process.env.ML_URL = original;
    }
  });

  itRedis('scores a payment once, however often it is delivered', async () => {
    const e = await save('WE_A', 'WE_B', 900, T0);
    const deps = { pool, redis, ml: mlSays(0.1) };
    await processPayment(deps, e);
    expect(await processPayment(deps, e)).toBe('skipped');
    expect((await pool.query('SELECT count(*)::int AS n FROM transaction_scores WHERE txn_id = $1', [e.txn_id])).rows[0].n).toBe(2);
    expect(await redis.zcard('mg:acct:WE_A:tx')).toBe(1);
  });

  itRedis('adds a boost when the accounts it deals with already have alerts', async () => {
    for (const hub of ['WF_H1', 'WF_H2', 'WF_H3']) await ring(hub, mlSuspects(hub), 4);
    const e = await save('WF_H1', 'WF_NEW', 100, T0 + 60 * min);
    await processPayment({ pool, redis, ml: mlDown }, e);
    // WF_NEW's only counterparty is WF_H1, which has an alert: one third of the full boost
    const row = (await pool.query(`SELECT graph_boost, reasons FROM transaction_scores WHERE txn_id = $1 AND account_id = 'WF_NEW'`, [e.txn_id])).rows[0];
    expect(Number(row.graph_boost)).toBe(5);
    expect(JSON.stringify(row.reasons)).toContain('already have an alert');
  });

  itRedis('keeps a window of 7 days for each account', async () => {
    const old = await save('WG_A', 'WG_B', 100, T0);
    const fresh = await save('WG_A', 'WG_C', 100, T0 + 8 * 24 * 60 * min);
    const deps = { pool, redis, ml: mlDown };
    await processPayment(deps, old);
    await processPayment(deps, fresh);
    expect(await redis.zcard('mg:acct:WG_A:tx')).toBe(1);
  });
});

describe('stream consumers', () => {
  beforeAll(async () => {
    redis = newRedis();
    if (redisUp) await redis.connect();
  });
  beforeEach(async () => {
    if (!redisUp) return;
    await redis.flushdb();
  });
  afterAll(async () => {
    if (redisUp) await redis.flushdb();
    redis.disconnect();
  });

  const event = (id: string): PaymentEvent => ({ txn_id: id, sender_id: 'A', receiver_id: 'B', amount: 1, ts: T0, ing: Date.now() });
  const pending = async (group: string) => ((await redis.xpending(TXN_STREAM, group)) as [number])[0];

  itRedis('hands a crashed consumer\'s unacknowledged payments to another one', async () => {
    await ensureGroup(redis, 'scorers');
    await publishPayment(event('CRASH-1'), redis);
    await publishPayment(event('CRASH-2'), redis);
    // A worker reads both and dies before acknowledging.
    await redis.xreadgroup('GROUP', 'scorers', 'dead-worker', 'COUNT', 10, 'STREAMS', TXN_STREAM, '>');
    expect(await pending('scorers')).toBe(2);

    const seen: string[] = [];
    const c = startConsumer(redis, { group: 'scorers', name: 'new-worker', reclaimIdleMs: 0, reclaimEveryMs: 100, blockMs: 20, handle: async (es) => void seen.push(...es.map((e) => e.txn_id)) });
    await waitFor(async () => seen.length >= 2);
    await c.stop();
    expect(seen.sort()).toEqual(['CRASH-1', 'CRASH-2']);
    expect(await pending('scorers')).toBe(0);
  });

  itRedis('keeps a payment when handling fails, and gives up after too many tries', async () => {
    await ensureGroup(redis, 'scorers');
    await publishPayment(event('POISON-1'), redis);
    let tries = 0;
    const c = startConsumer(redis, {
      group: 'scorers', name: 'w', reclaimIdleMs: 0, reclaimEveryMs: 50, blockMs: 20, maxDeliveries: 3,
      handle: async () => { tries++; throw new Error('boom'); },
    });
    const dead = await waitFor(async () => (await redis.xlen(DEAD_STREAM)) > 0);
    await c.stop();
    expect(dead).toBe(true);
    expect(tries).toBeGreaterThanOrEqual(3);
    expect(await pending('scorers')).toBe(0);
  });

  itRedis('never gives up when asked not to (the graph waits for Neo4j)', async () => {
    await ensureGroup(redis, 'graph');
    await publishPayment(event('KEEP-1'), redis);
    let tries = 0;
    const c = startConsumer(redis, { group: 'graph', name: 'w', reclaimIdleMs: 0, reclaimEveryMs: 30, blockMs: 20, maxDeliveries: Infinity, handle: async () => { tries++; throw new Error('Neo4j down'); } });
    await waitFor(async () => tries >= 6, 5000);
    await c.stop();
    expect(await redis.xlen(DEAD_STREAM)).toBe(0);
    expect(await pending('graph')).toBe(1);
  });

  itRedis('puts old unscored payments back on the stream', async () => {
    const e = await save('WH_A', 'WH_B', 100, T0, Date.now() - 5 * 60_000);
    const recent = await save('WH_C', 'WH_D', 100, T0, Date.now());
    expect(await republishUnscored(pool, 30_000)).toBeGreaterThanOrEqual(1);
    const ids = (await redis.xrange(TXN_STREAM, '-', '+')).map(([, f]) => f[1]);
    expect(ids).toContain(e.txn_id);
    expect(ids).not.toContain(recent.txn_id);
  });
});

describe('graph writer', () => {
  const e: PaymentEvent = { txn_id: 'G-1', sender_id: 'GA', receiver_id: 'GB', amount: 10, ts: T0, ing: T0, upi_id: 'ga@okaxis' };

  it('writes one PAID edge per payment, keyed by txn_id', async () => {
    const run = vi.fn(async () => undefined);
    const driver: any = { session: () => ({ run, close: async () => undefined }) };
    await writePayments(driver, [e]);
    const [cypher, params] = run.mock.calls[0] as any;
    expect(cypher).toContain('MERGE (s)-[x:PAID {txn_id: p.id}]->(r)');
    expect(params.batch[0]).toMatchObject({ id: 'G-1', s: 'GA', r: 'GB', amount: 10, ts: new Date(T0).toISOString() });
  });

  it('throws when Neo4j is down, so the stream keeps the payment', async () => {
    const down: any = { session: () => ({ run: async () => { throw new Error('Neo4j is not available'); }, close: async () => undefined }) };
    await expect(writePayments(down, [e])).rejects.toThrow('Neo4j');
  });
});
