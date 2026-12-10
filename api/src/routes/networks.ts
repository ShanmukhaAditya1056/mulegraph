import { Router, Request, Response } from 'express';
import driver from '../db/neo4j';

const router = Router();

// GET /api/networks/:id
router.get('/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  const session = driver.session();
  try {
    const result = await session.run(`MATCH (n) WHERE elementId(n) = $id RETURN n`, { id });
    res.json({ network_id: id, nodes: result.records.length });
  } catch (error) {
    res.status(500).json({ error: 'Graph DB error' });
  } finally {
    await session.close();
  }
});

// GET /api/networks/:id/money-flow
router.get('/:id/money-flow', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    res.json({ network_id: id, money_flow: [] });
  } catch (error) {
    res.status(500).json({ error: 'Graph DB error' });
  }
});

export default router;
