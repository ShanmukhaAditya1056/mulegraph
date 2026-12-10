import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';

const router = Router();

// ML service address (QA runs point this at a throwaway instance).
const ML_URL = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';

// POST /api/analysis/account
router.post('/account', async (req: Request, res: Response) => {
  const { account_id } = req.body;
  try {
    const mlRes = await fetch(`${ML_URL}/analyze-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_id: account_id || "acc_01" })
    });
    if (!mlRes.ok) throw new Error(`ML failed`);
    const data = await mlRes.json();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/analysis/:id
router.get('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const mlRes = await fetch(`${ML_URL}/analyze-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_id: id })
    });
    if (!mlRes.ok) {
       // if 404, just return a default
       if (mlRes.status === 404) {
          return res.json({ id, risk_level: 'Low', overall_score: 0.1, explanations: [] });
       }
       throw new Error(`ML failed`);
    }
    const data = await mlRes.json();
    res.json(data);
  } catch (error) {
    console.error('Failed analysis GET', error);
    res.status(500).json({ error: 'Server error' });
  }
});


// POST /api/analysis/transaction
router.post('/transaction', async (req: Request, res: Response) => {
  const { transaction_id } = req.body;
  try {
    const mlRes = await fetch(`${ML_URL}/analyze-transaction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ 
        transaction_id: transaction_id || "tx_01",
        sender_id: "s1", receiver_id: "r1", amount: 100, upi_id: "u1"
      })
    });
    if (!mlRes.ok) throw new Error(`ML failed`);
    const data = await mlRes.json();
    res.json({ status: 'success', transaction_id: data.id, mock_risk: data.risk_level });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/analysis/network
router.post('/network', async (req: Request, res: Response) => {
  const { network_id } = req.body;
  try {
    const mlRes = await fetch(`${ML_URL}/analyze-network`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ network_id: network_id || "net_01" })
    });
    if (!mlRes.ok) throw new Error(`ML failed`);
    const data = await mlRes.json();
    res.json({ status: 'success', network_id: data.id, mock_risk: data.risk_level });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/analysis/fast-scan
router.post('/fast-scan', async (req: Request, res: Response) => {
  const { query: searchQuery } = req.body;
  try {
    const mlResponse = await fetch(`${ML_URL}/analyze-account`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account_id: searchQuery || "merchant@upi" })
    });
    
    if (!mlResponse.ok) {
      throw new Error(`ML service failed with status ${mlResponse.status}`);
    }
    
    const mlData = await mlResponse.json();
    
    res.json({
      success: true,
      analysis: {
        account_id: mlData.id,
        risk_score: mlData.overall_score,
        risk_level: mlData.risk_level.toUpperCase(),
        indicators: mlData.explanations.map((exp: any) => `Feature ${exp.feature} contributed ${Math.round(exp.importance * 100)}% to risk`),
        name: "Synthetic User (ML Scored)"
      }
    });
  } catch (error) {
    console.error('Fast-scan error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
