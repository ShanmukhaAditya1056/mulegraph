import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { query } from '../db/postgres';

/** A customer's notices, choices and personal data. Mounted inside the customer router, behind requireCustomer. */
const router = Router();

router.get('/notifications', async (req: Request, res: Response) => {
  const rows = (await query(
    `SELECT id, ref, title, body, read_at IS NOT NULL AS read, created_at AS at FROM customer_notifications
     WHERE customer_id = $1 ORDER BY id DESC LIMIT 100`, [req.customer!.id])).rows;
  res.json({ notifications: rows, unread: rows.filter((r: any) => !r.read).length });
});
router.post('/notifications/read', async (req: Request, res: Response) => {
  await query('UPDATE customer_notifications SET read_at = now() WHERE customer_id = $1 AND read_at IS NULL', [req.customer!.id]);
  res.json({ unread: 0 });
});

router.put('/me/preferences', async (req: Request, res: Response) => {
  const body = z.object({ emailUpdates: z.boolean() }).safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ error: 'Say whether you want email updates.' });
  const { emailUpdates } = body.data;
  if (emailUpdates !== req.customer!.emailUpdates) {
    await query('UPDATE customers SET email_updates = $2, updated_at = now() WHERE id = $1', [req.customer!.id, emailUpdates]);
    await query(`INSERT INTO customer_consents (customer_id, kind, granted) VALUES ($1, 'email_updates', $2)`, [req.customer!.id, emailUpdates]);
  }
  res.json({ emailUpdates });
});

// Everything held about this person that they are allowed to see. Trust levels, matches and staff notes are not theirs.
router.get('/me/export', async (req: Request, res: Response) => {
  const me = req.customer!;
  const [reports, messages, notifications, consents, deletion] = await Promise.all([
    query(`SELECT c.ref, o.name AS bank, c.scam_type, c.claim, c.description, c.ncrp_ack_no, c.reported_at, c.withdrawn_at,
             (SELECT json_agg(json_build_object('file', e.file_name, 'size', e.size, 'sha256', e.sha256)) FROM report_evidence e WHERE e.complaint_id = c.id) AS files
           FROM complaints c JOIN organizations o ON o.id = c.org_id WHERE c.customer_id = $1 ORDER BY c.id`, [me.id]),
    query(`SELECT c.ref, m.staff_user_id IS NOT NULL AS from_bank, m.body, m.created_at FROM report_messages m
           JOIN complaints c ON c.id = m.complaint_id WHERE c.customer_id = $1 ORDER BY m.id`, [me.id]),
    query('SELECT ref, title, body, created_at FROM customer_notifications WHERE customer_id = $1 ORDER BY id', [me.id]),
    query('SELECT kind, granted, created_at FROM customer_consents WHERE customer_id = $1 ORDER BY id', [me.id]),
    query('SELECT status, created_at, decided_at FROM deletion_requests WHERE customer_id = $1 ORDER BY id', [me.id]),
  ]);
  res.set('Cache-Control', 'no-store').json({
    profile: { email: me.email, name: me.displayName, phone: me.phone, createdAt: me.createdAt, emailUpdates: me.emailUpdates },
    reports: reports.rows, messages: messages.rows, notifications: notifications.rows, consents: consents.rows, deletionRequests: deletion.rows,
  });
});

router.get('/me/deletion', async (req: Request, res: Response) => {
  const r = (await query('SELECT status, note, created_at AS "requestedAt" FROM deletion_requests WHERE customer_id = $1 ORDER BY id DESC LIMIT 1', [req.customer!.id])).rows[0];
  res.json({ request: r ?? null });
});
router.post('/me/deletion', async (req: Request, res: Response) => {
  await query(`INSERT INTO deletion_requests (customer_id) VALUES ($1) ON CONFLICT (customer_id) WHERE status = 'pending' DO NOTHING`, [req.customer!.id]);
  res.status(202).json({ status: 'pending' });
});

export default router;
