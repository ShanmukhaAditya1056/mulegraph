// What an account screen links to: open a case, the money network, the timeline, share, and the
// counterparties and payments that open other accounts.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, transactions } from '../fixtures/index.mjs';
import { formatRupees, formatCount, formatMinutes, dateTimeLabel, longDate, clockTime, tz } from '../utils/format.mjs';

const P = 'account_investigation_';
const inv = cases({ feature: 'AND-INVESTIGATION', module: 'Account investigation', preconditions: 'Signed in as a verified analyst; QA seed loaded' });
const net = cases({ feature: 'AND-NETWORK', module: 'Money network', preconditions: 'Signed in as a verified analyst; QA seed loaded' });
const tl = cases({ feature: 'AND-TIMELINE', module: 'Account timeline', preconditions: 'Signed in as a verified analyst; QA seed loaded' });

const distinct = (id, side) => new Set(transactions.filter((t) => (side === 'in' ? t.receiver === id : t.sender === id)).map((t) => (side === 'in' ? t.sender : t.receiver))).size;

/** Port of _Stats.of in account_timeline_screen.dart over the API rows (newest first). */
function timelineStats(rows, id) {
  let incoming = 0, outgoing = 0, received = 0, sent = 0, nextOut = null;
  const holds = [], byHour = new Map();
  const hourKey = (iso) => `${longDate(iso)}|${clockTime(iso).slice(0, 2)}`; // local hour, as DateTime(y, m, d, h) in Dart
  for (const t of rows) {
    const time = new Date(t.timestamp).getTime();
    if (t.receiver_id === id) {
      incoming++; received += Number(t.amount);
      if (nextOut !== null) { const m = (nextOut - time) / 60000; if (m >= 0 && m <= 60) holds.push(m); }
    } else { outgoing++; sent += Number(t.amount); nextOut = time; }
    const k = hourKey(t.timestamp);
    const cur = byHour.get(k) ?? { n: 0, first: t.timestamp };
    byHour.set(k, { n: cur.n + 1, first: cur.first });
  }
  holds.sort((a, b) => a - b);
  let peak = null;
  for (const [k, v] of byHour) if (!peak || v.n > peak.n) peak = { k, ...v };
  const median = holds.length ? (holds.length % 2 ? holds[(holds.length - 1) / 2] : (holds[holds.length / 2 - 1] + holds[holds.length / 2]) / 2) : null;
  return { incoming, outgoing, received, sent, holds, median, peak };
}
/** The local start of the hour an instant falls in, as the app labels it ("d Mon yyyy, HH:00"). */
const hourLabel = (iso) => `${longDate(iso)}, ${clockTime(iso).slice(0, 2)}:00`;

