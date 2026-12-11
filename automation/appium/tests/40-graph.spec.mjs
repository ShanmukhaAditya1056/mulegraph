// Mule rings tab: every account ranked by suspect score; search, risk-level filter, paging.
import assert from 'node:assert/strict';
import { useApp } from '../utils/session.mjs';
import { cases } from '../utils/case.mjs';
import { freshUser, api, accounts as seedAccounts } from '../fixtures/index.mjs';
import { formatCount } from '../utils/format.mjs';

const c = cases({ feature: 'AND-GRAPH', module: 'Mule rings', preconditions: 'Signed in as a verified analyst; QA seed loaded' });
const rowText = (a) => [String(a.score), a.accountId, ...(a.upiId ? [a.upiId] : []), a.reasons.length ? a.reasons.slice(0, 2).join('\n') : 'Nothing unusual found'].join('\n');

describe('Android Mule rings', function () {
  const s = useApp({ user: () => freshUser('graph') });
  const all = { accounts: [], counts: {}, total: 0 };
  before(async function () {
    Object.assign(all, await api(s.user, 'GET', '/api/accounts/search?limit=30'));
  });
  const listStates = () => ['graph_empty_title', 'graph_error_title', ...all.accounts.map((account) => `graph_row_${account.accountId}`)];
  const open = async () => { await s.app.home(); await s.app.tab('mule_rings'); await s.app.loaded(listStates()); };
  const search = async (q) => {
    await s.app.type('graph_search', q);
    await s.app.hideKeyboard();
    await s.app.waitDesc('graph_summary', /matching$/);
    await s.app.loaded(listStates());
  };
  const rows = async () => (await s.app.scan('graph_row_')).map((n) => n.id.replace('graph_row_', ''));

  c('AND-GRAPH-SUMMARY-001', 'The summary counts high-risk accounts out of all accounts', {
    priority: 'P1', tags: ['smoke', 'critical'], steps: ['Open Mule rings', 'GET /api/accounts/search'],
    expected: '"<counts.high> high-risk account(s) out of <sum of counts>"',
  }, async (ctx) => {
    await open();
    const high = all.counts.high, sum = Object.values(all.counts).reduce((a, b) => a + b, 0);
    const want = `${formatCount(high)} high-risk account${high === 1 ? '' : 's'} out of ${formatCount(sum)}`;
    ctx.actual = await s.app.waitDesc('graph_summary', want);
    assert.equal(ctx.actual, want);
  });

  c('AND-GRAPH-SEED-001', 'The ranked list holds every seeded account', {
    priority: 'P1', tags: ['regression', 'critical'], fixtureRef: 'seed:accounts',
    steps: ['Open Mule rings', 'Read graph_showing'], expected: `"Showing ${seedAccounts.length} of ${seedAccounts.length}"`,
  }, async (ctx) => {
    await open();
    await s.app.scrollTo('graph_showing');
    ctx.actual = await s.app.desc('graph_showing');
    assert.equal(ctx.actual, `Showing ${seedAccounts.length} of ${seedAccounts.length}`);
  });

  c('AND-GRAPH-CHIPS-001', 'Risk-level chips show their counts and "All" is selected', {
    priority: 'P2', steps: ['Open Mule rings', 'Read the chips'], expected: 'All (selected), High <n>, Medium <n>, Low <n> from counts',
  }, async (ctx) => {
    await open();
    await s.app.toTop();
    const got = [];
    for (const t of ['all', 'high', 'medium', 'low']) got.push(await s.app.desc(`graph_tier_${t}`));
    const want = ['All', `High ${formatCount(all.counts.high ?? 0)}`, `Medium ${formatCount(all.counts.medium ?? 0)}`, `Low ${formatCount(all.counts.low ?? 0)}`];
    ctx.actual = `${got.join(' | ')}; all selected=${await s.app.attr('graph_tier_all', 'selected')}`;
    assert.deepEqual(got, want);
    assert.equal(await s.app.attr('graph_tier_all', 'selected'), 'true');
  });

  c('AND-GRAPH-ORDER-001', 'Accounts are listed in the API\'s order, highest suspect score first', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Open Mule rings', 'Scroll the whole list'],
    expected: 'Same account ids, same order as GET /api/accounts/search; scores never increase down the list',
  }, async (ctx) => {
    await open();
    const got = await rows();
    ctx.actual = got.join(', ');
    assert.deepEqual(got, all.accounts.map((a) => a.accountId));
    const scores = all.accounts.map((a) => a.score);
    assert.ok(scores.every((v, i) => i === 0 || v <= scores[i - 1]), 'API order is not by score');
  });

  for (const tier of ['high', 'medium', 'low']) {
    c(`AND-GRAPH-TIER-${tier.toUpperCase()}-001`, `The ${tier} chip shows only ${tier}-risk accounts`, {
      priority: tier === 'high' ? 'P1' : 'P2', tags: tier === 'high' ? ['smoke'] : ['regression'],
      steps: [`Tap graph_tier_${tier}`, 'Read the list', `GET /api/accounts/search?tier=${tier}`],
      expected: 'Same accounts as the API; empty-state message when there are none',
    }, async (ctx) => {
      const want = (await api(s.user, 'GET', `/api/accounts/search?tier=${tier}&limit=30`)).accounts.map((a) => a.accountId);
      await open();
      await s.app.tap(`graph_tier_${tier}`);
      const state = await s.app.loaded(want.length ? want.map((id) => `graph_row_${id}`) : ['graph_empty_title']);
      if (!want.length) {
        assert.equal(state, 'graph_empty_title');
        const title = await s.app.desc('graph_empty_title'), body = await s.app.desc('graph_empty_body');
        ctx.actual = `${title} / ${body}`;
        assert.equal(title, 'No accounts here');
        assert.equal(body, 'No accounts at this risk level yet.');
      } else {
        const got = await rows();
        ctx.actual = got.join(', ');
        assert.deepEqual(got, want);
      }
      await s.app.toTop();
      await s.app.tap('graph_tier_all');
    });
  }

  c('AND-GRAPH-SEARCH-ID-001', 'Searching part of an account ID lists the API\'s matches', {
    priority: 'P1', tags: ['regression', 'critical'], steps: ['Type "V0" in graph_search', 'GET /api/accounts/search?q=V0'],
    expected: 'Same accounts; summary ends in "matching"',
  }, async (ctx) => {
    const want = (await api(s.user, 'GET', '/api/accounts/search?q=V0&limit=30')).accounts.map((a) => a.accountId);
    await open();
    await search('V0');
    const got = await rows();
    ctx.actual = got.join(', ');
    assert.deepEqual(got, want);
    assert.ok(want.length > 0, 'the seed should have V0x accounts');
  });

  c('AND-GRAPH-SEARCH-UPI-001', 'Searching a UPI ID finds its account', {
    priority: 'P2', fixtureRef: 'seed:MULE01', steps: ['Type "mule01@okaxis"'], expected: 'graph_row_MULE01 listed',
  }, async (ctx) => {
    await open();
    await search('mule01@okaxis');
    const got = await rows();
    ctx.actual = got.join(', ');
    assert.ok(got.includes('MULE01'));
  });

  c('AND-GRAPH-SEARCH-NONE-001', 'A search with no match explains what to try', {
    priority: 'P2', steps: ['Type "ZZQA"'], expected: 'graph_empty_title "No accounts match"; body names the query',
  }, async (ctx) => {
    await open();
    await search('ZZQA');
    await s.app.wait('graph_empty_title');
    const title = await s.app.desc('graph_empty_title'), body = await s.app.desc('graph_empty_body');
    ctx.actual = `${title} / ${body}`;
    assert.equal(title, 'No accounts match');
    assert.equal(body, 'Nothing matches "ZZQA". Try part of an account ID, or a UPI ID like name@okaxis.');
  });

  c('AND-GRAPH-SEARCH-TIER-NONE-001', 'A search with a risk level and no match says so', {
    priority: 'P3', steps: ['Tap High', 'Type "V01"'], expected: 'Body: Nothing matches "V01" at this risk level. ...',
  }, async (ctx) => {
    await open();
    await s.app.tap('graph_tier_high');
    await s.app.loaded(listStates());
    await search('V01');
    await s.app.wait('graph_empty_title');
    ctx.actual = await s.app.desc('graph_empty_body');
    assert.equal(ctx.actual, 'Nothing matches "V01" at this risk level. Try part of an account ID, or a UPI ID like name@okaxis.');
    await s.app.type('graph_search', '');
    await s.app.hideKeyboard();
    await s.app.toTop();
    await s.app.tap('graph_tier_all');
  });

  c('AND-GRAPH-OPEN-001', 'Tapping an account opens its investigation', {
    priority: 'P1', tags: ['smoke'], fixtureRef: 'seed:MULE01', steps: ['Tap graph_row_MULE01'], expected: 'account_investigation_title = MULE01',
  }, async (ctx) => {
    await open();
    await s.app.tap('graph_row_MULE01');
    ctx.actual = await s.app.waitDesc('account_investigation_title', 'MULE01');
    await s.app.back();
    assert.equal(ctx.actual, 'MULE01');
  });

  c('AND-GRAPH-SHOW-MORE-001', '"Show more" loads the next 30 accounts', {
    priority: 'P3', steps: ['Open Mule rings with more than 30 accounts', 'Tap Show more'], expected: 'Next page appended',
    blocked: 'The deterministic QA seed has 26 accounts, fewer than one page (30), so "Show more" never appears',
  }, async () => {});

  // One case per account: each row renders a different account's score, UPI ID and reasons.
  for (const a of seedAccounts) {
    c(`AND-GRAPH-ROW-${a.id}-001`, `${a.id}'s row shows its score, UPI ID and reasons`, {
      priority: 'P3', fixtureRef: `seed:${a.id}`, steps: ['Open Mule rings', `Find graph_row_${a.id}`, 'Compare with the API account'],
      expected: '"<score>\\n<accountId>\\n<upiId if any>\\n<first two reasons, or Nothing unusual found>"',
    }, async (ctx) => {
      const want = all.accounts.find((x) => x.accountId === a.id);
      assert.ok(want, `${a.id} is not in GET /api/accounts/search`);
      if (!(await s.app.exists('graph_search'))) await open();
      await s.app.scrollTo(`graph_row_${a.id}`);
      ctx.actual = (await s.app.desc(`graph_row_${a.id}`)).replace(/\n/g, ' / ');
      assert.equal(ctx.actual, rowText(want).replace(/\n/g, ' / '));
    });
  }
});
