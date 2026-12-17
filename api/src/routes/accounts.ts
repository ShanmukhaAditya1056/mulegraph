import { Router, Request, Response } from 'express';
import { query } from '../db/postgres';
import driver from '../db/neo4j';
import { logActivity } from '../middleware/activity';
import { accountInOrg, inOrg, orgOf, requireAccountInScope } from '../lib/scope';
import { maskName, maskPayment, maskUpi } from '../lib/mask';

const router = Router();

/**
 * Adds each account's suspect tier to both ends of every edge: high, medium or low; null if it is
 * not scored yet or belongs to another organisation.
 */
const withTiers = async (edges: any[], org: number | null) => {
  const ids = [...new Set(edges.flatMap((e) => [e.source.id, e.target.id]))];
  const rows = ids.length ? (await query(`SELECT r.account_id, r.tier FROM account_risk r WHERE r.account_id = ANY($1) AND ${accountInOrg('r.account_id', '$2')}`, [ids, org])).rows : [];
  const tiers = new Map(rows.map((r: any) => [r.account_id, r.tier]));
  const end = (n: any) => ({ ...n, tier: tiers.get(n.id) ?? null });
  return edges.map((e) => ({ ...e, source: end(e.source), target: end(e.target) }));
};

// GET /api/accounts/search?q=&tier=all|high|medium|low&limit=30&offset=0
// The organisation's accounts ranked by its suspect score (account_risk, refreshed every 5 minutes).
// q matches part of an account ID or UPI ID.
router.get('/search', logActivity('search', (req) => String(req.query.q ?? '').trim()), async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  const tier = ['high', 'medium', 'low'].includes(String(req.query.tier)) ? String(req.query.tier) : null;
  const limit = Math.min(Math.max(parseInt(String(req.query.limit)) || 30, 1), 50);
  const offset = Math.max(parseInt(String(req.query.offset)) || 0, 0);
  const pattern = q ? `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%` : null;
  const match = `($1::text IS NULL OR r.account_id ILIKE $1 OR r.upi_id ILIKE $1) AND ${accountInOrg('r.account_id', '$2')}`;
  const org = orgOf(req);
  try {
    const [rows, counts] = await Promise.all([
      query(
        `SELECT account_id, upi_id, score, tier, reasons, senders, received, sent, last_seen
         FROM account_risk r WHERE ${match} AND ($3::text IS NULL OR tier = $3)
         ORDER BY score DESC, last_seen DESC, account_id LIMIT $4 OFFSET $5`,
        [pattern, org, tier, limit, offset]
      ),
      query(`SELECT tier, COUNT(*) AS n FROM account_risk r WHERE ${match} GROUP BY tier`, [pattern, org]),
    ]);
    const byTier: Record<string, number> = { high: 0, medium: 0, low: 0 };
    for (const r of counts.rows) byTier[r.tier] = parseInt(r.n);
    res.json({
      accounts: rows.rows.map((r: any) => ({
        accountId: r.account_id,
        upiId: maskUpi(r.upi_id),
        score: r.score,
        tier: r.tier,
        reasons: r.reasons,
        senders: parseInt(r.senders),
        received: parseFloat(r.received),
        sent: parseFloat(r.sent),
        lastSeen: r.last_seen,
      })),
      total: tier ? byTier[tier] : byTier.high + byTier.medium + byTier.low,
      counts: byTier,
    });
  } catch (error) {
    console.error('Account search error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/accounts/lookup?q=<account id or UPI ID>
// Resolves what an investigator typed to an account in the payments data (PostgreSQL),
// so it works even when Neo4j is down. UPI IDs belong to the sending account.
router.get('/lookup', logActivity('check_upi', (req) => String(req.query.q ?? '').trim()), async (req: Request, res: Response) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) return res.status(400).json({ error: 'Enter a UPI ID or account ID.' });
  try {
    const org = orgOf(req);
    const exact = await query(`SELECT 1 FROM accounts a WHERE a.account_id = $1 AND ${inOrg('a.org_id', '$2')}`, [q, org]);
    if (exact.rows.length) return res.json({ account_id: q });
    const byUpi = await query(
      `SELECT t.sender_id FROM transactions t WHERE LOWER(t.upi_id) = LOWER($1) AND ${accountInOrg('t.sender_id', '$2')} LIMIT 1`,
      [q, org]
    );
    if (byUpi.rows.length) return res.json({ account_id: byUpi.rows[0].sender_id });
    res.status(404).json({ error: 'No payments found for that ID.' });
  } catch (error) {
    console.error('Account lookup error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/accounts/:id
// The only place that gives a full UPI ID and name, and only to the account's own organisation; each view is logged.
router.get('/:id', requireAccountInScope, logActivity('view_account', (req) => String(req.params.id)), async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    // 1. Fetch aggregated behavior stats from PostgreSQL
    const inResult = await query(
      `SELECT COUNT(*) as in_tx, SUM(amount) as total_inflow, COUNT(DISTINCT sender_id) as unique_senders 
       FROM transactions WHERE receiver_id = $1`, [id]
    );
    const outResult = await query(
      `SELECT COUNT(*) as out_tx, SUM(amount) as total_outflow, COUNT(DISTINCT receiver_id) as unique_receivers 
       FROM transactions WHERE sender_id = $1`, [id]
    );

    const inData = inResult.rows[0];
    const outData = outResult.rows[0];
    const extra = await query(
      `SELECT (SELECT upi_id FROM transactions WHERE sender_id = $1 GROUP BY upi_id ORDER BY COUNT(*) DESC LIMIT 1) AS upi_id,
              MIN(timestamp) AS first_seen, MAX(timestamp) AS last_seen
       FROM transactions WHERE sender_id = $1 OR receiver_id = $1`, [id]
    );

    const riskResult = await query('SELECT score, tier, reasons, rule_score, ml_probability, senders FROM account_risk WHERE account_id = $1', [id]);

    // 2. Fetch Account Details from Neo4j (optional: the stats above still work without it)
    let neo4jData = null;
    const session = driver.session();
    try {
      const accResult = await session.run(`MATCH (a:Account {id: $id}) RETURN a.name AS name, a.upi_id AS upi_id`, { id });
      if (accResult.records.length > 0) {
        neo4jData = accResult.records[0].toObject();
      }
    } catch (error) {
      console.warn('Neo4j unavailable for account details; using PostgreSQL only.');
    } finally {
      await session.close();
    }

    const identity: { name?: string | null; upi_id: string | null } = { upi_id: extra.rows[0].upi_id, ...neo4jData };
    const masked = orgOf(req) === null; // Admin and Auditor see every organisation, but not who the person is
    res.json({ 
      account_id: id, 
      first_seen: extra.rows[0].first_seen,
      last_seen: extra.rows[0].last_seen,
      ...(masked ? { name: maskName(identity.name), upi_id: maskUpi(identity.upi_id) } : identity),
      risk: riskResult.rows[0] ?? null,
      stats: {
        total_tx: parseInt(inData.in_tx) + parseInt(outData.out_tx),
        total_inflow: inData.total_inflow || 0,
        total_outflow: outData.total_outflow || 0,
        unique_senders: parseInt(inData.unique_senders),
        unique_receivers: parseInt(outData.unique_receivers),
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/accounts/:id/network
router.get('/:id/network', requireAccountInScope, async (req: Request, res: Response) => {
  const { id } = req.params;
  const session = driver.session();
  try {
    // Query Neo4j for 1-hop neighborhood
    const graphResult = await session.run(
      `MATCH (a:Account {id: $id})-[r]-(b:Account)
       RETURN a, r, b LIMIT 100`,
      { id }
    );
    
    const edges: any[] = [];
    graphResult.records.forEach(record => {
      const a = record.get('a').properties;
      const b = record.get('b').properties;
      const r = record.get('r').properties;
      const rType = record.get('r').type;
      
      const isOutgoing = record.get('r').startNodeElementId === record.get('a').elementId;
      
      const source = isOutgoing ? a : b;
      const target = isOutgoing ? b : a;

      edges.push({
        source: { id: source.id, label: maskUpi(source.upi_id) || source.id },
        target: { id: target.id, label: maskUpi(target.upi_id) || target.id },
        amount: r.amount ? `₹${r.amount}` : ''
      });
    });

    res.json({ account_id: id, edges: await withTiers(edges, orgOf(req)) });
  } catch (error) {
    // Neo4j down: build the same 1-hop network from the payments table instead.
    try {
      const result = await query(
        `WITH links AS (
           (SELECT sender_id AS source, receiver_id AS target, COUNT(*) AS payments, SUM(amount) AS total
            FROM transactions WHERE receiver_id = $1 GROUP BY sender_id, receiver_id ORDER BY total DESC LIMIT 25)
           UNION ALL
           (SELECT sender_id, receiver_id, COUNT(*), SUM(amount)
            FROM transactions WHERE sender_id = $1 GROUP BY sender_id, receiver_id ORDER BY 4 DESC LIMIT 25)
         )
         SELECT l.*,
           (SELECT upi_id FROM transactions WHERE sender_id = l.source LIMIT 1) AS source_upi,
           (SELECT upi_id FROM transactions WHERE sender_id = l.target LIMIT 1) AS target_upi
         FROM links l`,
        [id]
      );
      const edges = result.rows.map((r: any) => ({
        source: { id: r.source, label: maskUpi(r.source_upi) || r.source },
        target: { id: r.target, label: maskUpi(r.target_upi) || r.target },
        amount: `₹${Math.round(parseFloat(r.total))}`,
        total: parseFloat(r.total),
        payments: parseInt(r.payments),
      }));
      res.json({ account_id: id, edges: await withTiers(edges, orgOf(req)), source: 'postgres' });
    } catch (pgError) {
      console.error(pgError);
      res.status(500).json({ error: 'Graph DB error' });
    }
  } finally {
    await session.close();
  }
});

// GET /api/accounts/:id/timeline
router.get('/:id/timeline', requireAccountInScope, async (req: Request, res: Response) => {
  const { id } = req.params;
  // Optional: ?order=desc&limit=N (max 1000). Without them, every payment oldest first (web Timeline page).
  const desc = req.query.order === 'desc';
  const limit = req.query.limit ? Math.min(Math.max(parseInt(String(req.query.limit)) || 1000, 1), 1000) : null;
  try {
    const result = await query(
      `SELECT * FROM transactions 
       WHERE sender_id = $1 OR receiver_id = $1 
       ORDER BY timestamp ${desc ? 'DESC' : 'ASC'}${limit ? ' LIMIT $2' : ''}`,
      limit ? [id, limit] : [id]
    );
    res.json({ account_id: id, timeline: result.rows.map(maskPayment) });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

export default router;
