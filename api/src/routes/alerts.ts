import { Router, Request, Response } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { paging } from '../lib/paging';
import { addEvent, SLA_MINUTES } from '../lib/cases';
import { caseRooms, emit } from '../realtime';
import { pushAssigned } from '../lib/push';

const router = Router();

/** Dismissal reasons. The first three say "this account is fine", so they also teach the model (a "legit" label). */
export const DISMISS_REASONS = ['legitimate_activity', 'merchant', 'legit_collection', 'duplicate', 'other'] as const;
const LEGIT_REASONS: readonly string[] = ['legitimate_activity', 'merchant', 'legit_collection'];

const COLUMNS = `a.id, a.org_id, a.account_id, a.tier, a.score, a.amount_at_risk, a.priority, a.status, a.assignee,
  asg.name AS assignee_name, a.first_seen, a.last_seen, a.hit_count, a.reasons, a.sla_due_at, a.snoozed_until, a.dismiss_reason,
  (a.sla_due_at IS NOT NULL AND a.sla_due_at < now() AND a.status IN ('open', 'assigned')) AS sla_breached,
  (SELECT c.case_id FROM case_links l JOIN incidents c ON c.id = l.case_id WHERE l.kind = 'alert' AND l.ref_id = a.id::text LIMIT 1) AS case_id`;

