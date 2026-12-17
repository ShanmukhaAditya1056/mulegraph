import { NextFunction, Request, Response } from 'express';
import { query } from '../db/postgres';
import { SEES_ALL } from './roles';

/**
 * Organisation scoping. Every query that returns accounts, payments or cases uses these, so the
 * rule lives in one place: a payment is visible if either side belongs to the organisation, an
 * account or case only if it does itself.
 */

/** The organisation this request is limited to, or null for roles that see all of them. */
export const orgOf = (req: Request): number | null => {
  const me = req.investigator!;
  if (me.role && SEES_ALL.includes(me.role)) return null;
  if (me.orgId === null) throw new Error('A scoped user must belong to an organisation');
  return me.orgId;
};

// SQL conditions. `param` is the placeholder holding orgOf(req), such as '$1'.
export const inOrg = (orgColumn: string, param: string) => `(${param}::int IS NULL OR ${orgColumn} = ${param}::int)`;
export const accountInOrg = (idColumn: string, param: string) =>
  `(${param}::int IS NULL OR EXISTS (SELECT 1 FROM accounts oa WHERE oa.account_id = ${idColumn} AND oa.org_id = ${param}::int))`;
export const paymentInOrg = (table: string, param: string) =>
  `(${param}::int IS NULL OR EXISTS (SELECT 1 FROM accounts oa
     WHERE oa.account_id IN (${table}.sender_id, ${table}.receiver_id) AND oa.org_id = ${param}::int))`;

/** The organisations holding these accounts. */
export const orgsOf = async (accountIds: string[]): Promise<number[]> =>
  (await query('SELECT DISTINCT org_id FROM accounts WHERE account_id = ANY($1)', [accountIds])).rows.map((r: any) => r.org_id);

/** For routes about one account (:id): 404 if it is unknown or another organisation's, without saying which. */
export const requireAccountInScope = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const found = await query(`SELECT 1 FROM accounts a WHERE a.account_id = $1 AND ${inOrg('a.org_id', '$2')}`, [req.params.id, orgOf(req)]);
    if (!found.rows.length) return res.status(404).json({ error: 'No such account in your organisation.' });
    next();
  } catch (error) {
    console.error('Account scope error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
