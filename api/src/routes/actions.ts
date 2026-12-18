import { Router, Request, Response } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { recordActivity } from '../middleware/activity';
import { APPROVERS, BANK_DESK, CASE_WORKERS, ROLES } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';
import { paging } from '../lib/paging';
import { addEvent } from '../lib/cases';
import { caseRooms, deskRoom, emit } from '../realtime';

/**
 * Bank action requests (MULEGRAPH_2.0_PLAN.md, sections 3 and 15). Maker (investigator or supervisor)
 * asks, a different supervisor approves, then the bank's own desk accepts or rejects and records what it
 * did. The core-banking side is a simulation: nothing here moves money. A model score never starts one.
 */
const router = Router();

const New = z.object({
  case_id: z.string().trim().min(1).max(50),
  account_id: z.string().trim().min(1).max(100),
  type: z.enum(['hold', 'debit_freeze', 'monitor', 'release']),
  amount: z.number().positive().max(1e12).optional(),
  legal_basis_kind: z.enum(['ncrp_ack', 'police_notice', 'court_order', 'complaint', 'none']).default('none'),
  legal_basis_ref: z.string().trim().min(1).max(100).optional(),
  releases_action_id: z.number().int().positive().max(2147483647).optional(),
  review_days: z.number().int().min(1).max(90).default(14),
});

const COLUMNS = `a.id, a.case_id AS case_pk, i.case_id, a.account_id, a.bank_org_id, a.type, a.amount, a.legal_basis_kind, a.legal_basis_ref,
  a.releases_action_id, a.status, a.review_by, a.created_at, a.checked_at, a.bank_decision, a.bank_note, a.bank_decided_at,
  mk.name AS maker_name, ck.name AS checker_name, bk.name AS bank_actor_name, (a.review_by < CURRENT_DATE AND a.status = 'accepted') AS review_overdue,
  EXISTS (SELECT 1 FROM audit_logs l WHERE l.action = 'view_account' AND l.target = a.account_id
    AND l.created_at BETWEEN a.created_at - interval '48 hours' AND a.created_at
    AND l.user_id <> a.maker AND l.user_id IS DISTINCT FROM i.owner
    AND NOT EXISTS (SELECT 1 FROM alerts x WHERE x.account_id = a.account_id AND x.assignee = l.user_id)
    AND NOT EXISTS (SELECT 1 FROM incidents y WHERE y.user_id = a.account_id AND y.owner = l.user_id)) AS unrelated_view`;
const FROM = `FROM action_requests a JOIN incidents i ON i.id = a.case_id JOIN users mk ON mk.id = a.maker
  LEFT JOIN users ck ON ck.id = a.checker LEFT JOIN users bk ON bk.id = a.bank_actor`;

/** The flag is for those who review: the maker and the bank desk must not be told who was looking. */
const forReader = (req: Request, row: any) => {
  if (row && !['supervisor', 'auditor', 'admin'].includes(req.investigator!.role ?? '')) delete row.unrelated_view;
  return row;
};

/** Rows visible to the caller: the bank desk sees requests for its own bank's accounts, everyone else those of cases in their organisation. */
const visible = (req: Request, p: string) => (req.investigator!.role === 'bank_analyst' ? `a.bank_org_id = ${p}::int AND a.status <> 'requested' AND a.status <> 'rejected'` : inOrg('i.org_id', p));

