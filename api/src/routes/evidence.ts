import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { addEvent } from '../lib/cases';
import { recordActivity } from '../middleware/activity';

// Evidence belongs to a case, so it is visible to the organisation that owns the case.
const router = Router();

const Sha256 = z.string().toLowerCase().regex(/^[0-9a-f]{64}$/);
const NewEvidence = z.object({
  incident_id: z.number().int().positive().max(2147483647),
  file_url: z.string().trim().min(1).max(2000),
  file_type: z.string().trim().max(50).nullish(),
  sha256_hash: Sha256,
});

// POST /api/evidence
router.post('/', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = NewEvidence.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Send the case, the file and its SHA-256.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  }
  const { incident_id, file_url, file_type, sha256_hash } = parsed.data;
  try {
    const result = await query(
      `INSERT INTO evidence (incident_id, file_url, file_type, sha256_hash, registered_by)
       SELECT i.id, $2, $3, $4, $6 FROM incidents i WHERE i.id = $1 AND ${inOrg('i.org_id', '$5')} RETURNING *`,
      [incident_id, file_url, file_type, sha256_hash, orgOf(req), req.investigator!.id]
    );
    if (!result.rows.length) return res.status(400).json({ error: 'No such case in your organisation.', fields: ['incident_id'] });
    await addEvent(incident_id, req.investigator!.id, 'evidence', { id: result.rows[0].id, step: 'registered', sha256: sha256_hash });
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Register evidence error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/evidence?incident_id=  the evidence of one case, with who registered and verified it
router.get('/', async (req: Request, res: Response) => {
  const incident = Number(req.query.incident_id);
  if (!Number.isInteger(incident) || incident < 1 || incident > 2147483647) return res.status(400).json({ error: 'Send incident_id.' });
  try {
    const result = await query(
      `SELECT e.*, rb.name AS registered_by_name, vb.name AS verified_by_name FROM evidence e JOIN incidents i ON i.id = e.incident_id
       LEFT JOIN users rb ON rb.id = e.registered_by LEFT JOIN users vb ON vb.id = e.verified_by
       WHERE e.incident_id = $1 AND ${inOrg('i.org_id', '$2')} ORDER BY e.uploaded_at`, [incident, orgOf(req)]);
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/evidence/verify?sha256=<hex>: is a file with this SHA-256 registered as evidence in the organisation?
router.get('/verify', async (req: Request, res: Response) => {
  const parsed = Sha256.safeParse(req.query.sha256);
  if (!parsed.success) return res.status(400).json({ error: 'sha256 must be 64 hex characters' });
  const sha256 = parsed.data;
  try {
    const result = await query(
      `SELECT e.id, e.incident_id, e.file_type, e.uploaded_at FROM evidence e JOIN incidents i ON i.id = e.incident_id
       WHERE LOWER(e.sha256_hash) = $1 AND ${inOrg('i.org_id', '$2')} ORDER BY e.uploaded_at LIMIT 1`,
      [sha256, orgOf(req)]
    );
    res.json({ sha256, match: result.rows.length > 0, evidence: result.rows[0] ?? null });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/evidence/:id
router.get('/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(404).json({ error: 'Not found' });
  try {
    const result = await query(
      `SELECT e.* FROM evidence e JOIN incidents i ON i.id = e.incident_id WHERE e.id = $1 AND ${inOrg('i.org_id', '$2')}`,
      [id, orgOf(req)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/evidence/:id/verify and /dispute: a second pair of eyes confirms the file, or says it does not match
for (const [name, status] of [['verify', 'verified'], ['dispute', 'disputed']] as const) {
  router.post(`/:id/${name}`, requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return res.status(404).json({ error: 'Not found' });
    try {
      const found = (await query(
        `SELECT e.*, i.id AS case_pk FROM evidence e JOIN incidents i ON i.id = e.incident_id WHERE e.id = $1 AND ${inOrg('i.org_id', '$2')}`, [id, orgOf(req)])).rows[0];
      if (!found) return res.status(404).json({ error: 'Not found' });
      if (found.registered_by === req.investigator!.id) return res.status(409).json({ error: 'Someone other than the person who registered the file has to check it.' });
      const r = await query(`UPDATE evidence SET status = $2, verified_by = $3, verified_at = now() WHERE id = $1 RETURNING *`, [id, status, req.investigator!.id]);
      await addEvent(found.case_pk, req.investigator!.id, 'evidence', { id, step: status });
      recordActivity(req, `evidence_${name}`, String(id));
      res.json(r.rows[0]);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  });
}

export default router;
