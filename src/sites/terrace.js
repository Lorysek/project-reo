// The ground a settlement stands on (ARCHITECTURE-WORLD.md §9.2 "Slope", DESIGN.md §8.0). A plane is fitted to the natural heights
// under the footprint.
// - Gentle ground (slope up to `flatSlope`, ≈ 6.5°): one terrace, tilted a little with the ground (at most `maxTilt`), blended out
//   to the natural ground round the ring (the town's moat holds water only here).
// - Steeper ground: no terraces. The ground keeps its natural shape, smoothed (the small bumps removed: a blur of `smoothR` over
//   the dry ground) and eased to at most `maxGrade` (≈ 10°) so that a lane going straight up stays under 12°; the difference
//   blends out beyond the wall like the terrace. Every building gets its own level pad cut into the slope (worldgen/elevation.js
//   flattenPads, soft banks), and the plan keeps buildings far enough apart that the banks of two pads at different heights do
//   not reach each other's footprint (`padGap`, with the pads' real levels: a court is one level).
// No steps and no banks across the footprint any more: nothing to follow a lane or cut a gate. Pure.

// the edge-to-edge gap two pads with levels ha, hb need so that neither's bank reaches the other's footprint (the slope between
// them under bankSlope; a smoothstep's steepest part is 1.5× its mean)
export const padGap = (ha, hb, bankSlope, base) => base + Math.abs(ha - hb) * 1.5 / bankSlope;

// plane: probe.plane(); R: the footprint's radius; K: { flatSlope, maxTilt, maxGrade, smoothR }; probe: sites/probe.js
export function makeTerrace(plane, cx, cz, R, K, probe) {
  const { h0, gx, gz, slope } = plane, ux = slope ? gx / slope : 1, uz = slope ? gz / slope : 0;
  const common = { steps: 1, slope, banks: [], ux, uz, t: (x, z) => (x - cx) * ux + (z - cz) * uz, bankDist: () => 99 };
  if (slope <= K.flatSlope || !probe) {
    const k = slope > K.maxTilt ? K.maxTilt / slope : 1, tx = gx * k, tz = gz * k;
    return { ...common, natural: false, grade: slope * k, level: (x, z) => h0 + (x - cx) * tx + (z - cz) * tz, low: h0 - (Math.abs(tx) + Math.abs(tz)) * R };
  }
  // natural: the eased plane + the smoothed difference between the ground and the fitted plane (its curvature: a ridge, a hollow)
  const k = Math.min(1, K.maxGrade / slope), tx = gx * k, tz = gz * k, c = 2, r = R + K.smoothR * 2, n = Math.ceil(2 * r / c) + 1, x0 = cx - r, z0 = cz - r;
  let V = new Float32Array(n * n), W = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = x0 + i * c, z = z0 + j * c; if (probe.obstacle(x, z)) continue;
    V[j * n + i] = probe.h(x, z) - (h0 + gx * (x - cx) + gz * (z - cz)); W[j * n + i] = 1; }
  const q = Math.max(1, Math.round(K.smoothR / c / 2));
  const pass = (A, di, dj) => { const B = new Float32Array(n * n);   // a box blur of radius q along one axis
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let o = -q; o <= q; o++) { const ii = i + di * o, jj = j + dj * o; if (ii >= 0 && jj >= 0 && ii < n && jj < n) s += A[jj * n + ii]; } B[j * n + i] = s; }
    return B; };
  for (let p = 0; p < 2; p++) { V = pass(pass(V, 1, 0), 0, 1); W = pass(pass(W, 1, 0), 0, 1); }
  const res = (x, z) => { const fx = Math.min(Math.max((x - x0) / c, 0), n - 1.0001), fz = Math.min(Math.max((z - z0) / c, 0), n - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const at = (ii, jj) => { const w = W[jj * n + ii]; return w > 1e-3 ? V[jj * n + ii] / w : 0; };
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
  const level = (x, z) => h0 + (x - cx) * tx + (z - cz) * tz + res(x, z);
  return { ...common, natural: true, grade: slope * k, level, low: h0 - slope * k * R };
}
