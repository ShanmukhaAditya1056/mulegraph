// Alerts tab: mule signals the API computes from payments (fast cash-out, pass-through) and filters.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, expected } from '../fixtures/index.mjs';
import { formatRupees, formatCount, formatMinutes, passThroughPercent, relativeTime } from '../utils/format.mjs';

const c = cases({ feature: 'AND-ALERTS', module: 'Alerts', preconditions: 'Signed in as a verified analyst; QA seed loaded' });

/** The row text the app builds for an alert (alert_list_screen.dart _AlertRow). */
function rowText(a) {
  let title, detail;
  if (a.kind === 'fast_cash_out') {
    title = a.medianMinutes == null ? 'Sends money on within an hour' : `Usually sends money on within ${formatMinutes(Number(a.medianMinutes))}`;
    detail = `${formatCount(a.quickPayments)} of ${formatCount(a.paymentsIn)} payments in were passed on within an hour, ${formatRupees(a.amount)} in total.`;
  } else {
    title = `Paid out ${passThroughPercent(Number(a.amount), Number(a.sent))}% of what it collected`;
    detail = `${formatRupees(a.amount)} in from ${a.senders} senders, ${formatRupees(a.sent)} out.`;
  }
  return [a.accountId, ...(a.lastSeen ? [relativeTime(a.lastSeen)] : []), title, detail].join('\n');
}

describe('Android Alerts', function () {
  const s = useApp({ user: () => freshUser('alerts') });
  let alerts = [];
  before(async function () { alerts = await api(s.user, 'GET', '/api/dashboard/alerts'); });
  const open = async () => { await s.app.home(); await s.app.tab('alerts'); await s.app.tap('alerts_view_signals'); await s.app.loaded(['alerts_empty_title', 'alerts_error_title', ...alerts.map((a) => `alert_row_${a.accountId}_${a.kind}`)]); };
  const rows = async () => (await s.app.scan('alert_row_')).map((n) => n.id.replace('alert_row_', ''));
  const key = (a) => `${a.accountId}_${a.kind}`;

  c('AND-ALERTS-ROWS-001', 'Alerts list every signal from the API in its order', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open Alerts', 'GET /api/dashboard/alerts'], expected: 'alert_row_<account>_<kind> for each, same order',
  }, async (ctx) => {
    await open();
    const got = await rows();
    ctx.actual = got.join(', ') || '(none)';
    assert.deepEqual(got, alerts.map(key));
  });

  c('AND-ALERTS-SEED-001', 'The seeded mule MULE01 raises both a fast cash-out and a pass-through alert', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:MULE01',
    steps: ['Open Alerts'], expected: 'alert_row_MULE01_fast_cash_out and alert_row_MULE01_pass_through shown',
  }, async (ctx) => {
    await open();
    const got = await rows();
    ctx.actual = got.join(', ');
    assert.ok(got.includes(`${expected.mule.id}_fast_cash_out`) && got.includes(`${expected.mule.id}_pass_through`));
  });

  c('AND-ALERTS-SUBTITLE-001', 'The subtitle counts the accounts with alerts', {
    priority: 'P3', tags: ['regression', 'known-defect'], steps: ['Open Alerts', 'Read the subtitle'],
    expected: '"<number of distinct accounts> account(s) whose payments look like mule activity, newest first."',
    defect: { where: 'mobile/lib/screens/alert_list_screen.dart (subtitle)', summary: 'counts alerts, not accounts: one account with two kinds of alert is reported as "2 accounts"' },
  }, async (ctx) => {
    await open();
    await s.app.toTop();
    const n = new Set(alerts.map((a) => a.accountId)).size;
    ctx.actual = await s.app.textShown(`${n} account`);
    assert.equal(ctx.actual, `${n} account${n === 1 ? '' : 's'} whose payments look like mule activity, newest first.`);
  });

  for (const [n, kind, chip] of [[1, 'fast_cash_out', 'alerts_filter_fast_cash_out'], [2, 'pass_through', 'alerts_filter_pass_through']]) {
    c(`AND-ALERTS-FILTER-00${n}`, `The ${kind.replace(/_/g, '-')} filter shows only that kind`, {
      priority: 'P2', steps: [`Tap ${chip}`], expected: `Only alert_row_*_${kind} rows; the chip is selected`,
    }, async (ctx) => {
      await open();
      await s.app.tap(chip);
      const got = await rows();
      ctx.actual = `${got.join(', ')}; selected=${await s.app.attr(chip, 'selected')}`;
      assert.deepEqual(got, alerts.filter((a) => a.kind === kind).map(key));
      assert.equal(await s.app.attr(chip, 'selected'), 'true');
      await s.app.toTop();
      await s.app.tap('alerts_filter_all');
    });
  }

  c('AND-ALERTS-FILTER-ALL-001', '"All" shows every kind again after filtering', {
    priority: 'P3', steps: ['Tap Pass-through', 'Tap All'], expected: 'Every API alert listed',
  }, async (ctx) => {
    await open();
    await s.app.tap('alerts_filter_pass_through');
    await s.app.tap('alerts_filter_all');
    const got = await rows();
    ctx.actual = got.join(', ');
    assert.deepEqual(got, alerts.map(key));
  });

  for (const kind of ['fast_cash_out', 'pass_through']) {
    c(`AND-ALERTS-TEXT-${kind === 'fast_cash_out' ? 'FAST' : 'PASS'}-001`, `A ${kind.replace(/_/g, '-')} alert explains the signal with the API figures`, {
      priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Open Alerts', 'Read the row', 'Compare with the API alert'],
      expected: 'account, time, headline and detail as the app formats them (alert_list_screen.dart)',
    }, async (ctx) => {
      const a = alerts.find((x) => x.kind === kind);
      assert.ok(a, `the API returned no ${kind} alert`);
      await open();
      await s.app.scrollTo(`alert_row_${key(a)}`);
      ctx.actual = (await s.app.desc(`alert_row_${key(a)}`)).replace(/\n/g, ' / ');
      assert.equal(ctx.actual, rowText(a).replace(/\n/g, ' / '));
    });
  }

  c('AND-ALERTS-OPEN-001', 'Tapping an alert opens the account', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Tap the first alert'], expected: 'account_investigation_title = its account',
  }, async (ctx) => {
    const a = alerts[0];
    assert.ok(a, 'no alerts');
    await open();
    await s.app.tap(`alert_row_${key(a)}`);
    ctx.actual = await s.app.waitDesc('account_investigation_title', a.accountId);
    await s.app.back();
    assert.equal(ctx.actual, a.accountId);
  });
});
