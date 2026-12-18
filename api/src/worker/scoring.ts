import { Pay } from './state';

/** What the worker blends with: a row of scoring_config. */
export type Config = {
  version: number;
  ruleWeight: number;
  mlWeight: number;
  high: number;
  medium: number;
  graphBoostMax: number;
};

export type Tier = 'High' | 'Medium' | 'Low';

const QUICK_MS = 60 * 60 * 1000;
const HOUR_MS = 3600 * 1000;
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);

/**
 * The explainable suspect score (0-100) of db/migrations/003_account_risk.sql and ml/features.py,
 * computed over the account's last 7 days instead of all time. Four parts:
 * many different senders, passing on what it receives, sending money on within an hour, and bursts.
 */
export const ruleScore = (id: string, pays: Pay[]) => {
  const inbound = pays.filter((p) => p.r === id);
  const outbound = pays.filter((p) => p.s === id);
  const senders = new Set(inbound.map((p) => p.s)).size;
  const received = inbound.reduce((n, p) => n + p.a, 0);
  const sent = outbound.reduce((n, p) => n + p.a, 0);
  const paidOutPct = received > 0 ? Math.round((100 * sent) / received) : 0;
  const outTimes = outbound.map((p) => p.t).sort((x, y) => x - y);
  const quickCount = inbound.filter((p) => outTimes.some((t) => t >= p.t && t <= p.t + QUICK_MS)).length;
  const perHour = new Map<number, number>();
  for (const p of pays) {
    const h = Math.floor(p.t / HOUR_MS);
    perHour.set(h, (perHour.get(h) ?? 0) + 1);
  }
  const peak = Math.max(0, ...perHour.values());

  const score = Math.round(
    (35 * Math.min(senders, 20)) / 20 +
      (senders >= 2 ? (25 * clamp(Math.min(paidOutPct, 100) - 50, 0, 50)) / 50 : 0) +
      (25 * Math.min(quickCount, 10)) / 10 +
      (peak >= 5 ? (15 * Math.min(peak, 20)) / 20 : 0)
  );
  const reasons: string[] = [];
  if (senders >= 3) reasons.push(`Paid by ${senders} different accounts in 7 days`);
  if (senders >= 2 && paidOutPct >= 60) reasons.push(`Passed on ${Math.min(paidOutPct, 100)}% of what it received`);
  if (quickCount >= 1) reasons.push(`Sent money on within an hour after ${quickCount} of ${inbound.length} payments in`);
  if (peak >= 5) reasons.push(`${peak} payments in its busiest hour`);
  return { score, amountReceived: received, reasons };
};

/** Does the account send on at least half of what it receives? The mule sign a shop or a collection lacks. */
export const passesThrough = (id: string, pays: Pay[]) => {
  const sum = (ps: Pay[]) => ps.reduce((n, p) => n + p.a, 0);
  const received = sum(pays.filter((p) => p.r === id));
  return received > 0 && sum(pays.filter((p) => p.s === id)) >= 0.5 * received;
};

export const tierOf = (score: number, c: Config): Tier => (score >= c.high ? 'High' : score >= c.medium ? 'Medium' : 'Low');

/**
 * Blended score. With the model's answer: the weighted mean of the rule score and the model's
 * probability (as 0-100). Without it (timeout or error): the rule score alone. Either way, up to
 * graphBoostMax points are added when the account's counterparties already have alerts.
 */
export const blend = (rule: number, mlProb: number | null, boost: number, c: Config) => {
  const base = mlProb === null ? rule : (c.ruleWeight * rule + c.mlWeight * 100 * mlProb) / (c.ruleWeight + c.mlWeight);
  return Math.round(clamp(base + boost, 0, 100) * 100) / 100;
};

/** 0 to graphBoostMax: full marks when 3 or more counterparties already have a live alert. */
export const graphBoost = (flaggedCounterparties: number, c: Config) =>
  Math.round(c.graphBoostMax * Math.min(flaggedCounterparties / 3, 1) * 100) / 100;

/**
 * Queue priority: score x amount at risk. The third factor in the plan, recency, is applied when the
 * queue is read, because it changes with time and this number is stored.
 */
export const priorityOf = (score: number, amountAtRisk: number) => Math.round((score / 100) * Math.log10(1 + amountAtRisk) * 100 * 100) / 100;
