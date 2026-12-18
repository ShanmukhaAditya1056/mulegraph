import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, db, grant } from './helpers';
import pool from '../src/db/postgres';
import { MULE } from './setup/fixtures';

/**
 * Phase 3: the alert queue, the case lifecycle, complaints with trust levels, bank action requests
 * with maker-checker, and evidence custody. Everyone below belongs to the default organisation
 * (where the fixtures live) unless the test says otherwise.
 */
let inv: number, inv2: number, orgB: number;

const txnOf = async (sender: string, receiver: string) =>
  (await db('SELECT transaction_id FROM transactions WHERE sender_id = $1 AND receiver_id = $2 ORDER BY timestamp LIMIT 1', [sender, receiver])).rows[0].transaction_id as string;

/** Payments dated a little in the past, so they are inside the complaint window. */
const pay = (id: string, from: string, to: string, amount: number, minutesAgo: number) =>
  db(`INSERT INTO transactions (transaction_id, sender_id, receiver_id, amount, timestamp, upi_id, transaction_type, source)
      VALUES ($1, $2, $3, $4, now() - make_interval(mins => $5::int), $6, 'P2P', 'phase3')`, [id, from, to, amount, minutesAgo, `${from.toLowerCase()}@upi`]);

const complain = (uid: string, body: object) => api().post('/api/complaints').set(as(uid)).send(body);
const report = (victim: string, txn: string[], extra: object = {}) =>
  ({ victim_account: victim, txn_ids: txn, scam_type: 'task_scam', channel: 'app', ...extra });

const newAlert = async (account: string, tier = 'High', orgId?: number) =>
  (await db(
    `INSERT INTO alerts (org_id, account_id, tier, score, amount_at_risk, priority, reasons, sla_due_at)
     VALUES (COALESCE($1, (SELECT id FROM organizations WHERE is_default)), $2, $3, 80, 50000, 60, '["Pays out fast"]', now() + interval '1 hour') RETURNING id`,
    [orgId ?? null, account, tier])).rows[0].id as number;

beforeAll(async () => {
  inv = await grant('p3-inv', 'investigator');
  inv2 = await grant('p3-inv2', 'investigator');
  await grant('p3-sup', 'supervisor');
  await grant('p3-sup2', 'supervisor');
  await grant('p3-bank', 'bank_analyst');
  orgB = (await db(`INSERT INTO organizations (name, upi_handles) VALUES ('Phase3 Bank B', '{p3b}') RETURNING id`)).rows[0].id;
  await grant('p3-b-inv', 'investigator', orgB);
});

afterAll(async () => {
  await db(`DELETE FROM labels WHERE alert_id IN (SELECT id FROM alerts WHERE account_id LIKE 'P3%')`);
  await db(`DELETE FROM alerts WHERE account_id LIKE 'P3%' AND id NOT IN (SELECT ref_id::int FROM case_links WHERE kind = 'alert')`);
  // Leave the fixture world as it was for the test files that count payments and accounts.
  await db(`DELETE FROM transactions WHERE source = 'phase3'`);
  await db(`DELETE FROM accounts WHERE account_id LIKE 'P3%'`);
  await db('REFRESH MATERIALIZED VIEW account_risk');
});

