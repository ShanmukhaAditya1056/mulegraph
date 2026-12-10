import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';

const router = Router();

// POST /api/reports
router.post('/', async (req: Request, res: Response) => {
  const { investigation_id, generated_pdf_url, metadata } = req.body;
  try {
    const result = await query(
      `INSERT INTO reports (investigation_id, generated_pdf_url, metadata) VALUES ($1, $2, $3) RETURNING *`,
      [investigation_id, generated_pdf_url, metadata]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/reports/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const result = await query('SELECT * FROM reports WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
