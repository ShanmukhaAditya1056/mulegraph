import { tokens, fonts } from '../../theme';

/** Recharts pieces shared by every chart, so axes, grids and tooltips look the same everywhere. */
export const chart = {
  grid: { stroke: tokens.rule, strokeDasharray: '2 4', vertical: false },
  axis: {
    axisLine: false,
    tickLine: false,
    tick: { fill: tokens.muted, fontSize: 12, fontFamily: fonts.body },
  },
  tooltip: {
    contentStyle: {
      background: tokens.ink,
      border: 'none',
      borderRadius: 4,
      color: tokens.paper,
      fontFamily: fonts.body,
      fontSize: 12,
      padding: '8px 12px',
    },
    labelStyle: { color: tokens.paper, fontWeight: 600, marginBottom: 4 },
    itemStyle: { color: tokens.paper, padding: 0 },
    cursor: { stroke: tokens.rule, fill: 'rgba(22,36,31,0.04)' },
  },
  legend: { wrapperStyle: { fontSize: 12, fontFamily: fonts.body, color: tokens.muted } },
  /** Series colours, in order. Seal is not here: it only marks risk. */
  series: [tokens.thread, tokens.ink, tokens.verdigris, tokens.ochre, tokens.muted],
} as const;

/** Node colours by role, for pages that mark nodes themselves. */
export const nodeColors = {
  mule: tokens.seal,
  suspect: tokens.ochre,
  normal: tokens.ink,
  focus: tokens.thread,
  fill: tokens.sheet,
} as const;
