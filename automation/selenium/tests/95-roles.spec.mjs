// What each role sees, the waiting page, and the Admin page. A user's role comes from their email
// address in the QA database (GIVE_ROLES in automation/env/qa-env.mjs).
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { Select } from 'selenium-webdriver/lib/select.js';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { signInUI } from '../pages/LoginPage.mjs';
import { freshUser, api } from '../fixtures/index.mjs';

const base = { feature: 'WEB-ROLES', module: 'Auth', priority: 'P1', tags: ['regression', 'critical', 'security'], fixtureRef: 'user:role-<role>' };

describe('roles: one browser per case', function () {
  const b = useBrowser({ perTest: true });

  tc({
    ...base, id: 'WEB-ROLES-WAITING-001', roles: ['waiting', 'admin'], title: 'A user without a role waits, and gets in once an Admin gives them one',
    steps: ['Sign in as a user without a role', 'Click Check again', 'Give the role through the API as an Admin', 'Click Check again'],
    expected: '"Waiting for an Admin" with the email; unchanged after the first check; the dashboard after the second',
  }, async (ctx) => {
    const u = await freshUser('role-none');
    const admin = await freshUser('role-admin');
    await signInUI(b.driver, u, { ready: 'access-waiting' });
    const p = new AppPage(b.driver);
    assert.equal(await p.text('access-email'), u.email);
    await p.click('access-check');
    await p.visible('access-message');
    const { users } = await api(admin, 'GET', '/api/admin/users');
    const { organizations } = await api(admin, 'GET', '/api/admin/organizations');
    await api(admin, 'PATCH', `/api/admin/users/${users.find((x) => x.email === u.email).id}`, { role: 'investigator', orgId: organizations.find((o) => o.isDefault).id });
    await p.click('access-check');
    await p.visible('dashboard-kpi-total-transactions-value');
    ctx.actual = 'waiting page, then the dashboard';
  });

  tc({
    ...base, id: 'WEB-ROLES-BANK-ANALYST-001', roles: ['bank_analyst'], title: 'A bank analyst has no cases, evidence, dataset or admin pages',
    steps: ['Sign in as a bank analyst', 'Read the menu', 'Open /cases and /admin by address'], expected: 'Those menu items and the simulation button are absent; both addresses lead to /dashboard',
  }, async (ctx) => {
    await signInUI(b.driver, await freshUser('role-bank_analyst'));
    const p = new AppPage(b.driver);
    await p.visible('nav-transactions');
    const shown = [];
    for (const id of ['nav-cases', 'nav-evidence', 'nav-dataset', 'nav-admin', 'dashboard-simulation-toggle']) if (await p.exists(id)) shown.push(id);
    assert.deepEqual(shown, []);
    for (const path of ['/cases', '/admin']) {
      await p.open(path);
      await p.waitForPath('/dashboard');
    }
    ctx.actual = 'hidden, and redirected to /dashboard';
  });

  tc({
    ...base, id: 'WEB-ROLES-AUDITOR-001', roles: ['auditor'], title: 'An auditor reads cases but cannot open one, and sees masked UPI IDs',
    steps: ['Sign in as an auditor', 'Open /cases', 'Open /investigations/MULE01'], expected: 'Cases listed without "Create Manual Case"; UPI ID mu****@okaxis',
  }, async (ctx) => {
    await signInUI(b.driver, await freshUser('role-auditor'));
    const p = new AppPage(b.driver);
    await p.go('cases');
    await p.visible('cases-row-CASE-QA-001');
    assert.equal(await p.exists('cases-create-button'), false);
    await p.open('/investigations/MULE01');
    await p.waitText('investigation-account-id', 'mu****@okaxis');
    ctx.actual = 'read only, masked';
  });

  tc({
    ...base, feature: 'WEB-ADMIN', module: 'Admin', id: 'WEB-ADMIN-GIVE-ROLE-001', roles: ['admin'], title: 'An Admin gives a waiting user a role and creates an organisation',
    steps: ['Sign in as an Admin', 'Open /admin', 'Choose Auditor for the waiting user', 'Create an organisation'], expected: 'The API returns role auditor for the user; the new organisation is listed',
  }, async (ctx) => {
    const u = await freshUser('role-none');
    const { id } = await api(u, 'GET', '/api/me');
    await signInUI(b.driver, await freshUser('role-admin'));
    const p = new AppPage(b.driver);
    await p.nav('admin');
    await p.visible(`admin-waiting-${u.email}`);
    await new Select(await p.visible(`admin-role-${u.email}`)).selectByVisibleText('Auditor');
    await b.driver.wait(async () => !(await p.exists(`admin-waiting-${u.email}`)), 10_000, 'the user is still waiting');
    assert.equal((await api(u, 'GET', '/api/me')).role, 'auditor');
    const name = `QA organisation ${id}`;
    await p.click('admin-org-create');
    await p.type('admin-org-name', name);
    await p.type('admin-org-handles', `qa${id}x`);
    await p.click('admin-org-submit');
    await b.driver.wait(async () => (await p.text('admin-orgs-table')).includes(name), 10_000, 'the organisation is not listed');
    ctx.actual = 'role auditor saved; organisation listed';
  });
});
