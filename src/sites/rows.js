// The houses of a dense town (params.urbanCore; ARCHITECTURE-WORLD.md §9.2, DESIGN.md §8.0.3): rows along both sides of every street
// and round the market, each house facing its street. In the core the rows close up (narrow gaps, now and then a passage to the
// yards) and the houses are the two-storey `town` type; toward the wall the rows loosen into single-storey houses. Behind them small
// yards with a shed, a garden or a woodpile; in the loose edge workshops, gardens, storage pits and a few more houses, as in the
// looser towns. Every row house is `soft`: no level pad, it stands on the ground as it is on a stone footing, its floor at its door
// (so a row can climb a slope without gaps). Pure: no three.js, no CONFIG.
import { lerp } from '../utils/math.js';
import { facingTo, inRect, pickWeighted } from './place.js';

const TAU = Math.PI * 2;

// ctx: { net, KU (K.urban), K, g (stream), ring, cx, cz, core(x, z) → 1 centre … 0 edge, fits(rect, opts) → null | the reason it does
// not, taken, single(g) → a single-storey house's { type, w, d }, noWorkshops, area }
export function layRows({ net, KU, K, g, ring, cx, cz, core, fits, taken, single, noWorkshops, area }) {
  const houses = [], yards = [], sheds = [], gardens = [], woodpiles = [], pits = [], workshops = [], closers = [];
  const townHouse = v => { const V = v ? KU.town.find(q => q.v === v) : KU.town[+pickWeighted(g.rand, Object.fromEntries(KU.town.map((q, i) => [i, q.share])))];
    return { type: 'town', v: V.v, w: g.rr(...V.w), d: g.rr(...V.d), ground: g.rr(...V.ground), upper: g.rr(...V.upper), pitch: g.rr(...V.pitch), gable: g.rand() < V.gable, over: g.rr(...KU.overhang),
      frame: g.rand() < KU.logGround ? 'log' : 'timber', roof: g.rand() < KU.shingle ? 'shingle' : 'thatch', smoke: g.rand() < KU.smoke }; };
  const want = noWorkshops ? 0 : Math.max(2, Math.round(area * (1 - KU.edge.from ** 2) / KU.edge.workshops * g.rr(.9, 1.1))), workshop = i => ({ kind: 'workshop', w: g.rr(4.2, 4.6), d: g.rr(3.2, 3.4), forge: i % 2 === 0, a: Math.round(g.rr(0, 360)) });
  const make = c => c < .7 && workshops.length < want && g.rand() < KU.workshops ? workshop(workshops.length) : g.rand() < c ? townHouse() : { ...single(g), smoke: g.rand() < K.smoke };

  // a house that stands back still looks at its own street, not over another one's corner
  const ownStreet = (r, way) => { if (!way) return true; const e = r.d / 2 + .6, N = net.nearest(r.x + Math.sin(r.ry) * e, r.z + Math.cos(r.ry) * e, w => w.kind !== 'bridge'); return !N || N.way === way; };

  // one side of a street: pts (its centre line), hw (its half-widths), side ±1; the house stands on that side, its door to the street
  const row = (pts, hw, side, way) => {
    const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); const L = S.at(-1);
    const at = s => { let i = 0; while (i < pts.length - 2 && S[i + 1] < s) i++; const t = (s - S[i]) / (S[i + 1] - S[i] || 1); return { x: lerp(pts[i].x, pts[i + 1].x, t), z: lerp(pts[i].z, pts[i + 1].z, t), h: lerp(hw[i], hw[i + 1], t) }; };
    const rectAt = (H, s, back) => { const A = at(s), B = at(s + H.w), l = Math.hypot(B.x - A.x, B.z - A.z) || 1, ux = (B.x - A.x) / l, uz = (B.z - A.z) / l, nx = -uz * side, nz = ux * side; let off = 0;
      for (let q = 0; q <= 6; q++) { const p = at(s + H.w * q / 6); off = Math.max(off, (p.x - A.x) * nx + (p.z - A.z) * nz + p.h); }
      const r = off + back + H.d / 2, mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      return { ...H, x: mx + nx * r, z: mz + nz * r, ry: Math.atan2(-nx, -nz) }; };
    let s = g.rr(0, .8), H = null, c = 0, prev = null;
    while (s < L - 1.5) {
      const p = at(s); c = core(p.x, p.z); H ||= make(c);
      const back = lerp(g.rr(...KU.setback.edge), g.rr(...KU.setback.core), c), alts = [H]; if (c > .25) { if (H.type !== 'town' || H.v !== 'narrow') alts.push(townHouse('narrow')); alts.push({ ...alts.at(-1), d: 4.9 }); }
      let ok = null;
      for (const T of alts) { if (s + T.w > L + .6) continue;
        for (const more of [0, .8, 1.7, 2.6, KU.recede]) { const r = rectAt(T, s, back + more), why = fits(r, { soft: T.kind !== 'workshop', gap: lerp(KU.looseGap[0], KU.gap[0], c), street: .05 }); if (!why) { if (!more || ownStreet(r, way)) ok = r; break; } if (why !== 'street') break; }   // round a square it may stand back
        if (ok) break; }
      if (!ok) { s += .5; continue; }
      if (ok.kind === 'workshop') { workshops.push(Object.assign(ok, { row: true })); taken.push(ok); H = prev = null; s += ok.w + g.rr(...KU.looseGap); continue; }
      Object.assign(ok, { kind: 'house', soft: true, row: true, way: way?.id ?? null, core: c, a: Math.round(g.rr(0, 360)) }); houses.push(ok); taken.push(ok); H = null;
      // the gap to the row's last house: closed by a fence at the front (rows on a bend open at the front or crowd at the back)
      if (prev) { const lx = side > 0 ? 1 : -1, e = q => ({ x: q.x + Math.sin(q.ry) * (q.d / 2 - .25), z: q.z + Math.cos(q.ry) * (q.d / 2 - .25) }), along = (q, t) => ({ x: e(q).x + Math.cos(q.ry) * q.w / 2 * t, z: e(q).z - Math.sin(q.ry) * q.w / 2 * t });
        let best = null; for (const t of [lx, -lx]) { const a = along(prev, t), b = along(ok, -t), l = Math.hypot(a.x - b.x, a.z - b.z); if (!best || l < best.l) best = { a, b, l }; }
        const { a, b, l } = best; if (l > KU.closer.gap[0] && l < KU.closer.gap[1] && c > .35 && g.rand() < KU.closer.chance && [.1, .5, .9].every(t => net.edge(lerp(a.x, b.x, t), lerp(a.z, b.z, t)) > .12)
          && !taken.some(q => q !== prev && q !== ok && [.25, .5, .75].some(t => inRect(lerp(a.x, b.x, t), lerp(a.z, b.z, t), q)))) closers.push({ a, b, soft: true, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, w: l, d: .3, ry: Math.atan2(-(b.z - a.z), b.x - a.x) }); }
      prev = ok;
      s += ok.w + (g.rand() < KU.passage.chance ? g.rr(...KU.passage.w) : lerp(g.rr(...KU.looseGap), g.rr(...KU.gap), Math.min(1, c * 1.4)));
    }
  };
  const M = net.market; if (M) for (let i = 0; i < M.poly.length; i++) { const a = M.poly[i], b = M.poly[(i + 1) % M.poly.length], out = (-(b.z - a.z)) * (a.x - M.x) + (b.x - a.x) * (a.z - M.z) > 0 ? 1 : -1; row([a, b], [0, 0], out, null); }
  taken.push(...closers.map(q => ({ ...q })));
  const order = { main: 0, gate: 1, court: 2, side: 3 };
  for (const w of net.ways.filter(q => q.kind in order).sort((p, q) => order[p.kind] - order[q.kind] || p.id - q.id)) for (const side of g.rand() < .5 ? [1, -1] : [-1, 1]) row(w.pts, w.hw, side, w);

  // behind the houses: a yard, with what stands in it
  const KB = KU.behind;
  for (const H of houses) { if (g.rand() > KB.yard) continue; const fx = Math.sin(H.ry), fz = Math.cos(H.ry), w = Math.min(H.w, 6) - .3, d0 = g.rr(...KB.d);
    for (const d of [d0, 2.3]) { const r = H.d / 2 + .3 + d / 2, Y = { x: H.x - fx * r, z: H.z - fz * r, w, d, ry: H.ry }; if (fits(Y, { soft: true, gap: .12, street: .25 })) continue;
      const roll = g.rand(), at = (lx, lz) => ({ x: Y.x + lx * fz + lz * fx, z: Y.z - lx * fx + lz * fz }); let what = 'bare';
      if (roll < KB.shed && w > 2.6) { what = 'shed'; const sw = Math.min(w - .5, g.rr(2.2, 3)), sd = Math.min(d - .5, g.rr(1.7, 2.1)); sheds.push({ kind: 'shed', soft: true, ...at((g.rand() < .5 ? -1 : 1) * (w - sw - .4) / 2, -(d - sd - .4) / 2), w: sw, d: sd, ry: H.ry, a: Math.round(g.rr(0, 360)) }); }
      else if (roll < KB.shed + KB.garden && d > 2.8) { what = 'garden'; gardens.push({ kind: 'garden', small: true, soft: true, ...at(0, 0), w: w - .2, d: d - .3, ry: H.ry, rot: H.ry }); }
      else if (roll < KB.shed + KB.garden + KB.woodpile && d > 2) { what = 'woodpile'; woodpiles.push({ kind: 'woodpile', ...at(0, -d / 2 + 1), w: 2.2, d: 1.8, ry: H.ry + Math.PI / 2 }); }
      else if (roll < KB.shed + KB.garden + KB.woodpile + KB.pit && d > 2.6 && w > 2.6) { what = 'pit'; pits.push({ kind: 'pit', ...at(0, 0), w: 2.2, d: 2.2, ry: H.ry }); }
      yards.push({ ...Y, soft: true, what }); taken.push(Y); break; } }

  // the loose edge: workshops, a few more houses, gardens, pits and woodpiles, facing the nearest street
  const E = KU.edge, share = 1 - E.from * E.from;
  const scatter = (n, mk, opts) => { const out = []; for (let i = 0; i < n; i++) { const T = mk(i);
    for (let t = 0; t < 160; t++) { const a = g.rr(0, TAU), f = Math.sqrt(lerp(E.from * E.from, 1, g.rand())), R = ring.R(a) * f, p = { x: cx + Math.cos(a) * R, z: cz + Math.sin(a) * R }; const N = net.nearest(p.x, p.z);
      if (N && N.d < 9 && core(p.x, p.z) > .7) continue; const q = { ...T, ...p, ry: (N ? facingTo(p, N.p) : facingTo(p, { x: cx, z: cz })) + g.rr(-.12, .12) }; if (fits(q, opts)) continue;
      out.push(q); taken.push(q); break; } } return out; };
  const count = v => Math.round(area * share / v * g.rr(.9, 1.1));
  workshops.push(...scatter(Math.max(0, want - workshops.length), i => workshop(workshops.length + i), { gap: K.houseGap, street: .3 }));
  houses.push(...scatter(count(E.houses), () => ({ kind: 'house', soft: true, ...single(g), smoke: g.rand() < K.smoke, core: 0, a: Math.round(g.rr(0, 360)) }), { soft: true, gap: K.houseGap, street: .4 }));
  gardens.push(...scatter(count(E.gardens), () => ({ kind: 'garden', w: g.rr(4.6, 6), d: g.rr(3.4, 4) }), { gap: 1, street: .4 }).map(G => ({ ...G, rot: G.ry })));
  pits.push(...scatter(count(E.pits), () => ({ kind: 'pit', w: 2.2, d: 2.2 }), { soft: true, gap: .8, street: .4 }));
  woodpiles.push(...scatter(count(E.woodpiles), () => ({ kind: 'woodpile', w: 2.2, d: 1.8 }), { soft: true, gap: .7, street: .3 }).map(W => ({ ...W, ry: W.ry + Math.PI / 2 })));
  return { houses, closers, yards, sheds, gardens, woodpiles, pits, workshops, workshopsLeft: want - workshops.length };
}
