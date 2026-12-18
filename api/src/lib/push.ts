import { adminMessaging } from '../config/firebase';
import { query } from '../db/postgres';

/**
 * Push messages to the Android app (MULEGRAPH_2.0_PLAN.md, section 5.5). The text says only that something
 * needs a look; the data holds IDs. The app fetches the rest after the person unlocks it.
 */
const send = async (userIds: number[], body: string, data: Record<string, string>) => {
  if (!userIds.length) return;
  const rows = (await query(
    `SELECT d.token FROM device_tokens d JOIN users u ON u.id = d.user_id WHERE d.user_id = ANY($1) AND u.active AND u.role IS NOT NULL`,
    [userIds])).rows;
  if (!rows.length) return;
  const tokens: string[] = rows.map((r: any) => r.token);
  const result = await adminMessaging().sendEachForMulticast({
    tokens, notification: { title: 'MuleGraph', body }, data,
    android: { priority: 'high', notification: { visibility: 'private' } },
  });
  const gone = tokens.filter((_, i) => ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(result.responses[i]?.error?.code ?? ''));
  if (gone.length) await query('DELETE FROM device_tokens WHERE token = ANY($1)', [gone]);
};

/** Never throws: a push that fails must not fail the work that caused it. */
const quietly = (p: Promise<void>) => p.catch((e) => console.error('Push failed:', (e as Error).message));

/** A new High alert: everyone in the organisation who works the queue. */
export const pushHighAlert = (orgId: number, alertId: number) => quietly((async () => {
  const r = await query(`SELECT id FROM users WHERE org_id = $1 AND active AND role IN ('investigator', 'supervisor')`, [orgId]);
  await send(r.rows.map((u: any) => u.id), 'A High alert needs review.', { kind: 'alert', id: String(alertId) });
})());

/** Something was assigned to one person by someone else. */
export const pushAssigned = (userId: number, kind: 'alert' | 'case', id: string) =>
  quietly(send([userId], kind === 'case' ? 'A case was assigned to you.' : 'An alert was assigned to you.', { kind, id }));
