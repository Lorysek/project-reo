// A town on both banks of a river (params.riverMode: "bothBanks"; ARCHITECTURE-WORLD.md §9.2, DESIGN.md §8.0.3). The river runs
// through the middle of the ring; the only way over is the stone bridge at the centre (the nearest crossing of type "stoneBridge";
// worldgen/water.js adds one where vectors.json has none). The wall encloses both halves and ends in a corner tower where it meets
// the water, so the river closes the gaps. Each half has its own ground (terrace.js), its own moat level, and at least one gate.
// Pure: no three.js, no CONFIG.
import { clamp, lerp, smooth } from '../utils/math.js';
import { nearestOnLine } from '../worldgen/geom.js';
import { fitPlane } from './probe.js';
import { angDist } from './ring.js';
import { makeTerrace } from './terrace.js';

const TAU = Math.PI * 2, NT = 1440;

// the river at a site: { crossing, cx, cz, clear(x, z): the distance to the water's edge (− in the channel), bank(x, z): 1 | −1,
// ends: { 1, −1 }: the crossing's ends on the two banks, axis } or null (no such crossing near the site); type: a village has a ford (villageBanks.js)
export function riverAt(water, x, z, reach, type = 'stoneBridge') {
  let c = null, bd = reach; for (const q of water?.crossings || []) { if (q.type !== type || !q.river) continue; const d = Math.hypot(q.cx - x, q.cz - z); if (d < bd) { bd = d; c = q; } }
  if (!c) return null;
  const all = c.river.line; let i0 = all.length, i1 = -1; all.forEach((p, i) => { if (Math.hypot(p.x - c.cx, p.z - c.cz) < 170) { i0 = Math.min(i0, i); i1 = i; } });
  const line = all.slice(Math.max(0, i0 - 1), i1 + 2);
  const at = (px, pz) => { const q = nearestOnLine(line, px, pz), a = line[q.seg], b = line[q.seg + 1]; return { ...q, hw: lerp(a.w, b.w, q.t) / 2 }; };
  const end = s => ({ x: c.cx + c.ax * c.hl * s, z: c.cz + c.az * c.hl * s });
  return { crossing: c, cx: c.cx, cz: c.cz, axis: { x: c.ax, z: c.az }, ends: { 1: end(1), '-1': end(-1) },
    clear: (px, pz) => { const q = at(px, pz); return q.d - q.hw; },
    bank: (px, pz) => { const q = at(px, pz); return (px - q.x) * -q.tz + (pz - q.z) * q.tx >= 0 ? 1 : -1; },
    // a point pushed back to at least m from the water, on its own side
    keep: (p, m) => { const q = at(p.x, p.z), c0 = q.d - q.hw; if (c0 >= m) return p; const s = (p.x - q.x) * -q.tz + (p.z - q.z) * q.tx >= 0 ? 1 : -1, r = q.hw + m; return { x: q.x - q.tz * s * r, z: q.z + q.tx * s * r }; } };
}
// the terrain probe without the river (the ring reaches over it): its rays stop at lakes and the world's edge only
export const overRiver = probe => ({ ...probe, ray(cx, cz, a, maxR, step = .75) { const dx = Math.cos(a), dz = Math.sin(a);
  for (let d = step; d <= maxR; d += step) { const k = probe.obstacle(cx + dx * d, cz + dz * d); if (k > 1) return { d, kind: k }; } return null; } });

