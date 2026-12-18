import { Pool } from 'pg';
import Redis from 'ioredis';
import { PaymentEvent, publishEvent } from '../lib/streams';
import { MlAnswer, MlScorer } from './ml';
import { blend, Config, graphBoost, passesThrough, priorityOf, ruleScore, Tier, tierOf } from './scoring';
import { neighbourhood, Pay, recordPayment, windowOf } from './state';

/** The model describes an account by its payment history; below this it has too little to go on. */
export const MIN_PAYMENTS_FOR_ML = 3;

export type Deps = { pool: Pool; redis: Redis; ml: MlScorer };

const LIVE = `('open', 'assigned', 'snoozed', 'escalated')`;
const CONFIG_TTL_MS = 30_000;
let cached: { at: number; config: Config } | null = null;

/** The active scoring_config, re-read every 30 s so an Admin's change takes effect without a restart. */
export const loadConfig = async (pool: Pool): Promise<Config> => {
  if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.config;
  const r = (await pool.query('SELECT * FROM scoring_config WHERE is_active')).rows[0];
  if (!r) throw new Error('No active scoring_config row');
  const config: Config = {
    version: r.version, ruleWeight: Number(r.rule_weight), mlWeight: Number(r.ml_weight),
    high: Number(r.high_threshold), medium: Number(r.medium_threshold), graphBoostMax: Number(r.graph_boost_max),
  };
  cached = { at: Date.now(), config };
  return config;
};
export const forgetConfig = () => { cached = null; };

type Source = 'blend' | 'rules_only' | 'little_history';
export type Scored = { account_id: string; side: 'sender' | 'receiver'; blended: number; tier: Tier; score_source: Source };

/**
 * Scores one payment for its two accounts (MULEGRAPH_2.0_PLAN.md, section 6.2). Safe to run again
 * for the same payment: scores already saved are kept and the rolling state does not double count.
 * Throws only when PostgreSQL or Redis fail, so the stream keeps the payment and retries it.
 */
export const processPayment = async ({ pool, redis, ml }: Deps, e: PaymentEvent): Promise<Scored[] | 'skipped'> => {
  const done = new Set((await pool.query('SELECT account_id FROM transaction_scores WHERE txn_id = $1', [e.txn_id])).rows.map((r) => r.account_id));
  const sides = ([['sender', e.sender_id], ['receiver', e.receiver_id]] as const).filter(([, id]) => !done.has(id));
  if (!sides.length) return 'skipped';

  await recordPayment(redis, e);
  const config = await loadConfig(pool);
  const scored = await Promise.all(sides.map(([side, id]) => scoreAccount({ pool, redis, ml }, config, e, side, id)));

  let top: Tier = 'Low';
  for (const s of scored) {
    if (s.tier === 'High' || (s.tier === 'Medium' && top === 'Low')) top = s.tier;
    if (s.alert) await publishEvent(redis, s.alert.created ? 'alert.created' : 'alert.updated', { ...s.alert.data, txn_id: e.txn_id, ing: e.ing, at: Date.now() });
  }
  await publishEvent(redis, 'txn.scored', {
    txn_id: e.txn_id, sender_id: e.sender_id, receiver_id: e.receiver_id, amount: e.amount,
    ts: e.ts, upi_id: e.upi_id ?? null, tier: top, ing: e.ing, at: Date.now(),
  });
  return scored.map(({ alert, ...s }) => s);
};

/**
 * The model's answer for an account. An account that is paid many times a second (a mule hub, a
 * shop) would be sent to the model every time; its answer is kept in Redis for 5 s instead.
 */
const ML_MEMO_MS = 5000;
const mlAnswer = async ({ redis, ml }: Pick<Deps, 'redis' | 'ml'>, id: string, window: Pay[], asOf: number): Promise<MlAnswer | null> => {
  const memoKey = `mg:ml:${id}`;
  const memo = await redis.get(memoKey);
  if (memo) return JSON.parse(memo);
  const answer = await ml(id, await neighbourhood(redis, id, window, asOf), asOf);
  if (answer) await redis.set(memoKey, JSON.stringify(answer), 'PX', ML_MEMO_MS);
  return answer;
};

