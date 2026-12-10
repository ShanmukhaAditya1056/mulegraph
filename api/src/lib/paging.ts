import { Request } from 'express';

/** Page number and size from the query string, kept in a safe range. */
export const paging = (req: Request, defaultLimit = 20, maxLimit = 100) => {
  const page = Math.max(parseInt(String(req.query.page)) || 1, 1);
  const limit = Math.min(Math.max(parseInt(String(req.query.limit)) || defaultLimit, 1), maxLimit);
  return { page, limit, offset: (page - 1) * limit };
};
