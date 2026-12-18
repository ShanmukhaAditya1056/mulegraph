import { query } from '../db/postgres';
import { customerRoom, emit } from '../realtime';
import * as email from './email';

export const EMAIL_ATTEMPTS = 3;

/** Tells a customer something once: the same key is never stored or sent twice. Never include a score or a reason. */
export const notifyCustomer = async (customerId: number, n: { key: string; ref: string; title: string; body: string }) => {
  try {
    const r = await query(
      `INSERT INTO customer_notifications (customer_id, ref, title, body, dedupe_key, email_status)
       SELECT id, $2, $3, $4, $5, CASE WHEN email_updates THEN 'pending' ELSE 'none' END FROM customers WHERE id = $1 AND active
       ON CONFLICT (customer_id, dedupe_key) DO NOTHING RETURNING id`,
      [customerId, n.ref, n.title, n.body, n.key]);
    if (r.rows.length) emit('notification', { id: r.rows[0].id }, [customerRoom(customerId)]);
  } catch (error) {
    // The report or message is already saved: a lost notice must not turn that into an error.
    console.error('Customer notification failed:', error);
  }
};

/** Sends waiting emails; a failure is retried on the next run, up to EMAIL_ATTEMPTS times. */
export const sendPendingEmails = async () => {
  const due = await query(
    `SELECT n.id, n.title, c.email FROM customer_notifications n JOIN customers c ON c.id = n.customer_id
     WHERE n.email_status = 'pending' AND c.active AND c.email_updates ORDER BY n.id LIMIT 50`);
  for (const n of due.rows) {
    let sent = true;
    await email.sendSimulatedEmail(n.email, n.title).catch(() => { sent = false; });
    await query(
      `UPDATE customer_notifications SET email_attempts = email_attempts + 1,
         email_status = CASE WHEN $2 THEN 'sent' WHEN email_attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END WHERE id = $1`,
      [n.id, sent, EMAIL_ATTEMPTS]);
  }
};
