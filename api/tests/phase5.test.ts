import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'crypto';
import { api, as, db, grant, waitFor } from './helpers';
import { adminMessaging } from '../src/config/firebase';
import { notifyOverdueAppeals } from '../src/routes/appeals';
import { passesThrough } from '../src/worker/scoring';
import { MULE, MULE_UPI } from './setup/fixtures';

/**
 * Phase 5 and the stretch list: case report PDFs, appeals, account tags, the payee warning, pushes,
 * the unusual-access report, metrics and the shared mule indicator list.
 */
let inv: number, sup: number, orgB: number, caseNo: string, casePk: number, holdId: number;

const PARTNER = { 'x-partner-key': 'test-partner-key' };
const payee = (upi: string) => api().get(`/api/partner/payee-check?upi=${upi}`).set(PARTNER);

/** A hold the bank has accepted, on the fixture mule. */
const acceptedHold = async (basis: string) => {
  const id = (await db(
    `INSERT INTO action_requests (case_id, account_id, bank_org_id, type, amount, legal_basis_kind, legal_basis_ref, maker, checker, status)
     VALUES ($1, $2::varchar, (SELECT org_id FROM accounts WHERE account_id = $2::varchar), 'hold', 5000, $3, 'REF-1', $4, $5, 'accepted') RETURNING id`,
    [casePk, MULE, basis, inv, sup])).rows[0].id;
  return id as number;
};

