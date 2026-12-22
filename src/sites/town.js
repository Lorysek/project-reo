// The `town` prefab (ARCHITECTURE-WORLD.md §9.2), from Lhota: a fortified town on its own terrace (the hilltop where the layers
// paint a hill), a rampart with a palisade and a wall-walk, a moat (water-filled, dry, or the river / lake itself on that side),
// gate towers with moat bridges, a market with stalls and a well, houses, workshops, storage pits, woodpiles, gardens, an
// optional princely court with its own enclosure on the highest ground, a cart outside the last gate. plan() is deterministic and
// pure (no three.js, no CONFIG: K = CONFIG.sites.town). The terrain adapts as the village's does (makeTerrace): a stepped town
// (2–3 terraces) cannot hold water in its moat, so it gets a dry ditch. Robust as the village (DESIGN.md §8.0): the court first,
// on the best free sector (clear of the gate streets and the market, high, away from the water; params.courtAt overrides the
// direction); the house and workshop counts come from the ring's own area, and when they or the court do not fit the same buildings
// are laid out again on a ring grown up to K.grow.max[size]; only there are the lowest-priority ones left out, and reported.
// params.urbanCore: the town is built along a street network (streets.js, urban.js) with closed rows of houses (rows.js) that loosen
// toward the wall. params.riverMode "bothBanks": the river runs through the middle (bothBanks.js), a stone bridge joins the halves;
// its ways follow the network too. Without them the plan is the looser layout, bit for bit as before.
// params.wall "stone": a higher rampart behind a dry-stone front wall (K.stone, stoneWall.js); the layout itself stays the same.
import { clamp, lerp, smooth } from '../utils/math.js';
import { angDist, ellipseShape, makeRing, ringLimits } from './ring.js';
import { makeTerrace, padGap } from './terrace.js';
import { corners, facingTo, inRect, pickWeighted, rectSegDist, rectsOverlap, segDist } from './place.js';
import { setFor } from './style.js';
import { riversBetween } from '../worldgen/crossings.js';
import { byGates, gateBridge, riverSide, settleGates } from './riverGates.js';
import { placeLandmark, wantLandmarks } from './slots.js';
import { fitRing, gateAngles, streamOf, widestGap } from './village.js';
import { streetGates, bankTerraces, overRiver, riverAt, wallEnds } from './bothBanks.js';
import { joinMoat } from './moat.js';
import { onStreet } from './streets.js';
import { courtStreet, dressMarket, finishNet, gateFor, startNet } from './urban.js';
import { layRows } from './rows.js';

const TAU = Math.PI * 2, SIZES = ['medium', 'large'];
// a stall's tries round the market square: [angle offset, share of its radius] (the first five as before step 4's fix)
const STALL_TRIES = [...[0, .3, -.3, .6, -.6].map(d => [d, 1]), ...Array.from({ length: 62 }, (_, i) => [(i >> 1) * .1 * (i % 2 ? -1 : 1) + (i % 2 ? -.1 : .1), 1]),
  ...Array.from({ length: 64 }, (_, i) => [(i >> 1) * .1 * (i % 2 ? -1 : 1), .72])];

export function planTown(S, K) {
  const P = S.params || {}, KG = K.grow, size = SIZES.includes(P.size) ? P.size : streamOf(S, 'size').rand() < .6 ? 'medium' : 'large';
  let gMax = KG.max[size], g = 1, L = layoutTown(S, K, size, g, { specs: null, counts: null, drop: [] }), plan = { specs: L.specs, counts: L.counts, drop: [] }, why0 = L.fit.why;
  // on a slope the pads need room between them, by a lake the ring keeps off the shore's bank: the ring may grow further
  if (L.terrace.natural || Array.from({ length: 36 }, (_, i) => L.ring.side(i / 36 * TAU).lake).some(v => v > .5)) gMax *= KG.slope;
  while (!L.fit.ok && g < gMax - 1e-6) { g = Math.min(gMax, +(g + KG.step).toFixed(4)); L = layoutTown(S, K, size, g, plan); }
  // on streets, a gate on its own bridge may leave the court no room between the gate streets: a gate no road names keeps off
  // the middle of the land side (every other try), the bridge's gate moves along the river a little, the other gates are spread another way
  if (P.urbanCore && P.court && !L.court && L.gates.some(G => G.span)) for (let t = 1; t <= 25; t++) { const Q = layoutTown(S, K, size, g, { ...plan, spread: t }); if (Q.court && !Q.fit.left) { L = Q; break; } }
  if (!P.urbanCore && P.court && !L.court && L.moved) { const Q = layoutTown(S, K, size, g, { ...plan, room: true }); if (Q.court) L = Q; }   // a gate moved off the water took the court's place
  if (P.urbanCore) { if (L.fit.left) L.problems.push(`only ${L.houses.length} houses along the streets at the largest ring (×${gMax}; wanted ${K.urban.minHouses[size]})`); }
  else while (L.fit.left > 0) {   // at the largest ring: leave out the lowest-priority buildings until the rest fit
    const all = [...plan.specs.houses.map((T, i) => ({ key: 'houses' + i, p: K.priority[T.type] ?? 0, area: T.w * T.d })),
      ...plan.specs.workshops.map((T, i) => ({ key: 'workshops' + i, p: K.priority.workshop ?? 0, area: T.w * T.d }))].filter(o => !plan.drop.includes(o.key)).sort((p, q) => p.p - q.p || p.area - q.area);
    plan = { ...plan, drop: [...plan.drop, ...all.slice(0, L.fit.left).map(o => o.key)] }; L = layoutTown(S, K, size, g, plan);
  }
  const dropped = plan.drop.map(k => k.startsWith('houses') ? plan.specs.houses[+k.slice(6)].type : 'workshop');
  if (g > 1) L.notes.push(`ring grown ×${g.toFixed(2)}: at its own size ${why0} did not fit`);
  if (dropped.length) L.problems.push(`${dropped.length} of ${plan.specs.houses.length + plan.specs.workshops.length} buildings left out at the largest ring (×${gMax}): ${dropped.join(', ')}`);
  Object.assign(L, { grow: g, sizeAsked: size, dropped });
  return L;
}

