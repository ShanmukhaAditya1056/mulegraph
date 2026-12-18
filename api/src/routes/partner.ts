import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { checkPayee, UPI_ID } from '../lib/payeeCheck';

/** For a bank's app, with its own key. A person's sign-in does not open it. */
const router = Router();

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();

const requirePartnerKey = (req: Request, res: Response, next: NextFunction) => {
  const expected = process.env.PARTNER_API_KEY;
  if (!expected) return res.status(503).json({ error: 'The partner API is not configured: set PARTNER_API_KEY.' });
  if (!crypto.timingSafeEqual(digest(req.header('x-partner-key') ?? ''), digest(expected))) return res.status(401).json({ error: 'Invalid partner key.' });
  next();
};

router.use(requirePartnerKey, rateLimit({
  windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests.' },
}));

// GET /api/partner/payee-check?upi=name@bank
router.get('/payee-check', async (req: Request, res: Response) => {
  const upi = String(req.query.upi ?? '').trim();
  if (!UPI_ID.test(upi)) return res.status(400).json({ error: 'Send a UPI ID such as name@bank.' });
  try {
    res.json(await checkPayee(upi, 'partner'));
  } catch (error) {
    console.error('Payee check error:', error);
    res.status(503).json({ error: 'The check is unavailable. Try again.' });
  }
});

export default router;