beforeAll(async () => {
  process.env.PARTNER_API_KEY = 'test-partner-key';
  process.env.PAYEE_CHECK_DELAY_MINUTES = '0';
  inv = await grant('p5-inv', 'investigator');
  sup = await grant('p5-sup', 'supervisor');
  await grant('p5-sup2', 'supervisor');
  await grant('p5-bank', 'bank_analyst');
  orgB = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('Phase5 Bank B', '{p5b}') RETURNING id`)).rows[0].id;
  await grant('p5-b-inv', 'investigator', orgB);
  const c = await api().post('/api/incidents').set(as('p5-inv')).send({ user_id: MULE, incident_type: 'Money mule', reported_amount: 100000 }).expect(201);
  caseNo = c.body.case_id;
  casePk = c.body.id;
});

afterAll(async () => {
  await db('DELETE FROM mule_indicators');
  await db('DELETE FROM account_tags');
  await db('DELETE FROM device_tokens');
});

describe('Case report PDF', () => {
  it('registers the file\'s hash as evidence, and the download matches it', async () => {
    const made = await api().post(`/api/reports/case/${caseNo}`).set(as('p5-inv')).expect(201);
    const file = await api().get(made.body.download).set(as('p5-inv')).buffer(true)
      .parse((res, done) => { const parts: Buffer[] = []; res.on('data', (b: Buffer) => parts.push(b)); res.on('end', () => done(null, Buffer.concat(parts))); })
      .expect(200);
    expect(file.body.subarray(0, 5).toString()).toBe('%PDF-');
    const sha = crypto.createHash('sha256').update(file.body).digest('hex');
    expect(sha).toBe(made.body.sha256);
    const check = await api().get(`/api/evidence/verify?sha256=${sha}`).set(as('p5-inv')).expect(200);
    expect(check.body.match).toBe(true);
  });

  it('is only for the case\'s own organisation', async () => {
    await api().post(`/api/reports/case/${caseNo}`).set(as('p5-b-inv')).expect(404);
  });
});

describe('Appeals', () => {
  const reason = 'I run a shop; these are sales.';

  it('a bank desk files one per hold; releasing still needs a second person, then tags and labels the account', async () => {
    holdId = await acceptedHold('complaint');
    await api().post('/api/appeals').set(as('p5-inv')).send({ action_id: holdId, reason }).expect(403);
    const filed = await api().post('/api/appeals').set(as('p5-bank')).send({ action_id: holdId, reason }).expect(201);
    expect(filed.body).toMatchObject({ status: 'open', account_id: MULE, overdue: false });
    await api().post('/api/appeals').set(as('p5-bank')).send({ action_id: holdId, reason }).expect(409);
    await api().post(`/api/appeals/${filed.body.id}/decision`).set(as('p5-b-inv')).send({ decision: 'released', note: 'Checked the shop' }).expect(404);

    await api().post(`/api/appeals/${filed.body.id}/decision`).set(as('p5-inv')).send({ decision: 'released', note: 'Checked the shop' }).expect(200);
    const release = (await db(`SELECT id FROM action_requests WHERE releases_action_id = $1`, [holdId])).rows[0].id;
    await api().post(`/api/actions/${release}/approve`).set(as('p5-sup2')).expect(200);
    expect((await db('SELECT 1 FROM account_tags WHERE account_id = $1', [MULE])).rows).toHaveLength(0); // not before the bank does it
    await api().post(`/api/actions/${release}/bank-decision`).set(as('p5-bank')).send({ decision: 'accepted' }).expect(200);
    expect((await db('SELECT status FROM action_requests WHERE id = $1', [holdId])).rows[0].status).toBe('released');
    expect((await db('SELECT tag FROM account_tags WHERE account_id = $1', [MULE])).rows[0].tag).toBe('whitelisted');
    expect((await db(`SELECT label FROM labels WHERE source = 'appeal' AND account_id = $1`, [MULE])).rows[0].label).toBe('legit');
  });

  it('takes supporting files from the bank desk only, typed by their bytes', async () => {
    const id = await acceptedHold('complaint');
    const appeal = (await api().post('/api/appeals').set(as('p5-bank')).send({ action_id: id, reason }).expect(201)).body.id;
    const put = (who: string, body: Buffer) => api().post(`/api/appeals/${appeal}/files?name=rent.pdf`).set(as(who)).set('Content-Type', 'application/octet-stream').send(body);
    await put('p5-inv', Buffer.from('%PDF-1.4 x')).expect(403);
    await put('p5-bank', Buffer.from('MZ program')).expect(415);
    const saved = await put('p5-bank', Buffer.from('%PDF-1.4 x')).expect(201);
    expect(saved.body.files).toMatchObject([{ name: 'rent.pdf', mime: 'application/pdf' }]);
    const file = `/api/appeals/${appeal}/files/${saved.body.files[0].id}`;
    const got = await api().get(file).set(as('p5-inv')).expect(200);
    expect(got.headers['content-disposition']).toContain('attachment');
    await api().get(file).set(as('p5-b-inv')).expect(404);
    await api().post(`/api/appeals/${appeal}/decision`).set(as('p5-inv')).send({ decision: 'upheld', note: 'Checked the papers' }).expect(200);
    await put('p5-bank', Buffer.from('%PDF-1.4 y')).expect(409);
  });

  it('a hold under a police notice can only be upheld, and a missed deadline is reported once', async () => {
    const id = await acceptedHold('police_notice');
    const filed = await api().post('/api/appeals').set(as('p5-bank')).send({ action_id: id, reason }).expect(201);
    await api().post(`/api/appeals/${filed.body.id}/decision`).set(as('p5-inv')).send({ decision: 'released', note: 'Looks fine' }).expect(409);
    await db(`UPDATE appeals SET deadline = now() - interval '1 hour' WHERE id = $1`, [filed.body.id]);
    expect(await notifyOverdueAppeals()).toBe(1);
    expect(await notifyOverdueAppeals()).toBe(0);
    const list = await api().get('/api/appeals?status=open').set(as('p5-sup')).expect(200);
    expect(list.body.appeals[0]).toMatchObject({ id: filed.body.id, overdue: true });
    await api().post(`/api/appeals/${filed.body.id}/decision`).set(as('p5-inv')).send({ decision: 'upheld', note: 'Police notice stands' }).expect(200);
  });
});

describe('Actions after an unconnected view', () => {
  it('are flagged to supervisors, and the flag is not shown to the maker', async () => {
    await grant('p5-nosy', 'investigator');
    await api().get(`/api/accounts/${MULE}`).set(as('p5-nosy')).expect(200);
    await waitFor(async () => (await db(`SELECT 1 FROM audit_logs l JOIN users u ON u.id = l.user_id WHERE u.firebase_uid = 'p5-nosy'`)).rows.length);
    const id = await acceptedHold('complaint');
    const seen = await api().get(`/api/actions/${id}`).set(as('p5-sup')).expect(200);
    expect(seen.body.unrelated_view).toBe(true);
    const maker = await api().get(`/api/actions/${id}`).set(as('p5-inv')).expect(200);
    expect(maker.body).not.toHaveProperty('unrelated_view');
  });
});

describe('Account tags', () => {
  it('are set with a reason by the account\'s own organisation, and removed', async () => {
    await api().post(`/api/accounts/${MULE}/tags`).set(as('p5-inv')).send({ tag: 'merchant' }).expect(400);
    await api().post(`/api/accounts/${MULE}/tags`).set(as('p5-b-inv')).send({ tag: 'merchant', reason: 'Not mine' }).expect(404);
    await api().post(`/api/accounts/${MULE}/tags`).set(as('p5-inv')).send({ tag: 'merchant', reason: 'Tea shop' }).expect(201);
    const got = await api().get(`/api/accounts/${MULE}/tags`).set(as('p5-inv')).expect(200);
    expect(got.body.tags.map((t: any) => t.tag)).toContain('merchant');
    await api().delete(`/api/accounts/${MULE}/tags/merchant`).set(as('p5-inv')).expect(204);
  });

  it('tells a shop, which keeps what it is paid, from a mule, which passes it on', () => {
    const paid = (s: string, r: string, a: number) => ({ id: `${s}${r}${a}`, s, r, a, t: 0 });
    expect(passesThrough('SHOP', [paid('A', 'SHOP', 100), paid('SHOP', 'B', 40)])).toBe(false);
    expect(passesThrough('MULE', [paid('A', 'MULE', 100), paid('MULE', 'B', 98)])).toBe(true);
  });
});

describe('Payee warning', () => {
  it('needs the partner key and answers with a word and advice, nothing more', async () => {
    await api().get(`/api/partner/payee-check?upi=${MULE_UPI}`).expect(401);
    await api().get(`/api/partner/payee-check?upi=${MULE_UPI}`).set(as('p5-inv')).expect(401);
    await payee('nonsense').expect(400);
    const bad = await payee(MULE_UPI).expect(200);
    expect(bad.body.result).toBe('high-risk');
    expect(Object.keys(bad.body).sort()).toEqual(['advice', 'result']);
    const unknown = await payee('nobody@upi').expect(200);
    expect(unknown.body.result).toBe('none');
    expect(unknown.body.advice).toMatch(/not a guarantee/);
  });
});

describe('Shared mule indicator list', () => {
  it('lists a confirmed mule by hash only, warns other organisations, and takes it back on reopening', async () => {
    for (const status of ['triage', 'investigating']) {
      await api().patch(`/api/incidents/${caseNo}`).set(as('p5-sup')).send({ status }).expect(200);
    }
    await api().patch(`/api/incidents/${caseNo}`).set(as('p5-sup')).send({ status: 'closed', disposition: 'confirmed_mule' }).expect(200);
    const rows = (await db('SELECT * FROM mule_indicators WHERE case_id = $1', [casePk])).rows;
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('mule01');
    // The same UPI ID turns up at bank B.
    await db(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
              VALUES ('P5TX1', 'P5B01', 'P5B02', 10, now(), $1, 'P2P', 'phase5')`, [MULE_UPI]);
    await db(`UPDATE accounts SET org_id = $1 WHERE account_id = 'P5B01'`, [orgB]);
    const seen = await api().get('/api/accounts/P5B01/tags').set(as('p5-b-inv')).expect(200);
    expect(seen.body.listed_by_other_organisation).toBe(true);
    await api().patch(`/api/incidents/${caseNo}`).set(as('p5-sup')).send({ status: 'investigating' }).expect(200);
    expect((await db('SELECT 1 FROM mule_indicators WHERE case_id = $1', [casePk])).rows).toHaveLength(0);
    await db(`DELETE FROM transactions WHERE source = 'phase5'`);
    await db(`DELETE FROM accounts WHERE account_id LIKE 'P5%'`);
  });
});

