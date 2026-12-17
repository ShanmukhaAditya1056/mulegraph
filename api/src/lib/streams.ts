import Redis from 'ioredis';

/**
 * Redis Streams, the payment pipeline's queue (MULEGRAPH_2.0_PLAN.md, section 6).
 *
 *   mg:txn.events     every ingested payment. Two consumer groups read it: `scorers` (the scoring
 *                     worker) and `graph` (the Neo4j writer). Each message waits, unacknowledged, until
 *                     its group has handled it, so a crashed worker loses nothing.
 *   mg:alerts.events  what the worker produced (scored payments, alerts). The API reads it and pushes
 *                     it to browsers and phones over Socket.IO.
 *   mg:txn.dead       payments a group could not handle after repeated tries, kept for a person to look at.
 */
export const TXN_STREAM = 'mg:txn.events';
export const ALERT_STREAM = 'mg:alerts.events';
export const DEAD_STREAM = 'mg:txn.dead';
export const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

/** A payment as the stream carries it. Times are epoch milliseconds. */
export type PaymentEvent = {
  txn_id: string;
  sender_id: string;
  receiver_id: string;
  amount: number;
  ts: number; // when the payment happened
  ing: number; // when the API accepted it; scoring latency is counted from here
  upi_id?: string;
  channel?: string;
};

const toFields = (e: PaymentEvent): string[] =>
  Object.entries(e).flatMap(([k, v]) => (v === undefined || v === null ? [] : [k, String(v)]));

export const fromFields = (fields: string[]): PaymentEvent => {
  const f: Record<string, string> = {};
  for (let i = 0; i < fields.length; i += 2) f[fields[i]] = fields[i + 1];
  return {
    txn_id: f.txn_id, sender_id: f.sender_id, receiver_id: f.receiver_id,
    amount: Number(f.amount), ts: Number(f.ts), ing: Number(f.ing),
    upi_id: f.upi_id, channel: f.channel,
  };
};

/** A connection for commands. Fails fast when Redis is down instead of queueing, so ingest can answer 503. */
export const newRedis = (opts: { blocking?: boolean } = {}) =>
  new Redis(REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: opts.blocking ? null : 1,
    enableOfflineQueue: !!opts.blocking,
    retryStrategy: (n) => Math.min(n * 200, 3000),
  });

let publisher: Redis | null = null;
const shared = () => (publisher ??= newRedis());

const STREAM_CAP = 100_000;

export const publishPayment = async (e: PaymentEvent, redis: Redis = shared()) => {
  if (redis.status === 'wait') await redis.connect();
  await redis.xadd(TXN_STREAM, 'MAXLEN', '~', STREAM_CAP, '*', ...toFields(e));
};

/** Worker output for the API to relay. `data` is any JSON. */
export const publishEvent = async (redis: Redis, type: string, data: unknown) => {
  await redis.xadd(ALERT_STREAM, 'MAXLEN', '~', 20_000, '*', 'type', type, 'data', JSON.stringify(data));
};

export const closePublisher = async () => {
  if (publisher) await publisher.quit().catch(() => undefined);
  publisher = null;
};
