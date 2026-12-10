// AI explanation, reports, evidence, settings and analytics.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tc } from '../utils/tc.mjs';
import { useBrowser } from '../utils/browser.mjs';
import { AppPage } from '../pages/AppPages.mjs';
import { freshUser, api, expected } from '../fixtures/index.mjs';

const roles = ['analyst'];
const mule = expected.mule;

describe('explanation, reports, evidence, settings, analytics', function () {
  const b = useBrowser({ user: () => freshUser('pages') });

  // ---------- AI explanation (needs the ML service) ----------
  const ex = { feature: 'WEB-EXPLANATION', module: 'ML analysis', priority: 'P2', roles, requires: ['ml', 'neo4j'], fixtureRef: 'automation/env/seed/data.mjs' };
  tc({
    ...ex, id: 'WEB-EXPLANATION-RISK-001', title: 'The explanation page shows the ML risk for the account', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open /explanation?account=MULE01', 'GET /api/analysis/MULE01'], expected: 'Chip "<risk_level> Risk (<overall_score as %>)" from the API response',
  }, async (ctx) => {
    const a = await api(b.user, 'GET', '/api/analysis/MULE01');
    const p = new AppPage(b.driver);
    await p.go('explanation', '?account=MULE01');
    assert.equal(await p.text('explanation-account-id'), 'MULE01');
    const want = `${a.risk_level || 'Unknown'} Risk (${Math.round((a.overall_score || 0) * 100)}%)`;
    await p.waitText('explanation-risk-chip', want);
    ctx.actual = want;
  });

  tc({
    ...ex, id: 'WEB-EXPLANATION-FEATURES-001', title: 'Each explanation feature is listed with its weight', tags: ['regression'],
    steps: ['Open /explanation?account=MULE01'], expected: 'One row per API explanation, name and "+<importance to 2 dp>"',
  }, async (ctx) => {
    const a = await api(b.user, 'GET', '/api/analysis/MULE01');
    const list = a.explanations ?? [];
    assert.ok(list.length > 0, 'the ML service returned no explanations');
    const p = new AppPage(b.driver);
    await p.go('explanation', '?account=MULE01');
    await p.visible(`explanation-feature-row-${list.length - 1}`);
    assert.equal((await p.ids('explanation-feature-row-')).length, list.length);
    for (const [i, e] of list.entries()) {
      assert.equal(await p.text(`explanation-feature-name-${i}`), e.feature);
      assert.equal(await p.text(`explanation-feature-score-${i}`), `+${e.importance.toFixed(2)}`);
    }
    ctx.actual = list.map((e) => `${e.feature} +${e.importance.toFixed(2)}`).join('; ');
  });

  tc({
    ...ex, id: 'WEB-EXPLANATION-NEIGHBORS-001', title: 'Direct neighbour count reflects the account graph', priority: 'P3', tags: ['regression', 'static-ui', 'known-defect'],
    steps: ['Open /explanation?account=MULE01', 'Read Direct Neighbors'], expected: 'The number of distinct counterparties of MULE01 (11)',
    defect: { where: 'web/src/pages/AIExplanation.tsx', summary: 'Direct Neighbors (24), Suspicious 2-Hop (11) and the subgraph are fixed sample values, not the account graph' },
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('explanation', '?account=MULE01');
    const shown = await p.text('explanation-direct-neighbors');
    ctx.actual = `shows ${shown}; MULE01 has ${mule.senders + mule.receivers} counterparties`;
    assert.equal(shown, String(mule.senders + mule.receivers));
  });

  // ---------- reports ----------
  const rp = { feature: 'WEB-REPORTS', module: 'Reports', priority: 'P2', roles, requires: ['neo4j'], fixtureRef: 'automation/env/seed/data.mjs#expected.mule' };
  const generate = async (id) => {
    const p = new AppPage(b.driver);
    await p.go('reports');
    await p.type('reports-target-id', id);
    await p.click('reports-generate');
    await p.visible('reports-summary');
    return p;
  };
  tc({
    ...rp, id: 'WEB-REPORTS-EMPTY-001', title: 'Before generating, the report is empty and PDF download is disabled', tags: ['regression'],
    steps: ['Open /reports'], expected: '"Enter an ID and click Generate Report."; Download PDF disabled',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('reports');
    assert.equal(await p.text('reports-empty'), 'Enter an ID and click Generate Report.');
    assert.equal(await p.enabled('reports-download-pdf'), false);
    ctx.actual = 'empty, download disabled';
  });

  tc({
    ...rp, id: 'WEB-REPORTS-GENERATE-001', title: 'A report for a mule account summarises its activity', priority: 'P1', tags: ['smoke', 'critical'],
    steps: ['Open /reports', 'Enter MULE01', 'Click Generate Report'],
    expected: `Account MULE01, risk 92/100 High, ${mule.payments} payments, ${mule.senders + mule.receivers} counterparties, total flow ₹ ${(mule.inflow + mule.outflow).toLocaleString('en-US')}`,
  }, async (ctx) => {
    const p = await generate('MULE01');
    await p.waitText('reports-account-id', 'MULE01');
    const got = {
      score: await p.text('reports-risk-score'), level: await p.text('reports-risk-level'), tx: await p.text('reports-total-tx'),
      counterparties: await p.text('reports-unique-counterparties'), flow: await p.text('reports-total-flow'),
    };
    assert.deepEqual(got, { score: '92/100', level: 'High', tx: String(mule.payments), counterparties: String(mule.senders + mule.receivers), flow: `₹ ${(mule.inflow + mule.outflow).toLocaleString('en-US')}` });
    assert.equal(await p.enabled('reports-download-pdf'), true);
    ctx.actual = JSON.stringify(got);
  });

  tc({
    ...rp, id: 'WEB-REPORTS-NOT-MULE-001', title: 'A report for an ordinary account shows low risk', tags: ['regression'],
    steps: ['Generate a report for N01'], expected: 'Risk 15/100 Low; 1 payment',
  }, async (ctx) => {
    const p = await generate('N01');
    await p.waitText('reports-account-id', 'N01');
    assert.equal(await p.text('reports-risk-score'), '15/100');
    assert.equal(await p.text('reports-risk-level'), 'Low');
    assert.equal(await p.text('reports-total-tx'), '1');
    ctx.actual = '15/100 Low, 1 payment';
  });

  tc({
    ...rp, id: 'WEB-REPORTS-GRAPH-001', title: 'The report graph includes the account\'s counterparties', tags: ['regression'],
    steps: ['Generate a report for MULE01', 'Read the report graph'], expected: `${mule.senders + mule.receivers + 1} nodes: MULE01 and each counterparty`,
  }, async (ctx) => {
    const p = await generate('MULE01');
    await p.waitText('reports-account-id', 'MULE01');
    let n = 0;
    await b.driver.wait(async () => { n = await p.js(() => window.__mgCy?.reports?.nodes().length ?? 0); return n === mule.senders + mule.receivers + 1; }, 15_000)
      .catch(() => { throw new Error(`report graph has ${n} nodes`); });
    ctx.actual = `${n} nodes`;
  });

  // ---------- evidence ----------
  const ev = { feature: 'WEB-EVIDENCE', module: 'Evidence', priority: 'P2', roles, fixtureRef: 'generated PNG (1x1 pixel) written to the OS temp dir' };
  const pngFile = () => {
    const f = path.join(os.tmpdir(), `mg-evidence-${process.pid}.png`);
    fs.writeFileSync(f, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    return f;
  };
  const upload = async () => {
    const f = pngFile();
    const p = new AppPage(b.driver);
    await p.go('evidence', '?case=CASE-QA-001');
    await (await p.el('evidence-file-input')).sendKeys(f);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    await b.driver.wait(async () => (await p.attr('evidence-hash', 'value')) === sha, 10_000).catch(() => {});
    return { p, f, sha };
  };

  tc({
    ...ev, id: 'WEB-EVIDENCE-INITIAL-001', title: 'The evidence page starts pending for the case in the address', tags: ['regression'],
    steps: ['Open /evidence?case=CASE-QA-001'], expected: 'Chip "Case: CASE-QA-001", "Pending Verification", file N/A, Verify and Reject disabled',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('evidence', '?case=CASE-QA-001');
    assert.equal(await p.text('evidence-case-chip'), 'Case: CASE-QA-001');
    assert.equal(await p.text('evidence-status'), 'Pending Verification');
    assert.equal(await p.text('evidence-file-name'), 'N/A');
    assert.equal(await p.enabled('evidence-verify-button'), false);
    assert.equal(await p.enabled('evidence-reject-button'), false);
    ctx.actual = 'pending, controls disabled';
  });

  tc({
    ...ev, id: 'WEB-EVIDENCE-HASH-001', title: 'Uploading a file shows its SHA-256, name and size', priority: 'P1', tags: ['smoke', 'critical', 'security'],
    steps: ['Open /evidence', 'Choose a PNG file'], expected: 'The hash field equals the file\'s SHA-256 computed outside the browser; name and size in KB shown',
  }, async (ctx) => {
    const { p, f, sha } = await upload();
    assert.equal(await p.attr('evidence-hash', 'value'), sha);
    assert.equal(await p.text('evidence-file-name'), path.basename(f));
    assert.equal(await p.text('evidence-file-size'), `${(fs.statSync(f).size / 1024).toFixed(2)} KB`);
    await p.visible('evidence-image-preview');
    ctx.actual = `sha256 ${sha.slice(0, 16)}…`;
  });

  tc({
    ...ev, id: 'WEB-EVIDENCE-REJECT-001', title: 'Rejecting evidence marks it as tampered', tags: ['regression'],
    steps: ['Upload a file', 'Click Reject'], expected: '"Tampering Detected"',
  }, async (ctx) => {
    const { p } = await upload();
    await p.click('evidence-reject-button');
    await p.waitText('evidence-status', 'Tampering Detected');
    ctx.actual = 'Tampering Detected';
  });

  tc({
    ...ev, id: 'WEB-EVIDENCE-VERIFY-001', title: 'Verify checks the file against stored evidence before saying it is valid', priority: 'P1',
    tags: ['regression', 'security', 'known-defect'],
    steps: ['Upload a file that was never registered as evidence', 'Click Verify'],
    expected: 'The page asks the API and does not report "Signature Valid" for an unregistered file',
    defect: { where: 'web/src/pages/EvidenceVerification.tsx', summary: 'handleVerify is a mock: after 600 ms it reports "Signature Valid" for any file without calling the API' },
  }, async (ctx) => {
    const { p } = await upload();
    await p.click('evidence-verify-button');
    await b.driver.wait(async () => (await p.text('evidence-status')) !== 'Pending Verification', 5_000).catch(() => {});
    const status = await p.text('evidence-status');
    ctx.actual = `status "${status}" for a file never registered`;
    assert.notEqual(status, 'Signature Valid');
  });

  // ---------- settings and analytics (static UI) ----------
  const st = { feature: 'WEB-SETTINGS', module: 'Settings', priority: 'P3', roles, fixtureRef: null };
  tc({
    ...st, id: 'WEB-SETTINGS-TOGGLE-001', title: 'Settings switches start on and can be switched off', tags: ['regression', 'static-ui'],
    steps: ['Open /settings', 'Click each switch'], expected: 'All three start checked and become unchecked when clicked',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('settings');
    for (const id of ['settings-hybrid-fusion', 'settings-email-alerts', 'settings-auto-assignment']) {
      assert.equal(await (await p.el(id)).isSelected(), true, `${id} initial`);
      await p.js((e) => e.click(), await p.el(id)); // the MUI switch input is transparent; a DOM click toggles it like a user click
      assert.equal(await (await p.el(id)).isSelected(), false, `${id} after click`);
    }
    ctx.actual = 'three switches toggled off';
  });

  tc({
    ...st, id: 'WEB-SETTINGS-SAVE-001', title: 'Saved settings are still applied after a reload', tags: ['regression', 'static-ui', 'known-defect'],
    steps: ['Switch off Email Alerts', 'Click Save', 'Reload /settings'], expected: 'Email Alerts is still off',
    defect: { where: 'web/src/pages/Settings.tsx', summary: 'Save has no handler and the switches are uncontrolled defaults; nothing is stored' },
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('settings');
    await p.js((e) => e.click(), await p.el('settings-email-alerts'));
    await p.click('settings-save');
    await b.driver.navigate().refresh();
    await p.visible('settings-heading');
    const on = await (await p.el('settings-email-alerts')).isSelected();
    ctx.actual = `after reload Email Alerts is ${on ? 'on' : 'off'}`;
    assert.equal(on, false);
  });

  tc({
    feature: 'WEB-ANALYTICS', module: 'Analytics', priority: 'P3', roles, id: 'WEB-ANALYTICS-RENDER-001', title: 'The analytics page renders its charts',
    tags: ['regression', 'static-ui'], steps: ['Open /analytics'], expected: 'Heading shown and at least one chart drawn (svg.recharts-surface)',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('analytics');
    await b.driver.wait(async () => (await p.js(() => document.querySelectorAll('svg.recharts-surface').length)) > 0, 10_000);
    const charts = await p.js(() => document.querySelectorAll('svg.recharts-surface').length);
    ctx.actual = `${charts} charts`;
  });
});
