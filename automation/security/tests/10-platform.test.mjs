// Token validation, account state, security headers, CORS, body limits, session cookie and
// the Socket.IO handshake. Uses its own emulator user so no other file's rate budget is spent.
import { describe, expect, beforeAll, afterAll } from 'vitest';
import { io } from 'socket.io-client';
import {
  kase, call, get, post, API, WEB_ORIGIN, RUN_TAG, USERS, tokenFor, newAnalyst, createUser, signIn, markVerified,
  unsignedJwt, forgedRs256, idTokenClaims, closeAll, sql,
} from '../lib/qa.mjs';

let me;
beforeAll(async () => { me = await newAnalyst('platform'); });
afterAll(closeAll);

const base = { module: 'Auth', roles: ['guest'], tags: ['security', 'regression'] };

describe('token validation', () => {
  const bad = [
    ['ALG-NONE', 'an unsigned (alg=none) token with valid-looking claims', () => unsignedJwt(idTokenClaims())],
    ['FORGED', 'an RS256 token signed by an unknown key', () => forgedRs256(idTokenClaims())],
    ['GARBAGE', 'a random string', () => 'not-a-jwt'],
    ['TAMPERED', 'a real token with its payload changed to another uid', async () => {
      const real = await tokenFor('analystB');
      const [h, , s] = real.split('.');
      return `${h}.${Buffer.from(JSON.stringify(idTokenClaims({ sub: 'someone-else', user_id: 'someone-else' }))).toString('base64url')}.${s}`;
    }],
  ];
  for (const [key, what, make] of bad) {
    kase({
      ...base, id: `API-TOKEN-${key}-001`, feature: 'API-AUTH', priority: 'P1', tags: ['security', 'critical', 'regression'],
      title: `Bearer ${what} is rejected with 401`, steps: [`GET /api/me with Authorization: Bearer <${what}>`],
      fixtureRef: null, expected: '401 "Sign-in expired or invalid"; no investigator row created',
    }, async (_ctx, observe) => {
      const before = (await sql('SELECT COUNT(*)::int AS n FROM users'))[0].n;
      const r = await get('/api/me', { as: await make() });
      const after = (await sql('SELECT COUNT(*)::int AS n FROM users'))[0].n;
      observe(`HTTP ${r.status} ${r.text.slice(0, 100)}; users ${before}->${after}`);
      expect(r.status).toBe(401);
      expect(after).toBe(before);
    });
  }

  kase({
    ...base, id: 'API-TOKEN-WRONG-SCHEME-001', feature: 'API-AUTH', priority: 'P2',
    title: 'Authorization with a non-Bearer scheme is treated as signed out', steps: ['GET /api/me with Authorization: Basic ...'],
    fixtureRef: null, expected: '401 "Sign in to continue."',
  }, async (_ctx, observe) => {
    const r = await get('/api/me', { headers: { Authorization: `Basic ${Buffer.from('a:b').toString('base64')}` } });
    observe(`HTTP ${r.status} ${r.text}`);
    expect(r.status).toBe(401);
    expect(r.body.error).toMatch(/Sign in/);
  });

  kase({
    ...base, id: 'API-TOKEN-EMPTY-BEARER-001', feature: 'API-AUTH', priority: 'P2',
    title: 'An empty Bearer token is rejected', steps: ['GET /api/me with Authorization: "Bearer "'],
    fixtureRef: null, expected: '401',
  }, async (_ctx, observe) => {
    const r = await get('/api/me', { headers: { Authorization: 'Bearer ' } });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(401);
  });
});

