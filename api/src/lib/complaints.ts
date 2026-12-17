import { query } from '../db/postgres';

/**
 * Complaint trust levels (MULEGRAPH_2.0_PLAN.md, section 15.2).
 *   L0  a tip: no payment of the victim's own was verified. Saved, never raises an alert.
 *   L1  verified: at least one payment exists, the victim account sent it, and it is in the window.
 *   L2  corroborated: L1 plus the model's view of the payee, a second independent victim, or fast cash-out.
 */
export const WINDOW_DAYS = Number(process.env.COMPLAINT_WINDOW_DAYS) || 90;
export const LATE_DAYS = 7;
export const DAILY_LIMIT = 3;
export const WITHDRAW_HOURS = 24;
export const CASH_OUT_MINUTES = 60;

export type Trust = 'L0' | 'L1' | 'L2';

/** Why a verified complaint on this payee is L2, or [] if nothing corroborates it. Complaint-made alerts are not counted: they would corroborate themselves. */
export const corroboration = async (complaintId: number, payee: string): Promise<string[]> => {
  const why: string[] = [];
  const model = await query(
    `SELECT COALESCE(
       (SELECT tier FROM account_risk WHERE account_id = $1 AND tier IN ('high', 'medium')),
       (SELECT LOWER(tier) FROM transaction_scores WHERE account_id = $1 AND tier IN ('High', 'Medium') AND scored_at > now() - interval '7 days'
        ORDER BY scored_at DESC LIMIT 1)) AS tier`, [payee]);
  if (model.rows[0]?.tier) why.push(`the model rates the payee ${model.rows[0].tier}`);

  // Independent: a different victim account, and the two have not paid each other.
  const others = await query(
    `SELECT COUNT(DISTINCT c.victim_account)::int AS n FROM complaints c
     WHERE c.payee_account = $1 AND c.active AND c.trust_level IN ('L1', 'L2') AND c.id <> $2
       AND c.victim_account <> (SELECT victim_account FROM complaints WHERE id = $2)
       AND NOT EXISTS (SELECT 1 FROM transactions t, complaints me WHERE me.id = $2
                       AND ((t.sender_id = c.victim_account AND t.receiver_id = me.victim_account)
                         OR (t.sender_id = me.victim_account AND t.receiver_id = c.victim_account)))
       AND NOT EXISTS (SELECT 1 FROM accounts a1, accounts a2, complaints me WHERE me.id = $2
                       AND a1.account_id = c.victim_account AND a2.account_id = me.victim_account
                       AND ((a1.device_id IS NOT NULL AND a1.device_id = a2.device_id) OR (a1.ip_block IS NOT NULL AND a1.ip_block = a2.ip_block)))`, [payee, complaintId]);
  if (others.rows[0].n >= 1) why.push(`${others.rows[0].n + 1} independent victims report the payee`);

  const fast = await query(
    `SELECT 1 FROM complaint_transactions ct JOIN transactions t ON t.transaction_id = ct.txn_id
     WHERE ct.complaint_id = $1 AND ct.verified AND t.receiver_id = $2
       AND (SELECT COALESCE(SUM(o.amount), 0) FROM transactions o WHERE o.sender_id = $2
            AND o.timestamp >= t.timestamp AND o.timestamp <= t.timestamp + make_interval(mins => $3)) >= 0.5 * t.amount LIMIT 1`,
    [complaintId, payee, CASH_OUT_MINUTES]);
  if (fast.rows.length) why.push(`the money moved on within ${CASH_OUT_MINUTES} minutes`);
  return why;
};

/** Sets the automatic trust level of a complaint and of the other open complaints on the same payee (a new victim can corroborate them). */
export const reevaluate = async (complaintId: number): Promise<void> => {
  const ids = (await query(
    `SELECT id FROM complaints WHERE active AND trust_set_by IS NULL AND trust_level IN ('L1', 'L2') AND payee_account IS NOT NULL
       AND payee_account = (SELECT payee_account FROM complaints WHERE id = $1)`, [complaintId])).rows.map((r) => r.id as number);
  for (const id of ids) {
    const c = (await query('SELECT payee_account FROM complaints WHERE id = $1', [id])).rows[0];
    const why = await corroboration(id, c.payee_account);
    await query(`UPDATE complaints SET trust_level = $2, trust_note = $3 WHERE id = $1`,
      [id, why.length ? 'L2' : 'L1', why.length ? `Corroborated: ${why.join('; ')}.` : 'Verified: the victim account sent the payment.']);
  }
};

