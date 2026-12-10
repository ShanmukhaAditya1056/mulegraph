// Write cases. Runs last (after 20-read), against the same disposable database; every record
// it creates carries RUN_TAG so it is recognisable. Nothing outside the QA database is touched.
import { describe, expect, beforeAll, afterAll } from 'vitest';
import { io } from 'socket.io-client';
import { kase, get, post, newAnalyst, closeAll, sql, cypher, waitFor, leaksInternals, RUN_TAG, API } from '../lib/qa.mjs';

let a; // case creator
let b; // second analyst, for isolation checks
beforeAll(async () => { a = await newAnalyst('write-a'); b = await newAnalyst('write-b'); });
afterAll(async () => {
  await post('/api/simulate/stop', {}, { as: a.token }).catch(() => {});
  await closeAll();
});

const W = { roles: ['analyst'], tags: ['regression'] };
const defect = (where, summary) => ({ defect: { where, summary }, tags: ['regression', 'known-defect'] });
const tag = (s) => `${s} ${RUN_TAG}`;

describe('cases: create and validate', () => {
  const C = { ...W, module: 'Cases', feature: 'API-INCIDENTS' };
  let created;

  kase({ ...C, id: 'API-INCIDENTS-CREATE-001', priority: 'P1', tags: ['smoke', 'regression', 'critical'], title: 'An analyst opens a case; it is stored with them as creator',
    steps: ['POST /api/incidents { user_id, incident_type, description, reported_amount }', 'Read the row from Postgres'], fixtureRef: 'seed:MULE01',
    expected: '201 with case_id CAS-nnnn and created_by_name; row created_by = the analyst; status Open' },
  async (_c, observe) => {
    const r = await post('/api/incidents', { user_id: 'MULE01', incident_type: tag('Money mule'), description: 'Opened by the QA suite', reported_amount: '75000' }, { as: a.token });
    created = r.body;
    const [row] = await sql('SELECT i.status, i.reported_amount, u.firebase_uid FROM incidents i JOIN users u ON u.id = i.created_by WHERE case_id = $1', [r.body.case_id]);
    observe({ status: r.status, case_id: r.body.case_id, row });
    expect(r.status).toBe(201);
    expect(r.body.case_id).toMatch(/^CAS-\d{4}$/);
    expect(r.body.created_by_name).toBe('QA write-a');
    expect(row).toMatchObject({ status: 'Open', firebase_uid: a.uid });
    expect(Number(row.reported_amount)).toBe(75000);
  });

  kase({ ...C, id: 'API-INCIDENTS-CREATE-PERSIST-001', priority: 'P1', tags: ['regression', 'critical'], title: 'A created case can be read back and is High risk at 75,000 (cases: High above 50,000)',
    steps: ['GET /api/incidents/<new case>'], fixtureRef: 'created:API-INCIDENTS-CREATE-001', expected: '200 with the same suspect and type; list shows risk High' },
  async (_c, observe) => {
    expect(created?.case_id, 'depends on API-INCIDENTS-CREATE-001').toBeTruthy();
    const r = await get(`/api/incidents/${created.case_id}`, { as: b.token });
    const list = await get(`/api/incidents?search=${encodeURIComponent(created.case_id)}`, { as: b.token });
    observe({ detail: r.body, risk: list.body.cases[0]?.risk_level });
    expect(r.body).toMatchObject({ case_id: created.case_id, user_id: 'MULE01', incident_type: tag('Money mule') });
    expect(list.body.cases[0].risk_level).toBe('High');
  });

  kase({ ...C, id: 'API-INCIDENTS-MINE-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: '"My cases" shows only the caller\'s own cases',
    steps: ['GET /api/incidents?mine=true as the creator', 'Same as another analyst'], fixtureRef: 'created:API-INCIDENTS-CREATE-001',
    expected: 'creator sees the new case; the other analyst sees zero cases' },
  async (_c, observe) => {
    const mine = await get('/api/incidents?mine=true', { as: a.token });
    const theirs = await get('/api/incidents?mine=true', { as: b.token });
    observe({ creator: mine.body.cases.map((c) => c.case_id), other: theirs.body.total });
    expect(mine.body.cases.map((c) => c.case_id)).toContain(created.case_id);
    expect(theirs.body.total).toBe(0);
  });

  kase({ ...C, id: 'API-INCIDENTS-VIEW-LOGGED-001', priority: 'P2', title: 'Opening and viewing a case are both recorded in the activity log',
    steps: ['GET /api/me/activity as the creator and as the viewer'], fixtureRef: 'created:API-INCIDENTS-CREATE-001',
    expected: 'creator has open_case for the case; viewer has view_case for it' },
  async (_c, observe) => {
    const opened = await waitFor(async () => (await get('/api/me/activity', { as: a.token })).body.entries.find((e) => e.action === 'open_case' && e.target === created.case_id));
    const viewed = await waitFor(async () => (await get('/api/me/activity', { as: b.token })).body.entries.find((e) => e.action === 'view_case' && e.target === created.case_id));
    observe({ opened, viewed });
    expect(opened).toBeTruthy();
    expect(viewed).toBeTruthy();
  });

  const invalid = [
    ['NO-SUSPECT', { incident_type: 'X' }, 'user_id'],
    ['NO-TYPE', { user_id: 'MULE01' }, 'incident_type'],
    ['BLANK-TYPE', { user_id: 'MULE01', incident_type: '   ' }, 'incident_type'],
    ['NEGATIVE-AMOUNT', { user_id: 'MULE01', incident_type: 'X', reported_amount: -5 }, 'reported_amount'],
    ['TEXT-AMOUNT', { user_id: 'MULE01', incident_type: 'X', reported_amount: 'lots' }, 'reported_amount'],
    ['HUGE-AMOUNT', { user_id: 'MULE01', incident_type: 'X', reported_amount: 1e13 }, 'reported_amount'],
    ['LONG-DESCRIPTION', { user_id: 'MULE01', incident_type: 'X', description: 'd'.repeat(5001) }, 'description'],
    ['LONG-SUSPECT', { user_id: 'M'.repeat(101), incident_type: 'X' }, 'user_id'],
  ];
  for (const [key, body, field] of invalid) {
    kase({ ...C, id: `API-INCIDENTS-INVALID-${key}-001`, priority: 'P2', title: `Case creation rejects ${key.toLowerCase().replace(/-/g, ' ')}`,
      steps: [`POST /api/incidents ${JSON.stringify(body).slice(0, 80)}`], fixtureRef: null, expected: `400 naming ${field}; nothing stored` },
    async (_c, observe) => {
      const before = (await sql('SELECT COUNT(*)::int AS n FROM incidents'))[0].n;
      const r = await post('/api/incidents', body, { as: a.token });
      const after = (await sql('SELECT COUNT(*)::int AS n FROM incidents'))[0].n;
      observe({ status: r.status, fields: r.body?.fields, stored: after - before });
      expect(r.status).toBe(400);
      expect(r.body.fields).toContain(field);
      expect(after).toBe(before);
    });
  }

  kase({ ...C, id: 'API-INCIDENTS-EMPTY-AMOUNT-001', priority: 'P3', title: 'An empty amount from the web form is stored as no amount',
    steps: ['POST /api/incidents { reported_amount: "" }'], fixtureRef: null, expected: '201 with reported_amount null' },
  async (_c, observe) => {
    const r = await post('/api/incidents', { user_id: 'N01', incident_type: tag('No amount'), reported_amount: '' }, { as: a.token });
    observe(r.body);
    expect(r.status).toBe(201);
    expect(r.body.reported_amount).toBeNull();
  });

  kase({ ...C, id: 'API-INCIDENTS-XSS-STORED-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'Markup in a case description is stored as text and served as JSON',
    steps: ['POST a case whose description is <script>alert(1)</script>', 'GET it back'], fixtureRef: null,
    expected: 'returned verbatim inside application/json with nosniff, never as HTML' },
  async (_c, observe) => {
    const payload = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const r = await post('/api/incidents', { user_id: 'N02', incident_type: tag('XSS probe'), description: payload }, { as: a.token });
    const g = await get(`/api/incidents/${r.body.case_id}`, { as: a.token });
    observe({ type: g.headers.get('content-type'), nosniff: g.headers.get('x-content-type-options'), description: g.body.description });
    expect(g.headers.get('content-type')).toMatch(/^application\/json/);
    expect(g.headers.get('x-content-type-options')).toBe('nosniff');
    expect(g.body.description).toBe(payload);
  });

  kase({ ...C, id: 'API-INCIDENTS-MASS-ASSIGN-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'Clients cannot set status, creator or case number on create',
    steps: ['POST /api/incidents with status=Closed, created_by=1, case_id=CASE-QA-001, ai_risk_level=Low'], fixtureRef: 'seed:CASE-QA-001',
    expected: 'new case is Open, created by the caller, with its own CAS-nnnn number; CASE-QA-001 unchanged' },
  async (_c, observe) => {
    const r = await post('/api/incidents', { user_id: 'N01', incident_type: tag('Mass assign'), status: 'Closed', created_by: 1, case_id: 'CASE-QA-001', ai_risk_level: 'Low' }, { as: a.token });
    const [seed] = await sql("SELECT status FROM incidents WHERE case_id = 'CASE-QA-001'");
    const [mineRow] = await sql('SELECT u.firebase_uid FROM incidents i JOIN users u ON u.id = i.created_by WHERE i.case_id = $1', [r.body.case_id]);
    observe({ case_id: r.body.case_id, status: r.body.status, ai: r.body.ai_risk_level, seedStatus: seed.status });
    expect(r.status).toBe(201);
    expect(r.body.case_id).not.toBe('CASE-QA-001');
    expect(r.body.status).toBe('Open');
    expect(r.body.ai_risk_level).toBe('Pending');
    expect(mineRow.firebase_uid).toBe(a.uid);
    expect(seed.status).toBe('Open');
  });

  kase({ ...C, id: 'API-INCIDENT-EVIDENCE-STUB-001', feature: 'API-INCIDENT-EVIDENCE', priority: 'P3', tags: ['regression', 'static-ui'],
    title: 'Attach evidence to a case', blocked: 'POST /api/incidents/:id/evidence is a product stub (fixed hash, nothing stored); there is no behaviour to verify',
    steps: ['POST /api/incidents/CASE-QA-001/evidence'], fixtureRef: 'seed:CASE-QA-001', expected: 'Evidence stored against the case' },
  async () => {});
});

