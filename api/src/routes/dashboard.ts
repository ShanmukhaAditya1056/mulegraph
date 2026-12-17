import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { findRings } from '../lib/rings';
import { accountInOrg, inOrg, orgOf, paymentInOrg } from '../lib/scope';
import { maskPayment } from '../lib/mask';

const router = Router();

// GET /api/dashboard/stats
// riskAccounts: accounts the suspect score puts in the High tier.
// suspiciousNetworks: rings of suspect accounts (see lib/rings.ts).
router.get('/stats', async (req: Request, res: Response) => {
  try {
    const org = orgOf(req);
    const [tx, risk, rings] = await Promise.all([
      query(
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS volume,
                (SELECT COUNT(*) FROM accounts a WHERE ${inOrg('a.org_id', '$1')}) AS accounts
         FROM transactions t WHERE ${paymentInOrg('t', '$1')}`,
        [org]
      ),
      query(`SELECT COUNT(*) AS n FROM account_risk r WHERE r.tier = 'high' AND ${accountInOrg('r.account_id', '$1')}`, [org]),
      findRings(org),
    ]);

    res.json({
      kpis: {
        totalTransactions: parseInt(tx.rows[0].count),
        totalVolume: parseFloat(tx.rows[0].volume),
        totalAccounts: parseInt(tx.rows[0].accounts),
        riskAccounts: parseInt(risk.rows[0].n),
        suspiciousNetworks: rings.length,
      }
    });
  } catch (error) {
    console.error('Dashboard Stats Error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/dashboard/recent-transactions
router.get('/recent-transactions', async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT transaction_id, sender_id, receiver_id, amount, timestamp, upi_id 
       FROM transactions t WHERE ${paymentInOrg('t', '$1')} ORDER BY timestamp DESC LIMIT 5`,
      [orgOf(req)]
    );
    res.json(result.rows.map(maskPayment));
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/dashboard/weekly-volume
// Payment count and amount per week (weeks start Monday) for up to the 16 most
// recent weeks, including weeks with no payments.
router.get('/weekly-volume', async (req: Request, res: Response) => {
  try {
    const result = await query(
      `WITH visible AS (
         SELECT t.timestamp, t.amount FROM transactions t WHERE ${paymentInOrg('t', '$1')}
       ), bounds AS (
         SELECT GREATEST(date_trunc('week', MIN(timestamp)), date_trunc('week', MAX(timestamp)) - interval '15 weeks') AS first,
                date_trunc('week', MAX(timestamp)) AS last
         FROM visible
       )
       SELECT to_char(w, 'YYYY-MM-DD') AS week, COALESCE(t.count, 0) AS count, COALESCE(t.amount, 0) AS amount
       FROM bounds, generate_series(bounds.first, bounds.last, interval '1 week') w
       LEFT JOIN (SELECT date_trunc('week', timestamp) AS week, COUNT(*) AS count, SUM(amount) AS amount
                  FROM visible GROUP BY 1) t ON t.week = w
       ORDER BY w`,
      [orgOf(req)]
    );
    res.json(result.rows.map((r: any) => ({
      week: r.week,
      count: parseInt(r.count),
      amount: parseFloat(r.amount),
    })));
  } catch (error) {
    console.error('Weekly Volume Error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/dashboard/fan-in?limit=5
// Accounts that receive from the most distinct senders (the collection side of a
// mule pattern), with how much they received and how much they sent back out.
router.get('/fan-in', async (req: Request, res: Response) => {
  const limit = Math.min(Math.max(parseInt(String(req.query.limit)) || 5, 1), 50);
  try {
    const result = await query(
      `WITH inbound AS (
         SELECT receiver_id AS account_id, COUNT(DISTINCT sender_id) AS senders,
                COUNT(*) AS payments_in, SUM(amount) AS received, MAX(timestamp) AS last_seen
         FROM transactions GROUP BY receiver_id
       ), outbound AS (
         SELECT sender_id AS account_id, COUNT(*) AS payments_out, SUM(amount) AS sent
         FROM transactions GROUP BY sender_id
       )
       SELECT i.account_id, i.senders, i.payments_in, i.received, i.last_seen,
              COALESCE(o.payments_out, 0) AS payments_out, COALESCE(o.sent, 0) AS sent
       FROM inbound i LEFT JOIN outbound o USING (account_id)
       WHERE ${accountInOrg('i.account_id', '$2')}
       ORDER BY i.senders DESC, i.received DESC
       LIMIT $1`,
      [limit, orgOf(req)]
    );
    res.json(result.rows.map((r: any) => ({
      accountId: r.account_id,
      senders: parseInt(r.senders),
      paymentsIn: parseInt(r.payments_in),
      received: parseFloat(r.received),
      paymentsOut: parseInt(r.payments_out),
      sent: parseFloat(r.sent),
      lastSeen: r.last_seen,
    })));
  } catch (error) {
    console.error('Fan-in Error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/dashboard/alerts
// Signals computed from the payments table (there is no stored alerts table):
//  - fast_cash_out: money leaves the account within an hour of arriving, at least 3 times
//  - pass_through: collects from 5+ senders and pays out at least 80% of what it received
router.get('/alerts', async (req: Request, res: Response) => {
  try {
    const org = orgOf(req);
    const [fast, pass] = await Promise.all([
      query(
        `WITH hops AS (
           SELECT i.receiver_id AS account_id, i.amount, i.timestamp AS t_in,
             (SELECT MIN(o.timestamp) FROM transactions o
              WHERE o.sender_id = i.receiver_id
                AND o.timestamp >= i.timestamp AND o.timestamp <= i.timestamp + interval '60 minutes') AS t_out
           FROM transactions i WHERE ${accountInOrg('i.receiver_id', '$1')}
         )
         SELECT account_id,
                COUNT(*) FILTER (WHERE t_out IS NOT NULL) AS quick,
                COUNT(*) AS payments_in,
                COALESCE(SUM(amount) FILTER (WHERE t_out IS NOT NULL), 0) AS quick_amount,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM t_out - t_in) / 60)
                  FILTER (WHERE t_out IS NOT NULL) AS median_minutes,
                MAX(t_in) AS last_seen
         FROM hops GROUP BY account_id
         HAVING COUNT(*) FILTER (WHERE t_out IS NOT NULL) >= 3
         ORDER BY quick DESC LIMIT 15`,
        [org]
      ),
      query(
        `WITH inbound AS (
           SELECT receiver_id AS account_id, COUNT(DISTINCT sender_id) AS senders,
                  SUM(amount) AS received, MAX(timestamp) AS last_seen
           FROM transactions GROUP BY receiver_id
         ), outbound AS (
           SELECT sender_id AS account_id, SUM(amount) AS sent FROM transactions GROUP BY sender_id
         )
         SELECT i.account_id, i.senders, i.received, o.sent, i.last_seen
         FROM inbound i JOIN outbound o USING (account_id)
         WHERE i.senders >= 5 AND o.sent >= 0.8 * i.received AND ${accountInOrg('i.account_id', '$1')}
         ORDER BY i.senders DESC, i.received DESC LIMIT 15`,
        [org]
      ),
    ]);
    const alerts = [
      ...fast.rows.map((r: any) => ({
        kind: 'fast_cash_out',
        accountId: r.account_id,
        quickPayments: parseInt(r.quick),
        paymentsIn: parseInt(r.payments_in),
        amount: parseFloat(r.quick_amount),
        medianMinutes: r.median_minutes === null ? null : parseFloat(r.median_minutes),
        lastSeen: r.last_seen,
      })),
      ...pass.rows.map((r: any) => ({
        kind: 'pass_through',
        accountId: r.account_id,
        senders: parseInt(r.senders),
        amount: parseFloat(r.received),
        sent: parseFloat(r.sent),
        lastSeen: r.last_seen,
      })),
    ].sort((a, b) => new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime());
    res.json(alerts);
  } catch (error) {
    console.error('Alerts Error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
