// The `village` prefab (ARCHITECTURE-WORLD.md §9.2), from Radim: houses round a green, an optional palisade ring on a rampart with
// a ditch and gate towers, an optional princely court, a well, gardens, log stacks, fields outside, jetties on a lake shore, and
// the optional training dummies and hitching post (`params.dummies`, `params.hitching`). plan() is deterministic (the site's own
// streams) and cheap: the game runs it at boot, the baker (step 5) the same way. It adapts to the ground the probe reports:
// one tilted terrace or 2–3 stepped ones, a ring pulled in along a river (the palisade on the bank, no ditch: the river is the
// moat) or a lake (no wall: a waterfront with jetties), no house within `waterGap` of the water.
// Robust for any seed, size and ground (DESIGN.md §8.0): the court is placed first (the sector farthest from the gates and their
// lanes, on high ground, away from the water; params.courtAt only overrides the direction), then the well and the houses; when
// something does not fit, the whole layout is redone on a ring grown in steps of K.grow.step up to K.grow.max[size]; only at that
// size are the lowest-priority houses (K.priority) left out, and the plan reports them. A small village with a court becomes medium.
// params.riverMode "bothBanks": the river runs through the middle, a ford joins the banks and each is planned on its own (villageBanks.js,
// DESIGN.md §8.0.11); in the code below everything about that hangs on `river` (null for every other village).
// Pure: no three.js, no CONFIG (K = CONFIG.sites.village is passed in).
import { clamp, lerp, smooth } from '../utils/math.js';
import { angDist, ellipseShape, fitScore, makeRing, ringLimits } from './ring.js';
import { makeTerrace, padGap } from './terrace.js';
import { setFor } from './style.js';
import { byGates, gateBridge, riverSide, settleGates } from './riverGates.js';
import { placeLandmark, wantLandmarks } from './slots.js';
import { corners, facingTo, inRect, pickWeighted, rectSegDist, rectSegGap, rectsOverlap } from './place.js';
import { bankTerraces, overRiver, riverAt, wallEnds } from './bothBanks.js';
import { bankLeast, bankRadius, planBanks } from './villageBanks.js';

const TAU = Math.PI * 2, SIZES = ['small', 'medium', 'large'];
export const streamOf = (S, pass) => { const r = S.rng(pass); return { rand: r, rr: (a, b) => a + (b - a) * r(), int: (a, b) => a + Math.floor(r() * (b - a + 1)), pick: arr => arr[Math.floor(r() * arr.length)] }; };

// The gates' angles: a gate a road names faces that road; gate A faces the first road that reaches the site, the others spread
// round the ring (seed jitter), kept at least minGap apart. S.roads: [{ gate: index | null, a }]. A gate several roads name faces
// their mean direction. params.gateAt [deg, …] pins the gates (art direction; world angles, atan2(z, x)); its length is the count.
export function gateAngles(S, n, a0, g, minGap) {
  const pin = S.params?.gateAt; if (Array.isArray(pin) && pin.length) return pin.slice(0, n).map(d => d * Math.PI / 180);
  const named = [], sum = []; for (const r of S.roads) if (r.gate != null && r.gate < n) { sum[r.gate] = sum[r.gate] || [0, 0]; sum[r.gate][0] += Math.cos(r.a); sum[r.gate][1] += Math.sin(r.a); }
  sum.forEach((v, i) => { if (v) named[i] = Math.atan2(v[1], v[0]); });
  const first = named[0] ?? S.roads[0]?.a ?? a0, out = [];
  for (let i = 0; i < n; i++) out.push(named[i] ?? first + i * TAU / n + g.rr(-.2, .2));
  for (let it = 0; it < 40; it++) for (let i = 0; i < n; i++) { if (named[i] != null) continue;
    for (let j = 0; j < n; j++) if (i !== j && angDist(out[i], out[j]) < minGap) out[i] += Math.sign(Math.atan2(Math.sin(out[i] - out[j]), Math.cos(out[i] - out[j])) || 1) * .04; }
  return out;
}
// the middle of the widest arc between the gates (where a court goes when nothing pins it)
export function widestGap(gates, fallback) {
  if (!gates.length) return fallback;
  const a = gates.map(q => ((q % TAU) + TAU) % TAU).sort((p, q) => p - q); let best = -1, mid = fallback;
  for (let i = 0; i < a.length; i++) { const p = a[i], q = i + 1 < a.length ? a[i + 1] : a[0] + TAU; if (q - p > best) { best = q - p; mid = (p + q) / 2; } }
  return mid;
}
// fit an ellipse ring of radius R to the ground: rotations × aspects, the least clipped and the flattest wins (seed breaks ties);
// roomFor (an angle): a site that wants a court there (not pinned by params.courtAt) prefers its long axis that way
export function fitRing(S, R, aspects, wobble, lim, g, roomFor = null) {
  const ph = [g.rr(0, TAU), g.rr(0, TAU)]; let best = null;
  for (let ai = 0; ai < aspects.length; ai++) for (let ri = 0; ri < 8; ri++) {
    const rot = S.rot + ri / 8 * Math.PI + g.rr(-.1, .1), shape = ellipseShape(R, aspects[ai], rot, wobble, ph);
    const sc = fitScore(S.probe, S.x, S.z, shape, lim) + g.rand() * .2 + (roomFor == null ? 0 : 6 * (1 - shape(roomFor) / (R * Math.sqrt(aspects[ai]))));
    if (!best || sc < best.sc) best = { sc, shape, aspect: aspects[ai], rot };
  }
  return best;
}

