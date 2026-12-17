import { describe, it, expect } from 'vitest';
import { api, as } from './helpers';
import { MULE, MULE_UPI, MULE_RECEIVED, MULE_SENT } from './setup/fixtures';

const me = as('accounts-tester');

describe('Suspect ranking', () => {
  it('ranks accounts by score, highest first, with tier counts that add up', async () => {
    const res = await api().get('/api/accounts/search?limit=50').set(me).expect(200);
    const scores = res.body.accounts.map((a: any) => a.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    const { high, medium, low } = res.body.counts;
    expect(high + medium + low).toBe(res.body.total);
    expect(res.body.accounts[0].accountId).toBe(MULE);
  });

  it('flags the fixture mule as High risk and explains why', async () => {
    const res = await api().get('/api/accounts/search?tier=high').set(me).expect(200);
    expect(res.body.accounts.map((a: any) => a.accountId)).toEqual([MULE]);
    const mule = res.body.accounts[0];
    expect(mule.score).toBeGreaterThanOrEqual(70);
    expect(mule.reasons[0]).toBe('ML model: 90% likely a mule');
    expect(mule.reasons).toContain('10 senders');
    expect(mule.upiId).toBe('mu****@okaxis'); // lists never show a full UPI ID
  });

  it('puts MED01 in Medium and an ordinary account in Low', async () => {
    const medium = await api().get('/api/accounts/search?tier=medium').set(me).expect(200);
    expect(medium.body.accounts.map((a: any) => a.accountId)).toEqual(['MED01']);
    const low = await api().get('/api/accounts/search?tier=low&q=N0').set(me).expect(200);
    expect(low.body.accounts.every((a: any) => a.tier === 'low')).toBe(true);
    expect(low.body.total).toBe(2);
  });

  it('matches part of an account ID or UPI ID, case-insensitively', async () => {
    const byUpi = await api().get('/api/accounts/search?q=OKAXIS').set(me).expect(200);
    expect(byUpi.body.accounts.map((a: any) => a.accountId)).toEqual([MULE]);
  });

  it('keeps page sizes within 1 to 50', async () => {
    const big = await api().get('/api/accounts/search?limit=100000').set(me).expect(200);
    expect(big.body.accounts.length).toBeLessThanOrEqual(50);
    const tiny = await api().get('/api/accounts/search?limit=-3&offset=-10').set(me).expect(200);
    expect(tiny.body.accounts.length).toBe(1);
  });

  it('ignores an unknown tier instead of failing', async () => {
    const res = await api().get('/api/accounts/search?tier=extreme').set(me).expect(200);
    expect(res.body.total).toBeGreaterThan(0);
  });
});

describe('Check a UPI ID', () => {
  it('resolves an account ID', async () => {
    const res = await api().get(`/api/accounts/lookup?q=${MULE}`).set(me).expect(200);
    expect(res.body.account_id).toBe(MULE);
  });

  it('resolves a UPI ID in any letter case to the sending account', async () => {
    const res = await api().get('/api/accounts/lookup?q=MULE01@OKAXIS').set(me).expect(200);
    expect(res.body.account_id).toBe(MULE);
  });

  it('returns 404 for an unknown ID and 400 for empty input', async () => {
    await api().get('/api/accounts/lookup?q=ghost@upi').set(me).expect(404);
    await api().get('/api/accounts/lookup?q=%20').set(me).expect(400);
  });
});

describe('Account details', () => {
  it('adds up money in and out from the payments', async () => {
    const res = await api().get(`/api/accounts/${MULE}`).set(me).expect(200);
    expect(parseFloat(res.body.stats.total_inflow)).toBe(MULE_RECEIVED);
    expect(parseFloat(res.body.stats.total_outflow)).toBe(MULE_SENT);
    expect(res.body.stats.unique_senders).toBe(10);
    expect(res.body.stats.unique_receivers).toBe(1);
    expect(res.body.stats.total_tx).toBe(20);
    expect(res.body.risk.tier).toBe('high');
    expect(res.body.upi_id).toBe(MULE_UPI);
  });

  it('still answers when the graph database is down', async () => {
    const res = await api().get('/api/accounts/N01').set(me).expect(200);
    expect(res.body.stats.total_tx).toBe(1);
  });

  it('returns 404 for an account with no payments', async () => {
    for (const path of ['', '/network', '/timeline']) await api().get(`/api/accounts/NOBODY${path}`).set(me).expect(404);
  });
});

describe('Payments list', () => {
  it('pages payments and keeps page and size in range', async () => {
    const res = await api().get('/api/transactions?page=0&limit=100000').set(me).expect(200);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(100);
    expect(res.body.total).toBe(28);
    const p2 = await api().get('/api/transactions?page=2&limit=10').set(me).expect(200);
    expect(p2.body.transactions.length).toBe(10);
    expect(p2.body.totalPages).toBe(3);
  });

  it('filters by account ID', async () => {
    const res = await api().get('/api/transactions?search=MED01').set(me).expect(200);
    expect(res.body.total).toBe(7);
  });
});