describe('Android account links', function () {
  const s = useApp({ user: () => freshUser('links') });

  inv('AND-INV-OPEN-CASE-001', '"Open a case" on an account starts a case with that account as the suspect', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:MULE01',
    steps: ['Open MULE01', `Tap ${P}open_case`], expected: 'report_title "Open a case"; report_suspect = MULE01',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await s.app.tap(`${P}open_case`);
    const suspect = await s.app.desc('report_suspect');
    ctx.actual = `${await s.app.desc('report_title')}; suspect=${suspect}`;
    await s.app.hideKeyboard();
    await s.app.back();
    assert.equal(suspect, 'MULE01');
  });

  inv('AND-INV-NETWORK-LINK-001', '"Network" opens the money network of the account', {
    priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Open MULE01', `Tap ${P}network`], expected: 'account_network_title "Money network"',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await s.app.tap(`${P}network`);
    ctx.actual = await s.app.desc('account_network_title');
    await s.app.back();
    assert.equal(ctx.actual, 'Money network');
  });

  inv('AND-INV-TIMELINE-LINK-001', '"Timeline" opens the account\'s timeline', {
    priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Open MULE01', `Tap ${P}timeline`], expected: 'account_timeline_title "Timeline"',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await s.app.tap(`${P}timeline`);
    ctx.actual = await s.app.desc('account_timeline_title');
    await s.app.back();
    assert.equal(ctx.actual, 'Timeline');
  });

  inv('AND-INV-SHARE-001', '"Share report" opens the Android share sheet', {
    priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Open MULE01', `Tap ${P}share_report`, 'Close the share sheet'],
    expected: 'The system share sheet comes up over the app; back returns to the account',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await s.app.tap(`${P}share_report`);
    let pkg = null;
    for (let i = 0; i < 20; i++) { pkg = await s.driver.getCurrentPackage(); if (pkg !== 'com.mulegraph.app') break; await new Promise((r) => setTimeout(r, 300)); }
    ctx.actual = `foreground package: ${pkg}`;
    await s.app.back();
    await s.app.toTop(); // tapping Share scrolled the title off screen
    await s.app.wait(`${P}title`);
    assert.notEqual(pkg, 'com.mulegraph.app');
  });

  inv('AND-INV-PAYER-OPEN-001', 'Tapping a payer opens that account', {
    priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Open MULE01', `Tap ${P}payer_V10`], expected: 'account_investigation_title = V10',
  }, async (ctx) => {
    await s.app.openAccount('MULE01');
    await s.app.tap(`${P}payer_V10`);
    ctx.actual = await s.app.waitDesc(`${P}title`, 'V10');
    await s.app.back();
    assert.equal(ctx.actual, 'V10');
  });

  inv('AND-INV-PAYMENT-OPEN-001', 'Tapping a latest payment opens the other account', {
    priority: 'P3', fixtureRef: 'seed:MED01', steps: ['Open MED01', `Tap ${P}payment_row_TXN-QA-0027`], expected: 'account_investigation_title = SHOP01',
  }, async (ctx) => {
    await s.app.openAccount('MED01');
    await s.app.tap(`${P}payment_row_TXN-QA-0027`);
    ctx.actual = await s.app.waitDesc(`${P}title`, 'SHOP01');
    await s.app.back();
    assert.equal(ctx.actual, 'SHOP01');
  });

  inv('AND-INV-SECTION-PLURAL-001', 'A section with one counterparty says "1 account"', {
    priority: 'P3', tags: ['regression', 'known-defect'], fixtureRef: 'seed:MED01',
    defect: { where: 'mobile/lib/screens/account_investigation_screen.dart (MgSectionTitle)', summary: 'section subtitles always say "accounts": "1 accounts, largest first"' },
    steps: ['Open MED01 (pays one account)', 'Read the "Who it paid" subtitle'], expected: '"1 account, largest first"',
  }, async (ctx) => {
    await s.app.openAccount('MED01');
    await s.app.scrollTo(`${P}payee_SHOP01`);
    ctx.actual = await s.app.textShown('1 account', 3000);
    assert.equal(ctx.actual, '1 account, largest first');
  });

  // ---------- money network ----------
  for (const id of ['MULE01', 'MED01', 'N01']) {
    const payers = distinct(id, 'in'), payees = distinct(id, 'out');
    const edgesIn = transactions.filter((t) => t.receiver === id).length, edgesOut = transactions.filter((t) => t.sender === id).length;
    const split = edgesIn !== payers || edgesOut !== payees;
    const defect = split ? { defect: { where: 'mobile/lib/screens/account_network_screen.dart (_load)', summary: 'payments to the same account are not added up: each payment is drawn and counted as a separate payer or payee' } } : {};
    const tags = split ? ['regression', 'known-defect'] : ['regression'];

    net(`AND-NET-${id}-CAPTION-001`, `${id}: the network caption counts payers and payees`, {
      priority: id === 'MULE01' ? 'P1' : 'P2', tags, fixtureRef: `seed:${id}`, ...defect,
      steps: [`Open ${id}`, 'Tap Network', 'Read account_network_caption'],
      expected: `"Showing the ${Math.min(8, payers)} largest of ${payers} payers and ${Math.min(8, payees)} of ${payees} payees. ..." (distinct accounts in the seed)`,
    }, async (ctx) => {
      await s.app.openAccount(id);
      await s.app.tap(`${P}network`);
      ctx.actual = await s.app.desc('account_network_caption');
      await s.app.back();
      assert.equal(ctx.actual, `Showing the ${Math.min(8, payers)} largest of ${payers} payers and ${Math.min(8, payees)} of ${payees} payees. Thicker lines moved more money. Tap an account to open it.`);
    });

    net(`AND-NET-${id}-GRAPH-001`, `${id}: the drawing's description gives the number of accounts on each side`, {
      priority: 'P3', tags: ['regression', 'a11y', ...(split ? ['known-defect'] : [])], fixtureRef: `seed:${id}`, ...defect,
      steps: [`Open ${id}`, 'Tap Network', 'Read the accessibility label of account_network_graph'],
      expected: `"${id} received from ${payers} account(s) and paid ${payees} account(s)"`,
    }, async (ctx) => {
      await s.app.openAccount(id);
      await s.app.tap(`${P}network`);
      ctx.actual = await s.app.desc('account_network_graph');
      await s.app.back();
      const m = /received from (\d+) accounts? and paid (\d+) accounts?/.exec(ctx.actual);
      assert.ok(m, 'no description');
      assert.deepEqual([+m[1], +m[2]], [payers, payees]);
    });
  }

  net('AND-NET-OPEN-ACCOUNT-001', '"Open <account>" on the network opens the account', {
    priority: 'P3', fixtureRef: 'seed:MED01', steps: ['Open MED01', 'Tap Network', 'Tap account_network_open_account'],
    expected: 'Button labelled "Open MED01"; it opens account MED01',
  }, async (ctx) => {
    await s.app.openAccount('MED01');
    await s.app.tap(`${P}network`);
    await s.app.scrollTo('account_network_open_account');
    // The button's text can lag its node in the first reading after a scroll.
    const label = await s.app.waitDesc('account_network_open_account', 'Open MED01');
    await s.app.tap('account_network_open_account');
    const title = await s.app.waitDesc(`${P}title`, 'MED01');
    ctx.actual = `button "${label}" -> ${title}`;
    await s.app.back(); await s.app.back();
    assert.equal(label, 'Open MED01');
    assert.equal(title, 'MED01');
  });

});

