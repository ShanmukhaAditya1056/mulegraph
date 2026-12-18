import { Request, Response, Router } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { recordActivity } from '../middleware/activity';
import { requireRole } from '../middleware/user';
import { reevaluate } from '../lib/complaints';
import { notifyCustomer } from '../lib/customerNotify';
import { addMessage, listMessages } from '../lib/reportMessages';
import { decrypt } from '../lib/evidence';
import { APPROVERS, BANK_DESK } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { paging } from '../lib/paging';
import { REJECTED_LIMIT } from './customerReports';
import { raiseAlert } from './complaints';

/**
 * Where the bank takes charge of a customer's report. The desk compares it with the bank's own records and either
 * verifies it (trust level L1, which can raise an alert on the payee) or rejects it with a reason.
 * Mounted at /api/customer-reports. Customers' phone numbers are shown to the bank desk, so admin and auditor
 * (who see every organisation) are not readers here.
 */
const router = Router();
const READERS = [...BANK_DESK, ...APPROVERS, 'investigator'] as const;
const REVIEWERS = [...BANK_DESK, ...APPROVERS] as const;
router.use(requireRole(READERS));

const LIST = `c.ref, c.org_id, o.name AS bank, c.claim, c.match_status, c.review_status, c.trust_level, c.scam_type, c.ncrp_ack_no, c.description,
  c.active, c.withdrawn_at, c.reported_at, c.reviewed_at, c.review_note, cu.id AS customer_id, cu.display_name AS customer_name, cu.phone AS customer_phone,
  cu.reports_rejected,
  (SELECT m.staff_user_id IS NULL FROM report_messages m WHERE m.complaint_id = c.id ORDER BY m.id DESC LIMIT 1) AS awaiting_reply, (SELECT COUNT(*)::int FROM report_evidence e WHERE e.complaint_id = c.id) AS files`;
const FROM = `FROM complaints c JOIN organizations o ON o.id = c.org_id JOIN customers cu ON cu.id = c.customer_id`;

