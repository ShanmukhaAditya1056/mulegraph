import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import { requireRole } from '../middleware/user';
import { logActivity, recordActivity } from '../middleware/activity';
import { z } from 'zod';
import { caseRooms, emit } from '../realtime';
import { paging } from '../lib/paging';
import { CASE_WORKERS } from '../lib/roles';
import { inOrg, orgOf } from '../lib/scope';

const router = Router();

// What a new case must contain. The web form sends the amount as text (possibly empty).
const optionalAmount = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
  z.number().finite().nonnegative().max(1e12).optional()
);
const NewCase = z.object({
  user_id: z.string().trim().min(1).max(100),
  incident_type: z.string().trim().min(1).max(100),
  description: z.string().trim().max(5000).optional(),
  reported_amount: optionalAmount,
});

// POST /api/incidents
// user_id is the suspect/entity the case is about; created_by is the signed-in investigator.
// The case belongs to the investigator's organisation.
router.post('/', requireRole(CASE_WORKERS), async (req: Request, res: Response) => {
  const parsed = NewCase.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Enter the suspect account and the case type.', fields: parsed.error.issues.map((i) => i.path.join('.')) });
  }
  const { user_id, incident_type, description, reported_amount } = parsed.data;
  try {
    const result = await query(
      `INSERT INTO incidents (case_id, user_id, incident_type, description, reported_amount, created_by, org_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [`CAS-${Math.floor(1000 + Math.random() * 9000)}`, user_id, incident_type, description, reported_amount, req.investigator!.id, req.investigator!.orgId]
    );
    res.status(201).json({ ...result.rows[0], created_by_name: req.investigator!.name });
    recordActivity(req, 'open_case', result.rows[0].case_id, { suspect: user_id });
    // Tell the organisation's open web and mobile clients to refresh their case lists. Only the case
    // number is sent; clients reload through the API, which applies the usual sign-in checks.
    emit('case_created', { case_id: result.rows[0].case_id }, caseRooms(req.investigator!.orgId!));
  } catch (error) {
    res.status(500).json({ error: 'Failed to create incident' });
  }
});

// GET /api/incidents
router.get('/', async (req: Request, res: Response) => {
  try {
    const { page, limit, offset } = paging(req);
    const search = req.query.search as string || '';
    const status = req.query.status as string || '';
    const risk = req.query.risk as string || '';
    const mine = req.query.mine === 'true';

    const baseCTE = `
      WITH RankedIncidents AS (
        SELECT i.*, u.name AS created_by_name,
          CASE WHEN i.reported_amount > 100000 THEN 'Critical'
               WHEN i.reported_amount > 50000 THEN 'High'
               WHEN i.reported_amount > 10000 THEN 'Medium'
               ELSE 'Low' END as risk_level
        FROM incidents i
        LEFT JOIN users u ON u.id = i.created_by
        WHERE ${inOrg('i.org_id', '$1')}
      )
    `;

    let queryStr = `${baseCTE} SELECT * FROM RankedIncidents WHERE 1=1`;
    let countQueryStr = `${baseCTE} SELECT COUNT(*) FROM RankedIncidents WHERE 1=1`;
    const params: any[] = [orgOf(req)];

    if (mine) {
      params.push(req.investigator!.id);
      queryStr += ` AND created_by = $${params.length}`;
      countQueryStr += ` AND created_by = $${params.length}`;
    }

    if (search) {
      params.push(`%${search}%`);
      queryStr += ` AND (case_id ILIKE $${params.length} OR user_id ILIKE $${params.length} OR incident_type ILIKE $${params.length})`;
      countQueryStr += ` AND (case_id ILIKE $${params.length} OR user_id ILIKE $${params.length} OR incident_type ILIKE $${params.length})`;
    }
    
    if (status && status !== 'All') {
      params.push(status);
      queryStr += ` AND status ILIKE $${params.length}`;
      countQueryStr += ` AND status ILIKE $${params.length}`;
    }
    
    if (risk && risk !== 'All') {
      params.push(risk);
      queryStr += ` AND risk_level ILIKE $${params.length}`;
      countQueryStr += ` AND risk_level ILIKE $${params.length}`;
    }

    queryStr += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    
    const [result, countResult] = await Promise.all([
      query(queryStr, [...params, limit, offset]),
      query(countQueryStr, params)
    ]);

    res.json({
      cases: result.rows,
      total: parseInt(countResult.rows[0].count),
      page,
      limit,
      totalPages: Math.ceil(parseInt(countResult.rows[0].count) / limit)
    });
  } catch (err) {
    console.error('Database error', err);
    res.status(500).json({ error: 'Database error' });
  }
});

// GET /api/incidents/:id
router.get('/:id', logActivity('view_case', (req) => String(req.params.id)), async (req: Request, res: Response) => {
  try {
    const result = await query(
      `SELECT i.*, u.name AS created_by_name FROM incidents i
       LEFT JOIN users u ON u.id = i.created_by WHERE i.case_id = $1 AND ${inOrg('i.org_id', '$2')}`,
      [req.params.id, orgOf(req)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: 'Database error' });
  }
});

export default router;
