import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { ingestPayment, PaymentInput } from '../services/ingest';

const router = Router();

const MAX_BATCH = 200;

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();

/** The ingest key belongs to a service (a bank's payment switch, the simulator), not to a person. */
const requireIngestKey = (req: Request, res: Response, next: NextFunction) => {
  const expected = process.env.INGEST_API_KEY;
  if (!expected) return res.status(503).json({ error: 'Ingest is not configured: set INGEST_API_KEY.' });
  const given = req.header('x-ingest-key') ?? '';
  if (!crypto.timingSafeEqual(digest(given), digest(expected))) return res.status(401).json({ error: 'Invalid ingest key.' });
  next();
};

// POST /api/ingest/transactions   one payment, or { "transactions": [...] } up to 200.
// Same txn_id twice stores and scores the payment once.
router.post('/transactions', requireIngestKey, async (req: Request, res: Response) => {
  const body = z.union([PaymentInput, z.object({ transactions: z.array(PaymentInput).min(1).max(MAX_BATCH) })]).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'Invalid payment.', details: z.treeifyError(body.error) });
  const payments = 'transactions' in body.data ? body.data.transactions : [body.data];
  const counts = { accepted: 0, duplicate: 0, republished: 0 };
  try {
    for (const p of payments) counts[await ingestPayment(p)] += 1;
    res.status(202).json(counts);
  } catch (error) {
    // Saved payments are put on the stream again when the caller retries, or by the worker's sweep.
    console.error('Ingest failed:', (error as Error).message);
    res.status(503).json({ error: 'Could not accept the payment. Try again.', ...counts });
  }
});

export default router;
