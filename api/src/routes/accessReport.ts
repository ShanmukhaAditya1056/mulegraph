import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { inOrg, orgOf } from '../lib/scope';

/**
 * The weekly "unusual access" report (MULEGRAPH_2.0_PLAN.md, section 15.6): who opened an account that
 * has no alert, case or complaint, so there was no work reason on record.
 */
const router = Router();

router.get('/', async (req: Request, res: Response) => {
  const days = Math.min(Math.max(parseInt(String(req.query.days)) || 7, 1), 31);
  try {
    const r = await query(
      `SELECT u.id AS user_id, u.name, u.role, l.target AS account_id, COUNT(*)::int AS views, MAX(l.created_at) AS last_viewed
       FROM audit_logs l JOIN users u ON u.id = l.user_id
       WHERE l.action = 'view_account' AND l.created_at > now() - make_interval(days => $2::int) AND ${inOrg('u.org_id', '$1')}
         AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.account_id = l.target)
         AND NOT EXISTS (SELECT 1 FROM incidents i WHERE i.user_id = l.target)
         AND NOT EXISTS (SELECT 1 FROM case_links k WHERE k.kind = 'account' AND k.ref_id = l.target)
         AND NOT EXISTS (SELECT 1 FROM complaints c WHERE l.target IN (c.victim_account, c.payee_account))
       GROUP BY u.id, u.name, u.role, l.target ORDER BY views DESC, last_viewed DESC LIMIT 200`, [orgOf(req), days]);
    res.json({ days, views: r.rows });
  } catch (error) {
    console.error('Access report error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
