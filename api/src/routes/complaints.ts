import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { paging } from '../lib/paging';
import { cluster, corroboration, DAILY_LIMIT, LATE_DAYS, reevaluate, trace, Trust, WINDOW_DAYS, WITHDRAW_HOURS } from '../lib/complaints';
import { priorityOf } from '../worker/scoring';
import { caseRooms, emit } from '../realtime';
import { pushHighAlert } from '../lib/push';

// Complaints a victim made (entered by an investigator or a bank desk). A complaint is a signal for a
// human, not proof: it never freezes anything and never becomes a training label (section 15).
const router = Router();

const NewComplaint = z.object({
  victim_account: z.string().trim().min(1).max(100),
  txn_ids: z.array(z.string().trim().min(1).max(100)).min(1).max(10),
  scam_type: z.enum(['task_scam', 'investment', 'customer_care', 'loan_app', 'purchase_dispute', 'other']),
  channel: z.enum(['1930', 'NCRP', 'branch', 'app']),
  ncrp_ack_no: z.string().trim().min(3).max(40).optional(),
  description: z.string().trim().max(2000).optional(),
});

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => `MG-C-${new Date().getFullYear()}-${Array.from(crypto.randomBytes(6), (b) => REF_CHARS[b % REF_CHARS.length]).join('')}`;

const COLUMNS = `c.id, c.ref, c.org_id, c.victim_account, c.payee_account, c.amount, c.scam_type, c.channel, c.ncrp_ack_no, c.description,
  c.trust_level, c.trust_note, c.is_late, c.active, c.withdrawn_at, c.reported_at, COALESCE(u.name, 'Customer report') AS reported_by_name, c.source, c.review_status,
  (SELECT i.case_id FROM incidents i WHERE i.id = c.case_id) AS case_id`;

const withTransactions = async (row: any) => ({
  ...row,
  transactions: (await query(
    `SELECT ct.txn_id, ct.verified, t.sender_id, t.receiver_id, t.amount, t.timestamp FROM complaint_transactions ct
     LEFT JOIN transactions t ON t.transaction_id = ct.txn_id WHERE ct.complaint_id = $1 ORDER BY t.timestamp NULLS LAST`, [row.id])).rows,
});

/** A verified complaint raises (or updates) the alert on the payee. L2 is High, L1 is Medium. */
export const raiseAlert = async (complaintId: number) => {
  const c = (await query('SELECT ref, payee_account, amount, trust_level FROM complaints WHERE id = $1', [complaintId])).rows[0];
  if (!c?.payee_account || c.trust_level === 'L0') return;
  const tier = c.trust_level === 'L2' ? 'High' : 'Medium';
  const score = tier === 'High' ? 75 : 50;
  const reason = `Fraud complaint ${c.ref} (${c.trust_level})`;
  const r = await query(
    `INSERT INTO alerts (org_id, account_id, tier, score, amount_at_risk, priority, reasons, sla_due_at)
     SELECT a.org_id, a.account_id, $2, $3, $4, $5, $6::jsonb, now() + make_interval(mins => $7::int) FROM accounts a WHERE a.account_id = $1
     ON CONFLICT (account_id) WHERE status IN ('open', 'assigned', 'snoozed', 'escalated') DO UPDATE SET
       last_seen = now(), hit_count = alerts.hit_count + 1,
       tier = CASE WHEN alerts.tier = 'High' OR EXCLUDED.tier = 'High' THEN 'High' ELSE 'Medium' END,
       score = GREATEST(alerts.score, EXCLUDED.score),
       amount_at_risk = GREATEST(alerts.amount_at_risk, EXCLUDED.amount_at_risk),
       priority = ROUND(GREATEST(alerts.score, EXCLUDED.score) / 100 * log(1 + GREATEST(alerts.amount_at_risk, EXCLUDED.amount_at_risk)) * 100, 2),
       reasons = CASE WHEN alerts.reasons @> EXCLUDED.reasons THEN alerts.reasons ELSE alerts.reasons || EXCLUDED.reasons END
     RETURNING id, org_id, account_id, tier, score, priority, hit_count, status, (xmax = 0) AS created`,
    [c.payee_account, tier, score, c.amount, priorityOf(score, Number(c.amount)), JSON.stringify([reason]), tier === 'High' ? 60 : 240]);
  const a = r.rows[0];
  if (a) emit(a.created ? 'alert_created' : 'alert_updated', { alert_id: a.id, org_id: a.org_id, account_id: a.account_id, tier: a.tier, score: Number(a.score), priority: Number(a.priority), hit_count: a.hit_count, status: a.status }, caseRooms(a.org_id));
  if (a?.created && a.tier === 'High') void pushHighAlert(a.org_id, a.id);
};

