// Cases: my/all lists, case details, and opening a case (validation, saving, where it shows up).
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, incidents } from '../fixtures/index.mjs';
import { formatRupees, dateTimeLabel, relativeTime } from '../utils/format.mjs';

const cs = cases({ feature: 'AND-CASES', module: 'Cases', preconditions: 'Signed in as a new verified analyst; QA seed loaded' });
const rp = cases({ feature: 'AND-REPORT-INCIDENT', module: 'Open a case', preconditions: 'Signed in as a new verified analyst; QA seed loaded' });
const sh = cases({ feature: 'AND-SHARED-RECORD', module: 'Shared records', preconditions: 'Signed in as a new verified analyst' });
const D = 'case_details_';

/** The row text the app builds (cases_screen.dart _CaseRow). */
const rowText = (k, showOwner) => [
  k.case_id, k.status ?? 'Open', ...(k.created_at ? [relativeTime(k.created_at)] : []),
  `${k.incident_type ?? 'Case'}, ${formatRupees(k.reported_amount)}`,
  [`Suspect ${k.user_id ?? 'not recorded'}`, ...(showOwner ? [k.created_by_name == null ? 'unassigned' : `opened by ${k.created_by_name}`] : [])].join(', '),
].join('\n');

describe('Android cases', function () {
  const s = useApp({ user: () => freshUser('cases') });
  const created = {};

  const openCases = async () => {
    await s.app.home();
    await s.app.tap('dashboard_cases_card');
    await s.app.loaded(['cases_empty_title', 'cases_error_title', 'cases_sign_in_needed_title', ...[...incidents.map((i) => i.caseId), created.id].filter(Boolean).map((id) => `case_row_${id}`)]);
  };
  const scope = async (which) => {
    await s.app.toTop();
    await s.app.tap(`cases_scope_${which}`);
    await new Promise((r) => setTimeout(r, 500));
    await s.app.loaded(['cases_empty_title', 'cases_error_title', ...[...incidents.map((i) => i.caseId), created.id].filter(Boolean).map((id) => `case_row_${id}`)]);
  };
  const rows = async () => (await s.app.scan('case_row_')).map((n) => n.id.replace('case_row_', ''));
  const openForm = async () => { await s.app.home(); await s.app.tap('fab_open_case'); await s.app.wait('report_suspect'); };
  const fieldError = async (msg) => s.app.textShown(msg, 5000);

  cs('AND-CASES-MINE-DEFAULT-001', 'Cases opens on "My cases"; a new analyst has none and is offered to open one', {
    priority: 'P1', tags: ['smoke'], steps: ['Tap the cases card on Home'],
    expected: 'cases_scope_mine selected; empty title "You haven\'t opened any cases"; action "Open a case"',
  }, async (ctx) => {
    await openCases();
    const sel = await s.app.attr('cases_scope_mine', 'selected');
    const title = await s.app.desc('cases_empty_title'), action = await s.app.desc('cases_empty_action');
    ctx.actual = `mine selected=${sel}; ${title}; action ${action}`;
    assert.equal(sel, 'true');
    assert.equal(title, "You haven't opened any cases");
    assert.equal(action, 'Open a case');
  });

  cs('AND-CASES-MINE-SUBTITLE-001', 'The subtitle counts the analyst\'s own cases', {
    priority: 'P3', steps: ['Open Cases (My cases)'], expected: '"0 opened by you"',
  }, async (ctx) => {
    await openCases();
    ctx.actual = await s.app.textShown('0 opened by you', 5000);
    assert.equal(ctx.actual, '0 opened by you');
  });

  cs('AND-CASES-EMPTY-ACTION-001', 'The empty state\'s "Open a case" opens the form', {
    priority: 'P2', steps: ['Open Cases', 'Tap cases_empty_action'], expected: 'report_title shown',
  }, async (ctx) => {
    await openCases();
    await s.app.tap('cases_empty_action');
    ctx.actual = await s.app.desc('report_title');
    await s.app.hideKeyboard();
    await s.app.back();
    assert.equal(ctx.actual, 'Open a case');
  });

  cs('AND-CASES-ALL-001', '"All cases" lists the API\'s cases with owners', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open Cases', 'Tap All cases', 'GET /api/incidents?limit=50'],
    expected: 'Same case ids in the same order; subtitle "<total> in total"',
  }, async (ctx) => {
    const page = await api(s.user, 'GET', '/api/incidents?limit=50');
    await openCases();
    await scope('all');
    const got = await rows();
    await s.app.toTop();
    const sub = await s.app.textShown(`${page.total} in total`, 5000);
    ctx.actual = `${got.join(', ')} | ${sub}`;
    assert.deepEqual(got, page.cases.map((k) => k.case_id));
    assert.equal(sub, `${page.total} in total`);
  });

  for (const inc of incidents) {
    cs(`AND-CASES-ROW-${inc.caseId.slice(-3)}-001`, `${inc.caseId}: its row shows status, type, amount, suspect and owner`, {
      priority: 'P3', fixtureRef: `seed:${inc.caseId}`, steps: ['Open Cases', 'Tap All cases', `Read case_row_${inc.caseId}`],
      expected: `"${inc.caseId}\\n${inc.status}\\n<when>\\n${inc.type}, ${formatRupees(inc.amount)}\\nSuspect ${inc.suspect}, unassigned"`,
    }, async (ctx) => {
      const k = await api(s.user, 'GET', `/api/incidents/${inc.caseId}`);
      await openCases();
      await scope('all');
      await s.app.scrollTo(`case_row_${inc.caseId}`);
      ctx.actual = (await s.app.desc(`case_row_${inc.caseId}`)).replace(/\n/g, ' / ');
      assert.equal(ctx.actual, rowText(k, true).replace(/\n/g, ' / '));
    });

    cs(`AND-CASES-DETAIL-${inc.caseId.slice(-3)}-001`, `${inc.caseId}: case details show every recorded fact`, {
      priority: inc.caseId.endsWith('001') ? 'P1' : 'P2', tags: inc.caseId.endsWith('001') ? ['regression', 'critical'] : ['regression'],
      fixtureRef: `seed:${inc.caseId}`, steps: ['Open Cases', 'Tap All cases', `Tap case_row_${inc.caseId}`],
      expected: `Status ${inc.status}; suspect ${inc.suspect}; ${inc.type}; ${formatRupees(inc.amount)}; opened by Unassigned; details "${inc.description}"; subtitle "Opened <created_at>"`,
    }, async (ctx) => {
      const k = await api(s.user, 'GET', `/api/incidents/${inc.caseId}`);
      await openCases();
      await scope('all');
      await s.app.tap(`case_row_${inc.caseId}`);
      await s.app.wait(`${D}status`);
      const snap = await s.app.snap();
      const i = snap.nodes.findIndex((n) => n.id === `${D}title`);
      const got = {
        title: snap.get(`${D}title`)?.label, subtitle: snap.nodes.slice(i + 1).find((n) => n.desc)?.desc,
        status: snap.get(`${D}status`)?.label, suspect: snap.get(`${D}suspect`)?.label, type: snap.get(`${D}type`)?.label,
        amount: snap.get(`${D}amount`)?.label, openedBy: snap.get(`${D}opened_by`)?.label,
      };
      got.details = await s.app.desc(`${D}details`).catch(() => (s.app.scrollTo(`${D}details`).then((n) => n.label)));
      ctx.actual = Object.values(got).join(' / ');
      await s.app.back();
      assert.deepEqual(got, {
        title: inc.caseId, subtitle: `Opened ${dateTimeLabel(k.created_at)}`, status: inc.status, suspect: inc.suspect, type: inc.type,
        amount: formatRupees(inc.amount), openedBy: 'Unassigned', details: inc.description,
      });
    });

    cs(`AND-CASES-INVESTIGATE-${inc.caseId.slice(-3)}-001`, `${inc.caseId}: "Investigate the suspect account" opens ${inc.suspect}`, {
      priority: 'P2', fixtureRef: `seed:${inc.caseId}`, steps: [`Open ${inc.caseId}`, `Tap ${D}investigate`], expected: `account_investigation_title = ${inc.suspect}`,
    }, async (ctx) => {
      await openCases();
      await scope('all');
      await s.app.tap(`case_row_${inc.caseId}`);
      await s.app.tap(`${D}investigate`);
      ctx.actual = await s.app.waitDesc('account_investigation_title', inc.suspect);
      await s.app.back(); await s.app.back();
      assert.equal(ctx.actual, inc.suspect);
    });
  }

  // ---------- opening a case ----------
  rp('AND-REPORT-FORM-001', 'The form starts empty with "Money mule" selected', {
    priority: 'P2', steps: ['Tap Open a case on Home'], expected: 'Empty suspect and amount; report_type_money_mule selected',
  }, async (ctx) => {
    await openForm();
    const snap = await s.app.snap();
    const sel = ['money_mule', 'upi_fraud', 'phishing', 'identity_theft', 'other'].filter((t) => snap.get(`report_type_${t}`)?.selected);
    ctx.actual = `suspect="${snap.get('report_suspect')?.text}" amount="${snap.get('report_amount')?.text}" selected=${sel}`;
    await s.app.hideKeyboard(); await s.app.back();
    assert.deepEqual(sel, ['money_mule']);
  });

  rp('AND-REPORT-REQUIRED-001', 'Submitting an empty form asks for the suspect and the amount and saves nothing', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open the form', 'Tap Open case'],
    expected: '"Enter the account or UPI ID." and "Enter the amount in rupees."; still on the form',
  }, async (ctx) => {
    await openForm();
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    const a = await fieldError('Enter the account or UPI ID.'), b = await fieldError('Enter the amount in rupees.');
    ctx.actual = `${a} | ${b}`;
    const still = await s.app.exists('report_title');
    await s.app.back();
    assert.equal(a, 'Enter the account or UPI ID.');
    assert.equal(b, 'Enter the amount in rupees.');
    assert.ok(still);
  });

  rp('AND-REPORT-SUSPECT-SPACES-001', 'A suspect of only spaces is rejected', {
    priority: 'P3', steps: ['Type spaces as suspect, 100 as amount', 'Tap Open case'], expected: '"Enter the account or UPI ID."',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_suspect', '   ');
    await s.app.type('report_amount', '100');
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    ctx.actual = await fieldError('Enter the account or UPI ID.');
    await s.app.back();
    assert.equal(ctx.actual, 'Enter the account or UPI ID.');
  });

  rp('AND-REPORT-AMOUNT-ZERO-001', 'An amount of zero is rejected', {
    priority: 'P2', steps: ['Type MULE01 and 0', 'Tap Open case'], expected: '"The amount must be more than zero."',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_suspect', 'MULE01');
    await s.app.type('report_amount', '0');
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    ctx.actual = await fieldError('The amount must be more than zero.');
    await s.app.back();
    assert.equal(ctx.actual, 'The amount must be more than zero.');
  });

  rp('AND-REPORT-AMOUNT-FILTER-001', 'The amount field accepts only digits, commas and a point', {
    priority: 'P3', steps: ['Type "12a,5-00.5x" in the amount'], expected: 'The field holds "12,500.5"',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_amount', '12a,5-00.5x');
    ctx.actual = (await s.app.snap()).get('report_amount')?.text;
    await s.app.hideKeyboard(); await s.app.back();
    assert.equal(ctx.actual, '12,500.5');
  });

  rp('AND-REPORT-AMOUNT-INVALID-001', 'An amount that is not a number is rejected', {
    priority: 'P3', steps: ['Type MULE01 and "1.2.3"', 'Tap Open case'], expected: '"Enter the amount in rupees."',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_suspect', 'MULE01');
    await s.app.type('report_amount', '1.2.3');
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    ctx.actual = await fieldError('Enter the amount in rupees.');
    await s.app.back();
    assert.equal(ctx.actual, 'Enter the amount in rupees.');
  });

  rp('AND-REPORT-TYPES-001', 'Each "What happened" choice can be selected, one at a time', {
    priority: 'P3', steps: ['Tap each type chip in turn'], expected: 'Only the tapped chip is selected each time',
  }, async (ctx) => {
    await openForm();
    await s.app.hideKeyboard();
    const types = ['upi_fraud', 'phishing', 'identity_theft', 'other', 'money_mule'];
    const seen = [];
    for (const t of types) {
      await s.app.tap(`report_type_${t}`);
      const snap = await s.app.snap();
      seen.push(types.filter((x) => snap.get(`report_type_${x}`)?.selected).join('+'));
    }
    ctx.actual = seen.join(', ');
    await s.app.back();
    assert.deepEqual(seen, types);
  });

  rp('AND-REPORT-CREATE-001', 'Opening a case by UPI ID saves it against the account and shows it', {
    priority: 'P1', tags: ['smoke', 'critical'], fixtureRef: 'seed:MULE01',
    steps: ['Open the form', 'Suspect mule01@okaxis, UPI fraud, amount 12,500, details', 'Tap Open case'],
    expected: 'Case details: status Open, suspect MULE01 (resolved from the UPI ID), UPI fraud, ₹12.5 K, opened by the analyst, the details text',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_suspect', 'mule01@okaxis');
    await s.app.hideKeyboard();
    await s.app.tap('report_type_upi_fraud');
    await s.app.type('report_amount', '12,500');
    await s.app.type('report_details', 'Appium QA case');
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    const title = await s.app.waitDesc(`${D}title`, /^CASE-/);
    created.id = title;
    await s.app.wait(`${D}status`);
    const snap = await s.app.snap();
    const got = {
      status: snap.get(`${D}status`)?.label, suspect: snap.get(`${D}suspect`)?.label, type: snap.get(`${D}type`)?.label,
      amount: snap.get(`${D}amount`)?.label, openedBy: snap.get(`${D}opened_by`)?.label,
      details: (await s.app.scrollTo(`${D}details`)).label,
    };
    ctx.actual = `${title}: ${Object.values(got).join(' / ')}`;
    assert.deepEqual(got, { status: 'Open', suspect: 'MULE01', type: 'UPI fraud', amount: formatRupees(12500), openedBy: s.user.displayName ?? 'QA And cases', details: 'Appium QA case' });
  });

  rp('AND-REPORT-UNKNOWN-SUSPECT-001', 'A suspect unknown to the payments data is kept as typed', {
    priority: 'P2', steps: ['Suspect "unknown.qa@okaxis", amount 500', 'Tap Open case'], expected: 'Case details suspect = unknown.qa@okaxis',
  }, async (ctx) => {
    await openForm();
    await s.app.type('report_suspect', 'unknown.qa@okaxis');
    await s.app.type('report_amount', '500');
    await s.app.hideKeyboard();
    await s.app.tap('report_open_case');
    await s.app.waitDesc(`${D}title`, /^CASE-/);
    ctx.actual = await s.app.desc(`${D}suspect`);
    created.unknown = await s.app.desc(`${D}title`);
    await s.app.back();
    assert.equal(ctx.actual, 'unknown.qa@okaxis');
  });

  cs('AND-CASES-MINE-AFTER-001', 'Cases the analyst opened are listed under "My cases", newest first', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open two cases', 'Open Cases (My cases)'], expected: 'Exactly the two new cases, newest first; "2 opened by you"',
  }, async (ctx) => {
    assert.ok(created.id && created.unknown, 'the cases were not created by the earlier cases');
    await openCases();
    await scope('mine');
    const got = await rows();
    await s.app.toTop();
    const sub = await s.app.textShown('2 opened by you', 5000);
    ctx.actual = `${got.join(', ')} | ${sub}`;
    assert.deepEqual(got, [created.unknown, created.id]);
    assert.equal(sub, '2 opened by you');
  });

  cs('AND-CASES-HOME-COUNT-001', 'Home counts the analyst\'s open cases', {
    priority: 'P2', steps: ['Open two cases', 'Open Home'], expected: '"You have 2 open cases"',
  }, async (ctx) => {
    await s.app.home();
    await s.app.toTop();
    await s.app.scrollTo('dashboard_cases_count');
    ctx.actual = await s.app.waitDesc('dashboard_cases_count', 'You have 2 open cases', 10_000);
    assert.equal(ctx.actual, 'You have 2 open cases');
  });

  sh('AND-SHARED-CASE-API-001', 'A case opened on the phone is stored on the server under the analyst', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open a case on the phone', 'GET /api/incidents/<id> as the same analyst'],
    expected: 'The stored case has the suspect, type, amount and details entered, and the analyst as creator',
  }, async (ctx) => {
    assert.ok(created.id, 'the case was not created by AND-REPORT-CREATE-001');
    const k = await api(s.user, 'GET', `/api/incidents/${created.id}`);
    ctx.actual = `${k.case_id}: ${k.user_id}, ${k.incident_type}, ${k.reported_amount}, "${k.description}", by ${k.created_by_name}`;
    assert.equal(k.user_id, 'MULE01');
    assert.equal(k.incident_type, 'UPI fraud');
    assert.equal(Number(k.reported_amount), 12500);
    assert.equal(k.description, 'Appium QA case');
    assert.ok(k.created_by != null, 'created_by is empty');
  });

  sh('AND-SHARED-CASE-OTHER-USER-001', 'Another analyst sees the case under "All cases" but not under their "My cases"', {
    priority: 'P2', steps: ['Open a case on the phone', 'GET /api/incidents and ?mine=true as a second analyst'],
    expected: 'Listed in all cases; absent from the second analyst\'s own cases',
  }, async (ctx) => {
    assert.ok(created.id, 'the case was not created by AND-REPORT-CREATE-001');
    const other = await freshUser('cases2');
    const all = (await api(other, 'GET', '/api/incidents?limit=50')).cases.map((k) => k.case_id);
    const mine = (await api(other, 'GET', '/api/incidents?limit=50&mine=true')).cases.map((k) => k.case_id);
    ctx.actual = `all has it: ${all.includes(created.id)}; mine has it: ${mine.includes(created.id)}`;
    assert.ok(all.includes(created.id));
    assert.ok(!mine.includes(created.id));
  });
});
