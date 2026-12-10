// Test data for the web suite. Users are created in the Firebase Auth emulator per spec file,
// so no file spends another's API rate-limit budget (300 requests / 15 min per user) and no
// state leaks between files. Seed values come from automation/env/seed/data.mjs, never typed by hand.
import crypto from 'node:crypto';
import { createUser, signIn, markVerified } from '../../env/lib/auth.mjs';
import { cfg } from '../config/index.mjs';

export { expected, incidents, transactions, accounts } from '../../env/seed/data.mjs';
export { markVerified };

const RUN = crypto.randomBytes(3).toString('hex');
export const PASSWORD = 'qa-Web-User-1';

/** A new emulator user. verified=false gives an account that must confirm its email first. */
export async function freshUser(tag, { verified = true } = {}) {
  const email = `web.${tag.toLowerCase()}.${RUN}.${crypto.randomBytes(2).toString('hex')}@qa.mulegraph.test`;
  const displayName = `QA Web ${tag}`;
  const u = await createUser({ email, password: PASSWORD, displayName, verified });
  return { ...u, password: PASSWORD };
}

/** Calls the API as `user`; used to read what the UI should show. */
export async function api(user, method, path, body) {
  const { idToken } = await signIn(user.email, user.password);
  const res = await fetch(`${cfg.apiUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${idToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
  return data;
}

/** The en-US number format the app uses (toLocaleString in an en-US browser). */
export const num = (n) => Number(n).toLocaleString('en-US');
export const rupees = (n) => `₹${num(n)}`;
