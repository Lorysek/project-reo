// The plan of a town built along streets (sites/town.js calls these): startNet lays the market and the main streets before the
// court is placed; dressMarket puts the well, the fire pit and the stalls on the square; finishNet adds the side streets. Used by
// towns with params.urbanCore and by every town on both banks (whose ways lead over the bridge). Pure: no three.js, no CONFIG.
import { angDist } from './ring.js';
import { facingTo, inRect, rectSegGap, rectsOverlap } from './place.js';
import { joinStreet, mainStreets, makeNet, makeSquare, sideStreets } from './streets.js';
import { streamOf } from './village.js';

const TAU = Math.PI * 2;

export function startNet(S, K, { cx, cz, gates, river, r: r0, meanR }) {
  const KU = K.urban, r = r0 * KU.market.scale, KB = K.bothBanks, g = streamOf(S, 'streets'), net = makeNet(); let market, bridge = null;
  if (river) {   // the market by the bridge, on the bank with more gates
    for (const G of gates) G.bank = river.bank(G.inner.x, G.inner.z);
    const sum = gates.reduce((s, G) => s + G.bank, 0), b = sum > 0 ? 1 : sum < 0 ? -1 : g.rand() < .5 ? 1 : -1, E = river.ends[b], ax = river.axis.x * b, az = river.axis.z * b, side = g.rr(-5, 5); let t = r;
    const at = q => ({ x: E.x + ax * q - az * side, z: E.z + az * q + ax * side }); while (t < r + 20 && river.clear(at(t).x, at(t).z) < KB.market + r) t += .5;
    const p = at(t); market = makeSquare(p.x, p.z, r, g.int(...KU.market.sides), KU.market.vary, g);
    const F = river.ends[-b], q = KB.square + 2.6; bridge = { bank: b, ends: [E, F], hw: river.crossing.deckHalf ?? 1.7, squareR: KB.square, square: { x: F.x - ax * q, z: F.z - az * q } };
  } else { const a = g.rr(0, TAU), d = g.rr(0, meanR * .08); market = makeSquare(cx + Math.cos(a) * d, cz + Math.sin(a) * d, r, g.int(...KU.market.sides), KU.market.vary, g); }
  const keep = river ? p => river.keep(p, 6.5) : null;
  mainStreets(net, { gates, market, bridge, K: KU.street, g, keep });
  return Object.assign(net, { g, keep, KU, river, bridge });
}

// the court's street: from its gate to the nearest street of its own bank
export const courtStreet = (net, court) => joinStreet(net, court.gate, { x: Math.sin(court.ry), z: Math.cos(court.ry) }, { K: net.KU.street, g: net.g, keep: net.keep,
  ok: p => !court.fenceIn(p.x, p.z, 1) && (!net.river || net.river.bank(p.x, p.z) === net.river.bank(court.gate.x, court.gate.z)) });

// the square's furniture, between the ways that cross it: → { well, firePit, stalls }
// The stalls are `soft` (no level pad beside a street, their feet on the ground); natural: the town stands on its slope, the well has a pad
export function dressMarket(net, S, n, { taken, reserve, natural }) {
  const g = streamOf(S, 'square'), M = net.market, wayGap = r => { let d = 99; for (const s of net.segs) if (Math.hypot((s.a.x + s.b.x) / 2 - r.x, (s.a.z + s.b.z) / 2 - r.z) < 9) d = Math.min(d, rectSegGap(r, s.a, s.b)); return d; };
  // on a slope the streets keep room beside them where a level pad comes: it would hold back their own grading
  const graded = natural ? net.ways.filter(w => w.kind !== 'bridge') : [], padRoom = r => { let d = 99; for (const w of graded) for (let i = 0; i + 1 < w.pts.length; i++) d = Math.min(d, rectSegGap(r, w.pts[i], w.pts[i + 1]) - w.hw[i]); return d; };
  const clear = (r, m, gap) => wayGap(r) > m && (!r.pad || padRoom(r) > net.KU.market.padGap) && !taken.some(t => rectsOverlap(t, r, gap)) && reserve.every(q => !inRect(q.x, q.z, r, q.r)) && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => { const c = Math.cos(r.ry), s = Math.sin(r.ry), lx = a * r.w / 2, lz = b * r.d / 2; return M.dist(r.x + lx * c + lz * s, r.z - lx * s + lz * c) < -.25; });
  const spot = (w, d, m, gap, inset, pad = false, tries = 400) => { for (const k of [1, .6, .25]) for (let t = 0; t < tries; t++) { const a = g.rr(0, TAU), q = { x: M.x + Math.cos(a) * M.reach * g.rr(.2, 1), z: M.z + Math.sin(a) * M.reach * g.rr(.2, 1) }, r = { ...q, w, d, pad, ry: facingTo(q, M) };
    if (inset && (M.dist(q.x, q.z) > -inset[0] || M.dist(q.x, q.z) < -inset[1])) continue; if (clear(r, m * k, gap)) return r; } return null; };
  const put = r => { if (r) taken.push(r); return r; };
  const fire = put(spot(2.7, 2.7, 1.5, .8, null)), well = put(spot(2.6, 2.6, 1.4, .8, null, true)), stalls = [];
  for (let i = 0; i < n; i++) { const r = spot(g.rr(2.8, 3.2), g.rr(1.9, 2.05), 1.3, .7, [2.2, 4.6]); if (!r) break; stalls.push(put({ x: r.x, z: r.z, w: r.w, d: r.d, ry: r.ry, soft: true })); }
  return { well: well && { x: well.x, z: well.z }, firePit: fire && { x: fire.x, z: fire.z }, stalls };
}

export function finishNet(net, { ring, cx, cz, foot, court, taken }) {
  const reach = (x, z) => Math.hypot(x - cx, z - cz) / ring.R(Math.atan2(z - cz, x - cx));
  const stop = (x, z, hw) => ring.s(x, z) > foot - hw - 1 || (net.river && net.river.clear(x, z) < 6) || (court && court.fenceIn(x, z, hw + .8)) || taken.some(t => inRect(x, z, t, hw + .4));
  sideStreets(net, { K: net.KU.street, g: net.g, reach, stop, fill: g => { const a = g.rr(0, TAU), r = ring.R(a) * Math.sqrt(g.rand()), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; return stop(x, z, 6) || (net.river && net.river.clear(x, z) < 10) ? null : { x, z }; } });
}

// Which gate a road uses that comes from (or goes to) p: the shortest way to `to` through it (a gate on the river's other side of p
// costs a detour; so does a gate on its own bridge for a road of the town's bank, and a land gate for one from the far bank)
export function gateFor(net, gates, p, to, C) {
  let best = null; for (const G of gates) { const R = net.route(G.inner, to); if (!R) continue; let L = 0; for (let i = 1; i < R.length; i++) L += Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z);
    const far = net.river ? net.river.bank(p.x, p.z) !== G.bank ? 80 : 0 : net.farBank && net.farBank(p) !== !!G.span ? 200 : 0, turn = angDist(G.a, Math.atan2(p.z - C.z, p.x - C.x));
    const q = Math.hypot(p.x - G.outer.x, p.z - G.outer.z) + L * .5 + far + turn * 2; if (!best || q < best.q) best = { q, G, route: R }; }
  return best;
}
