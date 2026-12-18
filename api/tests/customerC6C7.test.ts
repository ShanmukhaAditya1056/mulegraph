import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createServer, Server as HttpServer } from 'http';
import { AddressInfo } from 'net';
import { io as connect } from 'socket.io-client';
import { api, as, db, grant } from './helpers';
import { cust, customerWithPhone } from './customerHelpers';
import * as email from '../src/lib/email';
import { sendPendingEmails } from '../src/lib/customerNotify';
import { attachRealtime, caseRooms, customerRoom, emit } from '../src/realtime';
import customerRoutes, { registrationRoutes } from '../src/routes/customer';
import accountRoutes from '../src/routes/customerAccount';
import reportRoutes from '../src/routes/customerReports';
import reviewRoutes from '../src/routes/reportReview';

/** Customer notifications, messages with the bank, privacy. The first block is the whole journey, in order. */
let org: number, ref: string;
const who = () => cust('c67-a');
const bank = () => as('c67-bank');
const notices = async () => (await api().get('/api/customer/notifications').set(who()).expect(200)).body;
const report = {
  utr: 'C67UTR000001', amount: 900, sender: 'c67@c67bank', receiver: 'x@okaxis', scam_type: 'other', declaration: true, captcha_token: 'good',
};

beforeAll(async () => {
  org = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('C67 Bank', '{c67bank}') RETURNING id`)).rows[0].id;
  await grant('c67-bank', 'bank_analyst', org);
  await grant('c67-inv', 'investigator', org);
  await grant('c67-admin', 'admin');
  await customerWithPhone('c67-a', '9000067001');
  await customerWithPhone('c67-b', '9000067002');
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await db(`DELETE FROM complaint_transactions WHERE complaint_id IN (SELECT id FROM complaints WHERE org_id = $1)`, [org]);
  await db('DELETE FROM complaints WHERE org_id = $1', [org]);
  await db(`DELETE FROM phone_challenges WHERE customer_id IN (SELECT id FROM customers WHERE firebase_uid LIKE 'c67-%')`);
  await db(`DELETE FROM customers WHERE firebase_uid LIKE 'c67-%'`);
  await db(`DELETE FROM report_limits WHERE subject LIKE 'report_%' OR subject LIKE 'message:%'`);
});

describe('journey: report, review, messages, export, erasure', () => {
  it('records consent for email updates once', async () => {
    await api().put('/api/customer/me/preferences').set(who()).send({ emailUpdates: true }).expect(200);
    await api().put('/api/customer/me/preferences').set(who()).send({ emailUpdates: true }).expect(200);
    expect((await api().get('/api/customer/me').set(who())).body.emailUpdates).toBe(true);
    expect((await db(`SELECT COUNT(*)::int AS n FROM customer_consents k JOIN customers c ON c.id = k.customer_id WHERE c.firebase_uid = 'c67-a'`)).rows[0].n).toBe(1);
  });

  it('tells the customer their report was received', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true })));
    const r = await api().post('/api/customer/reports').set({ ...who(), 'Idempotency-Key': 'c67-key-0001' })
      .send({ ...report, bank_org_id: org, paid_at: new Date(Date.now() - 3600_000).toISOString() }).expect(201);
    ref = r.body.ref;
    const n = await notices();
    expect(n.unread).toBe(1);
    expect(n.notifications[0]).toMatchObject({ ref, title: 'Report received' });
  });

  it('retries a failed email and then stops', async () => {
    const send = vi.spyOn(email, 'sendSimulatedEmail').mockRejectedValue(new Error('down'));
    for (let i = 0; i < 4; i++) await sendPendingEmails();
    expect(send).toHaveBeenCalledTimes(3);
    const row = (await db('SELECT email_status, email_attempts FROM customer_notifications WHERE ref = $1', [ref])).rows[0];
    expect(row).toEqual({ email_status: 'failed', email_attempts: 3 });
  });

  it('carries a question to the bank and the answer back', async () => {
    await api().post(`/api/customer/reports/${ref}/messages`).set(who()).send({ body: 'Any news?' }).expect(201);
    const list = (await api().get('/api/customer-reports?status=submitted').set(bank()).expect(200)).body.reports;
    expect(list.find((x: any) => x.ref === ref).awaiting_reply).toBe(true);
    await api().post(`/api/customer-reports/${ref}/messages`).set(bank()).send({ body: 'We are checking.' }).expect(201);
    const seen = (await api().get(`/api/customer/reports/${ref}/messages`).set(who()).expect(200)).body.messages;
    expect(seen.map((m: any) => [m.fromBank, m.body])).toEqual([[false, 'Any news?'], [true, 'We are checking.']]);
    expect(JSON.stringify(seen)).not.toMatch(/staffName|c67-bank/);
    expect((await notices()).notifications[0].title).toBe('Your bank replied');
  });

  it('keeps one customer away from another, and only the bank desk replies', async () => {
    await api().get(`/api/customer/reports/${ref}/messages`).set(cust('c67-b')).expect(404);
    await api().post(`/api/customer/reports/${ref}/messages`).set(cust('c67-b')).send({ body: 'hi' }).expect(404);
    expect((await api().get('/api/customer/notifications').set(cust('c67-b'))).body.notifications).toEqual([]);
    await api().post(`/api/customer-reports/${ref}/messages`).set(as('c67-inv')).send({ body: 'hi' }).expect(403);
    await api().get('/api/customer/notifications').set(bank()).expect(403);
    await api().get('/api/admin/deletion-requests').set(bank()).expect(403);
  });

  it("exports only what is the customer's to see", async () => {
    const out = (await api().get('/api/customer/me/export').set(who()).expect(200)).body;
    expect(out.reports).toHaveLength(1);
    expect(out.messages).toHaveLength(2);
    expect(JSON.stringify(out)).not.toMatch(/trust_level|match_status|review_note|firebase/);
  });

  it('holds erasure while a report waits, then erases the person and keeps the report', async () => {
    await api().post('/api/customer/me/deletion').set(who()).expect(202);
    await api().post('/api/customer/me/deletion').set(who()).expect(202);
    const all = (await api().get('/api/admin/deletion-requests').set(as('c67-admin')).expect(200)).body.requests;
    const pending = all.filter((x: any) => x.status === 'pending');
    expect(pending).toHaveLength(1);
    expect(pending[0].held).toBe(true);
    const erase = () => api().post(`/api/admin/deletion-requests/${pending[0].id}`).set(as('c67-admin')).send({ decision: 'erase' });
    await erase().expect(409);
    await api().post(`/api/customer-reports/${ref}/review`).set(bank()).send({ decision: 'reject', note: 'Not our payment' }).expect(200);
    await erase().expect(200);
    const c = (await db(`SELECT email, phone, display_name, active FROM customers WHERE firebase_uid = 'c67-a'`)).rows[0];
    expect(c).toMatchObject({ phone: null, display_name: 'Erased customer', active: false });
    expect(c.email).toMatch(/@erased\.invalid$/);
    expect((await db('SELECT COUNT(*)::int AS n FROM complaints WHERE ref = $1', [ref])).rows[0].n).toBe(1);
    await api().get('/api/customer/me').set(who()).expect(403);
  });
});

describe('customer live updates', () => {
  let server: HttpServer;
  beforeAll(async () => {
    server = createServer();
    attachRealtime(server, 'http://localhost:5173');
    await new Promise<void>((r) => server.listen(0, r));
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("reaches only that customer's room, never an institutional one", async () => {
    const id = (await db(`SELECT id FROM customers WHERE firebase_uid = 'c67-b'`)).rows[0].id;
    const socket = connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { transports: ['websocket'], reconnection: false, auth: { token: 'verified:c67-b' } });
    await new Promise<void>((ok, fail) => { socket.on('connect', () => ok()); socket.on('connect_error', fail); });
    const got: string[] = [];
    socket.onAny((e) => got.push(e));
    emit('case_created', {}, caseRooms(org));
    emit('notification', {}, [customerRoom(id)]);
    await new Promise((r) => setTimeout(r, 300));
    socket.close();
    expect(got).toEqual(['notification']);
  });
});

describe('openapi.json', () => {
  it('lists exactly the customer and report-review routes', () => {
    const mounted: [string, any][] = [
      ['/api/auth/customer', registrationRoutes], ['/api/customer', customerRoutes], ['/api/customer', accountRoutes],
      ['/api/customer/reports', reportRoutes], ['/api/customer-reports', reviewRoutes],
    ];
    const actual = mounted.flatMap(([base, router]) => router.stack.filter((l: any) => l.route).flatMap((l: any) =>
      Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${(base + l.route.path).replace(/\/$/, '').replace(/:(\w+)/g, '{$1}')}`)));
    const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '../openapi.json'), 'utf8'));
    const listed = Object.entries(spec.paths).flatMap(([p, ops]: [string, any]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
    expect(listed.sort()).toEqual([...new Set(actual)].sort());
  });
});
