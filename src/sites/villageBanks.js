// A village on both banks of a river (params.riverMode: "bothBanks"; ARCHITECTURE-WORLD.md §9.2, DESIGN.md §8.0.11). The site moves to its
// river; the banks are joined by a ford, never by a bridge (worldgen/water.js siteCrossings lays it, as wide as the river). Each bank is
// planned on its own, round a hub at the top of its way down to the ford: its own ground (bothBanks.js bankTerraces), lanes, ways out
// and share of the houses; the hub of one of them is the green with the well and the fire pit. What the planner (village.js) needs of that:
// - the lanes: from the ford's edge up to the hub (cut into the bank, no steeper than `grade`: a hollow way), from the hub to the bank's
//   gates or road ends, and along the river to both sides;
// - lower(x, z, v): the ground v with that cutting in it, never below the water + `foot`;
// - spot(b, …): places beside a bank's lanes; anchor(): a road's way through the village, over the ford.
// Pure: no three.js, no CONFIG.
import { smooth } from '../utils/math.js';
import { riversBetween } from '../worldgen/crossings.js';
import { angDist } from './ring.js';
import { segDist } from './place.js';

const TAU = Math.PI * 2, BANKS = [1, -1];

// the radius that gives a village of radius R0 the same land with the river running through it (its bed, and `house` clear of it on both sides),
// and room for the hubs at the top of the ways down. natural: probe.h, before any stamp
export function bankRadius(probe, river, R0, KB) {
  const w = river.crossing.hl - 3.5 + KB.house, R = (4 * w + Math.sqrt(16 * w * w + 4 * Math.PI * Math.PI * R0 * R0)) / TAU, F = fordFrame(river, KB);
  return Math.max(R, ...BANKS.map(b => { let h = 0; for (let s = 6; s <= 14; s++) { const p = F.at(b, s); h = Math.max(h, probe.h(p.x, p.z) - F.wl); } return F.edge + Math.max(KB.hub, Math.min(KB.maxCut, h / KB.grade) + 1) + KB.behind; }));
}

// the ford's own frame: at(b, s): on its axis, s from the water's edge up bank b; uv(x, z): [across the river (+ bank 1), along it]; rise(s): the way's height there
function fordFrame(river, KB) {
  const c = river.crossing, edge = c.hl - 3.5;   // hl: the bed with its widening + 3.5 of the banks (worldgen/water.js snapCrossing)
  return { edge, wl: c.level, at: (b, s) => ({ x: c.cx + c.ax * b * (edge + s), z: c.cz + c.az * b * (edge + s) }),
    uv: (x, z) => { const dx = x - c.cx, dz = z - c.cz; return [dx * c.ax + dz * c.az, dx * c.tx + dz * c.tz]; }, rise: s => c.level + KB.foot + KB.grade * Math.max(0, s - 1.5) };   // (the water's edge itself: about s = 1)
}

