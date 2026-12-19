import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { mlUrl } from '../lib/ml';

const router = Router();

// GET /api/model/metrics
// The live model, its held-out test results and the models it was compared with, from the ML service.
router.get('/metrics', async (_req: Request, res: Response) => {
  try {
    const mlRes = await fetch(`${mlUrl()}/model`);
    if (!mlRes.ok) throw new Error(`ML answered ${mlRes.status}`);
    res.json(await mlRes.json());
  } catch (error) {
    console.error('Model metrics error:', error);
    res.status(503).json({ error: 'The ML service is not answering.' });
  }
});

// GET /api/model/versions
// Every registered model with the data it saw and its held-out results. The one marked active is being served.
// `promotable`: a saved model file exists for it, so an Admin can make it live.
router.get('/versions', async (_req: Request, res: Response) => {
  try {
    const r = await query(`SELECT id, version, algorithm, trained_at, data_window, metrics, is_active, artifact_path IS NOT NULL AS promotable, deactivated_at
       FROM model_versions ORDER BY is_active DESC, trained_at DESC, id DESC`);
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
    const months = await query(`SELECT to_char(date_trunc('month', labelled_at), 'YYYY-MM') AS month, label, COUNT(*)::int AS n FROM labels GROUP BY 1, 2 ORDER BY 1 DESC, 2`);
    res.json({ total: r.rows.reduce((s: number, x: any) => s + x.n, 0), counts: r.rows, by_month: months.rows });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/model/drift
// PSI of the features the model leans on most, live against training. Above 0.2 a feature has shifted.
router.get('/drift', async (_req: Request, res: Response) => {
  try {
    const mlRes = await fetch(`${mlUrl()}/drift`);
    if (!mlRes.ok) return res.status(503).json({ error: ((await mlRes.json().catch(() => ({}))) as any).detail ?? 'No drift report yet.' });
    res.json(await mlRes.json());
  } catch (error) {
    res.status(503).json({ error: 'The ML service is not answering.' });
  }
});

// GET /api/model/drift/last
// The latest weekly check (null before the first), kept even while the ML service is down.
router.get('/drift/last', async (_req: Request, res: Response) => {
  try {
    const r = await query(`SELECT * FROM drift_checks ORDER BY checked_at DESC, id DESC LIMIT 1`);
    res.json({ check: r.rows[0] ?? null });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
