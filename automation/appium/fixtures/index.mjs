// Test data for the Android suite. Users are created in the Firebase Auth emulator per spec file,
// so no file spends another's API rate-limit budget and no state leaks between files.
// Seed values come from automation/env/seed/data.mjs, never typed by hand.
import crypto from 'node:crypto';
import { createUser, signIn, markVerified } from '../../env/lib/auth.mjs';
import { cfg } from '../config/index.mjs';

export { expected, incidents, transactions, accounts } from '../../env/seed/data.mjs';
export { markVerified };

const RUN = crypto.randomBytes(3).toString('hex');
export const PASSWORD = 'qa-And-User-1';

/**
 * A new emulator user. With warm=true it makes one API call first, so the API creates its
 * users row before the app fires its parallel first requests (works around the known
 * first-request race, API-AUTH-USER-FIRST-CONCURRENT-001, so it does not fail unrelated cases).
 */
export async function freshUser(tag, { verified = true, warm = true } = {}) {
  const email = `and.${tag.toLowerCase()}.${RUN}.${crypto.randomBytes(2).toString('hex')}@qa.mulegraph.test`;
  const u = { ...(await createUser({ email, password: PASSWORD, displayName: `QA And ${tag}`, verified })), password: PASSWORD };
  if (warm && verified) await api(u, 'GET', '/api/me/summary');
  return u;
}

const tokens = new Map();
/** Calls the API as `user`; used to read what the UI should show. */
export async function api(user, method, path, body) {
  let t = tokens.get(user.email);
  if (!t || t.exp < Date.now()) {
    const { idToken } = await signIn(user.email, user.password);
    t = { idToken, exp: Date.now() + 30 * 60_000 };
    tokens.set(user.email, t);
  }
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${t.idToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
  return data;
}

/** Out-of-band codes (verification, password reset) the Auth emulator issued for an email. Never logged. */
export async function oobCodes(email) {
  const host = process.env.QA_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  const project = process.env.QA_FIREBASE_PROJECT || 'demo-mulegraph';
  const res = await fetch(`http://${host}/emulator/v1/projects/${project}/oobCodes`);
  if (!res.ok) throw new Error(`Auth emulator oobCodes failed: ${res.status}`);
  return ((await res.json()).oobCodes ?? []).filter((c) => c.email === email).map((c) => ({ requestType: c.requestType }));
}

/** The emulator's record of a user (display name as saved by the app). */
export async function lookupUser(user) {
  const { idToken } = await signIn(user.email, user.password);
  const host = process.env.QA_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  const res = await fetch(`http://${host}/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
  });
  return (await res.json()).users?.[0] ?? null;
}
