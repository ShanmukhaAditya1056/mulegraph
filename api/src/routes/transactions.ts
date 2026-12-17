import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { logActivity } from '../middleware/activity';
import { paging } from '../lib/paging';

const router = Router();

// GET /api/transactions
// Fetches paginated, searchable transactions
router.get('/', logActivity('search_payments', (req) => String(req.query.search ?? '').trim()), async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const search = req.query.search as string || '';

    let queryStr = `
      SELECT t.*, 
        CASE WHEN t.amount > 100000 THEN 'High'
             WHEN t.amount > 50000 THEN 'Medium'
             ELSE 'Low' END as risk_level
      FROM transactions t
    `;
    const params: any[] = [];
    let countQueryStr = `SELECT COUNT(*) FROM transactions t`;

    if (search) {
      queryStr += ` WHERE t.transaction_id ILIKE $1 OR t.sender_id ILIKE $1 OR t.receiver_id ILIKE $1`;
      countQueryStr += ` WHERE t.transaction_id ILIKE $1 OR t.sender_id ILIKE $1 OR t.receiver_id ILIKE $1`;
      params.push(`%${search}%`);
    }

    queryStr += ` ORDER BY t.timestamp DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    
    const [txResult, countResult] = await Promise.all([
      query(queryStr, [...params, limit, offset]),
      query(countQueryStr, params)
    ]);

    res.json({
      transactions: txResult.rows,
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
