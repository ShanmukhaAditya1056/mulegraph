import { Router, Request, Response } from 'express';
import driver from '../db/neo4j';
import { query } from '../db/postgres';
import { inOrg, orgOf } from '../lib/scope';

const router = Router();

// GET /api/networks/:id
router.get('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const session = driver.session();
  try {
    const result = await session.run(`MATCH (n:Account) WHERE elementId(n) = $id RETURN n.id AS id`, { id });
    const visible = await query(`SELECT 1 FROM accounts a WHERE a.account_id = ANY($1) AND ${inOrg('a.org_id', '$2')}`, [
      result.records.map((r) => r.get('id')), orgOf(req),
    ]);
    res.json({ network_id: id, nodes: visible.rows.length });
  } catch (error) {
    res.status(500).json({ error: 'Graph DB error' });
  } finally {
    await session.close();
  }
});

export default router;
