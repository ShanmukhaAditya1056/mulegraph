// Cases: list, search, filters and creation. Reads run before writes; values are compared with
// the API response for the same query and with the seeded cases (automation/env/seed/data.mjs).
import assert from 'node:assert/strict';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { CasesPage } from '../pages/AppPages.mjs';
import { freshUser, api, incidents, rupees } from '../fixtures/index.mjs';

const base = { feature: 'WEB-CASES', module: 'Cases', priority: 'P2', roles: ['analyst'], fixtureRef: 'automation/env/seed/data.mjs#incidents' };
const riskOf = (amount) => (amount > 100000 ? 'Critical' : amount > 50000 ? 'High' : amount > 10000 ? 'Medium' : 'Low');
const sorted = (xs) => [...xs].sort();
const listIds = async (user, params) => (await api(user, 'GET', `/api/incidents?${new URLSearchParams({ page: '1', limit: '10', ...params })}`)).cases.map((c) => c.case_id);

/** Waits until the table shows exactly `ids` (any order: seeded cases share created_at). */
async function waitIds(p, ids) {
  let last = [];
  try {
    await p.driver.wait(async () => { last = sorted(await p.rows()); return JSON.stringify(last) === JSON.stringify(sorted(ids)); }, 15_000);
  } catch { throw new Error(`case rows were ${JSON.stringify(last)}, expected ${JSON.stringify(sorted(ids))}`); }
}

