import { Router, Request, Response } from 'express';
import { requireAccountInScope } from '../lib/scope';

const router = Router();

// ML service address (QA runs point this at a throwaway instance).
const ML_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';

// GET /api/analysis/:id
router.get('/:id', requireAccountInScope, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const mlRes = await fetch(`${ML_URL}/analyze-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_id: id })
    });
    if (!mlRes.ok) {
       // Not in the last scoring run: say so instead of giving a score.
       if (mlRes.status === 404) {
          return res.json({ id, scored: false, explanations: [] });
       }
       throw new Error(`ML failed`);
    }
    const data = await mlRes.json();
    res.json({ ...data, scored: true });
  } catch (error) {
    console.error('Failed analysis GET', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
