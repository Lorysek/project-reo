// The work camps in the forest (prefabs `lumbercamp` and `charcoal`; DESIGN.md §8.0.9): what both have in common. A clearing (an irregular ring, no wall)
// with a fire in the middle, a shelter, the workplaces and their things, and a trodden way in. A prefab gives the list of its things
// (kind, size, where it likes to stand); planCamp places them so that nothing overlaps, everything stands on dry ground, the way in and
// the room round the fire stay open, and one can walk from the way in to every anchor. What does not fit makes the clearing grow
// (K.grow); at the largest one the optional things are left out, a missing required one is a problem.
// Anchors for the data (npcs.json, spawners.json, quests: { "site": id, "anchor": "npc" }): P.anchors = { name: { x, z, ry } }, clear of
// everything: npc (by the fire, facing it), npc2 (at the workplace), questItem (beside the shelter), campfire (the fire itself), entrance.
// It stamps its own clearing: the ground evened out and eased on a slope (makeTerrace: no steps), the forest kept back, the ground trodden.
// Pure: no three.js, no CONFIG (K = CONFIG.sites.<prefab>).
import { clamp, lerp, smooth } from '../utils/math.js';
import { ellipseShape, makeRing, ringLimits } from './ring.js';
import { makeTerrace, padGap } from './terrace.js';
import { corners, facingTo, inRect, rectSegGap, rectsOverlap, segDist } from './place.js';
import { streamOf } from './village.js';

const TAU = Math.PI * 2;
export const ANCHORS = ['npc', 'npc2', 'questItem', 'campfire', 'entrance'];

// a thing's footprint: { x, z, w, d, ry } or { x, z, r }; the gap between two of them is at least pad
export const overlaps = (A, B, pad = 0) => {
  if (A.r && B.r) return Math.hypot(A.x - B.x, A.z - B.z) < A.r + B.r + pad;
  if (!A.r && !B.r) return rectsOverlap(A, B, pad);
  const [q, b] = A.r ? [A, B] : [B, A], c = Math.cos(b.ry), s = Math.sin(b.ry), dx = q.x - b.x, dz = q.z - b.z, lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.hypot(Math.max(0, Math.abs(lx) - b.w / 2), Math.max(0, Math.abs(lz) - b.d / 2)) < q.r + pad;
};
export const holds = (q, x, z, pad = 0) => q.r ? Math.hypot(x - q.x, z - q.z) < q.r + pad : inRect(x, z, q, pad);
const rim = q => q.r ? Array.from({ length: 8 }, (_, i) => ({ x: q.x + Math.cos(i / 8 * TAU) * q.r, z: q.z + Math.sin(i / 8 * TAU) * q.r })) : corners(q);
const half = q => q.r || Math.hypot(q.w, q.d) / 2;

// spec: { size, things: [{ kind, w, d | r, …fields of its own, where: [f0, f1] (its distance from the middle as a share of the clearing's
//   radius) or near: [kind, a, b] (a … b beside another thing), face: 'fire' | 'along' (its length along the slope's contour) | 'any',
//   gap (kept to other things), room (kept to the fire, else K.fire.room), pad (a level pad under it), out (how far it may reach past the clearing's edge), must }], work: [kind, …] (where npc2 works) }
export function planCamp(S, K, spec) {
  const Z = K.sizes[spec.size], R0 = streamOf(S, 'size-r').rr(...Z.r), G = K.grow; let best = null;
  for (let g = 1, k = 0; ; g = +(g * G.step).toFixed(4), k++) { const R = Math.min(R0 * g, K.maxR);
    for (let t = 0; t < G.tries; t++) { const L = layoutCamp(S, K, spec, R, `layout-${k}-${t}`); if (!best || L.score < best.score) best = L; if (!L.score) break; }
    if (!best.score || R >= K.maxR) break; }
  const problems = [...best.problems], notes = []; if (best.R > R0 + .01) notes.push(`the clearing grown from ${R0.toFixed(1)} to ${best.R.toFixed(1)} units`);
  const no = best.missing.filter(q => !q.must).map(q => q.kind), must = best.missing.filter(q => q.must).map(q => q.kind);
  if (no.length) notes.push(`no room for: ${no.join(', ')}`); if (must.length) problems.push(`no room for: ${must.join(', ')}`);
  return finish(S, K, spec, best, problems, notes);
}