// The timeline cases get their own investigator: run after the cases above as the same user, they
// went past the API's limit of 300 requests per investigator per 15 minutes ("Too many requests").
describe('Android account timeline', function () {
  const s = useApp({ user: () => freshUser('timeline') });

  // ---------- timeline ----------
  for (const id of ['MULE01', 'MED01', 'BIG01']) {
    const data = {};
    const openTimeline = async () => {
      if (!data.rows) data.rows = (await api(s.user, 'GET', `/api/accounts/${id}/timeline?order=desc&limit=300`)).timeline;
      await s.app.openAccount(id);
      await s.app.tap(`${P}timeline`);
      await s.app.loaded(['account_timeline_fact_payments_in', 'account_timeline_empty_title']);
    };

    tl(`AND-TL-${id}-FACTS-001`, `${id}: payments in and out on the timeline match the seed`, {
      priority: id === 'MULE01' ? 'P1' : 'P2', fixtureRef: `seed:${id}`, steps: [`Open ${id}`, 'Tap Timeline', 'Read the in/out facts'],
      expected: '"<count>, <total>" for payments in and payments out',
    }, async (ctx) => {
      await openTimeline();
      const ins = transactions.filter((t) => t.receiver === id), outs = transactions.filter((t) => t.sender === id);
      const got = [await s.app.desc('account_timeline_fact_payments_in'), await s.app.desc('account_timeline_fact_payments_out')];
      ctx.actual = got.join(' / ');
      await s.app.back();
      assert.deepEqual(got, [
        `${formatCount(ins.length)}, ${formatRupees(ins.reduce((a, t) => a + t.amount, 0))}`,
        `${formatCount(outs.length)}, ${formatRupees(outs.reduce((a, t) => a + t.amount, 0))}`,
      ]);
    });

    tl(`AND-TL-${id}-HOLD-001`, `${id}: "sent on within an hour" is shown only for accounts with money in and out, with the median hold`, {
      priority: id === 'MULE01' ? 'P1' : 'P3', tags: id === 'MULE01' ? ['regression', 'critical'] : ['regression'], fixtureRef: `seed:${id}`,
      steps: [`Open ${id}`, 'Tap Timeline', 'Read account_timeline_fact_sent_within_hour'],
      expected: 'Hidden when the account only receives or only sends; otherwise "Never" or "<n> of <in> payments in, usually after <median>"',
    }, async (ctx) => {
      await openTimeline();
      const st = timelineStats(data.rows, id);
      const shown = await s.app.exists('account_timeline_fact_sent_within_hour', 2000) || !!(await s.app.scrollTo('account_timeline_fact_sent_within_hour').catch(() => null));
      const got = shown ? await s.app.desc('account_timeline_fact_sent_within_hour') : null;
      ctx.actual = got ?? '(not shown)';
      await s.app.back();
      if (!(st.incoming > 0 && st.outgoing > 0)) { assert.equal(got, null); return; }
      assert.equal(got, st.holds.length ? `${st.holds.length} of ${st.incoming} payments in, usually after ${formatMinutes(st.median)}` : 'Never');
    });

    tl(`AND-TL-${id}-BUSIEST-001`, `${id}: the busiest hour and the burst banner follow the payments`, {
      priority: 'P2', fixtureRef: `seed:${id}`, steps: [`Open ${id}`, 'Tap Timeline', 'Read the busiest hour and the banner'],
      expected: '"<n> payment(s), <hour>"; banner "Burst of activity: ..." only when n >= 5',
    }, async (ctx) => {
      await openTimeline();
      const st = timelineStats(data.rows, id);
      const n = st.peak.n;
      await s.app.toTop();
      const banner = (await s.app.exists('account_timeline_burst_banner', 2000)) ? await s.app.desc('account_timeline_burst_banner') : null;
      await s.app.scrollTo('account_timeline_fact_busiest_hour');
      const busiest = await s.app.desc('account_timeline_fact_busiest_hour');
      ctx.actual = `${busiest} | banner: ${banner ?? '(none)'}`;
      await s.app.back();
      assert.equal(busiest, `${n} payment${n === 1 ? '' : 's'}, ${hourLabel(st.peak.first)}`);
      if (n >= 5) assert.equal(banner, `Burst of activity: ${n} payments within one hour on ${hourLabel(st.peak.first)}.`);
      else assert.equal(banner, null);
    });

    tl(`AND-TL-${id}-DAYS-001`, `${id}: payments are grouped by day (phone time), each day counted`, {
      priority: 'P2', fixtureRef: `seed:${id}`, steps: [`Open ${id}`, 'Tap Timeline', 'Read the day headings'],
      expected: 'One heading per local day, newest first: "<d Mon yyyy>\\n<n> payment(s)"',
    }, async (ctx) => {
      await openTimeline();
      const days = new Map();
      for (const t of data.rows) days.set(longDate(t.timestamp), (days.get(longDate(t.timestamp)) ?? 0) + 1);
      const want = [...days].map(([d, k]) => `${d}\n${k} payment${k === 1 ? '' : 's'}`);
      const got = (await s.app.scan('account_timeline_day_')).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })).map((r) => r.label);
      ctx.actual = `${got.map((x) => x.replace('\n', ': ')).join('; ')} (tz ${tz()})`;
      await s.app.back();
      assert.deepEqual(got, want);
    });

    tl(`AND-TL-${id}-ROWS-001`, `${id}: every payment is listed with direction, other account, amount and clock time`, {
      priority: 'P2', fixtureRef: `seed:${id}`, steps: [`Open ${id}`, 'Tap Timeline', 'Read every payment row'],
      expected: 'All API timeline rows, newest first; each "From|To\\n<other>\\n+|−<amount>\\n<HH:mm>"',
    }, async (ctx) => {
      await openTimeline();
      const rows = await s.app.scan('account_timeline_payment_row_');
      ctx.actual = `${rows.length} rows: ${rows.slice(0, 3).map((r) => r.label.replace(/\n/g, ' ')).join('; ')}${rows.length > 3 ? '; ...' : ''}`;
      await s.app.back();
      assert.deepEqual(rows.map((r) => r.id.replace('account_timeline_payment_row_', '')), data.rows.map((t) => t.transaction_id));
      for (const [i, t] of data.rows.entries()) {
        const incoming = t.receiver_id === id;
        assert.equal(rows[i].label, [incoming ? 'From' : 'To', incoming ? t.sender_id : t.receiver_id, `${incoming ? '+' : '−'}${formatRupees(t.amount)}`, clockTime(t.timestamp)].join('\n'), t.transaction_id);
      }
    });
  }
});
