import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';

const router = Router();

// POST /api/evidence
router.post('/', async (req: Request, res: Response) => {
  const { incident_id, file_url, file_type, sha256_hash } = req.body;
  try {
    const result = await query(
      `INSERT INTO evidence (incident_id, file_url, file_type, sha256_hash) VALUES ($1, $2, $3, $4) RETURNING *`,
      [incident_id, file_url, file_type, sha256_hash]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/evidence/verify?sha256=<hex>: is a file with this SHA-256 registered as evidence?
router.get('/verify', async (req: Request, res: Response) => {
  const sha256 = String(req.query.sha256 ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) return res.status(400).json({ error: 'sha256 must be 64 hex characters' });
  try {
    const result = await query(
      'SELECT id, incident_id, file_type, uploaded_at FROM evidence WHERE LOWER(sha256_hash) = $1 ORDER BY uploaded_at LIMIT 1',
      [sha256]
    );
    res.json({ sha256, match: result.rows.length > 0, evidence: result.rows[0] ?? null });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/evidence/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const result = await query('SELECT * FROM evidence WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