export function planVillage(S, K) {
  const P = S.params || {}, KG = K.grow, size0 = SIZES.includes(P.size) ? P.size : streamOf(S, 'size').rand() < .45 ? 'small' : 'medium';
  const size = P.court && size0 === 'small' ? 'medium' : size0;   // a court needs at least a medium village
  let gMax = KG.max[size];
  let g = 1, drop = [], L = layoutVillage(S, K, size, g, drop); const why0 = L.fit.why;
  // on a slope the pads need room between them, by a lake the ring keeps off the shore's bank: the ring may grow further
  if (L.terrace.natural || Array.from({ length: 36 }, (_, i) => L.ring.side(i / 36 * TAU).lake).some(v => v > .5)) gMax *= KG.slope;
  while (!L.fit.ok && g < gMax - 1e-6) { g = Math.min(gMax, +(g + KG.step).toFixed(4)); L = layoutVillage(S, K, size, g, drop); }
  while (L.fit.housesLeft > 0) {   // at the largest ring: leave out the lowest-priority houses until the rest fit
    const order = L.want.map((H, i) => ({ i, p: K.priority[H.type] ?? 0, area: H.w * H.d })).filter(o => !drop.includes(o.i)).sort((p, q) => p.p - q.p || p.area - q.area);
    drop = [...drop, ...order.slice(0, L.fit.housesLeft).map(o => o.i)]; L = layoutVillage(S, K, size, g, drop);
  }
  if (size !== size0) L.notes.push(`size ${size0} → ${size}: a princely court needs at least a medium village`);
  if (g > 1) L.notes.push(`ring grown ×${g.toFixed(2)}: at its own size ${why0} did not fit`);
  if (drop.length) L.problems.push(`${drop.length} of ${L.want.length} houses left out at the largest ring (×${gMax}): ${drop.map(i => L.want[i].type).join(', ')}`);
  Object.assign(L, { grow: g, sizeAsked: size0, dropped: drop.map(i => L.want[i].type) });
  return L;
}

