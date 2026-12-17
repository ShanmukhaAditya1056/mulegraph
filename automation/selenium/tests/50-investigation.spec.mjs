// Account investigation (/investigations/:id): overview, history and tabs, against the seed.
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { freshUser, api, expected, rupees, accounts } from '../fixtures/index.mjs';

const base = { feature: 'WEB-INVESTIGATION', module: 'Investigation', priority: 'P2', roles: ['analyst'], requires: ['neo4j', 'ml'], fixtureRef: 'automation/env/seed/data.mjs#expected.mule' };
const mule = expected.mule;
const muleAccount = accounts.find((a) => a.id === mule.id);

async function openAccount(driver, id) {
  const p = new AppPage(driver);
  await p.open(`/investigations/${id}`);
  await p.visible('investigation-account-id');
  return p;
}

describe('investigation', function () {
  const b = useBrowser({ user: () => freshUser('inv') });

  tc({
    ...base, id: 'WEB-INV-OVERVIEW-001', title: 'A mule account opens with its UPI handle, name and High-tier flag', priority: 'P1', tags: ['smoke', 'critical'],
    steps: [`Open /investigations/${mule.id}`], expected: `Header ${mule.upi}, name ${muleAccount.name}, "Potential Mule" chip`,
  }, async (ctx) => {
    const p = await openAccount(b.driver, mule.id);
    await p.waitText('investigation-account-id', mule.upi);
    assert.equal(await p.text('investigation-account-name'), muleAccount.name);
    assert.equal(await p.text('investigation-mule-chip'), 'Potential Mule');
    ctx.actual = `${mule.upi} / ${muleAccount.name} / Potential Mule`;
  });

  tc({
    ...base, id: 'WEB-INV-STATS-001', title: 'Account statistics match the seeded payments', priority: 'P1', tags: ['regression', 'critical'],
    steps: [`Open /investigations/${mule.id}`],
    expected: `${mule.payments} payments, ${mule.senders} senders, ${mule.receivers} receiver, inflow ${rupees(mule.inflow)}, outflow ${rupees(mule.outflow)}`,
  }, async (ctx) => {
    const p = await openAccount(b.driver, mule.id);
    await p.waitText('investigation-stat-total-transactions', String(mule.payments));
    const got = {
      senders: await p.text('investigation-stat-unique-senders'), receivers: await p.text('investigation-stat-unique-receivers'),
      inflow: await p.text('investigation-stat-total-inflow'), outflow: await p.text('investigation-stat-total-outflow'),
    };
    assert.deepEqual(got, { senders: String(mule.senders), receivers: String(mule.receivers), inflow: rupees(mule.inflow), outflow: rupees(mule.outflow) });
    ctx.actual = JSON.stringify(got);
  });

  tc({
    ...base, id: 'WEB-INV-NOT-MULE-001', title: 'An ordinary account has no mule flag', tags: ['regression'],
    steps: ['Open /investigations/N01'], expected: 'Name "QA Normal One" and no "Potential Mule" chip',
  }, async (ctx) => {
    const p = await openAccount(b.driver, 'N01');
    await p.waitText('investigation-account-name', 'QA Normal One');
    assert.equal(await p.exists('investigation-mule-chip'), false);
    ctx.actual = 'no mule chip';
  });

  tc({
    ...base, id: 'WEB-INV-HISTORY-001', title: 'Transaction history lists the account payments oldest first', tags: ['regression'],
    steps: [`Open /investigations/${mule.id}`, 'GET /api/accounts/MULE01/timeline'], expected: `${mule.payments} rows in API order; risk label by amount band`,
  }, async (ctx) => {
    const timeline = (await api(b.user, 'GET', `/api/accounts/${mule.id}/timeline`)).timeline;
    const p = await openAccount(b.driver, mule.id);
    await p.waitRows('investigation-tx-row-', timeline.map((t) => t.transaction_id));
    for (const t of timeline.slice(0, 2)) {
      assert.equal(await p.text(`investigation-tx-amount-${t.transaction_id}`), rupees(parseFloat(t.amount)));
      assert.equal(await p.text(`investigation-tx-risk-${t.transaction_id}`), 'Low');
    }
    ctx.actual = `${timeline.length} rows`;
  });

  tc({
    ...base, id: 'WEB-INV-GRAPH-TAB-001', title: 'The Network Graph tab draws the account graph', tags: ['regression'],
    steps: [`Open /investigations/${mule.id}`, 'Click Network Graph'], expected: 'The graph area renders a canvas (loading message gone)',
  }, async (ctx) => {
    const p = await openAccount(b.driver, mule.id);
    await p.waitText('investigation-stat-total-transactions', String(mule.payments));
    await p.click('investigation-tab-graph');
    await p.visible('investigation-graph');
    await p.gone('investigation-graph-loading');
    const canvases = await p.js(() => document.querySelectorAll('[data-testid="investigation-graph"] canvas').length);
    assert.ok(canvases > 0, 'no canvas drawn');
    ctx.actual = `${canvases} canvas layers`;
  });

  tc({
    ...base, id: 'WEB-INV-EXPLANATION-TAB-001', title: 'The Explanation tab shows the model result for the account', tags: ['regression'],
    steps: ['Click Explanation', 'GET /api/analysis/MULE01'], expected: 'Chip "<risk_level> Risk (<overall_score as %>)" from the API response',
  }, async (ctx) => {
    const a = await api(b.user, 'GET', `/api/analysis/${mule.id}`);
    const p = await openAccount(b.driver, mule.id);
    await p.waitText('investigation-stat-total-transactions', String(mule.payments));
    await p.click('investigation-tab-explanation');
    const want = `${a.risk_level} Risk (${Math.round(a.overall_score * 100)}%)`;
    await p.waitText('explanation-risk-chip', want);
    ctx.actual = want;
  });

  tc({
    ...base, id: 'WEB-INV-SEARCH-001', title: 'Search moves to the searched account\'s address', priority: 'P2', tags: ['regression', 'known-defect'],
    steps: ['Open /investigations', 'Type MED01', 'Click Search'], expected: 'URL /investigations/MED01 (a link that reopens the same account)',
    defect: { where: 'web/src/pages/AccountInvestigation.tsx', summary: 'Search pushes /investigation/<id> (singular), a path with no route, so the address cannot be reopened or shared' },
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('investigations');
    await p.type('investigation-search', 'MED01');
    await p.waitText('investigation-account-name', 'QA Medium One');
    await p.click('investigation-search-button');
    await b.driver.wait(async () => (await p.path()) !== '/investigations', 5_000).catch(() => {});
    ctx.actual = `URL path ${await p.path()}`;
    assert.equal(await p.path(), '/investigations/MED01');
  });

  tc({
    ...base, id: 'WEB-INV-SCORES-001', title: 'Risk scores differ between a mule and an ordinary account', tags: ['regression', 'static-ui', 'known-defect'],
    steps: ['Open /investigations/MULE01 and read Overall Risk', 'Open /investigations/N01 and read Overall Risk'],
    expected: 'The ordinary account scores lower than the mule account',
    defect: { where: 'web/src/pages/AccountInvestigation.tsx', summary: 'Behavior/Network/Anomaly scores and the overall 86/100 are hard-coded, so every account shows the same risk' },
  }, async (ctx) => {
    let p = await openAccount(b.driver, mule.id);
    await p.waitText('investigation-account-name', muleAccount.name);
    const muleRisk = await p.text('investigation-overall-risk');
    p = await openAccount(b.driver, 'N01');
    await p.waitText('investigation-account-name', 'QA Normal One');
    const normalRisk = await p.text('investigation-overall-risk');
    ctx.actual = `MULE01 ${muleRisk}; N01 ${normalRisk}`;
    assert.notEqual(normalRisk, muleRisk);
  });
});
