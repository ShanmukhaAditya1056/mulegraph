// Roles, organisations and masking. Users get their role from their email address (see GIVE_ROLES in
// automation/env/qa-env.mjs). Runs after 30-write: it adds an organisation and two payments.
import { describe, expect, beforeAll, afterAll } from 'vitest';
import { kase, call, get, post, newAnalyst, closeAll, sql, RUN_TAG } from '../lib/qa.mjs';
import { expected } from '../../env/seed/data.mjs';

const ROLES = ['investigator', 'supervisor', 'bank_analyst', 'admin', 'auditor'];
const as = {}; // role -> ID token; "none" has no role, "other" investigates for another organisation
let orgId;

beforeAll(async () => {
  for (const role of [...ROLES, 'none']) as[role] = (await newAnalyst(`role-${role}`)).token;
  const other = await newAnalyst('other-org');
  as.other = other.token;
  await get('/api/me', { as: as.other });
  [{ id: orgId }] = await sql("INSERT INTO organizations (name, upi_handles) VALUES ($1, '{qabankb}') RETURNING id", [`Bank B ${RUN_TAG}`]);
  await sql('UPDATE users SET org_id = $1 WHERE firebase_uid = $2', [orgId, other.uid]);
  await sql(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, source) VALUES
    ('TXN-ORGB-1', 'QAB02', 'QAB01', 100, '2026-11-07', 'qab02@qabankb', 'qa-roles'), ('TXN-ORGB-2', 'QAB01', 'QAB02', 100, '2026-11-07', 'qab01@qabankb', 'qa-roles')`);
});
afterAll(closeAll);

const R = { module: 'Auth', feature: 'API-ROLES', tags: ['security', 'critical', 'regression'], priority: 'P1' };

describe('role matrix', () => {
  const newCase = { user_id: 'N01', incident_type: `Role matrix ${RUN_TAG}` };
  const want = (cases, open, simulate, admin) => ({ stats: 200, account: 200, cases, evidence: cases, open, simulate, users: admin, organizations: admin });
  for (const [role, codes] of Object.entries({
    investigator: want(200, 201, 200, 403), supervisor: want(200, 201, 200, 403), bank_analyst: want(403, 403, 403, 403),
    admin: want(200, 403, 200, 200), auditor: want(200, 403, 403, 403),
  })) {
    kase({ ...R, id: `API-ROLES-MATRIX-${role.toUpperCase().replace('_', '-')}-001`, roles: [role === 'investigator' ? 'analyst' : role], title: `What ${role} may do`,
      steps: ['Read the dashboard, an account, cases and evidence', 'Open a case', 'Stop the simulation', 'List users and organisations'], fixtureRef: `user:role-${role}`,
      expected: JSON.stringify(codes) },
    async (_c, observe) => {
      const t = { as: as[role] };
      const got = {
        stats: (await get('/api/dashboard/stats', t)).status, account: (await get('/api/accounts/MULE01', t)).status,
        cases: (await get('/api/incidents', t)).status, evidence: (await get(`/api/evidence/verify?sha256=${'c'.repeat(64)}`, t)).status,
        open: (await post('/api/incidents', newCase, t)).status, simulate: (await post('/api/simulate/stop', {}, t)).status,
        users: (await get('/api/admin/users', t)).status, organizations: (await get('/api/admin/organizations', t)).status,
      };
      observe(got);
      expect(got).toEqual(codes);
    });
  }

  kase({ ...R, id: 'API-ROLES-WAITING-001', roles: ['waiting'], title: 'A user without a role sees their own profile and nothing else',
    steps: ['GET /api/me', 'GET payments, an account, cases, the model and users'], fixtureRef: 'user:role-none', expected: '200 with role null; then 403 role_not_assigned everywhere' },
  async (_c, observe) => {
    const me = await get('/api/me', { as: as.none });
    const codes = {};
    for (const p of ['transactions', 'accounts/MULE01', 'incidents', 'model/metrics', 'admin/users', 'me/summary']) {
      const r = await get(`/api/${p}`, { as: as.none });
      codes[p] = `${r.status} ${r.body?.code}`;
    }
    observe({ role: me.body.role, codes });
    expect(me.body.role).toBeNull();
    expect(new Set(Object.values(codes))).toEqual(new Set(['403 role_not_assigned']));
  });
});

describe('organisations', () => {
  kase({ ...R, id: 'API-ROLES-CROSS-ORG-001', roles: ['analyst'], title: "Another organisation's accounts and cases are 404, in both directions",
    steps: ['As Bank B: open MULE01 and CASE-QA-001', 'As the default organisation: open QAB01'], fixtureRef: 'seed:MULE01,CASE-QA-001', expected: '404 from every route; no UPI ID in the replies' },
  async (_c, observe) => {
    const seen = {};
    for (const [who, paths] of [['other', ['accounts/MULE01', 'accounts/MULE01/network', 'accounts/MULE01/timeline', 'accounts/lookup?q=mule01%40okaxis', 'analysis/MULE01', 'incidents/CASE-QA-001']], ['investigator', ['accounts/QAB01', 'accounts/QAB01/timeline']]]) {
      for (const p of paths) {
        const r = await get(`/api/${p}`, { as: as[who] });
        seen[`${who} ${p}`] = r.text.includes('@') ? 'leaks a UPI ID' : r.status;
      }
    }
    observe(seen);
    expect(new Set(Object.values(seen))).toEqual(new Set([404]));
  });

  kase({ ...R, id: 'API-ROLES-ORG-LISTS-001', roles: ['analyst'], title: "Lists and totals hold only the organisation's own payments and cases",
    steps: ['As Bank B: payments, dashboard totals, cases', 'As auditor: payments'], fixtureRef: 'created:TXN-ORGB-1..2', expected: 'Bank B: 2 payments, 2 accounts, 0 cases; the auditor sees all payments' },
  async (_c, observe) => {
    const pays = (await get('/api/transactions', { as: as.other })).body;
    const { kpis } = (await get('/api/dashboard/stats', { as: as.other })).body;
    const cases = (await get('/api/incidents', { as: as.other })).body.total;
    const all = (await get('/api/transactions', { as: as.auditor })).body.total;
    const [{ n }] = await sql('SELECT COUNT(*)::int AS n FROM transactions');
    observe({ payments: pays.total, kpis, cases, auditor: all });
    expect(pays.transactions.map((t) => t.transaction_id).sort()).toEqual(['TXN-ORGB-1', 'TXN-ORGB-2']);
    expect(kpis).toMatchObject({ totalTransactions: 2, totalAccounts: 2, riskAccounts: 0 });
    expect(cases).toBe(0);
    expect(all).toBe(n);
  });

  kase({ ...R, id: 'API-ROLES-MASKING-001', roles: ['analyst', 'admin', 'auditor'], title: 'UPI IDs are masked everywhere but the account page, and there too for Admin and Auditor',
    steps: ['As each role: payments, search and timeline of MULE01', 'GET /api/accounts/MULE01'], fixtureRef: 'seed:MULE01', expected: `lists show mu****@okaxis; the account page shows ${expected.mule.upi} to investigators only` },
  async (_c, observe) => {
    const full = {};
    for (const role of ROLES) {
      for (const p of ['transactions?search=MULE01', 'accounts/search?q=MULE01', 'accounts/MULE01/timeline', 'accounts/MULE01/network', 'dashboard/recent-transactions']) {
        const { text } = await get(`/api/${p}`, { as: as[role] });
        expect((text.match(/[^"]+@[a-z]+/gi) ?? []).filter((u) => !u.includes('****')), `${role} ${p}`).toEqual([]);
      }
      full[role] = (await get('/api/accounts/MULE01', { as: as[role] })).body.upi_id;
    }
    observe(full);
    const masked = 'mu****@okaxis';
    expect(full).toEqual({ investigator: expected.mule.upi, supervisor: expected.mule.upi, bank_analyst: expected.mule.upi, admin: masked, auditor: masked });
  });
});

describe('admin', () => {
  const A = { ...R, module: 'Admin', feature: 'API-ADMIN', roles: ['admin'] };
  const setAccess = (id, body) => call('PATCH', `/api/admin/users/${id}`, { as: as.admin, body });

  kase({ ...A, id: 'API-ADMIN-ACCESS-001', title: 'A role works at once, and disabling a user ends their access at once',
    steps: ['Create a user without a role', 'PATCH role investigator', 'Disable the user', 'Use the same ID token after each step'], fixtureRef: 'user:created-in-test', expected: '403, 200, 403 account_disabled; both changes in the audit log' },
  async (_c, observe) => {
    const u = await newAnalyst('role-none.access');
    const { id, email } = (await get('/api/me', { as: u.token })).body;
    const [{ id: home }] = await sql('SELECT id FROM organizations WHERE is_default');
    const codes = [(await get('/api/transactions', { as: u.token })).status];
    expect((await setAccess(id, { role: 'investigator', orgId: home })).status).toBe(200);
    codes.push((await get('/api/transactions', { as: u.token })).status);
    expect((await setAccess(id, { active: false })).status).toBe(200);
    const off = await get('/api/transactions', { as: u.token });
    codes.push(off.status, off.body?.code);
    const [{ n }] = await sql("SELECT COUNT(*)::int AS n FROM audit_logs WHERE action = 'set_access' AND target = $1", [email]);
    observe({ codes, audit: n });
    expect(codes).toEqual([403, 200, 403, 'account_disabled']);
    expect(n).toBe(2);
  });

  kase({ ...A, id: 'API-ADMIN-SELF-001', title: 'An Admin cannot remove their own role or disable themselves',
    steps: ['PATCH own user: role auditor, then active false'], fixtureRef: 'user:role-admin', expected: '409 both times; still admin' },
  async (_c, observe) => {
    const { id } = (await get('/api/me', { as: as.admin })).body;
    const codes = [(await setAccess(id, { role: 'auditor' })).status, (await setAccess(id, { active: false })).status];
    const me = (await get('/api/me', { as: as.admin })).body;
    observe({ codes, role: me.role, active: me.active });
    expect(codes).toEqual([409, 409]);
    expect(me).toMatchObject({ role: 'admin', active: true });
  });

  kase({ ...A, id: 'API-ADMIN-INVALID-001', priority: 'P2', title: 'Unknown roles, fields and organisations are refused',
    steps: ['PATCH role root', 'PATCH an unknown field', 'PATCH an unknown organisation', 'POST an organisation without a name'], fixtureRef: 'user:role-none', expected: '400 each; nothing changed' },
  async (_c, observe) => {
    const { id } = (await get('/api/me', { as: as.none })).body;
    const codes = [];
    for (const body of [{ role: 'root' }, { email: 'x@y.z' }, { orgId: 999999 }]) codes.push((await setAccess(id, body)).status);
    codes.push((await post('/api/admin/organizations', { name: ' ', type: 'bank', upiHandles: [] }, { as: as.admin })).status);
    observe(codes);
    expect(codes).toEqual([400, 400, 400, 400]);
    expect((await get('/api/me', { as: as.none })).body).toMatchObject({ role: null, orgId: null });
  });
});
