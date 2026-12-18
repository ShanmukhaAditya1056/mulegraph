import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, as, db, grant } from './helpers';
import { cust, customerWithPhone } from './customerHelpers';

/**
 * Customer scam reports: a customer files a report and leaves; the bank desk verifies it.
 * Accounts and payments below are CRA* (CR Bank Alpha's customers) and CRMULE (the payee).
 */
let alpha: number, beta: number;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('not a real picture, but it starts like one')]);
const EXE = Buffer.concat([Buffer.from('MZ'), Buffer.from('this is a program renamed to .png')]);

const pay = (id: string, from: string, to: string, amount: number) =>
  db(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
      VALUES ($1, $2, $3, $4, now() - interval '30 minutes', $5, 'P2P', 'custreport')`, [id, from, to, amount, `${from.toLowerCase()}@cralpha`]);

let n = 0;
const body = (over: object = {}) => ({
  bank_org_id: alpha, utr: `CRUTR${String(++n).padStart(8, '0')}`, amount: 5000, paid_at: new Date(Date.now() - 3600_000).toISOString(),
  sender: 'cra1@cralpha', receiver: 'crmule@okaxis', scam_type: 'task_scam', description: 'Told to pay for a task', declaration: true, captcha_token: 'good', ...over,
});
const file = (uid: string, b: object, key = `key-${Math.random().toString(36).slice(2)}-xx`) =>
  api().post('/api/customer/reports').set({ ...cust(uid), 'Idempotency-Key': key }).send(b);
const upload = (uid: string, ref: string, data: Buffer, name = 'shot.png') =>
  api().post(`/api/customer/reports/${ref}/evidence?name=${name}`).set({ ...cust(uid), 'Content-Type': 'image/png' }).send(data);

const phones: Record<string, string> = {};
let phoneSeq = 0;
/** A registered customer with a verified phone, once per uid. */
const customer = async (uid: string) => {
  if (!phones[uid]) { phones[uid] = `90000${String(11100 + ++phoneSeq)}`; await customerWithPhone(uid, phones[uid]); }
  return uid;
};

beforeAll(async () => {
  alpha = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('CR Bank Alpha', '{cralpha}') RETURNING id`)).rows[0].id;
  beta = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('CR Bank Beta', '{crbeta}') RETURNING id`)).rows[0].id;
  await grant('cr-alpha-bank', 'bank_analyst', alpha);
  await grant('cr-alpha-sup', 'supervisor', alpha);
  await grant('cr-alpha-inv', 'investigator', alpha);
  await grant('cr-beta-bank', 'bank_analyst', beta);
  await grant('cr-auditor', 'auditor');
  await pay('CRPAY0001', 'CRA1', 'CRMULE', 5000);
  await pay('CRPAY0002', 'CRA1', 'CRMULE', 7000);
  // The scammer's account has paid from this UPI ID, which is how a typed UPI ID is tied to the account.
  await db(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
            VALUES ('CRPAY0009', 'CRMULE', 'CRMULE9', 10, now() - interval '10 minutes', 'crmule@okaxis', 'P2P', 'custreport')`);
});

beforeEach(() => {
  // Cloudflare is replaced: the token "good" passes, anything else fails.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const token = new URLSearchParams(String((init as RequestInit).body)).get('response');
    return new Response(JSON.stringify({ success: token === 'good' }), { status: 200 });
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db(`DELETE FROM report_limits WHERE subject LIKE 'report_%'`);
});

afterAll(async () => {
  await db('TRUNCATE report_evidence_views');
  await db(`DELETE FROM report_evidence WHERE complaint_id IN (SELECT id FROM complaints WHERE source = 'customer')`);
  await db(`DELETE FROM complaint_transactions WHERE complaint_id IN (SELECT id FROM complaints WHERE source = 'customer')`);
  await db(`UPDATE complaints SET case_id = NULL WHERE source = 'customer'`);
  await db(`DELETE FROM complaints WHERE source = 'customer'`);
  await db(`DELETE FROM alerts WHERE account_id LIKE 'CR%'`);
  await db(`DELETE FROM phone_challenges WHERE customer_id IN (SELECT id FROM customers WHERE firebase_uid LIKE 'cr-%')`);
  await db(`DELETE FROM customers WHERE firebase_uid LIKE 'cr-%'`);
  await db(`DELETE FROM report_limits WHERE subject LIKE 'phone_otp:%'`);
  await db(`DELETE FROM transactions WHERE source = 'custreport'`);
  await db(`DELETE FROM accounts WHERE account_id LIKE 'CR%'`);
  await db('REFRESH MATERIALIZED VIEW account_risk');
  await db(`DELETE FROM audit_logs WHERE user_id IN (SELECT id FROM users WHERE firebase_uid LIKE 'cr-%')`);
  await db(`DELETE FROM users WHERE firebase_uid LIKE 'cr-%'`);
  await db(`DELETE FROM organizations WHERE name LIKE 'CR Bank %'`);
});

