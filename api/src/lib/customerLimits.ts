import { query } from '../db/postgres';

/**
 * A per-day counter in report_limits for things a customer can repeat: sending codes, starting links, paying.
 * Returns false when this call would pass `max`, without counting it.
 */
export const withinDailyLimit = async (subject: string, max: number): Promise<boolean> => {
  const res = await query(
    `INSERT INTO report_limits (subject, day, count) VALUES ($1, CURRENT_DATE, 1)
     ON CONFLICT (subject, day) DO UPDATE SET count = report_limits.count + 1
       WHERE report_limits.count < $2
     RETURNING count`,
    [subject, max]
  );
  return res.rows.length > 0;
};