function layoutCamp(S, K, spec, R, pass) {
  const { rand, rr } = streamOf(S, pass), probe = S.probe, cx = S.x, cz = S.z, problems = [], sh = K.shore;
  const lim = ringLimits(probe, cx, cz, R * 1.3, k => k === 3 ? 6 : sh), ring = makeRing({ cx, cz, shape: ellipseShape(R, rr(1, 1.22), rr(0, TAU), .16, [rr(0, 6), rr(0, 6)]), ...lim });
  const plane = probe.plane(cx, cz, R), terrace = makeTerrace(plane, cx, cz, R, K.terrace, probe), H = terrace.level, steep = terrace.slope > .06, bank = terrace.slope > .1 ? K.bank : 0, contour = Math.atan2(terrace.ux, terrace.uz);   // ry that lays local x along the contour
  if (terrace.slope > .5) problems.push(`steep ground (${Math.round(Math.atan(terrace.slope) * 180 / Math.PI)}°)`); if (ring.area < .45 * Math.PI * R * R) problems.push('too close to the water: little of the clearing is left');
  // the way in: where a road comes from, else any dry side; the fire a little off the middle, with room round it
  const dryOut = a => { if (ring.R(a) < R * .7) return false; const Q = ring.frame(a), y = H(Q.P.x, Q.P.z); return [0, 3, 6, 9].every(t => { const p = Q.at(t); return [-1.8, 0, 1.8].every(l => !probe.wet(p.x - Q.nz * l, p.z + Q.nx * l, .5) && !probe.obstacle(p.x - Q.nz * l, p.z + Q.nx * l)) && (t !== 6 || Math.abs(probe.h(p.x, p.z) - y) < 2.4); }); };
  let aIn = S.roads[0]?.a ?? rr(0, TAU); for (let t = 0; t < 24 && !dryOut(aIn); t++) aIn += (t % 2 ? -1 : 1) * (t + 1) * TAU / 24;
  const mid = { x: 0, z: 0, n: 0 }; for (let i = 0; i < 36; i++) { const p = ring.point(i / 36 * TAU); mid.x += p.x / 36; mid.z += p.z / 36; }   // the clearing's own middle (pulled away from water)
  const taken = [], F = { kind: 'campfire', x: mid.x + rr(-1, 1), z: mid.z + rr(-1, 1), r: K.fire.r, pad: true }, entrance = ring.frame(aIn).at(.5), keep = (S.reserve || []).map(q => ({ x: q.x, z: q.z, r: q.r }));
  const lIn = Math.hypot(entrance.x - F.x, entrance.z - F.z) || 1, laneEnd = { x: F.x + (entrance.x - F.x) / lIn * (F.r + .9), z: F.z + (entrance.z - F.z) / lIn * (F.r + .9) };
  const free = (q, gap, out) => {
    for (const p of rim(q)) { if (ring.s(p.x, p.z) > out || probe.wet(p.x, p.z, .35)) return false; }
    if ((q.r ? segDist(q.x, q.z, entrance, laneEnd) - q.r : rectSegGap(q, entrance, laneEnd)) < K.lane || overlaps(q, F, q.room ?? (!bank ? K.fire.room : K.fire.level + (q.pad ? padGap(H(q.x, q.z), H(F.x, F.z), K.padBank, .8) : bank * .6)))) return false;
    for (const o of taken) { const pg = q.pad && o.pad ? padGap(H(q.x, q.z), H(o.x, o.z), K.padBank, .8) : (q.pad || o.pad) && o.kind !== 'anchor' ? bank : 0;   // on a slope a thing without a pad keeps off the pads' banks
      if (overlaps(q, o, Math.max(gap, o.gap || 0, pg))) return false; }
    return keep.every(o => !overlaps(q, o, .3)); };
  // the first anchor before anything else: a seat by the fire
  const anchors = {}, put = (name, x, z, to) => { anchors[name] = { x, z, ry: facingTo({ x, z }, to) }; taken.push({ kind: 'anchor', name, x, z, r: .55, gap: .25 }); };
  { const a0 = rr(0, TAU); let ok = false; for (let k = 0; k < 24 && !ok; k++) { const a = a0 + k * TAU / 24, d = F.r + 1.25, x = F.x + Math.cos(a) * d, z = F.z + Math.sin(a) * d; if (ring.s(x, z) < -.8 && !probe.wet(x, z) && segDist(x, z, entrance, laneEnd) > .9) { put('npc', x, z, F); ok = true; } } }
  const missing = [], items = [];
  const place = T => { const { where, near, face, out = -.4, gap = K.gap, ...own } = T; if (bank && K.slopePads.includes(own.kind)) own.pad = true; const by = near && (near[0] === 'campfire' ? [F] : items.filter(q => q.kind === near[0])); if (near && !by.length) return null;
    for (let t = 0; t < 220; t++) { const a = T.side != null && t < 140 ? T.side + rr(-1, 1) * T.spread : rr(0, TAU); let x, z;
      if (near) { const q = by[t % by.length], d = half(q) * (q.r ? 1 : .8) + (own.r || own.d / 2) + rr(near[1], near[2] + t / 220 * 2); x = q.x + Math.cos(a) * d; z = q.z + Math.sin(a) * d; }
      else { const f = lerp(where[0], where[1], Math.sqrt(rand())), Ra = ring.R(a); x = cx + Math.cos(a) * Ra * f; z = cz + Math.sin(a) * Ra * f; }
      const ry = own.r ? rr(0, TAU) : face === 'fire' ? facingTo({ x, z }, F) + rr(-.3, .3) : steep && face ? contour + rr(-.12, .12) + (rand() < .5 ? Math.PI : 0) : rr(0, TAU), q = { ...own, x, z, ry, gap };
      if (free(q, gap, out)) return q; }
    return null; };
  const add = T => { const q = place(T); if (q) { taken.push(q); items.push(q); } else missing.push(T); return q; };
  for (const T of spec.things) { add(T);
    if (T.kind === spec.work && !anchors.npc2) beside('npc2', q => q.kind === spec.work); if (T.shelter && !anchors.questItem) beside('questItem', q => q.shelter); }
  // an anchor beside one of the things: next to its side, a step from it
  function beside(name, which) { for (const q of items.filter(which)) for (let t = 0; t < 60; t++) { const a = rr(0, TAU), d = (q.r || Math.min(q.w, q.d) / 2) + .95 + t * .03, x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d, p = { x, z, r: .55 };
    if (ring.s(x, z) < -.6 && !probe.wet(x, z, .35) && !overlaps(p, F, .6) && taken.every(o => !overlaps(p, o, .25))) { put(name, x, z, name === 'questItem' ? F : q); return; } } }
  anchors.campfire = { x: F.x, z: F.z, ry: facingTo(F, entrance) }; anchors.entrance = { x: entrance.x, z: entrance.z, ry: facingTo(entrance, F) };
  const lost = ANCHORS.filter(n => !anchors[n]); if (lost.length) problems.push(`no place for the anchors: ${lost.join(', ')}`);
  const cut = unreached(ring, [F, ...items], anchors, entrance); if (cut.length) problems.push(`cannot be reached from the way in: ${cut.join(', ')}`);
  return { ring, terrace, H, R, F, items, anchors, entrance, laneEnd, missing, problems, aIn, score: missing.reduce((s, q) => s + (q.must ? 100 : 10), 0) + (lost.length + cut.length) * 1000 };
}

