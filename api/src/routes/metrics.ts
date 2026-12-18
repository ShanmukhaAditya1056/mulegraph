import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import Redis from 'ioredis';
import { query } from '../db/postgres';
import { DEAD_STREAM, newRedis, TXN_STREAM } from '../lib/streams';

/** GET /metrics in Prometheus text format. With METRICS_TOKEN it needs that bearer token; without, only this machine may read it. */
const router = Router();

const digest = (s: string) => crypto.createHash('sha256').update(s).digest();
const allowed = (req: Request) => {
  const token = process.env.METRICS_TOKEN;
  if (token) return crypto.timingSafeEqual(digest(req.header('authorization') ?? ''), digest(`Bearer ${token}`));
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
};

let redis: Redis | null = null;
const streamLines = async (): Promise<string[]> => {
  try {
    if (!redis) {
      redis = newRedis();
      redis.on('error', () => undefined);
    }
    if (redis.status === 'wait') await redis.connect();
    const groups = (await redis.xinfo('GROUPS', TXN_STREAM)) as unknown[][];
    const lines: string[] = [];
    for (const g of groups) {
      const f: Record<string, unknown> = {};
      for (let i = 0; i < g.length; i += 2) f[String(g[i])] = g[i + 1];
      lines.push(`mulegraph_stream_lag{group="${f.name}"} ${f.lag ?? 0}`, `mulegraph_stream_pending{group="${f.name}"} ${f.pending}`);
    }
    lines.push(`mulegraph_dead_letters ${await redis.xlen(DEAD_STREAM)}`, 'mulegraph_redis_up 1');
    return lines;
  } catch {
    return ['mulegraph_redis_up 0'];
  }
};

router.get('/', async (req: Request, res: Response) => {
  if (!allowed(req)) return res.status(401).json({ error: 'Not allowed.' });
  try {
    const [alerts, latency, sources, streams] = await Promise.all([
      query(`SELECT status, tier, COUNT(*)::int AS n FROM alerts GROUP BY status, tier`),
      query(`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) AS p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95
             FROM transaction_scores WHERE scored_at > now() - interval '5 minutes'`),
      query(`SELECT score_source AS source, COUNT(*)::int AS n FROM transaction_scores WHERE scored_at > now() - interval '5 minutes' GROUP BY score_source`),
      streamLines(),
    ]);
    const l = latency.rows[0];
    const lines = [
      '# TYPE mulegraph_alerts gauge',
      ...alerts.rows.map((r: any) => `mulegraph_alerts{status="${r.status}",tier="${r.tier}"} ${r.n}`),
      '# HELP mulegraph_scoring_latency_ms Payment accepted to score saved, last 5 minutes.',
      '# TYPE mulegraph_scoring_latency_ms gauge',
      ...(l.p50 === null ? [] : [`mulegraph_scoring_latency_ms{quantile="0.5"} ${l.p50}`, `mulegraph_scoring_latency_ms{quantile="0.95"} ${l.p95}`]),
      '# HELP mulegraph_scores Scores saved in the last 5 minutes. rules_only means the ML service did not answer.',
      '# TYPE mulegraph_scores gauge',
      ...['blend', 'rules_only', 'little_history'].map((s) => `mulegraph_scores{source="${s}"} ${sources.rows.find((r: any) => r.source === s)?.n ?? 0}`),
      ...streams,
    ];
    res.type('text/plain; version=0.0.4').send(lines.join('\n') + '\n');
  } catch (error) {
    console.error('Metrics error:', error);
    res.status(500).send('# metrics unavailable\n');
  }
});

export default router;
