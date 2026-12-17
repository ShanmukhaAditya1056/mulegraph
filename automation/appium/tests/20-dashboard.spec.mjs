// Home tab: summary, high-risk accounts, recent payments, cases card and the links out of it.
// Expected values come from the API (what the screen must show) and from the seed (what is true).
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, expected } from '../fixtures/index.mjs';
import { formatRupees, formatCount, relativeTime } from '../utils/format.mjs';

const c = cases({ feature: 'AND-DASHBOARD', module: 'Home', preconditions: 'Signed in as a new verified analyst; QA seed loaded' });

describe('Android home', function () {
  const s = useApp({ user: () => freshUser('dash') });
  const data = {};
  before(async function () {
    const [stats, recent, high, weekly] = await Promise.all([
      api(s.user, 'GET', '/api/dashboard/stats'),
      api(s.user, 'GET', '/api/dashboard/recent-transactions'),
      api(s.user, 'GET', '/api/accounts/search?tier=high&limit=5'),
      api(s.user, 'GET', '/api/dashboard/weekly-volume'),
    ]);
    Object.assign(data, { kpis: stats.kpis, recent, high: high.accounts, weekly });
  });
  const home = async () => { await s.app.home(); await s.app.toTop(); await s.app.wait('dashboard_hero_amount'); };

  c('AND-DASH-HERO-AMOUNT-001', 'The summary shows the money moved and the payment count from the API', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open Home', 'Read dashboard_hero_amount', 'GET /api/dashboard/stats'],
    expected: '"<formatRupees(totalVolume)> moved across <totalTransactions> payments"',
  }, async (ctx) => {
    await home();
    const want = `${formatRupees(data.kpis.totalVolume)} moved across ${formatCount(data.kpis.totalTransactions)} payments`;
    ctx.actual = await s.app.waitDesc('dashboard_hero_amount', want);
    assert.equal(ctx.actual, want);
  });

  c('AND-DASH-HERO-COUNT-001', 'The summary shows the account and flagged-mule counts from the API', {
    priority: 'P1', tags: ['smoke'], steps: ['Open Home', 'Read dashboard_hero_count'],
    expected: '"<totalAccounts> accounts in the network, <riskAccounts> flagged as mules"',
  }, async (ctx) => {
    await home();
    const want = `${formatCount(data.kpis.totalAccounts)} accounts in the network, ${formatCount(data.kpis.riskAccounts)} flagged as mules`;
    ctx.actual = await s.app.waitDesc('dashboard_hero_count', want);
    assert.equal(ctx.actual, want);
  });

  c('AND-DASH-HERO-SEED-001', 'The summary matches the seeded data set', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:expected',
    steps: ['Open Home', 'Compare the summary with the seed totals'],
    expected: `${formatRupees(expected.totalVolume)} across ${expected.totalTransactions} payments; ${expected.totalAccounts} accounts; the flagged count is the API's High tier`,
  }, async (ctx) => {
    await home();
    const a = await s.app.desc('dashboard_hero_amount');
    const b = await s.app.desc('dashboard_hero_count');
    ctx.actual = `${a} | ${b}`;
    assert.equal(a, `${formatRupees(expected.totalVolume)} moved across ${formatCount(expected.totalTransactions)} payments`);
    assert.equal(b, `${formatCount(expected.totalAccounts)} accounts in the network, ${formatCount(data.kpis.riskAccounts)} flagged as mules`);
  });

  c('AND-DASH-WEEKLY-001', 'The weekly chart labels this week\'s amount from the API', {
    priority: 'P3', steps: ['Open Home', 'Read the "This week" label', 'GET /api/dashboard/weekly-volume'],
    expected: '"This week <formatRupees(last week amount)>"',
  }, async (ctx) => {
    await home();
    const want = `This week ${formatRupees(data.weekly.at(-1).amount)}`;
    ctx.actual = await s.app.textShown('This week');
    assert.equal(ctx.actual, want);
  });

  c('AND-DASH-HIGH-RISK-ROWS-001', 'High-risk accounts list the API\'s high-tier accounts, highest score first', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open Home', 'Read the high-risk rows', 'GET /api/accounts/search?tier=high&limit=5'],
    expected: 'Same account ids in the same order',
  }, async (ctx) => {
    await home();
    const rows = await s.app.scan('dashboard_risk_row_', { fromTop: false, maxScrolls: 3 });
    const got = rows.map((r) => r.id.replace('dashboard_risk_row_', ''));
    ctx.actual = got.join(', ') || '(none)';
    assert.deepEqual(got, data.high.map((a) => a.accountId));
  });

  c('AND-DASH-HIGH-RISK-SEED-001', 'The seeded mule account MULE01 is listed as high risk', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:MULE01',
    steps: ['Open Home', 'Find dashboard_risk_row_MULE01'], expected: 'Row shown',
  }, async (ctx) => {
    await home();
    await s.app.scrollTo('dashboard_risk_row_MULE01');
    ctx.actual = 'dashboard_risk_row_MULE01 shown';
  });

  c('AND-DASH-HIGH-RISK-VALUES-001', 'Each high-risk row shows score, account and its first reason', {
    steps: ['Open Home', 'Compare each row with the API account'], expected: '"<score>\\n<accountId>\\n<reasons[0]>" per row',
  }, async (ctx) => {
    await home();
    const seen = [];
    for (const a of data.high) {
      const want = [String(a.score), a.accountId, ...(a.reasons.length ? [a.reasons[0]] : [])].join('\n');
      await s.app.scrollTo(`dashboard_risk_row_${a.accountId}`);
      const got = await s.app.desc(`dashboard_risk_row_${a.accountId}`);
      seen.push(got.replace(/\n/g, ' / '));
      assert.equal(got, want, a.accountId);
    }
    ctx.actual = seen.join('; ');
  });

  c('AND-DASH-RECENT-ROWS-001', 'Recent payments list the API\'s newest payments, newest first', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open Home', 'Read the recent payment rows', 'GET /api/dashboard/recent-transactions'],
    expected: 'Same payment ids in the same order',
  }, async (ctx) => {
    await home();
    const rows = await s.app.scan('dashboard_payment_row_', { fromTop: false, maxScrolls: 6 });
    const got = rows.map((r) => r.id.replace('dashboard_payment_row_', ''));
    ctx.actual = got.join(', ');
    assert.deepEqual(got, data.recent.map((t) => t.transaction_id));
  });

  // One case per recent payment: each row is a different record rendered by the app.
  for (let i = 0; i < 5; i++) {
    c(`AND-DASH-RECENT-ROW-${String(i + 1).padStart(3, '0')}`, `Recent payment #${i + 1} shows sender, receiver, amount and date`, {
      priority: 'P2', steps: ['Open Home', `Read recent payment row ${i + 1}`],
      expected: '"<sender_id>\\n<receiver_id>\\n<formatRupees(amount)>\\n<relative time>" from the API row',
    }, async (ctx) => {
      const t = data.recent[i];
      assert.ok(t, `the API returned only ${data.recent.length} recent payments`);
      await home();
      const id = `dashboard_payment_row_${t.transaction_id}`;
      await s.app.scrollTo(id);
      const got = await s.app.desc(id);
      ctx.actual = `${t.transaction_id}: ${got.replace(/\n/g, ' / ')}`;
      assert.equal(got, [t.sender_id, t.receiver_id, formatRupees(t.amount), relativeTime(t.timestamp)].join('\n'));
    });
  }

  c('AND-DASH-CASES-COUNT-001', 'A new analyst\'s cases card says they have no open cases', {
    priority: 'P2', steps: ['Open Home as a new user', 'Read dashboard_cases_count'], expected: '"You have no open cases"',
  }, async (ctx) => {
    await home();
    await s.app.scrollTo('dashboard_cases_count');
    ctx.actual = await s.app.desc('dashboard_cases_count');
    assert.equal(ctx.actual, 'You have no open cases');
  });

  const links = [
    ['AND-DASH-CASES-CARD-001', 'The cases card opens Cases', 'dashboard_cases_card', 'cases_title', 'P1'],
    ['AND-DASH-HIGH-RISK-ALL-001', '"See all" next to high-risk accounts opens the ranked list', 'dashboard_high_risk_see_all', 'graph_search', 'P2'],
    ['AND-DASH-PAYMENTS-ALL-001', '"See all" next to recent payments opens All payments', 'dashboard_payments_see_all', 'payments_title', 'P1'],
    ['AND-DASH-PROFILE-001', 'The avatar opens the profile', 'dashboard_profile', 'profile_title', 'P2'],
  ];
  for (const [id, title, from, to, priority] of links) {
    c(id, title, { priority, steps: ['Open Home', `Tap ${from}`, 'Press back'], expected: `${to} shown; back returns to Home` }, async (ctx) => {
      await home();
      await s.app.tap(from);
      await s.app.wait(to);
      ctx.actual = `${to}: "${await s.app.desc(to)}"`;
      await s.app.back();
      await s.app.wait('nav_home');
    });
  }

  c('AND-DASH-RISK-ROW-OPEN-001', 'Tapping a high-risk row opens that account', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:MULE01',
    steps: ['Open Home', 'Tap dashboard_risk_row_MULE01'], expected: 'account_investigation_title = MULE01',
  }, async (ctx) => {
    await home();
    await s.app.tap('dashboard_risk_row_MULE01');
    ctx.actual = await s.app.waitDesc('account_investigation_title', 'MULE01');
    await s.app.back();
    assert.equal(ctx.actual, 'MULE01');
  });
});
