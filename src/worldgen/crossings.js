// Ways over a river (ARCHITECTURE-WORLD.md §2.2 pass 4, §9.4): which bank a point lies on, how far a bridge must reach to stand on firm
// ground on both sides, and the crossings laid where a road or a gate needs one (worldgen/roads.js, sites/riverGates.js). A crossing
// of the layer set lies square over its river, hl to both sides of its middle (worldgen/water.js snapCrossing); a laid bridge runs from one
// given point to another: { laid, ends: [a, b], off (the water's middle along the deck, from its middle toward a), span (half the
// water's width along it) }. Pure: no three.js, no CONFIG.
import { clamp, lerp, smooth } from '../utils/math.js';
import { lineCrossings, nearestOnLine } from './geom.js';

// a major river: its class, or 6 and more wide (there a road gets a bridge, over anything smaller a ford)
export const isMajor = (R, i = 0) => R.cls === 'major' || (R.line[clamp(i, 0, R.line.length - 1)]?.w ?? 0) >= 6;
// the rivers between a and b: those the straight way crosses an odd number of times → [{ river, x, z, ib }]
export function riversBetween(rivers, a, b, majorOnly = false) {
  const out = []; for (const R of rivers) { const c = lineCrossings([a, b], R.line); if (c.length % 2 && (!majorOnly || isMajor(R, c[0].ib))) out.push({ river: R, x: c[0].x, z: c[0].z, ib: c[0].ib }); }
  return out;
}
// a crossing's two ends: where a road reaches it
export const crossingEnds = c => c.ends || [{ x: c.cx + c.ax * c.hl, z: c.cz + c.az * c.hl }, { x: c.cx - c.ax * c.hl, z: c.cz - c.az * c.hl }];
// a point in the crossing's own zone (its deck, or a ford's shallows)
export function inCrossing(c, x, z, pad = 0) {
  const dx = x - c.cx, dz = z - c.cz; if (c.type === 'ford') return Math.abs(dx * c.ax + dz * c.az) < c.hl + pad && Math.abs(-dx * c.az + dz * c.ax) < 9 + pad;
  return Math.abs(dx * c.ax + dz * c.az) < c.hl + pad && Math.abs(-dx * c.az + dz * c.ax) < (c.deckHalf ?? 1.25) + pad;
}

// How far (x, z) is from a ford's shallows: from its middle, or, for a ford as wide as its river (wide: half the way across, a village's
// on both banks), from the line across the river. The bed, its colour and the water's lightness fade by it.
export function fordDist(c, x, z) {
  const dx = x - c.cx, dz = z - c.cz; if (!c.wide) return Math.hypot(dx, dz);
  return Math.hypot(Math.max(0, Math.abs(dx * c.ax + dz * c.az) - c.wide), -dx * c.az + dz * c.ax);
}

// The firm ground beyond the water along at(s) from s0 on: the first s where it is dry, K.dry over the water, for the next 3 units, also K.side to both
// sides, and climbs no steeper than K.grade. G: { h, wl, stop(x, z): a lake, the world's edge, a building }. → s or null
export function landing(at, s0, G, K) {
  const e = at(s0 + 1), o = at(s0), nx = -(e.z - o.z), nz = e.x - o.x;
  const firm = s => { const p = at(s); return [0, 1, -1].every(l => { const x = p.x + nx * l * K.side, z = p.z + nz * l * K.side; return G.h(x, z) > G.wl(x, z) + K.dry; }); }, y = s => { const p = at(s); return G.h(p.x, p.z); };
  for (let s = s0; s <= s0 + K.reach; s += .5) { const p = at(s); if (G.stop(p.x, p.z)) return null;
    if ([0, 1, 2, 3].every(q => firm(s + q)) && !G.stop(at(s + 3).x, at(s + 3).z) && Math.abs(y(s + 2) - y(s)) <= K.grade * 2 && Math.abs(y(s + 4) - y(s + 2)) <= K.grade * 2) return s; }
  return null;
}

// a bridge from a to b (its deck's ends) over river R; w0, w1: where the water lies, measured from a
export function layBridge({ id, type, river, a, b, w0, w1, deckHalf, depth = 1.4, ...more }) {
  const L = Math.hypot(a.x - b.x, a.z - b.z), ax = (a.x - b.x) / L, az = (a.z - b.z) / L, wm = (w0 + w1) / 2, q = nearestOnLine(river.line, a.x - ax * wm, a.z - az * wm), p = river.line[q.seg], p1 = river.line[q.seg + 1];
  return { id, type, laid: true, river, cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, ax, az, tx: q.tx, tz: q.tz, hw: lerp(p.w, p1.w, q.t) / 2, hl: L / 2, deckHalf, off: L / 2 - wm, span: (w1 - w0) / 2,
    depth: p.d != null ? lerp(p.d, p1.d, q.t) : depth, level: river.level ? lerp(river.level[q.seg], river.level[q.seg + 1], q.t) : 0, ends: [a, b], ...more };
}

