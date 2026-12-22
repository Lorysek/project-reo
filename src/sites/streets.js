// The street network of a town (params.urbanCore, and the ways to the stone bridge of a town on both banks; ARCHITECTURE-WORLD.md
// §9.2, DESIGN.md §8.0.3): ways (polylines that bow and wander, each with its own varying width) that share their points where they
// meet, a market square (an irregular polygon the ways lead into) and small squares at junctions. main: the gates' streets to the
// market (over the bridge from the other bank); then the court's; then side streets branch off them, never a grid: each leaves at
// roughly a right angle, wanders, and ends in the next street it meets, at the wall's lane or as a blind alley.
//   way: { kind: 'main' | 'gate' | 'bridge' | 'court' | 'side', pts: [{ x, z }], hw: [half-width at each point] }
// Pure: no three.js, no CONFIG.
import { clamp, smooth } from '../utils/math.js';
import { rectSegGap, segDist } from './place.js';

const TAU = Math.PI * 2, CELL = 8;

export function makeNet() {
  const ways = [], squares = [], net = { ways, squares, market: null, segs: [] };
  let grid = null;
  const cells = (x0, x1, z0, z1, fn) => { for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) fn(i * 73856093 ^ j * 19349663); };
  net.add = way => { ways.push(way); grid = null; way.id = ways.length - 1;
    for (let i = 0; i + 1 < way.pts.length; i++) net.segs.push({ a: way.pts[i], b: way.pts[i + 1], hw: Math.max(way.hw[i], way.hw[i + 1]), h0: way.hw[i], h1: way.hw[i + 1], way });
    return way; };
  const REACH = 9;   // the network's grid: every segment within REACH of a cell
  const near = (x, z) => { if (!grid) { grid = new Map(); for (const s of net.segs) cells(Math.min(s.a.x, s.b.x) - REACH, Math.max(s.a.x, s.b.x) + REACH, Math.min(s.a.z, s.b.z) - REACH, Math.max(s.a.z, s.b.z) + REACH, k => { const L = grid.get(k); if (L) L.push(s); else grid.set(k, [s]); }); }
    return grid.get(Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663) || []; };
  // the distance from a point to the nearest street's edge (− on the street), the squares and the market with them (within ~7 units)
  net.edge = (x, z, squaresToo = true) => { let d = 99;
    for (const s of near(x, z)) { const sx = s.b.x - s.a.x, sz = s.b.z - s.a.z, t = clamp(((x - s.a.x) * sx + (z - s.a.z) * sz) / (sx * sx + sz * sz || 1e-9), 0, 1); d = Math.min(d, Math.hypot(x - s.a.x - sx * t, z - s.a.z - sz * t) - (s.h0 + (s.h1 - s.h0) * t)); }
    if (squaresToo) { for (const q of squares) d = Math.min(d, Math.hypot(x - q.x, z - q.z) - q.r); if (net.market) d = Math.min(d, net.market.dist(x, z)); }
    return d; };
  // the gap between a rectangle and the nearest street's edge (≤ 0: it stands on one); squares, market: too unless told not
  net.gap = (r, squaresToo = true) => { const R = Math.hypot(r.w, r.d) / 2; let g = 99;
    for (const s of net.segs) { const mx = (s.a.x + s.b.x) / 2, mz = (s.a.z + s.b.z) / 2, reach = R + s.hw + 3 + Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z) / 2; if (Math.abs(mx - r.x) > reach || Math.abs(mz - r.z) > reach) continue;
      g = Math.min(g, rectSegGap(r, s.a, s.b) - s.hw); }
    if (squaresToo) { for (const q of squares) g = Math.min(g, rectSegGap(r, q, q) - q.r);
      if (net.market) { const M = net.market; if (Math.hypot(r.x - M.x, r.z - M.z) < R + M.reach + 3) { if (M.dist(r.x, r.z) < 0) return -1; let m = 99; for (let i = 0; i < M.poly.length; i++) m = Math.min(m, rectSegGap(r, M.poly[i], M.poly[(i + 1) % M.poly.length])); g = Math.min(g, m); } } }
    return g; };
  // the nearest point of the network to (x, z): { d, p (a way's own point), way, i }; ok(way, i) may leave some out
  net.nearest = (x, z, ok = null) => { let best = null; for (const w of ways) for (let i = 0; i < w.pts.length; i++) { if (ok && !ok(w, i)) continue; const p = w.pts[i], d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, p, way: w, i }; } return best; };
  // the shortest way along the streets between two of the network's points → [points] or null
  net.route = (from, to) => { const link = new Map(), put = (a, b) => { let L = link.get(a); if (!L) link.set(a, L = []); L.push(b); };
    for (const s of net.segs) { put(s.a, s.b); put(s.b, s.a); }
    if (from === to) return [from]; if (!link.has(from) || !link.has(to)) return null;
    const D = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
    while (open.size) { let u = null, du = Infinity; for (const p of open) if (D.get(p) < du) { du = D.get(p); u = p; } open.delete(u);
      if (u === to) { const out = []; for (let p = to; p; p = prev.get(p)) out.push(p); return out.reverse(); }
      for (const v of link.get(u)) { const d = du + Math.hypot(v.x - u.x, v.z - u.z); if (d < (D.get(v) ?? Infinity)) { D.set(v, d); prev.set(v, u); open.add(v); } } }
    return null; };
  return net;
}

