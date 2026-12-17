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
    ...ex, id: 'WEB-EXPLANATION-NEIGHBORS-001', title: 'Direct neighbour count reflects the account graph', priority: 'P3', tags: ['regression'],
    steps: ['Open /explanation?account=MULE01', 'Read the neighbour count'], expected: 'The number of distinct counterparties of MULE01 (11)',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('explanation', '?account=MULE01');
    await p.waitText('explanation-direct-neighbors', String(mule.senders + mule.receivers));
    const shown = await p.text('explanation-direct-neighbors');
    ctx.actual = `shows ${shown}; MULE01 has ${mule.senders + mule.receivers} counterparties`;
    assert.equal(shown, String(mule.senders + mule.receivers));
  });

  // ---------- reports ----------
  const rp = { feature: 'WEB-REPORTS', module: 'Reports', priority: 'P2', roles, requires: ['neo4j'], fixtureRef: 'automation/env/seed/data.mjs#expected.mule' };
  const shownRisk = (risk) => ({ score: `${risk.score}/100`, level: risk.tier[0].toUpperCase() + risk.tier.slice(1) });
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
    steps: ['Open /reports'], expected: '"Enter an ID and click Generate Report."; Print / save as PDF disabled',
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
    expected: `Account MULE01, score and tier from GET /api/accounts/MULE01, ${mule.payments} payments, ${mule.senders + mule.receivers} counterparties, total flow ₹ ${(mule.inflow + mule.outflow).toLocaleString('en-US')}`,
  }, async (ctx) => {
    const { risk } = await api(b.user, 'GET', '/api/accounts/MULE01');
    const p = await generate('MULE01');
    await p.waitText('reports-account-id', 'MULE01');
    const got = {
      score: await p.text('reports-risk-score'), level: await p.text('reports-risk-level'), tx: await p.text('reports-total-tx'),
      counterparties: await p.text('reports-unique-counterparties'), flow: await p.text('reports-total-flow'),
    };
    assert.deepEqual(got, { ...shownRisk(risk), tx: String(mule.payments), counterparties: String(mule.senders + mule.receivers), flow: `₹ ${(mule.inflow + mule.outflow).toLocaleString('en-US')}` });
    assert.equal(await p.enabled('reports-download-pdf'), true);
    ctx.actual = JSON.stringify(got);
  });

  tc({
    ...rp, id: 'WEB-REPORTS-NOT-MULE-001', title: 'A report for an ordinary account shows low risk', tags: ['regression'],
    steps: ['Generate a report for N01'], expected: 'Score from GET /api/accounts/N01, Low; 1 payment',
  }, async (ctx) => {
    const { risk } = await api(b.user, 'GET', '/api/accounts/N01');
    const p = await generate('N01');
    await p.waitText('reports-account-id', 'N01');
    assert.equal(await p.text('reports-risk-score'), shownRisk(risk).score);
    assert.equal(await p.text('reports-risk-level'), 'Low');
    assert.equal(await p.text('reports-total-tx'), '1');
    ctx.actual = `${risk.score}/100 Low, 1 payment`;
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
    steps: ['Open /evidence?case=CASE-QA-001'], expected: 'Chip "Case: CASE-QA-001", "Not checked yet", file N/A, Check file disabled',
  }, async (ctx) => {
    const p = new AppPage(b.driver);
    await p.go('evidence', '?case=CASE-QA-001');
    assert.equal(await p.text('evidence-case-chip'), 'Case: CASE-QA-001');
    assert.equal(await p.text('evidence-status'), 'Not checked yet');
    assert.equal(await p.text('evidence-file-name'), 'N/A');
    assert.equal(await p.enabled('evidence-verify-button'), false);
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
    ...ev, id: 'WEB-EVIDENCE-MATCH-001', title: 'A file registered as evidence is reported as a match', priority: 'P1', tags: ['regression', 'security'],
    steps: ['Register the file\'s SHA-256 with POST /api/evidence', 'Upload the same file', 'Click Check file'], expected: '"Match"',
  }, async (ctx) => {
    const f = pngFile();
    fs.appendFileSync(f, 'registered'); // a different file from the one the no-match case uses
    const sha = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const { id } = (await api(b.user, 'GET', '/api/incidents')).cases.find((i) => i.case_id === 'CASE-QA-001');
    await api(b.user, 'POST', '/api/evidence', { incident_id: id, file_url: 'qa:registered.png', file_type: 'image/png', sha256_hash: sha });
    const p = new AppPage(b.driver);
    await p.go('evidence');
    await (await p.el('evidence-file-input')).sendKeys(f);
    await b.driver.wait(() => p.enabled('evidence-verify-button'), 10_000);
    await p.click('evidence-verify-button');
    await p.waitText('evidence-status', 'Match');
    ctx.actual = 'Match';
  });

  tc({
    ...ev, id: 'WEB-EVIDENCE-VERIFY-001', title: 'A file that was never registered is reported as no match', priority: 'P1', tags: ['regression', 'security'],
    steps: ['Upload a file that was never registered as evidence', 'Click Check file'], expected: '"No match"',
  }, async (ctx) => {
    const { p } = await upload();
    await p.click('evidence-verify-button');
    await p.waitText('evidence-status', 'No match');
    ctx.actual = 'No match';
  });

  // ---------- settings and analytics (static UI) ----------
  const st = { feature: 'WEB-SETTINGS', module: 'Settings', priority: 'P3', roles, fixtureRef: null };
  tc({
    ...st, id: 'WEB-SETTINGS-PROFILE-001', title: 'Settings shows the signed-in account from the API', tags: ['regression'],
    steps: ['Open /settings', 'GET /api/me'], expected: 'Name, email and organisation equal the API response; role Investigator',
  }, async (ctx) => {
    const me = await api(b.user, 'GET', '/api/me');
    const p = new AppPage(b.driver);
    await p.go('settings');
    await p.waitText('settings-email', me.email);
    assert.equal(await p.text('settings-name'), me.name);
    assert.equal(await p.text('settings-role'), 'Investigator');
    assert.equal(await p.text('settings-org'), me.orgName);
    ctx.actual = 'name, email, role and organisation match';
  });

  tc({
    feature: 'WEB-ANALYTICS', module: 'Analytics', priority: 'P2', roles, requires: ['ml'], id: 'WEB-ANALYTICS-RENDER-001', title: 'The analytics page shows the live model\'s stored test results',
    tags: ['regression'], steps: ['Open /analytics', 'GET /api/model/metrics'], expected: 'Model name, precision and recall from the API, the synthetic-data note, and one chart',
  }, async (ctx) => {
    const m = await api(b.user, 'GET', '/api/model/metrics');
    const p = new AppPage(b.driver);
    await p.go('analytics');
    await p.waitText('analytics-model', m.model);
    assert.equal(await p.text('analytics-precision'), `${(m.test_metrics.Precision * 100).toFixed(1)}%`);
    assert.equal(await p.text('analytics-recall'), `${(m.test_metrics.Recall * 100).toFixed(1)}%`);
    await p.visible('analytics-synthetic-note');
    await b.driver.wait(async () => (await p.js(() => document.querySelectorAll('svg.recharts-surface').length)) > 0, 10_000);
    ctx.actual = `${m.model}, precision ${m.test_metrics.Precision}, recall ${m.test_metrics.Recall}`;
  });
});