// The bridge square over river R at the point of its line nearest (x, z), from firm ground to firm ground → a crossing or null
export function bridgeAcross(R, x, z, G, K, { id, type = 'bridge', deckHalf }) {
  const q = nearestOnLine(R.line, x, z), hw = lerp(R.line[q.seg].w, R.line[q.seg + 1].w, q.t) / 2, nx = -q.tz, nz = q.tx, at = d => s => ({ x: q.x + nx * d * s, z: q.z + nz * d * s });
  const s1 = landing(at(1), hw, G, K), s2 = landing(at(-1), hw, G, K); if (s1 == null || s2 == null || s1 + s2 > K.length) return null;
  const wet = d => { let s = hw; const p = at(d); while (s < hw + K.reach && G.h(p(s).x, p(s).z) < G.wl(p(s).x, p(s).z)) s += .25; return s; }, w1 = wet(1), w2 = wet(-1);
  return layBridge({ id, type, river: R, a: at(1)(s1), b: at(-1)(s2), w0: s1 - w1, w1: s1 + w2, deckHalf });
}

// The bed of a ford laid after the ground was made: wider and shallower, its banks gentle (as computeElevation makes the layer set's fords)
export function stampFord(Wd, c, F) {
  const { TH, TRD, TRH, WLV, VNX, VNZ, vx, vz } = Wd;
  for (let j = 0; j < VNZ; j++) { const z = vz(j); if (Math.abs(z - c.cz) > 10 + (c.wide || 0)) continue; for (let i = 0; i < VNX; i++) { const x = vx(i), fk = 1 - smooth(4, 9, fordDist(c, x, z)); if (fk <= 0) continue;
    const k = j * VNX + i, hw = (TRH[k] || c.hw) + F.widen, rd = TRD[k], bank = Math.max(TH[k], WLV[k] + .25); TH[k] = lerp(TH[k], lerp(WLV[k] - F.depth, bank, smooth(hw - 1.6, hw + 2.2 + F.bankWiden, rd)), fk); } }
}

// Puts laid crossings among the world's: one with the id of a crossing of the layer set takes its place
export function addCrossings(water, list) {
  for (const c of list) { const i = water.crossings.findIndex(q => q.id === c.id); if (i >= 0) water.crossings[i] = c; else water.crossings.push(c); }
}

/* ---------- the crossings as the walk grid and the builders take them ---------- */
// A crossing as a straight line across the river; its `near` end faces the nearest settlement (settled: [{ x, z }]).
export function makeCrossing(c, settled = []) {
  let ax = c.ax, az = c.az; const hl = c.hl;
  // a bridge laid between two points: its near end is the first of them (a gate's); its deck, where the water lies under it, the gate's floor
  if (c.laid) return { id: c.id, type: c.type, laid: true, cx: c.cx, cz: c.cz, ax, az, hl, tx: c.tx, tz: c.tz, level: c.level, depth: c.depth, hw: c.hw, deckHalf: c.deckHalf, off: c.off, span: c.span, yNear: c.yNear, gate: c.gate, near: c.ends[0], far: c.ends[1] };
  let S = null, bd = Infinity; for (const s of settled) { const d = Math.hypot(s.x - c.cx, s.z - c.cz); if (d < bd) { bd = d; S = s; } }
  if (S && Math.hypot(c.cx + ax * hl - S.x, c.cz + az * hl - S.z) > Math.hypot(c.cx - ax * hl - S.x, c.cz - az * hl - S.z)) { ax = -ax; az = -az; }
  return { id: c.id, type: c.type, ...(c.wide ? { wide: c.wide } : {}), cx: c.cx, cz: c.cz, ax, az, hl, tx: c.tx, tz: c.tz, level: c.level, depth: c.depth, hw: c.hw,
           near: { x: c.cx + ax * hl, z: c.cz + az * hl }, far: { x: c.cx - ax * hl, z: c.cz - az * hl } };   // (tx,tz) = downstream
}
export const isBridge = c => c.type === 'bridge' || c.type === 'stoneBridge';   // wooden or stone: a deck to walk on
// all crossings on a river → { list, bridges (hw: half the deck), fords, zone (a ford's half-width along the river) }; K: CONFIG.layout
export function crossingLists(crossings, settled, K) {
  const list = crossings.filter(c => c.river).map(c => makeCrossing(c, settled)), bridges = list.filter(isBridge), fords = list.filter(c => !isBridge(c));
  for (const B of bridges) B.hw = B.deckHalf ?? (B.type === 'stoneBridge' ? K.stoneBridge : K.bridge).halfWidth;
  return { list, bridges, fords, zone: K.ford.zone };
}
// a point in a bridge's frame: [along the bridge (across the river), across the deck]
export function bridgeLocal(B, x, z) { const dx = x - B.cx, dz = z - B.cz; return [dx * B.ax + dz * B.az, -dx * B.az + dz * B.ax]; }
export const bridgeAtIn = (bridges, x, z) => { for (const B of bridges) { const [lx, lz] = bridgeLocal(B, x, z); if (Math.abs(lx) <= B.hl + .3 && Math.abs(lz) <= B.hw) return B; } return null; };
export const fordAtIn = (fords, x, z, zone) => { for (const F of fords) { const dx = x - F.cx, dz = z - F.cz; if (Math.abs(dx * F.ax + dz * F.az) <= F.hl && Math.abs(dx * F.tx + dz * F.tz) <= zone + 1) return F; } return null; };
