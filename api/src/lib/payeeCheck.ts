import { query } from '../db/postgres';
import { hashUpi } from './indicators';

export type Band = 'none' | 'caution' | 'high-risk';
export const UPI_ID = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/;

export const ADVICE: Record<Band, string> = {
  'none': 'No known risk. This is not a guarantee of safety: check who you are paying.',
  'caution': 'Be careful. Confirm who you are paying through another channel before you send money.',
  'high-risk': 'Do not pay until you are sure. If you have already lost money, call 1930 and your bank now.',
};

/**
 * What the payer is warned about (MULEGRAPH_2.0_PLAN.md, sections 5.5 and 15.4). Three words and fixed advice:
 * no score, no reason, no case. Alerts and complaints count only once they are a little old, so a mule
 * cannot use the check to learn the moment an account is flagged.
 */
export const checkPayee = async (upi: string, source: 'partner' | 'customer'): Promise<{ result: Band; advice: string }> => {
  const delay = Number(process.env.PAYEE_CHECK_DELAY_MINUTES ?? 15);
  const hash = hashUpi(upi);
  const r = await query(
    `WITH acct AS (SELECT DISTINCT sender_id AS id FROM transactions WHERE LOWER(upi_id) = LOWER($1))
     SELECT
       EXISTS (SELECT 1 FROM mule_indicators WHERE hash = $3)
         OR EXISTS (SELECT 1 FROM acct JOIN account_risk r ON r.account_id = acct.id AND r.tier = 'high')
         OR EXISTS (SELECT 1 FROM acct JOIN alerts a ON a.account_id = acct.id AND a.tier = 'High'
                    AND a.status IN ('open', 'assigned', 'snoozed', 'escalated') AND a.first_seen <= now() - make_interval(mins => $2::int))
         OR EXISTS (SELECT 1 FROM acct JOIN complaints c ON c.payee_account = acct.id AND c.active AND c.trust_level = 'L2'
                    AND c.reported_at <= now() - make_interval(mins => $2::int)) AS high,
       EXISTS (SELECT 1 FROM acct JOIN account_risk r ON r.account_id = acct.id AND r.tier = 'medium')
         OR EXISTS (SELECT 1 FROM acct JOIN alerts a ON a.account_id = acct.id
                    AND a.status IN ('open', 'assigned', 'snoozed', 'escalated') AND a.first_seen <= now() - make_interval(mins => $2::int))
         OR EXISTS (SELECT 1 FROM acct JOIN complaints c ON c.payee_account = acct.id AND c.active AND c.trust_level = 'L1'
                    AND c.reported_at <= now() - make_interval(mins => $2::int)) AS caution`,
    [upi.trim(), delay, hash]);
  const result: Band = r.rows[0].high ? 'high-risk' : r.rows[0].caution ? 'caution' : 'none';
  await query('INSERT INTO payee_checks (upi_hash, result, source) VALUES ($1, $2, $3)', [hash, result, source]);
  return { result, advice: ADVICE[result] };
};