// GET /api/customer-reports?status=submitted|verified|rejected
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const params: unknown[] = [orgOf(req)];
    const where = [`c.source = 'customer'`, inOrg('c.org_id', '$1')];
    if (['submitted', 'verified', 'rejected'].includes(String(req.query.status))) { params.push(req.query.status); where.push(`c.review_status = $${params.length}`); }
    where.push(`(c.active OR c.review_status = 'rejected')`);
    const rows = await query(`SELECT ${LIST} ${FROM} WHERE ${where.join(' AND ')} ORDER BY c.reported_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
    const total = await query(`SELECT COUNT(*)::int AS n ${FROM} WHERE ${where.join(' AND ')}`, params);
    res.json({ reports: rows.rows, total: total.rows[0].n, page, limit });
  } catch (error) {
    console.error('List customer reports error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const find = async (req: Request) =>
  (await query(`SELECT c.id, c.payee_account, ${LIST} ${FROM} WHERE c.ref = $1 AND c.source = 'customer' AND ${inOrg('c.org_id', '$2')}`, [req.params.ref, orgOf(req)])).rows[0] ?? null;

// GET /api/customer-reports/:ref
router.get('/:ref', async (req: Request, res: Response) => {
  try {
    const r = await find(req);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const evidence = (await query('SELECT id, file_name, mime, size, sha256, created_at FROM report_evidence WHERE complaint_id = $1 ORDER BY id', [r.id])).rows;
    const txn = (await query('SELECT transaction_id, sender_id, receiver_id, amount, timestamp FROM transactions WHERE transaction_id = $1', [r.claim.utr])).rows[0] ?? null;
    const { id: _id, ...out } = r;
    res.json({ ...out, evidence, scanned: false, transaction: txn });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/customer-reports/:ref/evidence/:id   the file, as a download, and a record of who opened it
router.get('/:ref/evidence/:id', async (req: Request, res: Response) => {
  try {
    const r = await find(req);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const e = (await query('SELECT * FROM report_evidence WHERE id = $1 AND complaint_id = $2', [parseInt(String(req.params.id), 10) || 0, r.id])).rows[0];
    if (!e) return res.status(404).json({ error: 'Not found' });
    const plain = decrypt(e.data, e.iv, e.auth_tag);
    await query('INSERT INTO report_evidence_views (evidence_id, user_id) VALUES ($1, $2)', [e.id, req.investigator!.id]);
    recordActivity(req, 'view_report_evidence', `${r.ref}/${e.id}`);
    res.set({
      'Content-Type': e.mime, 'Content-Length': String(plain.length), 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${e.file_name}"`, 'Cache-Control': 'no-store',
    }).send(plain);
  } catch (error) {
    console.error('Report evidence error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET, POST /api/customer-reports/:ref/messages
router.get('/:ref/messages', async (req: Request, res: Response) => {
  const r = await find(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json({ messages: await listMessages(r.id) });
});
router.post('/:ref/messages', requireRole(REVIEWERS), async (req: Request, res: Response) => {
  const body = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Write a message (up to 2000 characters).' });
  const r = await find(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  const id = await addMessage(r.id, req.investigator!.id, body.data.body);
  recordActivity(req, 'reply_customer_report', r.ref);
  await notifyCustomer(r.customer_id, { key: `message:${id}`, ref: r.ref, title: 'Your bank replied', body: `Your bank wrote to you about report ${r.ref}.` });
  res.status(201).json({ ok: true });
});

// POST /api/customer-reports/:ref/review  { decision: 'verify' | 'reject', note }
router.post('/:ref/review', requireRole(REVIEWERS), async (req: Request, res: Response) => {
  const parsed = z.object({ decision: z.enum(['verify', 'reject']), note: z.string().trim().max(500).optional() }).safeParse(req.body);
  if (!parsed.success || (parsed.data.decision === 'reject' && (parsed.data.note?.length ?? 0) < 5)) {
    return res.status(400).json({ error: 'Send a decision, and a reason of at least 5 characters when rejecting.' });
  }
  const { decision, note } = parsed.data;
  const me = req.investigator!;
  const client = await pool.connect();
  let freed = false;
  const free = () => { if (!freed) { freed = true; client.release(); } };
  let verified: { id: number; payee: string | null } | null = null;
  try {
    const r = await find(req);
    if (!r) { free(); return res.status(404).json({ error: 'Not found' }); }
    if (!r.active || r.review_status !== 'submitted') { free(); return res.status(409).json({ error: 'This report is no longer waiting for review.' }); }

    await client.query('BEGIN');
    if (decision === 'reject') {
      await client.query(`UPDATE complaints SET review_status = 'rejected', active = false, reviewed_by = $2, reviewed_at = now(), review_note = $3, trust_note = 'Rejected by the bank.' WHERE id = $1`, [r.id, me.id, note]);
      await client.query('UPDATE complaint_transactions SET active = false WHERE complaint_id = $1', [r.id]);
      await client.query('UPDATE customers SET reports_rejected = reports_rejected + 1 WHERE id = $1', [r.customer_id]);
    } else {
      // If MuleGraph knows the payment, it must have left an account of this bank: the desk cannot vouch for another bank's customer.
      const t = (await client.query(
        `SELECT t.sender_id, t.receiver_id, t.amount, (SELECT a.org_id FROM accounts a WHERE a.account_id = t.sender_id) AS sender_org
         FROM transactions t WHERE t.transaction_id = $1`, [r.claim.utr])).rows[0];
      if (t && t.sender_org !== r.org_id) {
        await client.query('ROLLBACK');
        free();
        return res.status(409).json({ error: 'This payment was not sent from an account of this bank. Reject the report, or ask the customer to pick the right bank.', code: 'wrong_bank' });
      }
      await client.query(
        `UPDATE complaints SET review_status = 'verified', trust_level = 'L1', reviewed_by = $2, reviewed_at = now(), review_note = $3,
           trust_note = $4, victim_account = COALESCE($5, victim_account), payee_account = $6, amount = $7 WHERE id = $1`,
        [r.id, me.id, note ?? null,
          t ? 'Verified by the bank desk against the payment record.' : 'Verified by the bank desk. The payment is not in MuleGraph data, so no alert can be raised.',
          t?.sender_id ?? null, t?.receiver_id ?? null, t ? t.amount : 0]);
      if (t) await client.query('UPDATE complaint_transactions SET verified = true WHERE complaint_id = $1', [r.id]);
      verified = { id: r.id, payee: t?.receiver_id ?? null };
    }
    await client.query('COMMIT');
    free();

    if (verified?.payee) {
      await reevaluate(verified.id);
      await raiseAlert(verified.id);
      const others = (await query(`SELECT id FROM complaints WHERE payee_account = $1 AND id <> $2 AND active AND trust_level <> 'L0'`, [verified.payee, verified.id])).rows;
      for (const o of others) await raiseAlert(o.id);
    }
    recordActivity(req, `${decision}_customer_report`, r.ref, { note: note ?? null });
    await notifyCustomer(r.customer_id, {
      key: `report:${r.ref}:${decision}`, ref: r.ref, title: decision === 'verify' ? 'Report verified' : 'Report not accepted',
      body: decision === 'verify' ? `Your bank verified report ${r.ref}.` : `Your bank did not accept report ${r.ref}. Contact your bank if you think this is wrong.`,
    });
    const out = await find(req);
    res.json({ ref: r.ref, review_status: out.review_status, trust_level: out.trust_level });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    free();
    // The payment is already in another verified complaint.
    if (error?.code === '23505') return res.status(409).json({ error: 'This payment is already in another verified complaint. Reject this report as a duplicate.', code: 'duplicate_payment' });
    console.error('Review report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/customer-reports/customers/:id/unblock   a supervisor lets a paused customer file again
router.post('/customers/:id/unblock', requireRole(APPROVERS), async (req: Request, res: Response) => {
  const id = parseInt(String(req.params.id), 10) || 0;
  const r = await query(
    `UPDATE customers SET reports_rejected = 0 WHERE id = $1 AND reports_rejected >= $2
       AND EXISTS (SELECT 1 FROM complaints c WHERE c.customer_id = customers.id AND ${inOrg('c.org_id', '$3')}) RETURNING id`, [id, REJECTED_LIMIT, orgOf(req)]);
  if (!r.rows.length) return res.status(404).json({ error: 'No paused customer found.' });
  recordActivity(req, 'unblock_customer_reports', String(id));
  res.json({ id, paused: false });
});

export default router;