// the anchors that cannot be walked to from the way in, on a grid of .5 with room for a walker round every thing (the campfire: its edge)
function unreached(ring, items, anchors, from) {
  const c = .5, n = Math.ceil((ring.reach + 3) * 2 / c), x0 = ring.cx - n * c / 2, z0 = ring.cz - n * c / 2, idx = (x, z) => Math.floor((z - z0) / c) * n + Math.floor((x - x0) / c), st = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) { const x = x0 + (k % n + .5) * c, z = z0 + (Math.floor(k / n) + .5) * c; if (ring.s(x, z) > 1.2 || items.some(q => !q.low && holds(q, x, z, .4))) st[k] = 1; }
  const q = [idx(from.x, from.z)]; st[q[0]] = 2; while (q.length) { const k = q.pop(); for (const d of [1, -1, n, -n]) if (st[k + d] === 0) { st[k + d] = 2; q.push(k + d); } }
  return ANCHORS.filter(a => anchors[a] && a !== 'entrance' && !(a === 'campfire' ? Array.from({ length: 16 }, (_, i) => i / 16 * TAU).some(t => st[idx(anchors[a].x + Math.cos(t) * (items[0].r + .8), anchors[a].z + Math.sin(t) * (items[0].r + .8))] === 2) : st[idx(anchors[a].x, anchors[a].z)] === 2));
}