// POST /api/complaints
router.post('/', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = NewComplaint.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the victim account, the payments, the scam type and the channel.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  const d = parsed.data;
  const me = req.investigator!;
  const txnIds = [...new Set(d.txn_ids)];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // The same payment (or NCRP number) reported before: link to that complaint, count nothing twice.
    const dup = (await client.query(
      `SELECT c.id FROM complaints c WHERE c.active AND c.org_id = $1 AND (
         c.id IN (SELECT complaint_id FROM complaint_transactions WHERE txn_id = ANY($2) AND active AND verified)
         OR ($3::text IS NOT NULL AND c.ncrp_ack_no = $3)) ORDER BY c.id LIMIT 1`, [me.orgId, txnIds, d.ncrp_ack_no ?? null])).rows[0];
    if (dup) {
      await client.query('ROLLBACK');
      const row = (await query(`SELECT ${COLUMNS} FROM complaints c LEFT JOIN users u ON u.id = c.reported_by WHERE c.id = $1`, [dup.id])).rows[0];
      return res.status(200).json({ duplicate_of: row.ref, complaint: await withTransactions(row) });
    }

    const limit = await client.query(
      `INSERT INTO report_limits (subject, day, count) VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (subject, day) DO UPDATE SET count = report_limits.count + 1 WHERE report_limits.count < $2 RETURNING count`, [d.victim_account, DAILY_LIMIT]);
    if (!limit.rows.length) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: `At most ${DAILY_LIMIT} complaints a day for one account. Try again tomorrow.` });
    }

    // Verify each payment: it exists, the victim account sent it, the account is the organisation's own, and it is inside the window.
    const own = (await client.query('SELECT 1 FROM accounts WHERE account_id = $1 AND org_id = $2', [d.victim_account, me.orgId])).rows.length > 0;
    const found = (await client.query(
      `SELECT transaction_id, sender_id, receiver_id, amount, timestamp,
              (timestamp >= now() - make_interval(days => $2::int) AND timestamp <= now() + interval '5 minutes') AS in_window
       FROM transactions WHERE transaction_id = ANY($1)`, [txnIds, WINDOW_DAYS])).rows;
    const byId = new Map(found.map((t) => [t.transaction_id as string, t]));
    const checks = txnIds.map((id) => {
      const t = byId.get(id);
      return { id, verified: Boolean(own && t && t.sender_id === d.victim_account && t.in_window), t };
    });
    const good = checks.filter((c) => c.verified);

    // The payee is the account that received most of the verified money.
    const received = new Map<string, number>();
    for (const c of good) received.set(c.t.receiver_id, (received.get(c.t.receiver_id) ?? 0) + Number(c.t.amount));
    const payee = [...received.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const amount = good.reduce((s, c) => s + Number(c.t.amount), 0);
    const oldest = good.length ? Math.min(...good.map((c) => new Date(c.t.timestamp).getTime())) : null;
    const level: Trust = good.length ? 'L1' : 'L0';
    const note = good.length
      ? 'Verified: the victim account sent the payment.'
      : !own ? 'Unverified tip: the victim account is not held by your organisation.'
      : 'Unverified tip: no payment of the victim account matches, or it is outside the reporting window.';

    const row = (await client.query(
      `INSERT INTO complaints (ref, org_id, victim_account, payee_account, amount, scam_type, channel, ncrp_ack_no, description, trust_level, trust_note, is_late, reported_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id, ref`,
      [newRef(), me.orgId, d.victim_account, payee, amount, d.scam_type, d.channel, d.ncrp_ack_no ?? null, d.description ?? null, level, note,
        oldest !== null && Date.now() - oldest > LATE_DAYS * 86400_000, me.id])).rows[0];
    for (const c of checks) {
      await client.query('INSERT INTO complaint_transactions (complaint_id, txn_id, verified) VALUES ($1, $2, $3)', [row.id, c.id, c.verified]);
    }
    await client.query('COMMIT');

    if (level === 'L1') {
      await reevaluate(row.id);
      await raiseAlert(row.id);
      // A new victim may lift the earlier complaints on the same payee to L2.
      const others = (await query(`SELECT id FROM complaints WHERE payee_account = $1 AND id <> $2 AND active AND trust_level <> 'L0'`, [payee, row.id])).rows;
      for (const o of others) await raiseAlert(o.id);
    }
    const out = (await query(`SELECT ${COLUMNS} FROM complaints c LEFT JOIN users u ON u.id = c.reported_by WHERE c.id = $1`, [row.id])).rows[0];
    res.status(201).json(await withTransactions(out));
    recordActivity(req, 'file_complaint', row.ref, { trust: out.trust_level });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    // Two requests reported the same payment at the same moment: the unique index let one through.
    if (error?.code === '23505') return res.status(409).json({ error: 'One of these payments is already in another complaint.' });
    console.error('File complaint error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// GET /api/complaints?trust=L1&mine=true
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const params: unknown[] = [orgOf(req)];
    const where = [inOrg('c.org_id', '$1'), 'c.active'];
    if (['L0', 'L1', 'L2'].includes(String(req.query.trust))) { params.push(req.query.trust); where.push(`c.trust_level = $${params.length}`); }
    if (req.query.payee) { params.push(String(req.query.payee)); where.push(`c.payee_account = $${params.length}`); }
    const from = `FROM complaints c LEFT JOIN users u ON u.id = c.reported_by WHERE ${where.join(' AND ')}`;
    const [rows, total] = await Promise.all([
      query(`SELECT ${COLUMNS} ${from} ORDER BY c.reported_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]),
      query(`SELECT COUNT(*)::int AS n ${from}`, params),
    ]);
    res.json({ complaints: rows.rows, total: total.rows[0].n, page, limit });
  } catch (error) {
    console.error('List complaints error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

/** The complaint with this reference in the caller's organisation, or null. */
const find = async (req: Request) =>
  (await query(`SELECT ${COLUMNS} FROM complaints c LEFT JOIN users u ON u.id = c.reported_by WHERE c.ref = $1 AND ${inOrg('c.org_id', '$2')}`, [req.params.ref, orgOf(req)])).rows[0] ?? null;

// GET /api/complaints/:ref  with the corroboration panel an investigator weighs it by
router.get('/:ref', async (req: Request, res: Response) => {
  try {
    const row = await find(req);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const panel = row.payee_account && row.trust_level !== 'L0' ? await corroboration(row.id, row.payee_account) : [];
    res.json({ ...(await withTransactions(row)), corroboration: panel, report_cluster: await cluster(row.id) });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/complaints/:ref/trace?hops=4  follow the money, in time order
router.get('/:ref/trace', async (req: Request, res: Response) => {
  const hops = Math.min(Math.max(parseInt(String(req.query.hops)) || 4, 1), 4);
  try {
    const row = await find(req);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (row.trust_level === 'L0') return res.status(409).json({ error: 'An unverified tip has no verified payment to follow.' });
    res.json({ ref: row.ref, hops: await trace(row.id, hops), note: 'Remaining money is an estimate: money is assumed to leave in the order it arrived.' });
    recordActivity(req, 'trace_complaint', row.ref);
  } catch (error) {
    console.error('Trace error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/complaints/:ref/trust  { level, reason }: a person changes the level, and says why (audited)
router.post('/:ref/trust', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = z.object({ level: z.enum(['L0', 'L1', 'L2']), reason: z.string().trim().min(5).max(500) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the new level and a reason of at least 5 characters.' });
  try {
    const row = await find(req);
    if (!row) return res.status(404).json({ error: 'Not found' });
    await query(`UPDATE complaints SET trust_level = $2, trust_note = $3, trust_set_by = $4 WHERE id = $1`,
      [row.id, parsed.data.level, `Set by ${req.investigator!.name}: ${parsed.data.reason}`, req.investigator!.id]);
    if (parsed.data.level !== 'L0') await raiseAlert(row.id);
    recordActivity(req, 'complaint_trust', row.ref, { from: row.trust_level, to: parsed.data.level, reason: parsed.data.reason });
    res.json(await withTransactions((await find(req))!));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/complaints/:ref/withdraw: the reporter (or a supervisor) can take it back within 24 hours
router.post('/:ref/withdraw', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  try {
    const row = await find(req);
    if (!row) return res.status(404).json({ error: 'Not found' });
    const me = req.investigator!;
    const mine = (await query('SELECT reported_by FROM complaints WHERE id = $1', [row.id])).rows[0].reported_by === me.id;
    if (!mine && me.role !== 'supervisor') return res.status(403).json({ error: 'Only the person who filed it, or a supervisor, can withdraw it.' });
    if (!row.active) return res.status(409).json({ error: 'Already withdrawn.' });
    if (Date.now() - new Date(row.reported_at).getTime() > WITHDRAW_HOURS * 3600_000) return res.status(409).json({ error: `A complaint can be withdrawn within ${WITHDRAW_HOURS} hours.` });
    await query('UPDATE complaints SET active = false, withdrawn_at = now() WHERE id = $1', [row.id]);
    await query('UPDATE complaint_transactions SET active = false WHERE complaint_id = $1', [row.id]);
    recordActivity(req, 'withdraw_complaint', row.ref);
    res.json({ ref: row.ref, active: false });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
