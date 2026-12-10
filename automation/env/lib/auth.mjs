// Firebase Auth emulator helpers shared by every suite. They talk only to the local
// emulator (never to Google), using the emulator's REST API. Passwords here are for
// throwaway emulator accounts and are not secrets.

export const PROJECT_ID = process.env.QA_FIREBASE_PROJECT || 'demo-mulegraph';
export const API_KEY = 'demo-api-key';
const host = () => process.env.QA_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const base = () => `http://${host()}/identitytoolkit.googleapis.com/v1`;

async function call(path, body, admin = false) {
  const res = await fetch(`${base()}/${path}${admin ? '' : `?key=${API_KEY}`}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(admin ? { Authorization: 'Bearer owner' } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Auth emulator ${path} failed: ${res.status} ${data?.error?.message ?? ''}`);
  return data;
}

/** Creates an emulator user; verified users get emailVerified=true through the admin endpoint. */
export async function createUser({ email, password, displayName, verified }) {
  const created = await call('accounts:signUp', { email, password, displayName, returnSecureToken: true });
  if (verified) {
    await call(`projects/${PROJECT_ID}/accounts:update`, { localId: created.localId, emailVerified: true }, true);
  }
  return { uid: created.localId, email, displayName, verified };
}

/** Signs in with email/password and returns a fresh ID token (reflects current verified state). */
export async function signIn(email, password) {
  const r = await call('accounts:signInWithPassword', { email, password, returnSecureToken: true });
  return { idToken: r.idToken, uid: r.localId, refreshToken: r.refreshToken };
}

/** Marks an existing user verified (stands in for clicking the email link). */
export async function markVerified(uid) {
  await call(`projects/${PROJECT_ID}/accounts:update`, { localId: uid, emailVerified: true }, true);
}

/** Deletes every user in the emulator project (fresh state between suites). */
export async function clearUsers() {
  const res = await fetch(`http://${host()}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Auth emulator reset failed: ${res.status}`);
}

/** The standard QA identities. Suites read them from QA_USERS (set by qa-env) or use these. */
export const standardUsers = [
  { key: 'analystA', email: 'analyst.a@qa.mulegraph.test', password: 'qa-Analyst-A-1', displayName: 'QA Analyst A', verified: true },
  { key: 'analystB', email: 'analyst.b@qa.mulegraph.test', password: 'qa-Analyst-B-1', displayName: 'QA Analyst B', verified: true },
  { key: 'unverified', email: 'unverified@qa.mulegraph.test', password: 'qa-Unverified-1', displayName: 'QA Unverified', verified: false },
  { key: 'limiter', email: 'limiter@qa.mulegraph.test', password: 'qa-Limiter-1', displayName: 'QA Rate Limit', verified: true },
];

export const perfUser = (i) => ({
  key: `perf${i}`, email: `perf.${String(i).padStart(3, '0')}@qa.mulegraph.test`, password: 'qa-Perf-1', displayName: `QA Perf ${i}`, verified: true,
});

/** Users created for this run, as exported by qa-env (QA_USERS JSON). */
export function qaUsers() {
  return process.env.QA_USERS ? JSON.parse(process.env.QA_USERS) : Object.fromEntries(standardUsers.map((u) => [u.key, u]));
}
