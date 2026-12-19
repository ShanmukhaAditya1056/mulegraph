import { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../config/firebase';
import { query } from '../db/postgres';

export interface Customer {
  id: number; // customers.id
  uid: string; // Firebase uid
  email: string;
  displayName: string;
  phone: string | null;
  phoneVerified: boolean;
  active: boolean;
  emailUpdates: boolean;
  createdAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      customer?: Customer;
      customerToken?: { uid: string; email: string; name: string; emailVerified: boolean };
    }
  }
}

const rowToCustomer = (r: any): Customer => ({
  id: r.id, uid: r.firebase_uid, email: r.email, displayName: r.display_name, phone: r.phone,
  phoneVerified: !!r.phone_verified_at, active: r.active, emailUpdates: r.email_updates, createdAt: r.created_at,
});

/** The Firebase token only: used by registration, which runs before the customers row exists. */
export const verifyCustomerToken = async (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign in to continue.' });
  try {
    const decoded = await adminAuth.verifyIdToken(header.slice('Bearer '.length));
    req.customerToken = {
      uid: decoded.uid,
      email: decoded.email ?? '',
      name: String(decoded.name ?? '').trim(),
      emailVerified: !!decoded.email_verified,
    };
    (req as any).tokenIssuedAt = typeof decoded.iat === 'number' ? decoded.iat * 1000 : null;
    next();
  } catch (error: any) {
    if (error?.code?.startsWith?.('auth/')) return res.status(401).json({ error: 'Sign-in expired or invalid. Sign in again.' });
    console.error('verifyCustomerToken error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

/**
 * Lets only an active customer with a verified email through. Everything is read from the database on every
 * request, so a deactivation or "sign out everywhere" works at once. A staff account never passes.
 * Set `needPhone` on routes that need the person's phone to be verified as well.
 */
export const requireCustomer = (opts: { needPhone?: boolean } = {}) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const t = req.customerToken!;
    const staff = await query('SELECT 1 FROM users WHERE firebase_uid = $1', [t.uid]);
    if (staff.rows.length) return res.status(403).json({ error: 'This is the customer service. Staff use the staff application.', code: 'staff_account' });
    const found = await query('SELECT * FROM customers WHERE firebase_uid = $1', [t.uid]);
    const row = found.rows[0];
    if (!row) return res.status(403).json({ error: 'Create a customer account first.', code: 'not_a_customer' });
    if (!t.emailVerified) return res.status(403).json({ error: 'Verify your email address to continue.', code: 'email_not_verified' });
    if (!row.active) return res.status(403).json({ error: 'This account has been deactivated.', code: 'account_disabled' });
    const issued = (req as any).tokenIssuedAt as number | null;
    // Only after a "sign out everywhere" (a token may be older than the customers row itself).
    if (row.session_epoch > 0 && issued !== null && issued < new Date(row.session_epoch_at).getTime() - 1000) {
      return res.status(401).json({ error: 'You were signed out on all devices. Sign in again.', code: 'session_revoked' });
    }
    if (opts.needPhone && !row.phone_verified_at) return res.status(403).json({ error: 'Verify your mobile number to continue.', code: 'phone_not_verified' });
    req.customer = rowToCustomer(row);
    next();
  } catch (error) {
    console.error('requireCustomer error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
