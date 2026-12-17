import { Router, Request, Response } from 'express';

const router = Router();

// GET /api/model/metrics
// The live model, its held-out test results and the models it was compared with, from the ML service.
router.get('/metrics', async (_req: Request, res: Response) => {
  try {
    const mlRes = await fetch(`${process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000'}/model`);
    if (!mlRes.ok) throw new Error(`ML answered ${mlRes.status}`);
    res.json(await mlRes.json());
  } catch (error) {
    console.error('Model metrics error:', error);
    res.status(503).json({ error: 'The ML service is not answering.' });
  }
});

export default router;
