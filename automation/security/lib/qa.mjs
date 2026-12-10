// Shared helpers for the black-box API suite. Everything talks to the real QA stack started
// by automation/env/qa-env.mjs (real Firebase Auth emulator tokens, real Postgres, Neo4j, ML).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { test } from 'vitest';
import pg from 'pg';
import neo4j from 'neo4j-driver';
import { signIn, createUser, markVerified, qaUsers, PROJECT_ID } from '../../env/lib/auth.mjs';

export { createUser, markVerified, signIn, PROJECT_ID };
export const API = process.env.QA_API_URL;
export const SERVICES = JSON.parse(process.env.QA_SERVICES || '{}');
export const USERS = qaUsers();
export const RESULTS_DIR = process.env.QA_RESULTS_DIR;
export const WEB_ORIGIN = process.env.QA_WEB_ORIGIN;
/** Prefix for every record this suite writes, so its rows are recognisable. */
export const RUN_TAG = `QASEC${Date.now().toString(36).toUpperCase()}`;

if (!API) throw new Error('QA_API_URL is not set: run this suite through automation/env/qa-env.mjs');

// ---------- tokens ----------
const tokens = {};
/** Fresh emulator ID token for one of the standard QA users (cached per worker). */
export async function tokenFor(key) {
  if (!tokens[key]) {
    const u = USERS[key];
    tokens[key] = (await signIn(u.email, u.password)).idToken;
  }
  return tokens[key];
}

/**
 * Creates a fresh verified emulator user for one test file and returns its ID token. Each file
 * gets its own user so the API's per-user rate limit (300 per 15 min) is never shared.
 */
export async function newAnalyst(tag) {
  const email = `${tag.toLowerCase()}.${RUN_TAG.toLowerCase()}@qa.mulegraph.test`;
  const password = 'qa-File-User-1';
  const u = await createUser({ email, password, displayName: `QA ${tag}`, verified: true });
  const { idToken } = await signIn(email, password);
  return { ...u, token: idToken };
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
/** Builds an unsigned (alg=none) JWT with the given claims. */
export function unsignedJwt(claims) {
  return `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(claims)}.`;
}
/** Builds an RS256 JWT signed with a freshly generated key nobody trusts. */
export function forgedRs256(claims) {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const head = b64url({ alg: 'RS256', typ: 'JWT', kid: 'qa-forged-key' });
  const body = b64url(claims);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url');
  return `${head}.${body}.${sig}`;
}
/** Claims shaped like a Firebase ID token for the QA project. */
export function idTokenClaims(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: `https://securetoken.google.com/${PROJECT_ID}`, aud: PROJECT_ID, auth_time: now, iat: now, exp: now + 3600,
    sub: 'qa-nonexistent-uid', user_id: 'qa-nonexistent-uid', email: 'nobody@qa.mulegraph.test', email_verified: true,
    firebase: { identities: {}, sign_in_provider: 'password' }, ...overrides,
  };
}

// ---------- HTTP with a per-case trace (Authorization values are never recorded) ----------
let trace = null;
const clip = (s, n = 1500) => (s.length > n ? `${s.slice(0, n)}... [${s.length - n} more chars]` : s);

/**
 * Calls the API. opts: { as: 'analystA' | token string | null, headers, body, raw }.
 * Returns { status, headers, body (parsed JSON or null), text }.
 */
export async function call(method, url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.as) headers.Authorization = `Bearer ${USERS[opts.as] ? await tokenFor(opts.as) : opts.as}`;
  let body;
  if (opts.raw !== undefined) body = opts.raw;
  else if (opts.body !== undefined) { body = JSON.stringify(opts.body); headers['Content-Type'] ??= 'application/json'; }
  const res = await fetch(`${API}${url}`, { method, headers, body });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  trace?.push({
    request: `${method} ${url}`,
    requestHeaders: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, /^authorization$/i.test(k) ? `[${opts.as && USERS[opts.as] ? `token of ${opts.as}` : 'redacted'}]` : v])),
    requestBody: typeof body === 'string' ? clip(body, 300) : undefined,
    status: res.status,
    // Cookie values (e.g. the session cookie) are replaced; names and attributes are kept.
    responseHeaders: Object.fromEntries([...res.headers].map(([k, v]) => [k, k === 'set-cookie' ? v.replace(/=([^;]{8,})/g, '=[redacted]') : v])),
    responseBody: clip(text),
  });
  return { status: res.status, headers: res.headers, body: json, text };
}
export const get = (url, opts) => call('GET', url, opts);
export const post = (url, body, opts = {}) => call('POST', url, { ...opts, body });

