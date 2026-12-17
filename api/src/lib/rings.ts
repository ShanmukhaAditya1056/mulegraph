import { query } from '../db/postgres';
import { inOrg } from './scope';

/** Groups of accounts connected by payments, biggest first. Groups of fewer than 3 are dropped. */
export const groupRings = (links: [string, string][]): string[][] => {
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let r = id;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const [a, b] of links) {
    const ra = root(a);
    const rb = root(b);
    parent.set(ra, rb);
    parent.set(rb, rb);
  }
  const groups = new Map<string, string[]>();
  for (const id of parent.keys()) groups.set(root(id), [...(groups.get(root(id)) ?? []), id]);
  return [...groups.values()].filter((g) => g.length >= 3).sort((a, b) => b.length - a.length);
};

/**
 * Rings: 3 or more High or Medium accounts linked by payments in the 7 days up to the newest payment.
 * A ring can cross organisations; an organisation's rings are those holding at least one of its accounts.
 */
export const findRings = async (org: number | null) => {
  const result = await query(
    `SELECT DISTINCT t.sender_id, t.receiver_id FROM transactions t
     JOIN account_risk s ON s.account_id = t.sender_id AND s.tier IN ('high', 'medium')
     JOIN account_risk r ON r.account_id = t.receiver_id AND r.tier IN ('high', 'medium')
     WHERE t.timestamp >= (SELECT MAX(timestamp) FROM transactions) - interval '7 days'`
  );
  const rings = groupRings(result.rows.map((r: any) => [r.sender_id, r.receiver_id]));
  const own = await query(`SELECT a.account_id FROM accounts a WHERE a.account_id = ANY($1) AND ${inOrg('a.org_id', '$2')}`, [rings.flat(), org]);
  const ownIds = new Set(own.rows.map((r: any) => r.account_id));
  return rings.filter((ring) => ring.some((id) => ownIds.has(id)));
};
