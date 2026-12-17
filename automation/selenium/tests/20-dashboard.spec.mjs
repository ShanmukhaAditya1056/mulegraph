// Dashboard: KPIs and recent payments must show what the API returns for the seeded data.
// The live simulation toggle is exercised last, in 90-realtime.spec.mjs, because it adds payments.
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { freshUser, api, expected, num, rupees } from '../fixtures/index.mjs';

const base = { feature: 'WEB-DASHBOARD', module: 'Dashboard', priority: 'P2', roles: ['analyst'], requires: ['neo4j'], fixtureRef: 'automation/env/seed/data.mjs' };
const KPIS = [
  ['total-transactions', 'totalTransactions', 'Total Transactions'],
  ['accounts-analyzed', 'totalAccounts', 'Accounts Analyzed'],
  ['potential-risk-accounts', 'riskAccounts', 'Potential Risk Accounts'],
  ['suspicious-networks', 'suspiciousNetworks', 'Suspicious Networks'],
];

describe('dashboard', function () {
  const b = useBrowser({ user: () => freshUser('dash') });
  let stats; let recent; let highAccounts;
  before(async function () {
    stats = (await api(b.user, 'GET', '/api/dashboard/stats')).kpis;
    recent = await api(b.user, 'GET', '/api/dashboard/recent-transactions');
    highAccounts = (await api(b.user, 'GET', '/api/accounts/search')).counts.high;
  });

  for (const [key, field, label] of KPIS) {
    tc({
      ...base, id: `WEB-DASHBOARD-KPI-${key.toUpperCase()}-001`, title: `The "${label}" card shows the API value`,
      priority: key === 'total-transactions' ? 'P1' : 'P2', tags: key === 'total-transactions' ? ['smoke', 'critical'] : ['regression'],
      steps: ['Open /dashboard', `Read the ${label} value`, `GET /api/dashboard/stats (kpis.${field})`],
      expected: `The card shows kpis.${field} in en-US number format`,
    }, async (ctx) => {
      const p = new AppPage(b.driver);
      await p.go('dashboard');
      await p.waitText(`dashboard-kpi-${key}-value`, num(stats[field]));
      ctx.actual = `${label} = ${await p.text(`dashboard-kpi-${key}-value`)}`;
    });
  }

  tc({
    ...base, id: 'WEB-DASHBOARD-KPI-SEED-001', title: 'KPIs match the seeded data set', priority: 'P1', tags: ['regression', 'critical'],
    steps: ['Open /dashboard'], expected: `Total Transactions ${expected.totalTransactions}; Potential Risk Accounts = accounts in the High tier of /api/accounts/search`,
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.waitText('dashboard-kpi-total-transactions-value', num(expected.totalTransactions));
    await p.waitText('dashboard-kpi-potential-risk-accounts-value', num(highAccounts));
    ctx.actual = `${await p.text('dashboard-kpi-total-transactions-value')} payments, ${await p.text('dashboard-kpi-potential-risk-accounts-value')} risk accounts`;
  });

  tc({
    ...base, id: 'WEB-DASHBOARD-RECENT-ROWS-001', title: 'Recent payments list the newest payments from the API, newest first', priority: 'P1',
    tags: ['smoke', 'critical'], steps: ['Open /dashboard', 'GET /api/dashboard/recent-transactions'],
    expected: 'Rows in the same order with the same transaction ids',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    const ids = recent.map((t) => t.transaction_id);
    await p.waitRows('dashboard-tx-row-', ids);
    ctx.actual = ids.join(', ');
  });

  tc({
    ...base, id: 'WEB-DASHBOARD-RECENT-VALUES-001', title: 'Each recent payment shows sender UPI, receiver and amount', tags: ['regression'],
    steps: ['Open /dashboard', 'Compare each row with the API row'],
    expected: 'Sender = upi_id (or sender_id), receiver = receiver_id, amount = ₹ en-US format',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.waitRows('dashboard-tx-row-', recent.map((t) => t.transaction_id));
    for (const t of recent) {
      const id = t.transaction_id;
      assert.equal(await p.text(`dashboard-tx-sender-${id}`), t.upi_id || t.sender_id, `${id} sender`);
      assert.equal(await p.text(`dashboard-tx-receiver-${id}`), t.receiver_id, `${id} receiver`);
      assert.equal(await p.text(`dashboard-tx-amount-${id}`), rupees(parseFloat(t.amount)), `${id} amount`);
    }
    ctx.actual = `${recent.length} rows match`;
  });

  tc({
    ...base, id: 'WEB-DASHBOARD-RECENT-RISK-001', title: 'Recent payment risk labels follow the amount bands', tags: ['regression'],
    steps: ['Open /dashboard', 'Read each risk chip'], expected: 'High above ₹100,000, Medium above ₹50,000, otherwise Low',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.waitRows('dashboard-tx-row-', recent.map((t) => t.transaction_id));
    const seen = [];
    for (const t of recent) {
      const a = parseFloat(t.amount);
      const want = a > 100000 ? 'High' : a > 50000 ? 'Medium' : 'Low';
      assert.equal(await p.text(`dashboard-tx-risk-${t.transaction_id}`), want, t.transaction_id);
      seen.push(`${t.transaction_id}=${want}`);
    }
    assert.ok(seen.some((s) => s.endsWith('=High')) && seen.some((s) => s.endsWith('=Medium')), 'seed should put a High and a Medium payment among the newest');
    ctx.actual = seen.join(', ');
  });

  tc({
    ...base, id: 'WEB-DASHBOARD-VIEW-ALL-001', title: '"View all" opens the payments page', tags: ['regression'],
    steps: ['Open /dashboard', 'Click View all'], expected: 'URL /transactions with the payments table',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    await p.click('dashboard-view-all-transactions');
    await p.waitForPath('/transactions');
    await p.visible('transactions-table');
    ctx.actual = 'on /transactions';
  });

  tc({
    ...base, id: 'WEB-DASHBOARD-ALERTS-EMPTY-001', title: 'Live alerts start empty with a monitoring message', tags: ['regression'],
    steps: ['Open /dashboard with the simulation stopped'], expected: 'The alerts empty state is shown and no alert items',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('dashboard');
    const t = await p.text('dashboard-alerts-empty');
    assert.match(t, /Monitoring real-time stream/);
    assert.deepEqual(await p.ids('dashboard-alert-'), []);
    ctx.actual = t;
  });
});