describe('Alert queue', () => {
  it('lists live alerts by priority, and only the organisation\'s own', async () => {
    const mine = await newAlert('P3A1');
    const other = await newAlert('P3A2', 'Medium', orgB);
    const res = await api().get('/api/alerts').set(as('p3-inv')).expect(200);
    const ids = res.body.alerts.map((a: any) => a.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(other);
    const priorities = res.body.alerts.map((a: any) => Number(a.priority));
    expect(priorities).toEqual([...priorities].sort((a, b) => b - a));
    await api().get(`/api/alerts/${other}`).set(as('p3-inv')).expect(404);
    await api().post(`/api/alerts/${other}/assign`).set(as('p3-inv')).expect(404);
  });

  it('lets an investigator take an alert, but not hand it to someone else', async () => {
    const id = await newAlert('P3A3');
    await api().post(`/api/alerts/${id}/assign`).set(as('p3-inv')).send({ assignee: inv2 }).expect(403);
    const mine = await api().post(`/api/alerts/${id}/assign`).set(as('p3-inv')).send({}).expect(200);
    expect(mine.body).toMatchObject({ status: 'assigned', assignee: inv });
    await api().post(`/api/alerts/${id}/assign`).set(as('p3-inv2')).send({}).expect(409);
    const moved = await api().post(`/api/alerts/${id}/assign`).set(as('p3-sup')).send({ assignee: inv2 }).expect(200);
    expect(moved.body.assignee).toBe(inv2);
    const queue = await api().get('/api/alerts?mine=true').set(as('p3-inv2')).expect(200);
    expect(queue.body.alerts.map((a: any) => a.id)).toContain(id);
  });

  it('snoozes with a reason, and the snooze ends by itself', async () => {
    const id = await newAlert('P3A4');
    await api().post(`/api/alerts/${id}/snooze`).set(as('p3-inv')).send({ hours: 2 }).expect(400);
    await api().post(`/api/alerts/${id}/snooze`).set(as('p3-inv')).send({ hours: 2, reason: 'Waiting for the bank' }).expect(200);
    const live = await api().get('/api/alerts').set(as('p3-inv')).expect(200);
    expect(live.body.alerts.map((a: any) => a.id)).not.toContain(id);
    await db(`UPDATE alerts SET snoozed_until = now() - interval '1 minute' WHERE id = $1`, [id]);
    const back = await api().get('/api/alerts').set(as('p3-inv')).expect(200);
    expect(back.body.alerts.map((a: any) => a.id)).toContain(id);
  });

  it('dismisses only with a reason; a "this is fine" reason becomes a legit label, "duplicate" does not', async () => {
    const fine = await newAlert('P3A5');
    await api().post(`/api/alerts/${fine}/dismiss`).set(as('p3-inv')).send({}).expect(400);
    const done = await api().post(`/api/alerts/${fine}/dismiss`).set(as('p3-inv')).send({ reason_code: 'merchant', note: 'Canteen' }).expect(200);
    expect(done.body.status).toBe('dismissed');
    expect((await db(`SELECT label, source FROM labels WHERE alert_id = $1`, [fine])).rows).toEqual([{ label: 'legit', source: 'dismiss' }]);
    await api().post(`/api/alerts/${fine}/dismiss`).set(as('p3-inv')).send({ reason_code: 'other' }).expect(409);

    const dup = await newAlert('P3A6');
    await api().post(`/api/alerts/${dup}/dismiss`).set(as('p3-inv')).send({ reason_code: 'duplicate' }).expect(200);
    expect((await db(`SELECT 1 FROM labels WHERE alert_id = $1`, [dup])).rows).toHaveLength(0);
  });

  it('opens one case from an alert, and asking again returns the same case', async () => {
    const id = await newAlert('P3A7');
    const first = await api().post(`/api/alerts/${id}/case`).set(as('p3-inv')).expect(201);
    expect(first.body).toMatchObject({ user_id: 'P3A7', status: 'new', priority: 'High', owner: inv });
    const again = await api().post(`/api/alerts/${id}/case`).set(as('p3-inv2')).expect(200);
    expect(again.body.case_id).toBe(first.body.case_id);
    const one = await api().get(`/api/alerts/${id}`).set(as('p3-inv')).expect(200);
    expect(one.body).toMatchObject({ status: 'assigned', case_id: first.body.case_id });
  });
});

describe('Case lifecycle', () => {
  const open = async (uid = 'p3-inv', suspect = 'P3SUSPECT') =>
    (await api().post('/api/incidents').set(as(uid)).send({ user_id: suspect, incident_type: 'Money mule' }).expect(201)).body;
  const patch = (uid: string, id: string, body: object) => api().patch(`/api/incidents/${id}`).set(as(uid)).send(body);

  it('walks new → triage → investigating, stamps the first action, and keeps a timeline', async () => {
    const c = await open();
    expect(c.owner).toBe(inv);
    expect(c.sla_due_at).toBeTruthy();
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(409); // may not skip triage
    await patch('p3-inv', c.case_id, { status: 'triage' }).expect(200);
    const up = await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(200);
    expect(up.body.first_action_at).toBeTruthy();
    await api().post(`/api/incidents/${c.case_id}/events`).set(as('p3-inv')).send({ comment: 'Called the bank' }).expect(201);
    const events = (await api().get(`/api/incidents/${c.case_id}/events`).set(as('p3-inv')).expect(200)).body;
    expect(events.map((e: any) => e.type)).toEqual(['created', 'status', 'status', 'comment']);
    expect(events[3].payload.comment).toBe('Called the bank');
  });

  it('refuses every move the state machine does not allow', async () => {
    const c = await open();
    for (const to of ['escalated', 'closed', 'action_taken']) await patch('p3-inv', c.case_id, { status: to, disposition: 'false_positive' }).expect(409);
    await patch('p3-inv', c.case_id, { status: 'triage' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'action_pending' }).expect(409); // only the action requests set this
    await patch('p3-inv', c.case_id, { status: 'bogus' }).expect(400);
  });

  it('needs a disposition to close, only the owner or a supervisor may close, and the case history cannot be edited', async () => {
    const c = await open('p3-inv', 'P3SUSPECT2');
    await patch('p3-inv', c.case_id, { status: 'triage' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'closed' }).expect(400);
    await patch('p3-inv2', c.case_id, { status: 'closed', disposition: 'confirmed_mule' }).expect(403);
    const closed = await patch('p3-inv', c.case_id, { status: 'closed', disposition: 'confirmed_mule' }).expect(200);
    expect(closed.body).toMatchObject({ status: 'closed', disposition: 'confirmed_mule', closed_by: inv });
    expect((await db(`SELECT label, source FROM labels WHERE account_id = 'P3SUSPECT2'`)).rows).toEqual([{ label: 'mule', source: 'case' }]);
    await expect(db(`UPDATE case_events SET type = 'x' WHERE case_id = $1`, [c.id])).rejects.toThrow(/append-only/);
    await expect(db(`DELETE FROM case_events WHERE case_id = $1`, [c.id])).rejects.toThrow(/append-only/);
  });

  it('writes no label for "insufficient evidence" or "commercial dispute"', async () => {
    for (const [suspect, disposition] of [['P3SUSPECT3', 'insufficient_evidence'], ['P3SUSPECT4', 'commercial_dispute']]) {
      const c = await open('p3-inv', suspect);
      await patch('p3-inv', c.case_id, { status: 'triage' }).expect(200);
      await patch('p3-inv', c.case_id, { status: 'closed', disposition }).expect(200); // triage may close
      expect((await db(`SELECT 1 FROM labels WHERE account_id = $1`, [suspect])).rows).toHaveLength(0);
    }
  });

  it('lets only a supervisor reopen a closed case, and only a supervisor leave escalation', async () => {
    const c = await open('p3-inv', 'P3SUSPECT5');
    await patch('p3-inv', c.case_id, { status: 'triage' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'escalated' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(403);
    await patch('p3-sup', c.case_id, { status: 'investigating' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'closed', disposition: 'false_positive' }).expect(200);
    await patch('p3-inv', c.case_id, { status: 'investigating' }).expect(403);
    const reopened = await patch('p3-sup', c.case_id, { status: 'investigating' }).expect(200);
    expect(reopened.body).toMatchObject({ status: 'investigating', disposition: null, closed_at: null });
  });

  it('assigns owners: an investigator takes only an unowned case, a supervisor assigns anyone in the organisation', async () => {
    const c = await open();
    await patch('p3-inv2', c.case_id, { owner: inv2 }).expect(403);
    const reassigned = await patch('p3-sup', c.case_id, { owner: inv2 }).expect(200);
    expect(reassigned.body.owner).toBe(inv2);
    await patch('p3-sup', c.case_id, { owner: 99999999 }).expect(400);
  });

  it('links alerts, accounts and complaints to a case, once each, and only ones that exist in the organisation', async () => {
    const c = await open();
    const alert = await newAlert('P3A8');
    const foreign = await newAlert('P3A9', 'High', orgB);
    const link = (body: object) => api().post(`/api/incidents/${c.case_id}/links`).set(as('p3-inv')).send(body);
    await link({ kind: 'alert', ref_id: String(alert) }).expect(201);
    await link({ kind: 'alert', ref_id: String(alert) }).expect(200);
    await link({ kind: 'alert', ref_id: String(foreign) }).expect(404);
    await link({ kind: 'account', ref_id: MULE }).expect(201);
    await link({ kind: 'account', ref_id: 'NO-SUCH' }).expect(404);
    const links = (await api().get(`/api/incidents/${c.case_id}/links`).set(as('p3-inv')).expect(200)).body;
    expect(links.map((l: any) => `${l.kind}:${l.ref_id}`).sort()).toEqual([`account:${MULE}`, `alert:${alert}`]);
  });

  it('hides the cases of other organisations', async () => {
    const c = await open();
    await api().get(`/api/incidents/${c.case_id}`).set(as('p3-b-inv')).expect(404);
    await patch('p3-b-inv', c.case_id, { status: 'triage' }).expect(404);
    await api().get(`/api/incidents/${c.case_id}/events`).set(as('p3-b-inv')).expect(404);
  });
});

describe('Complaints and trust levels', () => {
  it('saves a report about a payment that is not the reporter\'s own as an L0 tip, and raises no alert', async () => {
    const theirs = await txnOf('S02', MULE);
    const res = await complain('p3-inv', report('S03', [theirs])).expect(201);
    expect(res.body.trust_level).toBe('L0');
    expect(res.body.transactions).toMatchObject([{ txn_id: theirs, verified: false }]);
    expect((await db(`SELECT 1 FROM alerts WHERE reasons::text LIKE $1`, [`%${res.body.ref}%`])).rows).toHaveLength(0);
    await api().get(`/api/complaints/${res.body.ref}/trace`).set(as('p3-inv')).expect(409);
  });

  it('keeps an invented payment ID as an L0 tip', async () => {
    const res = await complain('p3-inv', report('S04', ['TX-DOES-NOT-EXIST'])).expect(201);
    expect(res.body.trust_level).toBe('L0');
  });

  it('verifies the reporter\'s own payment as L1, raises a Medium alert on the payee, and links duplicates instead of counting twice', async () => {
    await pay('P3-N1', 'P3V1', 'P3QUIET', 700, 600);
    const first = await complain('p3-inv', report('P3V1', ['P3-N1'])).expect(201);
    expect(first.body).toMatchObject({ trust_level: 'L1', payee_account: 'P3QUIET', is_late: false });
    expect(Number(first.body.amount)).toBe(700);
    const alert = (await db(`SELECT tier, reasons FROM alerts WHERE account_id = 'P3QUIET'`)).rows[0];
    expect(alert.tier).toBe('Medium');
    expect(JSON.stringify(alert.reasons)).toContain(first.body.ref);

    const again = await complain('p3-inv2', report('P3V1', ['P3-N1'])).expect(200);
    expect(again.body.duplicate_of).toBe(first.body.ref);
    expect((await db(`SELECT count(*)::int AS n FROM complaints WHERE victim_account = 'P3V1'`)).rows[0].n).toBe(1);
    // The same NCRP number filed again with a different payment links to the first complaint too.
    await complain('p3-inv', report('P3V1', ['TX-NOPE'], { ncrp_ack_no: 'NCRP-1' })).expect(201);
    const sameNcrp = await complain('p3-inv', report('P3V1b', ['TX-NOPE-2'], { ncrp_ack_no: 'NCRP-1' })).expect(200);
    expect(sameNcrp.body.duplicate_of).toBeTruthy();
  });

  it('does not let a fake tip block the real victim\'s report of the same payment', async () => {
    await pay('P3-F1', 'P3REAL', 'P3QUIET2', 900, 300);
    const fake = await complain('p3-inv', report('P3FAKER', ['P3-F1'])).expect(201);
    expect(fake.body.trust_level).toBe('L0');
    const real = await complain('p3-inv', report('P3REAL', ['P3-F1'])).expect(201);
    expect(real.body.trust_level).toBe('L1');
  });

  it('lifts a complaint to L2 when the model rates the payee, or the money moved on within an hour', async () => {
    const byModel = await complain('p3-inv', report('S05', [await txnOf('S05', MULE)])).expect(201);
    expect(byModel.body.trust_level).toBe('L2');
    expect(byModel.body.trust_note).toMatch(/model rates the payee/);

    await pay('P3-Q1', 'P3V2', 'P3FAST', 1000, 500);
    await pay('P3-Q2', 'P3FAST', 'P3NEXT', 800, 480);
    const fast = await complain('p3-inv', report('P3V2', ['P3-Q1'])).expect(201);
    expect(fast.body.trust_level).toBe('L2');
    expect(fast.body.trust_note).toMatch(/moved on within 60 minutes/);
  });

  it('needs two independent victims for L2 on a quiet payee: friends who paid each other count as one', async () => {
    await pay('P3-I1', 'P3IA', 'P3POOL', 500, 900);
    await pay('P3-I2', 'P3IB', 'P3POOL', 500, 880);
    const a = await complain('p3-inv', report('P3IA', ['P3-I1'])).expect(201);
    expect(a.body.trust_level).toBe('L1');
    const b = await complain('p3-inv', report('P3IB', ['P3-I2'])).expect(201);
    expect(b.body.trust_level).toBe('L2');
    expect((await api().get(`/api/complaints/${a.body.ref}`).set(as('p3-inv')).expect(200)).body.trust_level).toBe('L2'); // the first was lifted too

    await pay('P3-J1', 'P3JA', 'P3POOL2', 500, 900);
    await pay('P3-J2', 'P3JB', 'P3POOL2', 500, 880);
    await pay('P3-J3', 'P3JA', 'P3JB', 50, 870); // the two friends pay each other
    await complain('p3-inv', report('P3JA', ['P3-J1'])).expect(201);
    const friend = await complain('p3-inv', report('P3JB', ['P3-J2'])).expect(201);
    expect(friend.body.trust_level).toBe('L1');
  });

  it('refuses a fourth complaint in a day from one account (429)', async () => {
    for (let i = 1; i <= 3; i++) await complain('p3-inv', report('P3SPAM', [`TX-SPAM-${i}`])).expect(201);
    const fourth = await complain('p3-inv', report('P3SPAM', ['TX-SPAM-4'])).expect(429);
    expect(fourth.body.error).toMatch(/At most 3/);
    expect((await db(`SELECT count FROM report_limits WHERE subject = 'P3SPAM'`)).rows[0].count).toBe(3);
  });

  it('follows the money forward in time, hop by hop, with an estimate of what is left', async () => {
    await pay('P3-T1', 'P3TV', 'P3HOPA', 1000, 300);
    await pay('P3-T0', 'P3HOPA', 'P3BEFORE', 400, 400); // before the money arrived: not part of the trace
    await pay('P3-T2', 'P3HOPA', 'P3HOPB', 600, 290);
    await pay('P3-T3', 'P3HOPA', 'P3HOPC', 300, 280);
    await pay('P3-T4', 'P3HOPB', 'P3HOPD', 600, 270);
    const c = await complain('p3-inv', report('P3TV', ['P3-T1'])).expect(201);
    const t = (await api().get(`/api/complaints/${c.body.ref}/trace?hops=4`).set(as('p3-inv')).expect(200)).body.hops;
    const at = (id: string) => t.find((h: any) => h.account_id === id);
    expect(at('P3HOPA')).toMatchObject({ hop: 1, received: 1000, forwarded: 900, remaining: 100 });
    expect(at('P3HOPB')).toMatchObject({ hop: 2, received: 600, remaining: 0 });
    expect(at('P3HOPC')).toMatchObject({ hop: 2, received: 300, remaining: 300 });
    expect(at('P3HOPD')).toMatchObject({ hop: 3, received: 600, remaining: 600 });
    expect(at('P3BEFORE')).toBeUndefined();
    const short = (await api().get(`/api/complaints/${c.body.ref}/trace?hops=1`).set(as('p3-inv')).expect(200)).body.hops;
    expect(short.map((h: any) => h.account_id)).toEqual(['P3HOPA']);
  });

  it('lets an investigator change the level with a written reason, and withdraw within 24 hours', async () => {
    await pay('P3-M1', 'P3MV', 'P3MPAYEE', 300, 100);
    const c = (await complain('p3-inv', report('P3MV', ['P3-M1'])).expect(201)).body;
    await api().post(`/api/complaints/${c.ref}/trust`).set(as('p3-inv')).send({ level: 'L0' }).expect(400);
    const down = await api().post(`/api/complaints/${c.ref}/trust`).set(as('p3-inv')).send({ level: 'L0', reason: 'Regular payee for months, a dispute' }).expect(200);
    expect(down.body.trust_level).toBe('L0');
    expect(down.body.trust_note).toMatch(/dispute/);
    await api().post(`/api/complaints/${c.ref}/withdraw`).set(as('p3-inv2')).expect(403);
    await api().post(`/api/complaints/${c.ref}/withdraw`).set(as('p3-inv')).expect(200);
    await api().post(`/api/complaints/${c.ref}/withdraw`).set(as('p3-inv')).expect(409);
    // The payment is free to be reported again.
    expect((await complain('p3-inv', report('P3MV', ['P3-M1'])).expect(201)).body.trust_level).toBe('L1');
  });

  it('keeps complaints inside the organisation, and out of reach of the bank desk', async () => {
    const list = (await api().get('/api/complaints').set(as('p3-inv')).expect(200)).body;
    expect(list.total).toBeGreaterThan(0);
    const ref = list.complaints[0].ref;
    await api().get(`/api/complaints/${ref}`).set(as('p3-b-inv')).expect(404);
    expect((await api().get('/api/complaints').set(as('p3-b-inv')).expect(200)).body.total).toBe(0);
    await api().get('/api/complaints').set(as('p3-bank')).expect(403);
  });

  it.each([
    ['no payments', { victim_account: 'V', txn_ids: [], scam_type: 'other', channel: 'app' }],
    ['unknown scam type', { victim_account: 'V', txn_ids: ['T'], scam_type: 'prank', channel: 'app' }],
    ['unknown channel', { victim_account: 'V', txn_ids: ['T'], scam_type: 'other', channel: 'whatsapp' }],
  ])('refuses a complaint with %s (400)', async (_n, body) => {
    await complain('p3-inv', body).expect(400);
  });
});

describe('Bank action requests', () => {
  let caseId: string;
  let l2Ref: string;
  let l1Ref: string;

  beforeAll(async () => {
    const c = (await api().post('/api/incidents').set(as('p3-inv')).send({ user_id: MULE, incident_type: 'Money mule' }).expect(201)).body;
    caseId = c.case_id;
    await api().patch(`/api/incidents/${caseId}`).set(as('p3-inv')).send({ status: 'triage' }).expect(200);
    await api().patch(`/api/incidents/${caseId}`).set(as('p3-inv')).send({ status: 'investigating' }).expect(200);
    l2Ref = (await complain('p3-inv', report('S06', [await txnOf('S06', MULE)])).expect(201)).body.ref;
    await pay('P3-A1', 'P3AV', 'P3AQUIET', 400, 200);
    l1Ref = (await complain('p3-inv', report('P3AV', ['P3-A1'])).expect(201)).body.ref;
    for (const ref of [l2Ref, l1Ref]) await api().post(`/api/incidents/${caseId}/links`).set(as('p3-inv')).send({ kind: 'complaint', ref_id: ref }).expect(201);
  });

  const ask = (uid: string, body: object) => api().post('/api/actions').set(as(uid)).send({ case_id: caseId, ...body });
  const hold = { account_id: MULE, type: 'hold', amount: 50000 };

  it('refuses a hold with no legal basis, or backed only by an L1 complaint', async () => {
    await ask('p3-sup', hold).expect(422);
    await ask('p3-sup', { ...hold, legal_basis_kind: 'complaint', legal_basis_ref: l1Ref }).expect(422);
    await ask('p3-sup', { ...hold, account_id: 'P3AQUIET', legal_basis_kind: 'complaint', legal_basis_ref: l1Ref }).expect(422);
    await ask('p3-sup', { account_id: MULE, type: 'hold', legal_basis_kind: 'ncrp_ack', legal_basis_ref: 'NCRP-9' }).expect(400); // a hold names an amount
  });

  it('refuses an action on a case that is not under investigation, and on a case of another organisation', async () => {
    const fresh = (await api().post('/api/incidents').set(as('p3-inv')).send({ user_id: MULE, incident_type: 'Money mule' }).expect(201)).body;
    await api().post('/api/actions').set(as('p3-inv')).send({ case_id: fresh.case_id, ...hold, legal_basis_kind: 'ncrp_ack', legal_basis_ref: 'NCRP-9' }).expect(409);
    await api().post('/api/actions').set(as('p3-b-inv')).send({ case_id: caseId, ...hold, legal_basis_kind: 'ncrp_ack', legal_basis_ref: 'NCRP-9' }).expect(404);
    await ask('p3-bank', { ...hold, legal_basis_kind: 'ncrp_ack', legal_basis_ref: 'NCRP-9' }).expect(403);
  });

  it('runs maker → checker → bank desk, and the maker cannot approve their own request', async () => {
    const made = await ask('p3-sup', { ...hold, legal_basis_kind: 'complaint', legal_basis_ref: l2Ref }).expect(201);
    const id = made.body.id;
    expect(made.body).toMatchObject({ status: 'requested', maker_name: 'Tester p3-sup', case_id: caseId });
    expect(made.body.review_by).toBeTruthy();

    await api().post(`/api/actions/${id}/approve`).set(as('p3-inv')).expect(403); // an investigator is never a checker
    const self = await api().post(`/api/actions/${id}/approve`).set(as('p3-sup')).expect(409);
    expect(self.body.error).toMatch(/different supervisor/);
    await api().post(`/api/actions/${id}/bank-decision`).set(as('p3-bank')).send({ decision: 'accepted' }).expect(409); // not approved yet
    expect((await api().get('/api/actions?status=approved').set(as('p3-bank')).expect(200)).body.actions).toHaveLength(0);

    const approved = await api().post(`/api/actions/${id}/approve`).set(as('p3-sup2')).expect(200);
    expect(approved.body).toMatchObject({ status: 'approved', checker_name: 'Tester p3-sup2' });
    expect((await api().get(`/api/incidents/${caseId}`).set(as('p3-inv')).expect(200)).body.status).toBe('action_pending');
    await api().post(`/api/actions/${id}/approve`).set(as('p3-sup2')).expect(409);

    const inbox = (await api().get('/api/actions?status=approved').set(as('p3-bank')).expect(200)).body.actions;
    expect(inbox.map((a: any) => a.id)).toContain(id);
    await api().post(`/api/actions/${id}/bank-decision`).set(as('p3-inv')).send({ decision: 'accepted' }).expect(403);
    const done = await api().post(`/api/actions/${id}/bank-decision`).set(as('p3-bank')).send({ decision: 'accepted', note: 'Hold of 50000 placed' }).expect(200);
    expect(done.body).toMatchObject({ status: 'accepted', bank_decision: 'accepted', bank_actor_name: 'Tester p3-bank' });
    expect((await api().get(`/api/incidents/${caseId}`).set(as('p3-inv')).expect(200)).body.status).toBe('action_taken');

    // The release goes through the same two people, and ends the hold.
    const release = await ask('p3-sup2', { account_id: MULE, type: 'release', releases_action_id: id }).expect(201);
    await api().post(`/api/actions/${release.body.id}/approve`).set(as('p3-sup')).expect(200);
    await api().post(`/api/actions/${release.body.id}/bank-decision`).set(as('p3-bank')).send({ decision: 'accepted' }).expect(200);
    expect((await api().get(`/api/actions/${id}`).set(as('p3-inv')).expect(200)).body.status).toBe('released');

    const timeline = (await api().get(`/api/incidents/${caseId}/events`).set(as('p3-inv')).expect(200)).body;
    expect(timeline.filter((e: any) => e.type === 'action').map((e: any) => e.payload.step)).toEqual(
      ['requested', 'approve', 'bank_decision', 'requested', 'approve', 'bank_decision']);
  });

  it('lets the checker reject, and sends a bank refusal back to the investigator', async () => {
    const rejected = (await ask('p3-sup', { account_id: MULE, type: 'debit_freeze', legal_basis_kind: 'police_notice', legal_basis_ref: 'FIR-1' }).expect(201)).body;
    await api().post(`/api/actions/${rejected.id}/reject`).set(as('p3-sup2')).send({}).expect(400);
    await api().post(`/api/actions/${rejected.id}/reject`).set(as('p3-sup2')).send({ note: 'Wrong account' }).expect(200);
    await api().post(`/api/actions/${rejected.id}/approve`).set(as('p3-sup2')).expect(409);

    const refused = (await ask('p3-sup', { account_id: MULE, type: 'hold', amount: 1000, legal_basis_kind: 'police_notice', legal_basis_ref: 'FIR-2' }).expect(201)).body;
    await api().post(`/api/actions/${refused.id}/approve`).set(as('p3-sup2')).expect(200);
    await api().post(`/api/actions/${refused.id}/bank-decision`).set(as('p3-bank')).send({ decision: 'rejected', note: 'Funds already gone' }).expect(200);
    expect((await api().get(`/api/actions/${refused.id}`).set(as('p3-inv')).expect(200)).body.status).toBe('declined');
  });

  it('keeps requests away from other organisations, and the database refuses a self-approval too', async () => {
    const made = (await ask('p3-sup', { account_id: MULE, type: 'monitor' }).expect(201)).body;
    await api().get(`/api/actions/${made.id}`).set(as('p3-b-inv')).expect(404);
    await expect(db(`UPDATE action_requests SET checker = maker WHERE id = $1`, [made.id])).rejects.toThrow(/action_checker_not_maker/);
  });
});

describe('Evidence custody', () => {
  it('registers a file against a case, and a second person verifies or disputes it', async () => {
    const c = (await api().post('/api/incidents').set(as('p3-inv')).send({ user_id: MULE, incident_type: 'Money mule' }).expect(201)).body;
    const file = await api().post('/api/evidence').set(as('p3-inv')).send({ incident_id: c.id, file_url: 'screenshot.png', file_type: 'image/png', sha256_hash: 'f1'.repeat(32) }).expect(201);
    expect(file.body).toMatchObject({ status: 'registered', registered_by: inv });
    await api().post(`/api/evidence/${file.body.id}/verify`).set(as('p3-inv')).expect(409); // not the person who registered it
    const verified = await api().post(`/api/evidence/${file.body.id}/verify`).set(as('p3-inv2')).expect(200);
    expect(verified.body).toMatchObject({ status: 'verified', verified_by: inv2 });
    await api().post(`/api/evidence/${file.body.id}/verify`).set(as('p3-b-inv')).expect(404);
    const list = (await api().get(`/api/evidence?incident_id=${c.id}`).set(as('p3-inv')).expect(200)).body;
    expect(list).toMatchObject([{ id: file.body.id, status: 'verified', registered_by_name: 'Tester p3-inv', verified_by_name: 'Tester p3-inv2' }]);
    const foreign = await api().get(`/api/evidence?incident_id=${c.id}`).set(as('p3-b-inv')).expect(200);
    expect(foreign.body).toEqual([]);
    const steps = (await api().get(`/api/incidents/${c.case_id}/events`).set(as('p3-inv')).expect(200)).body.filter((e: any) => e.type === 'evidence');
    expect(steps.map((e: any) => e.payload.step)).toEqual(['registered', 'verified']);
  });
});

describe('Model registry, labels and drift (phase 4)', () => {
  it('lists registered model versions, the active one first', async () => {
    await db(`INSERT INTO model_versions (version, algorithm, trained_at, data_window, metrics, is_active) VALUES
      ('P3 old@1', 'Random Forest', now() - interval '2 days', 'test', '{"by_world": {"F1": 0.8}}', false),
      ('P3 live@2', 'Random Forest', now() - interval '1 day', 'test', '{"by_world": {"F1": 0.9}}', true)`);
    const res = await api().get('/api/model/versions').set(as('p3-inv')).expect(200);
    const mine = res.body.filter((v: any) => v.version.startsWith('P3 '));
    expect(mine.map((v: any) => v.version)).toEqual(['P3 live@2', 'P3 old@1']);
    expect(mine[0]).toMatchObject({ is_active: true, metrics: { by_world: { F1: 0.9 } } });
    await db(`DELETE FROM model_versions WHERE version LIKE 'P3 %'`);
  });

  it('counts the labels investigators have written, by source', async () => {
    const res = await api().get('/api/model/labels').set(as('p3-inv')).expect(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(res.body.counts).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'mule', source: 'case' }), expect.objectContaining({ label: 'legit', source: 'dismiss' })]));
  });

  it('says so when the ML service cannot give a drift report', async () => {
    await api().get('/api/model/drift').set(as('p3-inv')).expect(503);
  });
});

