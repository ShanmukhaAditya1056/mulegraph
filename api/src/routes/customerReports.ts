import crypto from 'crypto';
import express, { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { verifyCaptcha } from '../lib/captcha';
import { WITHDRAW_HOURS } from '../lib/complaints';
import { withinDailyLimit } from '../lib/customerLimits';
import { notifyCustomer } from '../lib/customerNotify';
import { addMessage, listMessages } from '../lib/reportMessages';
import { encrypt, MAX_FILE_BYTES, MAX_FILES, safeName, sniff } from '../lib/evidence';

/**
 * A customer reports a scam and leaves. The report is a complaint at trust level L0 (a tip): it raises no alert,
 * freezes nothing and is never a training label until a person at the bank verifies it (section 15 and 17).
 * Customers see a simple status and never the trust level, the automatic match or a reviewer's note.
 */
const router = Router();

export const REPORTS_PER_DAY = 3;
export const REPORTS_PER_IP_PER_DAY = 10;
export const REJECTED_LIMIT = 3;

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => `MG-C-${new Date().getFullYear()}-${Array.from(crypto.randomBytes(6), (b) => REF_CHARS[b % REF_CHARS.length]).join('')}`;
const ipHash = (ip: string) => crypto.createHash('sha256').update(`${process.env.IP_HASH_SALT ?? 'mulegraph'}:${ip}`).digest('hex');

const NewReport = z.object({
  bank_org_id: z.number().int().positive(),
  utr: z.string().trim().min(6).max(30).regex(/^[A-Za-z0-9-]+$/, 'letters, digits and dashes only'),
  amount: z.number().positive().max(100_000_000),
  paid_at: z.string().datetime({ offset: true }),
  sender: z.string().trim().min(1).max(100),
  receiver: z.string().trim().min(1).max(100),
  scam_type: z.enum(['task_scam', 'investment', 'customer_care', 'loan_app', 'purchase_dispute', 'other']),
  ncrp_ack_no: z.string().trim().min(3).max(40).optional(),
  description: z.string().trim().max(2000).optional(),
  declaration: z.literal(true),
  captcha_token: z.string().min(1).max(4096),
});

/** What the customer may see. */
type Status = 'received' | 'verified' | 'not_accepted' | 'withdrawn';
const statusOf = (r: { active: boolean; withdrawn_at: unknown; review_status: string }): Status =>
  r.withdrawn_at ? 'withdrawn' : r.review_status === 'rejected' ? 'not_accepted' : r.review_status === 'verified' ? 'verified' : 'received';

const COLUMNS = `c.ref, c.active, c.withdrawn_at, c.review_status, c.scam_type, c.reported_at, o.name AS bank,
  c.claim->>'utr' AS utr, (c.claim->>'amount')::numeric AS amount,
  (SELECT COUNT(*)::int FROM report_evidence e WHERE e.complaint_id = c.id) AS files`;
const shape = (r: any) => ({
  ref: r.ref, status: statusOf(r), bank: r.bank, utr: r.utr, amount: Number(r.amount), scamType: r.scam_type,
  submittedAt: r.reported_at, files: r.files, canWithdraw: r.active && r.review_status === 'submitted' && Date.now() - new Date(r.reported_at).getTime() <= WITHDRAW_HOURS * 3600_000,
});
const mine = async (req: Request) =>
  (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id WHERE c.ref = $1 AND c.customer_id = $2`,
    [req.params.ref, req.customer!.id])).rows[0] ?? null;

// POST /api/customer/reports   Idempotency-Key: <uuid>
router.post('/', async (req: Request, res: Response) => {
  const key = String(req.headers['idempotency-key'] ?? '');
  if (key.length < 8 || key.length > 100) return res.status(400).json({ error: 'Send an Idempotency-Key header (8 to 100 characters).' });
  const parsed = NewReport.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the report: every field except the description and the NCRP number is needed, and you must confirm it is true.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  const d = parsed.data;
  const me = req.customer!;
  try {
    // The same submit sent twice (a double click, a retry) returns the first answer.
    const again = (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id WHERE c.customer_id = $1 AND c.idempotency_key = $2`, [me.id, key])).rows[0];
    if (again) return res.status(200).json(shape(again));

    const rejected = (await query('SELECT reports_rejected FROM customers WHERE id = $1', [me.id])).rows[0].reports_rejected;
    if (rejected >= REJECTED_LIMIT) return res.status(403).json({ error: 'New reports are paused on your account. Contact your bank.', code: 'reports_paused' });

    if (new Date(d.paid_at).getTime() > Date.now() + 5 * 60_000) return res.status(400).json({ error: 'The payment time is in the future.', fields: ['paid_at'] });
    const bank = (await query(`SELECT id FROM organizations WHERE id = $1 AND type = 'bank'`, [d.bank_org_id])).rows[0];
    if (!bank) return res.status(400).json({ error: 'Choose a bank from the list.', fields: ['bank_org_id'] });

    const ip = req.ip ?? '';
    const captcha = await verifyCaptcha(d.captcha_token, ip || undefined);
    if (captcha === 'unavailable') return res.status(503).json({ error: 'We cannot check the captcha right now. Try again later.', code: 'captcha_unavailable' });
    if (captcha === 'failed') return res.status(400).json({ error: 'The captcha was not accepted. Try again.', code: 'captcha_failed' });

    // The same UTR from the same customer is one report.
    const dup = (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id
      WHERE c.customer_id = $1 AND c.active AND LOWER(c.claim->>'utr') = LOWER($2) ORDER BY c.id LIMIT 1`, [me.id, d.utr])).rows[0];
    if (dup) return res.status(200).json({ ...shape(dup), duplicate: true });

    if (!(await withinDailyLimit(`report_cust:${me.id}`, REPORTS_PER_DAY))) return res.status(429).json({ error: `At most ${REPORTS_PER_DAY} reports a day. Try again tomorrow.` });
    const hash = ipHash(ip);
    if (!(await withinDailyLimit(`report_ip:${hash}`, REPORTS_PER_IP_PER_DAY))) return res.status(429).json({ error: 'Too many reports from this network today. Try again tomorrow.' });

    // A hint for the reviewer: does MuleGraph know this payment, and does it agree with what was typed?
    // A payment names the receiver by account; the typed UPI ID counts if that account has paid from it.
    const t = (await query(
      `SELECT t.sender_id, t.upi_id, t.receiver_id, t.amount,
              EXISTS (SELECT 1 FROM transactions o WHERE o.sender_id = t.receiver_id AND LOWER(o.upi_id) = LOWER($2)) AS receiver_upi_known
       FROM transactions t WHERE t.transaction_id = $1`, [d.utr, d.receiver])).rows[0];
    const same = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();
    const match = !t ? 'unmatched'
      : Math.abs(Number(t.amount) - d.amount) < 0.01 && (same(t.sender_id, d.sender) || same(t.upi_id, d.sender)) && (same(t.receiver_id, d.receiver) || t.receiver_upi_known) ? 'matched' : 'partial';

    const ref = newRef();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const row = (await client.query(
        `INSERT INTO complaints (ref, org_id, victim_account, payee_account, amount, scam_type, channel, ncrp_ack_no, description, trust_level, trust_note,
                                 source, customer_id, claim, match_status, review_status, idempotency_key, ip_hash)
         VALUES ($1, $2, $3, NULL, 0, $4, 'app', $5, $6, 'L0', $7, 'customer', $8, $9::jsonb, $10, 'submitted', $11, $12) RETURNING id`,
        [ref, d.bank_org_id, d.sender, d.scam_type, d.ncrp_ack_no ?? null, d.description ?? null,
          'Customer report: waiting for the bank to verify it.', me.id,
          JSON.stringify({ utr: d.utr, amount: d.amount, paid_at: d.paid_at, sender: d.sender, receiver: d.receiver, declared: true }), match, key, hash])).rows[0];
      await client.query('INSERT INTO complaint_transactions (complaint_id, txn_id, verified) VALUES ($1, $2, false)', [row.id, d.utr]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    const out = (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id WHERE c.ref = $1`, [ref])).rows[0];
    await notifyCustomer(me.id, { key: `report:${ref}:received`, ref, title: 'Report received', body: `Your report ${ref} was sent to ${out.bank}.` });
    res.status(201).json(shape(out));
  } catch (error: any) {
    // Two identical submits at the same moment: the unique index let one through.
    if (error?.code === '23505') {
      const again = (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id WHERE c.customer_id = $1 AND c.idempotency_key = $2`, [me.id, key])).rows[0];
      if (again) return res.status(200).json(shape(again));
    }
    console.error('Customer report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/customer/reports
router.get('/', async (req: Request, res: Response) => {
  const rows = (await query(`SELECT c.id, ${COLUMNS} FROM complaints c JOIN organizations o ON o.id = c.org_id
    WHERE c.customer_id = $1 ORDER BY c.reported_at DESC LIMIT 100`, [req.customer!.id])).rows;
  res.json({ reports: rows.map(shape) });
});

// GET /api/customer/reports/:ref   someone else's report looks exactly like a missing one
router.get('/:ref', async (req: Request, res: Response) => {
  const r = await mine(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json(shape(r));
});

// POST /api/customer/reports/:ref/evidence?name=screenshot.png   raw file bytes
const rawFile = (req: Request, res: Response, next: NextFunction) =>
  express.raw({ type: () => true, limit: MAX_FILE_BYTES })(req, res, (err) =>
    err ? res.status(err.type === 'entity.too.large' ? 413 : 400).json({ error: err.type === 'entity.too.large' ? 'The file is over 5 MB.' : 'Could not read the file.' }) : next());

router.post('/:ref/evidence', rawFile, async (req: Request, res: Response) => {
  const file = req.body as Buffer;
  if (!Buffer.isBuffer(file) || !file.length) return res.status(400).json({ error: 'Send the file as the request body.' });
  const mime = sniff(file);
  if (!mime) return res.status(415).json({ error: 'Only PNG, JPEG or PDF files are accepted.' });
  try {
    const r = await mine(req);
    if (!r) return res.status(404).json({ error: 'Not found' });
    if (!r.active || r.review_status !== 'submitted') return res.status(409).json({ error: 'Files can only be added while the report is waiting for the bank.' });
    if (r.files >= MAX_FILES) return res.status(409).json({ error: `At most ${MAX_FILES} files per report.` });
    const enc = encrypt(file);
    await query(
      `INSERT INTO report_evidence (complaint_id, file_name, mime, size, sha256, iv, auth_tag, data) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [r.id, safeName(String(req.query.name ?? 'evidence')), mime, file.length, enc.sha256, enc.iv, enc.authTag, enc.data]);
    res.status(201).json({ ref: r.ref, files: r.files + 1, sha256: enc.sha256 });
  } catch (error) {
    console.error('Customer evidence error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET, POST /api/customer/reports/:ref/messages   questions and answers between the customer and the bank
router.get('/:ref/messages', async (req: Request, res: Response) => {
  const r = await mine(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  // Which member of staff wrote is the bank's business, not the customer's.
  res.json({ messages: (await listMessages(r.id)).map((m) => ({ id: m.id, fromBank: m.fromBank, body: m.body, at: m.at })) });
});
router.post('/:ref/messages', async (req: Request, res: Response) => {
  const body = z.object({ body: z.string().trim().min(1).max(2000) }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Write a message (up to 2000 characters).' });
  const r = await mine(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  if (!(await withinDailyLimit(`message:${req.customer!.id}`, 20))) return res.status(429).json({ error: 'Too many messages today. Try again tomorrow.' });
  await addMessage(r.id, null, body.data.body);
  res.status(201).json({ ok: true });
});

// POST /api/customer/reports/:ref/withdraw
router.post('/:ref/withdraw', async (req: Request, res: Response) => {
  const r = await mine(req);
  if (!r) return res.status(404).json({ error: 'Not found' });
  if (!r.active) return res.status(409).json({ error: 'This report is already closed.' });
  if (r.review_status !== 'submitted') return res.status(409).json({ error: 'The bank has already reviewed this report.' });
  if (Date.now() - new Date(r.reported_at).getTime() > WITHDRAW_HOURS * 3600_000) return res.status(409).json({ error: `A report can be withdrawn within ${WITHDRAW_HOURS} hours.` });
  await query('UPDATE complaints SET active = false, withdrawn_at = now() WHERE id = $1', [r.id]);
  await query('UPDATE complaint_transactions SET active = false WHERE complaint_id = $1', [r.id]);
  res.json({ ref: r.ref, status: 'withdrawn' });
});

export default router;
