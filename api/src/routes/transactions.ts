import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { logActivity } from '../middleware/activity';
import { paging } from '../lib/paging';
import { orgOf, paymentInOrg } from '../lib/scope';
import { maskPayment } from '../lib/mask';

const router = Router();

// GET /api/transactions
// Fetches paginated, searchable transactions
router.get('/', logActivity('search_payments', (req) => String(req.query.search ?? '').trim()), async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const search = req.query.search as string || '';

    let queryStr = `
      SELECT t.*,
        COALESCE(sc.tier, CASE WHEN t.amount > 100000 THEN 'High'
             WHEN t.amount > 50000 THEN 'Medium'
             ELSE 'Low' END) as risk_level,
        (sc.tier IS NOT NULL) AS scored
      FROM transactions t
      LEFT JOIN LATERAL (
        -- the riskier of the payment's two scored accounts
        SELECT (ARRAY_AGG(s.tier ORDER BY CASE s.tier WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END))[1] AS tier
        FROM transaction_scores s WHERE s.txn_id = t.transaction_id
      ) sc ON true
      WHERE ${paymentInOrg('t', '$1')}
    `;
    const params: any[] = [orgOf(req)];
    let countQueryStr = `SELECT COUNT(*) FROM transactions t WHERE ${paymentInOrg('t', '$1')}`;

    if (search) {
      queryStr += ` AND (t.transaction_id ILIKE $2 OR t.sender_id ILIKE $2 OR t.receiver_id ILIKE $2)`;
      countQueryStr += ` AND (t.transaction_id ILIKE $2 OR t.sender_id ILIKE $2 OR t.receiver_id ILIKE $2)`;
      params.push(`%${search}%`);
    }

    queryStr += ` ORDER BY t.timestamp DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    
    const [txResult, countResult] = await Promise.all([
      query(queryStr, [...params, limit, offset]),
      query(countQueryStr, params)
    ]);

    res.json({
      transactions: txResult.rows.map(maskPayment),
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / limit)
    });
  } catch (err) {
    console.error('Error fetching transactions:', err);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

export default router;
