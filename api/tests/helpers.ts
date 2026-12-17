import request from 'supertest';
import { afterAll } from 'vitest';
import { createApp } from '../src/app';
import pool from '../src/db/postgres';

export const app = createApp();
export const api = () => request(app);

/** Authorization header for a fake verified investigator (see tests/setup/mocks.ts). */
export const as = (uid: string) => ({ Authorization: `Bearer verified:${uid}`, 'X-Client': 'android' });

export const db = (text: string, params?: unknown[]) => pool.query(text, params);

/** Signs `uid` in once and sets their role. Without an organisation they get the default one. Returns their users.id. */
export const grant = async (uid: string, role: string | null, orgId?: number): Promise<number> => {
  await api().get('/api/me').set(as(uid)).expect(200);
  const res = await db(
    `UPDATE users SET role = $2, org_id = COALESCE($3, (SELECT id FROM organizations WHERE is_default)) WHERE firebase_uid = $1 RETURNING id`,
    [uid, role, orgId ?? null]
  );
  return res.rows[0].id;
};

/** Activity is written after the response is sent, so wait for it to appear. */
export const waitFor = async <T>(check: () => Promise<T | null | undefined | false>, ms = 3000): Promise<T> => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 50));
  }
};

export const activityOf = async (uid: string) =>
  (
    await db(
      `SELECT a.action, a.target, a.client FROM audit_logs a JOIN users u ON u.id = a.user_id
       WHERE u.firebase_uid = $1 ORDER BY a.id`,
      [uid]
    )
  ).rows as { action: string; target: string; client: string }[];

afterAll(async () => {
  await new Promise((r) => setTimeout(r, 200)); // let pending activity writes finish
  await pool.end();
});
