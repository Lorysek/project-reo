// The `village` prefab (ARCHITECTURE-WORLD.md §9.2), from Radim: houses round a green, an optional palisade ring on a rampart with
// a ditch and gate towers, an optional princely court, a well, gardens, log stacks, fields outside, jetties on a lake shore, and
// the optional training dummies and hitching post (`params.dummies`, `params.hitching`). plan() is deterministic (the site's own
// streams) and cheap: the game runs it at boot, the baker (step 5) the same way. It adapts to the ground the probe reports:
// one tilted terrace or 2–3 stepped ones, a ring pulled in along a river (the palisade on the bank, no ditch: the river is the
// moat) or a lake (no wall: a waterfront with jetties), no house within `waterGap` of the water.
// Pure: no three.js, no CONFIG (K = CONFIG.sites.village is passed in).
import { clamp, lerp, smooth } from '../utils/math.js';
import { angDist, ellipseShape, fitScore, makeRing, ringLimits } from './ring.js';
import { makeTerrace } from './terrace.js';
import { corners, facingTo, inRect, pickWeighted, rectSegDist, rectsOverlap } from './place.js';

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
// the middle of the widest arc between the gates (a court, the far side of a one-gate village)
export function widestGap(gates, fallback) {
  if (!gates.length) return fallback;
  const a = gates.map(q => ((q % TAU) + TAU) % TAU).sort((p, q) => p - q); let best = -1, mid = fallback;
  for (let i = 0; i < a.length; i++) { const p = a[i], q = i + 1 < a.length ? a[i + 1] : a[0] + TAU; if (q - p > best) { best = q - p; mid = (p + q) / 2; } }
  return mid;
}
// fit an ellipse ring of radius R to the ground: rotations × aspects, the least clipped and the flattest wins (seed breaks ties)
export function fitRing(S, R, aspects, wobble, lim, g) {
  const ph = [g.rr(0, TAU), g.rr(0, TAU)]; let best = null;
  for (let ai = 0; ai < aspects.length; ai++) for (let ri = 0; ri < 8; ri++) {
    const rot = S.rot + ri / 8 * Math.PI + g.rr(-.1, .1), shape = ellipseShape(R, aspects[ai], rot, wobble, ph);
    const sc = fitScore(S.probe, S.x, S.z, shape, lim) + g.rand() * .2;
    if (!best || sc < best.sc) best = { sc, shape, aspect: aspects[ai], rot };
  }
  return best;
}