function finish(S, K, spec, L, problems, notes) {
  const { ring, terrace, H, F, items, anchors, entrance, laneEnd } = L, KT = K.terrace, cx = S.x, cz = S.z, reach = ring.reach + Math.max(KT.blend, K.forest[1]) + 1, salt = S.salt, noise = S.noise;
  const near = (x, z, pad) => (x - cx) ** 2 + (z - cz) ** 2 < (ring.reach + pad) ** 2;
  const padded = [{ ...F, r: F.r + (terrace.slope > .1 ? K.fire.level : .3) }, ...items.filter(q => q.pad)], worn = (x, z) => { const s = ring.s(x, z), f = noise.fbm(x * .21 + salt, z * .21 - salt, 2);
    return Math.max((1 - smooth(-ring.R(Math.atan2(z - cz, x - cx)) * .55, -.6, s + (f - .5) * 5)), 1 - smooth(.7, 1.9, segDist(x, z, entrance, laneEnd))); };
  return {
    prefab: spec.prefab, id: S.id, name: S.name, x: cx, z: cz, size: spec.size, ring, R: L.R, reach, terrace, K, look: S.look, problems, notes, ...spec.plan,
    camp: true, fire: F, trodden: worn, items, anchors, entrance,
    // the clearing's ground: evened out inside, fading into the natural ground round it, never into the water's own bank
    stamp(h, x, z, rd, ld, rhw) { if (!near(x, z, KT.blend)) return h; const k = (1 - smooth(-.5, KT.blend, ring.s(x, z))) * smooth(rhw + 1.5, rhw + 5, rd) * smooth(1.5, 5, ld); return k > 0 ? lerp(h, H(x, z), k) : h; },
    pads: padded.map(q => ({ x: q.x, z: q.z, hw: (q.r || q.w / 2) + .2, hd: (q.r || q.d / 2) + .2, rot: q.ry || 0 })), ramps: [],
    forest: (x, z) => near(x, z, K.forest[1]) ? smooth(K.forest[0], K.forest[1], ring.s(x, z) + (noise.fbm(x * .15 + salt, z * .15, 2) - .5) * 3) : 1,
    exclude: (x, z) => near(x, z, 2) && ring.s(x, z) < 1.5 || items.some(q => holds(q, x, z, .8)),
    treeOut: (x, z) => near(x, z, 4) && ring.s(x, z) < 2.2 || segDist(x, z, entrance, laneEnd) < 2 || items.some(q => holds(q, x, z, 1.2)),
    bushOut: (x, z) => near(x, z, 3) && (ring.s(x, z) < .6 || items.some(q => holds(q, x, z, 1.3))),
    paint(c, x, z, Cl) { if (!near(x, z, 3)) return;
      c.lerp(Cl.forestFloor, (1 - smooth(-1, 3, ring.s(x, z))) * .35); c.lerp(Cl.dirt, worn(x, z) * .72); c.lerp(Cl.path, (1 - smooth(.5, 1.5, segDist(x, z, entrance, laneEnd))) * .6); c.lerp(Cl.mud, (1 - smooth(F.r + .2, F.r + 1.6, Math.hypot(x - F.x, z - F.z))) * .6);
      spec.paint?.(c, x, z, Cl, { items, noise, salt }); },
    // the ground it moved is earth under grass: no bare rock is drawn on the steeper banks round the clearing
    paintEarthworks: (c, x, z) => near(x, z, KT.blend) ? 1 - smooth(KT.blend * .6, KT.blend, ring.s(x, z)) : 0,
    // a road ends on the clearing, before the fire: '<site>', '<site>/entrance'
    anchor(name) { return name === '' || name === 'entrance' ? [{ p: { x: lerp(laneEnd.x, entrance.x, .25), z: lerp(laneEnd.z, entrance.z, .25) } }] : null; },
    roadBad: (x, z) => near(x, z, 2) && (holds(F, x, z, .5) || items.some(q => !q.low && holds(q, x, z, .4))),
    // the clearing is evened out already: its road cuts nothing there
    roadKeep: (x, z) => near(x, z, 3) ? smooth(-1, 1.5, ring.s(x, z)) : 1,
    mapShapes: () => [...items.filter(q => K.map[q.kind]).map(q => ({ kind: K.map[q.kind], x: q.x, z: q.z, w: q.w || 2 * q.r, d: q.d || 2 * q.r, r: q.r, ry: q.ry })), { kind: 'fire', x: F.x, z: F.z, r: F.r, w: 2 * F.r, d: 2 * F.r, ry: 0 }],
  };
}
export const pickSize = S => ['small', 'medium'].includes(S.params?.size) ? S.params.size : streamOf(S, 'size').rand() < .5 ? 'small' : 'medium';
export const clampInt = (v, a, b) => clamp(Math.round(v), a, b);