// the gates of a town on streets: every road that reaches the town gets one facing it while there are gates left (the ones roads name first), the rest
// spread out; none by the water (okAt(a): the ring at angle a is clear of it), at least one on each bank (bankAt(a) → 1 | −1)
export function streetGates(S, n, g, { minGap, okAt, bankAt = () => 1 }) {
  const free = a => { for (let k = 0; k < 180; k++) for (const s of [1, -1]) { const b = a + s * k * TAU / 360; if (okAt(b)) return b; } return a; };   // the nearest angle clear of the river
  const pin = S.params?.gateAt; let out = [];
  if (Array.isArray(pin) && pin.length) out = pin.slice(0, n).map(d => free(d * Math.PI / 180));
  else {
    const sum = []; for (const r of S.roads) if (r.gate != null && r.gate < n) { const v = sum[r.gate] ||= [0, 0]; v[0] += Math.cos(r.a); v[1] += Math.sin(r.a); }
    out = Array.from({ length: n }, (_, i) => sum[i] ? free(Math.atan2(sum[i][1], sum[i][0])) : null); const named = out.map(a => a != null);
    for (const r of S.roads) { if (r.gate != null) continue; const a = free(r.a), i = out.indexOf(null); if (i >= 0 && !out.some(b => b != null && angDist(a, b) < minGap)) out[i] = a; }
    // the others: as far from the gates there are as they get, a bank without a gate first
    for (let i = 0; i < n; i++) { if (out[i] != null) continue; const got = out.filter(a => a != null), banks = new Set(got.map(bankAt)); let best = null;
      for (let k = 0; k < 120; k++) { const a = (k + g.rand()) / 120 * TAU; if (!okAt(a)) continue; const q = Math.min(Math.PI, ...got.map(b => angDist(a, b))) + (got.length && banks.size < 2 && !banks.has(bankAt(a)) ? 4 : 0) + g.rand() * .25; if (!best || q > best.q) best = { a, q }; }
      out[i] = best?.a ?? free(g.rr(0, TAU)); }
    // all on one bank (roads from one side name every gate): the last one no road names moves over, or, when all are named, the last
    if (n > 1 && [1, -1].every(b => Array.from({ length: 90 }, (_, k) => k / 90 * TAU).some(a => okAt(a) && bankAt(a) === b)) && new Set(out.map(bankAt)).size < 2) { let i = out.length - 1; while (i > 0 && named[i]) i--; if (i === 0 && named[0]) i = out.length - 1;
      const other = -bankAt(out[0]); let best = null; for (let k = 0; k < 180; k++) { const a = k / 180 * TAU; if (!okAt(a) || bankAt(a) !== other) continue; const q = angDist(a, out[i]); const m = Math.min(...out.filter((_, j) => j !== i).map(b => angDist(a, b))); if (m < minGap) continue; if (!best || q < best.q) best = { a, q }; } if (best) out[i] = best.a; } }
  return out;
}

// how the wall and the ditch meet the river, by angle; corners: the towers at the wall's ends [{ a, x, z, ry, out: 1 | −1 (the way
// round the ring that leads into the river) }]. K: K.bothBanks
export function wallEnds(river, ring, K) {
  const wall = new Float32Array(NT), ditch = new Float32Array(NT), clear = new Float32Array(NT);
  for (let i = 0; i < NT; i++) { const p = ring.point(i / NT * TAU), c = clear[i] = river.clear(p.x, p.z); wall[i] = smooth(-K.corner.stakes - .3, -K.corner.stakes + .3, c); ditch[i] = smooth(K.ditch[0], K.ditch[1], c); }
  const at = T => a => { let f = (((a % TAU) + TAU) % TAU) / TAU * NT; const i = Math.floor(f) % NT; f -= Math.floor(f); return T[i] + (T[(i + 1) % NT] - T[i]) * f; };
  const corners = [];
  for (let i = 0; i < NT; i++) { const c0 = clear[i], c1 = clear[(i + 1) % NT], m = K.corner.at; if ((c0 - m) * (c1 - m) > 0 || c0 === c1) continue;
    const a = (i + clamp((m - c0) / (c1 - c0), 0, 1)) / NT * TAU, F = ring.frame(a); corners.push({ a, x: F.P.x, z: F.P.z, ry: Math.atan2(F.nx, F.nz), out: c1 < c0 ? 1 : -1 }); }
  return { wall: at(wall), ditch: at(ditch), corners };
}

// the two halves' grounds as one terrace: each fitted to its own bank's dry ground, level(x, z) by the bank
export function bankTerraces(S, river, cx, cz, R, K, flatSlope) {
  const half = side => { const obstacle = (x, z) => S.probe.obstacle(x, z) || (river.bank(x, z) !== side || river.clear(x, z) < 6 ? 1 : 0), probe = { ...S.probe, obstacle };
    return makeTerrace(fitPlane(probe.h, obstacle, cx, cz, R, 320), cx, cz, R, { ...K, flatSlope }, probe); };
  const T = { 1: half(1), '-1': half(-1) }, of = (x, z) => T[river.bank(x, z)], steep = T[1].slope >= T[-1].slope ? T[1] : T[-1];
  return { ...steep, natural: T[1].natural || T[-1].natural, grade: Math.max(T[1].grade, T[-1].grade), slope: steep.slope, level: (x, z) => of(x, z).level(x, z), low: Math.min(T[1].low, T[-1].low), halves: T };
}
