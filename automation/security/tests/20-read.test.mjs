// Read-only functional cases against the seeded QA data. Expected values come from the seed
// module (automation/env/seed/data.mjs) or from SQL on the same disposable database.
// Runs before 30-write.test.mjs, so the seed is unchanged here.
import { describe, expect, beforeAll, afterAll } from 'vitest';
import { kase, get, post, newAnalyst, closeAll, sql, leaksInternals, waitFor } from '../lib/qa.mjs';
import { expected, accounts, transactions, incidents, alerts as seedAlerts } from '../../env/seed/data.mjs';

let me;
beforeAll(async () => { me = await newAnalyst('read'); });
afterAll(closeAll);

const A = { roles: ['analyst'], tags: ['regression'] };
const defect = (where, summary) => ({ defect: { where, summary }, tags: ['regression', 'known-defect'] });

describe('profile', () => {
  const P = { ...A, module: 'Profile', feature: 'API-ME' };
  kase({ ...P, id: 'API-ME-PROFILE-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'GET /api/me returns the signed-in investigator',
    steps: ['GET /api/me'], fixtureRef: 'user:read', expected: '200 with uid and email of the token user, numeric id, role' },
  async (_c, observe) => {
    const r = await get('/api/me', { as: me.token });
    observe(r.body);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ uid: me.uid, email: me.email });
    expect(Number.isInteger(r.body.id)).toBe(true);
  });

  kase({ ...P, id: 'API-ME-SUMMARY-SHAPE-001', priority: 'P2', title: 'GET /api/me/summary returns cases, accounts, shared reports and sign-ins',
    steps: ['GET /api/me/summary as a new user'], fixtureRef: 'user:read', expected: '200; empty lists and reportsShared 0 for a new user' },
  async (_c, observe) => {
    const r = await get('/api/me/summary', { as: me.token });
    observe(r.body);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ casesByStatus: [], recentAccounts: [], reportsShared: 0, signIns: [] });
  });

  kase({ ...P, id: 'API-ME-ACTIVITY-EMPTY-001', priority: 'P3', title: 'A new user has an empty activity log',
    steps: ['GET /api/me/activity as a new user'], fixtureRef: 'user:read', expected: '200 { entries: [], total: 0 }' },
  async (_c, observe) => {
    const fresh = await newAnalyst('read-empty');
    const r = await get('/api/me/activity', { as: fresh.token });
    observe(r.body);
    expect(r.body).toEqual({ entries: [], total: 0 });
  });
});

