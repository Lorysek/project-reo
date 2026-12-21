// The `town` prefab (ARCHITECTURE-WORLD.md §9.2), from Lhota: a fortified town on its own terrace (the hilltop where the layers
// paint a hill), a rampart with a palisade and a wall-walk, a moat (water-filled, dry, or the river / lake itself on that side),
// gate towers with moat bridges, a market with stalls and a well, houses, workshops, storage pits, woodpiles, gardens, an
// optional princely court with its own enclosure on the highest ground, a cart outside the last gate. plan() is deterministic and
// pure (no three.js, no CONFIG: K = CONFIG.sites.town). The terrain adapts as the village's does (makeTerrace): a stepped town
// (2–3 terraces) cannot hold water in its moat, so it gets a dry ditch. Robust as the village (DESIGN.md §8.0): the court first,
// on the best free sector (clear of the gate streets and the market, high, away from the water; params.courtAt overrides the
// direction); the house and workshop counts come from the ring's own area, and when they or the court do not fit the same buildings
// are laid out again on a ring grown up to K.grow.max[size]; only there are the lowest-priority ones left out, and reported.
import { clamp, lerp, smooth } from '../utils/math.js';
import { angDist, ellipseShape, makeRing, ringLimits } from './ring.js';
import { makeTerrace, padGap } from './terrace.js';
import { corners, facingTo, inRect, pickWeighted, rectSegDist, rectsOverlap } from './place.js';
import { setFor } from './style.js';
import { placeLandmark, wantLandmarks } from './slots.js';
import { fitRing, gateAngles, streamOf, widestGap } from './village.js';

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
  while (L.fit.left > 0) {   // at the largest ring: leave out the lowest-priority buildings until the rest fit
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
function layoutTown(S, K, size, g, plan) {
  const P = S.params || {}, probe = S.probe, cx = S.x, cz = S.z, C0 = { x: cx, z: cz }, KR = K.ring, LM = KR.moat, problems = [], notes = [], noise = S.noise, Z = K.sizes[size];
  const gs = streamOf(S, 'gates'), nGates = clamp(Math.round(P.gateAt?.length || (P.gates ?? gs.int(2, 3))), 2, 4);
  const gA = gateAngles(S, nGates, S.rot + gs.rr(0, TAU), gs, K.minGateGap * Math.PI / 180);
  const rg = streamOf(S, 'ring'), R = (P.r ?? Z.ring) * rg.rr(.97, 1.03) * g;
  // by a lake the ring keeps off the shore's fade into the natural bank (KS.lake); on a river the wall runs on the bank (bankGap)
  const KS = K.terrace.shore;
  const lim = ringLimits(probe, cx, cz, R * 1.9, k => k === 1 ? KR.bankGap : k === 2 ? Math.max(KR.shoreGap, KS.lake + 1) : KR.lip + 6);
  const fit = fitRing(S, R, [K.aspect[0], (K.aspect[0] + K.aspect[1]) / 2, K.aspect[1]], K.wobble, lim, rg, P.court && P.courtAt == null ? widestGap(gA, S.rot) : null);
  const ring = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind, gates: gA, gateReach: 14 });
  const wallW = a => 1 - ring.side(a).lake, ditchW = a => 1 - Math.max(ring.side(a).water, ring.side(a).lake);
  const meanR = Math.sqrt(ring.area / Math.PI), Rt = ring.reach + KR.lip;
  const terrace = makeTerrace(probe.plane(cx, cz, Rt), cx, cz, Rt, K.terrace, probe);
  // pads at different heights stay apart by their banks (their real levels: the plateau with the court's mound, the court one level)
  // on a slope a building keeps room for its pad's bank from the rampart (about the bank's run) and from the streets (where a deep
  // cut's bank would reach them)
  const bankRoom = r => terrace.natural ? 1.5 * (terrace.grade * (r.w + r.d) / 4 + .2) / Math.max(.2, S.padK.bankSlope - .3) : 0, laneRoom = r => Math.max(0, bankRoom(r) - 1.5);
  const lvAt = r => r.lv ?? plateauAt(r.x, r.z), sep = (r, t, gap) => terrace.natural ? Math.max(gap, padGap(lvAt(r), lvAt(t), S.padK.bankSlope, S.padK.gapBase)) : gap;
  const moat = ['none', 'dug', 'river', 'lake'].includes(P.moat) ? P.moat : (lim.kind.some(k => k === 1) ? 'river' : lim.kind.some(k => k === 2) ? 'lake' : 'dug');
  if ((moat === 'river' && !lim.kind.some(k => k === 1)) || (moat === 'lake' && !lim.kind.some(k => k === 2))) problems.push(`moat "${moat}": no ${moat} beside the town`);
  const wet = moat !== 'none' && !terrace.natural;   // water stands only in a moat round a level terrace
  if (moat !== 'none' && !wet) problems.push(`sloping ground (${(Math.atan(terrace.slope) * 180 / Math.PI).toFixed(0)}°): a dry ditch instead of the moat`);
  const depth = wet ? LM.depth : LM.dryDepth;

  // the gates: tower (its outer face meets the moat), inner and outer ends of the passage
  const gates = ring.gates.map(G => ({ ...G, tower: G.at(KR.bridge.from - KR.towerHalf), inner: G.at(KR.rampart[0] - 1.6), outer: G.at(KR.lip + 1.2), ditch: ditchW(G.a) > .5 }));
  // silted stretches of a wet moat (never by the gates)
  const siltAt = a => { if (!wet) return 0; const n = noise.vnoise(Math.cos(a) * LM.silt.scale + 31.3 + S.salt, Math.sin(a) * LM.silt.scale + 7.7);
    let g = 1; for (const G of gates) g = Math.min(g, smooth(.12, .22, angDist(a, G.a))); return smooth(1 - LM.silt.share - .07, 1 - LM.silt.share + .07, n) * g; };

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
    const mR = Z.market + meanR * .06 + 1.5, streets = gates.map(G => [G.inner, C0]);
    const bad = K2 => {
      for (let t = 0; t < 32; t++) { const q = K2.fenceAt(t / 32 * TAU); if (ring.s(q.x, q.z) > KR.rampart[0] - 1.2) return 'fence outside the ring'; }
      for (const [a, b] of streets) { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
        for (let k = 0; k <= n; k++) if (K2.fenceIn(a.x + (b.x - a.x) * k / n, a.z + (b.z - a.z) * k / n, K.street / 2 + .3)) return 'over a gate street'; }
      for (let t = 0; t < 16; t++) if (K2.fenceIn(cx + Math.cos(t / 16 * TAU) * mR, cz + Math.sin(t / 16 * TAU) * mR)) return 'over the market';
      if (terrace.natural && K2.rects.some(r => streets.some(([a, b]) => rectSegDist(r, a, b) < K.street / 2 + laneRoom(r)))) return 'its bank over a gate street';
      return null; };
    for (let i = 0; i < 48; i++) { const a = i / 48 * TAU; if (ring.side(a).lake > .2) { tally('on the lake side'); continue; }
      const gc = gates.reduce((m, G) => Math.min(m, angDist(G.a, a)), Math.PI);
      for (const f of [KC.r, KC.r - .08, KC.r + .06, KC.r - .16, KC.r + .12, KC.r - .24]) { const K2 = placeCourt(a, f), b = bad(K2); if (b) { tally(b); continue; }
        // on a slope above or below the centre (its long side, tangent to the ring, along the contour: the least cut and fill), else
        // the highest ground
        const lie = terrace.natural ? Math.abs(Math.cos(a - Math.atan2(terrace.uz, terrace.ux))) * 4 : probe.h(K2.x, K2.z);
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

  // the market: an open square near the centre with stalls round its edge and a well
  const ms = streamOf(S, 'market'), market = P.market === false ? null : (() => { const a = ms.rr(0, TAU), d = ms.rr(0, meanR * .06);
    return { x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, r: Z.market }; })();
  const centre = market || C0, taken = [], reserve = S.reserve || [];
  let stalls = [], well = market ? { x: market.x + Math.cos(ms.rr(0, TAU)) * market.r * .45, z: market.z + Math.sin(ms.rr(0, TAU)) * market.r * .45 } : null;
  { // the well off the streets (the gates' and the court's to the market): tried again in its own stream
    const streetsIn = [...gates.map(G => G.inner), ...(court ? [court.gate] : [])], onStreet = p => streetsIn.some(a => rectSegDist({ ...p, w: 2.6, d: 2.6, ry: 0 }, a, market) < K.street / 2 + .6);
    const wr = streamOf(S, 'well'); for (let t = 0; well && onStreet(well) && t < 24; t++) { const a = wr.rr(0, TAU), d = market.r * wr.rr(.3, .6); well = { x: market.x + Math.cos(a) * d, z: market.z + Math.sin(a) * d }; } }
  if (well) taken.push({ ...well, w: 2.6, d: 2.6, ry: 0 });
  // the stalls round the square; where the streets leave too little of its edge (many gates), the square widens (+1.5, +3) while the
  // court's enclosure stays clear of it
  if (market) for (const more of [0, 1.5, 3]) {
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
  taken.push(...stalls);
  // the streets: each gate to the market, the court's gate to the market
  const lanes = gates.map(G => [G.inner, centre]); if (court) lanes.push([court.gate, centre]);
  const inside = r => corners(r).every(p => ring.s(p.x, p.z) < KR.rampart[0] - 1.2 - bankRoom(r)) && (!market || corners(r).every(p => Math.hypot(p.x - market.x, p.z - market.z) > market.r + 1));
  const free = (r, gap) => !taken.some(t => rectsOverlap(r, t, sep(r, t, gap))) && lanes.every(([a, b]) => rectSegDist(r, a, b) > K.street / 2 + laneRoom(r)) && (!court || corners(r, .8).every(p => !court.fenceIn(p.x, p.z, 1)))
    && reserve.every(q => !inRect(q.x, q.z, r, q.r)) && (!terrace.natural || !court || !court.rects.some(t => rectsOverlap(r, t, sep(r, t, 0))))   // the court's pads too
    && probe.clearance(r.x, r.z, K.waterGap + 3) > K.waterGap;
  if (market && stalls.length < Z.stalls) problems.push(`${Z.stalls - stalls.length} of ${Z.stalls} stalls do not fit (the streets cross the market)`);
  // the landmarks (params.landmarks, sites/slots.js): their slots before the houses, by their position rules
  const landmarks = [], lmLeft = [];
  { const LW = wantLandmarks(P.landmarks, S.landmarkK); problems.push(...LW.problems);
    if (LW.want.length) { const ls = streamOf(S, 'landmarks');
      for (const L of LW.want) {
        const Q = placeLandmark(L, { cx, cz, ring, probe, rand: ls.rand, ways: gates, lane: K.street / 2 + .4, Rin: a => ring.R(a) + KR.rampart[0] - 1.2,
          centre: market ? { x: market.x, z: market.z, r: market.r } : { ...C0, r: 4 }, fits: q => inside(q) && free(q, L.gap) });
        if (Q) { landmarks.push(Q); taken.push(Q); if (Q.rule !== L.at) notes.push(`${L.name}: placed by the rule "${Q.rule}" (no place by "${L.at}")`); } else lmLeft.push(L.name); } } }
  if (lmLeft.length) problems.push(`the landmark${lmLeft.length > 1 ? 's' : ''} ${lmLeft.join(', ')} ${lmLeft.length > 1 ? 'do' : 'does'} not fit`);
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
  const houses = sample('houses', count('houses', D.houses), () => { const type = set ? pickWeighted(hs.rand, set) : hs.rand() < K.longShare ? 'long' : pickWeighted(hs.rand, K.houseShare), T = K.types[type];
    return { kind: 'house', need: true, type, w: hs.rr(T.w[0], T.w[1]) * HP.w, d: hs.rr(T.d[0], T.d[1]) * HP.d, smoke: type === 'long' || hs.rand() < K.smoke * (type === 'pit' ? 0 : 1), a: Math.round(hs.rr(0, 360)) }; }, K.houseGap);
  const workshops = sample('workshops', noWorkshops ? 0 : count('workshops', D.workshops), i => ({ kind: 'workshop', need: true, w: hs.rr(4.2, 4.6), d: hs.rr(3.2, 3.4), forge: i % 2 === 0, a: Math.round(hs.rr(0, 360)) }), K.houseGap);
  const gardens = sample('gardens', count('gardens', D.gardens), () => ({ kind: 'garden', w: hs.rr(5, 6), d: hs.rr(3.6, 4) }), 1.2).map(G => ({ ...G, rot: G.ry }));
  const pits = sample('pits', count('pits', D.pits), () => ({ kind: 'pit', w: 2.2, d: 2.2 }), .8);
  const woodpiles = sample('woodpiles', count('woodpiles', D.woodpiles), () => ({ kind: 'woodpile', w: 2.2, d: 1.8 }), .8).map(W => ({ ...W, ry: W.ry + Math.PI / 2 }));
  const nLeft = left.house + left.workshop;
  if (nLeft) problems.push(`${[left.house && `${left.house} houses`, left.workshop && `${left.workshop} workshops`].filter(Boolean).join(' and ')} do not fit: the ring is full`);
  for (const [k, n] of Object.entries(short)) notes.push(`${n} of ${counts[k]} ${k === 'pits' ? 'storage pits' : k} left out (no room)`);
  const fitted = { ok: !nLeft && (!P.court || !!court) && !lmLeft.length, left: nLeft, court: P.court ? !!court : null,
    why: [nLeft && `${nLeft} building${nLeft > 1 ? 's' : ''}`, P.court && !court && 'the court', ...lmLeft].filter(Boolean).join(', ') };
  // the cart: outside the last gate, beside its road
  const cart = (() => { const G = gates[gates.length - 1], q = G.at(KR.lip + K.cart.at), sx = -G.dz, sz = G.dx;
    for (const side of [K.cart.side, -K.cart.side]) { const p = { x: q.x + sx * side, z: q.z + sz * side }; if (probe.clearance(p.x, p.z, 3) > 2) return { ...p, ry: Math.atan2(G.dx, G.dz) + .35 }; }
    return null; })();
  // the moat bridges: from the tower's outer face to the counterscarp (only where the moat is dug)
  const bridges = gates.filter(G => G.ditch).map(G => { const B = KR.bridge, a = G.at(B.from), b = G.at(B.to);
    return { g: G.i, x0: a.x, z0: a.z, ax: G.dx, az: G.dz, len: B.to - B.from, hw: KR.passageHalf, cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2, y0: plateauAt(a.x, a.z) + .12, y1: plateauAt(b.x, b.z) + .12 }; });
  const deckAt = (x, z) => { for (const Bd of bridges) { const ox = x - Bd.x0, oz = z - Bd.z0, t = ox * Bd.ax + oz * Bd.az, l = -ox * Bd.az + oz * Bd.ax;
    if (t < -.2 || t > Bd.len + .2 || Math.abs(l) > Bd.hw) continue; const u = clamp(t / Bd.len, 0, 1); return lerp(Bd.y0, Bd.y1, u) + KR.bridge.rise * Math.sin(Math.PI * u); } return null; };

  // the earthworks relative to the plateau: rampart, moat (rounded bottom), counterscarp; cut for the gate passages
  const earthworks = (s, lat, a) => {
    const Cr = KR.crest, [r0, r1] = KR.rampart, silt = siltAt(a), Dp = lerp(depth, LM.silt.depth, silt), dw = ditchW(a);
    let h, ditch;
    if (s < r0) h = 0; else if (s < r1) h = Cr * smooth(r0, r1, s); else h = Cr;
    if (s < LM.inner[0]) ditch = h;
    else if (s < LM.inner[1]) ditch = lerp(Cr, -Dp, smooth(LM.inner[0], LM.inner[1], s));
    else if (s < LM.outer[0]) ditch = -Dp - (wet ? .25 * Math.sin(Math.PI * (s - LM.inner[1]) / (LM.outer[0] - LM.inner[1])) * (1 - silt) : 0);
    else if (s < LM.outer[1]) ditch = lerp(-Dp, 0, smooth(LM.outer[0], LM.outer[1], s)); else ditch = 0;
    if (s >= LM.inner[0]) h = lerp(Cr * (1 - smooth(LM.inner[0], LM.inner[0] + 3, s)), ditch, dw);   // no ditch where the water guards the town
    if (s < LM.inner[0]) { const cw = 1 - smooth(KR.towerHalf - .2, KR.towerHalf + .9, lat); h = lerp(h, 0, cw); }
    return h * wallW(a);
  };
  const flankWidth = a => { let w = lerp(K.flank.slope[0], K.flank.slope[1], noise.vnoise(Math.cos(a) * 1.7 + 11 + S.salt, Math.sin(a) * 1.7 + 3));
    for (const G of gates) w = lerp(w, K.flank.gentle.width, 1 - smooth(0, K.flank.gentle.spread / ring.R(G.a), angDist(a, G.a))); return w; };
  const far = Rt + K.flank.gentle.width + 6;
  const near = (x, z, pad) => { const dx = x - cx, dz = z - cz; return dx * dx + dz * dz < (ring.reach + pad) ** 2; };
  const info = (x, z) => ring.info(x, z, far);
  const rect = (o, pad = .6) => ({ x: o.x, z: o.z, hw: o.w / 2 + pad, hd: o.d / 2 + pad, rot: o.ry });
  // where a street from p meets the market: its edge (the square inside is open ground), or the centre without a market
  const streetEnd = p => { if (!market) return centre; const d = Math.hypot(p.x - market.x, p.z - market.z) || 1, k = Math.min(1, market.r * .5 / d); return { x: market.x + (p.x - market.x) * k, z: market.z + (p.z - market.z) * k }; };
  const fieldsNone = [];

  return {
    prefab: 'town', id: S.id, name: S.name, x: cx, z: cz, size, ring, gates, R: meanR, reach: far, terrace, K, problems, notes, fit: fitted, specs, counts, moat, wet, WM, depth,
    market, stalls, well, houses, workshops, gardens, pits, woodpiles, court, cart, bridges, siltAt, plateauAt, fields: fieldsNone, landmarks, look: S.look,
    settlement: { radius: meanR + 7 },
    sideAt: a => ({ wall: wallW(a), ditch: ditchW(a) }),
    // never into a river's channel or a lake: the plateau fades into the natural bank over KS.river / KS.lake from the water
    stamp(h, x, z, rd, ld, rhw) {
      const I = info(x, z); if (I.s > 900) return h;
      const u = smooth(KR.lip, KR.lip + flankWidth(I.a), I.s), keep = (1 - u) * smooth(rhw + 1.5, rhw + KS.river, rd) * smooth(2, KS.lake, ld);
      if (keep <= 0) return h;
      return lerp(h, plateauAt(x, z) + (I.s < KR.lip ? earthworks(I.s, I.lat, I.a) : 0), keep);
    },
    pads: [...houses.map(H => rect(H)), ...landmarks.map(L => rect(L)), ...workshops.map(W => rect(W, .4)), ...gardens.map(G => rect(G, .4)), ...stalls.map(s => rect(s, .3)),
           ...(court ? [1, 0, 2, 3].map(i => court.rects[i]).map(r => ({ x: r.x, z: r.z, hw: r.w / 2, hd: r.d / 2, rot: r.ry, raise: r.raise, at: court.at })) : []),   // the court: one level: the yard, the raised hall, then the granary and the shed (a later pad wins where they overlap)
           // on a slope also the well (the gate towers stand on their footings, KR.footing)
           ...(terrace.natural && well ? [{ x: well.x, z: well.z, hw: 1.3, hd: 1.3, rot: 0 }] : [])],
    // on a slope: the streets (each gate to the market, the court's yard to the market) eased where they cross the pads' banks
    ramps: terrace.natural ? [...gates.map(G => ({ a: G.inner, b: streetEnd(G.inner) })), ...(court ? [{ a: court.toW(0, court.yard1), b: streetEnd(court.gate) }] : [])] : [],
    streetEnd,
    // ground colours: trampled town ground, the bare market square
    paint(c, x, z, Cl, nz) {
      if (!near(x, z, 2)) return;
      const s = ring.s(x, z); if (s > KR.rampart[0]) return;
      const inT = smooth(KR.rampart[0], KR.rampart[0] - 3, s);
      c.lerp(Cl.dirt, inT * .35 * smooth(.35, .65, nz.fbm(x * .13 + 7, z * .13, 2)));
      if (market) { const dm = Math.hypot(x - market.x, z - market.z); c.lerp(Cl.path, (1 - smooth(market.r - 1.5, market.r + .5, dm)) * .85); }
      for (const G of gardens) if (inRect(x, z, G, .4)) c.lerp(Cl.mud, .85);
    },
    earthworks(x, z) { const I = info(x, z); if (I.s > 900) return 0; return smooth(KR.rampart[0] - 1.5, KR.rampart[0] - .5, I.s) * (1 - smooth(KR.lip, KR.lip + 1.5, I.s)) * wallW(I.a); },
    paintEarthworks(c, x, z, Cl) {
      const I = info(x, z); if (I.s > 900) return 0;
      const w = smooth(KR.rampart[0] - 1.5, KR.rampart[0] - .5, I.s) * (1 - smooth(KR.lip, KR.lip + 1.5, I.s)) * wallW(I.a); if (w <= 0) return 0;
      const dw = ditchW(I.a), bank = smooth(LM.inner[0] - .5, LM.inner[1], I.s) * (1 - smooth(LM.outer[0], LM.outer[1] + .5, I.s)) * dw;
      c.lerp(Cl.grassShade, smooth(KR.rampart[0], KR.rampart[1], I.s) * (1 - bank) * .5 * w);
      c.lerp(Cl.mud, bank * w * (wet ? .9 : .6));
      c.lerp(Cl.path, (1 - smooth(KR.passageHalf, KR.passageHalf + .8, I.lat)) * (1 - smooth(KR.lip, KR.lip + 1, I.s)) * w * .9);
      return w;
    },
    water(x, z) { if (!wet || !near(x, z, KR.lip)) return null; const I = info(x, z); return I.s > -1 && I.s < LM.outer[1] + 1 && ditchW(I.a) > .3 ? WM : null; },
    deckAt,
    forest: (x, z) => !near(x, z, far - ring.reach) ? 1 : smooth(KR.lip + 2, KR.lip + 14, ring.s(x, z)),
    exclude: (x, z) => near(x, z, KR.lip + 4) && ring.s(x, z) <= KR.lip + 2,
    treeOut: (x, z) => near(x, z, KR.lip + 6) && ring.s(x, z) <= KR.lip + 3,
    bushOut: () => false,
    anchor(name, insideFirst) {
      if (name === '' || name === 'market') return [{ p: centre }];
      if (name === 'court') return court ? [{ p: court.gate }] : null;
      const m = /^gate-([a-h])$/.exec(name); if (!m) return null; const G = gates[m[1].charCodeAt(0) - 97]; if (!G) return null;
      return insideFirst ? [{ p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }];
    },
    roadBad(x, z) {
      if (!near(x, z, KR.lip + 2)) return false;
      for (const L of [houses, workshops, gardens, stalls, landmarks]) for (const r of L) if (inRect(x, z, r, .3)) return true;
      for (const q of [...pits, ...woodpiles]) if (Math.hypot(x - q.x, z - q.z) < 1.2) return true;
      if (well && Math.hypot(x - well.x, z - well.z) < 1.4) return true;
      if (court && court.fenceIn(x, z, .4) && !inRect(x, z, { x: court.gateIn.x, z: court.gateIn.z, w: 3, d: 3, ry: court.ry })) return true;
      const I = info(x, z); return I.s > KR.rampart[0] && I.s < KR.lip && I.lat > KR.passageHalf - .2 && wallW(I.a) > .5;
    },
    roadKeep(x, z) { if (!near(x, z, KR.lip + 3)) return 1; const s = ring.s(x, z); return 1 - smooth(KR.rampart[0] - 1, KR.rampart[0], s) * (1 - smooth(KR.lip, KR.lip + 2, s)); },
    walk(x, z) {
      if (!near(x, z, KR.lip + 1)) return -1; if (deckAt(x, z) !== null) return 0;
      const I = info(x, z); if (wallW(I.a) < .5) return -1;
      if (I.s > KR.rampart[0] + .3 && I.s < LM.inner[0] + .3) return I.lat < KR.passageHalf - .1 ? 0 : 1;
      return -1;
    },
    roomy(x, z) { if (!near(x, z, KR.lip + 2)) return false; const I = info(x, z); return I.lat < KR.passageHalf + .4 && I.s > KR.rampart[0] - 3 && I.s < KR.lip + 2; },
    wallAt(x, z) { if (!near(x, z, 2)) return false; const I = info(x, z); return Math.abs(I.s) < .5 && I.lat > KR.passageHalf + .2 && wallW(I.a) > .5; },
    mapShapes() {
      const out = [];
      if (market) out.push({ kind: 'market', x: market.x, z: market.z, r: market.r });
      for (const G of gardens) out.push({ kind: 'garden', x: G.x, z: G.z, w: G.w, d: G.d, ry: G.ry });
      for (const L of [houses, workshops, stalls]) for (const r of L) out.push({ kind: 'building', x: r.x, z: r.z, w: r.w, d: r.d, ry: r.ry });
      for (const L of landmarks) out.push({ kind: 'tower', x: L.x, z: L.z, w: L.w, d: L.d, ry: L.ry, landmark: L.kind });
      if (court) { const r = court.rects; out.push({ kind: 'yard', ...r[1] }); for (const q of [r[0], r[2], r[3]]) out.push({ kind: 'building', x: q.x, z: q.z, w: q.w - .8, d: q.d - .6, ry: q.ry }); out.push({ kind: 'fence', court }); }
      for (const G of gates) out.push({ kind: 'tower', x: G.tower.x, z: G.tower.z, w: KR.towerHalf * 2, d: KR.towerHalf * 2, ry: Math.atan2(G.dx, G.dz) });
      for (const B of bridges) out.push({ kind: 'deck', x: B.cx, z: B.cz, w: B.hw * 2, d: B.len, ry: Math.atan2(B.ax, B.az) });
      return out;
    },
  };
}

export default { id: 'town', plan: planTown };