describe('Filing a report', () => {
  it('lists the banks, with "Other / not sure" last', async () => {
    await customer('cr-banks');
    const res = await api().get('/api/customer/banks').set(cust('cr-banks')).expect(200);
    const names = res.body.banks.map((b: any) => b.name);
    expect(names).toContain('CR Bank Alpha');
    expect(names[names.length - 1]).toBe('Other / not sure');
  });

  it('needs a verified phone', async () => {
    await api().post('/api/auth/customer/register-complete').set(cust('cr-nophone')).send({}).expect(201);
    const res = await file('cr-nophone', body()).expect(403);
    expect(res.body.code).toBe('phone_not_verified');
  });

  it('files a report as an unverified tip that raises nothing, and shows the customer only a simple status', async () => {
    await customer('cr-a');
    const b = body({ utr: 'CRPAY0001' });
    const res = await file('cr-a', b).expect(201);
    expect(res.body).toMatchObject({ status: 'received', bank: 'CR Bank Alpha', utr: 'CRPAY0001', amount: 5000, files: 0, canWithdraw: true });
    for (const secret of ['trust_level', 'trustLevel', 'match_status', 'matchStatus', 'review_note', 'org_id', 'ip_hash', 'claim']) expect(res.body).not.toHaveProperty(secret);
    const row = (await db(`SELECT trust_level, review_status, source, active, ip_hash, match_status FROM complaints WHERE ref = $1`, [res.body.ref])).rows[0];
    expect(row).toMatchObject({ trust_level: 'L0', review_status: 'submitted', source: 'customer', active: true, match_status: 'matched' });
    expect(row.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await db(`SELECT COUNT(*)::int AS n FROM alerts WHERE account_id = 'CRMULE'`)).rows[0].n).toBe(0);
  });

  it('answers a repeated submit with the first report', async () => {
    await customer('cr-idem');
    const b = body();
    const first = await file('cr-idem', b, 'same-key-12345').expect(201);
    const second = await file('cr-idem', b, 'same-key-12345').expect(200);
    expect(second.body.ref).toBe(first.body.ref);
    expect((await db(`SELECT COUNT(*)::int AS n FROM complaints WHERE customer_id = (SELECT id FROM customers WHERE firebase_uid = 'cr-idem')`)).rows[0].n).toBe(1);
  });

  it('links the same payment from the same customer to the first report', async () => {
    await customer('cr-dup');
    const first = await file('cr-dup', body({ utr: 'CRDUPUTR01' })).expect(201);
    const second = await file('cr-dup', body({ utr: 'crduputr01' })).expect(200);
    expect(second.body).toMatchObject({ ref: first.body.ref, duplicate: true });
  });

  it.each([
    ['no declaration', { declaration: false }],
    ['no captcha', { captcha_token: '' }],
    ['short UTR', { utr: 'abc' }],
    ['odd characters in UTR', { utr: "x'; DROP TABLE--" }],
    ['zero amount', { amount: 0 }],
    ['future payment time', { paid_at: new Date(Date.now() + 86400_000).toISOString() }],
    ['unknown bank', { bank_org_id: 999999 }],
    ['unknown scam type', { scam_type: 'robbery' }],
  ])('refuses %s', async (_name, over) => {
    await customer('cr-bad');
    await file('cr-bad', body(over)).expect(400);
  });

  it('needs an Idempotency-Key', async () => {
    await customer('cr-nokey');
    await api().post('/api/customer/reports').set(cust('cr-nokey')).send(body()).expect(400);
  });

  it('refuses a failed captcha, and fails closed when the captcha service is down', async () => {
    await customer('cr-cap');
    expect((await file('cr-cap', body({ captcha_token: 'bot' })).expect(400)).body.code).toBe('captcha_failed');
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network'));
    expect((await file('cr-cap', body()).expect(503)).body.code).toBe('captcha_unavailable');
    expect((await db(`SELECT COUNT(*)::int AS n FROM complaints WHERE customer_id = (SELECT id FROM customers WHERE firebase_uid = 'cr-cap')`)).rows[0].n).toBe(0);
  });

  it('allows three reports a day for one customer', async () => {
    await customer('cr-lim');
    for (let i = 0; i < 3; i++) await file('cr-lim', body()).expect(201);
    await file('cr-lim', body()).expect(429);
  });

  it('limits one network, whoever the customers are', async () => {
    await customer('cr-ip');
    const res = await file('cr-ip', body()).expect(201);
    expect(res.body.ref).toBeTruthy();
    const hash = (await db(`SELECT ip_hash FROM complaints WHERE ref = $1`, [res.body.ref])).rows[0].ip_hash;
    await db(`INSERT INTO report_limits (subject, day, count) VALUES ($1, CURRENT_DATE, 10) ON CONFLICT (subject, day) DO UPDATE SET count = 10`, [`report_ip:${hash}`]);
    await file('cr-ip', body()).expect(429);
  });

  it('marks how well the report agrees with the payment record, as a hint only', async () => {
    await customer('cr-match');
    const m = async (over: object) => (await db(`SELECT match_status FROM complaints WHERE ref = $1`, [(await file('cr-match', body(over)).expect(201)).body.ref])).rows[0].match_status;
    expect(await m({ utr: 'CRPAY0002', amount: 7000 })).toBe('matched');
    expect(await m({ utr: 'CRPAY0001', amount: 123 })).toBe('partial');
    expect(await m({ utr: 'NOSUCHUTR99' })).toBe('unmatched');
  });
});

