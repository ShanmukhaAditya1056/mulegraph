import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../config/firebase';
import { query } from '../db/postgres';

export interface Investigator {
  id: number; // users.id
  uid: string; // Firebase uid
  email: string;
  name: string;
  role: string;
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
 * Identifies the investigator from a Firebase ID token in `Authorization: Bearer <token>`.
 * The same Firebase account works on web and mobile, so both map to the same users row
 * (created on first request).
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
    const email = decoded.email ?? `${decoded.uid}@no-email.firebase`;
    const name = (decoded.name as string | undefined)?.trim() || email.split('@')[0];

    // Upsert by Firebase uid. The display name is kept current; a name set in the app
    // after sign-up shows up on the next request.
    const result = await query(
      `INSERT INTO users (firebase_uid, name, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (firebase_uid) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email
       RETURNING id, firebase_uid, name, email, role, created_at`,
      [decoded.uid, name, email]
    );
    const row = result.rows[0];
    req.investigator = {
      id: row.id, uid: row.firebase_uid, email: row.email, name: row.name, role: row.role, createdAt: row.created_at,
    };
    next();
  } catch (error: any) {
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