const scoreAccount = async ({ pool, redis, ml }: Deps, config: Config, e: PaymentEvent, side: 'sender' | 'receiver', id: string) => {
  const window = await windowOf(redis, id, e.ts);
  const rule = ruleScore(id, window);

  const counterparties = [...new Set(window.map((p) => (p.s === id ? p.r : p.s)))].slice(0, 50);
  const flagged = counterparties.length
    ? Number((await pool.query(`SELECT count(DISTINCT account_id) AS n FROM alerts WHERE account_id = ANY($1) AND status IN ${LIVE}`, [counterparties])).rows[0].n)
    : 0;
  const boost = graphBoost(flagged, config);

  const enough = window.length >= MIN_PAYMENTS_FOR_ML;
  const answer = enough ? await mlAnswer({ redis, ml }, id, window, e.ts) : null;
  const mlProb = answer?.probability ?? null;
  const source: Source = mlProb !== null ? 'blend' : enough ? 'rules_only' : 'little_history';
  let blended = blend(rule.score, mlProb, boost, config);
  // A tagged shop or collection is paid by many people by design. Unless it also passes the money on, that is not High.
  const tag = tierOf(blended, config) === 'High' && !passesThrough(id, window)
    ? (await pool.query('SELECT tag FROM account_tags WHERE account_id = $1 AND expires_at > now() LIMIT 1', [id])).rows[0]?.tag : undefined;
  if (tag) blended = Math.max(0, config.high - 1);
  const tier = tierOf(blended, config);

  const reasons = [...rule.reasons];
  if (mlProb !== null) reasons.push(`Model probability ${Math.round(mlProb * 100)}%`);
  if (tag) reasons.push(`Tagged ${String(tag).replace('_', ' ')}: many senders alone is expected`);
  if (boost > 0) reasons.push(`${flagged} of the accounts it deals with already have an alert`);

  await pool.query(
    `INSERT INTO transaction_scores (txn_id, account_id, side, rule_score, ml_prob, graph_boost, blended, tier, reasons, model_version, config_version, score_source, latency_ms)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT (txn_id, account_id) DO NOTHING`,
    [e.txn_id, id, side, rule.score, mlProb, boost, blended, tier, JSON.stringify(reasons), answer?.model_version ?? null,
      config.version, source, Math.max(0, Date.now() - e.ing)]
  );

  const alert = tier === 'Low' ? null : await upsertAlert(pool, id, tier, blended, rule.amountReceived, e.txn_id, reasons);
  return { account_id: id, side, blended, tier, score_source: source, alert };
};

/**
 * One live alert per account: a new hit updates it (more hits, higher tier or score, new amount)
 * instead of adding another. Returns what to tell the API, or null if the account has no organisation.
 */
export const upsertAlert = async (pool: Pool, account: string, tier: Tier, score: number, amountAtRisk: number, txnId: string, reasons: string[]) => {
  const r = await pool.query(
    `INSERT INTO alerts (org_id, account_id, tier, score, amount_at_risk, priority, last_txn_id, reasons, sla_due_at)
     SELECT a.org_id, a.account_id, $2::varchar, $3, $4, $5, $6, $7, now() + make_interval(mins => $8::int) FROM accounts a WHERE a.account_id = $1
       AND NOT EXISTS (SELECT 1 FROM alerts d WHERE d.account_id = a.account_id AND d.status = 'dismissed'
                       AND d.dismissed_at > now() - interval '24 hours' AND (d.tier = 'High' OR $2::varchar = 'Medium'))
     ON CONFLICT (account_id) WHERE status IN ${LIVE} DO UPDATE SET
       last_seen = now(), hit_count = alerts.hit_count + 1, last_txn_id = EXCLUDED.last_txn_id,
       tier = CASE WHEN alerts.tier = 'High' OR EXCLUDED.tier = 'High' THEN 'High' ELSE 'Medium' END,
       score = GREATEST(alerts.score, EXCLUDED.score),
       amount_at_risk = EXCLUDED.amount_at_risk,
       priority = ROUND(GREATEST(alerts.score, EXCLUDED.score) / 100 * log(1 + EXCLUDED.amount_at_risk) * 100, 2),
       reasons = EXCLUDED.reasons
     RETURNING id, org_id, account_id, tier, score, priority, hit_count, status, (xmax = 0) AS created`,
    [account, tier, score, amountAtRisk, priorityOf(score, amountAtRisk), txnId, JSON.stringify(reasons), tier === 'High' ? 60 : 240]
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    created: row.created as boolean,
    data: { alert_id: row.id, org_id: row.org_id, account_id: row.account_id, tier: row.tier, score: Number(row.score), priority: Number(row.priority), hit_count: row.hit_count, status: row.status },
  };
};
