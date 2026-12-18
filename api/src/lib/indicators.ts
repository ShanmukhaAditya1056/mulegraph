import crypto from 'crypto';
import { query } from '../db/postgres';

/**
 * The shared mule indicator list (MULEGRAPH_2.0_PLAN.md, section 5.5): UPI IDs of accounts that a closed
 * case confirmed as mules, kept only as keyed hashes so an organisation can match an ID it already has
 * without learning anyone else's.
 */
export const hashUpi = (upi: string) => {
  const salt = process.env.INDICATOR_SALT;
  if (!salt && process.env.NODE_ENV === 'production') throw new Error('INDICATOR_SALT is not set');
  return crypto.createHmac('sha256', salt || 'mulegraph-dev-indicator-salt').update(upi.trim().toLowerCase()).digest('hex');
};

const upisOf = async (accountId: string): Promise<string[]> =>
  (await query(`SELECT DISTINCT LOWER(upi_id) AS upi FROM transactions WHERE sender_id = $1 AND upi_id IS NOT NULL LIMIT 20`, [accountId])).rows.map((r: any) => r.upi);

/** Lists every UPI ID the account has paid from, under this case. */
export const publishIndicators = async (accountId: string, orgId: number, caseId: number) => {
  for (const upi of await upisOf(accountId)) {
    await query('INSERT INTO mule_indicators (hash, org_id, case_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [hashUpi(upi), orgId, caseId]);
  }
};

/** A reopened case takes its entries back. */
export const withdrawIndicators = (caseId: number) => query('DELETE FROM mule_indicators WHERE case_id = $1', [caseId]);

/** Is one of the account's UPI IDs listed by an organisation other than `orgId`? */
export const listedByOthers = async (accountId: string, orgId: number | null): Promise<boolean> => {
  const upis = await upisOf(accountId);
  if (!upis.length) return false;
  return (await query('SELECT 1 FROM mule_indicators WHERE hash = ANY($1) AND ($2::int IS NULL OR org_id <> $2) LIMIT 1',
    [upis.map(hashUpi), orgId])).rows.length > 0;
};
