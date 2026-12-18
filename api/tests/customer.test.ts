import { afterAll, describe, expect, it } from 'vitest';
import { api, as, db, grant } from './helpers';
import { cust, customerWithPhone, register } from './customerHelpers';
import { lastSimulatedSms } from '../src/lib/sms';

describe('Customer identity and portal guards (C1)', () => {
  afterAll(async () => {
    await db(`DELETE FROM phone_challenges WHERE customer_id IN (SELECT id FROM customers WHERE firebase_uid LIKE 'c1-%')`);
    await db(`DELETE FROM report_limits WHERE subject LIKE 'phone_otp:%'`);
    await db(`DELETE FROM customers WHERE firebase_uid LIKE 'c1-%'`);
    await db(`DELETE FROM users WHERE firebase_uid LIKE 'c1-%'`);
  });

  it('refuses requests with no token or a bad token', async () => {
    await api().get('/api/customer/me').expect(401);
    await api().get('/api/customer/me').set({ Authorization: 'Bearer forged' }).expect(401);
    await api().post('/api/auth/customer/register-complete').send({}).expect(401);
  });

  it('a signed-in person with no customer row is told to register', async () => {
    const res = await api().get('/api/customer/me').set(cust('c1-nobody')).expect(403);
    expect(res.body.code).toBe('not_a_customer');
  });

  it('registers a customer, once, and ignores any role the client sends', async () => {
    const first = await api().post('/api/auth/customer/register-complete').set(cust('c1-a')).send({ displayName: 'Asha Rao', role: 'admin' }).expect(201);
    expect(first.body.created).toBe(true);
    await api().post('/api/auth/customer/register-complete').set(cust('c1-a')).send({ displayName: 'Asha Rao' }).expect(200);
    expect((await db(`SELECT COUNT(*)::int AS n FROM customers WHERE firebase_uid = 'c1-a'`)).rows[0].n).toBe(1);
    expect((await db(`SELECT COUNT(*)::int AS n FROM users WHERE firebase_uid = 'c1-a'`)).rows[0].n).toBe(0);
    const me = await api().get('/api/customer/me').set(cust('c1-a')).expect(200);
    expect(me.body).toMatchObject({ email: 'c1-a@test.local', displayName: 'Asha Rao', phoneVerified: false });
    expect(me.body).not.toHaveProperty('role');
  });

  it('an unverified email can register but cannot use the service', async () => {
    await api().post('/api/auth/customer/register-complete').set({ Authorization: 'Bearer unverified:c1-unv' }).send({}).expect(201);
    const res = await api().get('/api/customer/me').set({ Authorization: 'Bearer unverified:c1-unv' }).expect(403);
    expect(res.body.code).toBe('email_not_verified');
  });

  it('a staff account cannot call customer routes or register as a customer', async () => {
    await grant('c1-staff', 'investigator');
    const res = await api().get('/api/customer/me').set(cust('c1-staff')).expect(403);
    expect(res.body.code).toBe('staff_account');
    await register('c1-staff').expect(409);
    expect((await db(`SELECT COUNT(*)::int AS n FROM customers WHERE firebase_uid = 'c1-staff'`)).rows[0].n).toBe(0);
  });

  it('a customer token is refused on every staff route and makes no staff row', async () => {
    for (const path of ['/api/me', '/api/accounts', '/api/incidents', '/api/alerts', '/api/dashboard/stats']) {
      const res = await api().get(path).set(cust('c1-a')).expect(403);
      expect(res.body.code).toBe('customer_account');
    }
    expect((await db(`SELECT COUNT(*)::int AS n FROM users WHERE firebase_uid = 'c1-a'`)).rows[0].n).toBe(0);
  });

  it('verifies the phone with a code from the simulated SMS, never from the API', async () => {
    await register('c1-p').expect(201);
    const start = await api().post('/api/customer/me/phone/start').set(cust('c1-p')).send({ phone: '98765 43210' }).expect(202);
    expect(JSON.stringify(start.body)).not.toMatch(/\d{6}/);
    const code = /code is (\d{6})/.exec(lastSimulatedSms('+919876543210')!.text)![1];
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await api().post('/api/customer/me/phone/confirm').set(cust('c1-p')).send({ code: wrong }).expect(400)).body.code).toBe('otp_wrong');
    const ok = await api().post('/api/customer/me/phone/confirm').set(cust('c1-p')).send({ code }).expect(200);
    expect(ok.body).toEqual({ phone: '+919876543210', phoneVerified: true });
    expect((await api().get('/api/customer/me').set(cust('c1-p'))).body.phoneVerified).toBe(true);
    const stored = (await db(`SELECT otp_hash FROM phone_challenges WHERE customer_id = (SELECT id FROM customers WHERE firebase_uid = 'c1-p')`)).rows;
    expect(stored.every((r) => r.otp_hash !== code)).toBe(true);
  });

  it('locks a code after 3 wrong tries and refuses an expired one', async () => {
    await register('c1-q').expect(201);
    await api().post('/api/customer/me/phone/start').set(cust('c1-q')).send({ phone: '9123456780' }).expect(202);
    const code = /code is (\d{6})/.exec(lastSimulatedSms('+919123456780')!.text)![1];
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i++) await api().post('/api/customer/me/phone/confirm').set(cust('c1-q')).send({ code: wrong }).expect(400);
    expect((await api().post('/api/customer/me/phone/confirm').set(cust('c1-q')).send({ code }).expect(429)).body.code).toBe('otp_locked');
    await api().post('/api/customer/me/phone/start').set(cust('c1-q')).send({ phone: '9123456780' }).expect(202);
    await db(`UPDATE phone_challenges SET expires_at = now() - interval '1 minute' WHERE customer_id = (SELECT id FROM customers WHERE firebase_uid = 'c1-q') AND consumed_at IS NULL`);
    const code2 = /code is (\d{6})/.exec(lastSimulatedSms('+919123456780')!.text)![1];
    expect((await api().post('/api/customer/me/phone/confirm').set(cust('c1-q')).send({ code: code2 }).expect(400)).body.code).toBe('otp_expired');
  });

  it('one verified number belongs to one customer, and bad numbers are refused', async () => {
    await customerWithPhone('c1-r', '9000000001');
    await register('c1-s').expect(201);
    expect((await api().post('/api/customer/me/phone/start').set(cust('c1-s')).send({ phone: '9000000001' }).expect(409)).body.code).toBe('phone_taken');
    await api().post('/api/customer/me/phone/start').set(cust('c1-s')).send({ phone: '12345' }).expect(400);
  });

  it('"sign out everywhere" refuses older tokens but not new ones', async () => {
    await register('c1-t').expect(201);
    await api().get('/api/customer/me').set(cust('c1-t', 30)).expect(200);
    await api().post('/api/customer/me/sessions/revoke').set(cust('c1-t')).expect(200);
    expect((await api().get('/api/customer/me').set(cust('c1-t', 30)).expect(401)).body.code).toBe('session_revoked');
    await api().get('/api/customer/me').set(cust('c1-t')).expect(200);
  });

  it('a deactivated customer is locked out', async () => {
    await register('c1-u').expect(201);
    await api().post('/api/customer/me/deactivate').set(cust('c1-u')).expect(200);
    expect((await api().get('/api/customer/me').set(cust('c1-u')).expect(403)).body.code).toBe('account_disabled');
  });

  it('allows the portal origin on customer routes only', async () => {
    const portal = 'http://localhost:5174';
    const ok = await api().options('/api/customer/me').set({ Origin: portal, 'Access-Control-Request-Method': 'GET' });
    expect(ok.headers['access-control-allow-origin']).toBe(portal);
    const staff = await api().options('/api/me').set({ Origin: portal, 'Access-Control-Request-Method': 'GET' });
    expect(staff.headers['access-control-allow-origin']).not.toBe(portal);
  });

  it('staff routes still work for staff', async () => {
    await grant('c1-staff2', 'investigator');
    await api().get('/api/me').set(as('c1-staff2')).expect(200);
  });
});
