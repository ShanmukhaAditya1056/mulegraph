// Check UPI tab: look up a UPI ID or account ID; recent checks kept on the phone.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, expected } from '../fixtures/index.mjs';

const c = cases({ feature: 'AND-CHECK-UPI', module: 'Check UPI', preconditions: 'Signed in as a new verified analyst; QA seed loaded' });
const EMPTY = 'Enter a UPI ID such as name@okaxis, or an account ID from a case or alert. Accounts you check are listed here.';
const notFound = (q) => `No payments found for "${q}". Check the spelling; UPI IDs look like name@okaxis.`;

describe('Android Check UPI', function () {
  const s = useApp({ user: () => freshUser('upi') });
  const open = async () => { await s.app.home(); await s.app.tab('check_upi'); await s.app.wait('check_upi_query'); };
  const check = async (q) => { await s.app.type('check_upi_query', q); await s.app.hideKeyboard(); await s.app.tap('check_upi_check'); };
  const recent = async () => (await s.app.scan('check_upi_recent_', { maxScrolls: 3 })).map((n) => n.desc);

  c('AND-UPI-EMPTY-001', 'With no recent checks the tab explains what to enter', {
    priority: 'P3', steps: ['Open Check UPI as a new user'], expected: `check_upi_empty: "${EMPTY}"`,
  }, async (ctx) => {
    await open();
    ctx.actual = await s.app.desc('check_upi_empty');
    assert.equal(ctx.actual, EMPTY);
  });

  for (const [n, q, label] of [[1, '', 'empty'], [2, '    ', 'only spaces']]) {
    c(`AND-UPI-BLANK-00${n}`, `Checking ${label} asks for an ID and stays on the tab`, {
      steps: ['Open Check UPI', `Enter ${label}`, 'Tap Check'], expected: 'check_upi_message "Enter a UPI ID or account ID."',
    }, async (ctx) => {
      await open();
      await check(q);
      ctx.actual = await s.app.waitDesc('check_upi_message', 'Enter a UPI ID or account ID.');
      assert.equal(ctx.actual, 'Enter a UPI ID or account ID.');
      assert.equal(await s.app.exists('account_investigation_title'), false);
    });
  }

  const lookups = [
    ['AND-UPI-BY-ID-001', 'An account ID opens that account', expected.mule.id, 'P1', ['smoke', 'critical']],
    ['AND-UPI-BY-UPI-001', 'A UPI ID opens the account that uses it', expected.mule.upi, 'P1', ['smoke', 'critical']],
    ['AND-UPI-UPPERCASE-001', 'A UPI ID in capitals still finds the account', expected.mule.upi.toUpperCase(), 'P2', ['regression']],
    ['AND-UPI-TRIM-001', 'Spaces around the ID are ignored', `  ${expected.mule.id}  `, 'P2', ['regression']],
  ];
  for (const [id, title, q, priority, tags] of lookups) {
    c(id, title, { priority, tags, fixtureRef: 'seed:MULE01', steps: ['Open Check UPI', `Enter "${q}"`, 'Tap Check'], expected: 'account_investigation_title = MULE01' }, async (ctx) => {
      await open();
      await check(q);
      ctx.actual = await s.app.waitDesc('account_investigation_title', expected.mule.id);
      assert.equal(ctx.actual, expected.mule.id);
    });
  }

  c('AND-UPI-NOT-FOUND-001', 'An unknown UPI ID says no payments were found', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open Check UPI', 'Enter nobody.qa@okaxis', 'Tap Check'],
    expected: `check_upi_message: "${notFound('nobody.qa@okaxis')}"; no account opened`,
  }, async (ctx) => {
    await open();
    await check('nobody.qa@okaxis');
    ctx.actual = await s.app.waitDesc('check_upi_message', notFound('nobody.qa@okaxis'));
    assert.equal(ctx.actual, notFound('nobody.qa@okaxis'));
    assert.equal(await s.app.exists('account_investigation_title'), false);
  });

  c('AND-UPI-NOT-FOUND-NOT-KEPT-001', 'An ID that was not found is not added to recent checks', {
    priority: 'P3', steps: ['Check nobody.qa@okaxis', 'Read recent checks'], expected: 'nobody.qa@okaxis not listed',
  }, async (ctx) => {
    await open();
    const list = await recent();
    ctx.actual = list.join(', ') || '(none)';
    assert.ok(!list.includes('nobody.qa@okaxis'));
  });

  c('AND-UPI-RECENT-ADD-001', 'A successful check is listed first under recent checks, as typed', {
    priority: 'P2', steps: ['Check mule01@okaxis', 'Go back', 'Read check_upi_recent_0'], expected: 'check_upi_recent_0 = the query, trimmed',
  }, async (ctx) => {
    await open();
    await check(expected.mule.upi);
    await s.app.waitDesc('account_investigation_title', expected.mule.id);
    await s.app.back();
    ctx.actual = await s.app.desc('check_upi_recent_0');
    assert.equal(ctx.actual, expected.mule.upi);
  });

  c('AND-UPI-RECENT-ORDER-001', 'Recent checks are newest first and repeat checks move to the top without duplicates', {
    steps: ['Check MED01', 'Check MULE01', 'Check med01 again by its exact ID', 'Read the list'],
    expected: 'MED01 first, each ID once (case-insensitive)',
  }, async (ctx) => {
    for (const q of ['MED01', 'MULE01', 'MED01']) {
      await open();
      await check(q);
      await s.app.waitDesc('account_investigation_title', q);
      await s.app.back();
    }
    const list = await recent();
    ctx.actual = list.join(', ');
    assert.equal(list[0], 'MED01');
    assert.equal(list[1], 'MULE01');
    const lower = list.map((x) => x.toLowerCase());
    assert.equal(new Set(lower).size, lower.length, 'duplicates in recent checks');
  });

  c('AND-UPI-RECENT-MAX-001', 'At most 8 recent checks are kept', {
    priority: 'P3', steps: ['Check 9 different IDs', 'Read the list'], expected: '8 entries, the oldest dropped',
  }, async (ctx) => {
    const ids = ['V01', 'V02', 'V03', 'V04', 'V05', 'V06', 'V07', 'V08', 'V09'];
    for (const q of ids) {
      await open();
      await check(q);
      await s.app.waitDesc('account_investigation_title', q);
      await s.app.back();
    }
    const list = await recent();
    ctx.actual = `${list.length}: ${list.join(', ')}`;
    assert.deepEqual(list, ids.slice(1).reverse());
  });

  c('AND-UPI-RECENT-TAP-001', 'Tapping a recent check opens that account again', {
    priority: 'P2', steps: ['Tap check_upi_recent_0'], expected: 'account_investigation_title = that ID',
  }, async (ctx) => {
    await open();
    const first = await s.app.desc('check_upi_recent_0');
    await s.app.tap('check_upi_recent_0');
    ctx.actual = await s.app.waitDesc('account_investigation_title', first);
    await s.app.back();
    assert.equal(ctx.actual, first);
  });

  c('AND-UPI-RECENT-PERSIST-001', 'Recent checks survive restarting the app', {
    priority: 'P2', steps: ['Note recent checks', 'Force-stop and reopen the app', 'Open Check UPI'], expected: 'Same list',
  }, async (ctx) => {
    await open();
    const before = await recent();
    await s.app.relaunch();
    await s.app.wait('nav_home', 30_000);
    await open();
    const after = await recent();
    ctx.actual = after.join(', ');
    assert.deepEqual(after, before);
  });

  c('AND-UPI-CLEAR-001', '"Clear" empties recent checks and shows the explanation again', {
    priority: 'P2', steps: ['Tap Clear'], expected: 'No check_upi_recent_* rows; check_upi_empty shown',
  }, async (ctx) => {
    await open();
    await s.app.tap('check_upi_clear');
    await s.app.wait('check_upi_empty');
    ctx.actual = `rows left: ${(await recent()).length}`;
    assert.equal(ctx.actual, 'rows left: 0');
  });

  c('AND-UPI-CLEAR-PERSIST-001', 'A cleared list stays empty after restarting the app', {
    priority: 'P3', steps: ['Clear the list', 'Restart the app', 'Open Check UPI'], expected: 'check_upi_empty shown',
  }, async (ctx) => {
    await s.app.relaunch();
    await s.app.wait('nav_home', 30_000);
    await open();
    ctx.actual = `empty note shown=${await s.app.exists('check_upi_empty', 5000)}`;
    assert.equal(ctx.actual, 'empty note shown=true');
  });
});
