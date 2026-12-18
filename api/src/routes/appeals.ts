import crypto from 'crypto';
import express, { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { BANK_DESK, CASE_READERS, CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { addEvent } from '../lib/cases';
import { decrypt, encrypt, MAX_FILE_BYTES, MAX_FILES, safeName, sniff } from '../lib/evidence';
import { caseRooms, deskRoom, emit } from '../realtime';

/**
 * Appeals against a hold or freeze (MULEGRAPH_2.0_PLAN.md, section 15.7). The account holder objects at their
 * bank and the bank desk records it; an investigator of the case decides. Releasing still needs the usual
 * maker-checker, and a hold under a police notice or court order is not MuleGraph's to release.
 */
const router = Router();

export const APPEAL_DAYS = Number(process.env.APPEAL_DAYS) || 7;
const OFFICIAL = ['police_notice', 'court_order'];

const COLUMNS = `p.id, p.ref, p.action_id, i.case_id, p.account_id, p.reason, p.status, p.deadline, p.filed_at, p.decided_at, p.decision_note,
  a.type, a.amount, a.legal_basis_kind, f.name AS filed_by_name, d.name AS decided_by_name, (p.status = 'open' AND p.deadline < now()) AS overdue,
  (SELECT COALESCE(json_agg(json_build_object('id', x.id, 'name', x.file_name, 'mime', x.mime) ORDER BY x.id), '[]'::json) FROM appeal_files x WHERE x.appeal_id = p.id) AS files`;
const FROM = `FROM appeals p JOIN incidents i ON i.id = p.case_id JOIN action_requests a ON a.id = p.action_id
  JOIN users f ON f.id = p.filed_by LEFT JOIN users d ON d.id = p.decided_by`;

const one = async (id: number) => (await query(`SELECT ${COLUMNS} ${FROM} WHERE p.id = $1`, [id])).rows[0];

// GET /api/appeals?status=open  the bank desk sees its bank's, case readers those of their organisation's cases
router.get('/', requireRole([...CASE_READERS, ...BANK_DESK]), async (req: Request, res: Response) => {
  try {
    const desk = req.investigator!.role === 'bank_analyst';
    const params: unknown[] = [orgOf(req)];
    const where = [desk ? 'p.bank_org_id = $1::int' : inOrg('i.org_id', '$1')];
    if (req.query.status) { params.push(String(req.query.status)); where.push(`p.status = $${params.length}`); }
    res.json({ appeals: (await query(`SELECT ${COLUMNS} ${FROM} WHERE ${where.join(' AND ')} ORDER BY (p.status = 'open') DESC, p.deadline LIMIT 200`, params)).rows });
  } catch (error) {
    console.error('List appeals error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newRef = () => `AP-${Array.from(crypto.randomBytes(6), (b) => REF_CHARS[b % REF_CHARS.length]).join('')}`;

// POST /api/appeals  { action_id, reason }
router.post('/', requireRole(BANK_DESK), async (req: Request, res: Response) => {
  const parsed = z.object({ action_id: z.number().int().positive().max(2147483647), reason: z.string().trim().min(10).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the request number and the holder\'s reason (at least 10 characters).' });
  const me = req.investigator!;
  try {
    const a = (await query(
      `SELECT a.*, i.org_id AS case_org, i.case_id AS case_ref FROM action_requests a JOIN incidents i ON i.id = a.case_id
       WHERE a.id = $1 AND a.bank_org_id = $2 AND a.type IN ('hold', 'debit_freeze') AND a.status = 'accepted'`, [parsed.data.action_id, me.orgId])).rows[0];
    if (!a) return res.status(404).json({ error: 'No hold or freeze of your bank with that number.' });
    const created = (await query(
      `INSERT INTO appeals (ref, action_id, case_id, account_id, bank_org_id, reason, deadline, filed_by)
       VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7::int), $8) RETURNING id, ref`,
      [newRef(), a.id, a.case_id, a.account_id, a.bank_org_id, parsed.data.reason, APPEAL_DAYS, me.id])).rows[0];
    await addEvent(a.case_id, me.id, 'appeal', { ref: created.ref, step: 'filed', action: a.id });
    res.status(201).json(await one(created.id));
    recordActivity(req, 'file_appeal', created.ref);
    emit('case_updated', { case_id: a.case_ref }, caseRooms(a.case_org));
  } catch (error: any) {
    if (error?.code === '23505') return res.status(409).json({ error: 'There is already an open appeal against this hold.' });
    console.error('File appeal error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/appeals/:id/decision  { decision: 'upheld' | 'released', note }
router.post('/:id/decision', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(404).json({ error: 'Not found' });
  const parsed = z.object({ decision: z.enum(['upheld', 'released']), note: z.string().trim().min(5).max(1000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the decision and a reason of at least 5 characters.' });
  const { decision, note } = parsed.data;
  const me = req.investigator!;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const p = (await client.query(
      `SELECT p.*, a.legal_basis_kind, i.org_id AS case_org, i.case_id AS case_ref FROM appeals p
       JOIN action_requests a ON a.id = p.action_id JOIN incidents i ON i.id = p.case_id
       WHERE p.id = $1 AND ${inOrg('i.org_id', '$2')} FOR UPDATE OF p`, [id, orgOf(req)])).rows[0];
    const refuse = async (code: number, error: string) => { await client.query('ROLLBACK'); return res.status(code).json({ error }); };
    if (!p) return await refuse(404, 'Not found');
    if (p.status !== 'open') return await refuse(409, `This appeal is already ${p.status}.`);
    let release: number | null = null;
    if (decision === 'released') {
      if (OFFICIAL.includes(p.legal_basis_kind)) return await refuse(409, 'This hold rests on a police notice or court order. Releasing it is their decision: record the objection and uphold it here.');
      release = (await client.query(
        `INSERT INTO action_requests (case_id, account_id, bank_org_id, type, legal_basis_kind, releases_action_id, maker, review_by)
         VALUES ($1, $2, $3, 'release', 'none', $4, $5, CURRENT_DATE + 7) RETURNING id`,
        [p.case_id, p.account_id, p.bank_org_id, p.action_id, me.id])).rows[0].id;
      await addEvent(p.case_id, me.id, 'action', { id: release, step: 'requested', type: 'release', account: p.account_id }, client);
    }
    await client.query(`UPDATE appeals SET status = $2, decided_by = $3, decision_note = $4, decided_at = now(), release_action_id = $5 WHERE id = $1`,
      [id, decision, me.id, note, release]);
    await addEvent(p.case_id, me.id, 'appeal', { ref: p.ref, step: decision }, client);
    await client.query('COMMIT');
    res.json(await one(id));
    recordActivity(req, 'decide_appeal', p.ref, { decision });
    emit('case_updated', { case_id: p.case_ref }, [...caseRooms(p.case_org), deskRoom(p.bank_org_id)]);
    if (release) emit('action_pending', { action_id: release, case_id: p.case_ref, status: 'requested' }, caseRooms(p.case_org));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Appeal decision error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// POST /api/appeals/:id/files?name=rent.pdf   raw bytes, from the desk of the bank that recorded the appeal
const rawFile = (req: Request, res: Response, next: NextFunction) =>
  express.raw({ type: () => true, limit: MAX_FILE_BYTES })(req, res, (err) =>
    (err ? res.status(413).json({ error: `A file can be at most ${MAX_FILE_BYTES / 1024 / 1024} MB.` }) : next()));

const idNum = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null; };

router.post('/:id/files', requireRole(BANK_DESK), rawFile, async (req: Request, res: Response) => {
  const id = idNum(req.params.id);
  const file = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const mime = sniff(file); // the type comes from the bytes, never from what the browser says
  if (!mime) return res.status(415).json({ error: 'Attach a PNG, JPEG or PDF file.' });
  try {
    const p = id && (await query(
      `SELECT p.id, p.status, (SELECT COUNT(*)::int FROM appeal_files x WHERE x.appeal_id = p.id) AS files FROM appeals p WHERE p.id = $1 AND p.bank_org_id = $2`,
      [id, req.investigator!.orgId])).rows[0];
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (p.status !== 'open') return res.status(409).json({ error: 'This appeal is already decided.' });
    if (p.files >= MAX_FILES) return res.status(409).json({ error: `At most ${MAX_FILES} files per appeal.` });
    const enc = encrypt(file);
    await query(
      `INSERT INTO appeal_files (appeal_id, file_name, mime, size, sha256, iv, auth_tag, data, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [p.id, safeName(String(req.query.name ?? 'file')), mime, file.length, enc.sha256, enc.iv, enc.authTag, enc.data, req.investigator!.id]);
    res.status(201).json(await one(p.id));
    recordActivity(req, 'appeal_file', String(p.id));
  } catch (error) {
    console.error('Appeal file error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/appeals/:id/files/:file   always a download, never shown inline
router.get('/:id/files/:file', requireRole([...CASE_READERS, ...BANK_DESK]), async (req: Request, res: Response) => {
  const id = idNum(req.params.id);
  const file = idNum(req.params.file);
  if (!id || !file) return res.status(404).json({ error: 'Not found' });
  try {
    const desk = req.investigator!.role === 'bank_analyst';
    const f = (await query(
      `SELECT x.* FROM appeal_files x JOIN appeals p ON p.id = x.appeal_id JOIN incidents i ON i.id = p.case_id
       WHERE x.id = $1 AND p.id = $2 AND ${desk ? 'p.bank_org_id = $3::int' : inOrg('i.org_id', '$3')}`, [file, id, orgOf(req)])).rows[0];
    if (!f) return res.status(404).json({ error: 'Not found' });
    res.set({ 'Content-Type': f.mime, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `attachment; filename="${f.file_name}"`, 'Cache-Control': 'no-store' });
    res.send(decrypt(f.data, f.iv, f.auth_tag));
    recordActivity(req, 'view_appeal_file', String(id));
  } catch (error) {
    console.error('Appeal file download error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

/** Tells each organisation, once, about appeals that passed their deadline undecided. */
export const notifyOverdueAppeals = async () => {
  const r = await query(
    `UPDATE appeals p SET overdue_notified_at = now() FROM incidents i
     WHERE i.id = p.case_id AND p.status = 'open' AND p.deadline < now() AND p.overdue_notified_at IS NULL
     RETURNING p.ref, i.case_id, i.org_id`);
  for (const a of r.rows) emit('appeal_overdue', { ref: a.ref, case_id: a.case_id }, caseRooms(a.org_id));
  return r.rows.length;
};

export default router;