// one layout of the town on a ring grown by g; plan: { specs, counts } of the first layout (null there) and the keys to leave out
function layoutTown(S0, K, size, g, plan) {
  const P = S0.params || {}, KB = K.bothBanks, urban = !!P.urbanCore, river = P.riverMode === 'bothBanks' ? riverAt(S0.water, S0.x, S0.z, KB.reach) : null;
  const S = river ? { ...S0, x: river.cx, z: river.cz } : S0;   // a town on both banks: its centre is its bridge
  const probe = S.probe, cx = S.x, cz = S.z, C0 = { x: cx, z: cz }, stone = P.wall === 'stone', KR = stone ? { ...K.ring, ...K.stone.ring } : K.ring, LM = KR.moat, problems = [], notes = [], noise = S.noise, Z = K.sizes[size];
  if (P.riverMode && !['bothBanks', 'oneBank'].includes(P.riverMode)) problems.push(`no riverMode "${P.riverMode}" (oneBank, bothBanks): oneBank`);
  if (P.wall && !['palisade', 'stone'].includes(P.wall)) problems.push(`no wall "${P.wall}" (palisade, stone): palisade`);
  if (P.riverMode === 'bothBanks' && !river) problems.push('riverMode "bothBanks": no river at the site: laid out on one bank');
  const gs = streamOf(S, 'gates'), nGates = clamp(Math.round(P.gateAt?.length || (P.gates ?? gs.int(2, 3))), 2, 4);
  let gA = river || urban ? [] : gateAngles(S, nGates, S.rot + gs.rr(0, TAU), gs, K.minGateGap * Math.PI / 180);
  const rg = streamOf(S, 'ring'), R = (P.r ?? Z.ring) * rg.rr(.97, 1.03) * g * (river ? KB.ring : urban ? K.urban.ring : 1);
  // by a lake the ring keeps off the shore's fade into the natural bank (KS.lake); on a river the wall runs on the bank (bankGap)
  const KS = K.terrace.shore;
  const lim = ringLimits(river ? overRiver(probe) : probe, cx, cz, R * 1.9, k => k === 1 ? KR.bankGap : k === 2 ? Math.max(KR.shoreGap, KS.lake + 1) : KR.lip + 6);
  const KG = S.riverGateK, sideOf = R0 => riverSide(S, R0, KG, { start: stone ? KR.bridge.from + KG.stoneFrom : KR.bridge.from, outer: KR.lip + 1.2, stone, half: stone ? KG.stoneHalf : KR.passageHalf });
  let moved = false, spans = [], half = KR.passageHalf;   // the gates' own bridges over the river (riverGates.js)
  const asp = river ? KB.aspect : K.aspect, fit = fitRing(S, R, [asp[0], (asp[0] + asp[1]) / 2, asp[1]], K.wobble, lim, rg, !river && !urban && P.court && P.courtAt == null ? widestGap(gA, S.rot) : null);
  const wayOut = R0 => a => { const s = R0.side(a); if (s.water + s.lake > .02) return false; const q = R0.frame(a).at(KR.lip + 1.2); return !probe.obstacle(q.x, q.z) && probe.clearance(q.x, q.z, 3) > 2; };   // no water at the wall there, nor at the gate's way out
  if (urban && !river) {   // on streets: a road from the far bank gets a gate with a bridge where one fits, every other gate stands on a land side
    const R0 = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind }), side = sideOf(R0), got = [], turn = (plan.spread || 0) >> 1, lean = Math.ceil(turn / 2) * (turn % 2 ? 6 : -6) * Math.PI / 180, roads = S.roads.map(r => { const q = side.spanFor({ ...r, a: r.a + lean }); if (!q || (r.gate != null && S.roads.some(o => o.gate === r.gate && !o.far)) || got.some(p => angDist(p.a, q.a) < K.minGateGap * Math.PI / 180)) return r; got.push(q); return { ...r, a: q.a }; });
    const pinned = (A, Q) => { const o = A.map(d => d * Math.PI / 180); for (const q of Q) { let i = 0; o.forEach((a, k) => { if (angDist(a, q.a) < angDist(o[i], q.a)) i = k; }); o[i] = q.a; } return o.map(a => a * 180 / Math.PI); };   // params.gateAt: the pinned gate nearest a bridge goes to it
    const S1 = { ...S, roads, params: P.gateAt?.length ? { ...P, gateAt: pinned(P.gateAt, got) } : P }, on = a => got.find(q => angDist(q.a, a) < 1e-6);
    const pick = (Q, ok) => streetGates(Q, nGates, gs, { minGap: K.minGateGap * Math.PI / 180, okAt: ok }); gA = pick(S, wayOut(R0));
    for (let t = 0; t < 5 * (plan.spread || 0); t++) gs.rand();
    if (got.length || gA.some(a => side.faces(a) || (R0.side(a + .22).lake + R0.side(a - .22).lake > .02 && !side.roomy(a)))) gA = pick(S1, a => !!on(a) || (side.roomy(a) && !(plan.spread % 2 && got.length && angDist(a, got[0].a + Math.PI) < .7))); spans = gA.map(a => on(a) || null); half = side.half; }
  else if (!river) { const side = sideOf(makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind })), Q = settleGates(S, side, gA, K.minGateGap * Math.PI / 180, !!plan.room); moved = Q.notes.length > 0; gA = Q.angles; spans = Q.spans; half = side.half; notes.push(...Q.notes); }
  else { const R0 = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind }), dry = wayOut(R0);
    gA = streetGates(S, nGates, gs, { minGap: K.minGateGap * Math.PI / 180, okAt: a => { const p = R0.point(a); return dry(a) && river.clear(p.x, p.z) >= KB.gate; }, bankAt: a => { const p = R0.point(a); return river.bank(p.x, p.z); } }); }
  const ring = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind, gates: gA, gateReach: 14 });
  const ends = river ? wallEnds(river, ring, KB) : null;   // where the wall meets the river that runs through
  const wallW = a => ends ? ends.wall(a) : 1 - ring.side(a).lake,   // a town on both banks is closed all round: no open waterfront on a lake
    ownDitch = a => { const S1 = ring.side(a), w = 1 - Math.max(S1.water, S1.lake); return ends ? Math.min(w, ends.ditch(a)) : w; };
  const meanR = Math.sqrt(ring.area / Math.PI), Rt = ring.reach + KR.lip;
  const terrace = river ? bankTerraces(S, river, cx, cz, Rt, K.terrace, KB.flatSlope) : makeTerrace(probe.plane(cx, cz, Rt), cx, cz, Rt, K.terrace, probe);
  // pads at different heights stay apart by their banks (their real levels: the plateau with the court's mound, the court one level)
  // on a slope a building keeps room for its pad's bank from the rampart (about the bank's run) and from the streets (where a deep
  // cut's bank would reach them)
  const bankRoom = r => terrace.natural ? 1.5 * (terrace.grade * (r.w + r.d) / 4 + .2) / Math.max(.2, S.padK.bankSlope - .3) : 0, laneRoom = r => Math.max(0, bankRoom(r) - 1.5);
  const lvAt = r => r.lv ?? plateauAt(r.x, r.z), sep = (r, t, gap) => terrace.natural ? Math.max(gap, padGap(lvAt(r), lvAt(t), S.padK.bankSlope, S.padK.gapBase)) : gap;
  const moat = ['none', 'dug', 'river', 'lake'].includes(P.moat) ? P.moat : (river || lim.kind.some(k => k === 1) ? 'river' : lim.kind.some(k => k === 2) ? 'lake' : 'dug');
  if ((moat === 'river' && !river && !lim.kind.some(k => k === 1)) || (moat === 'lake' && !lim.kind.some(k => k === 2))) problems.push(`moat "${moat}": no ${moat} beside the town`);
  const wet = moat !== 'none' && !terrace.natural;   // water stands only in a moat round a level terrace
  if (moat !== 'none' && !wet) problems.push(`sloping ground (${(Math.atan(terrace.slope) * 180 / Math.PI).toFixed(0)}°): a dry ditch instead of the moat`);
  const depth = wet ? LM.depth : LM.dryDepth;
  // a water moat that reaches the river or the lake is one water with it (moat.js): its level, its mouths; null: a moat of its own
  const join = wet ? joinMoat(S, ring, LM, { dug: P.moat === 'dug', lakeside: a => ring.side(a).lake, gates: ring.gates.map(G => ({ a: G.a, open: ownDitch(G.a) <= .5 })), ...(river ? { narrow: a => { const p = ring.point(a); return smooth(11, 4, river.clear(p.x, p.z)); } } : {}) }) : null;
  const ditchW = join ? join.presence : ownDitch;

  // the gates: tower (its outer face meets the moat), inner and outer ends of the passage
  const gates = ring.gates.map(G => { const q = spans[G.i]; return { ...G, tower: G.at(KR.bridge.from - KR.towerHalf), inner: G.at(KR.rampart[0] - 1.6), outer: q ? { x: q.to.x + G.dx * KG.past, z: q.to.z + G.dz * KG.past } : G.at(KR.lip + 1.2), ditch: !q && ditchW(G.a) > .5, ...(q ? { span: q } : {}) }; });
  // silted stretches of a wet moat (never by the gates)
  const siltAt = a => { if (!wet) return 0; const n = noise.vnoise(Math.cos(a) * LM.silt.scale + 31.3 + S.salt, Math.sin(a) * LM.silt.scale + 7.7);
    let g = 1; for (const G of gates) g = Math.min(g, smooth(.12, .22, angDist(a, G.a))); return smooth(1 - LM.silt.share - .07, 1 - LM.silt.share + .07, n) * g * (join ? join.silt(a) : 1); };

  // a town on streets (streets.js): the market and the main streets come first, the court keeps off them
  const net = urban || river ? startNet(S, K, { cx, cz, gates, river, r: Z.market, meanR }) : null;
  if (net && spans.some(Boolean)) net.farBank = p => riversBetween(S.water.rivers || [], C0, p).length > 0;   // roads from there come over the gate's bridge

  // the court on the highest natural ground in the arcs between the gates; a gentle mound (the dome) under it
  const KC = K.court; let court = null, dome = null;
  const domeShape = d => .5 + .5 * Math.cos(Math.PI * Math.min(1, Math.max(0, d - K.dome.flat) / (K.dome.R - K.dome.flat)));   // the court's mound: 1 … 0
  const placeCourt = (a, f) => {
    const p = { x: cx + Math.cos(a) * ring.R(a) * f, z: cz + Math.sin(a) * ring.R(a) * f }, ry = facingTo(p, C0), c = Math.cos(ry), s = Math.sin(ry);
    const toW = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c }), centre = toW(0, 0);
    const sub = ([lx, lz]) => { const q = toW(lx, lz); return { ...q, ry: facingTo(q, centre) }; };
    const y0 = KC.wid / 2 + KC.porch, K2 = { ...KC, ...p, ry, toW, yard1: y0 + KC.yardDepth, granaryP: sub(KC.granary), shedP: sub(KC.stable) }, F = KC.fence;
    K2.fenceAt = t => toW(Math.cos(t) * F.rx, F.cz + Math.sin(t) * F.rz);
    K2.fenceIn = (x, z, pad = 0) => { const dx = x - p.x, dz = z - p.z, lx = dx * c - dz * s, lz = dx * s + dz * c; return (lx / (F.rx + pad)) ** 2 + ((lz - F.cz) / (F.rz + pad)) ** 2 < 1; };
    K2.gate = toW(0, F.cz + F.rz + 1.6); K2.gateIn = toW(0, F.cz + F.rz);
    K2.rects = [{ ...toW(0, KC.porch / 2), w: KC.len + 1.2, d: KC.wid + KC.porch + .8, ry, raise: KC.raise }, { ...toW(0, (y0 + K2.yard1) / 2), w: 2 * KC.yardHalf + .6, d: KC.yardDepth + .4, ry },
      { x: K2.granaryP.x, z: K2.granaryP.z, w: 3.4, d: 3.4, ry: K2.granaryP.ry }, { x: K2.shedP.x, z: K2.shedP.z, w: 4.6, d: 3.6, ry: K2.shedP.ry }];
    return K2; };
  if (P.court) {   // params.courtAt (deg): the court's direction; else high ground, clear of the gates, away from the water
    const cands = [], pinC = P.courtAt != null ? P.courtAt * Math.PI / 180 : null, cs = S.rng('court'), why = {}, tally = w => { why[w] = (why[w] || 0) + 1; };
    const mR = Z.market + meanR * .06 + 1.5, streets = net ? net.segs.map(s => [s.a, s.b, s.hw + .6]) : gates.map(G => [G.inner, C0]);
    const bad = K2 => {
      for (let t = 0; t < 32; t++) { const q = K2.fenceAt(t / 32 * TAU); if (ring.s(q.x, q.z) > KR.rampart[0] - 1.2) return 'fence outside the ring'; }
      if (river) for (let t = 0; t < 32; t++) { const q = K2.fenceAt(t / 32 * TAU); if (river.clear(q.x, q.z) < KB.court) return 'by the river'; }
      for (const [a, b, hw = K.street / 2 + .3] of streets) { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
        for (let k = 0; k <= n; k++) if (K2.fenceIn(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, hw)) return 'over a gate street'; }
      if (net) return net.market.poly.some(p => K2.fenceIn(p.x, p.z, 1.2)) || K2.fenceIn(net.market.x, net.market.z, 3) ? 'over the market' : net.squares.some(q => K2.fenceIn(q.x, q.z, q.r + .5)) ? 'over a square'
        : terrace.natural && K2.rects.some(r => net.gap(r) < laneRoom(r)) ? 'its bank over a street' : null;
      for (let t = 0; t < 16; t++) if (K2.fenceIn(cx + Math.cos(t / 16 * TAU) * mR, cz + Math.sin(t / 16 * TAU) * mR)) return 'over the market';
      if (terrace.natural && K2.rects.some(r => streets.some(([a, b]) => rectSegDist(r, a, b) < K.street / 2 + laneRoom(r)))) return 'its bank over a gate street';
      return null; };
    for (let i = 0; i < 48; i++) { const a = i / 48 * TAU; if (ring.side(a).lake > .2) { tally('on the lake side'); continue; }
      const gc = gates.reduce((m, G) => Math.min(m, angDist(G.a, a)), Math.PI);
      for (const f of [KC.r, KC.r - .08, KC.r + .06, KC.r - .16, KC.r + .12, KC.r - .24]) { const K2 = placeCourt(a, f), b = bad(K2); if (b) { tally(b); continue; }
        // on a slope above or below the centre (its long side, tangent to the ring, along the contour: the least cut and fill), else
        // the highest ground
        const lie = net && terrace.halves ? (river.bank(K2.x, K2.z) !== net.bridge.bank ? .8 : 0) : terrace.natural ? Math.abs(Math.cos(a - Math.atan2(terrace.uz, terrace.ux))) * 4 : probe.h(K2.x, K2.z);
        cands.push({ K2, h: pinC != null ? -angDist(a, pinC) - Math.abs(f - KC.r) : lie + Math.min(gc, .8) * 1.5 - ring.side(a).water * 3 - Math.abs(f - KC.r) * 2 + (cs() - .5) * .3 }); } }
    cands.sort((p, q) => q.h - p.h); court = cands[0]?.K2 || null;
    if (court) { // the court is one level: read at the hall on the terrace (on its mound), at the yard's front (its gate side) on a
      // slope (no mound there: its street to the market starts at the ground's own height; the hall's end is cut or filled)
      if (!terrace.natural) dome = { x: court.x, z: court.z };
      court.at = terrace.natural ? court.toW(0, court.yard1) : court.rects[0];
      const h = terrace.level(court.at.x, court.at.z) + (dome ? K.dome.h * domeShape(Math.hypot(court.at.x - dome.x, court.at.z - dome.z)) : 0);
      court.rects.forEach(r => { r.lv = h + (r.raise || 0); }); }
    else problems.push('the princely court does not fit (' + Object.entries(why).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([k, v]) => `${k} ×${v}`).join(', ') + ')');
  }
  const domeAt = (x, z) => dome ? K.dome.h * domeShape(Math.hypot(x - dome.x, z - dome.z)) : 0;
  const plateauAt = (x, z) => terrace.level(x, z) + domeAt(x, z);
  let WM = Infinity; for (let i = 0; i < 90; i++) { const a = i / 90 * TAU; if (ditchW(a) < .5) continue; const q = ring.point(a); WM = Math.min(WM, plateauAt(q.x, q.z)); }
  WM = WM === Infinity ? terrace.level(cx, cz) - LM.water : WM - LM.water;
  // the moat's level: on both banks each half has its own
  const WB = river ? Object.fromEntries([1, -1].map(b => { let w = Infinity; for (let i = 0; i < 180; i++) { const a = i / 180 * TAU, q = ring.point(a); if (ditchW(a) > .3 && river.bank(q.x, q.z) === b) w = Math.min(w, plateauAt(q.x, q.z)); } return [b, w - LM.water]; })) : null;
  const waterAt = join ? (x, z) => join.level(x, z, probe.wl(x, z), join.clear(x, z), ring.info(x, z)) : river ? (x, z) => WB[river.bank(x, z)] : () => WM;
  if (join) { WM = Infinity; for (let i = 0; i < 90; i++) if (ditchW(i / 90 * TAU) > .5) WM = Math.min(WM, join.levAt(i / 90 * TAU)); }

  // the market: an open square near the centre with stalls round its edge and a well
  const ms = streamOf(S, 'market'), market = net ? net.market : P.market === false ? null : (() => { const a = ms.rr(0, TAU), d = ms.rr(0, meanR * .06);
    return { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, r: Z.market }; })();
  const centre = market || C0, taken = [], reserve = S.reserve || [];
  let stalls = [], firePit = null, well = net ? null : market ? { x: market.x + Math.cos(ms.rr(0, TAU)) * market.r * .45, z: market.z + Math.sin(ms.rr(0, TAU)) * market.r * .45 } : null;
  { // the well off the streets (the gates' and the court's to the market): tried again in its own stream
    const streetsIn = [...gates.map(G => G.inner), ...(court ? [court.gate] : [])], onStreet = p => streetsIn.some(a => rectSegDist({ ...p, w: 2.6, d: 2.6, ry: 0 }, a, market) < K.street / 2 + .6);
    const wr = streamOf(S, 'well'); for (let t = 0; well && onStreet(well) && t < 24; t++) { const a = wr.rr(0, TAU), d = market.r * wr.rr(.3, .6); well = { x: market.x + Math.cos(a) * d, z: market.z + Math.sin(a) * d }; } }
  if (well) taken.push({ ...well, w: 2.6, d: 2.6, ry: 0 });
  // the stalls round the square; where the streets leave too little of its edge (many gates), the square widens (+1.5, +3) while the
  // court's enclosure stays clear of it
  if (net) { if (court) courtStreet(net, court); ({ stalls, well, firePit } = dressMarket(net, S, Z.stalls, { taken, reserve, natural: terrace.natural })); }
  else if (market) for (const more of [0, 1.5, 3]) {
    const mr = Z.market + more, m2 = more ? streamOf(S, 'market+' + more) : ms, got = [];
    if (more && court && Array.from({ length: 24 }, (_, t) => t / 24 * TAU).some(t => court.fenceIn(market.x + Math.cos(t) * (mr + 1), market.z + Math.sin(t) * (mr + 1)))) break;
    for (let i = 0, a0 = m2.rr(0, TAU); i < Z.stalls; i++) { const a1 = a0 + i / Z.stalls * TAU + m2.rr(-.25, .25), r = mr * m2.rr(.8, .95), w = m2.rr(2.8, 3.2), d = m2.rr(1.9, 2.05);
      for (const [da, k] of STALL_TRIES) {   // off the streets: beside its place round the square, then anywhere on its edge, then closer in
        const a = a1 + da, p = { x: market.x + Math.cos(a) * r * k, z: market.z + Math.sin(a) * r * k }, st = { ...p, w, d, ry: facingTo(p, market) };
        if (gates.some(G => rectSegDist(st, G.inner, market) < K.street / 2 + .4) || (court && rectSegDist(st, court.gate, market) < K.street / 2 + .4) || [...taken, ...got].some(t => rectsOverlap(t, st, 1))) continue;
        got.push(st); break; } }
    if (got.length > stalls.length) { stalls = got; market.r = mr; }
    if (stalls.length === Z.stalls) break;
  }
  if (!net) taken.push(...stalls);
  // the streets: each gate to the market, the court's gate to the market
  const lanes = net ? [] : gates.map(G => [G.inner, centre]); if (court && !net) lanes.push([court.gate, centre]);
  const inside = r => corners(r).every(p => ring.s(p.x, p.z) < KR.rampart[0] - 1.2 - bankRoom(r)) && (net ? net.gap(r) > .3 + laneRoom(r) && (!river || corners(r).every(p => river.clear(p.x, p.z) > KB.house)) : !market || corners(r).every(p => Math.hypot(p.x - market.x, p.z - market.z) > market.r + 1));
  const free = (r, gap) => !taken.some(t => rectsOverlap(r, t, sep(r, t, gap))) && lanes.every(([a, b]) => rectSegDist(r, a, b) > K.street / 2 + laneRoom(r)) && (!court || corners(r, .8).every(p => !court.fenceIn(p.x, p.z, 1)))
    && reserve.every(q => !inRect(q.x, q.z, r, q.r)) && (!terrace.natural || !court || !court.rects.some(t => rectsOverlap(r, t, sep(r, t, 0))))   // the court's pads too
    && probe.clearance(r.x, r.z, K.waterGap + 3) > K.waterGap;
  if (market && stalls.length < Z.stalls) problems.push(`${Z.stalls - stalls.length} of ${Z.stalls} stalls do not fit (the streets cross the market)`);
  // the landmarks (params.landmarks, sites/slots.js): their slots before the houses, by their position rules
  const landmarks = [], lmLeft = [];
  { const LW = wantLandmarks(P.landmarks, S.landmarkK); problems.push(...LW.problems);
    if (LW.want.length) { const ls = streamOf(S, 'landmarks');
      for (const L of LW.want) {
        const Q = placeLandmark(L, { cx, cz, ring, probe, rand: ls.rand, ways: gates, lane: (net ? K.urban.street.main * (1 + K.urban.street.vary) : K.street / 2) + .4, Rin: a => ring.R(a) + KR.rampart[0] - 1.2,
          centre: market ? { x: market.x, z: market.z, r: net ? market.reach : market.r } : { ...C0, r: 4 }, fits: q => inside(q) && free(q, L.gap) });
        if (Q) { landmarks.push(Q); taken.push(Q); if (Q.rule !== L.at) notes.push(`${L.name}: placed by the rule "${Q.rule}" (no place by "${L.at}")`); } else lmLeft.push(L.name); } } }
  if (lmLeft.length) problems.push(`the landmark${lmLeft.length > 1 ? 's' : ''} ${lmLeft.join(', ')} ${lmLeft.length > 1 ? 'do' : 'does'} not fit`);
  // a town built along streets: the side streets, then the rows of houses (rows.js); why a rect r does not fit: null when it does
  const watery = net && Array.from({ length: 72 }, (_, i) => ring.side(i / 72 * TAU)).some(q => q.water > .05 || q.lake > .05);
  const fits = (r, { soft = false, gap = K.houseGap, street = .3 } = {}) => {
    const room = soft ? 0 : bankRoom(r), Rr = Math.hypot(r.w, r.d) / 2; if (corners(r).some(p => ring.s(p.x, p.z) > KR.rampart[0] - K.urban.wall - room)) return 'wall';
    if (river && corners(r).some(p => river.clear(p.x, p.z) < KB.house)) return 'river';
    if (net.gap(r) <= street + (soft ? 0 : laneRoom(r))) return 'street';
    if (taken.some(t => Math.hypot(t.x - r.x, t.z - r.z) < Rr + Math.hypot(t.w, t.d) / 2 + 12 && rectsOverlap(r, t, soft || t.soft ? gap : sep(r, t, gap)))) return 'taken';
    if (court && (corners(r, .6).some(p => court.fenceIn(p.x, p.z, .6)) || court.fenceIn(r.x, r.z, .6) || (terrace.natural && !soft && court.rects.some(t => rectsOverlap(r, t, sep(r, t, 0) + 1.2))))) return 'court';   // the court's pads lie at the hall's level: more of a bank to them
    if (reserve.some(q => inRect(q.x, q.z, r, q.r))) return 'reserved';
    return watery && !(probe.clearance(r.x, r.z, K.waterGap + 3) > K.waterGap) ? 'water' : null; };
  let rows = null;
  // the buildings: the first layout draws their counts (from the ring's own area) and kinds; a grown one places the same again
  const hs = streamOf(S, 'houses'), area = ring.area, specs = {}, counts = {}, left = { house: 0, workshop: 0 }, short = {};
  const sample = (key, n, mk, gap, tries = 400) => { const out = [], made = [];
    for (let i = 0; i < n; i++) { let ok = null; const T = plan.specs?.[key]?.[i] ?? mk(i); made.push(T); if (plan.drop.includes(key + i)) continue;
      for (let t = 0; t < tries && !ok; t++) { const a = hs.rr(0, TAU), r = Math.sqrt(hs.rand()) * ring.R(a), p = { x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r };
        const q = { ...T, ...p, ry: (T.faceOut ? facingTo(centre, p) : facingTo(p, centre)) + hs.rr(-.15, .15) }; if (inside(q) && free(q, gap)) ok = q; }
      if (ok) { out.push(ok); taken.push(ok); } else if (T.need) left[T.kind]++; else short[key] = (short[key] || 0) + 1; }
    specs[key] = made; counts[key] = n; return out; };
  // params.buildingSet: the houses' types by its weights (workshop 0: none); the style's house proportions scale the footprints
  const D = K.density, count = (key, v, need = 1) => plan.counts?.[key] ?? Math.max(need, Math.round(area / v * hs.rr(.9, 1.1)));
  const set = setFor(S.buildingSet, Object.keys(K.types)), noWorkshops = !!S.buildingSet && !(S.buildingSet.workshop > 0), HP = S.look?.house || { w: 1, d: 1 };
  const single = q => { const type = set ? pickWeighted(q.rand, set) : q.rand() < K.longShare ? 'long' : pickWeighted(q.rand, K.houseShare), T = K.types[type]; return { type, w: q.rr(T.w[0], T.w[1]) * HP.w, d: q.rr(T.d[0], T.d[1]) * HP.d }; };
  if (urban) {
    finishNet(net, { ring, cx, cz, foot: KR.rampart[0], court, taken });
    const core = (x, z) => 1 - smooth(K.urban.core[0], K.urban.core[1], Math.hypot(x - cx, z - cz) / ring.R(Math.atan2(z - cz, x - cx)));
    rows = layRows({ net, KU: K.urban, K, g: streamOf(S, 'rows'), ring, cx, cz, core, fits, taken, single, noWorkshops, area });
    if (rows.workshopsLeft) notes.push(`${rows.workshopsLeft} workshops left out (no room)`);
    left.house = Math.max(0, K.urban.minHouses[size] - rows.houses.length); }
  const houses = rows ? rows.houses : sample('houses', count('houses', D.houses), () => { const type = set ? pickWeighted(hs.rand, set) : hs.rand() < K.longShare ? 'long' : pickWeighted(hs.rand, K.houseShare), T = K.types[type];
    return { kind: 'house', need: true, type, w: hs.rr(T.w[0], T.w[1]) * HP.w, d: hs.rr(T.d[0], T.d[1]) * HP.d, smoke: type === 'long' || hs.rand() < K.smoke * (type === 'pit' ? 0 : 1), a: Math.round(hs.rr(0, 360)) }; }, K.houseGap);
  const workshops = rows ? rows.workshops : sample('workshops', noWorkshops ? 0 : count('workshops', D.workshops), i => ({ kind: 'workshop', need: true, w: hs.rr(4.2, 4.6), d: hs.rr(3.2, 3.4), forge: i % 2 === 0, a: Math.round(hs.rr(0, 360)) }), K.houseGap);
  const gardens = rows ? rows.gardens : sample('gardens', count('gardens', D.gardens), () => ({ kind: 'garden', w: hs.rr(5, 6), d: hs.rr(3.6, 4) }), 1.2).map(G => ({ ...G, rot: G.ry }));
  const pits = rows ? rows.pits : sample('pits', count('pits', D.pits), () => ({ kind: 'pit', w: 2.2, d: 2.2 }), .8);
  const woodpiles = rows ? rows.woodpiles : sample('woodpiles', count('woodpiles', D.woodpiles), () => ({ kind: 'woodpile', w: 2.2, d: 1.8 }), .8).map(W => ({ ...W, ry: W.ry + Math.PI / 2 }));
  const sheds = rows?.sheds || [], closers = rows?.closers || [], yards = rows?.yards || [], nLeft = left.house + left.workshop;
  if (nLeft && !urban) problems.push(`${[left.house && `${left.house} houses`, left.workshop && `${left.workshop} workshops`].filter(Boolean).join(' and ')} do not fit: the ring is full`);
  for (const [k, n] of Object.entries(short)) notes.push(`${n} of ${counts[k]} ${k === 'pits' ? 'storage pits' : k} left out (no room)`);
  const fitted = { ok: !nLeft && (!P.court || !!court) && !lmLeft.length, left: nLeft, court: P.court ? !!court : null,
    why: [nLeft && `${nLeft} building${nLeft > 1 ? 's' : ''}`, P.court && !court && 'the court', ...lmLeft].filter(Boolean).join(', ') };
  // the cart: outside the last gate, beside its road
  const cart = (() => { const G = gates.filter(q => !q.span).at(-1); if (!G) return null; const q = G.at(KR.lip + K.cart.at), sx = -G.dz, sz = G.dx;
    for (const side of [K.cart.side, -K.cart.side]) { const p = { x: q.x + sx * side, z: q.z + sz * side }; if (probe.clearance(p.x, p.z, 3) > 2) return { ...p, ry: Math.atan2(G.dx, G.dz) + .35 }; }
    return null; })();
  // the moat bridges: from the tower's outer face to the counterscarp (only where the moat is dug)
  const crossings = gates.filter(G => G.span).map(G => gateBridge(S, G, G.span, half, plateauAt(G.span.from.x, G.span.from.z) + .12));   // a river gate's bridge is a crossing of the world
  const bridges = gates.filter(G => G.ditch).map(G => { const B = KR.bridge, a = G.at(B.from), b = G.at(B.to);
    return { g: G.i, x0: a.x, z0: a.z, ax: G.dx, az: G.dz, len: B.to - B.from, hw: KR.passageHalf, cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, y0: plateauAt(a.x, a.z) + .12, y1: plateauAt(b.x, b.z) + .12 }; });
  const deckAt = (x, z) => { for (const Bd of bridges) { const ox = x - Bd.x0, oz = z - Bd.z0, t = ox * Bd.ax + oz * Bd.az, l = -ox * Bd.az + oz * Bd.ax;
    if (t < -.2 || t > Bd.len + .2 || Math.abs(l) > Bd.hw) continue; const u = clamp(t / Bd.len, 0, 1); return lerp(Bd.y0, Bd.y1, u) + KR.bridge.rise * Math.sin(Math.PI * u); } return null; };

  // the earthworks relative to the plateau: rampart, moat (rounded bottom), counterscarp; cut for the gate passages
  const earthworks = (s, lat, a) => {
    const Cr = KR.crest, [r0, r1] = KR.rampart, silt = siltAt(a), Dp = lerp(depth, LM.silt.depth, silt), dw = ditchW(a);
    let h, ditch;
    if (s < r0) h = 0; else if (s < r1) h = Cr * smooth(r0, r1, s); else h = Cr;
    if (stone) {   // the earth falls to the berm behind the stone face; from the berm at its foot the ditch goes down as before
      if (s < LM.inner[0]) return h * (1 - smooth(KR.front[0], KR.front[1], s)) * smooth(KR.cut[0], KR.cut[1], lat) * wallW(a);
      if (join) return 0;
      const d = s < LM.inner[1] ? -Dp * smooth(LM.inner[0], LM.inner[1], s) : s < LM.outer[0] ? -Dp - (wet ? .25 * Math.sin(Math.PI * (s - LM.inner[1]) / (LM.outer[0] - LM.inner[1])) * (1 - silt) : 0) : -Dp * (1 - smooth(LM.outer[0], LM.outer[1], s));
      return d * dw * wallW(a); }
    if (s < LM.inner[0]) ditch = h;
    else if (s < LM.inner[1]) ditch = lerp(Cr, -Dp, smooth(LM.inner[0], LM.inner[1], s));
    else if (s < LM.outer[0]) ditch = -Dp - (wet ? .25 * Math.sin(Math.PI * (s - LM.inner[1]) / (LM.outer[0] - LM.inner[1])) * (1 - silt) : 0);
    else if (s < LM.outer[1]) ditch = lerp(-Dp, 0, smooth(LM.outer[0], LM.outer[1], s)); else ditch = 0;
    if (s >= LM.inner[0]) h = lerp(Cr * (1 - smooth(LM.inner[0], LM.inner[0] + 3, s)), ditch, join ? 0 : dw);   // no ditch where the water guards the town
    if (s < LM.inner[0]) { const cw = 1 - smooth(KR.towerHalf - .2, KR.towerHalf + .9, lat); h = lerp(h, 0, cw); }
    return h * wallW(a);
  };
  const flankWidth = a => { let w = lerp(K.flank.slope[0], K.flank.slope[1], noise.vnoise(Math.cos(a) * 1.7 + 11 + S.salt, Math.sin(a) * 1.7 + 3));
    for (const G of gates) w = lerp(w, K.flank.gentle.width, 1 - smooth(0, K.flank.gentle.spread / ring.R(G.a), angDist(a, G.a))); return w; };
  const far = Rt + K.flank.gentle.width + 6;
  const near = (x, z, pad) => { const dx = x - cx, dz = z - cz; return dx * dx + dz * dz < (ring.reach + pad) ** 2; };
  // the stone wall's face stands at true distances from the ring's line (stoneWall.js), so its rampart is measured the same way: ring.s is only
  // an estimate where the ring is pulled in steeply (a lake's shore), and there it would raise a bank far inside the town. I: ring.info's answer,
  // corrected: s, and a: the direction of the nearest point of the line (whether a wall stands there)
  const line = stone ? Array.from({ length: 720 }, (_, i) => ring.point(i / 720 * TAU)) : null, onLine = (x, z, I) => { let k = 0, d = Infinity; const D = i => { const p = line[(i + 720) % 720]; return (p.x - x) ** 2 + (p.z - z) ** 2; };
    for (let i = 0; i < 720; i += 8) { const q = D(i); if (q < d) { d = q; k = i; } } for (let i = k - 8, m = k; i <= m + 8; i++) { const q = D(i); if (q < d) { d = q; k = i; } }
    const p = line[(k + 720) % 720]; let e = Math.sqrt(d); for (const o of [line[(k + 719) % 720], line[(k + 721) % 720]]) e = Math.min(e, segDist(x, z, p, o)); I.s = I.s < 0 ? -e : e; I.a = k / 720 * TAU; return I; };
  const info = (x, z) => { const I = ring.info(x, z, far); return stone && I.s < LM.inner[0] ? onLine(x, z, I) : I; };
  const rect = (o, pad = .6) => ({ x: o.x, z: o.z, hw: o.w / 2 + pad, hd: o.d / 2 + pad, rot: o.ry });
  // where a street from p meets the market: its edge (the square inside is open ground), or the centre without a market
  const streetEnd = p => { if (!market) return centre; const d = Math.hypot(p.x - market.x, p.z - market.z) || 1, k = Math.min(1, market.r * .5 / d); return { x: market.x + (p.x - market.x) * k, z: market.z + (p.z - market.z) * k }; };
  const fieldsNone = [];
  // on streets: the ways eased where they climb (all of them on the natural slope, else only the bridge's approaches), each from its
  // fixed end: the bridge's, a gate's or the court's
  const wayRamps = !net ? [] : net.ways.filter(w => w.kind !== 'bridge' && (terrace.natural || (net.bridge && w.kind === 'main' && w.gate == null))).map(w => ({ pts: net.bridge && w.pts.at(-1) === net.bridge.ends[0] ? w.pts.slice().reverse() : w.pts }));
  // a road's way through the town along the streets: its points from one of the network's points to another
  const along = (a, b) => (a === b ? null : net.route(a, b)) || [a, b];

  // a road's anchors on the streets; own: it comes from inside this town (prevP is one of the network's points)
  const streetAnchor = (name, own, prevP, nextP) => {
    const M = net.centre, inside = own && net.route(prevP, M) ? prevP : null, go = (a, b) => ({ p: a, cross: true, via: along(a, b).slice(1, -1) });
    if (name === '' || name === 'market') { const out = [];
      if (inside) { if (inside !== M) out.push({ ...go(inside, M), cont: true }); }
      else if (prevP) { const w = gateFor(net, gates, prevP, M, C0); out.push({ p: w.G.outer, cross: true }, go(w.G.inner, M)); }
      const w = nextP && gateFor(net, gates, nextP, M, C0);
      if (w) out.push({ ...go(M, w.G.inner), cont: !!inside && inside === M }, { p: w.G.inner, cross: true }, { p: w.G.outer }); else if (!(inside && inside === M)) out.push({ p: M });
      return out; }
    if (name === 'court') { if (!court) return null; if (inside) return [{ ...go(inside, court.gate), cont: true }, { p: court.gate }];
      if (!prevP) return [{ p: court.gate }]; const w = gateFor(net, gates, prevP, court.gate, C0); return [{ p: w.G.outer, cross: true }, go(w.G.inner, court.gate), { p: court.gate }]; }
    const m = /^gate-([a-h])$/.exec(name), G = m && gates[m[1].charCodeAt(0) - 97]; if (!G) return null;
    return inside ? [{ ...go(inside, G.inner), cont: true }, { p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }];
  };

  return {
    prefab: 'town', id: S.id, name: S.name, x: cx, z: cz, size, ring, gates, moved, R: meanR, reach: far, terrace, K: stone ? { ...K, ring: KR } : K, wall: stone ? 'stone' : 'palisade', problems, notes, fit: fitted, specs, counts, moat, wet, WM, depth,
    market, stalls, well, houses, workshops, gardens, pits, woodpiles, court, cart, bridges, crossings, siltAt, plateauAt, fields: fieldsNone, landmarks, look: S.look,
    settlement: { radius: meanR + 7 },
    ...(net ? { at: { x: S0.x, z: S0.z }, urban, river, net, corners: ends?.corners || [], sheds, closers, yards, firePit, waterAt } : {}),
    sideAt: a => ({ wall: wallW(a), ditch: ditchW(a) }),
    // never into a river's channel or a lake: the plateau fades into the natural bank over KS.river / KS.lake from the water
    // a moat joined to the river is cut afterwards, through the bank into its channel, down from its own water (w: the level here)
    stamp(h, x, z, rd, ld, rhw, w) {
      const I = info(x, z), cut = v => join ? join.carve(v, x, z, w, I, I.s < 90 ? lerp(LM.join.depth, LM.join.siltDepth, siltAt(I.a)) : LM.join.depth) : v; if (I.s > 900) return h;
      const u = smooth(KR.lip, KR.lip + flankWidth(I.a), I.s), keep = (1 - u) * smooth(rhw + 1.5, rhw + KS.river, rd) * smooth(2, KS.lake, ld);
      if (keep <= 0) return cut(h);
      return cut(lerp(h, plateauAt(x, z) + (I.s < KR.lip ? earthworks(I.s, I.lat, I.a) : 0), keep));
    },
    // the joined moat's water belongs to the world's (Wd.WLV): the level at (x, z), w0 without the town
    ...(join ? { join, waterAt, level: (w0, x, z, rd, ld, rhw) => { const I = info(x, z); return I.s > 900 ? w0 : join.level(x, z, w0, Math.min(rd - rhw, ld), I); } } : {}),
    pads: [...houses.filter(H => !H.soft).map(H => rect(H)), ...landmarks.map(L => rect(L)), ...workshops.map(W => rect(W, .4)), ...gardens.filter(G => !G.soft).map(G => rect(G, .4)), ...stalls.filter(s => !s.soft).map(s => rect(s, .3)),
           ...(court ? [1, 0, 2, 3].map(i => court.rects[i]).map(r => ({ x: r.x, z: r.z, hw: r.w / 2, hd: r.d / 2, rot: r.ry, raise: r.raise, at: court.at })) : []),   // the court: one level: the yard, the raised hall, then the granary and the shed (a later pad wins where they overlap)
           // on a slope also the well (the gate towers stand on their footings, KR.footing)
           ...(terrace.natural && well ? [{ x: well.x, z: well.z, hw: 1.3, hd: 1.3, rot: 0 }] : [])],
    // on a slope: the streets (each gate to the market, the court's yard to the market) eased where they cross the pads' banks
    ramps: net ? wayRamps : terrace.natural ? [...gates.map(G => ({ a: G.inner, b: streetEnd(G.inner) })), ...(court ? [{ a: court.toW(0, court.yard1), b: streetEnd(court.gate) }] : [])] : [],
    streetEnd,
    // ground colours: trampled town ground, the bare market square
    paint(c, x, z, Cl, nz) {
      if (!near(x, z, 2)) return;
      const s = ring.s(x, z); if (s > KR.rampart[0]) return;
      const inT = smooth(KR.rampart[0], KR.rampart[0] - 3, s);
      c.lerp(Cl.dirt, inT * .35 * smooth(.35, .65, nz.fbm(x * .13 + 7, z * .13, 2)));
      if (net) { const on = onStreet(net, x, z); if (on > 0) c.lerp(Cl.path, on * .88); else for (const Y of yards) if (inRect(x, z, Y, .1)) { c.lerp(Cl.dirt, .55); break; } }
      else if (market) { const dm = Math.hypot(x - market.x, z - market.z); c.lerp(Cl.path, (1 - smooth(market.r - 1.5, market.r + .5, dm)) * .85); }
      for (const G of gardens) if (inRect(x, z, G, .4)) c.lerp(Cl.mud, .85);
    },
    earthworks(x, z) { const I = info(x, z); if (I.s > 900) return 0; return smooth(KR.rampart[0] - 1.5, KR.rampart[0] - .5, I.s) * (1 - smooth(KR.lip, KR.lip + 1.5, I.s)) * wallW(I.a) + (join ? join.cutAt(x, z) * smooth(KR.lip - 2, KR.lip + 1, I.s) : 0); },
    paintEarthworks(c, x, z, Cl) {
      const I = info(x, z); if (I.s > 900) return 0;
      const w = smooth(KR.rampart[0] - 1.5, KR.rampart[0] - .5, I.s) * (1 - smooth(KR.lip, KR.lip + 1.5, I.s)) * wallW(I.a); if (join) { const m = join.cutAt(x, z); if (m > 0) c.lerp(Cl.mud, smooth(0, .4, m) * .9); } if (w <= 0) return 0;
      const dw = ditchW(I.a), bank = join ? join.bankAt(x, z, I) : smooth(LM.inner[0] - .5, LM.inner[1], I.s) * (1 - smooth(LM.outer[0], LM.outer[1] + .5, I.s)) * dw;
      c.lerp(Cl.grassShade, smooth(KR.rampart[0], KR.rampart[1], I.s) * (1 - bank) * .5 * w);
      c.lerp(Cl.mud, bank * w * (wet ? .9 : .6));
      c.lerp(Cl.path, (1 - smooth(KR.passageHalf, KR.passageHalf + .8, I.lat)) * (1 - smooth(KR.lip, KR.lip + 1, I.s)) * w * .9);
      return w;
    },
    water(x, z) { if (!wet || join || !near(x, z, KR.lip)) return null; const I = info(x, z); return I.s > -1 && I.s < LM.outer[1] + 1 && ditchW(I.a) > .3 ? waterAt(x, z) : null; },
    deckAt,
    forest: (x, z) => !near(x, z, far - ring.reach) ? 1 : smooth(KR.lip + 2, KR.lip + 14, ring.s(x, z)),
    exclude: (x, z) => near(x, z, KR.lip + 4) && ring.s(x, z) <= KR.lip + 2 || (!!join && join.cutAt(x, z) > 0),
    treeOut: (x, z) => near(x, z, KR.lip + 6) && ring.s(x, z) <= KR.lip + 3 || (!!join && join.cutAt(x, z) > 0),
    bushOut: () => false,
    // on streets: a road follows them (cross: straight over the ground as it is, via: the street's points; cont: goes on from the last
    // point), in and out by the gate nearest its way, over the bridge when that gate is on the other bank
    anchor(name, insideFirst, { prevP = null, nextP = null, own = false } = {}) {
      if (net) return streetAnchor(name, own, prevP, nextP);
      if (name === '' || name === 'market') return byGates(S, gates, centre, { prevP, nextP, own });
      if (name === 'court') return court ? byGates(S, gates, court.gate, { prevP, nextP, own }) : null;
      const m = /^gate-([a-h])$/.exec(name); if (!m) return null; const G = gates[m[1].charCodeAt(0) - 97]; if (!G) return null;
      return insideFirst ? [{ p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }];
    },
    roadBad(x, z) {
      if (join && join.cutAt(x, z) > 0) return true;
      if (!near(x, z, KR.lip + 2)) return false;
      for (const L of net ? [houses, workshops, gardens, stalls, landmarks, sheds, yards] : [houses, workshops, gardens, stalls, landmarks]) for (const r of L) if (inRect(x, z, r, .3)) return true;
      for (const q of [...pits, ...woodpiles]) if (Math.hypot(x - q.x, z - q.z) < 1.2) return true;
      if (well && Math.hypot(x - well.x, z - well.z) < 1.4) return true;
      if (court && court.fenceIn(x, z, .4) && !inRect(x, z, { x: court.gateIn.x, z: court.gateIn.z, w: 3, d: 3, ry: court.ry })) return true;
      const I = info(x, z); return I.s > KR.rampart[0] && I.s < KR.lip && I.lat > KR.passageHalf - .2 && wallW(I.a) > .5;
    },
    roadKeep(x, z) { if (join && join.cutAt(x, z) > 0) return 0; if (!near(x, z, KR.lip + 3)) return 1; const s = ring.s(x, z); return 1 - smooth(KR.rampart[0] - 1, KR.rampart[0], s) * (1 - smooth(KR.lip, KR.lip + 2, s)); },
    walk(x, z) {
      if (!near(x, z, KR.lip + 1)) return -1; if (deckAt(x, z) !== null) return 0;
      const I = info(x, z); if (wallW(I.a) < .5) return -1;
      if (I.s > KR.rampart[0] + .3 && I.s < LM.inner[0] + .3) return I.lat < KR.passageHalf - .1 ? 0 : 1;
      return -1;
    },
    roomy(x, z) { if (!near(x, z, KR.lip + 2)) return false; if (net && net.edge(x, z) < -.5) return true; const I = info(x, z); return I.lat < KR.passageHalf + .4 && I.s > KR.rampart[0] - 3 && I.s < KR.lip + 2; },
    wallAt(x, z) { if (!near(x, z, 2)) return false; const I = info(x, z); return Math.abs(I.s) < .5 && I.lat > KR.passageHalf + .2 && wallW(I.a) > .5; },
    ...(stone ? { s: (x, z) => info(x, z).s } : {}),   // the true distance from the wall's line near it (ring.s is an estimate)
    stoneAt(x, z) { if (!stone || !near(x, z, 3)) return false; const I = info(x, z); return I.s > -.4 && I.s < 1.3 && I.lat > KR.passageHalf + .2 && wallW(I.a) > .5; },
    mapShapes() {
      const out = [];
      if (market) out.push({ kind: 'market', x: market.x, z: market.z, r: market.r, ...(net ? { poly: market.poly } : {}) });
      if (net) { for (const w of net.ways) out.push({ kind: 'street', way: w }); for (const q of net.squares) out.push({ kind: 'market', x: q.x, z: q.z, r: q.r }); for (const Y of yards) out.push({ kind: 'plot', x: Y.x, z: Y.z, w: Y.w, d: Y.d, ry: Y.ry }); }
      for (const G of gardens) out.push({ kind: 'garden', x: G.x, z: G.z, w: G.w, d: G.d, ry: G.ry });
      for (const L of net ? [houses, workshops, stalls, sheds] : [houses, workshops, stalls]) for (const r of L) out.push({ kind: 'building', x: r.x, z: r.z, w: r.w, d: r.d, ry: r.ry });
      for (const L of landmarks) out.push({ kind: 'tower', x: L.x, z: L.z, w: L.w, d: L.d, ry: L.ry, landmark: L.kind });
      if (court) { const r = court.rects; out.push({ kind: 'yard', ...r[1] }); for (const q of [r[0], r[2], r[3]]) out.push({ kind: 'building', x: q.x, z: q.z, w: q.w - .8, d: q.d - .6, ry: q.ry }); out.push({ kind: 'fence', court }); }
      for (const G of gates) out.push({ kind: 'tower', x: G.tower.x, z: G.tower.z, w: KR.towerHalf * 2, d: KR.towerHalf * 2, ry: Math.atan2(G.dx, G.dz) });
      if (ends) for (const q of ends.corners) out.push({ kind: 'tower', x: q.x, z: q.z, w: KB.corner.half * 2, d: KB.corner.half * 2, ry: q.ry });
      for (const B of bridges) out.push({ kind: 'deck', x: B.cx, z: B.cz, w: B.hw * 2, d: B.len, ry: Math.atan2(B.ax, B.az) });
      return out;
    },
  };
}

export default { id: 'town', plan: planTown };
