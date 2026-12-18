import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';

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

// GET /api/model/versions
// Every registered model with the data it saw and its held-out results. The one marked active is being served.
router.get('/versions', async (_req: Request, res: Response) => {
  try {
    const r = await query(`SELECT version, algorithm, trained_at, data_window, metrics, is_active FROM model_versions ORDER BY is_active DESC, trained_at DESC, id DESC`);
    res.json(r.rows);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/model/labels
// What investigators have decided so far: the labels the next training run would learn from.
router.get('/labels', async (_req: Request, res: Response) => {
  try {
    const r = await query(`SELECT label, source, COUNT(*)::int AS n FROM labels GROUP BY label, source ORDER BY label, source`);
    res.json({ total: r.rows.reduce((s: number, x: any) => s + x.n, 0), counts: r.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/model/drift
// PSI of the features the model leans on most, live against training. Above 0.2 a feature has shifted.
router.get('/drift', async (_req: Request, res: Response) => {
  try {
    const mlRes = await fetch(`${process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000'}/drift`);
    if (!mlRes.ok) return res.status(503).json({ error: ((await mlRes.json().catch(() => ({}))) as any).detail ?? 'No drift report yet.' });
    res.json(await mlRes.json());
  } catch (error) {
    res.status(503).json({ error: 'The ML service is not answering.' });
  }
});

export default router;
