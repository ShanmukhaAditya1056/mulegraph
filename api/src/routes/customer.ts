import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { adminAuth } from '../config/firebase';
import pool, { query } from '../db/postgres';
import { withinDailyLimit } from '../lib/customerLimits';
import { sendSimulatedSms } from '../lib/sms';
import { requireCustomer } from '../middleware/customer';
import reportRoutes from './customerReports';
import { checkPayee, UPI_ID } from '../lib/payeeCheck';
import { disconnectUser } from '../realtime';
import accountRoutes from './customerAccount';

/** Registration: mounted before the customer guard, because the customers row does not exist yet. */
export const registrationRoutes = Router();

registrationRoutes.post('/register-complete', async (req: Request, res: Response) => {
  const t = req.customerToken!;
  const body = z.object({ displayName: z.string().trim().min(1).max(100).optional() }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Enter your name (up to 100 characters).' });
  if (!t.email) return res.status(400).json({ error: 'Your sign-in has no email address.' });
  try {
    // A staff account cannot become a customer, and the role is decided here, never sent by the client.
    const staff = await query('SELECT 1 FROM users WHERE firebase_uid = $1', [t.uid]);
    if (staff.rows.length) return res.status(409).json({ error: 'This email already belongs to a staff account.', code: 'staff_account' });
    const name = body.data.displayName || t.name || t.email.split('@')[0];
    const result = await query(
      `INSERT INTO customers (firebase_uid, email, display_name) VALUES ($1, $2, $3)
       ON CONFLICT (firebase_uid) DO UPDATE SET updated_at = now() RETURNING id, (xmax = 0) AS created`,
      [t.uid, t.email, name]
    ).catch((e) => (e?.code === '23505' ? null : Promise.reject(e)));
    if (!result) return res.status(409).json({ error: 'This email is already registered.', code: 'email_taken' });
    if (result.rows[0].created) {
      await adminAuth.setCustomUserClaims(t.uid, { role: 'customer' }).catch((e: Error) => console.error('Could not set customer claim:', e));
    }
    res.status(result.rows[0].created ? 201 : 200).json({ id: result.rows[0].id, created: result.rows[0].created });
  } catch (error) {
    console.error('Customer register error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const router = Router();
router.use(requireCustomer());
router.use('/reports', requireCustomer({ needPhone: true }), reportRoutes);
router.use(accountRoutes);

// The banks a report can be sent to. "Other / not sure" goes to the default organisation's desk.
router.get('/banks', async (_req, res) => {
  const r = await query(`SELECT id, name, is_default AS other FROM organizations WHERE type = 'bank' ORDER BY is_default, name`);
  res.json({ banks: r.rows.map((o) => ({ id: o.id, name: o.other ? 'Other / not sure' : o.name, other: o.other })) });
});

// GET /api/customer/recipient-check?upi=  the payer warning: three words and advice, never a score
router.get('/recipient-check', requireCustomer({ needPhone: true }), async (req, res) => {
  const upi = String(req.query.upi ?? '').trim();
  if (!UPI_ID.test(upi)) return res.status(400).json({ error: 'Enter a UPI ID such as name@bank.' });
  try {
    if (!(await withinDailyLimit(`payee:${req.customer!.id}`, 20))) return res.status(429).json({ error: 'You have used today\'s checks. Try again tomorrow.' });
    res.json(await checkPayee(upi, 'customer'));
  } catch (error) {
    console.error('Recipient check error:', error);
    res.status(503).json({ error: 'The check is unavailable right now. Do not treat this as safe.' });
  }
});

const mePayload = (c: NonNullable<Request['customer']>) => ({
  id: c.id, email: c.email, displayName: c.displayName, phone: c.phone, phoneVerified: c.phoneVerified, emailUpdates: c.emailUpdates, createdAt: c.createdAt,
});

router.get('/me', (req, res) => res.json(mePayload(req.customer!)));

router.patch('/me', async (req, res) => {
  const body = z.object({ displayName: z.string().trim().min(1).max(100) }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Enter your name (up to 100 characters).' });
  const r = await query('UPDATE customers SET display_name = $2, updated_at = now() WHERE id = $1 RETURNING *', [req.customer!.id, body.data.displayName]);
  res.json({ ...mePayload(req.customer!), displayName: r.rows[0].display_name });
});

// ---- the person's own phone check (simulated SMS) -------------------------------------------------
export const normalizePhone = (raw: string): string | null => {
  const digits = raw.replace(/[\s-]/g, '');
  const m = /^(?:\+?91)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
};
const hashCode = (customerId: number, code: string) => crypto.createHash('sha256').update(`${customerId}:${code}`).digest('hex');
const OTP_MINUTES = 5;
const OTP_ATTEMPTS = 3;

router.post('/me/phone/start', async (req, res) => {
  const body = z.object({ phone: z.string().max(30) }).safeParse(req.body ?? {});
  const phone = body.success ? normalizePhone(body.data.phone) : null;
  if (!phone) return res.status(400).json({ error: 'Enter a 10-digit Indian mobile number.' });
  const me = req.customer!;
  try {
    const taken = await query('SELECT 1 FROM customers WHERE phone = $1 AND id <> $2', [phone, me.id]);
    if (taken.rows.length) return res.status(409).json({ error: 'This number is already verified on another account.', code: 'phone_taken' });
    if (!(await withinDailyLimit(`phone_otp:${me.id}`, 5))) return res.status(429).json({ error: 'Too many codes today. Try again tomorrow.' });
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await query('UPDATE phone_challenges SET consumed_at = now() WHERE customer_id = $1 AND consumed_at IS NULL', [me.id]);
    await query(
      `INSERT INTO phone_challenges (customer_id, phone, otp_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))`,
      [me.id, phone, hashCode(me.id, code), OTP_MINUTES]
    );
    sendSimulatedSms(phone, `MuleGraph (simulated): your verification code is ${code}. It expires in ${OTP_MINUTES} minutes.`);
    res.status(202).json({ sent: true, expiresInMinutes: OTP_MINUTES, simulated: true });
  } catch (error) {
    console.error('Phone start error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/me/phone/confirm', async (req, res) => {
  const body = z.object({ code: z.string().regex(/^\d{6}$/) }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Enter the 6-digit code.' });
  const me = req.customer!;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ch = (await client.query(
      `SELECT * FROM phone_challenges WHERE customer_id = $1 AND consumed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE`, [me.id])).rows[0];
    if (!ch || new Date(ch.expires_at) < new Date()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'The code has expired. Ask for a new one.', code: 'otp_expired' });
    }
    if (ch.attempts >= OTP_ATTEMPTS) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: 'Too many wrong codes. Ask for a new one.', code: 'otp_locked' });
    }
    const ok = crypto.timingSafeEqual(Buffer.from(hashCode(me.id, body.data.code)), Buffer.from(ch.otp_hash));
    if (!ok) {
      await client.query('UPDATE phone_challenges SET attempts = attempts + 1 WHERE id = $1', [ch.id]);
      await client.query('COMMIT');
      return res.status(400).json({ error: 'That code is not right.', code: 'otp_wrong' });
    }
    await client.query('UPDATE phone_challenges SET consumed_at = now() WHERE id = $1', [ch.id]);
    await client.query('UPDATE customers SET phone = $2, phone_verified_at = now(), updated_at = now() WHERE id = $1', [me.id, ch.phone]);
    await client.query('COMMIT');
    res.json({ phone: ch.phone, phoneVerified: true });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (error?.code === '23505') return res.status(409).json({ error: 'This number is already verified on another account.', code: 'phone_taken' });
    console.error('Phone confirm error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// ---- sessions and deactivation --------------------------------------------------------------------
router.post('/me/sessions/revoke', async (req, res) => {
  await query('UPDATE customers SET session_epoch = session_epoch + 1, session_epoch_at = now() WHERE id = $1', [req.customer!.id]);
  await adminAuth.revokeRefreshTokens(req.customer!.uid).catch((e: Error) => console.error('Could not revoke tokens:', e));
  disconnectUser(req.customer!.uid);
  res.json({ revoked: true });
});

router.post('/me/deactivate', async (req, res) => {
  const me = req.customer!;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE customers SET active = false, session_epoch = session_epoch + 1, session_epoch_at = now(), updated_at = now() WHERE id = $1', [me.id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Deactivate error:', error);
    return res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
  await adminAuth.revokeRefreshTokens(me.uid).catch((e: Error) => console.error('Could not revoke tokens:', e));
  disconnectUser(me.uid);
  res.json({ deactivated: true });
});

export default router;