describe('client activity events', () => {
  const L = { ...W, module: 'Profile', feature: 'API-ME' };
  kase({ ...L, id: 'API-ME-ACTIVITY-SHARE-001', priority: 'P1', tags: ['regression', 'critical'], title: 'A client can record share_report; it shows in the log and summary',
    steps: ['POST /api/me/activity { action: share_report, target: MULE01 }', 'GET /api/me/activity and /api/me/summary'], fixtureRef: 'seed:MULE01',
    expected: '201; newest entry share_report MULE01; reportsShared 1' },
  async (_c, observe) => {
    const r = await post('/api/me/activity', { action: 'share_report', target: 'MULE01' }, { as: b.token });
    const log = await get('/api/me/activity', { as: b.token });
    const sum = await get('/api/me/summary', { as: b.token });
    observe({ status: r.status, newest: log.body.entries[0], shared: sum.body.reportsShared });
    expect(r.status).toBe(201);
    expect(log.body.entries.find((e) => e.action === 'share_report')).toMatchObject({ target: 'MULE01' });
    expect(sum.body.reportsShared).toBe(1);
  });

  kase({ ...L, id: 'API-ME-ACTIVITY-SIGNIN-DEVICE-001', priority: 'P2', title: 'sign_in events keep the device name, trimmed to 100 characters',
    steps: ['POST /api/me/activity { action: sign_in, device: 150 chars }', 'GET /api/me/summary'], fixtureRef: null, expected: 'signIns[0].device is the first 100 characters' },
  async (_c, observe) => {
    const device = 'D'.repeat(150);
    await post('/api/me/activity', { action: 'sign_in', device }, { as: b.token });
    const sum = await get('/api/me/summary', { as: b.token });
    observe({ length: sum.body.signIns[0]?.device?.length });
    expect(sum.body.signIns[0].device).toBe(device.slice(0, 100));
  });

  for (const [key, action] of [['SERVER-ONLY', 'view_account'], ['UNKNOWN', 'delete_everything'], ['MISSING', undefined]]) {
    kase({ ...L, id: `API-ME-ACTIVITY-REJECT-${key}-001`, priority: 'P2', tags: ['security', 'regression'], title: `Clients cannot record ${action ?? 'an action-less'} event`,
      steps: [`POST /api/me/activity { action: ${action} }`], fixtureRef: null, expected: '400 "Unknown action."; nothing stored' },
    async (_c, observe) => {
      const before = (await get('/api/me/activity', { as: b.token })).body.total;
      const r = await post('/api/me/activity', { action, target: 'X' }, { as: b.token });
      const after = (await get('/api/me/activity', { as: b.token })).body.total;
      observe({ status: r.status, before, after });
      expect(r.status).toBe(400);
      expect(after).toBe(before);
    });
  }

  kase({ ...L, id: 'API-ME-ACTIVITY-ISOLATION-001', priority: 'P1', tags: ['security', 'critical', 'regression'], title: 'An analyst never sees another analyst\'s activity',
    steps: ['Analyst B records share_report', 'Analyst A reads /api/me/activity and /api/me/summary'], fixtureRef: null,
    expected: "A's log has no share_report and A's summary has reportsShared 0" },
  async (_c, observe) => {
    const log = await get('/api/me/activity?limit=100', { as: a.token });
    const sum = await get('/api/me/summary', { as: a.token });
    observe({ actions: [...new Set(log.body.entries.map((e) => e.action))], shared: sum.body.reportsShared });
    expect(log.body.entries.some((e) => e.action === 'share_report')).toBe(false);
    expect(sum.body.reportsShared).toBe(0);
  });

  kase({ ...L, id: 'API-ME-SUMMARY-CASES-001', priority: 'P2', title: 'Summary counts the caller\'s cases by status',
    steps: ['GET /api/me/summary as the analyst who opened cases'], fixtureRef: 'created:cases', expected: 'casesByStatus Open equals the number of cases they opened' },
  async (_c, observe) => {
    const n = (await sql('SELECT COUNT(*)::int AS n FROM incidents i JOIN users u ON u.id = i.created_by WHERE u.firebase_uid = $1', [a.uid]))[0].n;
    const sum = await get('/api/me/summary', { as: a.token });
    observe(sum.body.casesByStatus);
    expect(sum.body.casesByStatus).toEqual([{ status: 'Open', n }]);
  });
});

