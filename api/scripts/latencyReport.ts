/**
 * Reads what a load test left behind (scripts/loadtest/ingest.k6.js) and reports latency and losses.
 *   npx ts-node scripts/latencyReport.ts <RUN>
 * Latency is counted from the API accepting a payment (transactions.ingested_at) to the score row
 * being saved (transaction_scores.latency_ms) and, for payments that raised or updated an alert, to
 * the alert event being published on the stream. It stops before Socket.IO / FCM delivery.
 */
import dotenv from 'dotenv';
dotenv.config({ quiet: true });
import pool from '../src/db/postgres';
import { ALERT_STREAM, newRedis } from '../src/lib/streams';

const run = process.argv[2];
if (!run) {
  console.error('usage: latencyReport.ts <RUN>');
  process.exit(1);
}

const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil((p / 100) * xs.length) - 1)] : NaN);
const line = (name: string, xs: number[]) =>
  console.log(`${name.padEnd(34)} n=${String(xs.length).padStart(6)}  p50=${pct(xs, 50)} ms  p95=${pct(xs, 95)} ms  p99=${pct(xs, 99)} ms  max=${Math.max(...xs)} ms`);

(async () => {
  const like = `LT-${run}-%`;
  const sent = Number((await pool.query('SELECT count(*) FROM transactions WHERE transaction_id LIKE $1', [like])).rows[0].count);
  const scored = Number((await pool.query('SELECT count(DISTINCT txn_id) FROM transaction_scores WHERE txn_id LIKE $1', [like])).rows[0].count);
  const both = Number((await pool.query('SELECT count(*) FROM (SELECT txn_id FROM transaction_scores WHERE txn_id LIKE $1 GROUP BY txn_id HAVING count(*) = 2) x', [like])).rows[0].count);
  console.log(`payments saved: ${sent}   scored for both accounts: ${both}   lost (saved, not scored): ${sent - scored}`);

  const rows = (await pool.query('SELECT latency_ms, tier, score_source FROM transaction_scores WHERE txn_id LIKE $1', [like])).rows;
  line('save score (all)', rows.map((r) => r.latency_ms));
  line('save score (High/Medium only)', rows.filter((r) => r.tier !== 'Low').map((r) => r.latency_ms));
  const count = (source: string) => rows.filter((r) => r.score_source === source).length;
  console.log(`score sources: blend ${count('blend')}, rules only because the ML service did not answer in 300 ms ${count('rules_only')}, little history (under 3 payments) ${count('little_history')}`);

  const redis = newRedis();
  await redis.connect();
  const alertLatency: number[] = [];
  let last = '-';
  for (;;) {
    const page = await redis.xrange(ALERT_STREAM, last === '-' ? '-' : `(${last}`, '+', 'COUNT', 1000);
    if (!page.length) break;
    for (const [id, f] of page) {
      last = id;
      if (!String(f[1]).startsWith('alert.')) continue;
      const d = JSON.parse(f[3]);
      if (d.txn_id?.startsWith?.(`LT-${run}-`) && d.ing && d.at) alertLatency.push(d.at - d.ing);
    }
  }
  if (alertLatency.length) line('payment to alert event published', alertLatency);
  else console.log('no alert events for this run found on the stream');
  await redis.quit();
  await pool.end();
})();
