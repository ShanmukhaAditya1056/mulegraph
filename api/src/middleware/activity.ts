import { Request, Response, NextFunction } from 'express';
import { query } from '../db/postgres';

/** Actions the clients may report themselves (POST /api/me/activity). */
export const CLIENT_ACTIONS = ['sign_in', 'share_report'] as const;

/** Writes one audit_logs row. Never throws: logging must not break the request. */
export const recordActivity = async (
  req: Request,
  action: string,
  target: string | null,
  metadata: Record<string, unknown> | null = null
) => {
  if (!req.investigator) return;
  try {
    const client = String(req.headers['x-client'] ?? (req.headers.origin ? 'web' : 'unknown')).slice(0, 20);
    await query(
      `INSERT INTO audit_logs (user_id, action, target, metadata, ip, client) VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.investigator.id, action, target?.slice(0, 255) ?? null, metadata, req.ip ?? null, client]
    );
  } catch (error) {
    console.error('Activity log write failed:', error);
  }
};

/**
 * Records the action once the response is sent, and only if it succeeded.
 * [target] returns null to skip (e.g. a list request with no search text).
 */
export const logActivity =
  (action: string, target: (req: Request) => string | null | undefined) =>
  (req: Request, res: Response, next: NextFunction) => {
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const t = target(req);
      if (t) recordActivity(req, action, t);
    });
    next();
  };