describe('evidence and reports records', () => {
  const hash = 'a'.repeat(64);
  const E = { ...W, module: 'Evidence', feature: 'API-EVIDENCE' };
  kase({ ...E, id: 'API-EVIDENCE-CREATE-001', priority: 'P2', title: 'An evidence record is stored against a case and read back',
    steps: ['POST /api/evidence { incident_id, file_url, file_type, sha256_hash }', 'GET /api/evidence/<id>'], fixtureRef: 'seed:CASE-QA-001',
    expected: '201 then 200 with the same hash and case' },
  async (_c, observe) => {
    const [inc] = await sql("SELECT id FROM incidents WHERE case_id = 'CASE-QA-001'");
    const r = await post('/api/evidence', { incident_id: inc.id, file_url: `qa://${RUN_TAG}/statement.pdf`, file_type: 'application/pdf', sha256_hash: hash }, { as: a.token });
    const g = await get(`/api/evidence/${r.body.id}`, { as: a.token });
    observe({ create: r.status, read: g.status, hash: g.body?.sha256_hash });
    expect(r.status).toBe(201);
    expect(g.body).toMatchObject({ incident_id: inc.id, sha256_hash: hash });
  });

  kase({ ...E, id: 'API-EVIDENCE-DETAIL-MISSING-001', priority: 'P3', title: 'Missing evidence id returns 404',
    steps: ['GET /api/evidence/999999'], fixtureRef: null, expected: '404' },
  async (_c, observe) => {
    const r = await get('/api/evidence/999999', { as: a.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(404);
  });

  kase({ ...E, ...defect('api/src/routes/evidence.ts (GET /:id)', 'a non-numeric id reaches Postgres as an integer and fails with 500'),
    id: 'API-EVIDENCE-DETAIL-TEXT-ID-001', priority: 'P2', title: 'Evidence detail with a non-numeric id is a client error',
    steps: ['GET /api/evidence/abc'], fixtureRef: null, expected: '400 or 404' },
  async (_c, observe) => {
    const r = await get('/api/evidence/abc', { as: a.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect([400, 404]).toContain(r.status);
  });

  for (const [key, body, why] of [
    ['NO-HASH', (id) => ({ incident_id: id, file_url: 'qa://x' }), 'sha256_hash is required'],
    ['BAD-HASH', (id) => ({ incident_id: id, file_url: 'qa://x', sha256_hash: 'not-a-hash' }), 'sha256_hash must be 64 hex characters'],
    ['NO-CASE', () => ({ incident_id: 999999, file_url: 'qa://x', sha256_hash: hash }), 'incident_id must name an existing case'],
  ]) {
    kase({ ...E, ...defect('api/src/routes/evidence.ts (POST /)', 'no input validation: bad input is passed to Postgres (500 on constraint errors, stored when unconstrained)'),
      id: `API-EVIDENCE-INVALID-${key}-001`, priority: 'P2', title: `Evidence creation is refused when ${why}`,
      steps: [`POST /api/evidence (${why})`], fixtureRef: 'seed:CASE-QA-001', expected: '400; nothing stored' },
    async (_c, observe) => {
      const [inc] = await sql("SELECT id FROM incidents WHERE case_id = 'CASE-QA-001'");
      const before = (await sql('SELECT COUNT(*)::int AS n FROM evidence'))[0].n;
      const r = await post('/api/evidence', body(inc.id), { as: a.token });
      const after = (await sql('SELECT COUNT(*)::int AS n FROM evidence'))[0].n;
      observe({ status: r.status, stored: after - before, leaks: leaksInternals(r.text) });
      expect(r.status).toBe(400);
      expect(after).toBe(before);
    });
  }

  const R = { ...W, module: 'Reports', feature: 'API-REPORTS' };
  kase({ ...R, id: 'API-REPORTS-CREATE-001', priority: 'P2', title: 'A report record is stored with its metadata and read back',
    steps: ['POST /api/reports { investigation_id, generated_pdf_url, metadata }', 'GET /api/reports/<id>'], fixtureRef: 'seed:investigation',
    expected: '201 then 200 with the same metadata' },
  async (_c, observe) => {
    const [inv] = await sql('SELECT MIN(id) AS id FROM investigations');
    const metadata = { account: 'MULE01', run: RUN_TAG };
    const r = await post('/api/reports', { investigation_id: inv.id, generated_pdf_url: `qa://${RUN_TAG}/report.pdf`, metadata }, { as: a.token });
    const g = await get(`/api/reports/${r.body.id}`, { as: a.token });
    observe({ create: r.status, read: g.body });
    expect(r.status).toBe(201);
    expect(g.body.metadata).toEqual(metadata);
  });

  kase({ ...R, id: 'API-REPORTS-DETAIL-MISSING-001', priority: 'P3', title: 'Missing report id returns 404',
    steps: ['GET /api/reports/999999'], fixtureRef: null, expected: '404' },
  async (_c, observe) => {
    const r = await get('/api/reports/999999', { as: a.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(404);
  });

  kase({ ...R, ...defect('api/src/routes/reports.ts (GET /:id)', 'a non-numeric id reaches Postgres as an integer and fails with 500'),
    id: 'API-REPORTS-DETAIL-TEXT-ID-001', priority: 'P2', title: 'Report detail with a non-numeric id is a client error',
    steps: ['GET /api/reports/abc'], fixtureRef: null, expected: '400 or 404' },
  async (_c, observe) => {
    const r = await get('/api/reports/abc', { as: a.token });
    observe(`HTTP ${r.status} ${r.text}`);
    expect([400, 404]).toContain(r.status);
  });

  for (const [key, body, why] of [
    ['EMPTY', {}, 'the body is empty'],
    ['NO-INVESTIGATION', { investigation_id: 999999, generated_pdf_url: 'qa://x' }, 'investigation_id names no investigation'],
  ]) {
    kase({ ...R, ...defect('api/src/routes/reports.ts (POST /)', 'no input validation: an empty body is stored as a blank report; a bad investigation id fails with 500'),
      id: `API-REPORTS-INVALID-${key}-001`, priority: 'P2', title: `Report creation is refused when ${why}`,
      steps: [`POST /api/reports (${why})`], fixtureRef: null, expected: '400; nothing stored' },
    async (_c, observe) => {
      const before = (await sql('SELECT COUNT(*)::int AS n FROM reports'))[0].n;
      const r = await post('/api/reports', body, { as: a.token });
      const after = (await sql('SELECT COUNT(*)::int AS n FROM reports'))[0].n;
      observe({ status: r.status, stored: after - before });
      expect(r.status).toBe(400);
      expect(after).toBe(before);
    });
  }

});

describe('payment ingest', () => {
  const T = { ...W, module: 'Transactions', feature: 'API-TRANSACTIONS' };
  kase({ ...T, id: 'API-TRANSACTIONS-ANALYZE-001', priority: 'P1', tags: ['regression', 'critical'], title: 'Ingesting a payment stores it in Postgres and the graph', needs: ['neo4j'],
    steps: ['POST /api/transactions/analyze { sender_id, receiver_id, amount, upi_id }', 'Read Postgres and Neo4j'], fixtureRef: null,
    expected: '200 analyzed; one transactions row; one SENT edge between the two accounts' },
  async (_c, observe) => {
    const s = `QS${RUN_TAG}`;
    const rcv = `QR${RUN_TAG}`;
    const r = await post('/api/transactions/analyze', { sender_id: s, receiver_id: rcv, amount: 1234, upi_id: `${s.toLowerCase()}@okqa` }, { as: a.token });
    const rows = await sql('SELECT amount FROM transactions WHERE sender_id = $1 AND receiver_id = $2', [s, rcv]);
    const edges = await cypher('MATCH (:Account {id: $s})-[r:SENT]->(:Account {id: $r}) RETURN r.amount AS amount', { s, r: rcv });
    observe({ status: r.status, pg: rows.length, graph: edges.length });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('analyzed');
    expect(rows).toHaveLength(1);
    expect(edges).toHaveLength(1);
  });

  for (const [key, body, why] of [
    ['MISSING-FIELDS', {}, 'sender, receiver and amount are missing'],
    ['TEXT-AMOUNT', { sender_id: 'QA-X', receiver_id: 'QA-Y', amount: 'lots' }, 'the amount is not a number'],
  ]) {
    kase({ ...T, ...defect('api/src/routes/transactions.ts (POST /analyze)', 'no input validation: bad input reaches Postgres and fails with 500'),
      id: `API-TRANSACTIONS-ANALYZE-INVALID-${key}-001`, priority: 'P2', title: `Payment ingest is refused when ${why}`,
      steps: [`POST /api/transactions/analyze (${why})`], fixtureRef: null, expected: '400 naming the bad field; nothing stored' },
    async (_c, observe) => {
      const before = (await sql('SELECT COUNT(*)::int AS n FROM transactions'))[0].n;
      const r = await post('/api/transactions/analyze', body, { as: a.token });
      const after = (await sql('SELECT COUNT(*)::int AS n FROM transactions'))[0].n;
      observe({ status: r.status, body: r.text, stored: after - before });
      expect(r.status).toBe(400);
      expect(after).toBe(before);
    });
  }
});

describe('realtime case event', () => {
  // Lives here, not in 10-platform: it creates a case, which would change the counts 20-read asserts.
  kase({
    ...W, module: 'Realtime', feature: 'API-REALTIME', id: 'API-REALTIME-CASE-EVENT-001', priority: 'P1', tags: ['regression', 'critical'],
    title: 'A verified client connects and receives case_created carrying only the case number',
    steps: ['Connect with a verified token', 'POST /api/incidents as another analyst', 'Wait for case_created'],
    fixtureRef: 'seed:MULE01', expected: 'Event payload is exactly { case_id } matching the created case',
  }, async (_ctx, observe) => {
    const socket = io(API, { auth: { token: b.token }, transports: ['websocket'], reconnection: false, timeout: 8000 });
    try {
      const connected = await new Promise((resolve) => {
        socket.on('connect', () => resolve(true));
        socket.on('connect_error', () => resolve(false));
      });
      expect(connected).toBe(true);
      const got = new Promise((resolve) => socket.on('case_created', resolve));
      const created = await post('/api/incidents', { user_id: 'MULE01', incident_type: tag('Realtime') }, { as: a.token });
      const evt = await Promise.race([got, new Promise((res) => setTimeout(() => res(null), 8000))]);
      observe(`created ${created.status} ${created.body?.case_id}; event ${JSON.stringify(evt)}`);
      expect(created.status).toBe(201);
      expect(evt).toEqual({ case_id: created.body.case_id });
    } finally {
      socket.close();
    }
  });
});

describe('live payment simulator', () => {
  const S = { ...W, module: 'Simulation', feature: 'API-SIMULATION' };
  kase({ ...S, id: 'API-SIMULATION-START-STOP-001', priority: 'P2', timeout: 45_000, title: 'Starting the simulator adds payments; stopping it halts them',
    steps: ['POST /api/simulate/start', 'Wait for a TXN-SIM payment', 'POST /api/simulate/stop', 'Check no new TXN-SIM payment for 7 s'], fixtureRef: null,
    expected: 'start 200; at least one simulated payment within 15 s; stop 200; none after stop' },
  async (_c, observe) => {
    const count = async () => (await sql("SELECT COUNT(*)::int AS n FROM transactions WHERE transaction_id LIKE 'TXN-SIM-%'"))[0].n;
    const start = await post('/api/simulate/start', {}, { as: a.token });
    const grew = await waitFor(async () => (await count()) > 0, 15_000);
    const stop = await post('/api/simulate/stop', {}, { as: a.token });
    await new Promise((r) => setTimeout(r, 1000));
    const atStop = await count();
    await new Promise((r) => setTimeout(r, 7000));
    const later = await count();
    observe({ start: start.status, generated: Boolean(grew), stop: stop.status, atStop, later });
    expect(start.status).toBe(200);
    expect(grew).toBeTruthy();
    expect(stop.status).toBe(200);
    expect(later).toBe(atStop);
  });
});
