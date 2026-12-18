import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { tokens } from '../theme';
import { hypotrochoidPoints } from './guillocheMath';

/**
 * Guilloche: the fine looping linework printed on banknotes and cheques to make them hard to forge.
 * Each band is a hypotrochoid (a point on a circle rolling inside another circle).
 */
const hypotrochoid = (R: number, r: number, d: number, scale: number, steps = 1200) =>
  hypotrochoidPoints(R, r, d, scale, steps)
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`)
    .join('');

/** Small static rosette: the MuleGraph mark. */
const Rosette: React.FC<{ size?: number; color?: string }> = ({ size = 28, color = tokens.thread }) => {
  const d = useMemo(() => hypotrochoid(10, 6, 5.4, 1, 360), []);
  return (
    <svg width={size} height={size} viewBox="-10 -10 20 20" aria-hidden style={{ flexShrink: 0 }}>
      <path d={d} fill="none" stroke={color} strokeWidth={0.7} strokeLinejoin="round" />
      <circle r={1.6} fill={tokens.sealOnInk} />
    </svg>
  );
};

export default Rosette;

// Bands for the large rosette, outermost first. Values are (R, r, d, scale).
const bands: [number, number, number, number][] = [
  [120, 42, 70, 1.22],
  [96, 36, 52, 1.12],
  [75, 30, 38, 1.02],
  [60, 24, 26, 0.9],
];

// A small payment network that "settles out" of the linework: payers on the outside, a layering
// account in between, and the mule in the middle receiving from all of them.
const nodes = [
  { id: 'a', x: -150, y: -70 },
  { id: 'b', x: -95, y: -150 },
  { id: 'c', x: 30, y: -165 },
  { id: 'd', x: 150, y: -85 },
  { id: 'e', x: 160, y: 60 },
  { id: 'f', x: 70, y: 155 },
  { id: 'g', x: -80, y: 150 },
  { id: 'h', x: -165, y: 45 },
  { id: 'l1', x: -60, y: -40 },
  { id: 'l2', x: 70, y: 10 },
  { id: 'l3', x: -30, y: 70 },
  { id: 'mule', x: 8, y: -2 },
];
const edges: [string, string][] = [
  ['a', 'l1'],
  ['b', 'l1'],
  ['c', 'l2'],
  ['d', 'l2'],
  ['e', 'l2'],
  ['f', 'l3'],
  ['g', 'l3'],
  ['h', 'l3'],
  ['l1', 'mule'],
  ['l2', 'mule'],
  ['l3', 'mule'],
];
const at = Object.fromEntries(nodes.map((n) => [n.id, n]));

/**
 * The landing hero's one animated moment: the rosette draws itself, then a payment network
 * settles out of it and the mule account in the middle is marked with the seal colour once.
 * With reduced motion the finished picture is shown straight away.
 */
export const GuillocheHero: React.FC<{ size?: number | string }> = ({ size = '100%' }) => {
  const reduce = useReducedMotion();
  const paths = useMemo(() => bands.map(([R, r, d, s]) => hypotrochoid(R, r, d, s)), []);
  const draw = (delay: number, duration: number) =>
    reduce
      ? { initial: false as const }
      : { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { delay, duration, ease: [0.4, 0, 0.2, 1] as const } };
  const appear = (delay: number) =>
    reduce ? { initial: false as const } : { initial: { opacity: 0, scale: 0.4 }, animate: { opacity: 1, scale: 1 }, transition: { delay, duration: 0.45 } };

  return (
    <svg viewBox="-210 -210 420 420" width={size} height={size} role="img" aria-label="Guilloche rosette resolving into a payment network with one flagged mule account">
      {paths.map((d, i) => (
        <motion.path
          key={i}
          d={d}
          fill="none"
          stroke={i % 2 === 0 ? tokens.threadOnInk : tokens.paper}
          strokeOpacity={i % 2 === 0 ? 0.55 : 0.22}
          strokeWidth={0.6}
          {...draw(i * 0.18, 2.2)}
        />
      ))}

      {edges.map(([from, to], i) => (
        <motion.line
          key={`${from}-${to}`}
          x1={at[from].x}
          y1={at[from].y}
          x2={at[to].x}
          y2={at[to].y}
          stroke={to === 'mule' ? tokens.sealOnInk : tokens.paper}
          strokeOpacity={to === 'mule' ? 0.9 : 0.55}
          strokeWidth={to === 'mule' ? 1.6 : 1}
          {...draw(2.3 + i * 0.05, 0.6)}
        />
      ))}

      {nodes.map((n, i) => {
        const mule = n.id === 'mule';
        const layer = n.id.startsWith('l');
        return (
          <motion.g key={n.id} style={{ transformOrigin: `${n.x}px ${n.y}px`, transformBox: 'view-box' }} {...appear(2.1 + i * 0.04)}>
            <circle cx={n.x} cy={n.y} r={mule ? 11 : layer ? 7 : 5.5} fill={mule ? tokens.sealOnInk : tokens.ink} stroke={mule ? tokens.sealOnInk : tokens.paper} strokeWidth={1.4} />
          </motion.g>
        );
      })}

      {/* One pulse on the mule, then still */}
      {!reduce && (
        <motion.circle
          cx={at.mule.x}
          cy={at.mule.y}
          r={11}
          fill="none"
          stroke={tokens.sealOnInk}
          strokeWidth={1.5}
          initial={{ opacity: 0, scale: 1 }}
          animate={{ opacity: [0, 0.9, 0], scale: [1, 1, 3.2] }}
          transition={{ delay: 3.1, duration: 1.4, ease: 'easeOut' }}
          style={{ transformOrigin: `${at.mule.x}px ${at.mule.y}px`, transformBox: 'view-box' }}
        />
      )}
    </svg>
  );
};

/** Static, faint rosette used as a watermark behind content on dark panels. */
export const GuillocheWatermark: React.FC<{ size?: number; opacity?: number }> = ({ size = 520, opacity = 0.16 }) => {
  const paths = useMemo(() => bands.map(([R, r, d, s]) => hypotrochoid(R, r, d, s, 900)), []);
  return (
    <svg width={size} height={size} viewBox="-210 -210 420 420" aria-hidden style={{ opacity }}>
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke={i % 2 === 0 ? tokens.threadOnInk : tokens.paper} strokeWidth={0.6} />
      ))}
    </svg>
  );
};