// an irregular square: `sides` corners round (x, z), its mean radius r; dist(x, z): the distance to its edge (− inside)
export function makeSquare(x, z, r, sides, vary, g) {
  const a0 = g.rr(0, TAU), poly = Array.from({ length: sides }, (_, i) => { const a = a0 + (i + g.rr(-.16, .16)) / sides * TAU, q = r * g.rr(vary[0], vary[1]); return { x: x + Math.cos(a) * q, z: z + Math.sin(a) * q }; });
  const dist = (px, pz) => { let d = 1e9, inside = false;
    for (let i = 0, j = sides - 1; i < sides; j = i++) { const a = poly[i], b = poly[j]; d = Math.min(d, segDist(px, pz, a, b)); if ((a.z > pz) !== (b.z > pz) && px < (b.x - a.x) * (pz - a.z) / (b.z - a.z) + a.x) inside = !inside; }
    return inside ? -d : d; };
  return { x, z, r, poly, dist, reach: Math.max(...poly.map(p => Math.hypot(p.x - x, p.z - z))) };
}

// a street from a (leaving along da) to b (arriving along db; unit vectors): it bows by its end directions and wanders a little.
// keep(p): moves a point off what the street must not enter (the river's bank). Its ends are a and b themselves
export function curve(a, da, b, db, K, g, keep = null) {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(2, Math.ceil(L / 2)), k = L * K.bow, amp = Math.min(K.wander, L * .045), f = g.rr(.8, 1.5), ph = g.rr(0, TAU);
  const c1 = { x: a.x + da.x * k, z: a.z + da.z * k }, c2 = { x: b.x - db.x * k, z: b.z - db.z * k }, ux = (b.x - a.x) / (L || 1), uz = (b.z - a.z) / (L || 1), pts = [a];
  for (let i = 1; i < n; i++) { const t = i / n, s = 1 - t, w = amp * Math.sin(Math.PI * t) * Math.sin(TAU * f * t + ph), A = s * s * s, B = 3 * s * s * t, D = 3 * s * t * t, E = t * t * t;
    const p = { x: A * a.x + B * c1.x + D * c2.x + E * b.x - uz * w, z: A * a.z + B * c1.z + D * c2.z + E * b.z + ux * w }; pts.push(keep ? keep(p) : p); }
  pts.push(b); return pts;
}
// the half-widths along a street: hw × (1 ± vary), slowly changing
export function widths(pts, hw, vary, g) { const f = g.rr(.12, .22), ph = g.rr(0, TAU); let s = 0;
  return pts.map((p, i) => { if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z); return hw * (1 + vary * Math.sin(s * f + ph)); }); }

const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };

