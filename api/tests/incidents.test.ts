import { describe, it, expect, vi } from 'vitest';
import * as realtime from '../src/realtime';
import { api, as } from './helpers';
import { MULE } from './setup/fixtures';

describe('Opening a case', () => {
  it('creates the case, credits the investigator and tells live clients', async () => {
    const emit = vi.spyOn(realtime, 'emit');
    const res = await api()
      .post('/api/incidents')
      .set(as('case-anna'))
      .send({ user_id: MULE, incident_type: 'Money mule', description: 'Fan-in then quick cash-out', reported_amount: 100000 });
    expect(res.status).toBe(201);
    expect(res.body.case_id).toMatch(/^CAS-\d{4}$/);
    expect(res.body.created_by_name).toBe('Tester case-anna');
    expect(res.body.status).toBe('Open');
    expect(emit).toHaveBeenCalledWith('case_created', { case_id: res.body.case_id }, realtime.caseRooms(res.body.org_id));
  });

  it('accepts the web form sending the amount as text, or leaving it empty', async () => {
    const asText = await api().post('/api/incidents').set(as('case-web')).send({ user_id: MULE, incident_type: 'Fraud', reported_amount: '2500' });
    expect(asText.status).toBe(201);
    expect(parseFloat(asText.body.reported_amount)).toBe(2500);
    const empty = await api().post('/api/incidents').set(as('case-web')).send({ user_id: MULE, incident_type: 'Fraud', reported_amount: '' });
    expect(empty.status).toBe(201);
  });

  it.each([
    ['no suspect', { incident_type: 'Fraud' }],
    ['no case type', { user_id: MULE }],
    ['blank suspect', { user_id: '   ', incident_type: 'Fraud' }],
    ['negative amount', { user_id: MULE, incident_type: 'Fraud', reported_amount: -5 }],
    ['amount that is not a number', { user_id: MULE, incident_type: 'Fraud', reported_amount: 'lots' }],
    ['suspect ID too long', { user_id: 'X'.repeat(101), incident_type: 'Fraud' }],
    ['wrong types', { user_id: 42, incident_type: ['Fraud'] }],
  ])('refuses a case with %s (400)', async (_name, body) => {
    const res = await api().post('/api/incidents').set(as('case-bad')).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });
});

describe('Case lists', () => {
  it('"mine" shows only cases the investigator opened', async () => {
    await api().post('/api/incidents').set(as('case-owner')).send({ user_id: MULE, incident_type: 'Owner case' }).expect(201);
    await api().post('/api/incidents').set(as('case-other')).send({ user_id: MULE, incident_type: 'Other case' }).expect(201);
    const mine = await api().get('/api/incidents?mine=true').set(as('case-owner')).expect(200);
    expect(mine.body.total).toBe(1);
    expect(mine.body.cases[0].incident_type).toBe('Owner case');
    const all = await api().get('/api/incidents').set(as('case-owner')).expect(200);
    expect(all.body.total).toBeGreaterThanOrEqual(2);
  });

  it('keeps page and size in range', async () => {
    const res = await api().get('/api/incidents?page=-1&limit=0').set(as('case-owner')).expect(200);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(20);
    const big = await api().get('/api/incidents?limit=99999').set(as('case-owner')).expect(200);
    expect(big.body.limit).toBe(100);
  });

  it('returns 404 for a case that does not exist', async () => {
    await api().get('/api/incidents/CAS-0000').set(as('case-owner')).expect(404);
  });
});