describe('Phase 3 follow-ups', async () => {
  const { upsertAlert } = await import('../src/worker/scorer');
  it('rates a case by its alert\'s tier when it came from an alert, not by the reported amount', async () => {
    const id = await newAlert('P3R1', 'High');
    const c = (await api().post(`/api/alerts/${id}/case`).set(as('p3-inv')).expect(201)).body;
    const list = (await api().get(`/api/incidents?search=${c.case_id}`).set(as('p3-inv')).expect(200)).body.cases;
    expect(list[0]).toMatchObject({ case_id: c.case_id, risk_level: 'High' }); // reported amount is 50000: the amount band alone would say Medium
  });

  it('leaves an account alone for 24 hours after a dismissal, unless it now scores High over a dismissed Medium', async () => {
    await pay('P3-W1', 'P3WA', 'P3WATCH', 100, 60);
    const medium = await newAlert('P3WATCH', 'Medium');
    await api().post(`/api/alerts/${medium}/dismiss`).set(as('p3-inv')).send({ reason_code: 'duplicate' }).expect(200);
    const live = async () => (await db(`SELECT id, tier FROM alerts WHERE account_id = 'P3WATCH' AND status NOT IN ('dismissed')`)).rows;

    await upsertAlert(pool, 'P3WATCH', 'Medium', 55, 1000, 'P3-W1', ['again']);
    expect(await live()).toHaveLength(0);
    await upsertAlert(pool, 'P3WATCH', 'High', 85, 1000, 'P3-W1', ['much worse']);
    expect(await live()).toMatchObject([{ tier: 'High' }]);

    await db(`DELETE FROM alerts WHERE account_id = 'P3WATCH'`);
    await db(`INSERT INTO alerts (org_id, account_id, tier, score, priority, status, dismissed_at) VALUES ((SELECT id FROM organizations WHERE is_default), 'P3WATCH', 'High', 80, 50, 'dismissed', now())`);
    await upsertAlert(pool, 'P3WATCH', 'High', 90, 1000, 'P3-W1', ['after a High dismissal']);
    expect(await live()).toHaveLength(0);
    await db(`UPDATE alerts SET dismissed_at = now() - interval '25 hours' WHERE account_id = 'P3WATCH'`);
    await upsertAlert(pool, 'P3WATCH', 'High', 90, 1000, 'P3-W1', ['a day later']);
    expect(await live()).toHaveLength(1);
  });

  it('returns an alert nobody opened a case for to the queue when its deadline is near', async () => {
    const id = await newAlert('P3S1');
    await api().post(`/api/alerts/${id}/assign`).set(as('p3-inv')).send({}).expect(200);
    await db(`UPDATE alerts SET sla_due_at = now() + interval '5 minutes' WHERE id = $1`, [id]);
    const row = (await api().get('/api/alerts').set(as('p3-inv')).expect(200)).body.alerts.find((a: any) => a.id === id);
    expect(row).toMatchObject({ status: 'open', assignee: null });
    expect(new Date(row.sla_due_at).getTime()).toBeGreaterThan(Date.now() + 20 * 60000);

    const withCase = await newAlert('P3S2');
    await api().post(`/api/alerts/${withCase}/case`).set(as('p3-inv')).expect(201);
    await db(`UPDATE alerts SET sla_due_at = now() + interval '5 minutes' WHERE id = $1`, [withCase]);
    const kept = (await api().get('/api/alerts').set(as('p3-inv')).expect(200)).body.alerts.find((a: any) => a.id === withCase);
    expect(kept.status).toBe('assigned');
  });

  it('shows a supervisor what each person holds and what is late, and nobody else', async () => {
    const id = await newAlert('P3S3');
    await api().post(`/api/alerts/${id}/assign`).set(as('p3-inv2')).send({}).expect(200);
    await db(`UPDATE alerts SET sla_due_at = now() + interval '20 minutes' WHERE id = $1`, [id]);
    const res = await api().get('/api/alerts/workload').set(as('p3-sup')).expect(200);
    const row = res.body.people.find((p: any) => p.id === inv2);
    expect(row.alerts_held).toBeGreaterThanOrEqual(1);
    expect(res.body.people.every((p: any) => ['investigator', 'supervisor'].includes(p.role))).toBe(true);
    expect(typeof res.body.unassigned_alerts).toBe('number');
    await api().get('/api/alerts/workload').set(as('p3-inv')).expect(403);
  });

  it('does not count two victims on one device as independent, and flags them as a report cluster', async () => {
    await pay('P3-K1', 'P3KA', 'P3KPOOL', 500, 900);
    await pay('P3-K2', 'P3KB', 'P3KPOOL', 500, 880);
    await db(`UPDATE accounts SET device_id = 'dev-1' WHERE account_id IN ('P3KA', 'P3KB')`);
    const a = (await complain('p3-inv', report('P3KA', ['P3-K1'])).expect(201)).body;
    const b = (await complain('p3-inv', report('P3KB', ['P3-K2'])).expect(201)).body;
    expect(b.trust_level).toBe('L1'); // one story told twice, not two victims
    const detail = (await api().get(`/api/complaints/${a.ref}`).set(as('p3-inv')).expect(200)).body;
    expect(detail.trust_level).toBe('L1');
    expect(detail.report_cluster).toEqual([b.ref]);

    await pay('P3-K3', 'P3KC', 'P3KPOOL', 500, 860);
    const c = (await complain('p3-inv', report('P3KC', ['P3-K3'])).expect(201)).body;
    expect(c.trust_level).toBe('L2'); // a third victim on another device is independent of both
    expect((await api().get(`/api/complaints/${c.ref}`).set(as('p3-inv')).expect(200)).body.report_cluster).toEqual([]);
  });
});