// one layout of the village on a ring grown by g (1 = the size's own); drop: indices of the wanted houses to leave out
function layoutVillage(S0, K, size, g, drop) {
  const KB = K.bothBanks, river = S0.params?.riverMode === 'bothBanks' ? riverAt(S0.water, S0.x, S0.z, KB.reach, 'ford') : null, S = river ? { ...S0, x: river.cx, z: river.cz } : S0;   // on both banks: its centre is the ford
  const P = S.params || {}, probe = S.probe, cx = S.x, cz = S.z, KR = K.ring, problems = [], notes = [], Z = K.sizes[size];
  if (P.riverMode && !['bothBanks', 'oneBank'].includes(P.riverMode)) problems.push(`no riverMode "${P.riverMode}" (oneBank, bothBanks): oneBank`);
  if (P.riverMode === 'bothBanks' && !river) problems.push('riverMode "bothBanks": no river at the site: laid out on one bank');
  for (const o of S.water?.overruled || []) if (o.site === S.id) problems.push(`warning: the ${o.type === 'stoneBridge' ? 'stone bridge' : 'bridge'} "${o.id}" of crossings[] lies inside this village on both banks: its banks are joined by a ford, the bridge is left out`);
  const palisade = P.palisade ?? (Z.ring > 0 && streamOf(S, 'palisade').rand() < K.palisadeChance[size]);
  const gs = streamOf(S, 'gates'), nGates = palisade ? clamp(Math.round(P.gateAt?.length || (P.gates ?? (gs.rand() < .2 ? 1 : gs.rand() < .8 ? 2 : 3))), 1, 3) : 0;
  let gA = river ? [] : gateAngles(S, Math.max(1, nGates), S.rot + gs.rr(0, TAU), gs, KR.minGateGap * Math.PI / 180);
  // the ring (or, for an open village, the circle the houses keep inside)
  const rg = streamOf(S, 'ring'), R0 = palisade ? Math.max(14, Z.ring || 22) * rg.rr(.96, 1.04) : Z.reach * rg.rr(.92, 1.08), R = (river ? bankRadius(probe, river, R0, KB) * (P.court ? KB.court : 1) : R0) * g;
  // the ring keeps off the shore's fade into the natural bank (KS) by a lake, and an open village also by a river (its road ends,
  // just outside the ring, then lie on the level clearing); the palisade on a river runs on the bank (bankGap)
  const KS = K.terrace.shore;
  const lim = ringLimits(river ? overRiver(probe) : probe, cx, cz, R * 1.4, k => k === 3 ? (palisade ? KR.outerReach + 2 : K.waterGap + 1) : !palisade ? Math.max(K.waterGap + 1, (k === 1 ? KS.river : KS.lake) + 4)
    : k === 1 ? KR.bankGap : Math.max(KR.shoreGap, KS.lake + 1));
  const roomFor = P.court && P.courtAt == null ? widestGap(palisade ? gA.slice(0, nGates) : S.roads.map(r => r.a), S.rot + Math.PI) : null;
  const fit = fitRing(S, R, palisade ? KR.aspect : [1, 1.1], KR.wobble, lim, rg, roomFor);
  // no gate onto the water: a bridge for a road from the far bank, else the gate moves to a land side (riverGates.js)
  const KG = S.riverGateK, rside = palisade && !river ? riverSide(S, makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind }), KG, { start: KR.towerHalf + .1, outer: KR.outerReach, half: Math.max(KG.timberHalf, KR.passageHalf) }) : null;
  const settled = palisade && !river ? settleGates(S, rside, gA, KR.minGateGap * Math.PI / 180) : null; if (settled) { gA = settled.angles; notes.push(...settled.notes); }
  // on both banks: each half's own ground first, then its hub, lanes and ways out (the gates); the wall runs down to the water, its ditch ends before it
  const ring0 = river && makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind }), halves = river && bankTerraces(S, river, cx, cz, ring0.reach + (palisade ? KR.outerReach : 3), { ...K.terrace, ...KB.terrace }, K.terrace.flatSlope);
  const Bk = river && planBanks({ S, K, KB, river, ring: ring0, terrace: halves, palisade, n: nGates, g: gs }), ends = river && wallEnds(river, ring0, KB), C = river ? Bk.C : { x: cx, z: cz }; if (river) { gA = Bk.exits.map(e => e.a); notes.push(...Bk.notes); }
  const ring = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind, gates: palisade ? gA : [], gateReach: 14 });
  const sideOf = river ? a => { const s = ring.side(a); return { edge: s.edge, lake: Math.max(s.lake, 1 - ends.wall(a)), water: 1 - ends.ditch(a) }; } : ring.side;
  const wallW = a => 1 - sideOf(a).lake, ditchW = a => 1 - Math.max(sideOf(a).water, sideOf(a).lake);
  const gates = ring.gates.map(G => ({ ...G, R: Math.hypot(G.P.x - cx, G.P.z - cz), crest: G.P, inner: G.at(KR.innerReach), ...(q => q ? { outer: { x: q.to.x + G.dx * KG.past, z: q.to.z + G.dz * KG.past }, span: q } : { outer: G.at(KR.outerReach) })(settled?.spans[G.i]) }));
  const meanR = Math.sqrt(ring.area / Math.PI);
  // the ground: one tilted terrace on gentle ground, the natural slope (smoothed, eased) with a pad per building on steeper ground
  const Rt = ring.reach + (palisade ? KR.outerReach : 3), terrace = halves || makeTerrace(probe.plane(cx, cz, Rt), cx, cz, Rt, K.terrace, probe);
  // on a slope, two pads at different heights stay apart by their banks (edge to edge: the pads' margins + the bank's run)
  const lvAt = r => r.lv ?? terrace.level(r.x, r.z), sep = (r, t, gap) => terrace.natural ? Math.max(gap, padGap(lvAt(r), lvAt(t), S.padK.bankSlope, S.padK.gapBase)) : gap;
  // where things may stand: inside the ring (all corners), off the gate lanes, the reserved points, the water and the banks
  // an open village's road end: just outside its ring (pulled in from the water, ring.js), where the clearing is still level
  const roadEnd = a => ring.frame(a).at(2);
  const lanes = river ? [] : (palisade ? gates.map(G => [G.P, C]) : S.roads.map(r => [ring.point(r.a), C]));
  const reserve = S.reserve || [], taken = [];
  // on a slope a building keeps room for its pad's bank from the rampart (or an open village's edge): about the bank's run
  const bankRoom = r => terrace.natural ? 1.5 * (terrace.grade * (r.w + r.d) / 4 + .2) / Math.max(.2, S.padK.bankSlope - .3) : 0;
  const laneRoom = r => Math.max(0, bankRoom(r) - 1.5);   // and from the lanes, where a deep cut's bank would reach them
  const insideOK = (r, inner) => { const m = bankRoom(r); if (river) return corners(r).every(p => ring.s(p.x, p.z) < (palisade ? KR.innerReach - .4 : -1) - m && river.clear(p.x, p.z) > KB.house) && (inner == null || Math.hypot(r.x - C.x, r.z - C.z) > inner);
    return corners(r).every(p => palisade ? ring.s(p.x, p.z) < KR.innerReach - .4 - m : Math.hypot(p.x - cx, p.z - cz) < R - m) && (inner == null || Math.hypot(r.x - cx, r.z - cz) > inner); };
  const freeOK = (r, gap = K.houseGap, lane = K.gateLane, open = false) => !taken.some(t => rectsOverlap(r, t, sep(r, t, gap))) && lanes.every(([a, b]) => rectSegDist(r, a, b) > lane + laneRoom(r)) && (!river || offWays(r, lane - K.gateLane + 1 + laneRoom(r)))
    && (open || reserve.every(q => !inRect(q.x, q.z, r, q.r)))   // open: a yard, where the data's NPCs may stand
    && probe.clearance(r.x, r.z, K.waterGap + Math.hypot(r.w, r.d) / 2) > K.waterGap + Math.hypot(r.w, r.d) / 2 - .01;
  // both banks: clear of every lane's edge by m, and of the cutting of the way down to the ford
  const offWays = (r, m) => { let ok = corners(r, 2).every(p => { const v = terrace.level(p.x, p.z); return v - Bk.lower(p.x, p.z, v) < .06; }); if (ok) Bk.each((a, b, l) => { if (ok && rectSegGap(r, a, b) < l.hw + m) ok = false; }); return ok; };
  const take = r => { taken.push(r); return r; };
  // why a rect fails (for the problems list): the first test it fails
  const whyNot = (r, gap = K.houseGap, lane = K.gateLane) => !insideOK(r) ? 'outside the ring' : taken.some(t => rectsOverlap(r, t, sep(r, t, gap))) ? 'on a building'
    : !lanes.every(([a, b]) => rectSegDist(r, a, b) > lane + laneRoom(r)) || (river && !offWays(r, lane - K.gateLane + 1 + laneRoom(r))) ? 'on a gate lane' : !reserve.every(q => !inRect(q.x, q.z, r, q.r)) ? 'on a reserved point (data)' : 'near water';
  // a place at angle a, a fraction f of the ring's radius there (or r units), facing the centre
  const polarAt = (a, r) => ({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r }), front = p => river ? Bk.hub[river.bank(p.x, p.z)] : C;   // front: what a court faces

  // the princely court, placed first: the directions farthest from the gates (an open village: its roads) and their lanes, on high
  // ground and away from the water (params.courtAt pins the direction); per direction its usual depth (K.court.r of the radius) first,
  // then from the ring's edge inward; the granary and shed round the ring as in Radim, else compact beside the yard
  let court = null;
  if (P.court) {
    const KC = K.court, why = {}, Ra = a => palisade ? ring.R(a) : R, ways = river ? gA : palisade ? gA.slice(0, nGates) : S.roads.length ? S.roads.map(r => r.a) : [gA[0]];
    const clear = a => ways.reduce((m, q) => Math.min(m, angDist(a, q)), Math.PI);
    let angles;
    if (P.courtAt != null) { const a0 = P.courtAt * Math.PI / 180; angles = [0, .15, -.15, .3, -.3, .45, -.45, .6, -.6].map(d => a0 + d); }
    else { const cs = streamOf(S, 'court'), h0 = probe.h(cx, cz), cand = [];
      for (let i = 0; i < 48; i++) { const a = i / 48 * TAU, p = polarAt(a, Ra(a) * .6), sd = ring.side(a);
        // on a slope above or below the centre (the court's long side, tangent to the ring, then runs along the contour: the least
        // cut and fill), else the higher ground
        const lie = terrace.natural ? Math.abs(Math.cos(a - Math.atan2(terrace.uz, terrace.ux))) * 2 : clamp(probe.h(p.x, p.z) - h0, -2, 2) * .5;
        cand.push({ a, sc: Math.min(clear(a), 1.6) * 3 + lie - (sd.water + sd.lake) * 3 + cs.rand() * .05 }); }
      angles = cand.sort((p, q) => q.sc - p.sc).map(q => q.a); }
    const y0 = KC.wid / 2 + KC.porch, yard1 = y0 + KC.yardDepth;
    const make = (a, rc, compact) => {
      const p = polarAt(a, rc), ry = facingTo(p, front(p)), c = Math.cos(ry), s = Math.sin(ry), k = rc / (KC.r * Ra(a));
      const toW = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
      const ring1 = (da2, f) => { const b = a + da2 * Math.PI / 180, q = polarAt(b, f * k * Ra(b)); return { ...q, ry: facingTo(q, front(q)) }; };
      const beside = (side, w) => { const q = toW(side * (KC.yardHalf + w / 2 + 1.4), (y0 + yard1) / 2); return { ...q, ry: facingTo(q, front(q)) }; };
      const K2 = { ...KC, ...p, ry, toW, yard1, granaryP: compact ? beside(-1, 3.4) : ring1(KC.granary.da, KC.granary.r), shedP: compact ? beside(1, 4.6) : ring1(KC.shed.da, KC.shed.r) };
      K2.rects = [
        { ...toW(0, KC.porch / 2), w: KC.len + 1.2, d: KC.wid + KC.porch + .8, ry, raise: KC.raise },
        { ...toW(0, (y0 + yard1) / 2), w: 2 * KC.yardHalf + .6, d: KC.yardDepth + .4, ry },
        { x: K2.granaryP.x, z: K2.granaryP.z, w: 3.4, d: 3.4, ry: K2.granaryP.ry },
        { x: K2.shedP.x, z: K2.shedP.z, w: 4.6, d: 3.6, ry: K2.shedP.ry }];
      return K2; };
    let court1 = null;   // the one being tried
    const fits = (q, i) => insideOK(q) && freeOK(q, .6, K.gateLane - 1, i === 1) && !inRect(C.x, C.z, q, river ? K.green : 3) && (!river || river.bank(q.x, q.z) === river.bank(court1.x, court1.z));
    search: for (const a of angles) {
      const r0 = KC.r * Ra(a), rmax = (palisade ? ring.R(a) + KR.innerReach - .4 : R) - (KC.wid / 2 + .7), rs = [r0];
      for (let r = rmax; r > r0 * .6; r -= 1.5) if (Math.abs(r - r0) > .5) rs.push(r);
      for (const compact of [false, true]) for (const rc of rs) {
        const K2 = make(a, rc, compact); court1 = K2;
        if (K2.rects.every(fits)) { court = K2; K2.rects.forEach(take); break search; }
        const bad = K2.rects.findIndex((q, i) => !fits(q, i)), q = K2.rects[bad];
        const w = ['hall', 'yard', 'granary', 'shed'][bad] + ' ' + (inRect(C.x, C.z, q, 3) ? 'on the centre' : whyNot(q, .6, K.gateLane - 1)); why[w] = (why[w] || 0) + 1; } }
    if (!court) problems.push('the princely court does not fit (' + Object.entries(why).sort((p, q) => q[1] - p[1]).slice(0, 4).map(([k, v]) => `${k} ×${v}`).join(', ') + ')');
    else { // one level: read at the hall on a terrace, between the hall and the yard on a slope (cut behind, filled in front)
      const [r0, r1] = court.rects; court.at = terrace.natural ? { x: (r0.x + r1.x) / 2, z: (r0.z + r1.z) / 2 } : r0; const h = terrace.level(court.at.x, court.at.z); court.rects.forEach(r => { r.lv = h + (r.raise || 0); });
      if (river) { const p = court.toW(0, court.yard1 + 1.2), b = river.bank(p.x, p.z); Bk.lanes.push({ kind: 'court', bank: b, hw: KB.laneHalf.side, pts: [p, Bk.hub[b]] }); } }   // its lane to its bank's hub
  }
  // the landmarks (params.landmarks, sites/slots.js): their slots right after the court, by their position rules
  const landmarks = [], lmLeft = [];
  { const LW = wantLandmarks(P.landmarks, S.landmarkK); problems.push(...LW.problems);
    if (LW.want.length) { const ls = streamOf(S, 'landmarks'), ways = palisade ? gates : (river ? gA : S.roads.length ? S.roads.map(r => r.a) : [gA[0]]).map(a => ring.frame(a));
      for (const L of LW.want) {
        const Q = placeLandmark(L, { cx, cz, ring, probe, rand: ls.rand, ways, lane: K.gateLane, Rin: a => palisade ? ring.R(a) + KR.innerReach - .4 : R, centre: { ...C, r: K.green },
          fits: q => insideOK(q, K.green + Math.min(L.w, L.d) / 2) && freeOK(q, L.gap) });
        if (Q) { landmarks.push(Q); take(Q); if (Q.rule !== L.at) notes.push(`${L.name}: placed by the rule "${Q.rule}" (no place by "${L.at}")`); } else lmLeft.push(L.name); } } }
  // the hitching post: inside, a little beside gate A
  let hitch = null;
  if (P.hitching && gA.length) {
    const KH = K.hitching;
    for (const da of [0, -.12, .12, -.25, .25, -.4]) { const th = gA[0] + (KH.da * Math.PI / 180) + da, p = polarAt(th, (palisade ? ring.R(th) : R) * KH.r), r = { ...p, w: KH.w, d: KH.d, ry: Math.atan2(-Math.cos(th), -Math.sin(th)) };
      if (insideOK(r) && freeOK(r, .8, K.gateLane - .5)) { hitch = { x: p.x, z: p.z, th }; take(r); break; } }
    if (!hitch) problems.push('the hitching post does not fit');
  }
  // the well, near the centre
  let well = null;
  { const w = streamOf(S, 'well');
    for (let t = 0; t < 40 && !well; t++) { const p = (river ? (a, d) => ({ x: C.x + Math.cos(a) * d, z: C.z + Math.sin(a) * d }) : polarAt)(w.rr(0, TAU), K.well.r + w.rr(-.5, 1)), r = { ...p, w: 2.4, d: 2.4, ry: 0 };
      if (insideOK(r) && freeOK(r, .6, K.gateLane - .8)) { well = { ...p, ry: w.rr(0, 3) }; take(r); } }
    if (!well) problems.push('the well does not fit'); }
  // on both banks the fire pit too has its place on the green, between the lanes (else it stands where the data says, or at the centre)
  let firePit = null;
  if (river) { const w = streamOf(S, 'firepit'); let best = null; for (let t = 0; t < 300; t++) { const a = w.rr(0, TAU), d = w.rr(2.2, K.green + .8), p = { x: C.x + Math.cos(a) * d, z: C.z + Math.sin(a) * d }, r = { ...p, w: 2.6, d: 2.6, ry: 0 }; if (taken.some(t => rectsOverlap(r, t, 1)) || !offWays(r, .1)) continue; if (!best || d < best.d) best = { p, d, r }; }
    if (best) { firePit = best.p; take({ ...best.r, soft: true }); } else problems.push('the fire pit does not fit'); }
  // houses: the mix by weight, the largest first, round the green facing the centre
  // (params.buildingSet: the types by its weights instead); the style's house proportions scale the footprints
  const hs = streamOf(S, 'houses'), nHouses = P.houses ?? hs.int(Z.houses[0], Z.houses[1]), mix = { ...K.houseMix, ...(P.houseMix || {}) }, want = [];
  const set = setFor(S.buildingSet, Object.keys(K.types)), HP = S.look?.house || { w: 1, d: 1 };
  for (let i = 0; i < nHouses; i++) { const kind = set ? null : pickWeighted(hs.rand, mix), type = set ? pickWeighted(hs.rand, set) : kind === 'house' ? pickWeighted(hs.rand, K.houseShare) : kind === 'longhouse' ? 'long' : kind, T = K.types[type];
    want.push({ type, w: hs.rr(T.w[0], T.w[1]) * HP.w, d: hs.rr(T.d[0], T.d[1]) * HP.d, smoke: (type === 'log' || type === 'long' || type === 'wattle') && hs.rand() < K.smoke, forge: type === 'workshop' && hs.rand() < .5, a: Math.round(hs.rr(0, 360)) }); }
  const wanted = want.slice(), placeOrder = want.filter((H, i) => !drop.includes(i)).sort((p, q) => q.w * q.d - p.w * p.d);
  const houses = [], left = [], r1 = a => (palisade ? ring.R(a) + KR.innerReach - 1.2 : R) * .98;
  // both banks: each its share, the smaller at least a third (villageBanks.js bankLeast), along its own lanes, the largest houses spread over both
  const least = river ? bankLeast(placeOrder.length) : 0, on = { 1: 0, '-1': 0 };
  if (river) { const other = hs.int(least, Math.max(least, Math.floor(placeOrder.length / 2))), share = { [Bk.green]: placeOrder.length - other, [-Bk.green]: other }, full = b => (on[b] + 1) / Math.max(share[b], .01);
    for (const H of placeOrder) { let ok = null; const first = full(1) <= full(-1) ? 1 : -1;
      for (const b of [first, -first]) for (let t = 0; t < 220 && !ok; t++) { const p = Bk.spot(b, H.w, H.d, hs, t / 220), q = { ...H, ...p, ry: p.ry + hs.rr(-.12, .12) }; if (river.bank(q.x, q.z) === b && insideOK(q, K.green + H.d / 2) && freeOK(q)) { ok = q; on[b]++; } }
      if (ok) houses.push(take(ok)); else left.push(H.type); }
    if (Math.min(on[1], on[-1]) < least) problems.push(`only ${Math.min(on[1], on[-1])} of ${placeOrder.length} houses on one of the banks (at least ${least})`); }
  else for (const H of placeOrder) { let ok = null;
    for (let t = 0; t < 260 && !ok; t++) { const a = hs.rr(0, TAU), r = hs.rr(K.green + 2 + H.d / 2, Math.max(K.green + 3, r1(a) - H.w / 2)), p = polarAt(a, r), q = { ...H, ...p, ry: facingTo(p, C) + hs.rr(-.12, .12) };
      if (insideOK(q, K.green + H.d / 2) && freeOK(q)) ok = q; }
    if (ok) houses.push(take(ok)); else left.push(H.type); }
  if (left.length) problems.push(`${left.length} of ${placeOrder.length} houses do not fit (${left.join(', ')}): the ring is full`);
  if (lmLeft.length) problems.push(`the landmark${lmLeft.length > 1 ? 's' : ''} ${lmLeft.join(', ')} ${lmLeft.length > 1 ? 'do' : 'does'} not fit`);
  const lop = river && Math.min(on[1], on[-1]) < least, fitted = { ok: !left.length && (!P.court || !!court) && !!well && !lmLeft.length && !lop && (!river || !!firePit), housesLeft: left.length, court: P.court ? !!court : null, well: !!well,
    why: [left.length && `${left.length} house${left.length > 1 ? 's' : ''}`, P.court && !court && 'the court', !well && 'the well', lop && 'the houses of one bank', river && !firePit && 'the fire pit', ...lmLeft].filter(Boolean).join(', ') };
  // gardens and log stacks among the houses
  const gardens = [], logStacks = [];
  for (let i = 0, n = size === 'small' ? 1 : hs.int(K.gardens[0], K.gardens[1]); i < n; i++) { let ok = null;
    for (let t = 0; t < 200 && !ok; t++) { const a = hs.rr(0, TAU), p = river ? Bk.spot(hs.rand() < .5 ? 1 : -1, K.garden.w, K.garden.d, hs, .3 + t / 200) : polarAt(a, hs.rr(K.green + 4, r1(a) - 3)), turn = river ? p.ry : facingTo(p, C), g = { ...p, w: K.garden.w, d: K.garden.d, ry: turn, rot: turn };
      if (insideOK(g, river ? K.green + 3 : null) && freeOK(g, 1.2)) ok = g; }
    if (ok) gardens.push(take(ok)); }
  for (let i = 0, n = size === 'small' ? 1 : K.logStacks; i < n; i++) { let ok = null;
    for (let t = 0; t < 120 && !ok; t++) { const a = hs.rr(0, TAU), p = river ? Bk.spot(hs.rand() < .5 ? 1 : -1, 2, 1.7, hs, t / 120) : polarAt(a, hs.rr(K.green + 3, r1(a) - 1)), l = { ...p, w: 2, d: 1.7, ry: river ? p.ry : facingTo(p, C) };
      if (insideOK(l, river ? K.green : null) && freeOK(l, 1)) ok = l; }
    if (ok) logStacks.push(take(ok)); }

  // outside: the training dummies beside gate A, the fields, jetties on a lake shore
  const outer = a => (palisade ? ring.R(a) : R);
  const outside = (x, z, gap = 2) => probe.clearance(x, z, gap + 1) > gap && probe.edge(x, z) > 4 && (S.others || []).every(o => Math.hypot(x - o.x, z - o.z) > o.r);
  const dummies = [];
  if (P.dummies && gA.length) { const KD = K.dummies;
    for (const da of [0, -.15, .15, -.3, .3, -.5, .5, -.7]) { const a = gA[0] + KD.da * Math.PI / 180 + da, base = outer(a) + KD.r, out = [];
      for (let i = 0; i < KD.count; i++) { const t = (i - (KD.count - 1) / 2) * KD.spread, rr = base + ((i * 7) % 3 - 1) * 1.4, x = cx + Math.cos(a) * rr - Math.sin(a) * t, z = cz + Math.sin(a) * rr + Math.cos(a) * t; out.push([x, z]); }
      if (out.every(([x, z]) => outside(x, z, 1.5) && Math.abs(probe.h(x + .7, z) - probe.h(x - .7, z)) < .5 && Math.abs(probe.h(x, z + .7) - probe.h(x, z - .7)) < .5)) { dummies.push(...out); break; } }
    if (!dummies.length) problems.push('the training dummies do not fit'); }
  const fields = [], KF = K.fields, fs = streamOf(S, 'fields'), roadAs = S.roads.map(r => r.a), dumA = dummies.length ? Math.atan2(dummies[0][1] - cz, dummies[0][0] - cx) : null;
  // both banks: off everything there is, the lanes, the roads' ways to the village, and high enough over the river
  const roadLines = river ? S.roads.filter(r => r.p).map(r => { const b = Bk.bankOf(r.p), e = Bk.exits.filter(q => q.bank === b).sort((p, q) => angDist(p.a, r.a) - angDist(q.a, r.a))[0]; return e && [e.outer, r.p]; }).filter(Boolean) : [];
  const fieldOK = q => !river || ([...corners(q), q].every(p => river.clear(p.x, p.z) > KB.field && probe.h(p.x, p.z) > probe.wl(p.x, p.z) + KB.margin + .3) && !taken.some(t => rectsOverlap(q, t, 1.5)) && roadLines.every(([a, b]) => rectSegGap(q, a, b) > KB.roadside) && offWays(q, 1.5));
  for (let g = 0, n = P.fields ?? fs.int(Z.fields[0], Z.fields[1]), tries = 0; fields.length < n && tries < (river ? 240 : 60); tries++) {
    const a = fs.rr(0, TAU); if (gA.some(q => angDist(q, a) < .5) || roadAs.some(q => angDist(q, a) < .35) || (dumA != null && angDist(dumA, a) < .4)) continue;
    const len = fs.rr(KF.length[0], KF.length[1]), wid = fs.rr(KF.width[0], KF.width[1]), s0 = fs.rr(KF.from, Math.max(KF.from, KF.to - len)), F = ring.frame(a), mid = F.at((palisade ? 0 : 0) + s0 + len / 2);
    const ry = Math.atan2(F.nx, F.nz), k = Math.min(n - fields.length, 1 + fs.int(0, 2)), crop = fs.pick(KF.crops), group = [];
    for (let i = 0; i < k; i++) { const t = (i - (k - 1) / 2) * (wid + KF.gap), q = { x: mid.x - F.nz * t, z: mid.z + F.nx * t, w: wid, d: len, ry, crop: i === 1 ? fs.pick(KF.crops) : crop };
      const cs = corners(q), dh = Math.abs(probe.h(cs[0].x, cs[0].z) - probe.h(cs[2].x, cs[2].z)) / Math.hypot(wid, len);
      if (cs.every(p => outside(p.x, p.z, 3) && (!palisade || ring.s(p.x, p.z) > KR.outerReach + 1.5)) && outside(q.x, q.z, 3) && dh < KF.maxSlope && ![...fields, ...group].some(f => rectsOverlap(f, q, 1))
        && dummies.every(([x, z]) => !inRect(x, z, q, 4)) && fieldOK(q)) group.push(q); }
    fields.push(...group);
  }
  const jetties = [];
  { const lakeAs = []; for (let i = 0; i < 72; i++) { const a = i / 72 * TAU, hit = probe.ray(cx, cz, a, outer(a) + 18); if (hit?.kind === 2) lakeAs.push({ a, d: hit.d }); }
    if (lakeAs.length && (P.waterfront || P.style === 'lake' || ring.side(lakeAs[0].a).lake > .3)) {   // style 'lake': the old name of waterfront
      const js = streamOf(S, 'jetties'), n = Math.min(lakeAs.length, js.int(K.jetty.count[0], K.jetty.count[1]));
      for (let i = 0; i < n; i++) { const L = lakeAs[Math.floor((i + .5) / n * lakeAs.length)], dx = Math.cos(L.a), dz = Math.sin(L.a), len = js.rr(K.jetty.length[0], K.jetty.length[1]);
        const x0 = cx + dx * (L.d - 1.2), z0 = cz + dz * (L.d - 1.2), end = { x: x0 + dx * len, z: z0 + dz * len };
        if (probe.obstacle(end.x, end.z) === 2) jetties.push({ x0, z0, dx, dz, len, w: K.jetty.width, y: probe.wl(end.x, end.z) + K.jetty.deck }); } } }

  // the earthworks (palisaded villages): rampart, ditch (none on a river side: the river is the moat), causeways and steps at the gates
  const profile = (s, wd) => { const Cr = KR.crest, D = KR.ditchDepth;
    if (s < -3.2) return 0; if (s < -.8) return Cr * smooth(-3.2, -.8, s); if (s < .8) return Cr;
    const ditch = s < 2.0 ? lerp(Cr, -D, smooth(.8, 2.0, s)) : s < 2.5 ? -D : s < 4.4 ? lerp(-D, 0, smooth(2.5, 4.4, s)) : 0;
    return lerp(Cr * (1 - smooth(.8, 3.4, s)), ditch, wd); };
  const ringOffset = (x, z) => { if (!palisade) return 0; const I = ring.info(x, z, ring.reach + 8); if (I.s < -4.5 || I.s > 5) return 0;
    const sd = sideOf(I.a), wd = 1 - Math.max(sd.water, sd.lake), ww = 1 - sd.lake, base = profile(I.s, wd) * ww;
    const T = KR.towerHalf, Cr = KR.crest, half = Math.abs(I.s) < T + .2 ? T + .1 : KR.causewayHalf, cw = (1 - smooth(half, half + .9, I.lat)) * ww;
    if (cw <= 0) return base;
    const cause = I.s < -T - 1.9 ? 0 : I.s < -T ? lerp(0, Cr, (I.s + T + 1.9) / 1.9) : I.s < T ? Cr : I.s < T + KR.steps * KR.stepRun ? lerp(Cr, 0, (I.s - T) / (KR.steps * KR.stepRun)) : 0;
    return lerp(base, cause, cw); };
  const flatOut = palisade ? KR.outerReach + .6 : 3, blend = K.terrace.blend, far = ring.reach + Math.max(blend + 6, KF.to + 4);
  const fieldAt = (x, z, pad = 0) => fields.some(f => inRect(x, z, f, pad));
  const sOf = (x, z) => ring.s(x, z);
  const nearSite = (x, z, pad) => { const dx = x - cx, dz = z - cz; return dx * dx + dz * dz < (ring.reach + pad) ** 2; };

  const crossings = gates.filter(G => G.span).map(G => gateBridge(S, G, G.span, rside.half, terrace.level(G.P.x, G.P.z) + KR.crest + .12));   // a river gate's bridge is a crossing of the world
  return {
    crossings, prefab: 'village', id: S.id, name: S.name, x: cx, z: cz, size, palisade, ring, gates, R: meanR, reach: far, terrace, K, problems, notes, fit: fitted, want: wanted,
    houses, court, well, gardens, logStacks, hitch, dummies, fields, jetties, puddles: palisade ? KR.puddles : 0, landmarks, look: S.look,
    ...(river ? { at: { x: S0.x, z: S0.z }, river, banks: Bk, firePit } : {}),
    settlement: { radius: (palisade ? meanR : R) + 7 },
    sideAt: a => ({ wall: wallW(a), ditch: ditchW(a) }),
    // terrain: the terrace (blended out to the natural ground) + the earthworks; never into a river's channel or a lake (the
    // terrace fades into the natural bank over KS.river / KS.lake from the water)
    // on both banks: nor lower than the river's level (wl) + KB.margin, except the way down to the ford, never under the water either
    stamp(h, x, z, rd, ld, rhw, wl) {
      const dx = x - cx, dz = z - cz; if (dx * dx + dz * dz > far * far) return h;
      const s = sOf(x, z), w = smooth(flatOut, flatOut + blend, s), keep = (river ? smooth(rhw + KB.shore[0], rhw + KB.shore[1], rd) * smooth(wl, wl + .6, h) : smooth(rhw + 1.5, rhw + KS.river, rd)) * smooth(1, KS.lake, ld);
      if (river) return Math.max(Bk.lower(x, z, Math.max(lerp(h, lerp(terrace.level(x, z), h, w) + ringOffset(x, z), keep), Math.min(h, wl + KB.margin))), Math.min(h, wl + KB.foot));
      if (keep <= 0) return h;
      return lerp(h, lerp(terrace.level(x, z), h, w) + ringOffset(x, z), keep);
    },
    pads: [...houses.map(H => ({ x: H.x, z: H.z, hw: H.w / 2 + .6, hd: H.d / 2 + .6, rot: H.ry })), ...landmarks.map(L => ({ x: L.x, z: L.z, hw: L.w / 2 + .6, hd: L.d / 2 + .6, rot: L.ry })), ...gardens.map(G => ({ x: G.x, z: G.z, hw: G.w / 2 + .4, hd: G.d / 2 + .4, rot: G.ry })),
           ...(court ? [1, 0, 2, 3].map(i => court.rects[i]).map(r => ({ x: r.x, z: r.z, hw: r.w / 2, hd: r.d / 2, rot: r.ry, raise: r.raise, at: court.at })) : []),   // the court: one level: the yard, the raised hall, then the granary and the shed (a later pad wins where they overlap)
           // on a slope also the well (the gate towers stand on their footings, KR.footing)
           ...(terrace.natural && well ? [{ x: well.x, z: well.z, hw: 1.3, hd: 1.3, rot: 0 }] : []), ...(terrace.natural && firePit ? [{ x: firePit.x, z: firePit.z, hw: 1.3, hd: 1.3, rot: 0 }] : [])],
    // on a slope: the lanes (from each gate, an open village's road ends) eased where they cross the pads' banks
    ramps: river ? (terrace.natural ? Bk.lanes.map(l => ({ pts: ['gate', 'side'].includes(l.kind) ? l.pts.slice().reverse() : l.kind === 'ford' ? [Bk.F.at(l.bank, 2.5), l.pts[1]] : l.pts })) : []) : terrace.natural ? (palisade ? gates.map(G => ({ a: G.inner, b: C })) : S.roads.map(r => ({ a: roadEnd(r.a), b: C }))) : [],
    // ground colours: trampled ground in the middle, tilled garden soil, the fields' strips; the earthworks' own colours
    paint(c, x, z, Cl, noise) {
      if (!nearSite(x, z, KF.to + 6)) return;
      const dv = Math.hypot(x - cx, z - cz), Rm = palisade ? meanR : R;
      if (river) {   // the green and the lanes on both banks
        c.lerp(Cl.dirt, (1 - smooth(K.green * .7, K.green * 1.5, Math.hypot(x - C.x, z - C.z))) * smooth(.36, .6, noise.fbm(x * .16, z * .16, 2)) * .6);
        c.lerp(Cl.path, (1 - smooth(-.5, 1.1, Bk.laneDist(x, z) + (noise.vnoise(x * .5, z * .5) - .5) * .9)) * .85); }
      else c.lerp(Cl.dirt, (1 - smooth(Rm * .5, Rm * .72, dv)) * smooth(.42, .62, noise.fbm(x * .16, z * .16, 2)) * .55);
      for (const G of gardens) { const r = { ...G }, [gx, gz] = [x, z], d = Math.min(G.w / 2 - Math.abs(localX(r, gx, gz)), G.d / 2 - Math.abs(localZ(r, gx, gz))); if (d > -.4) c.lerp(Cl.mud, smooth(-.3, .6, d) * .9); }
      for (const F of fields) { const lx = localX(F, x, z), lz = localZ(F, x, z), e = Math.min(F.w / 2 - Math.abs(lx), F.d / 2 - Math.abs(lz)); if (e < -.6) continue;
        const furrow = .5 + .5 * Math.sin(lx * TAU / KF.furrow), m = smooth(-.5, .8, e) * (.85 + .15 * noise.vnoise(x * .4, z * .4));
        if (F.crop === 'tilled') c.lerp(Cl.field, m * .9).lerp(Cl.mud, m * furrow * .35);
        else if (F.crop === 'green') c.lerp(Cl.lush, m * .55).lerp(Cl.field, m * furrow * .3);
        else c.lerp(Cl.straw, m * .75).lerp(Cl.thatch, m * furrow * .3); }
    },
    earthworks(x, z) { if (!palisade) return 0; const I = ring.info(x, z, ring.reach + 8); if (I.s > 900) return 0; return smooth(-4.4, -3.4, I.s) * (1 - smooth(4.6, 5.6, I.s)) * wallW(I.a); },
    paintEarthworks(c, x, z, Cl) {
      if (!palisade) return 0; const I = ring.info(x, z, ring.reach + 8); if (I.s > 900) return 0;
      const sd = sideOf(I.a), ww = 1 - sd.lake, w = smooth(-4.4, -3.4, I.s) * (1 - smooth(4.6, 5.6, I.s)) * ww; if (w <= 0) return 0;
      const rp = profile(I.s, 1 - Math.max(sd.water, sd.lake));
      c.lerp(Cl.grassShade, smooth(.4, 1.0, I.s) * (1 - smooth(4, 4.8, I.s)) * .7 * w);   // grassy ditch sides
      c.lerp(Cl.mud, smooth(-.55, -1.0, rp) * w);                                        // muddy ditch bottom
      c.lerp(Cl.path, (1 - smooth(1.1, 1.7, I.lat)) * w * .9);                           // causeways & gate passages
      return w;
    },
    water: null,
    deckAt(x, z) { for (const J of jetties) { const ox = x - J.x0, oz = z - J.z0, t = ox * J.dx + oz * J.dz, l = Math.abs(-ox * J.dz + oz * J.dx); if (t > -.3 && t < J.len + .2 && l < J.w / 2) return J.y; } return null; },
    // placement: a clearing round the village, no trees on the earthworks, no rocks inside, nothing on the fields
    forest: (x, z) => !nearSite(x, z, 40) ? 1 : smooth(palisade ? 8 : 4, palisade ? 19 : 14, sOf(x, z)) * (fields.length ? 1 - (fieldAt(x, z, 3) ? 1 : 0) : 1),
    exclude: (x, z) => nearSite(x, z, KF.to + 4) && (sOf(x, z) <= (palisade ? 6 : 2) || fieldAt(x, z, 1)),
    treeOut: (x, z) => nearSite(x, z, KF.to + 4) && (sOf(x, z) <= (palisade ? 8 : 4) || fieldAt(x, z, 1.5)),
    bushOut: (x, z) => nearSite(x, z, KF.to + 4) && fieldAt(x, z, 1),
    // roads: the anchors; keep off the buildings and the earthworks (the gates are their only way in)
    anchor(name, inside, way = {}) {
      if (river) return Bk.anchor(name, inside, way, court && court.toW(0, court.yard1 + 1.2));
      const to = p => palisade ? byGates(S, gates, p, way) : [{ p }];
      if (name === '' || name === 'market') return to(C);
      if (name === 'court' && court) return to(court.toW(0, court.yard1 + 1.2));
      const m = /^gate-([a-h])$/.exec(name); if (!m) return null;
      const i = m[1].charCodeAt(0) - 97;
      if (!palisade) return [{ p: roadEnd(gA[i] ?? gA[0]) }];
      const G = gates[i]; if (!G) return null;
      return inside ? [{ p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }];
    },
    roadBad(x, z) {
      if (river && nearSite(x, z, KF.to + 4) && fieldAt(x, z, 2.5)) return true;   // (the fields lie farther out than the rest)
      if (!nearSite(x, z, 8)) return false;
      for (const H of houses) if (inRect(x, z, H, 1.2)) return true;
      for (const L of landmarks) if (inRect(x, z, L, 1.2)) return true;
      if (court) for (const r of court.rects) if (inRect(x, z, r, .6)) return true;
      for (const G of gardens) if (inRect(x, z, G, 1)) return true;
      if (well && Math.hypot(x - well.x, z - well.z) < 2) return true;
      if (firePit && Math.hypot(x - firePit.x, z - firePit.z) < 2) return true;
      if (palisade) { const I = ring.info(x, z); if (I.s > -3.4 && I.s < 5 && wallW(I.a) > .5) return true; }
      return false;
    },
    roadKeep(x, z) { if (!palisade || !nearSite(x, z, 9)) return 1; const s = sOf(x, z); return 1 - smooth(-5.5, -3.6, s) * (1 - smooth(5, 7, s)); },
    // the walk grid: the rampart band is blocked except the gate passages
    walk(x, z) {
      if (!palisade || !nearSite(x, z, 6)) return -1; const I = ring.info(x, z); if (I.s < -4.5 || I.s > 5) return -1;
      const sd = sideOf(I.a); if (sd.lake > .5) return -1;
      const out = lerp(1.2, 4.4, 1 - sd.water); let r = -1;
      if (I.s > -3.2 && I.s < out) r = 1;
      if (I.lat < KR.passageHalf + .1 && I.s > -4 && I.s < out + .2) r = 0;
      return r;
    },
    roomy(x, z) { if (!palisade || !nearSite(x, z, 8)) return false; const I = ring.info(x, z); return I.lat < KR.passageHalf + .6 && I.s > -6.5 && I.s < 7; },
    // the map: the palisade line and the footprints
    wallAt(x, z) { if (!palisade || !nearSite(x, z, 2)) return false; const I = ring.info(x, z); return Math.abs(I.s) < .45 && I.lat > KR.passageHalf + .2 && wallW(I.a) > .5; },
    mapShapes() {
      const out = [];
      for (const F of fields) out.push({ kind: 'field', ...F });
      for (const G of gardens) out.push({ kind: 'garden', x: G.x, z: G.z, w: G.w, d: G.d, ry: G.ry });
      if (court) { const r = court.rects; out.push({ kind: 'yard', ...r[1] }); for (const q of [r[0], r[2], r[3]]) out.push({ kind: 'building', x: q.x, z: q.z, w: q.w - .8, d: q.d - .6, ry: q.ry }); }
      for (const H of houses) out.push({ kind: 'building', x: H.x, z: H.z, w: H.w, d: H.d, ry: H.ry });
      for (const L of landmarks) out.push({ kind: 'tower', x: L.x, z: L.z, w: L.w, d: L.d, ry: L.ry, landmark: L.kind });
      for (const G of gates) out.push({ kind: 'tower', x: G.crest.x, z: G.crest.z, w: KR.towerHalf * 2, d: KR.towerHalf * 2, ry: Math.atan2(G.dx, G.dz) });
      for (const J of jetties) out.push({ kind: 'deck', x: J.x0 + J.dx * J.len / 2, z: J.z0 + J.dz * J.len / 2, w: J.w, d: J.len, ry: Math.atan2(J.dx, J.dz) });
      return out;
    },
  };
}
const localX = (r, x, z) => { const dx = x - r.x, dz = z - r.z, c = Math.cos(r.ry), s = Math.sin(r.ry); return dx * c - dz * s; };
const localZ = (r, x, z) => { const dx = x - r.x, dz = z - r.z, c = Math.cos(r.ry), s = Math.sin(r.ry); return dx * s + dz * c; };

export default { id: 'village', plan: planVillage };
