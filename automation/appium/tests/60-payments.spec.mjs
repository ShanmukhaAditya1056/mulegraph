// All payments: list, search, the payment sheet and opening either account from it.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, transactions } from '../fixtures/index.mjs';
import { formatRupees, formatCount, relativeTime, dateTimeLabel, maskUpi } from '../utils/format.mjs';

const c = cases({ feature: 'AND-PAYMENTS', module: 'All payments', preconditions: 'Signed in as a verified analyst; QA seed loaded' });

describe('Android all payments', function () {
  const s = useApp({ user: () => freshUser('pay') });
  let list = [];
  before(async function () { list = (await api(s.user, 'GET', '/api/transactions?page=1&limit=30')).transactions; });
  const open = async () => {
    const screen = await s.app.snap();
    if (!screen.get('payments_title') && !screen.nodes.some((node) => node.id.startsWith('payment_row_'))) {
      await s.app.home();
      await s.app.tap('dashboard_payments_see_all');
    }
    await s.app.loaded(['payments_show_more', 'payments_empty_title', 'payments_error_title', ...list.map((t) => `payment_row_${t.transaction_id}`)]);
  };
  const search = async (q) => {
    await open();
    await s.app.type('payments_search', q);
    await s.app.hideKeyboard();
    await s.app.waitDesc('payments_title', 'All payments');
    await new Promise((r) => setTimeout(r, 1200)); // 400 ms debounce + request
    await s.app.loaded(['payments_empty_title', 'payments_error_title', ...transactions.map((t) => `payment_row_${t.transactionId}`)]);
  };
  const clearSearch = async () => { await s.app.type('payments_search', ''); await s.app.hideKeyboard(); await new Promise((r) => setTimeout(r, 1200)); };
  const rows = async () => (await s.app.scan('payment_row_')).map((n) => n.id.replace('payment_row_', ''));

  c('AND-PAY-SUBTITLE-001', 'The subtitle gives the number of payments', {
    priority: 'P2', steps: ['Open All payments'], expected: '"<total> payments, newest first. Tap one to open either account."',
  }, async (ctx) => {
    await open();
    await s.app.toTop();
    ctx.actual = await s.app.textShown(`${formatCount(list.length)} payments`);
    assert.equal(ctx.actual, `${formatCount(list.length)} payments, newest first. Tap one to open either account.`);
  });

  c('AND-PAY-ROWS-001', 'Every payment from the API is listed, in the API\'s order', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open All payments', 'Scroll the list', 'GET /api/transactions?limit=30'],
    expected: 'Same transaction ids in the same order',
  }, async (ctx) => {
    await open();
    const got = await rows();
    ctx.actual = `${got.length}: ${got.join(', ')}`;
    assert.deepEqual(got, list.map((t) => t.transaction_id));
  });

  c('AND-PAY-SEED-001', 'The list holds exactly the seeded payments', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:transactions', steps: ['Open All payments', 'Scroll the list'],
    expected: `${transactions.length} rows, ids TXN-QA-0001..${String(transactions.length).padStart(4, '0')}`,
  }, async (ctx) => {
    await open();
    const got = await rows();
    ctx.actual = `${got.length} rows`;
    assert.deepEqual([...got].sort(), transactions.map((t) => t.transactionId).sort());
  });

  c('AND-PAY-SHOW-MORE-001', '"Show more" loads the next page of payments', {
    priority: 'P3', steps: ['Open All payments with more than 30 payments', 'Tap Show more'], expected: 'Next page appended',
    blocked: 'The deterministic QA seed has 30 payments, exactly one page (30), so "Show more" never appears',
  }, async () => {});

  for (const t of transactions) {
    const id = t.transactionId;
    c(`AND-PAY-ROW-${id.slice(-4)}-001`, `${id}: its row shows sender, receiver, amount and date`, {
      priority: 'P3', fixtureRef: `seed:${id}`, steps: ['Open All payments', `Find payment_row_${id}`],
      expected: `"${t.sender}\\n${t.receiver}\\n${formatRupees(t.amount)}\\n<date of the API timestamp>"`,
    }, async (ctx) => {
      const a = list.find((x) => x.transaction_id === id);
      assert.ok(a, `${id} not returned by the API`);
      await open();
      await s.app.scrollTo(`payment_row_${id}`);
      ctx.actual = (await s.app.desc(`payment_row_${id}`)).replace(/\n/g, ' / ');
      assert.equal(ctx.actual, [t.sender, t.receiver, formatRupees(t.amount), relativeTime(a.timestamp)].join(' / '));
    });

    c(`AND-PAY-SHEET-${id.slice(-4)}-001`, `${id}: tapping it opens a sheet with all its details`, {
      priority: id === 'TXN-QA-0029' ? 'P1' : 'P3', tags: id === 'TXN-QA-0029' ? ['regression', 'critical'] : ['regression'], fixtureRef: `seed:${id}`,
      steps: ['Open All payments', `Tap payment_row_${id}`, 'Read the sheet', 'Close it'],
      expected: 'Amount, time (API timestamp, phone zone), payment ID, from, to and UPI ID as in the seed',
    }, async (ctx) => {
      const a = list.find((x) => x.transaction_id === id);
      assert.ok(a, `${id} not returned by the API`);
      await open();
      await s.app.tap(`payment_row_${id}`);
      await s.app.wait('payment_sheet_id');
      const snap = await s.app.snap();
      const i = snap.nodes.findIndex((n) => n.id === 'payment_sheet_amount');
      const time = snap.nodes.slice(i + 1).find((n) => n.desc)?.desc;
      const got = { amount: snap.get('payment_sheet_amount')?.label, time, id: snap.get('payment_sheet_id')?.label, from: snap.get('payment_sheet_from')?.label, to: snap.get('payment_sheet_to')?.label, upi: snap.get('payment_sheet_upi')?.label ?? null };
      ctx.actual = Object.values(got).join(' / ');
      await s.app.back();
      await s.app.gone('payment_sheet_id', 5000);
      assert.deepEqual(got, { amount: formatRupees(t.amount), time: dateTimeLabel(a.timestamp), id, from: t.sender, to: t.receiver, upi: maskUpi(t.upi) });
    });
  }

  c('AND-PAY-TIME-SEED-001', 'Payment times match the time the payment was recorded', {
    priority: 'P2', tags: ['regression', 'known-defect'], fixtureRef: 'seed:TXN-QA-0029',
    defect: {
      where: 'api: transactions.timestamp is TIMESTAMP WITHOUT TIME ZONE',
      summary: 'the API reads stored times in its own server zone, so on a server not running in UTC every payment time is shifted by the zone offset (5 h 30 min on an IST machine)',
    },
    steps: ['Open TXN-QA-0029', 'Compare the time with the seed (2026-11-06T15:00Z)'], expected: 'The seeded instant shown in the phone\'s zone',
  }, async (ctx) => {
    const t = transactions.find((x) => x.transactionId === 'TXN-QA-0029');
    await open();
    await s.app.tap('payment_row_TXN-QA-0029');
    await s.app.wait('payment_sheet_id');
    const snap = await s.app.snap();
    const i = snap.nodes.findIndex((n) => n.id === 'payment_sheet_amount');
    ctx.actual = snap.nodes.slice(i + 1).find((n) => n.desc)?.desc;
    await s.app.back();
    assert.equal(ctx.actual, dateTimeLabel(t.timestamp.toISOString()));
  });

  for (const [n, side, btn] of [[1, 'sender', 'payment_sheet_open_sender'], [2, 'receiver', 'payment_sheet_open_receiver']]) {
    c(`AND-PAY-SHEET-OPEN-00${n}`, `"Open ${side}" in the sheet opens the ${side}'s account`, {
      priority: 'P2', fixtureRef: 'seed:TXN-QA-0027', steps: ['Open All payments', 'Tap TXN-QA-0027', `Tap ${btn}`],
      expected: `account_investigation_title = ${side === 'sender' ? 'MED01' : 'SHOP01'}`,
    }, async (ctx) => {
      await open();
      await s.app.tap('payment_row_TXN-QA-0027');
      await s.app.tap(btn);
      const want = side === 'sender' ? 'MED01' : 'SHOP01';
      ctx.actual = await s.app.waitDesc('account_investigation_title', want);
      await s.app.back();
      assert.equal(ctx.actual, want);
    });
  }

  c('AND-PAY-SEARCH-ACCOUNT-001', 'Searching an account ID lists its payments, with a count', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:MED01', steps: ['Type MED01 in payments_search', 'GET /api/transactions?search=MED01'],
    expected: 'Same payments as the API; subtitle "<n> payments match"',
  }, async (ctx) => {
    const want = (await api(s.user, 'GET', '/api/transactions?page=1&limit=30&search=MED01')).transactions.map((t) => t.transaction_id);
    await search('MED01');
    const got = await rows();
    await s.app.toTop();
    const sub = await s.app.textShown(`${want.length} payment`);
    ctx.actual = `${got.join(', ')} | ${sub}`;
    await clearSearch();
    assert.deepEqual(got, want);
    assert.equal(sub, `${want.length} payment${want.length === 1 ? '' : 's'} match`);
  });

  c('AND-PAY-SEARCH-ID-001', 'Searching a payment ID finds that payment', {
    priority: 'P2', fixtureRef: 'seed:TXN-QA-0029', steps: ['Type TXN-QA-0029'], expected: 'Only payment_row_TXN-QA-0029; "1 payment match"',
  }, async (ctx) => {
    await search('TXN-QA-0029');
    const got = await rows();
    ctx.actual = got.join(', ');
    await clearSearch();
    assert.deepEqual(got, ['TXN-QA-0029']);
  });

  c('AND-PAY-SEARCH-NONE-001', 'A search with no match says so and suggests what to type', {
    priority: 'P2', steps: ['Type ZZQA'], expected: 'payments_empty_title "No payments match"; body names the query',
  }, async (ctx) => {
    await search('ZZQA');
    const title = await s.app.desc('payments_empty_title'), body = await s.app.desc('payments_empty_body');
    ctx.actual = `${title} / ${body}`;
    await clearSearch();
    assert.equal(title, 'No payments match');
    assert.equal(body, 'Nothing matches "ZZQA". Try part of an account ID or a payment ID such as TXN123.');
  });

  c('AND-PAY-SEARCH-CLEAR-001', 'Clearing the search lists every payment again', {
    priority: 'P3', steps: ['Search MED01', 'Clear the field'], expected: `${transactions.length} rows again`,
  }, async (ctx) => {
    await search('MED01');
    await clearSearch();
    const got = await rows();
    ctx.actual = `${got.length} rows`;
    assert.equal(got.length, list.length);
  });
});
