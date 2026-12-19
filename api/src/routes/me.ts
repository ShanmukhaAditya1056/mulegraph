import { z } from 'zod';
import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { CLIENT_ACTIONS, recordActivity } from '../middleware/activity';
import { requireRole } from '../middleware/user';
import { ROLES } from '../lib/roles';
import { accountInOrg, orgOf } from '../lib/scope';

// Everything about the signed-in investigator. Mounted after requireInvestigator,
// and every query is limited to req.investigator, so nobody can read another person's data.
// GET / and POST /activity also work without a role: the first says why someone is waiting, the second
// records their sign-in.
const router = Router();

// GET /api/me
router.get('/', (req: Request, res: Response) => {
  res.json(req.investigator);
});

// GET /api/me/summary - cases by status, recently viewed accounts, shared reports, recent sign-ins
router.get('/summary', requireRole(ROLES), async (req: Request, res: Response) => {
  const userId = req.investigator!.id;
  try {
    const [cases, accounts, shared, signIns] = await Promise.all([
      query(`SELECT status, COUNT(*)::int AS n FROM incidents WHERE created_by = $1 GROUP BY status ORDER BY n DESC`, [userId]),
      query(
        `SELECT v.target AS account_id, v.last_viewed, r.score, r.tier
         FROM (SELECT target, MAX(created_at) AS last_viewed FROM audit_logs l
               WHERE user_id = $1 AND action = 'view_account' AND ${accountInOrg('l.target', '$2')} GROUP BY target
               ORDER BY last_viewed DESC LIMIT 8) v
         LEFT JOIN account_risk r ON r.account_id = v.target
         ORDER BY v.last_viewed DESC`,
        [userId, orgOf(req)]
      ),
      query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE user_id = $1 AND action = 'share_report'`, [userId]),
      query(
        `SELECT created_at, client, ip, metadata->>'device' AS device FROM audit_logs
         WHERE user_id = $1 AND action = 'sign_in' ORDER BY created_at DESC LIMIT 5`,
        [userId]
      ),
    ]);
    res.json({
      casesByStatus: cases.rows,
      recentAccounts: accounts.rows.map((r: any) => ({
        accountId: r.account_id, lastViewed: r.last_viewed, score: r.score, tier: r.tier,
      })),
      reportsShared: shared.rows[0].n,
      signIns: signIns.rows.map((r: any) => ({ at: r.created_at, client: r.client, ip: r.ip, device: r.device })),
    });
  } catch (error) {
    console.error('Me summary error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/me/activity?limit=30&offset=0 - newest first
router.get('/activity', requireRole(ROLES), async (req: Request, res: Response) => {
  const limit = Math.min(Math.max(parseInt(String(req.query.limit)) || 30, 1), 100);
  const offset = Math.max(parseInt(String(req.query.offset)) || 0, 0);
  try {
    const [rows, total] = await Promise.all([
      query(
        `SELECT action, target, client, created_at FROM audit_logs WHERE user_id = $1
         ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
        [req.investigator!.id, limit, offset]
      ),
      query(`SELECT COUNT(*)::int AS n FROM audit_logs WHERE user_id = $1`, [req.investigator!.id]),
    ]);
    res.json({
      entries: rows.rows.map((r: any) => ({ action: r.action, target: r.target, client: r.client, at: r.created_at })),
      total: total.rows[0].n,
    });
  } catch (error) {
    console.error('Me activity error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/me/recent-checks - the UPI IDs this person looked up most recently, newest first, kept in the audit log
// so the web app and the phone show the same list.
router.get('/recent-checks', requireRole(ROLES), async (req: Request, res: Response) => {
  try {
    const result = await query(
      // One entry per ID whatever its capitals, spelled as it was typed last.
      `SELECT target FROM (SELECT (array_agg(target ORDER BY created_at DESC))[1] AS target, MAX(created_at) AS last
         FROM audit_logs WHERE user_id = $1 AND action = 'check_upi' AND target IS NOT NULL GROUP BY lower(target)) t
       ORDER BY last DESC LIMIT 8`,
      [req.investigator!.id]
    );
    res.json({ checks: result.rows.map((r: any) => r.target) });
  } catch (error) {
    console.error('Recent checks error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/me/activity {action: 'sign_in' | 'share_report', target?, device?}
// Events only the client can see. Other actions are recorded by the server itself.
router.post('/activity', async (req: Request, res: Response) => {
  const { action, target, device } = req.body ?? {};
  if (!CLIENT_ACTIONS.includes(action)) return res.status(400).json({ error: 'Unknown action.' });
  await recordActivity(
    req,
    action,
    typeof target === 'string' ? target : null,
    typeof device === 'string' ? { device: device.slice(0, 100) } : null
  );
  res.status(201).json({ ok: true });
});

// POST /api/me/devices { token }: this phone gets push messages for the signed-in person. DELETE on sign-out.
const Device = z.object({ token: z.string().trim().min(20).max(512) });
router.post('/devices', requireRole(ROLES), async (req: Request, res: Response) => {
  const d = Device.safeParse(req.body);
  if (!d.success) return res.status(400).json({ error: 'Send the device token.' });
  try {
    await query(`INSERT INTO device_tokens (token, user_id) VALUES ($1, $2) ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`,
      [d.data.token, req.investigator!.id]);
    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});
router.delete('/devices', async (req: Request, res: Response) => {
  const d = Device.safeParse(req.body);
  if (!d.success) return res.status(400).json({ error: 'Send the device token.' });
  try {
    await query('DELETE FROM device_tokens WHERE token = $1 AND user_id = $2', [d.data.token, req.investigator!.id]);
    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
