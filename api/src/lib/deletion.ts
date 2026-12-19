import pool, { query } from '../db/postgres';
import { adminAuth } from '../config/firebase';
import { disconnectUser } from '../realtime';

/**
 * Erasing a customer's personal details. Reports and their files are the bank's record of an alleged crime and are
 * kept; a report still waiting for the bank puts the request on hold, because the bank may need to reach the person.
 */
const HELD = `EXISTS (SELECT 1 FROM complaints c WHERE c.customer_id = d.customer_id AND c.active AND c.review_status = 'submitted')`;

export const listDeletionRequests = async () =>
  (await query(
    `SELECT d.id, d.status, d.note, d.created_at AS "requestedAt", cu.display_name AS name, cu.email, ${HELD} AS held
     FROM deletion_requests d JOIN customers cu ON cu.id = d.customer_id ORDER BY (d.status = 'pending') DESC, d.id DESC LIMIT 100`)).rows;

export const decideDeletion = async (id: number, decision: 'erase' | 'refuse', note: string | null, adminId: number): Promise<'done' | 'missing' | 'held'> => {
  const client = await pool.connect();
  let uid: string | null = null;
  try {
    await client.query('BEGIN');
    const r = (await client.query(
      `SELECT d.customer_id, cu.firebase_uid, ${HELD} AS held FROM deletion_requests d JOIN customers cu ON cu.id = d.customer_id
       WHERE d.id = $1 AND d.status = 'pending' FOR UPDATE OF d, cu`, [id])).rows[0];
    if (!r || (decision === 'erase' && r.held)) {
      await client.query('ROLLBACK');
      return r ? 'held' : 'missing';
    }
    if (decision === 'erase') {
      uid = r.firebase_uid;
      await client.query(
        `UPDATE customers SET email = 'erased-' || id || '@erased.invalid', display_name = 'Erased customer', phone = NULL, phone_verified_at = NULL,
           email_updates = FALSE, active = FALSE, session_epoch = session_epoch + 1, session_epoch_at = now(), updated_at = now() WHERE id = $1`, [r.customer_id]);
      await client.query('DELETE FROM phone_challenges WHERE customer_id = $1', [r.customer_id]);
      await client.query('DELETE FROM customer_notifications WHERE customer_id = $1', [r.customer_id]);
    }
    await client.query('UPDATE deletion_requests SET status = $2, note = $3, decided_by = $4, decided_at = now() WHERE id = $1',
      [id, decision === 'erase' ? 'done' : 'refused', note, adminId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  if (uid) {
    disconnectUser(uid);
    await adminAuth.revokeRefreshTokens(uid).catch((e: Error) => console.error('Could not revoke tokens:', e));
  }
  return 'done';
};