/** Other open complaints on the same payee whose victims share a device or IP block with this one's: one story told twice. */
export const cluster = async (complaintId: number): Promise<string[]> =>
  (await query(
    `SELECT DISTINCT c.ref FROM complaints me JOIN complaints c ON c.payee_account = me.payee_account AND c.id <> me.id AND c.active
       JOIN accounts a1 ON a1.account_id = me.victim_account JOIN accounts a2 ON a2.account_id = c.victim_account
     WHERE me.id = $1 AND me.payee_account IS NOT NULL
       AND ((a1.device_id IS NOT NULL AND a1.device_id = a2.device_id) OR (a1.ip_block IS NOT NULL AND a1.ip_block = a2.ip_block))`, [complaintId])).rows.map((r) => r.ref as string);

export type Hop = {
  account_id: string; hop: number; org_id: number | null; received: number; first_received_at: string;
  forwarded: number; remaining: number; paid_to: { account_id: string; amount: number; at: string }[];
};

/**
 * Follows the reported money forward in time, up to `maxHops` payments away from the victim.
 * At each account the money that arrived is assumed to leave in the order the payments were made
 * (first in, first out), and only payments made after it arrived count. `remaining` is an estimate of
 * what could still be in the account, which tells the investigator where a hold is still worth asking for.
 */
export const trace = async (complaintId: number, maxHops: number): Promise<Hop[]> => {
  const start = (await query(
    `SELECT t.receiver_id AS account, t.amount, t.timestamp FROM complaint_transactions ct
     JOIN transactions t ON t.transaction_id = ct.txn_id WHERE ct.complaint_id = $1 AND ct.verified ORDER BY t.timestamp`, [complaintId])).rows;
  const seen = new Set<string>();
  const hops: Hop[] = [];
  let frontier = start.map((r) => ({ account: r.account as string, amount: Number(r.amount), at: new Date(r.timestamp) }));
  for (let hop = 1; hop <= maxHops && frontier.length; hop++) {
    // One entry per account: everything tracked into it, and when the first of it arrived.
    const byAccount = new Map<string, { amount: number; at: Date; inflows: { amount: number; at: Date }[] }>();
    for (const f of frontier) {
      if (seen.has(f.account)) continue;
      const e = byAccount.get(f.account) ?? { amount: 0, at: f.at, inflows: [] };
      e.amount += f.amount;
      if (f.at < e.at) e.at = f.at;
      e.inflows.push({ amount: f.amount, at: f.at });
      byAccount.set(f.account, e);
    }
    const next: typeof frontier = [];
    for (const [account, e] of byAccount) {
      seen.add(account);
      const out = (await query(
        `SELECT receiver_id, amount, timestamp FROM transactions WHERE sender_id = $1 AND timestamp >= $2 ORDER BY timestamp, transaction_id LIMIT 200`,
        [account, e.at])).rows;
      let tracked = e.amount;
      const paidTo: Hop['paid_to'] = [];
      for (const o of out) {
        if (tracked <= 0) break;
        const share = Math.min(Number(o.amount), tracked);
        tracked -= share;
        paidTo.push({ account_id: o.receiver_id, amount: share, at: new Date(o.timestamp).toISOString() });
        next.push({ account: o.receiver_id, amount: share, at: new Date(o.timestamp) });
      }
      const org = (await query('SELECT org_id FROM accounts WHERE account_id = $1', [account])).rows[0]?.org_id ?? null;
      hops.push({
        account_id: account, hop, org_id: org, received: e.amount, first_received_at: e.at.toISOString(),
        forwarded: e.amount - tracked, remaining: tracked, paid_to: paidTo,
      });
    }
    frontier = next;
  }
  return hops;
};