describe('cases', function () {
  const b = useBrowser({ user: () => freshUser('cases') });

  tc({
    ...base, id: 'WEB-CASES-LIST-001', title: 'The case list shows every seeded case', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open /cases'], expected: `Rows ${incidents.map((c) => c.caseId).join(', ')} and the pager reads "1–3 of 3"`,
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await waitIds(p, incidents.map((c) => c.caseId));
    assert.match(await p.paginationText(), /1[–-]3 of 3/);
    ctx.actual = `${(await p.rows()).length} rows; pager "${(await p.paginationText()).match(/\d+[–-]\d+ of \d+/)?.[0]}"`;
  });

  for (const c of incidents) {
    tc({
      ...base, id: `WEB-CASES-ROW-${c.caseId.replace('CASE-QA-', 'QA')}-001`, title: `Case ${c.caseId} shows its stored values`, tags: ['regression'],
      steps: ['Open /cases', `Read the ${c.caseId} row`],
      expected: `Suspect ${c.suspect}, type ${c.type}, amount ${rupees(c.amount)}, status ${c.status}, risk ${riskOf(c.amount)}, opened by Unassigned`,
    }, async (ctx) => {
      const p = new CasesPage(b.driver);
      await p.open();
      await p.visible(`cases-row-${c.caseId}`);
      const got = {};
      for (const k of ['reporter', 'type', 'amount', 'status', 'risk', 'opened-by']) got[k] = await p.text(`cases-cell-${k}-${c.caseId}`);
      assert.deepEqual(got, { reporter: c.suspect, type: c.type, amount: rupees(c.amount), status: c.status, risk: riskOf(c.amount), 'opened-by': 'Unassigned' });
      ctx.actual = Object.values(got).join(' | ');
    });
  }

  tc({
    ...base, id: 'WEB-CASES-SEARCH-001', title: 'Searching by suspect narrows the list', tags: ['regression'],
    steps: ['Open /cases', 'Type MED01 in search'], expected: 'Only CASE-QA-002 remains (same as GET /api/incidents?search=MED01)',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await p.search('MED01');
    const want = await listIds(b.user, { search: 'MED01', status: 'All', risk: 'All' });
    assert.deepEqual(want, ['CASE-QA-002']);
    await waitIds(p, want);
    ctx.actual = (await p.rows()).join(', ');
  });

  tc({
    ...base, id: 'WEB-CASES-SEARCH-NONE-001', title: 'A search with no match shows the empty state', tags: ['regression'],
    steps: ['Type a term no case contains'], expected: 'No rows; the empty-state row is shown',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await p.search('zz-no-such-case');
    await p.visible('cases-empty');
    assert.deepEqual(await p.rows(), []);
    ctx.actual = await p.text('cases-empty');
  });

  for (const [option, status] of [['new', 'new'], ['investigating', 'investigating'], ['closed', 'closed']]) {
    tc({
      ...base, id: `WEB-CASES-FILTER-STATUS-${option.toUpperCase()}-001`, title: `Filtering by status "${status}" shows only those cases`, tags: ['regression'],
      steps: ['Open /cases', `Choose status ${status}`], expected: `Rows equal GET /api/incidents?status=${status}; the filter button reads "${status}"`,
    }, async (ctx) => {
      const p = new CasesPage(b.driver);
      await p.open();
      await p.filterStatus(option);
      const want = await listIds(b.user, { status, risk: 'All' });
      assert.deepEqual(want, incidents.filter((c) => c.status === status).map((c) => c.caseId));
      await waitIds(p, want);
      assert.equal(await p.text('cases-status-filter'), status);
      ctx.actual = (await p.rows()).join(', ');
    });
  }

  for (const risk of ['Critical', 'Medium', 'Low']) {
    tc({
      ...base, id: `WEB-CASES-FILTER-RISK-${risk.toUpperCase()}-001`, title: `Filtering by risk "${risk}" shows only those cases`, tags: ['regression'],
      steps: ['Open /cases', `Choose risk ${risk}`], expected: `Rows equal GET /api/incidents?risk=${risk}`,
    }, async (ctx) => {
      const p = new CasesPage(b.driver);
      await p.open();
      await p.filterRisk(risk.toLowerCase());
      const want = await listIds(b.user, { status: 'All', risk });
      assert.deepEqual(want, incidents.filter((c) => riskOf(c.amount) === risk).map((c) => c.caseId));
      await waitIds(p, want);
      ctx.actual = (await p.rows()).join(', ');
    });
  }

  tc({
    ...base, id: 'WEB-CASES-SCOPE-MINE-EMPTY-001', title: '"My cases" is empty for an analyst who opened none', tags: ['regression'],
    steps: ['Open /cases', 'Click My cases'], expected: 'Empty state; seeded cases (opened by nobody) are not listed',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await p.click('cases-scope-mine');
    await p.visible('cases-empty');
    ctx.actual = 'empty';
  });

  tc({
    ...base, id: 'WEB-CASES-REVIEW-001', feature: 'WEB-ALERT-TO-CASE', title: 'Open shows the case page with its suspect', tags: ['regression'],
    steps: ['Open /cases', 'Click Open on CASE-QA-001'], expected: 'URL /cases/CASE-QA-001 naming suspect MULE01',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await p.click('cases-review-CASE-QA-001');
    await p.waitForPath('/cases/CASE-QA-001');
    assert.match(await p.text('case-heading'), /CASE-QA-001/);
    await p.visible('case-evidence-link');
    assert.match(await p.js(() => document.body.innerText), /suspect MULE01/);
    ctx.actual = 'case page for CASE-QA-001, suspect MULE01';
  });

  tc({
    ...base, id: 'WEB-CASES-CREATE-CANCEL-001', title: 'Cancelling the new-case dialog creates nothing', tags: ['regression'],
    steps: ['Open the new-case dialog', 'Fill it in', 'Click Cancel'], expected: 'Dialog closes; GET /api/incidents total is unchanged',
  }, async (ctx) => {
    const before = (await api(b.user, 'GET', '/api/incidents?limit=1')).total;
    const p = new CasesPage(b.driver);
    await p.open();
    await p.openCreate();
    await p.fillCreate({ userId: 'N02', type: 'Cancelled', amount: 10 });
    await p.click('cases-create-cancel');
    await p.gone('cases-create-dialog');
    const after = (await api(b.user, 'GET', '/api/incidents?limit=1')).total;
    assert.equal(after, before);
    ctx.actual = `total stayed ${after}`;
  });

  tc({
    ...base, id: 'WEB-CASES-CREATE-INVALID-001', title: 'Submitting an empty case shows an error and keeps the dialog open', tags: ['regression'],
    steps: ['Open the new-case dialog', 'Click Create Case with every field empty'],
    expected: '"Couldn\'t create the case. Check the details and try again." and nothing stored',
  }, async (ctx) => {
    const before = (await api(b.user, 'GET', '/api/incidents?limit=1')).total;
    const p = new CasesPage(b.driver);
    await p.open();
    await p.openCreate();
    await p.click('cases-create-submit');
    assert.equal(await p.text('cases-create-error'), "Couldn't create the case. Check the details and try again.");
    await p.visible('cases-create-dialog');
    assert.equal((await api(b.user, 'GET', '/api/incidents?limit=1')).total, before);
    ctx.actual = await p.text('cases-create-error');
    await p.click('cases-create-cancel');
  });

  tc({
    ...base, id: 'WEB-CASES-CREATE-001', title: 'Creating a case adds it to the list, attributed to the analyst', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open the new-case dialog', 'Enter suspect N02, type "Web QA case", amount 75000', 'Click Create Case'],
    expected: 'Dialog closes; a new row for N02 with amount ₹75,000, status new, risk High, opened by the analyst',
  }, async (ctx) => {
    const p = new CasesPage(b.driver);
    await p.open();
    await p.openCreate();
    await p.fillCreate({ userId: 'N02', type: 'Web QA case', description: 'Created by the Selenium suite', amount: 75000 });
    await p.click('cases-create-submit');
    await p.gone('cases-create-dialog');
    const mine = (await api(b.user, 'GET', '/api/incidents?mine=true')).cases;
    assert.equal(mine.length, 1);
    const id = mine[0].case_id;
    await p.visible(`cases-row-${id}`);
    const got = {};
    for (const k of ['reporter', 'type', 'amount', 'status', 'risk', 'opened-by']) got[k] = await p.text(`cases-cell-${k}-${id}`);
    assert.deepEqual(got, { reporter: 'N02', type: 'Web QA case', amount: '₹75,000', status: 'new', risk: 'High', 'opened-by': b.user.displayName });
    ctx.actual = `${id}: ${Object.values(got).join(' | ')}`;
  });

  tc({
    ...base, id: 'WEB-CASES-SCOPE-MINE-001', title: '"My cases" lists the case the analyst opened', tags: ['regression'],
    preconditions: 'WEB-CASES-CREATE-001 ran in this browser session', steps: ['Click My cases'],
    expected: 'Exactly the analyst\'s own cases (GET /api/incidents?mine=true)',
  }, async (ctx) => {
    const want = (await api(b.user, 'GET', '/api/incidents?mine=true')).cases.map((c) => c.case_id);
    const p = new CasesPage(b.driver);
    await p.open();
    await p.click('cases-scope-mine');
    await waitIds(p, want);
    ctx.actual = want.join(', ') || '(none)';
    assert.ok(want.length >= 1, 'the analyst has no cases; WEB-CASES-CREATE-001 did not store one');
  });

  tc({
    ...base, id: 'WEB-CASES-XSS-001', title: 'Markup typed into a case is shown as text, never run', tags: ['regression', 'security'],
    steps: ['Create a case whose type is <img src=x onerror="window.__xss=1">', 'View the list'],
    expected: 'The cell shows the literal text; window.__xss stays undefined; no <img> element is created',
  }, async (ctx) => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const p = new CasesPage(b.driver);
    await p.open();
    await p.openCreate();
    await p.fillCreate({ userId: 'N01', type: payload, amount: 1 });
    await p.click('cases-create-submit');
    await p.gone('cases-create-dialog');
    const c = (await api(b.user, 'GET', `/api/incidents?mine=true&search=${encodeURIComponent('onerror')}`)).cases[0];
    assert.ok(c, 'case was not stored');
    assert.equal(await p.text(`cases-cell-type-${c.case_id}`), payload);
    const state = await p.js((id) => ({ xss: window.__xss ?? null, imgs: document.querySelectorAll(`[data-testid="cases-cell-type-${id}"] img`).length }), c.case_id);
    assert.deepEqual(state, { xss: null, imgs: 0 });
    ctx.actual = `rendered as text; window.__xss=${state.xss}; img elements ${state.imgs}`;
  });
});