// POST /api/actions
router.post('/', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = New.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Send the case, account, type and legal basis.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  const d = parsed.data;
  const me = req.investigator!;
  try {
    const c = (await query(`SELECT * FROM incidents i WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')}`, [d.case_id, orgOf(req)])).rows[0];
    if (!c) return res.status(404).json({ error: 'No such case in your organisation.' });
    if (!['investigating', 'escalated', 'action_pending', 'action_taken'].includes(c.status)) return res.status(409).json({ error: 'Move the case to investigating before asking a bank to act.' });
    const acct = (await query('SELECT org_id FROM accounts WHERE account_id = $1', [d.account_id])).rows[0];
    if (!acct) return res.status(404).json({ error: 'No such account.' });

    const blocks = d.type === 'hold' || d.type === 'debit_freeze';
    if (d.type === 'hold' && !d.amount) return res.status(400).json({ error: 'A hold names an amount, not the whole account.', fields: ['amount'] });
    if (blocks) {
      if (d.legal_basis_kind === 'none' || !d.legal_basis_ref) {
        return res.status(422).json({ error: 'A hold or freeze needs a legal basis: an NCRP acknowledgement, a police notice, a court order, or a corroborated (L2) complaint.' });
      }
      if (d.legal_basis_kind === 'complaint') {
        const ok = await query(
          `SELECT 1 FROM complaints c JOIN case_links l ON l.kind = 'complaint' AND l.ref_id = c.ref AND l.case_id = $2
           WHERE c.ref = $1 AND c.org_id = $3 AND c.active AND c.trust_level = 'L2' AND c.payee_account = $4`, [d.legal_basis_ref, c.id, c.org_id, d.account_id]);
        if (!ok.rows.length) return res.status(422).json({ error: 'A complaint can back a hold only if it is corroborated (L2), linked to this case and about this account.' });
      }
    }
    if (d.type === 'release') {
      const orig = (await query(`SELECT 1 FROM action_requests WHERE id = $1 AND case_id = $2 AND account_id = $3 AND status = 'accepted' AND type IN ('hold', 'debit_freeze')`,
        [d.releases_action_id ?? 0, c.id, d.account_id])).rows;
      if (!orig.length) return res.status(422).json({ error: 'A release names an accepted hold or freeze on this case and account.' });
    }

    const created = (await query(
      `INSERT INTO action_requests (case_id, account_id, bank_org_id, type, amount, legal_basis_kind, legal_basis_ref, releases_action_id, maker, review_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_DATE + $10::int) RETURNING id`,
      [c.id, d.account_id, acct.org_id, d.type, d.amount ?? null, d.type === 'release' ? 'none' : d.legal_basis_kind, d.legal_basis_ref ?? null,
        d.releases_action_id ?? null, me.id, d.review_days])).rows[0];
    await addEvent(c.id, me.id, 'action', { id: created.id, step: 'requested', type: d.type, account: d.account_id, amount: d.amount ?? null });
    const row = (await query(`SELECT ${COLUMNS} ${FROM} WHERE a.id = $1`, [created.id])).rows[0];
    res.status(201).json(forReader(req, row));
    recordActivity(req, 'request_action', String(created.id), { type: d.type, account: d.account_id });
    emit('action_pending', { action_id: created.id, case_id: c.case_id, status: 'requested' }, caseRooms(c.org_id));
  } catch (error) {
    console.error('Request action error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/actions?status=requested  (the supervisor's "needs my approval" inbox) or ?status=approved (the bank desk's)
router.get('/', requireRole(ROLES), async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const params: unknown[] = [orgOf(req)];
    const where = [visible(req, '$1')];
    if (req.query.status) { params.push(String(req.query.status)); where.push(`a.status = $${params.length}`); }
    if (req.query.case_id) { params.push(String(req.query.case_id)); where.push(`i.case_id = $${params.length}`); }
    const rows = await query(`SELECT ${COLUMNS} ${FROM} WHERE ${where.join(' AND ')} ORDER BY a.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
    res.json({ actions: rows.rows.map((r: any) => forReader(req, r)), page, limit });
  } catch (error) {
    console.error('List actions error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const idOf = (req: Request) => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null; };

/** One step of the flow, in a transaction that locks the request. */
const step = (who: readonly (typeof ROLES)[number][], schema: z.ZodType<any>, name: string,
  run: (a: any, body: any, me: NonNullable<Request['investigator']>, client: any) => Promise<{ error: string; code: number } | { set: string; params: unknown[]; caseStatus?: { to: string; from: string[] }; also?: { sql: string; params: unknown[] } }>) => [
  requireRole(who),
  async (req: Request, res: Response) => {
    const id = idOf(req);
    if (!id) return res.status(404).json({ error: 'Not found' });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Check what you sent.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const me = req.investigator!;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const a = (await client.query(
        `SELECT a.*, i.org_id AS case_org, i.status AS case_status, i.case_id AS case_ref FROM action_requests a JOIN incidents i ON i.id = a.case_id
         WHERE a.id = $1 AND ${me.role === 'bank_analyst' ? 'a.bank_org_id = $2::int' : inOrg('i.org_id', '$2')} FOR UPDATE OF a`, [id, orgOf(req)])).rows[0];
      if (!a) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
      const r = await run(a, parsed.data, me, client);
      if ('error' in r) { await client.query('ROLLBACK'); return res.status(r.code).json({ error: r.error }); }
      const updated = (await client.query(`UPDATE action_requests SET ${r.set} WHERE id = $${r.params.length + 1} RETURNING id, status`, [...r.params, id])).rows[0];
      if (r.also) await client.query(r.also.sql, r.also.params);
      if (r.caseStatus) await client.query(`UPDATE incidents SET status = $2, updated_at = now() WHERE id = $1 AND status = ANY($3)`, [a.case_id, r.caseStatus.to, r.caseStatus.from]);
      await addEvent(a.case_id, me.id, 'action', { id, step: name, status: updated.status }, client);
      await client.query('COMMIT');
      const row = (await query(`SELECT ${COLUMNS} ${FROM} WHERE a.id = $1`, [id])).rows[0];
      res.json(forReader(req, row));
      recordActivity(req, `action_${name}`, String(id), { status: updated.status });
      emit('case_updated', { case_id: a.case_ref }, caseRooms(a.case_org));
      emit('action_pending', { action_id: id, case_id: a.case_ref, status: updated.status }, [...caseRooms(a.case_org), deskRoom(a.bank_org_id)]);
    } catch (error: any) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (error?.code === '23514' && String(error.constraint).includes('checker')) return res.status(409).json({ error: 'You asked for this action, so a different supervisor has to approve it.' });
      console.error(`Action ${name} error:`, error);
      res.status(500).json({ error: 'Server error' });
    } finally {
      client.release();
    }
  },
] as const;

// POST /api/actions/:id/approve and /reject: the checker, never the maker
router.post('/:id/approve', ...step(APPROVERS, z.object({}), 'approve', async (a, _b, me) => {
  if (a.status !== 'requested') return { error: `This request is already ${a.status}.`, code: 409 };
  if (a.maker === me.id) return { error: 'You asked for this action, so a different supervisor has to approve it.', code: 409 };
  return { set: `status = 'approved', checker = $1, checked_at = now()`, params: [me.id], caseStatus: { to: 'action_pending', from: ['investigating', 'escalated'] } };
}));
router.post('/:id/reject', ...step(APPROVERS, z.object({ note: z.string().trim().min(3).max(500) }), 'reject', async (a, b, me) => {
  if (a.status !== 'requested') return { error: `This request is already ${a.status}.`, code: 409 };
  if (a.maker === me.id) return { error: 'You asked for this action, so a different supervisor has to decide it.', code: 409 };
  return { set: `status = 'rejected', checker = $1, checked_at = now(), bank_note = $2`, params: [me.id, b.note] };
}));

// POST /api/actions/:id/bank-decision: the bank's own desk accepts (and records what it did) or rejects
router.post('/:id/bank-decision', ...step(BANK_DESK, z.object({ decision: z.enum(['accepted', 'rejected']), note: z.string().trim().max(500).optional() }), 'bank_decision', async (a, b, me, client) => {
  if (a.status !== 'approved') return { error: 'Only an approved request can be decided by the bank.', code: 409 };
  const accepted = b.decision === 'accepted';
  // A release that came from an appeal: once the bank has done it, the account is left alone and is a "legit" label.
  if (accepted && a.type === 'release') {
    const appeal = (await client.query(`SELECT ref, decided_by FROM appeals WHERE release_action_id = $1`, [a.id])).rows[0];
    if (appeal) {
      await client.query(
        `INSERT INTO account_tags (account_id, tag, reason, set_by, expires_at) VALUES ($1, 'whitelisted', $2, $3, now() + interval '30 days')
         ON CONFLICT (account_id, tag) DO UPDATE SET reason = EXCLUDED.reason, set_by = EXCLUDED.set_by, set_at = now(), expires_at = EXCLUDED.expires_at`,
        [a.account_id, `Appeal ${appeal.ref} released`, appeal.decided_by]);
      await client.query(`INSERT INTO labels (account_id, label, source, case_id, labelled_by) VALUES ($1, 'legit', 'appeal', $2, $3)`, [a.account_id, a.case_id, appeal.decided_by]);
    }
  }
  return {
    set: `bank_decision = $1, bank_actor = $2, bank_note = $3, bank_decided_at = now(), status = ${accepted ? `'accepted'` : `'declined'`}`,
    params: [b.decision, me.id, b.note ?? null],
    // The bank did it: the case moves on. The bank refused: the case goes back to investigating.
    caseStatus: accepted ? { to: 'action_taken', from: ['action_pending', 'investigating', 'escalated'] } : { to: 'investigating', from: ['action_pending'] },
    // An accepted release ends the hold it releases.
    also: accepted && a.type === 'release' && a.releases_action_id ? { sql: `UPDATE action_requests SET status = 'released' WHERE id = $1`, params: [a.releases_action_id] } : undefined,
  };
}));

// GET /api/actions/:id
router.get('/:id', requireRole(ROLES), async (req: Request, res: Response) => {
  const id = idOf(req);
  if (!id) return res.status(404).json({ error: 'Not found' });
  try {
    const r = await query(`SELECT ${COLUMNS} ${FROM} WHERE a.id = $1 AND ${visible(req, '$2')}`, [id, orgOf(req)]);
    if (!r.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(forReader(req, r.rows[0]));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
