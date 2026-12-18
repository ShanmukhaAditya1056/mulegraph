import { Router, Request, Response } from 'express';
import PDFDocument from 'pdfkit';
import pool, { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { addEvent } from '../lib/cases';
import { decrypt, encrypt } from '../lib/evidence';
import { maskUpi } from '../lib/mask';

/** Case reports as PDF. The file's SHA-256 is registered as evidence, so anyone can check a copy is unchanged. */
const router = Router();

const words = (s: unknown) => String(s ?? '-').replace(/_/g, ' ');
const when = (d: unknown) => (d ? new Date(d as string).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '-');
const rupees = (n: unknown) => (n === null || n === undefined ? '-' : `Rs ${Number(n).toLocaleString('en-IN')}`);

const render = async (c: any, author: string): Promise<Buffer> => {
  const [events, actions, complaints, evidence, upi] = await Promise.all([
    query(`SELECT e.type, e.payload, e.at, u.name FROM case_events e LEFT JOIN users u ON u.id = e.actor WHERE e.case_id = $1 ORDER BY e.id LIMIT 500`, [c.id]),
    query(`SELECT id, type, account_id, amount, status, legal_basis_kind, legal_basis_ref FROM action_requests WHERE case_id = $1 ORDER BY id`, [c.id]),
    query(`SELECT ref, trust_level, amount, victim_account, scam_type FROM complaints WHERE case_id = $1 AND active ORDER BY id`, [c.id]),
    query(`SELECT id, file_type, sha256_hash, status FROM evidence WHERE incident_id = $1 ORDER BY id`, [c.id]),
    query(`SELECT upi_id FROM transactions WHERE sender_id = $1 AND upi_id IS NOT NULL LIMIT 1`, [c.user_id]),
  ]);
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (b: Buffer) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const section = (title: string, lines: string[]) => {
    doc.moveDown().font('Helvetica-Bold').fontSize(12).text(title).font('Helvetica').fontSize(10);
    for (const l of lines.length ? lines : ['None.']) doc.text(l);
  };
  doc.font('Helvetica-Bold').fontSize(18).text(`MuleGraph case report ${c.case_id}`);
  doc.font('Helvetica').fontSize(9).text(`Generated ${when(new Date())} by ${author}. Demonstration system with simulated data: not an official record.`);
  section('Case', [
    `Status: ${words(c.status)}${c.disposition ? ` (${words(c.disposition)})` : ''}`,
    `Type: ${c.incident_type}`,
    `Suspect account: ${c.user_id}${upi.rows[0] ? ` (${maskUpi(upi.rows[0].upi_id)})` : ''}`,
    `Reported amount: ${rupees(c.reported_amount)}`,
    `Priority: ${c.priority}. Owner: ${c.owner_name ?? '-'}`,
    `Opened: ${when(c.created_at)}. Closed: ${when(c.closed_at)}`,
    ...(c.description ? [`Details: ${c.description}`] : []),
  ]);
  section('Complaints', complaints.rows.map((r: any) => `${r.ref} (${r.trust_level}): ${rupees(r.amount)}, victim ${r.victim_account}, ${words(r.scam_type)}`));
  section('Bank actions', actions.rows.map((r: any) => `#${r.id} ${words(r.type)} ${r.amount ? rupees(r.amount) : ''} on ${r.account_id}: ${r.status}. Basis: ${words(r.legal_basis_kind)} ${r.legal_basis_ref ?? ''}`));
  section('Evidence', evidence.rows.map((r: any) => `#${r.id} ${r.file_type ?? ''} ${r.status}: SHA-256 ${r.sha256_hash}`));
  section('Timeline', events.rows.map((e: any) =>
    `${when(e.at)}  ${e.name ?? 'System'}: ${e.type === 'comment' ? e.payload.comment : `${words(e.type)} ${words(e.payload.to ?? e.payload.step ?? e.payload.kind ?? '')}`}`));
  doc.end();
  return done;
};

// POST /api/reports/case/:id  (:id is the case number, such as CAS-1234)
router.post('/case/:id', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const me = req.investigator!;
  try {
    const c = (await query(`SELECT i.*, u.name AS owner_name FROM incidents i LEFT JOIN users u ON u.id = i.owner WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')}`,
      [req.params.id, orgOf(req)])).rows[0];
    if (!c) return res.status(404).json({ error: 'Not found' });
    const enc = encrypt(await render(c, me.name ?? 'an investigator'));
    const client = await pool.connect();
    let id: number;
    let evidenceId: number;
    try {
      await client.query('BEGIN');
      id = (await client.query(`INSERT INTO case_reports (case_id, sha256, data, iv, auth_tag, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [c.id, enc.sha256, enc.data, enc.iv, enc.authTag, me.id])).rows[0].id;
      evidenceId = (await client.query(
        `INSERT INTO evidence (incident_id, file_url, file_type, sha256_hash, registered_by) VALUES ($1, $2, 'application/pdf', $3, $4) RETURNING id`,
        [c.id, `/api/reports/${id}/download`, enc.sha256, me.id])).rows[0].id;
      await client.query('UPDATE case_reports SET evidence_id = $2 WHERE id = $1', [id, evidenceId]);
      await addEvent(c.id, me.id, 'evidence', { id: evidenceId, step: 'report generated', sha256: enc.sha256 }, client);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    res.status(201).json({ id, evidence_id: evidenceId, sha256: enc.sha256, download: `/api/reports/${id}/download` });
    recordActivity(req, 'generate_report', c.case_id);
  } catch (error) {
    console.error('Report error:', error);
    res.status(500).json({ error: 'The report could not be generated.' });
  }
});

// GET /api/reports/:id/download
router.get('/:id/download', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(404).json({ error: 'Not found' });
  try {
    const r = (await query(`SELECT r.*, i.case_id AS case_ref FROM case_reports r JOIN incidents i ON i.id = r.case_id WHERE r.id = $1 AND ${inOrg('i.org_id', '$2')}`,
      [id, orgOf(req)])).rows[0];
    if (!r) return res.status(404).json({ error: 'Not found' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${r.case_ref}-report-${r.id}.pdf"`);
    res.send(decrypt(r.data, r.iv, r.auth_tag));
    recordActivity(req, 'download_report', r.case_ref);
  } catch (error) {
    console.error('Report download error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