// S: the site at the ford; ring: without its gates; terrace: bankTerraces; n: the gates asked for (palisade); g: the site's 'gates' stream
export function planBanks({ S, K, KB, river, ring, terrace, palisade, n, g }) {
  const F = fordFrame(river, KB), R1 = river.crossing.river, { x: cx, z: cz } = S, notes = [], KR = K.ring, probe = S.probe;
  // the hubs: where the way up from the ford has reached the bank's own ground
  const hub = {}, top = {};
  for (const b of BANKS) { let s = 0; while (s < KB.maxCut) { const p = F.at(b, s); if (s > 3 && terrace.level(p.x, p.z) <= F.rise(s)) break; s += .5; } top[b] = s; hub[b] = F.at(b, Math.max(KB.hub, s + 1)); }
  // the green on the bank with more room (near a tie: the seed)
  const land = { 1: 0, '-1': 0 }; for (let k = 0; k < 400; k++) { const a = k * 2.39996, r = ring.R(a) * Math.sqrt((k + .5) / 400), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (river.clear(x, z) > KB.house && !probe.obstacle(x, z)) land[river.bank(x, z)]++; }
  const green = land[1] * (.92 + g.rand() * .16) >= land[-1] ? 1 : -1, C = hub[green];
  // which bank a point outside lies on: how often the straight way from the green crosses the river
  const bankOf = p => riversBetween([R1], C, p).length ? -green : green;

  /* the ways out: each road's on its own bank, on the side it comes from; none by the water */
  const dryWay = (a, b) => { for (let t = 0; t <= 1; t += .1) if (river.clear(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) < KB.lane) return false; return true; };
  const okAt = (a, b) => { const f = ring.frame(a), p = f.P; if (river.bank(p.x, p.z) !== b || river.clear(p.x, p.z) < KB.gate || ring.side(a).lake > .02) return false;
    for (const s of [2, 6, 10, 14]) { const q = f.at(s); if (river.clear(q.x, q.z) < KB.gate - 2 || river.bank(q.x, q.z) !== b || probe.obstacle(q.x, q.z)) return false; } return dryWay(hub[b], p); };
  const freeAt = (a, b, not = []) => { for (let k = 0; k < 180; k++) for (const s of [1, -1]) { const q = a + s * k * TAU / 360; if (okAt(q, b) && !not.some(o => angDist(o, q) < KB.minGap * Math.PI / 180)) return q; } return null; };
  const inland = b => Math.atan2(hub[b].z - cz, hub[b].x - cx), exits = [], add = (a, b, road, i) => { const e = { a: Math.atan2(Math.sin(a), Math.cos(a)), bank: b, road }; if (i != null) exits[i] = e; else exits.push(e); };
  const roads = S.roads.map(r => ({ ...r, b: r.p ? bankOf(r.p) : null, a: r.p ? Math.atan2(r.p.z - cz, r.p.x - cx) : r.a })), pin = S.params?.gateAt, near = (a, b) => exits.some(e => e && e.bank === b && angDist(e.a, a) < KB.minGap * Math.PI / 180);
  if (Array.isArray(pin) && pin.length) for (const d of pin.slice(0, 4)) { const a = d * Math.PI / 180, q = ring.point(a), b = river.bank(q.x, q.z); add(freeAt(a, b) ?? inland(b), b, false); }
  for (const r of roads.filter(q => q.gate != null).sort((p, q) => p.gate - q.gate)) if (!exits[r.gate]) add(freeAt(r.a, r.b, exits.filter(Boolean).map(e => e.a)) ?? inland(r.b), r.b, true, r.gate);   // the gates roads name
  for (let i = 0; i < exits.length; i++) if (!exits[i]) add(freeAt(g.rr(0, TAU), green, exits.filter(Boolean).map(e => e.a)) ?? inland(green), green, false, i);
  for (const r of roads) { if (r.gate != null) continue; const a = freeAt(r.a, r.b) ?? inland(r.b); if (!near(a, r.b)) add(a, r.b, true); }
  if (palisade) {   // a gate on each bank at least, then as many as asked for
    for (const b of BANKS) if (!exits.some(e => e.bank === b) && (exits.length < n || exits.every(e => e.road))) add(freeAt(inland(b) + g.rr(-.3, .3), b) ?? inland(b), b, false);
    for (let t = 0; t < 40 && exits.length < n; t++) { const a = g.rr(0, TAU), q = ring.point(a), b = river.bank(q.x, q.z), v = freeAt(a, b, exits.map(e => e.a)); if (v != null) add(v, b, false); }
    if (exits.length > n) notes.push(`${exits.length} gates instead of ${n}: each bank has its own ways out`); }

  /* the lanes: { pts, hw, bank, kind: 'ford' | 'gate' | 'side' | 'court' } */
  const lanes = [];
  for (const b of BANKS) lanes.push({ kind: 'ford', bank: b, hw: KB.laneHalf.main, pts: [F.at(b, 1), hub[b]] });
  const way = e => { const f = ring.frame(e.a); return palisade ? [f.at(KR.innerReach), f.at(KR.outerReach)] : [f.at(-2), f.at(2)]; };
  exits.forEach(e => { [e.inner, e.outer] = way(e); lanes.push({ kind: 'gate', bank: e.bank, hw: KB.laneHalf.main, pts: [hub[e.bank], e.inner, e.outer] }); });
  const inside = p => ring.s(p.x, p.z) < (palisade ? KR.innerReach - 1 : -1) && !probe.obstacle(p.x, p.z);
  const run = (b, dx, dz, keep) => { const pts = [hub[b]]; for (let i = 0; i < 40; i++) { const o = pts.at(-1); let p = { x: o.x + dx * 3, z: o.z + dz * 3 }; if (keep) p = river.keep(p, KB.sideLane); if (!inside(p) || river.clear(p.x, p.z) < KB.lane || river.bank(p.x, p.z) !== b) break; pts.push(p); } return pts; };
  for (const b of BANKS) { const { tx, tz, ax, az } = river.crossing, mine = lanes.filter(l => l.bank === b && l.kind === 'gate').map(l => Math.atan2(l.pts[1].z - hub[b].z, l.pts[1].x - hub[b].x)), clearOf = (dx, dz) => mine.every(a => angDist(a, Math.atan2(dz, dx)) > .45);
    for (const s of [1, -1]) { if (!clearOf(tx * s, tz * s)) continue; const pts = run(b, tx * s, tz * s, true); if (pts.length > 2) lanes.push({ kind: 'side', bank: b, hw: KB.laneHalf.side, pts }); }
    if (clearOf(ax * b, az * b) && !mine.length) { const pts = run(b, ax * b, az * b, false); if (pts.length > 2) lanes.push({ kind: 'side', bank: b, hw: KB.laneHalf.side, pts }); } }
  const segs = l => l.pts.slice(1).map((p, i) => [l.pts[i], p]), each = fn => { for (const l of lanes) for (const [p, q] of segs(l)) fn(p, q, l); };

  /* the cutting of the way down: v is the ground there without it */
  const lower = (x, z, v) => {
    const [u, l] = F.uv(x, z), b = u >= 0 ? 1 : -1, s = Math.abs(u) - F.edge, end = Math.max(KB.hub, top[b] + 1); if (s < -3 || s > end + 5) return v;
    const d = v - F.rise(s); if (d <= 0) return v; const side = 1.5 * d / KB.side;   // a smoothstep's steepest part is 1.5× its mean
    return v - d * (1 - smooth(KB.approach, KB.approach + side, Math.abs(l))) * smooth(-3, -1, s) * (1 - smooth(end, end + 5, s)); };

  // a place for a w × d rectangle beside a lane of bank b, facing it; wide (0…1): how far from it (a second row)
  const spot = (b, w, d, r, wide) => {
    const mine = lanes.filter(l => l.bank === b && l.kind !== 'court'), L = mine.map(l => segs(l).reduce((s, [p, q]) => s + Math.hypot(q.x - p.x, q.z - p.z), 0)); let t = r.rand() * L.reduce((s, v) => s + v, 0), i = 0; while (i < mine.length - 1 && t > L[i]) t -= L[i++];
    for (const [p, q] of segs(mine[i])) { const l = Math.hypot(q.x - p.x, q.z - p.z); if (t > l) { t -= l; continue; }
      const side = r.rand() < .5 ? 1 : -1, off = K.gateLane + d / 2 + .3 + r.rr(0, 1.5 + 12 * wide), nx = -(q.z - p.z) / l * side, nz = (q.x - p.x) / l * side, o = { x: p.x + (q.x - p.x) * t / l, z: p.z + (q.z - p.z) * t / l };
      return { x: o.x + nx * off, z: o.z + nz * off, ry: Math.atan2(-nx, -nz) }; }
    return { ...mine[i].pts.at(-1), ry: 0 }; };

  /* a road's way: { p: a point, cross: straight on to the next } (worldgen/roads.js); in by the way out nearest it on its own bank, by the lanes, over the ford */
  const exitFor = p => { const b = bankOf(p), a = Math.atan2(p.z - cz, p.x - cx), best = list => list.reduce((m, e) => !m || angDist(e.a, a) < angDist(m.a, a) ? e : m, null); return best(exits.filter(e => e.bank === b)) || best(exits); };
  const E = b => river.ends[b], through = (b0, b1) => b0 === b1 ? [{ p: hub[b0] }] : [{ p: hub[b0] }, { p: E(b0), crossing: river.crossing }, { p: E(b1) }, { p: hub[b1] }];
  const anchor = (name, inside, { prevP = null, nextP = null, own = false, nextOwn = null } = {}, court = null) => {
    const at = own && prevP ? river.bank(prevP.x, prevP.z) : null, tok = /\/gate-([a-h])$/.exec(nextOwn || ''), to = tok && exits[tok[1].charCodeAt(0) - 97]; let out;
    const from = at == null && prevP ? exitFor(prevP) : null, into = from ? [{ p: from.outer }, { p: from.inner }] : at != null ? [{ p: prevP, cont: true }] : [];
    if (name === '' || name === 'market') { const X = nextP ? exitFor(nextP) : to, b0 = at ?? from?.bank ?? (X ? -X.bank : green), b1 = X ? X.bank : from || at != null ? -b0 : green;   // a road that ends here leads on over the ford to the other hub
      out = [...into, ...through(b0, b1), ...(nextP ? [{ p: X.inner }, { p: X.outer }] : [])]; }
    else if (name === 'court') { if (!court) return null; const b1 = river.bank(court.x, court.z); out = [...into, ...(into.length ? through(at ?? from.bank, b1) : []), { p: court }]; }
    else { const m = /^gate-([a-h])$/.exec(name), X = m && (exits[m[1].charCodeAt(0) - 97] || (palisade ? null : exits[0])); if (!X) return null;
      out = inside ? [...(at != null ? [...into, ...through(at, X.bank)] : []), { p: X.inner }, { p: X.outer }] : [{ p: X.outer }, { p: X.inner }]; }
    out = out.filter((q, i) => !i || Math.hypot(q.p.x - out[i - 1].p.x, q.p.z - out[i - 1].p.z) > .05);
    return out.map((q, i) => i + 1 < out.length ? { ...q, cross: true } : { p: q.p, ...(q.cont ? { cont: true } : {}) }); };

  const laneDist = (x, z) => { let d = 99, hw = 0; each((p, q, l) => { const e = segDist(x, z, p, q); if (e - l.hw < d - hw) { d = e; hw = l.hw; } }); return d - hw; };   // from the nearest lane's edge
  // onWay: on a lane, in the ford or before it (nothing may stand there: world/settlements.js)
  return { green, C, hub, top, exits, lanes, notes, lower, spot, anchor, bankOf, ford: river.crossing, F, each, laneDist,
    onWay: (x, z) => { const [u, l] = F.uv(x, z); return (Math.abs(l) < 6 && Math.abs(u) < F.edge + 6) || laneDist(x, z) < .8; } };
}

// how many of n houses the green's bank gets and the least the other one has: a third of them, two in any village of four and more
export const bankLeast = n => n < 2 ? 0 : n < 4 ? 1 : Math.max(2, Math.ceil(n / 3));
