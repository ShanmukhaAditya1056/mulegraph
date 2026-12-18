import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { logActivity, recordActivity } from '../middleware/activity';
import { z } from 'zod';
import { caseRooms, emit } from '../realtime';
import { paging } from '../lib/paging';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import pool from '../db/postgres';
import { publishIndicators, withdrawIndicators } from '../lib/indicators';
import { pushAssigned } from '../lib/push';
import { addEvent, Disposition, DISPOSITIONS, LABEL_OF, SLA_MINUTES, Status, STATUSES, SUPERVISOR_ONLY, SYSTEM_ONLY, TRANSITIONS } from '../lib/cases';

const router = Router();

// What a new case must contain. The web form sends the amount as text (possibly empty).
const optionalAmount = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite().nonnegative().max(1e12).optional()
);
const NewCase = z.object({
  user_id: z.string().trim().min(1).max(100),
  incident_type: z.string().trim().min(1).max(100),
  description: z.string().trim().max(5000).optional(),
  reported_amount: optionalAmount,
});

// POST /api/incidents
// user_id is the suspect/entity the case is about; created_by is the signed-in investigator.
// The case belongs to the investigator's organisation.
router.post('/', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = NewCase.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter the suspect account and the case type.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  }
  const { user_id, incident_type, description, reported_amount } = parsed.data;
  try {
    const result = await query(
      `INSERT INTO incidents (case_id, user_id, incident_type, description, reported_amount, created_by, owner, org_id, sla_due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6, $7, now() + make_interval(mins => $8)) RETURNING *`,
      [`CAS-${Math.floor(1000 + Math.random() * 9000)}`, user_id, incident_type, description, reported_amount, req.investigator!.id, req.investigator!.orgId, SLA_MINUTES.Medium]
    );
    await addEvent(result.rows[0].id, req.investigator!.id, 'created', { suspect: user_id, incident_type });
    res.status(201).json({ ...result.rows[0], created_by_name: req.investigator!.name });
    recordActivity(req, 'open_case', result.rows[0].case_id, { suspect: user_id });
    // Tell the organisation's open web and mobile clients to refresh their case lists. Only the case
    // number is sent; clients reload through the API, which applies the usual sign-in checks.
    emit('case_created', { case_id: result.rows[0].case_id }, caseRooms(req.investigator!.orgId!));
  } catch (error) {
    res.status(500).json({ error: 'Failed to create incident' });
  }
});

