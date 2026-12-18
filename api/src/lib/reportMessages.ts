import { query } from '../db/postgres';

export const listMessages = async (complaintId: number) =>
  (await query(
    `SELECT m.id, m.staff_user_id IS NOT NULL AS "fromBank", u.name AS "staffName", m.body, m.created_at AS at
     FROM report_messages m LEFT JOIN users u ON u.id = m.staff_user_id WHERE m.complaint_id = $1 ORDER BY m.id LIMIT 200`, [complaintId])).rows;

/** A null staff user means the customer wrote it. */
export const addMessage = async (complaintId: number, staffUserId: number | null, body: string): Promise<number> =>
  (await query('INSERT INTO report_messages (complaint_id, staff_user_id, body) VALUES ($1, $2, $3) RETURNING id', [complaintId, staffUserId, body])).rows[0].id;
