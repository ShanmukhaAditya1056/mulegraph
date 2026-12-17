import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { adminAuth } from '../src/config/firebase';
import { maskName, maskUpi } from '../src/lib/mask';
import { ROLES } from '../src/lib/roles';
import { activityOf, api, as, db, grant, waitFor } from './helpers';

/**
 * Two organisations: the fixtures belong to the default one; "Bank B" holds B01 and B02.
 * B02 pays B01 inside Bank B, and B01 pays N01 (default organisation) across the two.
 */
let orgB: number;
const hashA = 'a'.repeat(64);

beforeAll(async () => {
  for (const role of ROLES) await grant(`role-${role}`, role);
  orgB = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('Bank B', '{bankb}') RETURNING id`)).rows[0].id;
  await grant('b-investigator', 'investigator', orgB);
  const pay = (id: string, from: string, to: string, upi: string) =>
    db(
      `INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
       VALUES ($1, $2, $3, 100, '2026-12-01', $4, 'P2P', 'org-test')`,
      [id, from, to, upi]
    );
  await pay('OB1', 'B02', 'B01', 'b02@BankB');
  await pay('OB2', 'B01', 'N01', 'b01@bankb');
  await db('REFRESH MATERIALIZED VIEW account_risk');
});

afterAll(async () => {
  await db(`DELETE FROM transactions WHERE source = 'org-test'`);
  await db(`DELETE FROM accounts WHERE account_id IN ('B01', 'B02')`);
  await db('REFRESH MATERIALIZED VIEW account_risk');
});

const call = (uid: string, method: 'get' | 'post' | 'patch', path: string, body?: object) => {
  const r = api()[method](path).set(as(uid));
  return body ? r.send(body) : r;
};

describe('What each role may do', () => {
  const READ = [
    '/api/dashboard/stats', '/api/dashboard/alerts', '/api/transactions', '/api/accounts/search',
    '/api/accounts/MULE01', '/api/accounts/MULE01/network', '/api/me/summary',
  ];
  const CASES = ['/api/incidents', `/api/evidence/verify?sha256=${hashA}`];

  it.each([
    // role, reads cases, opens cases, runs the simulation, manages users
    ['investigator', 200, 201, 200, 403],
    ['supervisor', 200, 201, 200, 403],
    ['bank_analyst', 403, 403, 403, 403],
    ['admin', 200, 403, 200, 200],
    ['auditor', 200, 403, 403, 403],
  ])('%s', async (role, readCases, openCase, simulate, manage) => {
    const uid = `role-${role}`;
    for (const path of READ) expect([path, (await call(uid, 'get', path)).status]).toEqual([path, 200]);
    for (const path of CASES) expect([path, (await call(uid, 'get', path)).status]).toEqual([path, readCases]);
    expect((await call(uid, 'post', '/api/incidents', { user_id: 'MULE01', incident_type: 'Role test' })).status).toBe(openCase);
    expect((await call(uid, 'post', '/api/evidence', {})).status).toBe(openCase === 201 ? 400 : 403);
    expect((await call(uid, 'post', '/api/simulate/stop')).status).toBe(simulate);
    expect((await call(uid, 'get', '/api/admin/users')).status).toBe(manage);
    expect((await call(uid, 'get', '/api/admin/organizations')).status).toBe(manage);
    expect((await call(uid, 'post', '/api/admin/organizations', {})).status).toBe(manage === 200 ? 400 : 403);
    expect((await call(uid, 'patch', '/api/admin/users/1', {})).status).toBe(manage === 200 ? 400 : 403);
  });
});

describe('Without access', () => {
  it('a new user can only see that they are waiting', async () => {
    const me = await call('new-waiting', 'get', '/api/me').expect(200);
    expect(me.body).toMatchObject({ role: null, orgId: null, active: true });
    await call('new-waiting', 'post', '/api/me/activity', { action: 'sign_in' }).expect(201);
    for (const path of ['/api/dashboard/stats', '/api/accounts/MULE01', '/api/incidents', '/api/me/summary', '/api/me/activity', '/api/model/metrics', '/api/admin/users']) {
      const res = await call('new-waiting', 'get', path);
      expect([path, res.status, res.body.code]).toEqual([path, 403, 'role_not_assigned']);
    }
  });

  it('a disabled user is refused at once, whatever their role', async () => {
    await grant('role-disabled', 'admin');
    await call('role-disabled', 'get', '/api/dashboard/stats').expect(200);
    await db(`UPDATE users SET active = false WHERE firebase_uid = 'role-disabled'`);
    const res = await call('role-disabled', 'get', '/api/dashboard/stats').expect(403);
    expect(res.body.code).toBe('account_disabled');
    expect((await call('role-disabled', 'get', '/api/me').expect(200)).body.active).toBe(false);
  });
});

describe('Organisations', () => {
  it('accounts join the organisation of their UPI handle, in any letter case', async () => {
    const rows = (await db(`SELECT account_id, org_id FROM accounts WHERE account_id IN ('B01', 'B02', 'N01')`)).rows;
    const org = Object.fromEntries(rows.map((r: any) => [r.account_id, r.org_id]));
    expect(org.B01).toBe(orgB); // first seen as a receiver, moved when it sent
    expect(org.B02).toBe(orgB);
    expect(org.N01).not.toBe(orgB);
  });

  it("another organisation's account is 404 on every account route", async () => {
    for (const [uid, id] of [['b-investigator', 'MULE01'], ['role-investigator', 'B01']]) {
      for (const path of [`/api/accounts/${id}`, `/api/accounts/${id}/network`, `/api/accounts/${id}/timeline`, `/api/analysis/${id}`, `/api/accounts/lookup?q=${id}`]) {
        const res = await call(uid, 'get', path);
        expect([path, res.status]).toEqual([path, 404]);
        expect(res.text).not.toContain('@');
      }
    }
    await call('b-investigator', 'get', '/api/accounts/lookup?q=mule01@okaxis').expect(404);
    await call('role-auditor', 'get', '/api/accounts/B01').expect(200);
  });

  it('lists hold only payments and accounts the organisation is part of', async () => {
    const payments = await call('b-investigator', 'get', '/api/transactions').expect(200);
    expect(payments.body.transactions.map((t: any) => t.transaction_id).sort()).toEqual(['OB1', 'OB2']);
    expect(payments.body.total).toBe(2);
    expect((await call('b-investigator', 'get', '/api/transactions?search=MULE01').expect(200)).body.total).toBe(0);
    expect((await call('b-investigator', 'get', '/api/dashboard/recent-transactions').expect(200)).body).toHaveLength(2);
    const found = await call('b-investigator', 'get', '/api/accounts/search').expect(200);
    expect(found.body.accounts.map((a: any) => a.accountId).sort()).toEqual(['B01', 'B02']);
    expect(found.body.total).toBe(2);
    const fanIn = await call('b-investigator', 'get', '/api/dashboard/fan-in').expect(200);
    expect(fanIn.body.map((a: any) => a.accountId)).toEqual(['B01']);
    expect((await call('b-investigator', 'get', '/api/dashboard/alerts').expect(200)).body).toEqual([]);
    const weeks = await call('b-investigator', 'get', '/api/dashboard/weekly-volume').expect(200);
    expect(weeks.body.reduce((n: number, w: any) => n + w.count, 0)).toBe(2);
    expect((await call('b-investigator', 'get', '/api/dashboard/stats').expect(200)).body.kpis).toMatchObject({
      totalTransactions: 2, totalVolume: 200, totalAccounts: 2, riskAccounts: 0, suspiciousNetworks: 0,
    });
    // Both sides of a payment between organisations see it.
    const n01 = await call('role-investigator', 'get', '/api/accounts/N01/timeline').expect(200);
    expect(n01.body.timeline.map((t: any) => t.transaction_id)).toContain('OB2');
  });

  it("a graph shows the other organisation's account without its tier", async () => {
    const res = await call('b-investigator', 'get', '/api/accounts/B01/network').expect(200);
    const ends = Object.fromEntries(res.body.edges.flatMap((e: any) => [e.source, e.target]).map((n: any) => [n.id, n.tier]));
    expect(ends).toEqual({ B01: 'low', B02: 'low', N01: null });
  });

  it('cases and evidence stay inside the organisation', async () => {
    const made = await call('b-investigator', 'post', '/api/incidents', { user_id: 'B01', incident_type: 'Bank B case' }).expect(201);
    expect(made.body.org_id).toBe(orgB);
    const proof = { incident_id: made.body.id, file_url: 'qa://b.pdf', sha256_hash: 'B'.repeat(64) };
    const saved = await call('b-investigator', 'post', '/api/evidence', proof).expect(201);
    const verify = `/api/evidence/verify?sha256=${'b'.repeat(64)}`;

    for (const [uid, sees] of [['b-investigator', true], ['role-auditor', true], ['role-investigator', false]] as const) {
      await call(uid, 'get', `/api/incidents/${made.body.case_id}`).expect(sees ? 200 : 404);
      await call(uid, 'get', `/api/evidence/${saved.body.id}`).expect(sees ? 200 : 404);
      expect((await call(uid, 'get', verify).expect(200)).body.match).toBe(sees);
      const list = await call(uid, 'get', '/api/incidents?search=Bank%20B%20case').expect(200);
      expect(list.body.total).toBe(sees ? 1 : 0);
    }
    await call('role-investigator', 'post', '/api/evidence', proof).expect(400);
  });
});

describe('Evidence input', () => {
  it.each([
    ['no hash', { sha256_hash: undefined }],
    ['a hash that is not 64 hex characters', { sha256_hash: 'not-a-hash' }],
    ['a case that does not exist', { incident_id: 999999 }],
    ['a case id that is not a number', { incident_id: 'abc' }],
    ['no file', { file_url: '' }],
  ])('is refused with %s', async (_why, change) => {
    const made = await call('role-investigator', 'post', '/api/incidents', { user_id: 'N01', incident_type: 'Evidence input' }).expect(201);
    await call('role-investigator', 'post', '/api/evidence', { incident_id: made.body.id, file_url: 'qa://x', sha256_hash: hashA, ...change }).expect(400);
    expect((await db('SELECT 1 FROM evidence WHERE incident_id = $1', [made.body.id])).rowCount).toBe(0);
  });

  it('an id that is not a number is 404', async () => {
    await call('role-investigator', 'get', '/api/evidence/abc').expect(404);
  });
});

describe('Masking', () => {
  it('keeps two characters and the bank', () => {
    expect(maskUpi('ravi.k@okaxis')).toBe('ra****@okaxis');
    expect(maskUpi('a@upi')).toBe('a****@upi');
    expect(maskUpi('nohandle')).toBe('no****');
    expect(maskUpi(null)).toBeNull();
    expect(maskName('Ravi  Kumar')).toBe('R*** K***');
  });

  it('applies to every list, graph and timeline, for every role', async () => {
    const paths = ['/api/transactions?search=MULE01', '/api/dashboard/recent-transactions', '/api/accounts/search?q=MULE01', '/api/accounts/MULE01/network', '/api/accounts/MULE01/timeline'];
    for (const role of ROLES) {
      for (const path of paths) {
        const res = await call(`role-${role}`, 'get', path).expect(200);
        const upis: string[] = res.text.match(/[^"]+@[a-z]+/gi) ?? [];
        expect(upis.length, path).toBeGreaterThan(0);
        expect(upis.filter((u) => !u.includes('****')), path).toEqual([]);
      }
    }
  });

  it('the account page shows the full UPI ID, except to Admin and Auditor', async () => {
    const upi = async (role: string) => (await call(`role-${role}`, 'get', '/api/accounts/MULE01').expect(200)).body.upi_id;
    for (const role of ['investigator', 'supervisor', 'bank_analyst']) expect(await upi(role)).toBe('mule01@okaxis');
    for (const role of ['admin', 'auditor']) expect(await upi(role)).toBe('mu****@okaxis');
  });
});

describe('Admin', () => {
  beforeEach(() => void vi.clearAllMocks());
  const idOf = async (uid: string) => (await db('SELECT id FROM users WHERE firebase_uid = $1', [uid])).rows[0].id;

  it('gives a waiting user a role, which works at once, is logged and reaches Firebase', async () => {
    await call('new-joiner', 'get', '/api/me').expect(200);
    const id = await idOf('new-joiner');
    const list = await call('role-admin', 'get', '/api/admin/users').expect(200);
    const waiting = list.body.users.map((u: any) => u.role === null && u.active);
    expect(waiting.indexOf(false)).toBe(waiting.filter(Boolean).length); // people waiting come first
    const res = await call('role-admin', 'patch', `/api/admin/users/${id}`, { role: 'investigator', orgId: orgB }).expect(200);
    expect(res.body).toMatchObject({ id, role: 'investigator', orgId: orgB, orgName: 'Bank B', active: true });
    expect((await call('new-joiner', 'get', '/api/transactions').expect(200)).body.total).toBe(2);
    expect(adminAuth.setCustomUserClaims).toHaveBeenCalledWith('new-joiner', { role: 'investigator', orgId: orgB });
    expect(adminAuth.revokeRefreshTokens).not.toHaveBeenCalled();
    await waitFor(async () => (await activityOf('role-admin')).some((a) => a.action === 'set_access' && a.target === 'new-joiner@test.local'));
    expect((await db('SELECT invited_by FROM users WHERE id = $1', [id])).rows[0].invited_by).toBe(await idOf('role-admin'));
  });

  it('disabling a user ends their sessions', async () => {
    const id = await grant('admin-victim', 'investigator');
    await call('role-admin', 'patch', `/api/admin/users/${id}`, { active: false }).expect(200);
    await call('admin-victim', 'get', '/api/transactions').expect(403);
    expect(adminAuth.setCustomUserClaims).toHaveBeenCalledWith('admin-victim', { role: null, orgId: expect.any(Number) });
    expect(adminAuth.revokeRefreshTokens).toHaveBeenCalledWith('admin-victim');
  });

  it('still saves the change when Firebase is unreachable', async () => {
    const id = await grant('admin-offline', 'investigator');
    vi.mocked(adminAuth.setCustomUserClaims).mockRejectedValueOnce(new Error('offline'));
    await call('role-admin', 'patch', `/api/admin/users/${id}`, { role: 'auditor' }).expect(200);
    expect((await call('admin-offline', 'get', '/api/me')).body.role).toBe('auditor');
  });

  it('cannot remove their own Admin role or disable themselves', async () => {
    const id = await idOf('role-admin');
    for (const change of [{ role: 'auditor' }, { role: null }, { active: false }]) {
      await call('role-admin', 'patch', `/api/admin/users/${id}`, change).expect(409);
    }
    expect((await call('role-admin', 'get', '/api/me')).body).toMatchObject({ role: 'admin', active: true });
  });

  it('refuses bad changes', async () => {
    await call('new-bad', 'get', '/api/me').expect(200);
    const path = `/api/admin/users/${await idOf('new-bad')}`;
    for (const change of [{}, { role: 'root' }, { role: 'investigator' }, { role: 'investigator', orgId: 999999 }, { name: 'x' }]) {
      expect([change, (await call('role-admin', 'patch', path, change)).status]).toEqual([change, 400]);
    }
    await call('role-admin', 'patch', '/api/admin/users/999999', { active: true }).expect(404);
    await call('role-admin', 'patch', '/api/admin/users/abc', { active: true }).expect(400);
  });

  it('creates an organisation and moves the accounts that use its handles', async () => {
    const org = { name: 'Okaxis bank', type: 'bank', upiHandles: ['@OKAXIS'] };
    const res = await call('role-admin', 'post', '/api/admin/organizations', org).expect(201);
    try {
      expect(res.body).toMatchObject({ upiHandles: ['okaxis'], accounts: 1, isDefault: false });
      await call('role-investigator', 'get', '/api/accounts/MULE01').expect(404);
      await call('role-admin', 'post', '/api/admin/organizations', org).expect(409);
      await call('role-admin', 'post', '/api/admin/organizations', { ...org, name: 'Other name' }).expect(409);
      await call('role-admin', 'post', '/api/admin/organizations', { ...org, name: ' ' }).expect(400);
      const list = await call('role-admin', 'get', '/api/admin/organizations').expect(200);
      expect(list.body.organizations[0].isDefault).toBe(true);
      expect(list.body.organizations.find((o: any) => o.id === res.body.id)).toMatchObject({ name: 'Okaxis bank', accounts: 1, users: 0 });
    } finally {
      await db('UPDATE accounts SET org_id = (SELECT id FROM organizations WHERE is_default) WHERE org_id = $1', [res.body.id]);
      await db('DELETE FROM organizations WHERE id = $1', [res.body.id]);
    }
  });
});

describe('Migration 007', () => {
  it('can be applied twice without changing anything', async () => {
    const state = async () =>
      (
        await db(`SELECT (SELECT json_agg(a ORDER BY account_id) FROM accounts a) AS accounts,
                         (SELECT json_agg(u ORDER BY id) FROM users u) AS users,
                         (SELECT json_agg(o ORDER BY id) FROM organizations o) AS orgs`)
      ).rows[0];
    const before = await state();
    await db(readFileSync('db/migrations/007_roles_orgs.sql', 'utf8'));
    expect(await state()).toEqual(before);
  });
});