describe('account state', () => {
  kase({
    ...base, id: 'API-AUTH-VERIFY-TRANSITION-001', feature: 'API-AUTH', priority: 'P1', roles: ['unverified', 'analyst'], tags: ['security', 'critical', 'regression'],
    title: 'An account is refused until its email is verified, then allowed with a fresh token',
    steps: ['Create an unverified emulator user', 'GET /api/me -> 403', 'Mark the email verified', 'Sign in again, GET /api/me -> 200'],
    fixtureRef: 'user:created-in-test', expected: '403 email_not_verified before; 200 with the same email after',
  }, async (_ctx, observe) => {
    const email = `transition.${RUN_TAG.toLowerCase()}@qa.mulegraph.test`;
    const u = await createUser({ email, password: 'qa-Transition-1', displayName: 'QA Transition', verified: false });
    const before = await get('/api/me', { as: (await signIn(email, 'qa-Transition-1')).idToken });
    await markVerified(u.uid);
    const after = await get('/api/me', { as: (await signIn(email, 'qa-Transition-1')).idToken });
    observe(`before ${before.status} ${before.body?.code}; after ${after.status} ${after.body?.email}`);
    expect(before.status).toBe(403);
    expect(before.body.code).toBe('email_not_verified');
    expect(after.status).toBe(200);
    expect(after.body.email).toBe(email);
  });

  kase({
    ...base, id: 'API-AUTH-USER-UPSERT-001', feature: 'API-AUTH', priority: 'P2', roles: ['analyst'],
    title: 'First request creates one users row per Firebase uid; repeats do not duplicate it',
    steps: ['GET /api/me twice as a new user', 'Count users rows with that uid'], fixtureRef: 'user:platform',
    expected: 'Exactly one users row, matching the token email',
  }, async (_ctx, observe) => {
    await get('/api/me', { as: me.token });
    await get('/api/me', { as: me.token });
    const rows = await sql('SELECT email FROM users WHERE firebase_uid = $1', [me.uid]);
    observe(`${rows.length} row(s): ${rows.map((r) => r.email).join(', ')}`);
    expect(rows).toHaveLength(1);
    expect(rows[0].email).toBe(me.email);
  });

  kase({
    ...base, id: 'API-AUTH-USER-FIRST-CONCURRENT-001', feature: 'API-AUTH', priority: 'P1', roles: ['analyst'], tags: ['regression', 'known-defect'],
    title: 'A new user\'s first requests succeed when several arrive at once (as the mobile dashboard sends them)',
    steps: ['10 times: create a new verified user', 'Send 5 GET /api/dashboard/stats at the same moment with its token'],
    fixtureRef: 'emulator users race.<run>.<n>@qa.mulegraph.test', expected: 'Every response is 200',
    defect: { where: 'api/src/middleware/user.ts', summary: 'The first-request users upsert handles a conflict on firebase_uid only; concurrent first requests for a new user hit the users_email_key unique index and get 500' },
    timeout: 60_000,
  }, async (_ctx, observe) => {
    const rounds = [];
    for (let i = 1; i <= 10; i++) {
      const email = `race.${RUN_TAG.toLowerCase()}.${i}@qa.mulegraph.test`;
      await createUser({ email, password: 'qa-Race-User-1', displayName: 'QA Race', verified: true });
      const { idToken } = await signIn(email, 'qa-Race-User-1');
      const codes = await Promise.all(Array.from({ length: 5 }, () => get('/api/dashboard/stats', { as: idToken }).then((r) => r.status)));
      rounds.push(codes.join(','));
    }
    observe(rounds.map((r, i) => `round ${i + 1}: ${r}`).join('; '));
    expect(rounds.filter((r) => r.includes('500'))).toEqual([]);
  });
});

