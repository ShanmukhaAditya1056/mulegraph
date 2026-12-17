import { Pool } from 'pg';
import { publishPayment } from '../lib/streams';
import { rowToEvent } from '../services/ingest';

/**
 * The safety net behind the stream: payments saved more than `olderThanMs` ago (but within a day)
 * that still have no score get put on the stream again. Covers an API that stopped after saving a
 * payment and before publishing it, and a stream that lost data. Scoring a payment twice is harmless.
 */
export const republishUnscored = async (pool: Pool, olderThanMs = 30_000, limit = 500) => {
  const rows = (
    await pool.query(
      `SELECT t.* FROM transactions t
       WHERE t.ingested_at < now() - ($1 * interval '1 millisecond') AND t.ingested_at > now() - interval '1 day'
         AND NOT EXISTS (SELECT 1 FROM transaction_scores s WHERE s.txn_id = t.transaction_id AND s.account_id = t.sender_id)
       ORDER BY t.ingested_at LIMIT $2`,
      [olderThanMs, limit]
    )
  ).rows;
  for (const row of rows) await publishPayment(rowToEvent(row));
  return rows.length;
};
