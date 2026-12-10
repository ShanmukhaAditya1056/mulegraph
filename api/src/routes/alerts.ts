import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';

const router = Router();

// GET /api/alerts
router.get('/', async (req: Request, res: Response) => {
  try {
    const result = await query('SELECT * FROM alerts ORDER BY created_at DESC');
    res.json({ alerts: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/alerts/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const result = await query('SELECT * FROM alerts WHERE id = $1', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
