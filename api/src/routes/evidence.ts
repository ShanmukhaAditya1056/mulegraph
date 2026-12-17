import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';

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
      `INSERT INTO evidence (incident_id, file_url, file_type, sha256_hash)
       SELECT i.id, $2, $3, $4 FROM incidents i WHERE i.id = $1 AND ${inOrg('i.org_id', '$5')} RETURNING *`,
      [incident_id, file_url, file_type, sha256_hash, orgOf(req)]
    );
    if (!result.rows.length) return res.status(400).json({ error: 'No such case in your organisation.', fields: ['incident_id'] });
    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Register evidence error:', error);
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

export default router;