export function planVillage(S, K) {
  const P = S.params || {}, probe = S.probe, cx = S.x, cz = S.z, C = { x: cx, z: cz }, KR = K.ring, problems = [];
  const size = SIZES.includes(P.size) ? P.size : streamOf(S, 'size').rand() < .45 ? 'small' : 'medium', Z = K.sizes[size];
  const palisade = P.palisade ?? (Z.ring > 0 && streamOf(S, 'palisade').rand() < K.palisadeChance[size]);
  const gs = streamOf(S, 'gates'), nGates = palisade ? clamp(Math.round(P.gateAt?.length || (P.gates ?? (gs.rand() < .2 ? 1 : gs.rand() < .8 ? 2 : 3))), 1, 3) : 0;
  const gA = gateAngles(S, Math.max(1, nGates), S.rot + gs.rr(0, TAU), gs, KR.minGateGap * Math.PI / 180);
  // the ring (or, for an open village, the circle the houses keep inside)
  const rg = streamOf(S, 'ring'), R = palisade ? Math.max(14, Z.ring || 22) * rg.rr(.96, 1.04) : Z.reach * rg.rr(.92, 1.08);
  const lim = ringLimits(probe, cx, cz, R * 1.4, k => !palisade ? K.waterGap + 1 : k === 1 ? KR.bankGap : k === 2 ? KR.shoreGap : KR.outerReach + 2);
  const fit = fitRing(S, R, palisade ? KR.aspect : [1, 1.1], KR.wobble, lim, rg);
  const ring = makeRing({ cx, cz, shape: fit.shape, limit: lim.limit, kind: lim.kind, gates: palisade ? gA : [], gateReach: 14 });
  const wallW = a => 1 - ring.side(a).lake, ditchW = a => 1 - Math.max(ring.side(a).water, ring.side(a).lake);
  const gates = ring.gates.map(G => ({ ...G, R: Math.hypot(G.P.x - cx, G.P.z - cz), crest: G.P, inner: G.at(KR.innerReach), outer: G.at(KR.outerReach) }));
  const meanR = Math.sqrt(ring.area / Math.PI);
  // terraces: one tilted, or 2–3 stepped across a slope
  const Rt = ring.reach + (palisade ? KR.outerReach : 3), terrace = makeTerrace(probe.plane(cx, cz, Rt), cx, cz, Rt, K.terrace);
  // where things may stand: inside the ring (all corners), off the gate lanes, the reserved points, the water and the banks
  const lanes = (palisade ? gates.map(G => [G.P, C]) : S.roads.map(r => [{ x: cx + Math.cos(r.a) * R, z: cz + Math.sin(r.a) * R }, C]));
  const reserve = S.reserve || [], taken = [];
  const insideOK = (r, inner) => corners(r).every(p => palisade ? ring.s(p.x, p.z) < KR.innerReach - .4 : Math.hypot(p.x - cx, p.z - cz) < R) && (inner == null || Math.hypot(r.x - cx, r.z - cz) > inner);
  const freeOK = (r, gap = K.houseGap, lane = K.gateLane, open = false) => !taken.some(t => rectsOverlap(r, t, gap)) && lanes.every(([a, b]) => rectSegDist(r, a, b) > lane)
    && (open || reserve.every(q => !inRect(q.x, q.z, r, q.r)))   // open: a yard, where the data's NPCs may stand && corners(r).every(p => terrace.bankDist(p.x, p.z) > K.terrace.bank / 2 + .6)
    && probe.clearance(r.x, r.z, K.waterGap + Math.hypot(r.w, r.d) / 2) > K.waterGap + Math.hypot(r.w, r.d) / 2 - .01;
  const take = r => { taken.push(r); return r; };
  // why a rect fails (for the problems list): the first test it fails
  const whyNot = (r, gap = K.houseGap, lane = K.gateLane) => !insideOK(r) ? 'outside the ring' : taken.some(t => rectsOverlap(r, t, gap)) ? 'on a building'
    : !lanes.every(([a, b]) => rectSegDist(r, a, b) > lane) ? 'on a gate lane' : !reserve.every(q => !inRect(q.x, q.z, r, q.r)) ? 'on a reserved point (data)'
    : !corners(r).every(p => terrace.bankDist(p.x, p.z) > K.terrace.bank / 2 + .6) ? 'on a terrace bank' : 'near water';
  // a place at angle a, a fraction f of the ring's radius there (or r units), facing the centre
  const polarAt = (a, r) => ({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });

  // the princely court: in the widest arc between the gates, its front toward the centre
  let court = null;
  if (P.court) {
    const KC = K.court, a0 = P.courtAt != null ? P.courtAt * Math.PI / 180 : widestGap(gA.slice(0, Math.max(1, nGates)), S.rot + Math.PI);   // params.courtAt (deg) pins it
    const why = {};
    for (const da of [0, .15, -.15, .3, -.3, .45, -.45, .6, -.6]) {
      const a = a0 + da, r = KC.r * (palisade ? ring.R(a) : R), p = polarAt(a, r), ry = facingTo(p, C), c = Math.cos(ry), s = Math.sin(ry);
      const toW = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
      const sub = (da2, f) => { const q = polarAt(a + da2 * Math.PI / 180, f * (palisade ? ring.R(a + da2 * Math.PI / 180) : R)); return { ...q, ry: facingTo(q, C) }; };
      const K2 = { ...KC, ...p, ry, toW, granaryP: sub(KC.granary.da, KC.granary.r), shedP: sub(KC.shed.da, KC.shed.r) };
      const y0 = K2.wid / 2 + K2.porch; K2.yard1 = y0 + K2.yardDepth;
      const rects = [
        { ...toW(0, K2.porch / 2), w: K2.len + 1.2, d: K2.wid + K2.porch + .8, ry, raise: K2.raise },
        { ...toW(0, (y0 + K2.yard1) / 2), w: 2 * K2.yardHalf + .6, d: K2.yardDepth + .4, ry },
        { x: K2.granaryP.x, z: K2.granaryP.z, w: 3.4, d: 3.4, ry: K2.granaryP.ry },
        { x: K2.shedP.x, z: K2.shedP.z, w: 4.6, d: 3.6, ry: K2.shedP.ry }];
      const fits = (q, i) => insideOK(q) && freeOK(q, .6, K.gateLane - 1, i === 1);
      if (rects.every(fits)) { court = K2; court.rects = rects; rects.forEach(take); break; }
      const bad = rects.findIndex((q, i) => !fits(q, i)), w = ['hall', 'yard', 'granary', 'shed'][bad] + ' ' + whyNot(rects[bad], .6, K.gateLane - 1); why[w] = (why[w] || 0) + 1;
    }
    if (!court) problems.push('the princely court does not fit (' + Object.entries(why).map(([k, v]) => `${k} ×${v}`).join(', ') + ')');
  }
  // the hitching post: inside, a little beside gate A
  let hitch = null;
  if (P.hitching) {
    const KH = K.hitching;
    for (const da of [0, -.12, .12, -.25, .25, -.4]) { const th = gA[0] + (KH.da * Math.PI / 180) + da, p = polarAt(th, (palisade ? ring.R(th) : R) * KH.r), r = { ...p, w: KH.w, d: KH.d, ry: Math.atan2(-Math.cos(th), -Math.sin(th)) };
      if (insideOK(r) && freeOK(r, .8, K.gateLane - .5)) { hitch = { x: p.x, z: p.z, th }; take(r); break; } }
    if (!hitch) problems.push('the hitching post does not fit');
  }
  // the well, near the centre
  let well = null;
  { const w = streamOf(S, 'well');
    for (let t = 0; t < 40 && !well; t++) { const p = polarAt(w.rr(0, TAU), K.well.r + w.rr(-.5, 1)), r = { ...p, w: 2.4, d: 2.4, ry: 0 };
      if (insideOK(r) && freeOK(r, .6, K.gateLane - .8)) { well = { ...p, ry: w.rr(0, 3) }; take(r); } } }
  // houses: the mix by weight, the largest first, round the green facing the centre
  const hs = streamOf(S, 'houses'), nHouses = P.houses ?? hs.int(Z.houses[0], Z.houses[1]), mix = { ...K.houseMix, ...(P.houseMix || {}) }, want = [];
  for (let i = 0; i < nHouses; i++) { const kind = pickWeighted(hs.rand, mix), type = kind === 'house' ? pickWeighted(hs.rand, K.houseShare) : kind === 'longhouse' ? 'long' : kind, T = K.types[type];
    want.push({ type, w: hs.rr(T.w[0], T.w[1]), d: hs.rr(T.d[0], T.d[1]), smoke: (type === 'log' || type === 'long' || type === 'wattle') && hs.rand() < K.smoke, forge: type === 'workshop' && hs.rand() < .5, a: Math.round(hs.rr(0, 360)) }); }
  want.sort((p, q) => q.w * q.d - p.w * p.d);
  const houses = [], left = [], r1 = a => (palisade ? ring.R(a) + KR.innerReach - 1.2 : R) * .98;
  for (const H of want) { let ok = null;
    for (let t = 0; t < 260 && !ok; t++) { const a = hs.rr(0, TAU), r = hs.rr(K.green + 2 + H.d / 2, Math.max(K.green + 3, r1(a) - H.w / 2)), p = polarAt(a, r), q = { ...H, ...p, ry: facingTo(p, C) + hs.rr(-.12, .12) };
      if (insideOK(q, K.green + H.d / 2) && freeOK(q)) ok = q; }
    if (ok) houses.push(take(ok)); else left.push(H.type); }
  if (left.length) problems.push(`${left.length} of ${want.length} houses do not fit (${left.join(', ')}): the ring is full`);
  // gardens and log stacks among the houses
  const gardens = [], logStacks = [];
  for (let i = 0, n = size === 'small' ? 1 : hs.int(K.gardens[0], K.gardens[1]); i < n; i++) { let ok = null;
    for (let t = 0; t < 200 && !ok; t++) { const a = hs.rr(0, TAU), p = polarAt(a, hs.rr(K.green + 4, r1(a) - 3)), g = { ...p, w: K.garden.w, d: K.garden.d, ry: facingTo(p, C), rot: facingTo(p, C) };
      if (insideOK(g) && freeOK(g, 1.2)) ok = g; }
    if (ok) gardens.push(take(ok)); }
  for (let i = 0, n = size === 'small' ? 1 : K.logStacks; i < n; i++) { let ok = null;
    for (let t = 0; t < 120 && !ok; t++) { const a = hs.rr(0, TAU), p = polarAt(a, hs.rr(K.green + 3, r1(a) - 1)), l = { ...p, w: 2, d: 1.7, ry: facingTo(p, C) };
      if (insideOK(l) && freeOK(l, 1)) ok = l; }
    if (ok) logStacks.push(take(ok)); }

  // outside: the training dummies beside gate A, the fields, jetties on a lake shore
  const outer = a => (palisade ? ring.R(a) : R);
  const outside = (x, z, gap = 2) => probe.clearance(x, z, gap + 1) > gap && probe.edge(x, z) > 4 && (S.others || []).every(o => Math.hypot(x - o.x, z - o.z) > o.r);
  const dummies = [];
  if (P.dummies) { const KD = K.dummies;
    for (const da of [0, -.15, .15, -.3, .3, -.5, .5, -.7]) { const a = gA[0] + KD.da * Math.PI / 180 + da, base = outer(a) + KD.r, out = [];
      for (let i = 0; i < KD.count; i++) { const t = (i - (KD.count - 1) / 2) * KD.spread, rr = base + ((i * 7) % 3 - 1) * 1.4, x = cx + Math.cos(a) * rr - Math.sin(a) * t, z = cz + Math.sin(a) * rr + Math.cos(a) * t; out.push([x, z]); }
      if (out.every(([x, z]) => outside(x, z, 1.5) && Math.abs(probe.h(x + .7, z) - probe.h(x - .7, z)) < .5 && Math.abs(probe.h(x, z + .7) - probe.h(x, z - .7)) < .5)) { dummies.push(...out); break; } }
    if (!dummies.length) problems.push('the training dummies do not fit'); }
  const fields = [], KF = K.fields, fs = streamOf(S, 'fields'), roadAs = S.roads.map(r => r.a), dumA = dummies.length ? Math.atan2(dummies[0][1] - cz, dummies[0][0] - cx) : null;
  for (let g = 0, n = P.fields ?? fs.int(Z.fields[0], Z.fields[1]), tries = 0; fields.length < n && tries < 60; tries++) {
    const a = fs.rr(0, TAU); if (gA.some(q => angDist(q, a) < .5) || roadAs.some(q => angDist(q, a) < .35) || (dumA != null && angDist(dumA, a) < .4)) continue;
    const len = fs.rr(KF.length[0], KF.length[1]), wid = fs.rr(KF.width[0], KF.width[1]), s0 = fs.rr(KF.from, Math.max(KF.from, KF.to - len)), F = ring.frame(a), mid = F.at((palisade ? 0 : 0) + s0 + len / 2);
    const ry = Math.atan2(F.nx, F.nz), k = Math.min(n - fields.length, 1 + fs.int(0, 2)), crop = fs.pick(KF.crops), group = [];
    for (let i = 0; i < k; i++) { const t = (i - (k - 1) / 2) * (wid + KF.gap), q = { x: mid.x - F.nz * t, z: mid.z + F.nx * t, w: wid, d: len, ry, crop: i === 1 ? fs.pick(KF.crops) : crop };
      const cs = corners(q), dh = Math.abs(probe.h(cs[0].x, cs[0].z) - probe.h(cs[2].x, cs[2].z)) / Math.hypot(wid, len);
      if (cs.every(p => outside(p.x, p.z, 3) && (!palisade || ring.s(p.x, p.z) > KR.outerReach + 1.5)) && outside(q.x, q.z, 3) && dh < KF.maxSlope && ![...fields, ...group].some(f => rectsOverlap(f, q, 1))
        && dummies.every(([x, z]) => !inRect(x, z, q, 4))) group.push(q); }
    fields.push(...group);
  }
  const jetties = [];
  { const lakeAs = []; for (let i = 0; i < 72; i++) { const a = i / 72 * TAU, hit = probe.ray(cx, cz, a, outer(a) + 18); if (hit?.kind === 2) lakeAs.push({ a, d: hit.d }); }
    if (lakeAs.length && (S.style === 'lake' || P.style === 'lake' || ring.side(lakeAs[0].a).lake > .3)) {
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
    const sd = ring.side(I.a), wd = 1 - Math.max(sd.water, sd.lake), ww = 1 - sd.lake, base = profile(I.s, wd) * ww;
    const T = KR.towerHalf, Cr = KR.crest, half = Math.abs(I.s) < T + .2 ? T + .1 : KR.causewayHalf, cw = (1 - smooth(half, half + .9, I.lat)) * ww;
    if (cw <= 0) return base;
    const cause = I.s < -T - 1.9 ? 0 : I.s < -T ? lerp(0, Cr, (I.s + T + 1.9) / 1.9) : I.s < T ? Cr : I.s < T + KR.steps * KR.stepRun ? lerp(Cr, 0, (I.s - T) / (KR.steps * KR.stepRun)) : 0;
    return lerp(base, cause, cw); };
  const flatOut = palisade ? KR.outerReach + .6 : 3, blend = K.terrace.blend, far = ring.reach + Math.max(blend + 6, KF.to + 4);
  const fieldAt = (x, z, pad = 0) => fields.some(f => inRect(x, z, f, pad));
  const sOf = (x, z) => ring.s(x, z);
  const nearSite = (x, z, pad) => { const dx = x - cx, dz = z - cz; return dx * dx + dz * dz < (ring.reach + pad) ** 2; };

  return {
    prefab: 'village', id: S.id, name: S.name, x: cx, z: cz, size, palisade, ring, gates, R: meanR, reach: far, terrace, K, problems,
    houses, court, well, gardens, logStacks, hitch, dummies, fields, jetties, puddles: palisade ? KR.puddles : 0,
    settlement: { radius: (palisade ? meanR : R) + 7 },
    sideAt: a => ({ wall: wallW(a), ditch: ditchW(a) }),
    // terrain: the terrace (blended out to the natural ground) + the earthworks; never into a river's channel or a lake
    stamp(h, x, z, rd, ld, rhw) {
      const dx = x - cx, dz = z - cz; if (dx * dx + dz * dz > far * far) return h;
      const s = sOf(x, z), w = smooth(flatOut, flatOut + blend, s), keep = smooth(rhw + 1.5, rhw + 7, rd) * smooth(1, 8, ld);
      if (keep <= 0) return h;
      return lerp(h, lerp(terrace.level(x, z), h, w) + ringOffset(x, z), keep);
    },
    pads: [...houses.map(H => ({ x: H.x, z: H.z, hw: H.w / 2 + .6, hd: H.d / 2 + .6, rot: H.ry })), ...gardens.map(G => ({ x: G.x, z: G.z, hw: G.w / 2 + .4, hd: G.d / 2 + .4, rot: G.ry })),
           ...(court ? court.rects.map(r => ({ x: r.x, z: r.z, hw: r.w / 2, hd: r.d / 2, rot: r.ry, raise: r.raise })) : [])],
    // ground colours: trampled ground in the middle, tilled garden soil, the fields' strips; the earthworks' own colours
    paint(c, x, z, Cl, noise) {
      if (!nearSite(x, z, KF.to + 6)) return;
      const dv = Math.hypot(x - cx, z - cz), Rm = palisade ? meanR : R;
      c.lerp(Cl.dirt, (1 - smooth(Rm * .5, Rm * .72, dv)) * smooth(.42, .62, noise.fbm(x * .16, z * .16, 2)) * .55);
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
      const sd = ring.side(I.a), ww = 1 - sd.lake, w = smooth(-4.4, -3.4, I.s) * (1 - smooth(4.6, 5.6, I.s)) * ww; if (w <= 0) return 0;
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
    anchor(name, inside) {
      if (name === '' || name === 'market') return [{ p: C }];
      if (name === 'court' && court) return [{ p: court.toW(0, court.yard1 + 1.2) }];
      const m = /^gate-([a-h])$/.exec(name); if (!m) return null;
      const i = m[1].charCodeAt(0) - 97;
      if (!palisade) { const a = gA[i] ?? gA[0], p = polarAt(a, R + 2); return [{ p }]; }
      const G = gates[i]; if (!G) return null;
      return inside ? [{ p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }];
    },
    roadBad(x, z) {
      if (!nearSite(x, z, 8)) return false;
      for (const H of houses) if (inRect(x, z, H, 1.2)) return true;
      if (court) for (const r of court.rects) if (inRect(x, z, r, .6)) return true;
      for (const G of gardens) if (inRect(x, z, G, 1)) return true;
      if (well && Math.hypot(x - well.x, z - well.z) < 2) return true;
      if (palisade) { const I = ring.info(x, z); if (I.s > -3.4 && I.s < 5 && wallW(I.a) > .5) return true; }
      return false;
    },
    roadKeep(x, z) { if (!palisade || !nearSite(x, z, 9)) return 1; const s = sOf(x, z); return 1 - smooth(-5.5, -3.6, s) * (1 - smooth(5, 7, s)); },
    // the walk grid: the rampart band is blocked except the gate passages
    walk(x, z) {
      if (!palisade || !nearSite(x, z, 6)) return -1; const I = ring.info(x, z); if (I.s < -4.5 || I.s > 5) return -1;
      const sd = ring.side(I.a); if (sd.lake > .5) return -1;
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
      for (const G of gates) out.push({ kind: 'tower', x: G.crest.x, z: G.crest.z, w: KR.towerHalf * 2, d: KR.towerHalf * 2, ry: Math.atan2(G.dx, G.dz) });
      for (const J of jetties) out.push({ kind: 'deck', x: J.x0 + J.dx * J.len / 2, z: J.z0 + J.dz * J.len / 2, w: J.w, d: J.len, ry: Math.atan2(J.dx, J.dz) });
      return out;
    },
  };
}
const localX = (r, x, z) => { const dx = x - r.x, dz = z - r.z, c = Math.cos(r.ry), s = Math.sin(r.ry); return dx * c - dz * s; };
const localZ = (r, x, z) => { const dx = x - r.x, dz = z - r.z, c = Math.cos(r.ry), s = Math.sin(r.ry); return dx * s + dz * c; };

export default { id: 'village', plan: planVillage };
