const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Points along a closed hypotrochoid, as [x, y] pairs. */
export const hypotrochoidPoints = (R: number, r: number, d: number, scale: number, steps = 1200): [number, number][] => {
  const turns = r / gcd(R, r); // laps needed for the curve to close
  const end = 2 * Math.PI * turns;
  const k = (R - r) / r;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (end * i) / steps;
    pts.push([((R - r) * Math.cos(t) + d * Math.cos(k * t)) * scale, ((R - r) * Math.sin(t) - d * Math.sin(k * t)) * scale]);
  }
  return pts;
};