// The main streets. gates: [{ inner, dx, dz (outward) }]; market: makeSquare(…); hub(G): where a gate's street goes: null (the market)
// or the square at the bridge's far end { p, … }; K: K.urban.street
export function mainStreets(net, { gates, market, bridge, K, g, keep }) {
  const M = { x: market.x, z: market.z }; net.market = market; net.centre = M;
  if (bridge) {   // the market's bank: from the market to the bridge; the bridge; the other bank's square behind it
    const [A, B] = bridge.ends, dir = unit(B.x - A.x, B.z - A.z), aM = unit(A.x - M.x, A.z - M.z);   // A: the market's side
    const p0 = curve(M, aM, A, dir, K, g, null); net.add({ kind: 'main', pts: p0, hw: widths(p0, K.main, K.vary * .5, g) });
    net.add({ kind: 'bridge', pts: [A, B], hw: [bridge.hw, bridge.hw] });
    const Q = bridge.square, p1 = [B, Q]; net.add({ kind: 'main', pts: p1, hw: [K.main, K.main] }); net.squares.push({ ...Q, r: bridge.squareR }); net.far = Q; }
  gates.forEach((G, i) => { const to = bridge && G.bank !== bridge.bank ? net.far : M, a = G.inner, da = unit(-G.dx, -G.dz), L = Math.hypot(to.x - a.x, to.z - a.z), db = unit(to.x - a.x + g.rr(-.3, .3) * L, to.z - a.z + g.rr(-.3, .3) * L);
    const pts = curve(a, da, to, db, K, g, keep); net.add({ kind: i < 2 ? 'main' : 'gate', gate: i, pts, hw: widths(pts, i < 2 ? K.main : K.gate, K.vary, g) }); });
}

// a street from p (leaving along d) to the nearest point of the network
export function joinStreet(net, p, d, { K, g, kind = 'court', hw = K.court, keep, ok = null }) {
  const N = net.nearest(p.x + d.x * 3, p.z + d.z * 3, (w, i) => w.kind !== 'bridge' && (!ok || ok(w.pts[i]))); if (!N) return null;
  const to = net.market && net.market.dist(N.p.x, N.p.z) < 1 ? net.centre : N.p, pts = curve(p, d, to, unit(to.x - p.x, to.z - p.z), K, g, keep);
  return net.add({ kind, pts, hw: widths(pts, hw, K.vary, g) });
}

