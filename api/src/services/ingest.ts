import { z } from 'zod';
import pool from '../db/postgres';
import { PaymentEvent, publishPayment } from '../lib/streams';

/** One payment as a bank or the simulator sends it. */
export const PaymentInput = z.object({
  txn_id: z.string().min(1).max(100),
  sender_id: z.string().min(1).max(100),
  receiver_id: z.string().min(1).max(100),
  amount: z.number().positive().max(1e12),
  event_time: z.iso.datetime({ offset: true }).optional(), // defaults to now
  upi_id: z.string().max(100).optional(), // the sender's
  channel: z.string().max(30).optional(),
}).refine((p) => p.sender_id !== p.receiver_id, { message: 'sender_id and receiver_id must differ' });
export type PaymentInput = z.infer<typeof PaymentInput>;

export type IngestResult = 'accepted' | 'duplicate' | 'republished';

/**
 * Saves a payment and puts it on the stream. Safe to call again with the same txn_id: the payment is
 * stored once, and it is put on the stream again only if it has no score yet (the first attempt
 * may have stopped between the two steps). Throws if the database or the stream is unavailable;
 * the caller should then retry.
 */
export const ingestPayment = async (p: PaymentInput): Promise<IngestResult> => {
  const now = Date.now();
  const eventTime = p.event_time ? new Date(p.event_time) : new Date(now);
  const inserted = await pool.query(
    `INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, channel, ingested_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8 / 1000.0))
     ON CONFLICT (transaction_id) DO NOTHING RETURNING transaction_id`,
    [p.txn_id, p.sender_id, p.receiver_id, p.amount, eventTime, p.upi_id ?? null, p.channel ?? null, now]
  );
  if (inserted.rowCount) {
    await publishPayment({ txn_id: p.txn_id, sender_id: p.sender_id, receiver_id: p.receiver_id, amount: p.amount, ts: eventTime.getTime(), ing: now, upi_id: p.upi_id, channel: p.channel ?? undefined });
    return 'accepted';
  }
  const stored = await pool.query(
    `SELECT t.*, NOT EXISTS (SELECT 1 FROM transaction_scores s WHERE s.txn_id = t.transaction_id) AS unscored
     FROM transactions t WHERE t.transaction_id = $1`,
    [p.txn_id]
  );
  const row = stored.rows[0];
  if (!row?.unscored) return 'duplicate';
  await publishPayment(rowToEvent(row));
  return 'republished';
};

/** A stored payment as a stream event. (node-pg reads `timestamp` back in the zone it wrote it in.) */
export const rowToEvent = (row: any): PaymentEvent => ({
  txn_id: row.transaction_id, sender_id: row.sender_id, receiver_id: row.receiver_id,
  amount: Number(row.amount), ts: new Date(row.timestamp).getTime(), ing: row.ingested_at ? new Date(row.ingested_at).getTime() : Date.now(),
  upi_id: row.upi_id ?? undefined, channel: row.channel ?? undefined,
});