describe("A customer's own reports", () => {
  it("lists only the customer's own and hides another customer's report as missing", async () => {
    await customer('cr-own1'); await customer('cr-own2');
    const mine = (await file('cr-own1', body()).expect(201)).body.ref;
    const list = await api().get('/api/customer/reports').set(cust('cr-own1')).expect(200);
    expect(list.body.reports.map((r: any) => r.ref)).toEqual([mine]);
    expect((await api().get('/api/customer/reports').set(cust('cr-own2')).expect(200)).body.reports).toEqual([]);
    const other = await api().get(`/api/customer/reports/${mine}`).set(cust('cr-own2')).expect(404);
    const missing = await api().get('/api/customer/reports/MG-C-2026-NOPE00').set(cust('cr-own2')).expect(404);
    expect(other.body).toEqual(missing.body);
  });

  it('withdraws within 24 hours, once, and never after the bank looked at it', async () => {
    await customer('cr-wd');
    const ref = (await file('cr-wd', body()).expect(201)).body.ref;
    expect((await api().post(`/api/customer/reports/${ref}/withdraw`).set(cust('cr-wd')).expect(200)).body.status).toBe('withdrawn');
    await api().post(`/api/customer/reports/${ref}/withdraw`).set(cust('cr-wd')).expect(409);
    expect((await api().get(`/api/customer/reports/${ref}`).set(cust('cr-wd')).expect(200)).body.status).toBe('withdrawn');

    const ref2 = (await file('cr-wd', body()).expect(201)).body.ref;
    await api().post(`/api/customer-reports/${ref2}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(200);
    await api().post(`/api/customer/reports/${ref2}/withdraw`).set(cust('cr-wd')).expect(409);

    const ref3 = (await file('cr-wd', body()).expect(201)).body.ref;
    await db(`UPDATE complaints SET reported_at = now() - interval '25 hours' WHERE ref = $1`, [ref3]);
    await api().post(`/api/customer/reports/${ref3}/withdraw`).set(cust('cr-wd')).expect(409);
  });
});

describe('Screenshots', () => {
  it('stores an accepted file encrypted, and hands it back only to the bank desk, with a record of the view', async () => {
    await customer('cr-ev');
    const ref = (await file('cr-ev', body()).expect(201)).body.ref;
    const up = await upload('cr-ev', ref, PNG).expect(201);
    expect(up.body.sha256).toMatch(/^[0-9a-f]{64}$/);
    const row = (await db(`SELECT data, mime, size FROM report_evidence WHERE complaint_id = (SELECT id FROM complaints WHERE ref = $1)`, [ref])).rows[0];
    expect(row).toMatchObject({ mime: 'image/png', size: PNG.length });
    expect(Buffer.from(row.data).includes(Buffer.from('not a real picture'))).toBe(false); // ciphertext, not the file

    const detail = await api().get(`/api/customer-reports/${ref}`).set(as('cr-alpha-bank')).expect(200);
    expect(detail.body).toMatchObject({ match_status: expect.any(String), scanned: false });
    expect(detail.body.evidence).toHaveLength(1);
    const dl = await api().get(`/api/customer-reports/${ref}/evidence/${detail.body.evidence[0].id}`).set(as('cr-alpha-bank')).buffer().parse((r, cb) => {
      const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
    expect((await db(`SELECT COUNT(*)::int AS n FROM report_evidence_views`)).rows[0].n).toBeGreaterThan(0);

    await api().get(`/api/customer-reports/${ref}/evidence/${detail.body.evidence[0].id}`).set(as('cr-beta-bank')).expect(404);
  });

  it('judges a file by its bytes, not its name or the type the browser claims', async () => {
    await customer('cr-ev2');
    const ref = (await file('cr-ev2', body()).expect(201)).body.ref;
    await upload('cr-ev2', ref, EXE, 'photo.png').expect(415);
    await upload('cr-ev2', ref, Buffer.alloc(0)).expect(400);
    expect((await db(`SELECT COUNT(*)::int AS n FROM report_evidence WHERE complaint_id = (SELECT id FROM complaints WHERE ref = $1)`, [ref])).rows[0].n).toBe(0);
  });

  it('refuses a file over 5 MB and a fourth file, and files that are not the customer’s', async () => {
    await customer('cr-ev3'); await customer('cr-ev4');
    const ref = (await file('cr-ev3', body()).expect(201)).body.ref;
    await upload('cr-ev3', ref, Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])).expect(413);
    for (let i = 0; i < 3; i++) await upload('cr-ev3', ref, PNG).expect(201);
    await upload('cr-ev3', ref, PNG).expect(409);
    await upload('cr-ev4', ref, PNG).expect(404);
  });

  it('refuses a file once the bank has reviewed the report', async () => {
    await customer('cr-ev5');
    const ref = (await file('cr-ev5', body()).expect(201)).body.ref;
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'reject', note: 'no such payment' }).expect(200);
    await upload('cr-ev5', ref, PNG).expect(409);
  });
});

describe('The bank takes charge', () => {
  it("shows a bank its own customers' reports, and no other bank's", async () => {
    await customer('cr-s1');
    const ref = (await file('cr-s1', body()).expect(201)).body.ref;
    const mineList = await api().get('/api/customer-reports?status=submitted').set(as('cr-alpha-bank')).expect(200);
    expect(mineList.body.reports.map((r: any) => r.ref)).toContain(ref);
    expect(mineList.body.reports[0]).toHaveProperty('customer_name');
    for (const uid of ['cr-alpha-sup', 'cr-alpha-inv']) {
      expect((await api().get('/api/customer-reports').set(as(uid)).expect(200)).body.reports.map((r: any) => r.ref)).toContain(ref);
    }
    expect((await api().get('/api/customer-reports').set(as('cr-beta-bank')).expect(200)).body.reports.map((r: any) => r.ref)).not.toContain(ref);
    await api().get(`/api/customer-reports/${ref}`).set(as('cr-beta-bank')).expect(404);
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-beta-bank')).send({ decision: 'verify' }).expect(404);
  });

  it('refuses customers, auditors and investigators who try to review', async () => {
    await customer('cr-s2');
    const ref = (await file('cr-s2', body()).expect(201)).body.ref;
    expect((await api().get('/api/customer-reports').set(cust('cr-s2')).expect(403)).body.code).toBe('customer_account');
    await api().get('/api/customer-reports').set(as('cr-auditor')).expect(403);
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-inv')).send({ decision: 'verify' }).expect(403);
  });

  it('verifying a matched report makes it L1 and raises an alert on the payee', async () => {
    await customer('cr-v1');
    const ref = (await file('cr-v1', body({ utr: 'CRPAY0001', amount: 5000, sender: 'CRA1', receiver: 'CRMULE' })).expect(201)).body.ref;
    expect((await db(`SELECT COUNT(*)::int AS n FROM alerts WHERE account_id = 'CRMULE'`)).rows[0].n).toBe(0);
    const res = await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify', note: 'Customer confirmed at branch' }).expect(200);
    expect(res.body).toMatchObject({ review_status: 'verified' });
    expect(['L1', 'L2']).toContain(res.body.trust_level);
    const alert = (await db(`SELECT tier, status FROM alerts WHERE account_id = 'CRMULE' AND status IN ('open','assigned','snoozed','escalated')`)).rows;
    expect(alert).toHaveLength(1);
    const c = (await db(`SELECT payee_account, victim_account, amount FROM complaints WHERE ref = $1`, [ref])).rows[0];
    expect(c).toMatchObject({ payee_account: 'CRMULE', victim_account: 'CRA1' });
    expect(Number(c.amount)).toBe(5000);
    const mine = await api().get(`/api/customer/reports/${ref}`).set(cust('cr-v1')).expect(200);
    expect(mine.body.status).toBe('verified');
    expect(mine.body).not.toHaveProperty('trust_level');
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(409); // only once
    const staff = await api().get('/api/complaints').set(as('cr-alpha-inv')).expect(200);
    expect(staff.body.complaints.find((x: any) => x.ref === ref)).toMatchObject({ source: 'customer', reported_by_name: 'Customer report' });
  });

  it('a second customer reporting the same payment is a duplicate the bank has to reject', async () => {
    await customer('cr-v2'); await customer('cr-v3');
    const ref2 = (await file('cr-v2', body({ utr: 'CRPAY0002', amount: 7000 })).expect(201)).body.ref;
    const ref3 = (await file('cr-v3', body({ utr: 'CRPAY0002', amount: 7000 })).expect(201)).body.ref;
    await api().post(`/api/customer-reports/${ref2}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(200);
    const dup = await api().post(`/api/customer-reports/${ref3}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(409);
    expect(dup.body.code).toBe('duplicate_payment');
    expect((await db(`SELECT review_status, trust_level FROM complaints WHERE ref = $1`, [ref3])).rows[0]).toMatchObject({ review_status: 'submitted', trust_level: 'L0' });
  });

  it('will not verify a payment that left another bank, and verifies an unknown one without raising an alert', async () => {
    await customer('cr-v4');
    await pay('CRPAY0003', 'CRB1', 'CRMULE2', 100);
    await db(`UPDATE accounts SET org_id = $1 WHERE account_id = 'CRB1'`, [beta]);
    const wrong = (await file('cr-v4', body({ utr: 'CRPAY0003', amount: 100 })).expect(201)).body.ref;
    expect((await api().post(`/api/customer-reports/${wrong}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(409)).body.code).toBe('wrong_bank');

    const unknown = (await file('cr-v4', body({ utr: 'CRNOTINDATA1' })).expect(201)).body.ref;
    const res = await api().post(`/api/customer-reports/${unknown}/review`).set(as('cr-alpha-bank')).send({ decision: 'verify' }).expect(200);
    expect(res.body.trust_level).toBe('L1');
    expect((await db(`SELECT COUNT(*)::int AS n FROM alerts WHERE account_id IN ('CRMULE2')`)).rows[0].n).toBe(0);
  });

  it('rejecting needs a reason, closes the report, and shows the customer only "not accepted"', async () => {
    await customer('cr-r1');
    const ref = (await file('cr-r1', body()).expect(201)).body.ref;
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'reject' }).expect(400);
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'reject', note: 'Not our customer' }).expect(200);
    const mine = await api().get(`/api/customer/reports/${ref}`).set(cust('cr-r1')).expect(200);
    expect(mine.body.status).toBe('not_accepted');
    expect(JSON.stringify(mine.body)).not.toMatch(/Not our customer/);
    expect((await db(`SELECT trust_level, active FROM complaints WHERE ref = $1`, [ref])).rows[0]).toMatchObject({ trust_level: 'L0', active: false });
  });

  it('pauses a customer after three rejected reports until a supervisor clears them', async () => {
    await customer('cr-r2');
    for (let i = 0; i < 3; i++) {
      const ref = (await file('cr-r2', body()).expect(201)).body.ref;
      await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'reject', note: 'No such payment' }).expect(200);
    }
    expect((await file('cr-r2', body()).expect(403)).body.code).toBe('reports_paused');
    const id = (await db(`SELECT id FROM customers WHERE firebase_uid = 'cr-r2'`)).rows[0].id;
    await api().post(`/api/customer-reports/customers/${id}/unblock`).set(as('cr-alpha-bank')).expect(403);
    await api().post(`/api/customer-reports/customers/${id}/unblock`).set(as('cr-alpha-sup')).expect(200);
    await db(`DELETE FROM report_limits WHERE subject LIKE 'report_%'`);
    await file('cr-r2', body()).expect(201);
  });

  it('a customer report never becomes a training label', async () => {
    const before = (await db(`SELECT COUNT(*)::int AS n FROM labels`)).rows[0].n;
    await customer('cr-lab');
    const ref = (await file('cr-lab', body({ utr: 'CRPAY0001', sender: 'CRA1', receiver: 'CRMULE' })).expect(201)).body.ref;
    await api().post(`/api/customer-reports/${ref}/review`).set(as('cr-alpha-bank')).send({ decision: 'reject', note: 'Fake report' }).expect(200);
    expect((await db(`SELECT COUNT(*)::int AS n FROM labels`)).rows[0].n).toBe(before);
  });
});
