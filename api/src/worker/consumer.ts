import Redis from 'ioredis';
import { DEAD_STREAM, fromFields, newRedis, PaymentEvent, TXN_STREAM } from '../lib/streams';

type Entry = [id: string, fields: string[]];

export type ConsumerOptions = {
  group: string;
  name: string;
  /** Handles a batch. If it throws, none of the batch is acknowledged and the stream keeps them for a retry. */
  handle: (events: PaymentEvent[]) => Promise<void>;
  batch?: number;
  /** A message nobody acknowledged for this long is handed to this consumer (a crashed worker's). */
  reclaimIdleMs?: number;
  reclaimEveryMs?: number;
  /** How long one read waits for new payments, and how long to pause after an error. */
  blockMs?: number;
  /** After this many deliveries a message goes to mg:txn.dead. Infinity: keep trying (the graph can wait for Neo4j). */
  maxDeliveries?: number;
};

export const ensureGroup = async (redis: Redis, group: string) => {
  try {
    await redis.xgroup('CREATE', TXN_STREAM, group, '0', 'MKSTREAM');
  } catch (e) {
    if (!String((e as Error).message).includes('BUSYGROUP')) throw e;
  }
};

/**
 * Reads the payment stream as one member of a consumer group until `stop()` is called. Uses its own
 * blocking connection. Acknowledges a message only after `handle` finished with it.
 */
export const startConsumer = (redis: Redis, opts: ConsumerOptions) => {
  const reader = newRedis({ blocking: true }); // blocking reads need their own connection, one that waits for Redis to come back
  const { group, name, handle } = opts;
  const batch = opts.batch ?? 10;
  const maxDeliveries = opts.maxDeliveries ?? 10;
  let running = true;

  const run = async (entries: Entry[]) => {
    if (!entries.length) return;
    const ids = entries.map(([id]) => id);
    await handle(entries.map(([, f]) => fromFields(f)));
    await redis.xack(TXN_STREAM, group, ...ids);
  };

  const reclaim = async () => {
    let start = '0-0';
    do {
      const [next, entries] = (await redis.xautoclaim(TXN_STREAM, group, name, opts.reclaimIdleMs ?? 30_000, start, 'COUNT', batch)) as [string, Entry[]];
      start = next;
      const live: Entry[] = [];
      for (const entry of entries.filter((x) => x && x[1])) {
        const [pending] = (await redis.xpending(TXN_STREAM, group, entry[0], entry[0], 1)) as [string, string, number, number][];
        if (pending && pending[3] > maxDeliveries) {
          await redis.xadd(DEAD_STREAM, '*', 'group', group, 'id', entry[0], ...entry[1]);
          await redis.xack(TXN_STREAM, group, entry[0]);
          console.error(`[${group}] gave up on ${entry[0]} after ${pending[3]} tries; moved to ${DEAD_STREAM}`);
        } else live.push(entry);
      }
      try {
        await run(live);
      } catch (e) {
        console.error(`[${group}] retry failed, will try again:`, (e as Error).message);
        return;
      }
    } while (start !== '0-0' && running);
  };

  const loop = (async () => {
    let lastReclaim = 0;
    while (running) {
      try {
        if (Date.now() - lastReclaim >= (opts.reclaimEveryMs ?? 15_000)) {
          lastReclaim = Date.now();
          await reclaim();
        }
        const res = (await reader.xreadgroup('GROUP', group, name, 'COUNT', batch, 'BLOCK', opts.blockMs ?? 1000, 'STREAMS', TXN_STREAM, '>')) as [string, Entry[]][] | null;
        if (res) await run(res[0][1]);
      } catch (e) {
        console.error(`[${group}] error:`, (e as Error).message);
        await new Promise((r) => setTimeout(r, opts.blockMs ?? 1000));
      }
    }
  })();

  return {
    stop: async () => {
      running = false;
      await loop;
      reader.disconnect();
    },
  };
};