describe('headers, CORS and body limits', () => {
  const H = { ...base, module: 'Platform', feature: 'API-HEADERS', roles: ['analyst'] };
  const headerCases = [
    ['NOSNIFF', 'x-content-type-options', (v) => expect(v).toBe('nosniff')],
    ['FRAME', 'x-frame-options', (v) => expect(v).toMatch(/SAMEORIGIN|DENY/)],
    ['HSTS', 'strict-transport-security', (v) => expect(v).toMatch(/max-age=\d+/)],
    ['CSP', 'content-security-policy', (v) => expect(v).toMatch(/default-src/)],
    ['REFERRER', 'referrer-policy', (v) => expect(v).toBeTruthy()],
    ['NO-POWERED-BY', 'x-powered-by', (v) => expect(v).toBeNull()],
  ];
  for (const [key, header, check] of headerCases) {
    kase({
      ...H, id: `API-HEADERS-${key}-001`, priority: 'P2',
      title: key === 'NO-POWERED-BY' ? 'Responses do not reveal the server framework (no X-Powered-By)' : `Responses set ${header}`,
      steps: ['GET /api/dashboard/stats as an analyst', `Read the ${header} response header`], fixtureRef: null,
      expected: key === 'NO-POWERED-BY' ? 'header absent' : `${header} present with a safe value`,
    }, async (_ctx, observe) => {
      const r = await get('/api/dashboard/stats', { as: me.token });
      const v = r.headers.get(header);
      observe(`${header}: ${v}`);
      check(v);
    });
  }

  kase({
    ...H, id: 'API-CORS-ALLOWED-ORIGIN-001', priority: 'P2',
    title: 'The web app origin is allowed with credentials', steps: [`GET /api/health with Origin: ${WEB_ORIGIN}`],
    fixtureRef: null, expected: 'Access-Control-Allow-Origin equals the web origin; Allow-Credentials true',
  }, async (_ctx, observe) => {
    const r = await get('/api/health', { headers: { Origin: WEB_ORIGIN } });
    observe(`ACAO ${r.headers.get('access-control-allow-origin')} ACAC ${r.headers.get('access-control-allow-credentials')}`);
    expect(r.headers.get('access-control-allow-origin')).toBe(WEB_ORIGIN);
    expect(r.headers.get('access-control-allow-credentials')).toBe('true');
  });

  kase({
    ...H, id: 'API-CORS-FOREIGN-ORIGIN-001', priority: 'P1', tags: ['security', 'critical', 'regression'],
    title: 'A foreign origin is not allowed to read responses', steps: ['GET /api/health with Origin: https://evil.example'],
    fixtureRef: null, expected: 'Access-Control-Allow-Origin is not the foreign origin and not *',
  }, async (_ctx, observe) => {
    const r = await get('/api/health', { headers: { Origin: 'https://evil.example' } });
    const acao = r.headers.get('access-control-allow-origin');
    observe(`ACAO ${acao}`);
    expect(acao).not.toBe('https://evil.example');
    expect(acao).not.toBe('*');
  });

  kase({
    ...H, id: 'API-CORS-PREFLIGHT-001', priority: 'P3',
    title: 'Preflight for the web origin succeeds without a token', steps: ['OPTIONS /api/incidents with Origin and Access-Control-Request-Method: POST'],
    fixtureRef: null, expected: '204 with Access-Control-Allow-Methods including POST',
  }, async (_ctx, observe) => {
    const r = await call('OPTIONS', '/api/incidents', { headers: { Origin: WEB_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
    observe(`HTTP ${r.status} methods ${r.headers.get('access-control-allow-methods')}`);
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-methods')).toMatch(/POST/);
  });

  kase({
    ...H, id: 'API-BODY-LIMIT-001', priority: 'P2', tags: ['security', 'regression'],
    title: 'A JSON body over 100 kB is refused with 413', steps: ['POST /api/incidents with a 150 kB JSON body'],
    fixtureRef: null, expected: '413 Payload Too Large; nothing stored',
  }, async (_ctx, observe) => {
    const big = { user_id: 'MULE01', incident_type: 'Size', description: 'x'.repeat(150 * 1024) };
    const before = (await sql('SELECT COUNT(*)::int AS n FROM incidents'))[0].n;
    const r = await post('/api/incidents', big, { as: me.token });
    const after = (await sql('SELECT COUNT(*)::int AS n FROM incidents'))[0].n;
    observe(`HTTP ${r.status}; incidents ${before}->${after}`);
    expect(r.status).toBe(413);
    expect(after).toBe(before);
  });

  kase({
    ...H, id: 'API-BODY-MALFORMED-001', priority: 'P2',
    title: 'Malformed JSON is refused with 400', steps: ['POST /api/incidents with body "{bad json"'],
    fixtureRef: null, expected: '400',
  }, async (_ctx, observe) => {
    const r = await call('POST', '/api/incidents', { as: me.token, raw: '{bad json', headers: { 'Content-Type': 'application/json' } });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(400);
  });

  kase({
    ...H, id: 'API-UNKNOWN-ROUTE-001', priority: 'P3',
    title: 'An unknown /api route returns 404 for a signed-in analyst', steps: ['GET /api/does-not-exist'],
    fixtureRef: null, expected: '404',
  }, async (_ctx, observe) => {
    const r = await get('/api/does-not-exist', { as: me.token });
    observe(`HTTP ${r.status}`);
    expect(r.status).toBe(404);
  });
});

describe('session cookie', () => {
  const S = { ...base, module: 'Auth', feature: 'API-SESSION', roles: ['analyst'] };
  kase({
    ...S, id: 'API-SESSION-LOGIN-COOKIE-001', priority: 'P1', tags: ['security', 'critical', 'regression'],
    title: 'sessionLogin sets a 15-minute HttpOnly, Secure, SameSite=Strict cookie',
    steps: ['POST /api/auth/sessionLogin {idToken} as the analyst', 'Read Set-Cookie'], fixtureRef: 'user:platform',
    expected: '200; Set-Cookie session=...; Max-Age=900; HttpOnly; Secure; SameSite=Strict',
  }, async (_ctx, observe) => {
    const r = await post('/api/auth/sessionLogin', { idToken: me.token }, { as: me.token });
    const c = r.headers.get('set-cookie') ?? '';
    observe(`HTTP ${r.status}; cookie attributes: ${c.replace(/=([^;]{8,})/, '=[redacted]')}`);
    expect(r.status).toBe(200);
    expect(c).toMatch(/^session=/);
    expect(c).toMatch(/Max-Age=900/);
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/Secure/);
    expect(c).toMatch(/SameSite=Strict/);
  });

  kase({
    ...S, id: 'API-SESSION-LOGIN-NO-TOKEN-001', priority: 'P2',
    title: 'sessionLogin without an idToken is refused and sets no cookie', steps: ['POST /api/auth/sessionLogin {} as the analyst'],
    fixtureRef: 'user:platform', expected: '401; no Set-Cookie',
  }, async (_ctx, observe) => {
    const r = await post('/api/auth/sessionLogin', {}, { as: me.token });
    observe(`HTTP ${r.status}; set-cookie ${r.headers.get('set-cookie')}`);
    expect(r.status).toBe(401);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  kase({
    ...S, id: 'API-SESSION-LOGIN-BAD-TOKEN-001', priority: 'P2', tags: ['security', 'regression'],
    title: 'sessionLogin with a forged idToken is refused', steps: ['POST /api/auth/sessionLogin {idToken: forged} as the analyst'],
    fixtureRef: 'user:platform', expected: '401; no Set-Cookie',
  }, async (_ctx, observe) => {
    const r = await post('/api/auth/sessionLogin', { idToken: forgedRs256(idTokenClaims()) }, { as: me.token });
    observe(`HTTP ${r.status}; set-cookie ${r.headers.get('set-cookie')}`);
    expect(r.status).toBe(401);
    expect(r.headers.get('set-cookie')).toBeNull();
  });

  kase({
    ...S, id: 'API-SESSION-LOGOUT-001', priority: 'P2',
    title: 'sessionLogout clears the session cookie', steps: ['POST /api/auth/sessionLogout as the analyst'],
    fixtureRef: 'user:platform', expected: '200; Set-Cookie session=; with an expiry in the past',
  }, async (_ctx, observe) => {
    const r = await post('/api/auth/sessionLogout', {}, { as: me.token });
    const c = r.headers.get('set-cookie') ?? '';
    observe(`HTTP ${r.status}; ${c}`);
    expect(r.status).toBe(200);
    expect(c).toMatch(/^session=;/);
    expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe('realtime (Socket.IO)', () => {
  const R = { ...base, module: 'Realtime', feature: 'API-REALTIME' };
  const connect = (token) => new Promise((resolve) => {
    const s = io(API, { auth: token === undefined ? {} : { token }, transports: ['websocket'], reconnection: false, timeout: 8000 });
    s.on('connect', () => resolve({ ok: true, socket: s }));
    s.on('connect_error', (e) => { s.close(); resolve({ ok: false, error: e.message }); });
  });

  for (const [key, title, token, expectedErr, roles] of [
    ['NO-TOKEN', 'A socket without a token is refused', () => undefined, 'unauthorized', ['guest']],
    ['FORGED', 'A socket with a forged token is refused', () => forgedRs256(idTokenClaims()), 'unauthorized', ['guest']],
    ['UNVERIFIED', 'A socket for an unverified account is refused', () => tokenFor('unverified'), 'email_not_verified', ['unverified']],
  ]) {
    kase({
      ...R, id: `API-REALTIME-${key}-001`, priority: 'P1', tags: ['security', 'critical', 'regression'], roles,
      title, steps: ['Open a Socket.IO connection with the token in handshake.auth'], fixtureRef: null,
      expected: `connect_error "${expectedErr}"`,
    }, async (_ctx, observe) => {
      const r = await connect(await token());
      observe(r.ok ? 'connected' : `connect_error ${r.error}`);
      if (r.ok) r.socket.close();
      expect(r.ok).toBe(false);
      expect(r.error).toBe(expectedErr);
    });
  }
});

// USERS is imported so a missing QA_USERS fails loudly at import, not mid-case.
if (!USERS.analystB) throw new Error('QA_USERS has no analystB');
