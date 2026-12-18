import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { BANK_DESK, CASE_WORKERS } from '../lib/roles';
import { orgOf, requireAccountInScope } from '../lib/scope';
import { listedByOthers } from '../lib/indicators';

/**
 * Account tags (MULEGRAPH_2.0_PLAN.md, section 15.5): a shop or a fee collection is paid by many people too.
 * A tag stops "many senders" alone from raising a High alert; passing money on quickly still does.
 */
const router = Router();
const TAGGERS = [...CASE_WORKERS, ...BANK_DESK];
const Tag = z.enum(['merchant', 'legit_collection', 'whitelisted']);

// GET /api/accounts/:id/tags  and whether another organisation has confirmed this account's UPI ID as a mule's
router.get('/:id/tags', requireAccountInScope, async (req: Request, res: Response) => {
  try {
    const tags = await query(
      `SELECT t.tag, t.reason, t.set_at, t.expires_at, u.name AS set_by_name FROM account_tags t JOIN users u ON u.id = t.set_by
       WHERE t.account_id = $1 AND t.expires_at > now() ORDER BY t.tag`, [req.params.id]);
    res.json({ tags: tags.rows, listed_by_other_organisation: await listedByOthers(String(req.params.id), orgOf(req)) });
  } catch (error) {
    console.error('Tags error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/accounts/:id/tags  { tag, reason, days }
router.post('/:id/tags', requireRole(TAGGERS), requireAccountInScope, async (req: Request, res: Response) => {
  const parsed = z.object({ tag: Tag, reason: z.string().trim().min(5).max(500), days: z.number().int().min(1).max(365).default(30) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the tag, a reason of at least 5 characters and for how many days.' });
  const { tag, reason, days } = parsed.data;
  try {
    const r = await query(
      `INSERT INTO account_tags (account_id, tag, reason, set_by, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(days => $5::int))
       ON CONFLICT (account_id, tag) DO UPDATE SET reason = EXCLUDED.reason, set_by = EXCLUDED.set_by, set_at = now(), expires_at = EXCLUDED.expires_at
       RETURNING tag, reason, expires_at`, [req.params.id, tag, reason, req.investigator!.id, days]);
    recordActivity(req, 'tag_account', String(req.params.id), { tag, days });
    res.status(201).json(r.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/accounts/:id/tags/:tag
router.delete('/:id/tags/:tag', requireRole(TAGGERS), requireAccountInScope, async (req: Request, res: Response) => {
  const tag = Tag.safeParse(req.params.tag);
  if (!tag.success) return res.status(404).json({ error: 'Not found' });
  try {
    await query('DELETE FROM account_tags WHERE account_id = $1 AND tag = $2', [req.params.id, tag.data]);
    recordActivity(req, 'untag_account', String(req.params.id), { tag: tag.data });
    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
