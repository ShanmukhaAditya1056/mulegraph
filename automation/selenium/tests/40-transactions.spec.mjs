// Payments list: paging, search and formatting, compared with GET /api/transactions.
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { TransactionsPage, nextPage, setRowsPerPage } from '../pages/AppPages.mjs';
import { freshUser, api, expected, transactions, rupees } from '../fixtures/index.mjs';

const base = { feature: 'WEB-TRANSACTIONS', module: 'Payments', priority: 'P2', roles: ['analyst'], fixtureRef: 'automation/env/seed/data.mjs#transactions' };
const page = (user, params) => api(user, 'GET', `/api/transactions?${new URLSearchParams(params)}`);
const ids = (r) => r.transactions.map((t) => t.transaction_id);

describe('payments', function () {
  const b = useBrowser({ user: () => freshUser('tx') });

  tc({
    ...base, id: 'WEB-TX-LIST-001', title: 'The first page lists the 10 newest payments', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open /transactions', 'GET /api/transactions?page=1&limit=10'], expected: 'The same 10 transaction ids in the same order (newest first)',
  }, async (ctx) => {
    const want = ids(await page(b.user, { page: 1, limit: 10, search: '' }));
    assert.equal(want.length, 10);
    const p = new TransactionsPage(b.driver);
    await p.open();
    await p.waitRows('transactions-row-', want);
    ctx.actual = want.join(', ');
  });

  tc({
    ...base, id: 'WEB-TX-TOTAL-001', title: 'The pager reports every seeded payment', tags: ['regression'],
    steps: ['Open /transactions'], expected: `Pager reads "1–10 of ${expected.totalTransactions}"`,
  }, async (ctx) => {
    const p = new TransactionsPage(b.driver);
    await p.open();
    const text = (await p.text('transactions-pagination')).replace(/\s+/g, ' ');
    assert.match(text, new RegExp(`1[–-]10 of ${expected.totalTransactions}`));
    ctx.actual = text.match(/\d+[–-]\d+ of \d+/)?.[0];
  });

  tc({
    ...base, id: 'WEB-TX-NEXT-PAGE-001', title: 'Next page shows the next 10 payments', tags: ['regression'],
    steps: ['Open /transactions', 'Click next page'], expected: 'Rows equal GET /api/transactions?page=2&limit=10',
  }, async (ctx) => {
    const want = ids(await page(b.user, { page: 2, limit: 10, search: '' }));
    const p = new TransactionsPage(b.driver);
    await p.open();
    await nextPage(p, 'transactions-pagination');
    await p.waitRows('transactions-row-', want);
    ctx.actual = want.join(', ');
  });

  tc({
    ...base, id: 'WEB-TX-ROWS-PER-PAGE-001', title: 'Showing 50 rows per page lists every payment', tags: ['regression'],
    steps: ['Open /transactions', 'Set rows per page to 50'], expected: `All ${expected.totalTransactions} payments, newest first`,
  }, async (ctx) => {
    const want = ids(await page(b.user, { page: 1, limit: 50, search: '' }));
    assert.equal(want.length, expected.totalTransactions);
    const p = new TransactionsPage(b.driver);
    await p.open();
    await setRowsPerPage(p, 'transactions-pagination', 50);
    await p.waitRows('transactions-row-', want);
    ctx.actual = `${want.length} rows`;
  });

  tc({
    ...base, id: 'WEB-TX-SEARCH-001', title: 'Searching by account narrows the list', tags: ['regression'],
    steps: ['Type MED01 in search'], expected: 'Rows equal GET /api/transactions?search=MED01 (7 payments involve MED01)',
  }, async (ctx) => {
    const want = ids(await page(b.user, { page: 1, limit: 10, search: 'MED01' }));
    assert.equal(want.length, transactions.filter((t) => t.sender === 'MED01' || t.receiver === 'MED01').length);
    const p = new TransactionsPage(b.driver);
    await p.open();
    await p.type('transactions-search', 'MED01');
    await p.waitRows('transactions-row-', want);
    ctx.actual = want.join(', ');
  });

  tc({
    ...base, id: 'WEB-TX-SEARCH-ID-001', title: 'Searching by transaction id finds that payment', tags: ['regression'],
    steps: [`Type ${expected.highAmountTransaction}`], expected: `Exactly one row, ${expected.highAmountTransaction}`,
  }, async (ctx) => {
    const p = new TransactionsPage(b.driver);
    await p.open();
    await p.type('transactions-search', expected.highAmountTransaction);
    await p.waitRows('transactions-row-', [expected.highAmountTransaction]);
    ctx.actual = expected.highAmountTransaction;
  });

  tc({
    ...base, id: 'WEB-TX-SEARCH-NONE-001', title: 'A search with no match shows the empty state', tags: ['regression'],
    steps: ['Type a term no payment contains'], expected: 'No rows; the empty-state row is shown',
  }, async (ctx) => {
    const p = new TransactionsPage(b.driver);
    await p.open();
    await p.type('transactions-search', 'zz-no-such-payment');
    await p.visible('transactions-empty');
    assert.deepEqual(await p.rows(), []);
    ctx.actual = await p.text('transactions-empty');
  });

  tc({
    ...base, id: 'WEB-TX-ROW-VALUES-001', title: 'A payment row shows sender, receiver, amount and risk', tags: ['regression'],
    steps: [`Search ${expected.highAmountTransaction}`, 'Read the row'],
    expected: 'BIG01 → BIG02, ₹150,000, "High Risk"; time = the API timestamp in the browser\'s locale format',
  }, async (ctx) => {
    const t = transactions.find((x) => x.transactionId === expected.highAmountTransaction);
    const apiRow = (await page(b.user, { page: 1, limit: 10, search: t.transactionId })).transactions[0];
    const p = new TransactionsPage(b.driver);
    await p.open();
    await p.type('transactions-search', t.transactionId);
    await p.waitRows('transactions-row-', [t.transactionId]);
    const id = t.transactionId;
    assert.equal(await p.text(`transactions-cell-sender-${id}`), t.sender);
    assert.equal(await p.text(`transactions-cell-receiver-${id}`), t.receiver);
    assert.equal(await p.text(`transactions-cell-amount-${id}`), rupees(t.amount));
    assert.equal(await p.text(`transactions-cell-risk-${id}`), 'High Risk\nby amount'); // seeded payments are unscored
    const wantTime = await p.js((iso) => new Date(iso).toLocaleString(), apiRow.timestamp);
    assert.equal(await p.text(`transactions-cell-time-${id}`), wantTime);
    ctx.actual = `${t.sender} → ${t.receiver}, ${rupees(t.amount)}, High Risk, ${wantTime}`;
  });

  for (const [label, txId, chip] of [['Medium', expected.mediumAmountTransaction, 'Medium Risk'], ['Low', 'TXN-QA-0001', 'Low Risk']]) {
    tc({
      ...base, id: `WEB-TX-RISK-${label.toUpperCase()}-001`, title: `A ${label.toLowerCase()}-band payment shows "${chip}"`, tags: ['regression'],
      steps: [`Search ${txId}`], expected: `The risk chip reads "${chip}"`,
    }, async (ctx) => {
      const p = new TransactionsPage(b.driver);
      await p.open();
      await p.type('transactions-search', txId);
      await p.waitRows('transactions-row-', [txId]);
      assert.equal(await p.text(`transactions-cell-risk-${txId}`), `${chip}\nby amount`);
      ctx.actual = chip;
    });
  }

  tc({
    ...base, id: 'WEB-TX-DOWNLOAD-001', title: 'The download button exports the payment list', priority: 'P3', tags: ['regression', 'known-defect'],
    steps: ['Open /transactions', 'Click the download button'], expected: 'A file download starts (or an export dialog opens)',
    defect: { where: 'web/src/pages/Transactions.tsx', summary: 'The download and filter icon buttons have no click handler' },
  }, async (ctx) => {
    const p = new TransactionsPage(b.driver);
    await p.open();
    const handles = (await b.driver.getAllWindowHandles()).length;
    await p.js(() => { window.__mgDownloads = 0; const orig = URL.createObjectURL; URL.createObjectURL = (...a) => { window.__mgDownloads += 1; return orig(...a); }; });
    await p.click('transactions-download-button');
    await b.driver.sleep(1500); // give any export a moment to start; there is no event to wait for
    const started = await p.js(() => window.__mgDownloads);
    const dialogs = await p.ids('transactions-export');
    const newWindows = (await b.driver.getAllWindowHandles()).length - handles;
    ctx.actual = `blob URLs created ${started}; export dialogs ${dialogs.length}; new windows ${newWindows}`;
    assert.ok(started > 0 || dialogs.length > 0 || newWindows > 0, 'clicking download did nothing');
  });
});
