// Timeline: payments in time order and the derived fan-in/out, holding time and burst flags.
// Expected values follow from the seed: each victim payment to MULE01 is forwarded 2 minutes later.
import assert from 'node:assert/strict';
import { Key } from 'selenium-webdriver';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { freshUser, api, expected, transactions, rupees } from '../fixtures/index.mjs';

const base = { feature: 'WEB-TIMELINE', module: 'Timeline', priority: 'P2', roles: ['analyst'], fixtureRef: 'automation/env/seed/data.mjs#transactions' };
const involving = (id) => transactions.filter((t) => t.sender === id || t.receiver === id);

async function openTimeline(driver, account) {
  const p = new AppPage(driver);
  await p.go('timeline', `?account=${account}`);
  await p.gone('timeline-loading');
  return p;
}

describe('timeline', function () {
  const b = useBrowser({ user: () => freshUser('timeline') });

  tc({
    ...base, id: 'WEB-TIMELINE-ROWS-001', title: 'The timeline lists an account\'s payments oldest first', priority: 'P1', tags: ['smoke'],
    steps: ['Open /timeline?account=MULE01'], expected: `${expected.mule.payments} entries in the order of GET /api/accounts/MULE01/timeline`,
  }, async (ctx) => {
    const want = (await api(b.user, 'GET', '/api/accounts/MULE01/timeline')).timeline.map((t) => t.transaction_id);
    assert.equal(want.length, expected.mule.payments);
    const p = await openTimeline(b.driver, 'MULE01');
    await p.waitRows('timeline-row-', want);
    ctx.actual = `${want.length} entries, first ${want[0]}`;
  });

  tc({
    ...base, id: 'WEB-TIMELINE-BURST-001', title: 'Fast pass-through is flagged as a layering burst', priority: 'P1', tags: ['regression', 'critical'],
    steps: ['Open /timeline?account=MULE01'],
    expected: '"10 In / 10 Out", average holding "2.0 mins", velocity "Extremely High (Burst)", the layering chip and the layering summary',
  }, async (ctx) => {
    const p = await openTimeline(b.driver, 'MULE01');
    await p.waitText('timeline-stat-fan-in-out', '10 In / 10 Out');
    assert.equal(await p.text('timeline-stat-avg-holding-time'), '2.0 mins');
    assert.equal(await p.text('timeline-stat-velocity'), 'Extremely High (Burst)');
    assert.equal(await p.text('timeline-layering-chip'), 'Potential Layering Sequence Detected');
    assert.match(await p.text('timeline-summary'), /layering mule account/);
    ctx.actual = 'burst flagged with 2.0 mins average hold';
  });

  tc({
    ...base, id: 'WEB-TIMELINE-NORMAL-001', title: 'An ordinary account is not flagged', tags: ['regression'],
    steps: ['Open /timeline?account=N01'], expected: '"0 In / 1 Out", holding "N/A", velocity "Normal", no layering chip',
  }, async (ctx) => {
    const p = await openTimeline(b.driver, 'N01');
    await p.waitRows('timeline-row-', involving('N01').map((t) => t.transactionId));
    assert.equal(await p.text('timeline-stat-fan-in-out'), '0 In / 1 Out');
    assert.equal(await p.text('timeline-stat-avg-holding-time'), 'N/A');
    assert.equal(await p.text('timeline-stat-velocity'), 'Normal');
    assert.equal(await p.exists('timeline-layering-chip'), false);
    assert.match(await p.text('timeline-summary'), /No rapid collect-and-forward pattern/);
    ctx.actual = 'not flagged';
  });

  tc({
    ...base, id: 'WEB-TIMELINE-SEARCH-001', title: 'Searching another account reloads the timeline and the address', tags: ['regression'],
    steps: ['Open /timeline?account=N01', 'Type MED01 and press Enter'], expected: `URL ?account=MED01; ${involving('MED01').length} entries; "6 In / 1 Out"`,
  }, async (ctx) => {
    const p = await openTimeline(b.driver, 'N01');
    await p.type('timeline-search', `MED01${Key.ENTER}`);
    await p.waitText('timeline-stat-fan-in-out', '6 In / 1 Out');
    await p.waitRows('timeline-row-', involving('MED01').map((t) => t.transactionId));
    assert.equal(await p.search(), '?account=MED01');
    ctx.actual = `${involving('MED01').length} entries for MED01`;
  });

  tc({
    ...base, id: 'WEB-TIMELINE-HIGH-VALUE-001', title: 'Payments above ₹100,000 are marked "High Value Transfer"', tags: ['regression'],
    steps: ['Open /timeline?account=BIG01'], expected: `${expected.highAmountTransaction} shows ${rupees(150000)} and the High Value Transfer chip`,
  }, async (ctx) => {
    const id = expected.highAmountTransaction;
    const p = await openTimeline(b.driver, 'BIG01');
    await p.waitRows('timeline-row-', [id]);
    assert.equal(await p.text(`timeline-cell-amount-${id}`), rupees(150000));
    assert.equal(await p.text(`timeline-cell-high-value-${id}`), 'High Value Transfer');
    ctx.actual = 'chip shown';
  });

  tc({
    ...base, id: 'WEB-TIMELINE-EMPTY-001', title: 'An account with no payments shows the empty message', tags: ['regression'],
    steps: ['Open /timeline?account=NOPE99'], expected: '"No transactions found for this account."',
  }, async (ctx) => {
    const p = await openTimeline(b.driver, 'NOPE99');
    assert.equal(await p.text('timeline-empty'), 'No transactions found for this account.');
    ctx.actual = 'empty message';
  });
});
