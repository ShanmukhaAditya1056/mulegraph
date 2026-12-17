import dotenv from 'dotenv';
dotenv.config();

import os from 'os';
import pool from '../db/postgres';
import driver from '../db/neo4j';
import { newRedis } from '../lib/streams';
import { ensureGroup, startConsumer } from './consumer';
import { ensureGraphIndexes, writePayments } from './graphWriter';
import { scoreWithMl } from './ml';
import { republishUnscored } from './reconcile';
import { processPayment } from './scorer';

/**
 * The scoring worker and the Neo4j writer. Run it next to the API:  npm run worker
 * WORKER_ROLES=score,graph (default) chooses which parts this process runs.
 */
const main = async () => {
  const roles = (process.env.WORKER_ROLES || 'score,graph').split(',');
  const name = `${os.hostname()}-${process.pid}`;
  const redis = newRedis();
  await redis.connect();
  const stops: (() => Promise<void>)[] = [];
  const timers: NodeJS.Timeout[] = [];

  if (roles.includes('score')) {
    await ensureGroup(redis, 'scorers');
    const deps = { pool, redis, ml: scoreWithMl };
    const c = startConsumer(redis, {
      group: 'scorers', name, maxDeliveries: 10,
      handle: async (events) => {
        const results = await Promise.allSettled(events.map((e) => processPayment(deps, e)));
        const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
        if (failed) throw failed.reason;
      },
    });
    stops.push(c.stop);
    timers.push(setInterval(() => republishUnscored(pool).then((n) => n && console.log(`[reconcile] put ${n} unscored payments back on the stream`)).catch((e) => console.error('[reconcile]', e.message)), 60_000));
    console.log(`[worker] scoring as ${name}`);
  }

  if (roles.includes('graph')) {
    await ensureGroup(redis, 'graph');
    await ensureGraphIndexes(driver).catch((e) => console.warn('[graph] could not prepare indexes:', e.message));
    const c = startConsumer(redis, { group: 'graph', name, maxDeliveries: Infinity, handle: (events) => writePayments(driver, events) });
    stops.push(c.stop);
    console.log(`[worker] writing the graph as ${name}`);
  }

  const shutdown = async () => {
    timers.forEach(clearInterval);
    await Promise.all(stops.map((s) => s()));
    await redis.quit();
    await pool.end();
    await driver.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

main().catch((e) => {
  console.error('Worker failed to start:', e);
  process.exit(1);
});