// ---------- databases ----------
let pool;
export function db() {
  pool ??= new pg.Pool({
    host: process.env.QA_PG_HOST, port: parseInt(process.env.QA_PG_PORT || '5432', 10),
    user: process.env.QA_PG_USER, password: process.env.QA_PG_PASSWORD, database: process.env.QA_PG_DATABASE, max: 3,
  });
  return pool;
}
export const sql = async (text, params) => (await db().query(text, params)).rows;

let driver;
export function graph() {
  driver ??= neo4j.driver(process.env.QA_NEO4J_URI, neo4j.auth.basic(process.env.QA_NEO4J_USER, process.env.QA_NEO4J_PASSWORD));
  return driver;
}
export async function cypher(text, params = {}) {
  const session = graph().session();
  try { return (await session.run(text, params)).records.map((r) => r.toObject()); } finally { await session.close(); }
}

export async function closeAll() {
  await pool?.end().catch(() => {});
  await driver?.close().catch(() => {});
}

/** Polls until check() returns a truthy value (activity rows are written after the response). */
export async function waitFor(check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Response body checks: no stack traces, file paths or SQL in what clients see. */
export function leaksInternals(text) {
  const patterns = [/\bat\s+\S+\s+\(.*:\d+:\d+\)/, /node_modules/, /[A-Za-z]:\\|\/home\/|\/usr\/src\//, /\bSELECT\b.*\bFROM\b/i, /\bINSERT INTO\b/i, /syntax error at or near/i, /\bstack\b"?\s*:/i, /Neo4jError|PostgresError|ECONNREFUSED/];
  return patterns.filter((p) => p.test(text)).map(String);
}

// ---------- the case wrapper ----------
const required = ['id', 'feature', 'module', 'title', 'priority', 'tags', 'roles', 'expected'];

/**
 * Declares one contract case. meta: id, feature, module, title, priority, tags, roles,
 * preconditions, steps, fixtureRef, expected, needs (services, e.g. ['neo4j']), blocked (reason string
 * when the case cannot be exercised in this environment), defect ({ where, summary } for known defects),
 * timeout (ms, when a case needs longer than the config default).
 * fn(ctx, observe): observe(text) records what was seen (reported as `actual`).
 */
export function kase(meta, fn) {
  for (const k of required) if (meta[k] === undefined) throw new Error(`${meta.id ?? '?'}: missing ${k}`);
  test(`${meta.id} ${meta.title}`, async (ctx) => {
    const m = ctx.task.meta;
    m.qa = meta;
    m.attempt = (m.attempt ?? 0) + 1;
    m.actual = null;
    trace = [];
    const observe = (v) => { m.actual = typeof v === 'string' ? v : JSON.stringify(v); };
    try {
      const missing = (meta.needs || []).filter((s) => !SERVICES[s]);
      if (missing.length) ctx.skip(`BLOCKED: required service unavailable in this run: ${missing.join(', ')}`);
      if (meta.blocked) ctx.skip(`BLOCKED: ${meta.blocked}`);
      await fn(ctx, observe);
    } finally {
      if (RESULTS_DIR && trace.length) {
        const dir = path.join(RESULTS_DIR, 'evidence');
        fs.mkdirSync(dir, { recursive: true });
        const file = `evidence/${meta.id}.attempt${m.attempt}.json`;
        fs.writeFileSync(path.join(RESULTS_DIR, file), JSON.stringify(trace, null, 2));
        (m.evidence ??= []).push(file);
      }
      trace = null;
    }
  }, {
    ...(meta.timeout ? { timeout: meta.timeout } : {}),
    // A known defect fails for a fixed reason; a retry could only hide it (e.g. a race passing on attempt 2).
    ...(meta.tags?.includes('known-defect') ? { retry: 0 } : {}),
  });
}
