import { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../config/firebase';
import { query } from '../db/postgres';
import { Role } from '../lib/roles';

export interface Investigator {
  id: number; // users.id
  uid: string; // Firebase uid
  email: string;
  name: string;
  role: Role | null; // null: waiting for an Admin
  orgId: number | null;
  orgName: string | null;
  active: boolean;
  createdAt: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      investigator?: Investigator;
    }
  }
}

/**
 * The users row for a verified token, created on first sign-in without a role. Role, organisation
 * and active state are read from the database on every request, so a change by an Admin works at
 * once (Firebase custom claims can stay stale for up to an hour).
 */
export const loadInvestigator = async (decoded: DecodedIdToken): Promise<Investigator> => {
  // A customer is never a staff user: no users row (so no waiting page) is made for their token.
  const customer = await query('SELECT 1 FROM customers WHERE firebase_uid = $1', [decoded.uid]);
  if (customer.rows.length) throw Object.assign(new Error('customer account'), { code: 'customer_account' });
  const email = decoded.email ?? `${decoded.uid}@no-email.firebase`;
  const name = (decoded.name as string | undefined)?.trim() || email.split('@')[0];

  // Upsert by Firebase uid. The display name is kept current; a name set in the app
  // after sign-up shows up on the next request.
  const upsert = () => query(
    `WITH u AS (
       INSERT INTO users (firebase_uid, name, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (firebase_uid) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email
       RETURNING *
     )
     SELECT u.*, o.name AS org_name FROM u LEFT JOIN organizations o ON o.id = u.org_id`,
    [decoded.uid, name, email]
  );
  // An app's first requests arrive together, and the loser of that race hits the unique email: try once more.
  const result = await upsert().catch((error) => (error?.code === '23505' ? upsert() : Promise.reject(error)));
  const row = result.rows[0];
  return {
    id: row.id, uid: row.firebase_uid, email: row.email, name: row.name, role: row.role,
    orgId: row.org_id, orgName: row.org_name, active: row.active, createdAt: row.created_at,
  };
};

/**
 * Identifies the investigator from a Firebase ID token in `Authorization: Bearer <token>`.
 * The same Firebase account works on web and mobile, so both map to the same users row.
 *
 * - No token: continues anonymously (routes that need a user use requireInvestigator).
 * - Invalid or expired token: 401, so clients know to refresh or sign in again.
 * - Email not verified: 403 with code email_not_verified (Google accounts are always verified).
 */
export const identifyInvestigator = async (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return next();

  try {
    const decoded = await adminAuth.verifyIdToken(header.slice('Bearer '.length));
    if (!decoded.email_verified) {
      return res.status(403).json({ error: 'Verify your email address to continue.', code: 'email_not_verified' });
    }
    req.investigator = await loadInvestigator(decoded);
    next();
  } catch (error: any) {
    if (error?.code === 'customer_account') {
      return res.status(403).json({ error: 'This is the staff application. Use the customer portal.', code: 'customer_account' });
    }
    if (error?.code?.startsWith?.('auth/')) {
      return res.status(401).json({ error: 'Sign-in expired or invalid. Sign in again.' });
    }
    console.error('identifyInvestigator error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

export const requireInvestigator = (req: Request, res: Response, next: NextFunction) => {
  if (!req.investigator) return res.status(401).json({ error: 'Sign in to continue.' });
  next();
};

/** Lets only active users with one of these roles through. */
export const requireRole = (roles: readonly Role[]) => (req: Request, res: Response, next: NextFunction) => {
  const me = req.investigator!;
  if (!me.active) return res.status(403).json({ error: 'Your account has been disabled. Contact your Admin.', code: 'account_disabled' });
  if (!me.role) return res.status(403).json({ error: 'An Admin has to give you a role before you can use MuleGraph.', code: 'role_not_assigned' });
  if (!roles.includes(me.role)) return res.status(403).json({ error: "Your role doesn't allow this.", code: 'role_not_allowed' });
  next();
};