describe('Push messages', () => {
  it('reach the assignee\'s phone with IDs only', async () => {
    const send = adminMessaging().sendEachForMulticast as unknown as { mock: { calls: any[][] }; mockClear: () => void };
    const token = 'device-token-for-investigator-0001';
    await api().post('/api/me/devices').set(as('p5-inv')).send({ token }).expect(204);
    const alert = (await db(
      `INSERT INTO alerts (org_id, account_id, tier, score, amount_at_risk, priority, reasons, sla_due_at)
       VALUES ((SELECT id FROM organizations WHERE is_default), 'P5A1', 'High', 80, 1000, 10, '[]', now() + interval '1 hour') RETURNING id`)).rows[0].id;
    send.mockClear();
    await api().post(`/api/alerts/${alert}/assign`).set(as('p5-sup')).send({ assignee: inv }).expect(200);
    const message = await waitFor(async () => send.mock.calls[0]?.[0]);
    expect(message.tokens).toEqual([token]);
    expect(message.data).toEqual({ kind: 'alert', id: String(alert) });
    expect(JSON.stringify(message.notification)).not.toContain('P5A1');
    await api().delete('/api/me/devices').set(as('p5-inv')).send({ token }).expect(204);
    expect((await db('SELECT 1 FROM device_tokens')).rows).toHaveLength(0);
    await db('DELETE FROM alerts WHERE id = $1', [alert]);
  });
});

describe('Unusual access report and metrics', () => {
  it('lists views of accounts with no work reason, to supervisors only', async () => {
    await db(`INSERT INTO accounts (account_id, org_id) VALUES ('P5N1', (SELECT id FROM organizations WHERE is_default))`);
    await api().get('/api/accounts/P5N1').set(as('p5-inv')).expect(200);
    await waitFor(async () => (await db(`SELECT 1 FROM audit_logs WHERE action = 'view_account' AND target = 'P5N1'`)).rows.length);
    await api().get('/api/access-report').set(as('p5-inv')).expect(403);
    const res = await api().get('/api/access-report').set(as('p5-sup')).expect(200);
    const accounts = res.body.views.map((v: any) => v.account_id);
    expect(accounts).toContain('P5N1');
    expect(accounts).not.toContain(MULE); // it has a case
    await db(`DELETE FROM accounts WHERE account_id = 'P5N1'`);
  });

  it('serves Prometheus text to this machine, or with the token', async () => {
    const res = await api().get('/metrics').expect(200);
    expect(res.text).toContain('mulegraph_alerts');
    expect(res.text).toContain('mulegraph_redis_up');
    process.env.METRICS_TOKEN = 'm-token';
    await api().get('/metrics').expect(401);
    await api().get('/metrics').set('Authorization', 'Bearer m-token').expect(200);
    delete process.env.METRICS_TOKEN;
  });
});
