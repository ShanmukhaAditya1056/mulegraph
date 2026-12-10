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
