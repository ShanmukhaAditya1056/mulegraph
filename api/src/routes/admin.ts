import { Router, Request, Response } from 'express';
import { z } from 'zod';
import pool, { query } from '../db/postgres';
import { mlUrl } from '../lib/ml';
import { recordActivity } from '../middleware/activity';
import { decideDeletion, listDeletionRequests } from '../lib/deletion';
import { ROLES, SEES_ALL } from '../lib/roles';
import { mirrorToFirebase } from '../lib/claims';
import { disconnectUser } from '../realtime';

// Users, roles and organisations. Mounted behind requireRole(['admin']); every change is audited.
const router = Router();

const USERS = `
  SELECT u.id, u.firebase_uid, u.name, u.email, u.role, u.org_id, o.name AS org_name, u.active, u.created_at
  FROM users u LEFT JOIN organizations o ON o.id = u.org_id`;
const toUser = (r: any) => ({
  id: r.id, name: r.name, email: r.email, role: r.role, orgId: r.org_id, orgName: r.org_name, active: r.active, createdAt: r.created_at,
});

// GET /api/admin/users - people waiting for a role first
router.get('/users', async (_req: Request, res: Response) => {
  try {
    const result = await query(`${USERS} ORDER BY (u.role IS NULL AND u.active) DESC, u.name, u.id`);
    res.json({ users: result.rows.map(toUser) });
  } catch (error) {
    console.error('Admin users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const Change = z.strictObject({
  role: z.enum(ROLES).nullable().optional(),
  orgId: z.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
});

// POST /api/admin/models/:id/promote - makes a registered model the live one (rolling back is promoting the earlier one).
// The ML service must be able to load it first, so the registry never names a model that is not being served.
router.post('/models/:id/promote', async (req: Request, res: Response) => {
  try {
    const found = await query('SELECT id, version, artifact_path, is_active FROM model_versions WHERE id = $1', [parseInt(String(req.params.id), 10) || 0]);
    const model = found.rows[0];
    if (!model) return res.status(404).json({ error: 'No such model version.' });
    if (model.is_active) return res.status(409).json({ error: 'That model is already live.' });
    if (!model.artifact_path) return res.status(409).json({ error: 'No saved model file for this version, so it cannot be made live.' });

    const check = await fetch(`${mlUrl()}/model/check`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: model.version, artifact_path: model.artifact_path }),
    }).catch(() => null);
    if (!check) return res.status(503).json({ error: 'The ML service is not answering.' });
    if (!check.ok) return res.status(409).json({ error: ((await check.json().catch(() => ({}))) as any).detail ?? 'The ML service cannot load this model.' });

    const client = await pool.connect();
    let previous: string | null = null;
    try {
      await client.query('BEGIN');
      previous = (await client.query('UPDATE model_versions SET is_active = false, deactivated_at = now() WHERE is_active RETURNING version')).rows[0]?.version ?? null;
      await client.query('UPDATE model_versions SET is_active = true, deactivated_at = NULL WHERE id = $1', [model.id]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    recordActivity(req, 'promote_model', model.version, { previous });
    res.json({ version: model.version, previous });
  } catch (error) {
    console.error('Model promotion error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/admin/deletion-requests - customers who asked for their personal details to be erased
router.get('/deletion-requests', async (_req: Request, res: Response) => {
  try {
    res.json({ requests: await listDeletionRequests() });
  } catch (error) {
    console.error('Deletion requests error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});
// POST /api/admin/deletion-requests/:id {decision: 'erase' | 'refuse', note}
router.post('/deletion-requests/:id', async (req: Request, res: Response) => {
  const body = z.object({ decision: z.enum(['erase', 'refuse']), note: z.string().trim().max(500).optional() }).safeParse(req.body ?? {});
  if (!body.success || (body.data.decision === 'refuse' && (body.data.note?.length ?? 0) < 5)) {
    return res.status(400).json({ error: 'Send a decision, and a reason of at least 5 characters when refusing.' });
  }
  try {
    const out = await decideDeletion(parseInt(String(req.params.id), 10) || 0, body.data.decision, body.data.note ?? null, req.investigator!.id);
    if (out === 'missing') return res.status(404).json({ error: 'No pending request with that number.' });
    if (out === 'held') return res.status(409).json({ error: 'On hold: a report from this customer is still waiting for the bank.', code: 'deletion_held' });
    recordActivity(req, `${body.data.decision}_customer_data`, String(req.params.id));
    res.json({ done: true });
  } catch (error) {
    console.error('Deletion decision error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/admin/users/:id {role?, orgId?, active?}
router.patch('/users/:id', async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const parsed = Change.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success || !Object.keys(parsed.data).length) {
    return res.status(400).json({ error: 'Send a valid role, organisation or active state.' });
  }
  try {
    const before = (await query(`${USERS} WHERE u.id = $1`, [id])).rows[0];
    if (!before) return res.status(404).json({ error: 'Not found' });
    const role = parsed.data.role === undefined ? before.role : parsed.data.role;
    const orgId = parsed.data.orgId === undefined ? before.org_id : parsed.data.orgId;
    const active = parsed.data.active ?? before.active;

    // An Admin always remains: nobody can remove their own access.
    if (id === req.investigator!.id && (role !== 'admin' || !active)) {
      return res.status(409).json({ error: "You can't remove your own Admin role or disable yourself. Ask another Admin." });
    }
    if (role && !SEES_ALL.includes(role) && orgId === null) {
      return res.status(400).json({ error: 'Choose an organisation for this role.' });
    }
    if (orgId !== null && !(await query('SELECT 1 FROM organizations WHERE id = $1', [orgId])).rows.length) {
      return res.status(400).json({ error: 'No such organisation.' });
    }

    await query('UPDATE users SET role = $2, org_id = $3, active = $4, invited_by = COALESCE(invited_by, $5) WHERE id = $1', [
      id, role, orgId, active, req.investigator!.id,
    ]);
    const after = (await query(`${USERS} WHERE u.id = $1`, [id])).rows[0];
    const access = (r: any) => ({ role: r.role, org: r.org_name, active: r.active });
    await recordActivity(req, 'set_access', before.email, { from: access(before), to: access(after) });
    await mirrorToFirebase(before.firebase_uid, active ? role : null, orgId, !active);
    disconnectUser(before.firebase_uid);
    res.json(toUser(after));
  } catch (error) {
    console.error('Admin set access error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/admin/organizations
router.get('/organizations', async (_req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT o.*, (SELECT COUNT(*)::int FROM accounts a WHERE a.org_id = o.id) AS accounts,
              (SELECT COUNT(*)::int FROM users u WHERE u.org_id = o.id) AS users
       FROM organizations o ORDER BY o.is_default DESC, o.name`
    );
    res.json({
      organizations: result.rows.map((r: any) => ({
        id: r.id, name: r.name, type: r.type, upiHandles: r.upi_handles, isDefault: r.is_default, accounts: r.accounts, users: r.users,
      })),
    });
  } catch (error) {
    console.error('Admin organisations error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

const NewOrg = z.strictObject({
  name: z.string().trim().min(1).max(255),
  type: z.enum(['bank', 'agency']),
  upiHandles: z.array(z.string().trim().toLowerCase().transform((h) => h.replace(/^@/, '')).pipe(z.string().regex(/^[a-z0-9.-]{2,50}$/))).max(50),
});

// POST /api/admin/organizations {name, type, upiHandles}
// Accounts in the default organisation that send from one of the handles move to the new one.
router.post('/organizations', async (req: Request, res: Response) => {
  const parsed = NewOrg.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Enter a name, a type and UPI handles such as okaxis.' });
  const { name, type, upiHandles } = parsed.data;
  try {
    // One statement, so the organisation and its accounts are saved together or not at all.
    const result = await query(
      `WITH org AS (
         INSERT INTO organizations (name, type, upi_handles)
         SELECT $1, $2, $3::text[] WHERE NOT EXISTS (SELECT 1 FROM organizations WHERE upi_handles && $3::text[])
         ON CONFLICT (name) DO NOTHING RETURNING id
       ), moved AS (
         UPDATE accounts a SET org_id = org.id FROM org
         WHERE a.org_id = (SELECT id FROM organizations WHERE is_default)
           AND EXISTS (SELECT 1 FROM transactions t WHERE t.sender_id = a.account_id
                       AND LOWER(SPLIT_PART(t.upi_id, '@', 2)) = ANY($3::text[]))
         RETURNING 1
       )
       SELECT org.id, (SELECT COUNT(*)::int FROM moved) AS accounts FROM org`,
      [name, type, upiHandles]
    );
    if (!result.rows.length) return res.status(409).json({ error: 'That name or one of the UPI handles is already in use.' });
    await recordActivity(req, 'create_organisation', name, { type, upiHandles, accounts: result.rows[0].accounts });
    res.status(201).json({ id: result.rows[0].id, name, type, upiHandles, isDefault: false, accounts: result.rows[0].accounts, users: 0 });
  } catch (error) {
    console.error('Admin create organisation error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