// GET /api/incidents
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const search = req.query.search as string || '';
    const status = req.query.status as string || '';
    const risk = req.query.risk as string || '';
    const mine = req.query.mine === 'true';

    const baseCTE = `
      WITH RankedIncidents AS (
        SELECT i.*, u.name AS created_by_name, ow.name AS owner_name,
          (i.status <> 'closed' AND i.first_action_at IS NULL AND i.sla_due_at < now()) AS sla_breached,
          COALESCE((SELECT al.tier FROM case_links l JOIN alerts al ON al.id::text = l.ref_id
                    WHERE l.case_id = i.id AND l.kind = 'alert' ORDER BY al.id LIMIT 1),
          CASE WHEN i.reported_amount > 100000 THEN 'Critical'
               WHEN i.reported_amount > 50000 THEN 'High'
               WHEN i.reported_amount > 10000 THEN 'Medium'
               ELSE 'Low' END) as risk_level
        FROM incidents i
        LEFT JOIN users u ON u.id = i.created_by
        LEFT JOIN users ow ON ow.id = i.owner
        WHERE ${inOrg('i.org_id', '$1')}
      )
    `;

    let queryStr = `${baseCTE} SELECT * FROM RankedIncidents WHERE 1=1`;
    let countQueryStr = `${baseCTE} SELECT COUNT(*) FROM RankedIncidents WHERE 1=1`;
    const params: any[] = [orgOf(req)];

    if (mine) {
      params.push(req.investigator!.id);
      queryStr += ` AND (created_by = $${params.length} OR owner = $${params.length})`;
      countQueryStr += ` AND (created_by = $${params.length} OR owner = $${params.length})`;
    }

    if (search) {
      params.push(`%${search}%`);
      queryStr += ` AND (case_id ILIKE $${params.length} OR user_id ILIKE $${params.length} OR incident_type ILIKE $${params.length})`;
      countQueryStr += ` AND (case_id ILIKE $${params.length} OR user_id ILIKE $${params.length} OR incident_type ILIKE $${params.length})`;
    }
    
    if (status && status !== 'All') {
      params.push(status);
      queryStr += ` AND status ILIKE $${params.length}`;
      countQueryStr += ` AND status ILIKE $${params.length}`;
    }
    
    if (risk && risk !== 'All') {
      params.push(risk);
      queryStr += ` AND risk_level ILIKE $${params.length}`;
      countQueryStr += ` AND risk_level ILIKE $${params.length}`;
    }

    queryStr += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    
    const [result, countResult] = await Promise.all([
      query(queryStr, [...params, limit, offset]),
      query(countQueryStr, params)
    ]);

    res.json({
      cases: result.rows,
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / limit)
    });
  } catch (err) {
    console.error('Database error', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/incidents/:id
router.get('/:id', logActivity('view_case', (req) => String(req.params.id)), async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT i.*, u.name AS created_by_name, ow.name AS owner_name,
         (i.status <> 'closed' AND i.first_action_at IS NULL AND i.sla_due_at < now()) AS sla_breached
       FROM incidents i LEFT JOIN users u ON u.id = i.created_by LEFT JOIN users ow ON ow.id = i.owner
       WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')}`,
      [req.params.id, orgOf(req)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Database error' });
  }
});


// ---------------------------------------------------------------- lifecycle

const Patch = z.object({
  status: z.enum(STATUSES).optional(),
  owner: z.number().int().positive().optional(),
  priority: z.enum(['Low', 'Medium', 'High']).optional(),
  disposition: z.enum(DISPOSITIONS).optional(),
  note: z.string().trim().max(2000).optional(),
}).refine((b) => Object.keys(b).length > 0, 'Nothing to change');

/** The case if it is in the caller's organisation (the caller is always scoped here), else null. */
const findCase = async (req: Request) =>
  (await query(`SELECT * FROM incidents i WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')}`, [req.params.id, orgOf(req)])).rows[0] ?? null;

// PATCH /api/incidents/:id  status (validated state machine), owner, priority, disposition
router.patch('/:id', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = Patch.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send a valid status, owner, priority or disposition.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  const me = req.investigator!;
  const isSupervisor = me.role === 'supervisor';
  const body = parsed.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = (await client.query(`SELECT * FROM incidents i WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')} FOR UPDATE`, [req.params.id, orgOf(req)])).rows[0];
    if (!found) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const refuse = async (code: number, error: string) => { await client.query('ROLLBACK'); return res.status(code).json({ error }); };

    const from = found.status as Status;
    const set: string[] = [];
    const vals: unknown[] = [];
    const sets = (col: string, v: unknown) => { vals.push(v); set.push(`${col} = $${vals.length}`); };
    const events: [string, Record<string, unknown>][] = [];

    if (body.owner !== undefined && body.owner !== found.owner) {
      // A supervisor assigns anyone; an investigator can only take an unowned case for themselves.
      if (!isSupervisor && !(found.owner === null && body.owner === me.id)) return refuse(403, 'Only a supervisor can assign a case to someone else.');
      const target = (await client.query(`SELECT id, name FROM users WHERE id = $1 AND org_id = $2 AND active AND role IN ('investigator', 'supervisor')`, [body.owner, found.org_id])).rows[0];
      if (!target) return refuse(400, 'That person cannot take cases in this organisation.');
      sets('owner', body.owner);
      events.push(['assign', { from: found.owner, to: body.owner, name: target.name }]);
    }
    if (body.priority && body.priority !== found.priority) {
      sets('priority', body.priority);
      events.push(['priority', { from: found.priority, to: body.priority }]);
    }

    if (body.status && body.status !== from) {
      const to = body.status;
      if (SYSTEM_ONLY.includes(to)) return refuse(409, 'That status is set by the bank action requests, not by hand.');
      if (!TRANSITIONS[from].includes(to)) return refuse(409, `A case cannot go from ${from} to ${to}.`);
      if (SUPERVISOR_ONLY(from) && !isSupervisor) return refuse(403, from === 'closed' ? 'Only a supervisor can reopen a case.' : 'Only a supervisor can take a case out of escalation.');
      if (to === 'closed') {
        if (!body.disposition) return refuse(400, 'Closing a case needs a disposition.');
        if (!isSupervisor && found.owner !== me.id) return refuse(403, 'Only the case owner or a supervisor can close it.');
        sets('disposition', body.disposition);
        sets('closed_at', new Date());
        sets('closed_by', me.id);
        const label = LABEL_OF[body.disposition as Disposition];
        if (label && found.user_id) {
          await client.query(`INSERT INTO labels (account_id, label, source, case_id, labelled_by) VALUES ($1, $2, 'case', $3, $4)`, [found.user_id, label, found.id, me.id]);
        }
      }
      if (from === 'closed') { set.push('disposition = NULL', 'closed_at = NULL', 'closed_by = NULL'); }
      if (from === 'new' && !found.first_action_at) set.push('first_action_at = now()');
      sets('status', to);
      events.push(['status', { from, to, disposition: body.disposition ?? null, note: body.note ?? null }]);
    } else if (body.disposition && !body.status) {
      return refuse(400, 'A disposition is set when the case is closed.');
    }

    if (!set.length) return refuse(400, 'Nothing to change.');
    set.push('updated_at = now()');
    vals.push(found.id);
    const updated = (await client.query(`UPDATE incidents SET ${set.join(', ')} WHERE id = $${vals.length} RETURNING *`, vals)).rows[0];
    for (const [type, payload] of events) await addEvent(found.id, me.id, type, payload, client);
    await client.query('COMMIT');
    // The shared list is kept in step before answering; a failure must not undo the saved change.
    if (body.status === 'closed' && found.user_id && ['confirmed_mule', 'unwitting_mule'].includes(updated.disposition)) {
      await publishIndicators(found.user_id, found.org_id, found.id).catch((e) => console.error('Indicator publish failed:', e.message));
    } else if (found.status === 'closed' && updated.status !== 'closed') {
      await withdrawIndicators(found.id).catch((e) => console.error('Indicator withdrawal failed:', e.message));
    }
    if (body.owner !== undefined && body.owner !== found.owner && body.owner !== me.id) void pushAssigned(body.owner, 'case', found.case_id);
    res.json(updated);
    recordActivity(req, 'update_case', found.case_id, { status: updated.status });
    emit('case_updated', { case_id: found.case_id, status: updated.status }, caseRooms(found.org_id));
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Update case error:', error);
    res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// GET /api/incidents/:id/events
router.get('/:id/events', async (req: Request, res: Response) => {
  try {
    const c = await findCase(req);
    if (!c) return res.status(404).json({ error: 'Not found' });
    const r = await query(
      `SELECT e.id, e.type, e.payload, e.at, u.name AS actor_name FROM case_events e LEFT JOIN users u ON u.id = e.actor
       WHERE e.case_id = $1 ORDER BY e.id`, [c.id]);
    res.json(r.rows);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/incidents/:id/events  { comment }
router.post('/:id/events', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = z.object({ comment: z.string().trim().min(1).max(2000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Write a comment (up to 2000 characters).' });
  try {
    const c = await findCase(req);
    if (!c) return res.status(404).json({ error: 'Not found' });
    await addEvent(c.id, req.investigator!.id, 'comment', { comment: parsed.data.comment });
    res.status(201).json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/incidents/:id/links
router.get('/:id/links', async (req: Request, res: Response) => {
  try {
    const c = await findCase(req);
    if (!c) return res.status(404).json({ error: 'Not found' });
    res.json((await query('SELECT kind, ref_id, linked_at FROM case_links WHERE case_id = $1 ORDER BY linked_at', [c.id])).rows);
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

const LINK_TARGETS: Record<string, string> = {
  alert: `SELECT 1 FROM alerts a WHERE a.id::text = $1 AND a.org_id = $2`,
  account: `SELECT 1 FROM accounts a WHERE a.account_id = $1`,
  complaint: `SELECT 1 FROM complaints c WHERE c.ref = $1 AND c.org_id = $2`,
  evidence: `SELECT 1 FROM evidence e JOIN incidents i ON i.id = e.incident_id WHERE e.id::text = $1 AND i.org_id = $2`,
};

// POST /api/incidents/:id/links  { kind, ref_id }
router.post('/:id/links', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = z.object({ kind: z.enum(['alert', 'account', 'complaint', 'evidence']), ref_id: z.string().trim().min(1).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send what to link: an alert, account, complaint or evidence.' });
  const { kind, ref_id } = parsed.data;
  try {
    const c = await findCase(req);
    if (!c) return res.status(404).json({ error: 'Not found' });
    const target = await query(LINK_TARGETS[kind], kind === 'account' ? [ref_id] : [ref_id, c.org_id]);
    if (!target.rows.length) return res.status(404).json({ error: `No such ${kind} in your organisation.` });
    const added = await query(
      `INSERT INTO case_links (case_id, kind, ref_id, linked_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING 1`,
      [c.id, kind, ref_id, req.investigator!.id]);
    if (added.rows.length) await addEvent(c.id, req.investigator!.id, 'link', { kind, ref_id });
    if (kind === 'complaint') await query('UPDATE complaints SET case_id = $1 WHERE ref = $2 AND case_id IS NULL', [c.id, ref_id]);
    res.status(added.rows.length ? 201 : 200).json({ kind, ref_id });
  } catch (error) {
    console.error('Link error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