// The side streets: from the streets so far, then from those (K.depth rounds). stop(x, z, hw): true where no street may run (the
// wall's foot, the court, the river's bank, a landmark); reach(x, z) → 0 centre … 1 wall
// fill(g): a random point inside the town where a street might be missing, or null
export function sideStreets(net, { K, g, stop, reach, fill }) {
  let parents = net.ways.filter(w => w.kind !== 'bridge'); const step = 2;
  for (let round = 0; round < K.depth; round++) { const made = [];
    for (const W of parents) for (const side of g.rand() < .5 ? [1, -1] : [-1, 1]) {
      let s = 0, next = g.rr(K.every[0], K.every[1]) * g.rr(.35, 1);
      for (let i = 1; i < W.pts.length - 2; i++) { s += Math.hypot(W.pts[i].x - W.pts[i - 1].x, W.pts[i].z - W.pts[i - 1].z); if (s < next) continue;
        const p = W.pts[i]; if (reach(p.x, p.z) > K.reach || net.market.dist(p.x, p.z) < 4) continue;
        const T = unit(W.pts[i + 1].x - W.pts[i - 1].x, W.pts[i + 1].z - W.pts[i - 1].z), w = grow(W, p, Math.atan2(T.x * side, -T.z * side) + g.rr(-.3, .3));
        if (w) { made.push(w); s = 0; next = g.rr(K.every[0], K.every[1]); } else next = s + 2.5; } }
    parents = made; }
  function grow(parent, p0, a0, len0 = 0) {   // march from p0 along a0, turning slowly, until something stops it or it meets a street
    const hw = K.side * g.rr(.8, 1.1), max = len0 || g.rr(K.length[0], K.length[1]), pts = [p0]; let a = a0, turn = 0, len = 0, end = null, x = p0.x, z = p0.z;
    while (len < max) { turn = clamp(turn + g.rr(-1, 1) * K.turn * .7, -K.turn * step, K.turn * step); a += turn; x += Math.cos(a) * step; z += Math.sin(a) * step; len += step;
      if (stop(x, z, hw)) break;
      if (len > 5) { const N = net.nearest(x, z, (w, i) => w.kind !== 'bridge' && (w !== parent || Math.hypot(w.pts[i].x - p0.x, w.pts[i].z - p0.z) > 12)); if (N && N.d < hw + N.way.hw[N.i] + 2.6) { end = net.market.dist(N.p.x, N.p.z) < 0 ? null : N.p; break; } if (net.market.dist(x, z) < hw + 1) break; }
      pts.push({ x, z }); }
    if (end) { if (pts.length > 2 && Math.hypot(pts.at(-1).x - end.x, pts.at(-1).z - end.z) < 1.2) pts.pop(); pts.push(end); }
    let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    if (L < K.minLength || pts.length < 4) return null;
    // room for a house on each side between it and the other streets, except where it leaves and arrives
    for (let i = 2; i < pts.length - (end ? 2 : 0); i++) { const q = pts[i], d0 = Math.hypot(q.x - p0.x, q.z - p0.z), d1 = end ? Math.hypot(q.x - end.x, q.z - end.z) : 99; let bad = false;
      net.nearest(q.x, q.z, (w, k) => { if (w.kind === 'bridge') return false; const d = Math.hypot(w.pts[k].x - q.x, w.pts[k].z - q.z); if (d < Math.min(K.apart, d0 * .8, d1 * .8)) bad = true; return false; });
      if (bad) return null; }
    return net.add({ kind: 'side', pts, hw: widths(pts, hw, K.vary, g) });
  }
  // the ground no street reaches yet: a street from the nearest one out to its middle, and on until something stops it
  if (K.fill) { const pts = []; for (let i = 0; i < 900; i++) { const q = fill(g); if (q) pts.push(q); }
    for (let k = 0; k < K.fill.count; k++) { let best = null;
      for (const q of pts) { if (q.done) continue; const N = net.nearest(q.x, q.z, w => w.kind !== 'bridge'), d = Math.min(N.d, net.market.dist(q.x, q.z) + 4); if (d > K.fill.from && (!best || d > best.d)) best = { d, q, N }; }
      if (!best) break; best.q.done = true; let W = null;
      // from the nearest points of the network that lie in its sight
      const from = []; net.nearest(best.q.x, best.q.z, (w, i) => { if (w.kind !== 'bridge' && i > 0 && i < w.pts.length - (w.kind === 'side' ? 0 : 1) && net.market.dist(w.pts[i].x, w.pts[i].z) > 3) from.push({ w, p: w.pts[i], d: Math.hypot(w.pts[i].x - best.q.x, w.pts[i].z - best.q.z) }); return false; });
      from.sort((a, b) => a.d - b.d); for (let i = 0; i < from.length && i < 24 && !W; i += 3) W = grow(from[i].w, from[i].p, Math.atan2(best.q.z - from[i].p.z, best.q.x - from[i].p.x) + g.rr(-.12, .12), from[i].d + g.rr(4, 14));
      if (!W) for (const q of pts) if (Math.hypot(q.x - best.q.x, q.z - best.q.z) < 5) q.done = true; } }
  // small squares where streets meet: the busiest junctions away from the market
  const deg = new Map(); for (const s of net.segs) for (const p of [s.a, s.b]) deg.set(p, (deg.get(p) || 0) + 1);
  const js = [...deg].filter(([p, n]) => n >= 3 && net.market.dist(p.x, p.z) > 13 && reach(p.x, p.z) < .72).map(([p, n]) => ({ p, n: n + g.rand() })).sort((a, b) => b.n - a.n);
  let made = 0; for (const { p } of js) { if (made >= K.squares) break; if (net.squares.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 22)) continue; net.squares.push({ x: p.x, z: p.z, r: g.rr(K.squareR[0], K.squareR[1]) }); made++; }
}

// how much a point lies on a street (1: well on it, 0: off it): for the ground's colour
export const onStreet = (net, x, z) => 1 - smooth(-.5, .7, net.edge(x, z));