describe('Demo scenario, end to end', () => {
  it('alert → case → complaint → trace → hold approved by a second person → bank desk → closed as a mule → label stored', async () => {
    // A ring: three victims pay a mule that forwards the money within minutes.
    await pay('P3-E1', 'P3EV1', 'P3EMULE', 4000, 400);
    await pay('P3-E2', 'P3EV2', 'P3EMULE', 3000, 395);
    await pay('P3-E3', 'P3EMULE', 'P3ECASH', 6500, 390);
    const alert = await newAlert('P3EMULE', 'High');

    // 1. The alert is in the queue; an investigator opens a case and starts work.
    const queue = (await api().get('/api/alerts?tier=High').set(as('p3-inv')).expect(200)).body.alerts;
    expect(queue.map((a: any) => a.id)).toContain(alert);
    const c = (await api().post(`/api/alerts/${alert}/case`).set(as('p3-inv')).expect(201)).body;
    await api().patch(`/api/incidents/${c.case_id}`).set(as('p3-inv')).send({ status: 'triage' }).expect(200);
    await api().patch(`/api/incidents/${c.case_id}`).set(as('p3-inv')).send({ status: 'investigating' }).expect(200);

    // 2. A victim complains; it is verified, corroborated by the fast cash-out, and traced.
    const complaint = (await complain('p3-inv', report('P3EV1', ['P3-E1'])).expect(201)).body;
    expect(complaint.trust_level).toBe('L2');
    await api().post(`/api/incidents/${c.case_id}/links`).set(as('p3-inv')).send({ kind: 'complaint', ref_id: complaint.ref }).expect(201);
    const hops = (await api().get(`/api/complaints/${complaint.ref}/trace`).set(as('p3-inv')).expect(200)).body.hops;
    expect(hops[0]).toMatchObject({ account_id: 'P3EMULE', hop: 1 });
    expect(hops.map((h: any) => h.account_id)).toContain('P3ECASH');

    // 3. The investigator asks for a hold on the cash-out account; a second person approves; the bank records it.
    const ask = await api().post('/api/actions').set(as('p3-inv')).send({
      case_id: c.case_id, account_id: 'P3EMULE', type: 'hold', amount: 4000, legal_basis_kind: 'complaint', legal_basis_ref: complaint.ref }).expect(201);
    await api().post(`/api/actions/${ask.body.id}/approve`).set(as('p3-sup')).expect(200);
    await api().post(`/api/actions/${ask.body.id}/bank-decision`).set(as('p3-bank')).send({ decision: 'accepted', note: 'Held 4000' }).expect(200);
    expect((await api().get(`/api/incidents/${c.case_id}`).set(as('p3-inv')).expect(200)).body.status).toBe('action_taken');

    // 4. The case is closed as a confirmed mule and the label is stored.
    await api().patch(`/api/incidents/${c.case_id}`).set(as('p3-inv')).send({ status: 'closed', disposition: 'confirmed_mule' }).expect(200);
    expect((await db(`SELECT label, source FROM labels WHERE account_id = 'P3EMULE'`)).rows).toEqual([{ label: 'mule', source: 'case' }]);
    const steps = (await api().get(`/api/incidents/${c.case_id}/events`).set(as('p3-inv')).expect(200)).body.map((e: any) => e.type);
    expect(steps).toEqual(expect.arrayContaining(['created', 'status', 'link', 'action']));
  });
});