describe('accounts', () => {
  const C = { ...A, module: 'Accounts', feature: 'API-ACCOUNTS' };
  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-RANKED-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Account search lists every account ranked by suspect score',
    steps: ['GET /api/accounts/search'], fixtureRef: 'seed:all', expected: 'total equals account_risk rows; scores non-increasing; tier counts sum to total' },
  async (_c, observe) => {
    const r = await get('/api/accounts/search', { as: me.token });
    const n = (await sql('SELECT COUNT(*)::int AS n FROM account_risk'))[0].n;
    const scores = r.body.accounts.map((a) => a.score);
    observe({ total: r.body.total, counts: r.body.counts, first: r.body.accounts[0]?.accountId });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(n);
    expect(r.body.counts.high + r.body.counts.medium + r.body.counts.low).toBe(n);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-TIER-001', priority: 'P2', title: 'Tier filter returns only that tier',
    steps: ['GET /api/accounts/search?tier=low'], fixtureRef: 'seed:all', expected: 'every row tier=low; total equals counts.low' },
  async (_c, observe) => {
    const r = await get('/api/accounts/search?tier=low', { as: me.token });
    observe({ total: r.body.total, tiers: [...new Set(r.body.accounts.map((a) => a.tier))] });
    expect(r.body.accounts.length).toBeGreaterThan(0);
    expect(r.body.accounts.every((a) => a.tier === 'low')).toBe(true);
    expect(r.body.total).toBe(r.body.counts.low);
  });

  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-UPI-001', priority: 'P2', title: 'Search matches part of a UPI ID',
    steps: [`GET /api/accounts/search?q=${expected.mule.upi.slice(0, 6)}`], fixtureRef: 'seed:MULE01', expected: 'MULE01 is in the results' },
  async (_c, observe) => {
    const r = await get(`/api/accounts/search?q=${expected.mule.upi.slice(0, 6)}`, { as: me.token });
    observe(r.body.accounts.map((a) => a.accountId));
    expect(r.body.accounts.map((a) => a.accountId)).toContain('MULE01');
  });

  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-WILDCARD-001', priority: 'P2', tags: ['security', 'regression'], title: 'SQL LIKE wildcards in the query are matched literally',
    steps: ['GET /api/accounts/search?q=%25', 'GET /api/accounts/search?q=_'], fixtureRef: 'seed:all', expected: 'total 0 for both (no account contains % or _)' },
  async (_c, observe) => {
    const pct = await get('/api/accounts/search?q=%25', { as: me.token });
    const und = await get('/api/accounts/search?q=_', { as: me.token });
    observe({ pct: pct.body.total, underscore: und.body.total });
    expect(pct.body.total).toBe(0);
    expect(und.body.total).toBe(0);
  });

  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-PAGING-001', priority: 'P3', title: 'limit is capped at 50 and offset pages through results',
    steps: ['GET ?limit=500', 'GET ?limit=5&offset=0 and ?limit=5&offset=5'], fixtureRef: 'seed:all', expected: 'at most 50 rows; the two pages do not overlap' },
  async (_c, observe) => {
    const big = await get('/api/accounts/search?limit=500', { as: me.token });
    const p1 = await get('/api/accounts/search?limit=5&offset=0', { as: me.token });
    const p2 = await get('/api/accounts/search?limit=5&offset=5', { as: me.token });
    const ids1 = p1.body.accounts.map((a) => a.accountId);
    const ids2 = p2.body.accounts.map((a) => a.accountId);
    observe({ big: big.body.accounts.length, ids1, ids2 });
    expect(big.body.accounts.length).toBeLessThanOrEqual(50);
    expect(ids1).toHaveLength(5);
    expect(ids2.filter((x) => ids1.includes(x))).toEqual([]);
  });

  kase({ ...C, id: 'API-ACCOUNTS-SEARCH-INJECTION-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'SQL injection text in search is treated as data',
    steps: ["GET /api/accounts/search?q=' OR 1=1 --"], fixtureRef: 'seed:all', expected: '200, total 0, no SQL or stack text in the body' },
  async (_c, observe) => {
    const r = await get(`/api/accounts/search?q=${encodeURIComponent("' OR 1=1 --")}`, { as: me.token });
    observe({ status: r.status, total: r.body?.total, leaks: leaksInternals(r.text) });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(0);
    expect(leaksInternals(r.text)).toEqual([]);
  });

  kase({ ...C, id: 'API-ACCOUNTS-LOOKUP-ID-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Lookup resolves an account ID',
    steps: ['GET /api/accounts/lookup?q=MULE01'], fixtureRef: 'seed:MULE01', expected: '200 { account_id: MULE01 }' },
  async (_c, observe) => {
    const r = await get('/api/accounts/lookup?q=MULE01', { as: me.token });
    observe(r.body);
    expect(r.body).toEqual({ account_id: 'MULE01' });
  });

  kase({ ...C, id: 'API-ACCOUNTS-LOOKUP-UPI-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Lookup resolves a UPI ID to its sending account, ignoring case',
    steps: [`GET /api/accounts/lookup?q=${expected.mule.upi.toUpperCase()}`], fixtureRef: 'seed:MULE01', expected: '200 { account_id: MULE01 }' },
  async (_c, observe) => {
    const r = await get(`/api/accounts/lookup?q=${encodeURIComponent(expected.mule.upi.toUpperCase())}`, { as: me.token });
    observe(r.body);
    expect(r.body).toEqual({ account_id: 'MULE01' });
  });

  kase({ ...C, id: 'API-ACCOUNTS-LOOKUP-EMPTY-001', priority: 'P2', title: 'Lookup without text is refused with 400',
    steps: ['GET /api/accounts/lookup?q=%20'], fixtureRef: null, expected: '400 with a message' },
  async (_c, observe) => {
    const r = await get('/api/accounts/lookup?q=%20', { as: me.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect(r.status).toBe(400);
    expect(r.body.error).toBeTruthy();
  });

  kase({ ...C, id: 'API-ACCOUNTS-LOOKUP-UNKNOWN-001', priority: 'P2', title: 'Lookup of an unknown ID returns 404',
    steps: ['GET /api/accounts/lookup?q=nobody@nowhere'], fixtureRef: null, expected: '404' },
  async (_c, observe) => {
    const r = await get('/api/accounts/lookup?q=nobody%40nowhere', { as: me.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(404);
  });

  kase({ ...C, id: 'API-ACCOUNTS-DETAIL-STATS-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Account detail totals match the payments',
    steps: ['GET /api/accounts/MULE01'], fixtureRef: 'seed:MULE01',
    expected: `inflow ${expected.mule.inflow}, outflow ${expected.mule.outflow}, ${expected.mule.senders} senders, ${expected.mule.receivers} receiver, ${expected.mule.payments} payments` },
  async (_c, observe) => {
    const r = await get('/api/accounts/MULE01', { as: me.token });
    observe(r.body.stats);
    expect(r.status).toBe(200);
    expect(Number(r.body.stats.total_inflow)).toBe(expected.mule.inflow);
    expect(Number(r.body.stats.total_outflow)).toBe(expected.mule.outflow);
    expect(r.body.stats.unique_senders).toBe(expected.mule.senders);
    expect(r.body.stats.unique_receivers).toBe(expected.mule.receivers);
    expect(r.body.stats.total_tx).toBe(expected.mule.payments);
    expect(r.body.upi_id).toBe(expected.mule.upi);
  });

  kase({ ...C, id: 'API-ACCOUNTS-DETAIL-GRAPH-001', priority: 'P2', title: 'Account detail includes the graph name and mule flag', needs: ['neo4j'],
    steps: ['GET /api/accounts/MULE01'], fixtureRef: 'seed:MULE01', expected: 'name "QA Mule One", is_mule true, risk row present' },
  async (_c, observe) => {
    const r = await get('/api/accounts/MULE01', { as: me.token });
    observe({ name: r.body.name, is_mule: r.body.is_mule, risk: r.body.risk });
    expect(r.body.name).toBe(accounts.find((a) => a.id === 'MULE01').name);
    expect(r.body.is_mule).toBe(true);
    expect(r.body.risk).toBeTruthy();
  });

  kase({ ...C, id: 'API-ACCOUNTS-DETAIL-UNKNOWN-001', priority: 'P3', title: 'An account with no payments returns zero totals, not an error',
    steps: ['GET /api/accounts/NO-SUCH-ACCOUNT'], fixtureRef: null, expected: '200 with total_tx 0 and risk null' },
  async (_c, observe) => {
    const r = await get('/api/accounts/NO-SUCH-ACCOUNT', { as: me.token });
    observe({ status: r.status, stats: r.body?.stats, risk: r.body?.risk });
    expect(r.status).toBe(200);
    expect(r.body.stats.total_tx).toBe(0);
    expect(r.body.risk).toBeNull();
  });

  kase({ ...C, id: 'API-ACCOUNTS-NETWORK-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Account network returns every payment link of the mule', needs: ['neo4j'],
    steps: ['GET /api/accounts/MULE01/network'], fixtureRef: 'seed:MULE01', expected: `${expected.mule.payments} edges; inbound from 10 victims, outbound to CASH01` },
  async (_c, observe) => {
    const r = await get('/api/accounts/MULE01/network', { as: me.token });
    const inbound = new Set(r.body.edges.filter((e) => e.target.id === 'MULE01').map((e) => e.source.id));
    const outbound = new Set(r.body.edges.filter((e) => e.source.id === 'MULE01').map((e) => e.target.id));
    observe({ edges: r.body.edges.length, inbound: inbound.size, outbound: [...outbound] });
    expect(r.body.edges).toHaveLength(expected.mule.payments);
    expect(inbound.size).toBe(expected.mule.senders);
    expect([...outbound]).toEqual(['CASH01']);
  });

  kase({ ...C, id: 'API-ACCOUNTS-TIMELINE-ASC-001', priority: 'P2', title: 'Timeline lists every payment oldest first',
    steps: ['GET /api/accounts/MULE01/timeline'], fixtureRef: 'seed:MULE01', expected: `${expected.mule.payments} rows in ascending time` },
  async (_c, observe) => {
    const r = await get('/api/accounts/MULE01/timeline', { as: me.token });
    const ts = r.body.timeline.map((t) => Date.parse(t.timestamp));
    observe({ rows: ts.length, first: r.body.timeline[0]?.transaction_id });
    expect(ts).toHaveLength(expected.mule.payments);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
  });

  kase({ ...C, id: 'API-ACCOUNTS-TIMELINE-DESC-001', priority: 'P3', title: 'Timeline supports newest-first with a limit',
    steps: ['GET /api/accounts/MULE01/timeline?order=desc&limit=5'], fixtureRef: 'seed:MULE01', expected: '5 rows in descending time' },
  async (_c, observe) => {
    const r = await get('/api/accounts/MULE01/timeline?order=desc&limit=5', { as: me.token });
    const ts = r.body.timeline.map((t) => Date.parse(t.timestamp));
    observe(ts);
    expect(ts).toHaveLength(5);
    expect(ts).toEqual([...ts].sort((a, b) => b - a));
  });

  kase({ ...C, id: 'API-ACCOUNTS-ID-INJECTION-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'SQL injection text as an account ID is treated as data',
    steps: ["GET /api/accounts/x' OR '1'='1/timeline"], fixtureRef: null, expected: '200 with an empty timeline; no SQL or stack text' },
  async (_c, observe) => {
    const r = await get(`/api/accounts/${encodeURIComponent("x' OR '1'='1")}/timeline`, { as: me.token });
    observe({ status: r.status, rows: r.body?.timeline?.length, leaks: leaksInternals(r.text) });
    expect(r.status).toBe(200);
    expect(r.body.timeline).toEqual([]);
    expect(leaksInternals(r.text)).toEqual([]);
  });
});

describe('dashboard', () => {
  const D = { ...A, module: 'Dashboard', feature: 'API-DASHBOARD' };
  kase({ ...D, id: 'API-DASHBOARD-STATS-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Dashboard totals match the seeded payments',
    steps: ['GET /api/dashboard/stats'], fixtureRef: 'seed:all', expected: `${expected.totalTransactions} payments, volume ${expected.totalVolume}` },
  async (_c, observe) => {
    const r = await get('/api/dashboard/stats', { as: me.token });
    observe(r.body.kpis);
    expect(r.body.kpis.totalTransactions).toBe(expected.totalTransactions);
    expect(r.body.kpis.totalVolume).toBe(expected.totalVolume);
  });

  kase({ ...D, id: 'API-DASHBOARD-STATS-GRAPH-001', priority: 'P2', title: 'Dashboard account and mule counts come from the graph', needs: ['neo4j'],
    steps: ['GET /api/dashboard/stats'], fixtureRef: 'seed:all', expected: `${accounts.length} accounts, ${expected.muleAccounts} mule accounts` },
  async (_c, observe) => {
    const r = await get('/api/dashboard/stats', { as: me.token });
    observe(r.body.kpis);
    expect(r.body.kpis.totalAccounts).toBe(accounts.length);
    expect(r.body.kpis.riskAccounts).toBe(expected.muleAccounts);
    expect(r.body.kpis.suspiciousNetworks).toBe(Math.floor(expected.muleAccounts / 3));
  });

  kase({ ...D, id: 'API-DASHBOARD-RECENT-001', priority: 'P2', title: 'Recent payments are the five newest',
    steps: ['GET /api/dashboard/recent-transactions'], fixtureRef: 'seed:all', expected: 'the 5 newest seed payment ids, newest first' },
  async (_c, observe) => {
    const r = await get('/api/dashboard/recent-transactions', { as: me.token });
    const want = [...transactions].sort((a, b) => b.timestamp - a.timestamp).slice(0, 5).map((t) => t.transactionId);
    observe(r.body.map((t) => t.transaction_id));
    expect(r.body.map((t) => t.transaction_id)).toEqual(want);
  });

  kase({ ...D, id: 'API-DASHBOARD-WEEKLY-001', priority: 'P2', title: 'Weekly volume covers consecutive weeks and adds up to all payments',
    steps: ['GET /api/dashboard/weekly-volume'], fixtureRef: 'seed:all', expected: `weeks 7 days apart; counts sum to ${expected.totalTransactions}; amounts to ${expected.totalVolume}` },
  async (_c, observe) => {
    const r = await get('/api/dashboard/weekly-volume', { as: me.token });
    const days = r.body.slice(1).map((w, i) => (Date.parse(w.week) - Date.parse(r.body[i].week)) / 86_400_000);
    observe(r.body);
    expect(r.body.length).toBeGreaterThan(0);
    expect(days.every((d) => d === 7)).toBe(true);
    expect(r.body.reduce((n, w) => n + w.count, 0)).toBe(expected.totalTransactions);
    expect(r.body.reduce((n, w) => n + w.amount, 0)).toBe(expected.totalVolume);
  });

  kase({ ...D, id: 'API-DASHBOARD-FANIN-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Fan-in ranks the mule first with its senders and amounts',
    steps: ['GET /api/dashboard/fan-in'], fixtureRef: 'seed:MULE01', expected: `MULE01 first: ${expected.mule.senders} senders, received ${expected.mule.inflow}, sent ${expected.mule.outflow}` },
  async (_c, observe) => {
    const r = await get('/api/dashboard/fan-in', { as: me.token });
    observe(r.body[0]);
    expect(r.body).toHaveLength(5);
    expect(r.body[0]).toMatchObject({ accountId: 'MULE01', senders: expected.mule.senders, received: expected.mule.inflow, sent: expected.mule.outflow });
  });

  kase({ ...D, id: 'API-DASHBOARD-FANIN-LIMIT-001', priority: 'P3', title: 'Fan-in limit is clamped to 1..50',
    steps: ['GET ?limit=0', 'GET ?limit=999'], fixtureRef: 'seed:all', expected: 'limit=0 falls back to the default 5; limit=999 returns at most 50' },
  async (_c, observe) => {
    const zero = await get('/api/dashboard/fan-in?limit=0', { as: me.token });
    const huge = await get('/api/dashboard/fan-in?limit=999', { as: me.token });
    observe({ zero: zero.body.length, huge: huge.body.length });
    expect(zero.body).toHaveLength(5);
    expect(huge.body.length).toBeLessThanOrEqual(50);
  });

  kase({ ...D, id: 'API-DASHBOARD-ALERTS-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Computed alerts flag the mule for fast cash-out and pass-through',
    steps: ['GET /api/dashboard/alerts'], fixtureRef: 'seed:MULE01', expected: 'fast_cash_out MULE01 with 10 quick payments; pass_through MULE01 with 10 senders; MED01 not flagged' },
  async (_c, observe) => {
    const r = await get('/api/dashboard/alerts', { as: me.token });
    observe(r.body.map((a) => `${a.kind}:${a.accountId}`));
    const fast = r.body.find((a) => a.kind === 'fast_cash_out' && a.accountId === 'MULE01');
    const pass = r.body.find((a) => a.kind === 'pass_through' && a.accountId === 'MULE01');
    expect(fast?.quickPayments).toBe(10);
    expect(pass?.senders).toBe(expected.mule.senders);
    expect(r.body.some((a) => a.accountId === 'MED01')).toBe(false);
  });
});

describe('payments', () => {
  const T = { ...A, module: 'Transactions', feature: 'API-TRANSACTIONS' };
  kase({ ...T, id: 'API-TRANSACTIONS-LIST-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Payments list is paged newest first with totals',
    steps: ['GET /api/transactions'], fixtureRef: 'seed:all', expected: `page 1, limit 20, total ${expected.totalTransactions}, totalPages ${Math.ceil(expected.totalTransactions / 20)}` },
  async (_c, observe) => {
    const r = await get('/api/transactions', { as: me.token });
    const ts = r.body.transactions.map((t) => Date.parse(t.timestamp));
    observe({ page: r.body.page, limit: r.body.limit, total: r.body.total, totalPages: r.body.totalPages, rows: ts.length });
    expect(r.body).toMatchObject({ page: 1, limit: 20, total: expected.totalTransactions, totalPages: Math.ceil(expected.totalTransactions / 20) });
    expect(ts).toEqual([...ts].sort((a, b) => b - a));
  });

  kase({ ...T, id: 'API-TRANSACTIONS-SEARCH-001', priority: 'P2', title: 'Payments search matches a sender ID',
    steps: ['GET /api/transactions?search=MED01'], fixtureRef: 'seed:MED01', expected: '7 payments, each involving MED01' },
  async (_c, observe) => {
    const r = await get('/api/transactions?search=MED01', { as: me.token });
    const want = transactions.filter((t) => t.sender === 'MED01' || t.receiver === 'MED01').length;
    observe({ total: r.body.total });
    expect(r.body.total).toBe(want);
    expect(r.body.transactions.every((t) => t.sender_id === 'MED01' || t.receiver_id === 'MED01')).toBe(true);
  });

  kase({ ...T, id: 'API-TRANSACTIONS-RISK-LEVEL-001', priority: 'P2', title: 'Payments are labelled High above 100,000 and Medium above 50,000',
    steps: ['GET /api/transactions?limit=100'], fixtureRef: 'seed:BIG01,MID01', expected: 'the 150,000 payment is High, the 60,000 payment Medium, a 500 payment Low' },
  async (_c, observe) => {
    const r = await get('/api/transactions?limit=100', { as: me.token });
    const by = Object.fromEntries(r.body.transactions.map((t) => [t.transaction_id, t.risk_level]));
    const low = transactions.find((t) => t.amount === 500).transactionId;
    observe({ high: by[expected.highAmountTransaction], medium: by[expected.mediumAmountTransaction], low: by[low] });
    expect(by[expected.highAmountTransaction]).toBe('High');
    expect(by[expected.mediumAmountTransaction]).toBe('Medium');
    expect(by[low]).toBe('Low');
  });

  kase({ ...T, id: 'API-TRANSACTIONS-PAGING-001', priority: 'P3', title: 'Paging clamps limit to 100 and page to at least 1',
    steps: ['GET ?limit=1000&page=0', 'GET ?page=99'], fixtureRef: 'seed:all', expected: 'limit 100, page 1; page 99 returns no rows' },
  async (_c, observe) => {
    const a = await get('/api/transactions?limit=1000&page=0', { as: me.token });
    const b = await get('/api/transactions?page=99', { as: me.token });
    observe({ limit: a.body.limit, page: a.body.page, page99Rows: b.body.transactions.length });
    expect(a.body.limit).toBe(100);
    expect(a.body.page).toBe(1);
    expect(b.body.transactions).toEqual([]);
  });

  kase({ ...T, id: 'API-TRANSACTIONS-SEARCH-INJECTION-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'SQL injection text in payment search is treated as data',
    steps: ["GET /api/transactions?search=%' OR '1'='1"], fixtureRef: null, expected: '200, total 0, no SQL or stack text' },
  async (_c, observe) => {
    const r = await get(`/api/transactions?search=${encodeURIComponent("%' OR '1'='1")}`, { as: me.token });
    observe({ status: r.status, total: r.body?.total, leaks: leaksInternals(r.text) });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(0);
    expect(leaksInternals(r.text)).toEqual([]);
  });
});

describe('cases (read)', () => {
  const I = { ...A, module: 'Cases', feature: 'API-INCIDENTS' };
  kase({ ...I, id: 'API-INCIDENTS-LIST-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'Case list returns the seeded cases with derived risk',
    steps: ['GET /api/incidents'], fixtureRef: 'seed:cases', expected: `${incidents.length} cases; CASE-QA-001 (150,000) is Critical` },
  async (_c, observe) => {
    const r = await get('/api/incidents', { as: me.token });
    const c1 = r.body.cases.find((c) => c.case_id === 'CASE-QA-001');
    observe({ total: r.body.total, c1: c1?.risk_level });
    expect(r.body.total).toBe(incidents.length);
    expect(c1.risk_level).toBe('Critical');
  });

  for (const [key, query, want] of [
    ['STATUS', 'status=Closed', ['CASE-QA-003']],
    ['RISK', 'risk=Medium', ['CASE-QA-002']],
    ['SEARCH', 'search=MED01', ['CASE-QA-002']],
  ]) {
    kase({ ...I, id: `API-INCIDENTS-FILTER-${key}-001`, priority: 'P2', title: `Case list filters by ${key.toLowerCase()}`,
      steps: [`GET /api/incidents?${query}`], fixtureRef: 'seed:cases', expected: `exactly ${want.join(', ')}` },
    async (_c, observe) => {
      const r = await get(`/api/incidents?${query}`, { as: me.token });
      observe(r.body.cases.map((c) => c.case_id));
      expect(r.body.cases.map((c) => c.case_id)).toEqual(want);
      expect(r.body.total).toBe(want.length);
    });
  }

  kase({ ...I, id: 'API-INCIDENTS-DETAIL-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Case detail by case number',
    steps: ['GET /api/incidents/CASE-QA-001'], fixtureRef: 'seed:CASE-QA-001', expected: '200 with suspect MULE01 and status Open' },
  async (_c, observe) => {
    const r = await get('/api/incidents/CASE-QA-001', { as: me.token });
    observe(r.body);
    expect(r.body).toMatchObject({ case_id: 'CASE-QA-001', user_id: 'MULE01', status: 'Open' });
  });

  kase({ ...I, id: 'API-INCIDENTS-DETAIL-UNKNOWN-001', priority: 'P2', title: 'Unknown case number returns 404',
    steps: ['GET /api/incidents/CASE-NOPE'], fixtureRef: null, expected: '404' },
  async (_c, observe) => {
    const r = await get('/api/incidents/CASE-NOPE', { as: me.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(404);
  });
});

describe('stored records: alerts and investigations', () => {
  for (const [feature, module, path, table, seedCount] of [
    ['API-ALERTS', 'Alerts', 'alerts', 'alerts', seedAlerts.length],
    ['API-INVESTIGATIONS', 'Investigations', 'investigations', 'investigations', 1],
  ]) {
    const K = { ...A, module, feature };
    const U = path.toUpperCase();
    kase({ ...K, id: `API-${U}-LIST-001`, priority: 'P2', title: `${module} list returns the stored rows`,
      steps: [`GET /api/${path}`], fixtureRef: `seed:${table}`, expected: `${seedCount} row(s)` },
    async (_c, observe) => {
      const r = await get(`/api/${path}`, { as: me.token });
      observe(`${r.body[path]?.length} rows`);
      expect(r.body[path]).toHaveLength(seedCount);
    });

    kase({ ...K, id: `API-${U}-DETAIL-001`, priority: 'P2', title: `${module} detail by numeric id`,
      steps: [`GET /api/${path}/<first id>`], fixtureRef: `seed:${table}`, expected: '200 with that id' },
    async (_c, observe) => {
      const id = (await sql(`SELECT MIN(id) AS id FROM ${table}`))[0].id;
      const r = await get(`/api/${path}/${id}`, { as: me.token });
      observe(r.body);
      expect(r.body.id).toBe(id);
    });

    kase({ ...K, id: `API-${U}-DETAIL-MISSING-001`, priority: 'P3', title: `${module} detail for a missing id returns 404`,
      steps: [`GET /api/${path}/999999`], fixtureRef: null, expected: '404' },
    async (_c, observe) => {
      const r = await get(`/api/${path}/999999`, { as: me.token });
      observe(`HTTP ${r.status}`);
      expect(r.status).toBe(404);
    });

    kase({ ...K, ...defect(`api/src/routes/${path}.ts (GET /:id)`, 'a non-numeric id reaches Postgres as an integer and fails with 500'),
      id: `API-${U}-DETAIL-TEXT-ID-001`, priority: 'P2',
      title: `${module} detail with a non-numeric id is a client error, not a crash`,
      steps: [`GET /api/${path}/abc`], fixtureRef: null, expected: '400 or 404 with a generic message' },
    async (_c, observe) => {
      const r = await get(`/api/${path}/abc`, { as: me.token });
      observe(`HTTP ${r.status} ${r.text}`);
      expect([400, 404]).toContain(r.status);
    });
  }
});

describe('networks', () => {
  const N = { ...A, module: 'Networks', feature: 'API-NETWORKS' };
  kase({ ...N, id: 'API-NETWORKS-UNKNOWN-001', priority: 'P3', title: 'Network lookup for an unknown element id reports zero nodes', needs: ['neo4j'],
    steps: ['GET /api/networks/no-such-element'], fixtureRef: null, expected: '200 { network_id, nodes: 0 }' },
  async (_c, observe) => {
    const r = await get('/api/networks/no-such-element', { as: me.token });
    observe(r.body);
    expect(r.body).toEqual({ network_id: 'no-such-element', nodes: 0 });
  });

  kase({ ...N, id: 'API-NETWORKS-ELEMENT-001', priority: 'P3', title: 'Network lookup finds a node by its graph element id', needs: ['neo4j'],
    steps: ['Read the elementId of MULE01 from Neo4j', 'GET /api/networks/<elementId>'], fixtureRef: 'seed:MULE01', expected: 'nodes 1' },
  async (_c, observe) => {
    const { cypher } = await import('../lib/qa.mjs');
    const [row] = await cypher('MATCH (a:Account {id: "MULE01"}) RETURN elementId(a) AS id');
    const r = await get(`/api/networks/${encodeURIComponent(row.id)}`, { as: me.token });
    observe(r.body);
    expect(r.body.nodes).toBe(1);
  });

  kase({ ...N, id: 'API-NETWORKS-MONEY-FLOW-001', priority: 'P3', tags: ['regression', 'static-ui'], title: 'Money-flow endpoint returns its placeholder contract',
    steps: ['GET /api/networks/x/money-flow'], fixtureRef: null, expected: '200 { network_id: "x", money_flow: [] } (placeholder: no flow logic exists)' },
  async (_c, observe) => {
    const r = await get('/api/networks/x/money-flow', { as: me.token });
    observe(r.body);
    expect(r.body).toEqual({ network_id: 'x', money_flow: [] });
  });
});

describe('analysis (ML service)', () => {
  const M = { ...A, module: 'Analysis', feature: 'API-ANALYSIS', needs: ['ml'] };
  kase({ ...M, id: 'API-ANALYSIS-GET-001', priority: 'P1', tags: ['regression', 'critical'], title: 'GET analysis returns the ML score for a known account',
    steps: ['GET /api/analysis/MULE01'], fixtureRef: 'seed:MULE01', expected: '200 with id MULE01, a score in [0,1], a risk level and explanations' },
  async (_c, observe) => {
    const r = await get('/api/analysis/MULE01', { as: me.token });
    observe(r.body);
    expect(r.status).toBe(200);
    expect(r.body.id).toBe('MULE01');
    expect(r.body.overall_score).toBeGreaterThanOrEqual(0);
    expect(r.body.overall_score).toBeLessThanOrEqual(1);
    expect(r.body.risk_level).toBeTruthy();
    expect(Array.isArray(r.body.explanations)).toBe(true);
  });

  kase({ ...M, id: 'API-ANALYSIS-GET-UNKNOWN-001', priority: 'P3', title: 'GET analysis for an account the model does not know returns the documented default',
    steps: ['GET /api/analysis/NO-SUCH-ACCOUNT'], fixtureRef: null, expected: '200 { risk_level: Low, overall_score: 0.1, explanations: [] }' },
  async (_c, observe) => {
    const r = await get('/api/analysis/NO-SUCH-ACCOUNT', { as: me.token });
    observe(r.body);
    expect(r.body).toEqual({ id: 'NO-SUCH-ACCOUNT', risk_level: 'Low', overall_score: 0.1, explanations: [] });
  });

  kase({ ...M, id: 'API-ANALYSIS-ACCOUNT-001', priority: 'P2', title: 'POST analysis/account scores a known account',
    steps: ['POST /api/analysis/account { account_id: MULE01 }'], fixtureRef: 'seed:MULE01', expected: '200 with id MULE01' },
  async (_c, observe) => {
    const r = await post('/api/analysis/account', { account_id: 'MULE01' }, { as: me.token });
    observe(r.body);
    expect(r.status).toBe(200);
    expect(r.body.id).toBe('MULE01');
  });

  kase({ ...M, ...defect('api/src/routes/analysis.ts (POST /account)', 'a missing account_id becomes "acc_01", the ML service answers 404 and the API returns 500'),
    id: 'API-ANALYSIS-ACCOUNT-MISSING-001', priority: 'P2',
    title: 'POST analysis/account without an account is a client error', steps: ['POST /api/analysis/account {}'], fixtureRef: null, expected: '400 or 404, not 500' },
  async (_c, observe) => {
    const r = await post('/api/analysis/account', {}, { as: me.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect([400, 404]).toContain(r.status);
  });

  kase({ ...M, id: 'API-ANALYSIS-FAST-SCAN-001', priority: 'P2', title: 'Fast scan summarises the ML result for an account',
    steps: ['POST /api/analysis/fast-scan { query: MULE01 }'], fixtureRef: 'seed:MULE01', expected: '200 success with account_id MULE01, upper-case risk level and indicators' },
  async (_c, observe) => {
    const r = await post('/api/analysis/fast-scan', { query: 'MULE01' }, { as: me.token });
    observe(r.body);
    expect(r.body.success).toBe(true);
    expect(r.body.analysis.account_id).toBe('MULE01');
    expect(r.body.analysis.risk_level).toBe(r.body.analysis.risk_level.toUpperCase());
    expect(Array.isArray(r.body.analysis.indicators)).toBe(true);
  });

  kase({ ...M, ...defect('api/src/routes/analysis.ts (POST /fast-scan)', 'an account unknown to the model makes the ML service answer 404 and the API return 500'),
    id: 'API-ANALYSIS-FAST-SCAN-UNKNOWN-001', priority: 'P2',
    title: 'Fast scan of an unknown account is a client error', steps: ['POST /api/analysis/fast-scan { query: nobody@nowhere }'], fixtureRef: null, expected: '404 (or 400), not 500' },
  async (_c, observe) => {
    const r = await post('/api/analysis/fast-scan', { query: 'nobody@nowhere' }, { as: me.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect([400, 404]).toContain(r.status);
  });

  kase({ ...M, ...defect('api/src/routes/analysis.ts (POST /transaction)', 'calls ML /analyze-transaction, which the ML service does not define, so every request fails with 500'),
    id: 'API-ANALYSIS-TRANSACTION-001', priority: 'P2',
    title: 'POST analysis/transaction analyses a seeded payment', steps: [`POST /api/analysis/transaction { transaction_id: ${transactions[0].transactionId} }`],
    fixtureRef: `seed:${transactions[0].transactionId}`, expected: '200 with a risk result' },
  async (_c, observe) => {
    const r = await post('/api/analysis/transaction', { transaction_id: transactions[0].transactionId }, { as: me.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect(r.status).toBe(200);
  });

  kase({ ...M, ...defect('api/src/routes/analysis.ts (POST /network)', 'calls ML /analyze-network, which the ML service does not define, so every request fails with 500'),
    id: 'API-ANALYSIS-NETWORK-001', priority: 'P2',
    title: 'POST analysis/network analyses a network', steps: ['POST /api/analysis/network { network_id: MULE01 }'], fixtureRef: 'seed:MULE01', expected: '200 with a risk result' },
  async (_c, observe) => {
    const r = await post('/api/analysis/network', { network_id: 'MULE01' }, { as: me.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect(r.status).toBe(200);
  });

  kase({ ...M, id: 'API-ANALYSIS-ERROR-BODY-001', priority: 'P2', tags: ['security', 'regression'], title: 'Analysis failures return a generic message without internals',
    steps: ['POST /api/analysis/network {} (fails today)'], fixtureRef: null, expected: 'body is { error: "Server error" } with no stack, path or SQL' },
  async (_c, observe) => {
    const r = await post('/api/analysis/network', {}, { as: me.token });
    observe({ status: r.status, body: r.text, leaks: leaksInternals(r.text) });
    expect(leaksInternals(r.text)).toEqual([]);
  });
});

describe('activity is recorded for reads', () => {
  const L = { ...A, module: 'Profile', feature: 'API-ME' };
  kase({ ...L, id: 'API-ME-ACTIVITY-VIEW-ACCOUNT-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Viewing an account adds view_account to the viewer\'s log with the client name',
    steps: ['GET /api/accounts/V01 with X-Client: qa-suite', 'GET /api/me/activity'], fixtureRef: 'seed:V01', expected: 'entry { action: view_account, target: V01, client: qa-suite }' },
  async (_c, observe) => {
    await get('/api/accounts/V01', { as: me.token, headers: { 'X-Client': 'qa-suite' } });
    const entry = await waitFor(async () => (await get('/api/me/activity', { as: me.token })).body.entries.find((e) => e.action === 'view_account' && e.target === 'V01'));
    observe(entry);
    expect(entry).toMatchObject({ action: 'view_account', target: 'V01', client: 'qa-suite' });
  });

  kase({ ...L, id: 'API-ME-ACTIVITY-FAILED-NOT-LOGGED-001', priority: 'P3', title: 'A failed lookup is not recorded',
    steps: ['GET /api/accounts/lookup?q=ZZ-NONE (404)', 'GET /api/me/activity'], fixtureRef: null, expected: 'no check_upi entry for ZZ-NONE' },
  async (_c, observe) => {
    await get('/api/accounts/lookup?q=ZZ-NONE', { as: me.token });
    await new Promise((r) => setTimeout(r, 500));
    const r = await get('/api/me/activity', { as: me.token });
    const hit = r.body.entries.find((e) => e.target === 'ZZ-NONE');
    observe(hit ?? 'none');
    expect(hit).toBeUndefined();
  });

  kase({ ...L, id: 'API-ME-SUMMARY-RECENT-ACCOUNTS-001', priority: 'P2', title: 'Summary lists recently viewed accounts with their risk',
    steps: ['GET /api/accounts/MULE01', 'GET /api/me/summary'], fixtureRef: 'seed:MULE01', expected: 'recentAccounts includes MULE01 with a tier' },
  async (_c, observe) => {
    await get('/api/accounts/MULE01', { as: me.token });
    const s = await waitFor(async () => {
      const b = (await get('/api/me/summary', { as: me.token })).body;
      return b.recentAccounts.some((a) => a.accountId === 'MULE01') && b;
    });
    observe(s.recentAccounts);
    expect(s.recentAccounts.find((a) => a.accountId === 'MULE01').tier).toBeTruthy();
  });
});
