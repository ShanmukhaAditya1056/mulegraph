/**
 * Turns the pages' Cytoscape elements into a payment graph that encodes the money:
 * - node size: total money through the account (square-root scale)
 * - edge width: the amount paid (square-root scale)
 * - tier: the account's suspect tier (high / medium / normal), from `data.tier`
 * - position: payers on the left of the focus account, payees on the right, biggest at the top
 * Element ids and `data.group` are left untouched (the QA suites read them).
 */
export type Tier = 'high' | 'medium' | 'normal';
type Data = Record<string, any>;
type El = { data: Data; position?: { x: number; y: number }; classes?: string };

/** "₹1,234" | "1234" | 1234 → 1234; anything else → 0. The API sends amounts as "₹<number>" text. */
export const parseAmount = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export const formatINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const isEdge = (e: El) => e.data.source !== undefined && e.data.target !== undefined;
const tierOf = (d: Data): Tier => d.tier ?? 'normal';

type ApiNode = { id: string; label: string; tier?: string | null };
type ApiEdge = { source: ApiNode; target: ApiNode; amount?: string };

/** Graph elements for GET /api/accounts/:id/network. Groups: the account asked for (target), High-tier accounts (suspicious), the rest (connected). */
export const networkElements = (edges: ApiEdge[], focusId: string): El[] => {
  const nodes = new Map<string, El>();
  for (const n of edges.flatMap((e) => [e.source, e.target])) {
    if (nodes.has(n.id)) continue;
    const group = n.id === focusId ? 'target' : n.tier === 'high' ? 'suspicious' : 'connected';
    const tier: Tier = n.tier === 'high' || n.tier === 'medium' ? n.tier : 'normal';
    nodes.set(n.id, { data: { id: n.id, label: n.label, group, tier } });
  }
  return [...nodes.values(), ...edges.map((e) => ({ data: { source: e.source.id, target: e.target.id, amount: e.amount } }))];
};

/** Payers on a left arc, payees on a right arc, everyone else in a row underneath. */
const flowPositions = (nodes: El[], edges: El[], values: number[], focusId: string) => {
  const pos = new Map<string, { x: number; y: number }>();
  pos.set(focusId, { x: 0, y: 0 });
  const paidIn = new Map<string, number>();
  const paidOut = new Map<string, number>();
  edges.forEach((e, i) => {
    const { source, target } = e.data;
    if (target === focusId && source !== focusId) paidIn.set(source, (paidIn.get(source) ?? 0) + values[i]);
    if (source === focusId && target !== focusId) paidOut.set(target, (paidOut.get(target) ?? 0) + values[i]);
  });

  const payers: [string, number][] = [];
  const payees: [string, number][] = [];
  const others: string[] = [];
  nodes.forEach(({ data: { id } }) => {
    if (id === focusId) return;
    const a = paidIn.get(id);
    const b = paidOut.get(id);
    if (a === undefined && b === undefined) others.push(id);
    else if ((a ?? -1) >= (b ?? -1)) payers.push([id, a ?? 0]); // both ways: the side with more money
    else payees.push([id, b ?? 0]);
  });

  const arc = (list: [string, number][], side: -1 | 1) => {
    const n = list.length;
    if (!n) return;
    list.sort((p, q) => q[1] - p[1]);
    const span = Math.min(Math.PI * 0.85, Math.max(0.4, n * 0.24)); // radians of arc used
    const staggered = n > 10; // alternate two radii so large fans don't overlap
    const R = Math.max(200, (n * 36) / span / (staggered ? 2 : 1));
    list.forEach(([id], i) => {
      const t = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
      const r = R + (staggered && i % 2 ? 90 : 0);
      pos.set(id, { x: side * r * Math.cos(t), y: r * Math.sin(t) });
    });
  };
  arc(payers, -1);
  arc(payees, 1);

  const bottom = Math.max(0, ...[...pos.values()].map((p) => p.y)) + 140;
  others.forEach((id, i) => pos.set(id, { x: (i - (others.length - 1) / 2) * 70, y: bottom }));
  return pos;
};

export const preparePaymentGraph = (elements: El[]) => {
  const nodes = elements.filter((e) => !isEdge(e));
  const edges = elements.filter(isEdge);
  const focus = nodes.find((n) => n.data.group === 'target')?.data.id as string | undefined;
  // The flow layout needs the focus to take part in the payments; otherwise use a force layout.
  const focusId = focus && edges.some((e) => e.data.source === focus || e.data.target === focus) ? focus : undefined;

  const values = edges.map((e) => parseAmount(e.data.amount));
  // payers / payees: distinct accounts on the other side (one account can appear on several lines)
  const stats = new Map(nodes.map((n) => [n.data.id as string, { moneyIn: 0, moneyOut: 0, payers: new Set<string>(), payees: new Set<string>() }]));
  edges.forEach((e, i) => {
    const s = stats.get(e.data.source);
    const t = stats.get(e.data.target);
    if (s) { s.moneyOut += values[i]; s.payees.add(e.data.target); }
    if (t) { t.moneyIn += values[i]; t.payers.add(e.data.source); }
  });
  const flow = (id: string) => {
    const s = stats.get(id)!;
    return s.moneyIn + s.moneyOut;
  };
  const maxValue = Math.max(1, ...values);
  const maxFlow = Math.max(1, ...nodes.map((n) => flow(n.data.id)));
  const tiers = new Map(nodes.map((n) => [n.data.id as string, tierOf(n.data)]));
  // Small graphs label everyone. Larger ones label the focus, flagged accounts and the three moving the most money.
  const labelAll = nodes.length <= 14;
  const busiest = new Set([...nodes].sort((a, b) => flow(b.data.id) - flow(a.data.id)).slice(0, 3).map((n) => n.data.id));
  const positions = focusId ? flowPositions(nodes, edges, values, focusId) : null;

  const outNodes = nodes.map((n) => {
    const id = n.data.id as string;
    const tier = tiers.get(id)!;
    const isFocus = id === focus;
    const labelled = labelAll || isFocus || tier !== 'normal' || busiest.has(id);
    // Labels point away from the fan: payers' to the left, payees' to the right.
    const x = positions?.get(id)?.x ?? 0;
    const side = x < 0 ? 'side-left' : x > 0 ? 'side-right' : '';
    return {
      ...n,
      ...(positions ? { position: positions.get(id) } : {}),
      classes: [`tier-${tier}`, isFocus ? 'focus' : '', labelled ? 'labelled' : '', side].filter(Boolean).join(' '),
      data: { ...n.data, moneyIn: stats.get(id)!.moneyIn, moneyOut: stats.get(id)!.moneyOut, payers: stats.get(id)!.payers.size, payees: stats.get(id)!.payees.size, tier, focus: isFocus, size: Math.round(20 + 26 * Math.sqrt(flow(id) / maxFlow)) },
    };
  });
  const outEdges = edges.map((e, i) => {
    const throughHigh = tiers.get(e.data.source) === 'high' || tiers.get(e.data.target) === 'high';
    return {
      ...e,
      classes: throughHigh ? 'flow' : '',
      data: { ...e.data, value: values[i], w: Math.sqrt(values[i] / maxValue), amountLabel: values[i] ? formatINR(values[i]) : '' },
    };
  });

  return {
    elements: [...outNodes, ...outEdges],
    positioned: !!positions,
    has: {
      high: [...tiers.values()].includes('high'),
      medium: [...tiers.values()].includes('medium'),
      flow: outEdges.some((e) => e.classes === 'flow'),
      amounts: values.some((v) => v > 0),
    },
  };
};
