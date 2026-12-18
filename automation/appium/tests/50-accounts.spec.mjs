// Account investigation, once per seeded account. Each block opens the account through Check UPI
// (the investigator's path), reads the screen once from top to bottom, and checks each part of it
// in its own case. Money figures and counterparties are checked against the seed (what is true);
// risk scores, reasons and dates against the API (computed or stored server-side).
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, accounts, transactions } from '../fixtures/index.mjs';
import { formatRupees, formatCount, passThroughPercent, tierLabel, dateTimeLabel, relativeTime } from '../utils/format.mjs';

const c = cases({ feature: 'AND-INVESTIGATION', module: 'Account investigation', preconditions: 'Signed in as a verified analyst; QA seed loaded' });
const P = 'account_investigation_';
const upiOf = Object.fromEntries(accounts.map((a) => [a.id, a.upi]));
// Lists show a masked UPI ID (api/src/lib/mask.ts).
const masked = (upi) => `${upi.slice(0, 2)}****${upi.slice(upi.indexOf('@'))}`;

/** What the seed says about one account. */
function truth(id) {
  const ins = transactions.filter((t) => t.receiver === id);
  const outs = transactions.filter((t) => t.sender === id);
  const group = (list, key) => {
    const m = new Map();
    for (const t of list) m.set(t[key], { id: t[key], total: (m.get(t[key])?.total ?? 0) + t.amount, payments: (m.get(t[key])?.payments ?? 0) + 1 });
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
  const received = ins.reduce((s, t) => s + t.amount, 0), sent = outs.reduce((s, t) => s + t.amount, 0);
  return { received, sent, payments: ins.length + outs.length, payers: group(ins, 'sender'), payees: group(outs, 'receiver') };
}

const SPLIT_DEFECT = {
  where: 'mobile/lib/screens/account_investigation_screen.dart (_AccountData.from)',
  summary: 'counterparties are built from per-payment graph edges without adding them up, so an account paid several times is listed once per payment with one payment\'s amount',
};

// Accounts in groups of 7: one signed-in session and one user per group keeps each user well under the
// API's per-user rate limit (300 requests / 15 min) and saves a sign-in per account.
const groups = [];
for (let i = 0; i < accounts.length; i += 7) groups.push(accounts.slice(i, i + 7));

for (const [g, group] of groups.entries()) describe(`Android accounts, group ${g + 1}`, function () {
  const s = useApp({ user: () => freshUser(`inv${g + 1}`) });
  for (const acct of group) {
  const id = acct.id;
  const t = truth(id);
  const repeatIn = t.payers.some((p) => p.payments > 1), repeatOut = t.payees.some((p) => p.payments > 1);
  const n = (k) => `AND-INV-${id}-${k}-001`;

  describe(`Android account ${id}`, function () {
    const screen = { top: null, rows: new Map() };
    let a = null, timeline = [];
    before(async function () {
      a = await api(s.user, 'GET', `/api/accounts/${id}`);
      timeline = (await api(s.user, 'GET', `/api/accounts/${id}/timeline?order=desc&limit=8`)).timeline;
      // Opening is retried once (from Home) when a busy emulator drops a screen read.
      await s.app.openAccount(id).catch(async (e) => {
        console.warn(`[appium] opening ${id} failed, retrying: ${String(e.message).split('\n')[0]}`);
        await s.app.openAccount(id);
      });
      screen.top = await s.app.snap();
      for (const r of await s.app.scan(P, { fromTop: false })) screen.rows.set(r.id, r);
    });
    const label = (k) => screen.rows.get(P + k)?.label ?? screen.top.get(P + k)?.label ?? null;
    const listed = (prefix) => [...screen.rows.values()].filter((r) => r.id.startsWith(P + prefix));

    c(n('HEADER'), `${id}: the header names the account and its UPI ID`, {
      priority: id === 'MULE01' ? 'P1' : 'P2', tags: id === 'MULE01' ? ['smoke', 'critical'] : ['regression'], fixtureRef: `seed:${id}`,
      steps: ['Open Check UPI', `Check "${id}"`, 'Read the title and the line under it'],
      expected: `Title ${id}; subtitle = upi_id from GET /api/accounts/${id}, or "No UPI ID on record"`,
    }, async (ctx) => {
      const nodes = screen.top.nodes;
      const i = nodes.findIndex((x) => x.id === `${P}title`);
      const sub = nodes.slice(i + 1).find((x) => x.desc)?.desc;
      ctx.actual = `${nodes[i]?.label} / ${sub}`;
      assert.equal(nodes[i]?.label, id);
      assert.equal(sub, a.upi_id ?? 'No UPI ID on record');
    });

    c(n('RISK'), `${id}: the risk line shows the API's tier and score`, {
      priority: id === 'MULE01' ? 'P1' : 'P2', tags: id === 'MULE01' ? ['regression', 'critical'] : ['regression'], fixtureRef: `seed:${id}`,
      steps: ['Open the account', `Read ${P}risk`], expected: '"<Tier> risk, score <score> of 100" from risk in the API',
    }, async (ctx) => {
      ctx.actual = label('risk');
      assert.ok(a.risk, 'the API returned no risk score');
      assert.equal(ctx.actual, `${tierLabel(a.risk.tier)}, score ${a.risk.score} of 100`);
    });

    c(n('REASONS'), `${id}: the reasons under the risk line are the API's, in order`, {
      priority: 'P3', fixtureRef: `seed:${id}`, steps: ['Open the account', 'Read the lines under the risk line'],
      expected: 'risk.reasons, one per line, in order',
    }, async (ctx) => {
      assert.ok(a.risk, 'the API returned no risk score');
      const nodes = screen.top.nodes;
      const i = nodes.findIndex((x) => x.id === `${P}risk`);
      const summary = nodes.findIndex((x) => x.id === `${P}summary`);
      assert.ok(i >= 0 && summary > i, 'risk line or summary not found on the first screen');
      const got = nodes.slice(i + 1, summary).filter((x) => x.desc).map((x) => x.desc); // the lines between the two
      ctx.actual = got.join(' | ') || '(none)';
      assert.deepEqual(got, a.risk.reasons);
    });

    c(n('SUMMARY'), `${id}: the summary sentence is right for its payments`, {
      priority: 'P2', fixtureRef: `seed:${id}`, steps: ['Open the account', `Read ${P}summary`],
      expected: t.received === 0
        ? `"Has only sent money: ${formatRupees(t.sent)} to <n> accounts."`
        : `"Paid out ${passThroughPercent(t.received, t.sent)}% of the ${formatRupees(t.received)} it collected from ${t.payers.length} account(s)."`,
    }, async (ctx) => {
      const want = t.received === 0
        ? `Has only sent money: ${formatRupees(t.sent)} to ${formatCount(t.payees.length)} accounts.`
        : `Paid out ${passThroughPercent(t.received, t.sent)}% of the ${formatRupees(t.received)} it collected from ${formatCount(t.payers.length)} account${t.payers.length === 1 ? '' : 's'}.`;
      ctx.actual = label('summary');
      assert.equal(ctx.actual, want);
    });

    c(n('FIGURES'), `${id}: received, paid out and payment count match the seed`, {
      priority: id === 'MULE01' ? 'P1' : 'P2', tags: id === 'MULE01' ? ['regression', 'critical'] : ['regression'], fixtureRef: `seed:${id}`,
      steps: ['Open the account', 'Read the three figures'],
      expected: `${formatRupees(t.received)} received, ${formatRupees(t.sent)} paid out, ${t.payments} payments`,
    }, async (ctx) => {
      const got = [label('received'), label('paid_out'), label('payments')];
      ctx.actual = got.join(' / ');
      assert.deepEqual(got, [formatRupees(t.received), formatRupees(t.sent), formatCount(t.payments)]);
    });

    for (const [side, list, prefix, repeat, empty] of [
      ['PAYERS', t.payers, 'payer_', repeatIn, 'payers_empty'],
      ['PAYEES', t.payees, 'payee_', repeatOut, 'payees_empty'],
    ]) {
      const who = side === 'PAYERS' ? 'who paid it' : 'who it paid';
      c(n(side), `${id}: "${who}" lists each account once with its total, largest first`, {
        priority: 'P2', tags: repeat ? ['regression', 'known-defect'] : ['regression'], fixtureRef: `seed:${id}`,
        ...(repeat ? { defect: SPLIT_DEFECT } : {}),
        steps: ['Open the account', `Read the ${P}${prefix}* rows`],
        expected: list.length
          ? `Up to 6 rows from ${list.map((p) => `${p.id} ${formatRupees(p.total)}`).join(', ')}; each "<UPI>\\n<id>\\n<total>", once, totals not increasing`
          : `${P}${empty} shown`,
      }, async (ctx) => {
        const rows = listed(prefix);
        if (!list.length) {
          ctx.actual = rows.length ? rows.map((r) => r.id).join(', ') : `${empty}: ${label(empty)}`;
          assert.equal(rows.length, 0);
          assert.ok(label(empty), `${P}${empty} not shown`);
          return;
        }
        ctx.actual = rows.map((r) => `${r.label.replace(/\n/g, ' / ')}${r.dupes > 1 ? ` (x${r.dupes} on screen)` : ''}`).join('; ');
        assert.equal(rows.length, Math.min(6, list.length), 'number of rows');
        for (const r of rows) assert.equal(r.dupes, 1, `${r.id} is listed ${r.dupes} times`);
        let prevTotal = Infinity;
        for (const r of rows) {
          const cp = list.find((p) => P + prefix + p.id === r.id);
          assert.ok(cp, `${r.id} did not exchange money with ${id}`);
          assert.equal(r.label, [masked(upiOf[cp.id]), cp.id, formatRupees(cp.total)].join('\n'));
          assert.ok(cp.total <= prevTotal, 'not largest first');
          prevTotal = cp.total;
        }
      });
    }

    c(n('LATEST'), `${id}: latest payments show direction, other account, amount and date`, {
      priority: 'P2', fixtureRef: `seed:${id}`, steps: ['Open the account', `Read the ${P}payment_row_* rows`, `GET /api/accounts/${id}/timeline?order=desc&limit=8`],
      expected: 'Same payments, newest first; each "From|To\\n<other>\\n+|−<amount>\\n<date>"',
    }, async (ctx) => {
      const rows = listed('payment_row_');
      ctx.actual = rows.map((r) => `${r.id.replace(`${P}payment_row_`, '')}: ${r.label.replace(/\n/g, ' ')}`).join('; ');
      assert.deepEqual(rows.map((r) => r.id.replace(`${P}payment_row_`, '')), timeline.map((x) => x.transaction_id));
      for (const [i, x] of timeline.entries()) {
        const incoming = x.receiver_id === id;
        assert.equal(rows[i].label, [incoming ? 'From' : 'To', incoming ? x.sender_id : x.receiver_id, `${incoming ? '+' : '−'}${formatRupees(x.amount)}`, relativeTime(x.timestamp)].join('\n'));
      }
    });

    c(n('FACTS'), `${id}: first payment, last payment and payment count`, {
      priority: 'P3', fixtureRef: `seed:${id}`, steps: ['Open the account', 'Read the facts at the bottom'],
      expected: 'first_seen and last_seen from the API as "d Mon yyyy, HH:mm" in the phone\'s zone; count from the seed',
    }, async (ctx) => {
      const got = [label('fact_first_payment'), label('fact_last_payment'), label('fact_payments')];
      ctx.actual = got.join(' / ');
      assert.deepEqual(got, [dateTimeLabel(a.first_seen), dateTimeLabel(a.last_seen), formatCount(t.payments)]);
    });
  });
}
});
