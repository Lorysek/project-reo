// Terraces (ARCHITECTURE-WORLD.md §9.2 "Slope"): the level ground a settlement stands on. A plane is fitted to the natural heights
// under the footprint; up to `flatSlope` (≈ 8°) the site gets one terrace, tilted a little with the ground (at most `maxTilt`); on
// steeper ground 2 or 3 stepped terraces across the slope, with banks between them (`bank` wide). Pure.
import { smooth } from '../utils/math.js';

// plane: probe.plane(); R: the footprint's radius; K: { flatSlope, steps3, maxTilt, bank }
export function makeTerrace(plane, cx, cz, R, K) {
  const { h0, gx, gz, slope } = plane;
  if (slope <= K.flatSlope) {
    const k = slope > K.maxTilt ? K.maxTilt / slope : 1, tx = gx * k, tz = gz * k;
    return { steps: 1, slope, banks: [], ux: slope ? gx / slope : 1, uz: slope ? gz / slope : 0, t: () => 0, level: (x, z) => h0 + (x - cx) * tx + (z - cz) * tz, low: h0 - (Math.abs(tx) + Math.abs(tz)) * R, bankDist: () => 99 };
  }
  const n = slope > K.steps3 ? 3 : 2, ux = gx / slope, uz = gz / slope, w = 2 * R / n, step = slope * w * .8;   // a little less than the ground: the banks take the rest
  const banks = []; for (let i = 1; i < n; i++) banks.push(-R + i * w);
  const base = h0 - step * (n - 1) / 2, t = (x, z) => (x - cx) * ux + (z - cz) * uz;
  const level = (x, z) => { const q = t(x, z); let h = base; for (const b of banks) h += step * smooth(b - K.bank / 2, b + K.bank / 2, q); return h; };
  return { steps: n, slope, banks, ux, uz, t, level, low: base, bankDist: (x, z) => { const q = t(x, z); let d = 99; for (const b of banks) d = Math.min(d, Math.abs(q - b)); return d; } };
}
