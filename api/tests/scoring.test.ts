import { describe, expect, it } from 'vitest';
import { blend, Config, graphBoost, priorityOf, ruleScore, tierOf } from '../src/worker/scoring';
import type { Pay } from '../src/worker/state';

const config: Config = { version: 1, ruleWeight: 0.4, mlWeight: 0.6, high: 70, medium: 40, graphBoostMax: 15 };
const T0 = Date.UTC(2026, 11, 1, 10, 0);
const min = 60_000;

/** `n` different accounts each pay HUB Rs 5,000; HUB passes Rs 4,750 on three minutes later. */
const hubPayments = (n: number): Pay[] =>
  Array.from({ length: n }, (_, k) => [
    { i: `in${k}`, s: `P${k}`, r: 'HUB', a: 5000, t: T0 + k * 5 * min },
    { i: `out${k}`, s: 'HUB', r: 'EXIT', a: 4750, t: T0 + k * 5 * min + 3 * min },
  ]).flat();

describe('rule score', () => {
  it('rates a hub that many accounts pay and that passes the money on straight away as High', () => {
    const r = ruleScore('HUB', hubPayments(10));
    expect(r.score).toBeGreaterThanOrEqual(70);
    expect(r.reasons.join(' ')).toContain('10 different accounts');
  });

  it('rates one ordinary payment as almost nothing', () => {
    expect(ruleScore('B', [{ i: 'x', s: 'A', r: 'B', a: 300, t: T0 }]).score).toBeLessThan(5);
  });

  it('counts only payments sent on within an hour as quick', () => {
    const slow: Pay[] = [
      { i: 'a', s: 'P1', r: 'M', a: 1000, t: T0 },
      { i: 'b', s: 'P2', r: 'M', a: 1000, t: T0 + 5 * min },
      { i: 'c', s: 'M', r: 'X', a: 1900, t: T0 + 3 * 3600_000 },
    ];
    const quick = slow.map((p) => (p.i === 'c' ? { ...p, t: T0 + 20 * min } : p));
    expect(ruleScore('M', quick).score).toBeGreaterThan(ruleScore('M', slow).score);
  });

  it('gives the same score as ml/features.py rule_score on the same payments', () => {
    // 10 senders, 98% passed on, 10 quick cash-outs, 20 payments in one hour. Python gives 82 for this world.
    const pays: Pay[] = Array.from({ length: 10 }, (_, k) => [
      { i: `in${k}`, s: `S${k}`, r: 'MULE', a: 10000, t: T0 + (k + 1) * 5 * min },
      { i: `out${k}`, s: 'MULE', r: 'CASH', a: 9800, t: T0 + ((k + 1) * 5 + 2) * min },
    ]).flat();
    expect(ruleScore('MULE', pays).score).toBe(82);
  });
});

describe('blend and tiers', () => {
  it('weights the rule score and the model probability', () => {
    expect(blend(50, 1, 0, config)).toBe(80); // (0.4*50 + 0.6*100) / 1
    expect(blend(100, 0, 0, config)).toBe(40);
  });

  it('uses the rule score alone when the model did not answer', () => {
    expect(blend(66, null, 0, config)).toBe(66);
  });

  it('adds the graph boost and never goes above 100', () => {
    expect(blend(60, null, 10, config)).toBe(70);
    expect(blend(95, 1, 15, config)).toBe(100);
  });

  it('sets the tier from the active thresholds', () => {
    expect([tierOf(70, config), tierOf(69.99, config), tierOf(40, config), tierOf(39, config)]).toEqual(['High', 'Medium', 'Medium', 'Low']);
  });

  it('boosts in steps: none, a third, full marks from 3 flagged counterparties', () => {
    expect([graphBoost(0, config), graphBoost(1, config), graphBoost(3, config), graphBoost(9, config)]).toEqual([0, 5, 15, 15]);
  });

  it('ranks a larger amount at risk higher at the same score', () => {
    expect(priorityOf(80, 100000)).toBeGreaterThan(priorityOf(80, 1000));
    expect(priorityOf(0, 100000)).toBe(0);
  });
});