// GET /api/alerts?status=&tier=&mine=true  the queue, highest priority first
router.get('/', async (req: Request, res: Response) => {
  try {
    // A snooze ends by itself.
    await query(`UPDATE alerts SET status = 'open', snoozed_until = NULL WHERE status = 'snoozed' AND snoozed_until <= now() AND ${inOrg('org_id', '$1')}`, [orgOf(req)]);
    // An alert someone took but never opened a case for goes back to the queue 10 minutes before its deadline,
    // with a fresh 30 minutes, so a High alert never sits with someone who is away.
    await query(
      `UPDATE alerts SET status = 'open', assignee = NULL, sla_due_at = now() + interval '30 minutes'
       WHERE status = 'assigned' AND sla_due_at < now() + interval '10 minutes' AND ${inOrg('org_id', '$1')}
         AND NOT EXISTS (SELECT 1 FROM case_links l WHERE l.kind = 'alert' AND l.ref_id = alerts.id::text)`, [orgOf(req)]);
    const { page, limit, offset } = paging(req);
    const params: unknown[] = [orgOf(req)];
    const where = [inOrg('a.org_id', '$1')];
    const status = String(req.query.status ?? 'live');
    if (status === 'live') where.push(`a.status IN ('open', 'assigned', 'escalated')`);
    else if (status !== 'all') { params.push(status); where.push(`a.status = $${params.length}`); }
    if (req.query.tier === 'High' || req.query.tier === 'Medium') { params.push(req.query.tier); where.push(`a.tier = $${params.length}`); }
    if (req.query.mine === 'true') { params.push(req.investigator!.id); where.push(`a.assignee = $${params.length}`); }
    const from = `FROM alerts a LEFT JOIN users asg ON asg.id = a.assignee WHERE ${where.join(' AND ')}`;
    const [rows, total] = await Promise.all([
      query(`SELECT ${COLUMNS} ${from} ORDER BY a.priority DESC, a.last_seen DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]),
      query(`SELECT COUNT(*)::int AS n ${from}`, params),
    ]);
    res.json({ alerts: rows.rows, total: total.rows[0].n, page, limit });
  } catch (error) {
    console.error('List alerts error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const MAX_ID = 2147483647;
const idOk = (req: Request) => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 && n <= MAX_ID; };

// GET /api/alerts/workload  (supervisor) alerts and cases held by each person, and what is late
router.get('/workload', requireRole(['supervisor']), async (req: Request, res: Response) => {
  try {
    const r = await query(
      `SELECT u.id, u.name, u.role,
         (SELECT COUNT(*)::int FROM alerts a WHERE a.assignee = u.id AND a.status IN ('assigned', 'escalated')) AS alerts_held,
         (SELECT COUNT(*)::int FROM alerts a WHERE a.assignee = u.id AND a.status IN ('assigned', 'escalated') AND a.sla_due_at < now()) AS alerts_late,
         (SELECT COUNT(*)::int FROM incidents i WHERE i.owner = u.id AND i.status <> 'closed') AS cases_open,
         (SELECT COUNT(*)::int FROM incidents i WHERE i.owner = u.id AND i.status <> 'closed' AND i.first_action_at IS NULL AND i.sla_due_at < now()) AS cases_late
       FROM users u WHERE u.org_id = $1 AND u.active AND u.role IN ('investigator', 'supervisor') ORDER BY u.name`, [req.investigator!.orgId]);
    const unassigned = (await query(`SELECT COUNT(*)::int AS n FROM alerts WHERE org_id = $1 AND status = 'open'`, [req.investigator!.orgId])).rows[0].n;
    res.json({ people: r.rows, unassigned_alerts: unassigned });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/alerts/:id
router.get('/:id', async (req: Request, res: Response) => {
  if (!idOk(req)) return res.status(404).json({ error: 'Not found' });
  try {
    const r = await query(`SELECT ${COLUMNS} FROM alerts a LEFT JOIN users asg ON asg.id = a.assignee WHERE a.id = $1 AND ${inOrg('a.org_id', '$2')}`, [req.params.id, orgOf(req)]);
    if (!r.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(r.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

/** Runs one triage step on a live alert, in a transaction. `change` returns the new row's SQL and params, or an error. */
const triage = (action: string, schema: z.ZodType<any>, change: (alert: any, body: any, me: NonNullable<Request['investigator']>) => { sql: string; params: unknown[]; after?: (client: any, alert: any) => Promise<void> } | { error: string; code: number }) =>
  async (req: Request, res: Response) => {
    if (!idOk(req)) return res.status(404).json({ error: 'Not found' });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Check what you sent.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const me = req.investigator!;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const alert = (await client.query(`SELECT * FROM alerts a WHERE a.id = $1 AND ${inOrg('a.org_id', '$2')} FOR UPDATE`, [req.params.id, orgOf(req)])).rows[0];
      if (!alert) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
      if (!['open', 'assigned', 'snoozed', 'escalated'].includes(alert.status)) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: `This alert is already ${alert.status}.` });
      }
      const next = change(alert, parsed.data, me);
      if ('error' in next) { await client.query('ROLLBACK'); return res.status(next.code).json({ error: next.error }); }
      const updated = (await client.query(next.sql, [...next.params, alert.id])).rows[0];
      await next.after?.(client, alert);
      await client.query('COMMIT');
      res.json(updated);
      recordActivity(req, `alert_${action}`, String(alert.id), { account: alert.account_id });
      emit('alert_updated', { alert_id: alert.id, org_id: alert.org_id, account_id: alert.account_id, tier: updated.tier, status: updated.status }, caseRooms(alert.org_id));
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error(`Alert ${action} error:`, error);
      res.status(500).json({ error: 'Server error' });
    } finally {
      client.release();
    }
  };

const SQL = (set: string, n: number) => `UPDATE alerts SET ${set} WHERE id = $${n} RETURNING *`;

// POST /api/alerts/:id/assign  { assignee? }: take it yourself, or (supervisor) give it to someone in the organisation
router.post('/:id/assign', requireRole(CASE_WORKERS), triage('assign', z.object({ assignee: z.number().int().positive().optional() }), (alert, body, me) => {
  const to = body.assignee ?? me.id;
  if (to !== me.id && me.role !== 'supervisor') return { error: 'Only a supervisor can assign an alert to someone else.', code: 403 };
  if (alert.assignee && alert.assignee !== me.id && me.role !== 'supervisor') return { error: 'Someone else already has this alert.', code: 409 };
  return {
    sql: SQL(`assignee = $1, status = CASE WHEN status = 'escalated' THEN status ELSE 'assigned' END`, 2), params: [to],
    after: async () => { if (to !== me.id && to !== alert.assignee) void pushAssigned(to, 'alert', String(alert.id)); },
  };
}));

// POST /api/alerts/:id/snooze  { hours, reason }
router.post('/:id/snooze', requireRole(CASE_WORKERS), triage('snooze',
  z.object({ hours: z.number().min(1).max(72), reason: z.string().trim().min(3).max(500) }),
  (_alert, body) => ({ sql: SQL(`status = 'snoozed', snoozed_until = now() + make_interval(hours => $1::int), dismiss_reason = $2`, 3), params: [Math.round(body.hours), body.reason] })));

// POST /api/alerts/:id/dismiss  { reason_code, note }: a reason is required; a "fine" reason also becomes a label
router.post('/:id/dismiss', requireRole(CASE_WORKERS), triage('dismiss',
  z.object({ reason_code: z.enum(DISMISS_REASONS), note: z.string().trim().max(500).optional() }),
  (alert, body, me) => ({
    sql: SQL(`status = 'dismissed', dismissed_at = now(), dismiss_reason = $1`, 2),
    params: [`${body.reason_code}${body.note ? `: ${body.note}` : ''}`],
    after: async (client) => {
      if (LEGIT_REASONS.includes(body.reason_code)) {
        await client.query(`INSERT INTO labels (account_id, label, source, alert_id, labelled_by) VALUES ($1, 'legit', 'dismiss', $2, $3)`, [alert.account_id, alert.id, me.id]);
      }
      // A shop or a collection is left alone for 30 days (section 15.5).
      if (body.reason_code === 'legit_collection' || body.reason_code === 'merchant') {
        await client.query(
          `INSERT INTO account_tags (account_id, tag, reason, set_by, expires_at) VALUES ($1, $2, $3, $4, now() + interval '30 days')
           ON CONFLICT (account_id, tag) DO UPDATE SET reason = EXCLUDED.reason, set_by = EXCLUDED.set_by, set_at = now(), expires_at = EXCLUDED.expires_at`,
          [alert.account_id, body.reason_code, body.note || 'Alert dismissed', me.id]);
      }
    },
  })));

// POST /api/alerts/:id/escalate  { note }
router.post('/:id/escalate', requireRole(CASE_WORKERS), triage('escalate', z.object({ note: z.string().trim().max(500).optional() }),
  (alert) => alert.status === 'escalated' ? { error: 'Already escalated.', code: 409 } : { sql: SQL(`status = 'escalated'`, 1), params: [] }));

// POST /api/alerts/:id/case: open a case from an alert (once; asking again returns the same case)
router.post('/:id/case', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  if (!idOk(req)) return res.status(404).json({ error: 'Not found' });
  const me = req.investigator!;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const alert = (await client.query(`SELECT * FROM alerts a WHERE a.id = $1 AND ${inOrg('a.org_id', '$2')} FOR UPDATE`, [req.params.id, orgOf(req)])).rows[0];
    if (!alert) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const existing = (await client.query(
      `SELECT i.* FROM case_links l JOIN incidents i ON i.id = l.case_id WHERE l.kind = 'alert' AND l.ref_id = $1`, [String(alert.id)])).rows[0];
    if (existing) { await client.query('ROLLBACK'); return res.status(200).json(existing); }
    if (alert.status === 'dismissed') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'This alert was dismissed.' }); }

    const tier = alert.tier as 'High' | 'Medium';
    const created = (await client.query(
      `INSERT INTO incidents (case_id, user_id, incident_type, description, reported_amount, created_by, owner, org_id, priority, sla_due_at, status)
       VALUES ($1, $2, 'Money mule', $3, $4, $5, $5, $6, $7, now() + make_interval(mins => $8), 'new') RETURNING *`,
      [`CAS-${Math.floor(1000 + Math.random() * 9000)}`, alert.account_id, (alert.reasons as string[]).join('; '), alert.amount_at_risk, me.id, alert.org_id, tier, SLA_MINUTES[tier]])).rows[0];
    await client.query(`INSERT INTO case_links (case_id, kind, ref_id, linked_by) VALUES ($1, 'alert', $2, $3)`, [created.id, String(alert.id), me.id]);
    await addEvent(created.id, me.id, 'created', { alert_id: alert.id, suspect: alert.account_id }, client);
    await client.query(`UPDATE alerts SET status = CASE WHEN status = 'open' THEN 'assigned' ELSE status END, assignee = COALESCE(assignee, $2) WHERE id = $1`, [alert.id, me.id]);
    await client.query('COMMIT');
    res.status(201).json({ ...created, created_by_name: me.name });
    recordActivity(req, 'open_case', created.case_id, { suspect: alert.account_id, alert: alert.id });
    emit('case_created', { case_id: created.case_id }, caseRooms(alert.org_id));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Case from alert error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

export default router;
