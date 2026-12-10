import { describe, it, expect } from 'vitest';
import { api, as, activityOf, waitFor } from './helpers';
import { MULE } from './setup/fixtures';

describe('Activity log', () => {
  it('records an account view with the client it came from', async () => {
    await api().get(`/api/accounts/${MULE}`).set(as('act-view')).expect(200);
    const rows = await waitFor(async () => {
      const r = await activityOf('act-view');
      return r.length ? r : null;
    });
    expect(rows).toEqual([{ action: 'view_account', target: MULE, client: 'android' }]);
  });

  it('records a search only when there is search text', async () => {
    await api().get('/api/accounts/search').set(as('act-search')).expect(200);
    await api().get('/api/accounts/search?q=mule').set(as('act-search')).expect(200);
    const rows = await waitFor(async () => {
      const r = await activityOf('act-search');
      return r.length ? r : null;
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(await activityOf('act-search')).toEqual([{ action: 'search', target: 'mule', client: 'android' }]);
    expect(rows.length).toBe(1);
  });

  it('does not record failed requests', async () => {
    await api().get('/api/accounts/lookup?q=nobody@nowhere').set(as('act-fail')).expect(404);
    await new Promise((r) => setTimeout(r, 300));
    expect(await activityOf('act-fail')).toEqual([]);
  });

  it('records opening and viewing a case', async () => {
    const created = await api()
      .post('/api/incidents')
      .set(as('act-case'))
      .send({ user_id: MULE, incident_type: 'Money mule', reported_amount: 5000 })
      .expect(201);
    const caseId = created.body.case_id;
    await api().get(`/api/incidents/${caseId}`).set(as('act-case')).expect(200);
    const rows = await waitFor(async () => {
      const r = await activityOf('act-case');
      return r.length >= 2 ? r : null;
    });
    expect(rows.map((r) => [r.action, r.target])).toEqual([
      ['open_case', caseId],
      ['view_case', caseId],
    ]);
  });

  it('accepts sign_in and share_report from the app and refuses anything else', async () => {
    await api().post('/api/me/activity').set(as('act-client')).send({ action: 'sign_in', device: 'Android app' }).expect(201);
    await api().post('/api/me/activity').set(as('act-client')).send({ action: 'share_report', target: MULE }).expect(201);
    const bad = await api().post('/api/me/activity').set(as('act-client')).send({ action: 'view_account', target: 'X' });
    expect(bad.status).toBe(400);
    const forged = await api().post('/api/me/activity').set(as('act-client')).send({ action: 'delete_logs' });
    expect(forged.status).toBe(400);
    expect((await activityOf('act-client')).map((r) => r.action)).toEqual(['sign_in', 'share_report']);
  });

  it('shows each investigator only their own activity', async () => {
    await api().post('/api/me/activity').set(as('act-alice')).send({ action: 'sign_in' }).expect(201);
    await api().post('/api/me/activity').set(as('act-bob')).send({ action: 'share_report', target: 'BOB-ONLY' }).expect(201);
    const alice = await api().get('/api/me/activity').set(as('act-alice')).expect(200);
    expect(alice.body.total).toBe(1);
    expect(alice.body.entries.map((e: any) => e.action)).toEqual(['sign_in']);
    expect(JSON.stringify(alice.body)).not.toContain('BOB-ONLY');
  });

  it('pages activity newest first within safe limits', async () => {
    for (let i = 0; i < 3; i++) {
      await api().post('/api/me/activity').set(as('act-page')).send({ action: 'share_report', target: `R${i}` }).expect(201);
    }
    const page = await api().get('/api/me/activity?limit=2&offset=0').set(as('act-page')).expect(200);
    expect(page.body.total).toBe(3);
    expect(page.body.entries.map((e: any) => e.target)).toEqual(['R2', 'R1']);
    const huge = await api().get('/api/me/activity?limit=100000&offset=-5').set(as('act-page')).expect(200);
    expect(huge.body.entries.length).toBe(3);
  });

  it('summarises cases, viewed accounts, shared reports and sign-ins', async () => {
    await api().get(`/api/accounts/${MULE}`).set(as('act-sum')).expect(200);
    await api().post('/api/incidents').set(as('act-sum')).send({ user_id: MULE, incident_type: 'Money mule' }).expect(201);
    await api().post('/api/me/activity').set(as('act-sum')).send({ action: 'share_report', target: MULE }).expect(201);
    await api().post('/api/me/activity').set(as('act-sum')).send({ action: 'sign_in', device: 'Android app' }).expect(201);
    await waitFor(async () => (await activityOf('act-sum')).length >= 4);
    const res = await api().get('/api/me/summary').set(as('act-sum')).expect(200);
    expect(res.body.casesByStatus.reduce((s: number, r: any) => s + r.n, 0)).toBe(1);
    expect(res.body.recentAccounts[0]).toMatchObject({ accountId: MULE, tier: 'high' });
    expect(res.body.reportsShared).toBe(1);
    expect(res.body.signIns[0]).toMatchObject({ client: 'android', device: 'Android app' });
  });
});
