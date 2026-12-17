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

export default router;
