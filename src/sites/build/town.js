// A town (the `town` prefab, src/sites/town.js plans it): palisade with a wall-walk, gate towers, moat bridges, the moat's water,
// reeds and lilies, houses, workshops, stalls, the well, storage pits, woodpiles, gardens, the cart, the princely court with its
// enclosure, the fire pit. Built in the site's own stream, before the vegetation (its footprints keep trees and grass away). Draw calls stay low: the palisade logs (town ring and the court's enclosure)
// are instanced per chunk; houses, workshops, stalls, props, the wall-walk and the bridges are merged into one mesh per
// chunk (a dense town's rows of houses, sheds and yard fences too: buildRows); the moat is one water mesh, its reeds and cattails one instanced mesh each, its lily pads instanced per chunk.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { inStream, pickR, rand, rr } from '../../utils/random.js';
import { lerp, smooth } from '../../utils/math.js';
import { vnoise } from '../../utils/noise.js';
import { M4, jitter, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { ChunkedInstances, ChunkedMerge, chunkOf } from '../../world/chunks.js';
import { heightAt } from '../../world/worldData.js';
import { GN, cellCenter, forCircle, markBlocked, markOccupied, markRect, occupied } from '../../nav/grid.js';
import { buildGateTower, buildSmoke, houseGeometry, roofParts, smokeSources, wellParts } from './village.js';
import { footing } from './houseParts.js';
import { closerGeometry, cornerTowerGeometry, townHouseGeometry, yardFenceGeometry, yardShedGeometry } from './townHouse.js';
import { buildCourt } from './court.js';
import { buildFirePit } from './firePits.js';
import { palisadePostGeo } from './look.js';
import { buildLandmarks } from '../landmarks/index.js';
import { buildStoneGate, buildStoneWall, stoneCornerGeometry } from './stoneWall.js';
import { cattailGeo, reedMaterial, reedTuftGeo } from '../../world/reeds.js';

const TAU = Math.PI * 2;
// the plan being built (one town at a time): its ring, constants and moat
let T, LR, LM, ringFrame, nearGate, wallAt;
// a box from (a) to (b) in world space, `w` wide, `h` thick, at heights ya → yb (tilted along its length)
function beam(a, b, ya, yb, w, h, col, vary = .06) {
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz, yb - ya);
  return paint(new THREE.BoxGeometry(len, h, w), col, M4((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2, 0, Math.atan2(-dz, dx), Math.atan2(yb - ya, Math.hypot(dx, dz))), vary);
}
const postGeo = (x, y0, y1, z, r, col) => paint(new THREE.CylinderGeometry(r, r * 1.1, y1 - y0, 5), col, M4(x, (y0 + y1) / 2, z), .08);

export function buildTown(scene, plan) {
  T = plan; LR = T.K.ring; LM = LR.moat; ringFrame = a => T.ring.frame(a); nearGate = (x, z, pad) => T.ring.info(x, z).lat < LR.towerHalf + pad;
  wallAt = a => T.sideAt(a).wall > .5;
  const smoke0 = smokeSources.length, statics = new ChunkedMerge();
  const posts = new ChunkedInstances(palisadePostGeo());   // the look's posts (look.js), for the ring and the court's enclosure
  const stone = T.wall === 'stone';   // params.wall: the dry-stone wall on its rampart (stoneWall.js), else the palisade
  if (stone) buildStoneWall(T, posts, statics); else buildPalisade(posts, statics);
  if (T.court) buildCourtEnclosure(scene, posts, statics);
  posts.build(scene);
  for (const G of T.gates) if (stone) buildStoneGate(scene, G, T); else buildGateTower(scene, { crest: G.tower, dx: G.dx, dz: G.dz }, { B: LR.towerHalf, P: LR.passageHalf, wallH: LR.wallH, passH: LR.passH, steps: 0, footing: LR.footing });
  for (const Bd of T.bridges) buildMoatBridge(statics, Bd);
  if (T.wet) buildMoat(scene);
  if (T.net) buildRows(statics);
  for (const H of T.houses) { if (H.soft) continue; const { geo, yR } = houseGeometry(H), y = heightAt(H.x, H.z) - .05, m = M4(H.x, y, H.z, 0, H.ry, 0);
    statics.add(geo, H.x, H.z, m); markRect(H.x, H.z, H.w / 2 + .35, H.d / 2 + .35, H.ry);
    if (H.smoke) smokeSources.push(new THREE.Vector3(H.w * .18, yR + .3, .15).applyMatrix4(m)); }
  for (const W of T.workshops) statics.add(workshopGeo(W), W.x, W.z, M4(W.x, heightAt(W.x, W.z) - .03, W.z, 0, W.ry, 0)), markRect(W.x, W.z, W.w / 2 + .3, W.d / 2 + .3, W.ry);
  for (const S of T.stalls) statics.add(S.soft ? onSlope(stallGeo(S), S) : stallGeo(S), S.x, S.z, M4(S.x, heightAt(S.x, S.z), S.z, 0, S.ry, 0)), markRect(S.x, S.z, S.w / 2 + .3, S.d / 2 + .35, S.ry);
  if (T.well) { const LWELL = T.well; statics.add(merge(wellParts()), LWELL.x, LWELL.z, M4(LWELL.x, heightAt(LWELL.x, LWELL.z), LWELL.z, 0, rr(0, 3), 0)); markBlocked(LWELL.x, LWELL.z, 1.05); markOccupied(LWELL.x, LWELL.z, 1.6); }
  T.pits.forEach((p, i) => { const ry = rr(0, 6);   // the turn from the town's stream (one draw, as before); the pit's own faces from its own
    statics.add(inStream(['site', T.id, 'pit', i], storagePitGeo), p.x, p.z, M4(p.x, heightAt(p.x, p.z), p.z, 0, ry, 0)); markBlocked(p.x, p.z, 1.05); markOccupied(p.x, p.z, 1.5); });
  T.woodpiles.forEach((w, i) => { statics.add(woodpileGeo(i % 2 === 0), w.x, w.z, M4(w.x, heightAt(w.x, w.z), w.z, 0, w.ry, 0)); markRect(w.x, w.z, 1, .8, w.ry, .1); });
  for (const G of T.gardens) buildGarden(statics, G);
  const LCART = T.cart; if (LCART) { statics.add(cartGeo(), LCART.x, LCART.z, M4(LCART.x, heightAt(LCART.x, LCART.z), LCART.z, 0, LCART.ry, 0)); markRect(LCART.x, LCART.z, .9, 1.9, LCART.ry, .1); }
  if (T.court) buildCourt(scene, T.court);
  buildFirePit(scene, T.id);
  statics.build(scene);
  buildSmoke(scene, smoke0);
  buildLandmarks(scene, T);
  if (T.net) for (const w of T.net.ways) for (let i = 0; i + 1 < w.pts.length; i++) forCircle((w.pts[i].x + w.pts[i + 1].x) / 2, (w.pts[i].z + w.pts[i + 1].z) / 2, w.hw[i] + .4, k => { occupied[k] = 1; });   // the streets
  // no scenery on the earthworks and the moat; the streets and yards stay clear of grass through the path mask and the footprints
  if (T.market) forCircle(T.market.x, T.market.z, T.market.r - 1.5, k => { occupied[k] = 1; });   // the bare market square
  forCircle(T.x, T.z, T.ring.reach + LR.lip + 2, k => { const x = cellCenter(k % GN), z = cellCenter(Math.floor(k / GN)), I = T.ring.info(x, z); if (I.s > LR.rampart[0] - .5 && I.s < LR.lip + .5 && wallAt(I.a)) occupied[k] = 1; });
}

/* ---------- a town on streets: the rows of houses, the yards behind them, the towers where the wall meets the river ---------- */
function buildRows(statics) {
  T.houses.forEach((H, i) => { if (!H.soft) return;   // on its stone footing, its floor at its door; every house's details from its own stream
    const F = footing(H, heightAt), { geo, yR } = inStream(['site', T.id, 'house', i], () => H.type === 'town' ? townHouseGeometry({ ...H, foot: F.foot }) : houseGeometry({ ...H, foot: F.foot }));
    const m = M4(H.x, F.y, H.z, 0, H.ry, 0); statics.add(geo, H.x, H.z, m); markRect(H.x, H.z, H.w / 2, H.d / 2, H.ry); for (const e of [.5, 1.2]) markOccupied(H.x + Math.sin(H.ry) * (H.d / 2 + e), H.z + Math.cos(H.ry) * (H.d / 2 + e), .9);   // no bush before the door
    if (H.smoke) smokeSources.push((H.gable ? new THREE.Vector3(.12, yR + .3, -H.d * .2) : new THREE.Vector3(H.w * .2, yR + .3, .1)).applyMatrix4(m)); });
  T.sheds.forEach((Q, i) => { const F = footing(Q, heightAt); statics.add(inStream(['site', T.id, 'shed', i], () => yardShedGeometry({ ...Q, foot: F.foot })), Q.x, Q.z, M4(Q.x, F.y, Q.z, 0, Q.ry, 0)); markRect(Q.x, Q.z, Q.w / 2, Q.d / 2, Q.ry, .1); });
  T.yards.forEach((Y, i) => { if (Y.what === 'garden') return; const c = Math.cos(Y.ry), s = Math.sin(Y.ry), toW = (lx, lz) => [Y.x + lx * c + lz * s, Y.z - lx * s + lz * c], y0 = heightAt(Y.x, Y.z);
    statics.add(inStream(['site', T.id, 'yard', i], () => yardFenceGeometry(Y, (lx, lz) => heightAt(...toW(lx, lz)) - y0)), Y.x, Y.z, M4(Y.x, y0, Y.z, 0, Y.ry, 0));
    for (let t = -1; t <= 1; t += .1) markBlocked(...toW(t * Y.w / 2, -Y.d / 2), .12); });
  T.closers.forEach((Q, i) => { const c = Math.cos(Q.ry), s = Math.sin(Q.ry), y0 = heightAt(Q.x, Q.z);
    statics.add(inStream(['site', T.id, 'closer', i], () => closerGeometry(Q, i, lx => heightAt(Q.x + lx * c, Q.z - lx * s) - y0)), Q.x, Q.z, M4(Q.x, y0, Q.z, 0, Q.ry, 0)); for (let t = -.5; t <= .5; t += .1) markBlocked(Q.x + t * Q.w * c, Q.z - t * Q.w * s, .15); });
  const K = T.K.bothBanks.corner;
  for (const [i, q] of T.corners.entries()) { let lo = Infinity; for (const a of [-1, 1]) for (const b of [-1, 1]) lo = Math.min(lo, heightAt(q.x + a * K.half, q.z + b * K.half));
    const y = heightAt(q.x, q.z); statics.add(inStream(['site', T.id, 'corner', i], () => T.wall === 'stone' ? stoneCornerGeometry(K.half, T.K.stone, Math.max(1, y - lo + .7)) : cornerTowerGeometry({ ...K, footing: Math.max(K.footing, y - lo + .8) })), q.x, q.z, M4(q.x, y, q.z, 0, q.ry, 0)); markRect(q.x, q.z, K.half + .15, K.half + .15, q.ry); }
}

/* ---------- town wall: sharpened logs on the rampart crest, the wall-walk on posts behind them, stairs and ladders ---------- */
function buildPalisade(posts, statics) {
  const P = LR.posts, W = LR.walkway, wc = () => pickR(C.palisade);
  const turnIn = a => { const v = Math.hypot(1, (T.ring.R(a + 1e-3) - T.ring.R(a - 1e-3)) / 2e-3 / T.ring.R(a)); return v > P.steep ? v : 1; };
  for (let a = 0; a < TAU; a += P.spacing / T.ring.R(a) / turnIn(a)) {
    const p = T.ring.point(a); if (!wallAt(a) || nearGate(p.x, p.z, .12) || (T.corners || []).some(q => Math.hypot(q.x - p.x, q.z - p.z) < T.K.bothBanks.corner.half - .1)) continue;
    posts.add(p.x, heightAt(p.x, p.z) - .3, p.z, rr(0, 6), P.girth * rr(.9, 1.1), P.height * rr(.88, 1.1), P.girth * rr(.9, 1.1), 0, wc().clone().multiplyScalar(rr(.9, 1.1)), rr(-.04, .04), rr(-.04, .04));
    markBlocked(p.x, p.z, .32);
  }
  // wall-walk: plank deck on cross beams carried by two rows of posts, a simple railing on the inner edge (decorative)
  const s0 = -W.inset, s1 = -W.inset - W.width, n = Math.ceil(TAU * T.R / W.postStep);
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const a = i / n * TAU, F = ringFrame(a), o = F.at(s0), q = F.at(s1), yd = heightAt(F.P.x, F.P.z) + W.y, gap = nearGate(F.P.x, F.P.z, .5) || !wallAt(a) || (T.corners || []).some(q => Math.hypot(q.x - F.P.x, q.z - F.P.z) < T.K.bothBanks.corner.half + .4) || (T.river && T.river.clear(F.P.x, F.P.z) < T.K.bothBanks.corner.at);
    const cur = gap ? null : { o, q, yd, a };
    if (cur) {
      const parts = [postGeo(o.x, heightAt(o.x, o.z) - .2, yd - .06, o.z, .09, C.wood), postGeo(q.x, heightAt(q.x, q.z) - .2, yd - .06, q.z, .09, C.wood),
        beam(o, q, yd - .1, yd - .1, .16, .14, C.woodLight), postGeo(q.x, yd, yd + W.railH, q.z, .05, C.wood)];
      if (prev) { const mo = { x: (o.x + prev.o.x) / 2, z: (o.z + prev.o.z) / 2 };
        for (let k = 0; k < 3; k++) { const t0 = k / 3, t1 = (k + 1) / 3, w = W.width / 3 - .03, mA = { x: lerp(prev.o.x, prev.q.x, (t0 + t1) / 2), z: lerp(prev.o.z, prev.q.z, (t0 + t1) / 2) }, mB = { x: lerp(o.x, q.x, (t0 + t1) / 2), z: lerp(o.z, q.z, (t0 + t1) / 2) };
          parts.push(beam(mA, mB, prev.yd, yd, w, .07, rand() < .5 ? C.wood : C.woodLight, .1)); }   // three plank runs
        parts.push(beam(prev.q, q, prev.yd + W.railH, yd + W.railH, .07, .07, C.woodLight), beam(prev.q, q, prev.yd + W.railH * .5, yd + W.railH * .5, .05, .05, C.wood));
        statics.add(merge(parts), mo.x, mo.z); }
      else statics.add(merge(parts), o.x, o.z);
    }
    prev = cur;
  }
  const a0 = T.gates[0].a + Math.PI / W.stairs;   // stairs and ladders spread round the ring, between the gates
  for (let i = 0; i < W.stairs; i++) { const a = a0 + i / W.stairs * TAU, F = ringFrame(a); if (!wallAt(a) || nearGate(F.P.x, F.P.z, 3) || (T.river && T.river.clear(F.P.x, F.P.z) < 9)) continue; statics.add(i % 2 ? ladderGeo(F) : stairGeo(F), F.P.x, F.P.z); }
}
function stairGeo(F) {   // a steep flight down the rampart's inner slope, from the wall-walk's inner edge
  const W = LR.walkway, top = F.at(-W.inset - W.width), yTop = heightAt(F.P.x, F.P.z) + W.y, run = 3.4, foot = F.at(-W.inset - W.width - run), yFoot = heightAt(foot.x, foot.z);
  const parts = [], tx = -F.nz, tz = F.nx, side = s => ({ x: s.x, z: s.z }), n = Math.max(5, Math.round((yTop - yFoot) / .32));
  for (const l of [-.45, .45]) { const A = { x: top.x + tx * l, z: top.z + tz * l }, B = { x: foot.x + tx * l, z: foot.z + tz * l }; parts.push(beam(side(A), side(B), yTop - .05, yFoot, .08, .2, C.wood)); }
  for (let k = 1; k < n; k++) { const t = k / n, p = { x: lerp(top.x, foot.x, t), z: lerp(top.z, foot.z, t) }, y = lerp(yTop, yFoot, t);
    parts.push(paint(new THREE.BoxGeometry(.32, .06, .95), rand() < .5 ? C.wood : C.woodLight, M4(p.x, y, p.z, 0, Math.atan2(-F.nz, F.nx), 0))); }
  return merge(parts);
}
function ladderGeo(F) {   // a leaning ladder against the wall-walk
  const W = LR.walkway, top = F.at(-W.inset - W.width + .05), yTop = heightAt(F.P.x, F.P.z) + W.y + .5, foot = F.at(-W.inset - W.width - 1.5), yFoot = heightAt(foot.x, foot.z) - .05;
  const parts = [], tx = -F.nz, tz = F.nx;
  for (const l of [-.28, .28]) parts.push(beam({ x: top.x + tx * l, z: top.z + tz * l }, { x: foot.x + tx * l, z: foot.z + tz * l }, yTop, yFoot, .07, .07, C.woodLight));
  for (let k = 1; k < 8; k++) { const t = k / 8, p = { x: lerp(top.x, foot.x, t), z: lerp(top.z, foot.z, t) };
    parts.push(paint(new THREE.CylinderGeometry(.03, .03, .6, 4), C.wood, M4(p.x, lerp(yTop, yFoot, t), p.z, Math.PI / 2, Math.atan2(tx, tz), 0))); }
  return merge(parts);
}

/* ---------- the moat: still murky water, lily pads, reeds and cattails along the banks and across its silted stretches ---------- */
function buildMoat(scene) {
  // the water: a flat strip at the moat's level, one mesh per world chunk (culled like the rest)
  const N = 720, ring = [], strips = new Map(), wmat = new THREE.MeshLambertMaterial({ color: C.moatWater, transparent: true, opacity: .88, flatShading: true, side: THREE.DoubleSide });
  const levelAt = T.waterAt || (() => T.WM), edge = T.river ? .32 : .5, siltAt = T.siltAt, wetAt = a => T.sideAt(a).ditch > edge, lhotaDeckAt = T.bridges.length ? (x, z) => { for (const B of T.bridges) { const ox = x - B.x0, oz = z - B.z0, t = ox * B.ax + oz * B.az; if (t > -.2 && t < B.len + .2 && Math.abs(-ox * B.az + oz * B.ax) <= B.hw) return 1; } return null; } : () => null;
  for (let i = 0; i <= N; i++) { const F = ringFrame(i / N * TAU); ring.push([F.at(LM.inner[0] - .2), F.at(LM.outer[1] + .3)]); }
  // (a moat joined to a river or lake is drawn by its water planes: world/water.js)
  for (let i = 0; i < N && !T.join; i++) { if (!wetAt((i + .5) / N * TAU)) continue; const [a0, b0] = ring[i], [a1, b1] = ring[i + 1], k = chunkOf((a0.x + b1.x) / 2, (a0.z + b1.z) / 2), WM = levelAt((a0.x + b1.x) / 2, (a0.z + b1.z) / 2);
    let pos = strips.get(k); if (!pos) strips.set(k, pos = []);
    pos.push(a0.x, WM, a0.z, b0.x, WM, b0.z, a1.x, WM, a1.z, a1.x, WM, a1.z, b0.x, WM, b0.z, b1.x, WM, b1.z); }
  for (const pos of strips.values()) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const water = new THREE.Mesh(geo, wmat); water.receiveShadow = true; water.renderOrder = 3; scene.add(water); }
  // reeds: patches along both banks, across most of the width where the moat silted up (instanced per chunk)
  const RD = CONFIG.layout.lake.reeds, mat = reedMaterial(RD.sway), MAXR = 2600, MAXC = 120, colr = new THREE.Color();
  const reeds = new ChunkedInstances(reedTuftGeo(), false, mat), cats = new ChunkedInstances(cattailGeo(), false, mat);
  let n = 0, nc = 0;
  for (let t = 0; t < MAXR * 12 && n < MAXR; t++) {
    const a = rand() * TAU, F = ringFrame(a), s = rr(LM.inner[0] + .6, LM.outer[1] - .6), p = F.at(s), h = heightAt(p.x, p.z), silt = siltAt(a), WM = levelAt(p.x, p.z);
    if (!wetAt(a) || h > WM + .2 || h < WM - .9 || lhotaDeckAt(p.x, p.z) !== null || nearGate(p.x, p.z, 2.5)) continue;
    const bankI = 1 - smooth(.6, 2.2, s - LM.inner[1] + 1), bankO = smooth(LM.outer[0] - 1.6, LM.outer[0] + .2, s);
    const patch = smooth(.42, .62, vnoise(Math.cos(a) * 9 + s * .2, Math.sin(a) * 9));
    const dens = Math.max(silt * .95, Math.max(bankI, bankO) * patch);
    if (rand() > dens) continue;
    const sc = rr(.8, 1.2), dry = rand() < RD.dryShare;
    colr.copy(C.reed).lerp(C.reedDry, dry ? rr(.65, 1) : rr(0, .2)).multiplyScalar(rr(.9, 1.08));
    const rx = rr(-.13, .13), ry = rr(0, TAU), rz = rr(-.13, .13);
    reeds.add(p.x, h - .05, p.z, ry, sc, rr(RD.height[0], RD.height[1]), sc, 0, colr.clone(), rx, rz); n++;
    if (nc < MAXC && rand() < .05) { const cx = p.x + rr(-.2, .2), cz = p.z + rr(-.2, .2), crx = rr(-.08, .08), cry = rr(0, TAU), crz = rr(-.08, .08), s0 = rr(.9, 1.2), s1 = rr(1.5, 2.3), s2 = rr(.9, 1.2);
      cats.add(cx, h - .05, cz, cry, s0, s1, s2, 0, new THREE.Color(1, 1, 1).multiplyScalar(rr(.92, 1.06)), crx, crz); nc++; }
  }
  reeds.build(scene); cats.build(scene);
  const padG = new THREE.CircleGeometry(.36, 10, .35, TAU - .7).rotateX(-Math.PI / 2), pads = [new ChunkedInstances(paint(padG.clone(), C.lily, null, .08), false),
    new ChunkedInstances(merge([paint(padG.clone(), C.lily, null, .08), paint(new THREE.OctahedronGeometry(.07, 0), C.lilyFlower, M4(.05, .05, .05, 0, 0, 0, 1, .7, 1), .04)]), false)];
  const placed = [];
  for (let i = 0, t = 0; i < 46 && t < 5000; t++) {   // lily pads in small groups on the open water
    const a = rand() * TAU, F = ringFrame(a), p = F.at(rr(LM.inner[1] + .3, LM.outer[0] - .3)), WM = levelAt(p.x, p.z);
    if (!wetAt(a) || heightAt(p.x, p.z) > WM - .35 || siltAt(a) > .3 || lhotaDeckAt(p.x, p.z) !== null || nearGate(p.x, p.z, 1.5) || placed.some(q => Math.hypot(q.x - p.x, q.z - p.z) < .7)) continue;
    if (vnoise(Math.cos(a) * 14, Math.sin(a) * 14) < .45) continue;
    pads[rand() < .2 ? 1 : 0].add(p.x, WM + .045, p.z, rr(0, TAU), rr(.7, 1.3), 1, undefined, .1); placed.push(p); i++; }
  pads.forEach(c => c.build(scene));
}
function buildMoatBridge(statics, Bd) {   // sturdy plank bridge on piles: local x along the bridge (outward), z across
  const WM = T.waterAt ? T.waterAt(Bd.cx, Bd.cz) : T.WM, parts = [], L = Bd.len, hw = Bd.hw, y = t => { const u = t / L; return lerp(Bd.y0, Bd.y1, u) + LR.bridge.rise * Math.sin(Math.PI * u); };
  for (let t = .18; t < L; t += .38) parts.push(paint(new THREE.BoxGeometry(.34, .14, hw * 2 + .4), rand() < .5 ? C.wood : C.woodLight, M4(t, y(t) - .07, 0, 0, 0, rr(-.025, .025))));
  for (const l of [-hw + .25, 0, hw - .25]) for (let k = 0; k < 4; k++) { const t0 = k * L / 4, t1 = (k + 1) * L / 4;   // stringers under the deck
    parts.push(paint(new THREE.BoxGeometry(Math.hypot(t1 - t0, y(t1) - y(t0)) + .05, .22, .2), C.wood, M4((t0 + t1) / 2, (y(t0) + y(t1)) / 2 - .25, l, 0, 0, Math.atan2(y(t1) - y(t0), t1 - t0)))); }
  const bottom = WM - T.depth - .4;
  for (const t of [L * .3, L * .7]) { parts.push(paint(new THREE.BoxGeometry(.24, .24, hw * 2 + .7), C.wood, M4(t, y(t) - .45, 0)));   // pile bents in the water
    for (const l of [-hw - .05, -hw / 3, hw / 3, hw + .05]) parts.push(paint(new THREE.CylinderGeometry(.15, .17, y(t) - .45 - bottom, 6), C.wood, M4(t, (y(t) - .45 + bottom) / 2, l))); }
  for (const side of [-1, 1]) {   // posts and two rails
    for (let k = 0; k <= 4; k++) { const t = Math.min(L - .15, Math.max(.15, k * L / 4)); parts.push(paint(new THREE.BoxGeometry(.18, 1.05, .18), C.wood, M4(t, y(t) + .45, side * (hw + .12)))); }
    for (const [hy, th] of [[.95, .1], [.5, .07]]) for (let k = 0; k < 8; k++) { const t0 = k * L / 8, t1 = (k + 1) * L / 8;
      parts.push(paint(new THREE.BoxGeometry(Math.hypot(t1 - t0, y(t1) - y(t0)) + .04, th, th), C.woodLight, M4((t0 + t1) / 2, (y(t0) + y(t1)) / 2 + hy, side * (hw + .12), 0, 0, Math.atan2(y(t1) - y(t0), t1 - t0)))); } }
  statics.add(merge(parts), Bd.cx, Bd.cz, M4(Bd.x0, 0, Bd.z0, 0, Math.atan2(-Bd.az, Bd.ax), 0));
}

/* ---------- buildings and props (local: front / door toward +z) ---------- */
export function workshopGeo(W) {   // open-sided shed: corner posts, plank back wall, thatched gable roof, workbench, tools; a forge hearth and anvil
  const parts = [], { w, d } = W, top = 2.1;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.18, top, .18), C.wood, M4(sx * (w / 2 - .1), top / 2, sz * (d / 2 - .1))));
  parts.push(paint(new THREE.BoxGeometry(w, top - .2, .1), C.woodLight, M4(0, (top - .2) / 2, -d / 2 + .05)));
  for (const sx of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.08, .6, d - .3), C.wood, M4(sx * (w / 2 - .1), .5, 0)));   // low side boards
  for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(w + .1, .16, .16), C.wood, M4(0, top - .05, sz * (d / 2 - .1))));
  roofParts(w, d, top, 46, .55, parts, C.wood, Math.round(W.a));
  parts.push(paint(new THREE.BoxGeometry(1.7, .1, .65), C.woodLight, M4(-w / 2 + 1.1, .85, -d / 2 + .55)));   // workbench
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.08, .82, .08), C.wood, M4(-w / 2 + 1.1 + sx * .7, .41, -d / 2 + .55 + sz * .24)));
  parts.push(paint(new THREE.BoxGeometry(.5, .05, .05), C.wood, M4(-w / 2 + .8, .93, -d / 2 + .5, 0, .3, 0)), paint(new THREE.BoxGeometry(.12, .1, .16), C.iron, M4(-w / 2 + .58, .95, -d / 2 + .43, 0, .3, 0)));   // hammer
  parts.push(paint(new THREE.CylinderGeometry(.025, .025, .9, 4), C.wood, M4(-w / 2 + .35, .55, -d / 2 + .2, 0, 0, .25)), paint(new THREE.BoxGeometry(.06, .22, .18), C.iron, M4(-w / 2 + .45, .98, -d / 2 + .2, 0, 0, .25)));   // axe against the wall
  for (let i = 0; i < 3; i++) parts.push(paint(new THREE.BoxGeometry(.04, .5, .04), C.iron, M4(-w / 2 + 1.5 + i * .2, 1.5, -d / 2 + .13, 0, 0, (i - 1) * .15)));   // tools hung on the back wall
  if (W.forge) {
    const fx = w / 2 - 1.1, fz = -d / 2 + .8;
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; parts.push(paint(jitter(new THREE.DodecahedronGeometry(.22, 0), .08), C.greyB, M4(fx + Math.cos(a) * .55, .32, fz + Math.sin(a) * .45))); }
    parts.push(paint(new THREE.BoxGeometry(1.1, .5, .9), C.greyB, M4(fx, .25, fz), .12), paint(new THREE.BoxGeometry(.75, .06, .6), C.ember, M4(fx, .52, fz), .25));
    for (let i = 0; i < 5; i++) parts.push(paint(new THREE.OctahedronGeometry(.08, 0), C.emberHot, M4(fx + rr(-.25, .25), .56, fz + rr(-.2, .2)), .2));
    parts.push(paint(new THREE.BoxGeometry(.5, .28, .35), '#5A3E2A', M4(fx - .85, .4, fz, 0, .2, .15)));   // leather bellows
    parts.push(paint(new THREE.CylinderGeometry(.28, .32, .55, 7), C.wood, M4(fx - .4, .28, fz + 1.1)), paint(new THREE.BoxGeometry(.5, .22, .22), C.iron, M4(fx - .4, .66, fz + 1.1)),
      paint(new THREE.ConeGeometry(.11, .22, 4), C.iron, M4(fx - .07, .66, fz + 1.1, 0, 0, -Math.PI / 2)));   // anvil on a stump
    parts.push(paint(new THREE.BoxGeometry(.9, .35, .45), C.wood, M4(fx + .1, .18, fz + 1.7), .08), paint(new THREE.BoxGeometry(.78, .03, .33), '#3E6E78', M4(fx + .1, .33, fz + 1.7)));   // quench trough
  } else {
    parts.push(paint(new THREE.BoxGeometry(.7, .55, .6), C.woodLight, M4(w / 2 - .7, .28, -d / 2 + .6), .1), paint(new THREE.BoxGeometry(.6, .4, .5), C.wood, M4(w / 2 - .75, .2, -d / 2 + 1.35, 0, .4, 0), .1));   // crates
    for (let i = 0; i < 4; i++) parts.push(paint(new THREE.CylinderGeometry(.1, .1, 1.5, 5), C.woodLight, M4(w / 2 - .5, .1 + i * .2, .3, Math.PI / 2, 0, 0)));   // planks and staves
  }
  return merge(parts);
}
function barrelGeo(x, z, h = .75) { return [paint(new THREE.CylinderGeometry(.3, .27, h, 8), C.woodLight, M4(x, h / 2, z)), paint(new THREE.CylinderGeometry(.31, .31, .06, 8), C.iron, M4(x, h * .25, z)), paint(new THREE.CylinderGeometry(.31, .31, .06, 8), C.iron, M4(x, h * .75, z))]; }
function basketGeo(x, z, fruit) {
  const p = [paint(new THREE.CylinderGeometry(.26, .2, .26, 8, 1, true), C.straw, M4(x, .13, z)), paint(new THREE.CylinderGeometry(.2, .2, .03, 8), C.straw, M4(x, .02, z))];
  for (let i = 0; i < 5; i++) p.push(paint(new THREE.IcosahedronGeometry(.08, 0), fruit, M4(x + rr(-.1, .1), .25, z + rr(-.1, .1)), .1));
  return p;
}
// a stall without a pad: its feet, and what stands on the ground, follow the slope, the counter and the awning stay level
function onSlope(geo, S) {
  const p = geo.attributes.position, c = Math.cos(S.ry), s = Math.sin(S.ry), y0 = heightAt(S.x, S.z);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setY(i, y + (heightAt(S.x + x * c + z * s, S.z - x * s + z * c) - y0) * Math.min(1, Math.max(0, 1 - y / .86))); }
  return geo;
}
function stallGeo(S) {   // market stall: four posts, a counter with baskets, a sloping two-tone awning, barrels and sacks
  const parts = [], { w, d } = S, cloth = pickR(C.stallCloth), cloth2 = cloth.clone().lerp(C.daub, .45);
  for (const sx of [-1, 1]) { parts.push(paint(new THREE.BoxGeometry(.12, 2.2, .12), C.wood, M4(sx * (w / 2 - .06), 1.1, d / 2 - .06)), paint(new THREE.BoxGeometry(.12, 2.6, .12), C.wood, M4(sx * (w / 2 - .06), 1.3, -d / 2 + .06))); }
  const a = Math.atan2(.45, d), n = 5;
  for (let i = 0; i < n; i++) parts.push(paint(new THREE.BoxGeometry((w + .4) / n, .04, d + .6), i % 2 ? cloth : cloth2, M4(-(w + .4) / 2 + (i + .5) * (w + .4) / n, 2.42, 0, a, 0, 0), .04));
  parts.push(paint(new THREE.BoxGeometry(w + .4, .3, .03), cloth, M4(0, 2.08, d / 2 + .31), .04));   // valance
  parts.push(paint(new THREE.BoxGeometry(w - .2, .08, .75), C.woodLight, M4(0, .9, d / 2 - .45)), paint(new THREE.BoxGeometry(w - .2, .8, .06), C.wood, M4(0, .45, d / 2 - .1)));   // counter
  const fruits = [pickR(C.apple), pickR(C.apple), C.straw];
  for (let i = 0; i < 3; i++) for (const g of basketGeo(-w / 2 + .6 + i * (w - 1.2) / 2, d / 2 - .45, fruits[i])) parts.push(g.applyMatrix4(M4(0, .94, 0)));
  parts.push(...barrelGeo(w / 2 + .35, -.2), ...barrelGeo(w / 2 + .3, .45, .6));
  for (let i = 0; i < 2; i++) parts.push(paint(jitter(new THREE.IcosahedronGeometry(.3, 0), .08), C.daub, M4(-w / 2 + .5 + i * .55, .25, -d / 2 + .45, 0, 0, 0, 1, .85, .9), .08));   // sacks
  parts.push(paint(new THREE.CylinderGeometry(.16, .12, .35, 7), C.clay, M4(.4, .2, -d / 2 + .4)), paint(new THREE.CylinderGeometry(.12, .09, .28, 7), C.clay, M4(.75, .15, -d / 2 + .5)));   // clay pots
  return merge(parts);
}
// a covered storage pit (a grain pit): a mound of dug earth round a dark open mouth, four short posts with a plank frame, the thatched
// cover raised on the frame (the gap under it shows the posts and the mouth) and a ladder leaning out of the pit. Rim radius 1.25 (the
// plan reserves 2.2 × 2.2), height 1.65
function storagePitGeo() {
  const V = (x, y) => new THREE.Vector2(x, y), parts = [];
  parts.push(paint(new THREE.LatheGeometry([V(1.25, -.06), V(1.13, .17), V(.99, .27), V(.86, .14), V(.8, -.06)], 10), C.mud, null, .12));   // the earth mound, open in the middle
  parts.push(paint(new THREE.CircleGeometry(.82, 10), C.pitHole, M4(0, .02, 0, -Math.PI / 2, 0, 0), .04));                               // the mouth
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; parts.push(paint(new THREE.CylinderGeometry(.055, .065, .97, 5), C.woodLight, M4(Math.cos(a) * .74, .45, Math.sin(a) * .74))); }
  for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(1.2, .09, .1), C.wood, M4(0, .9, s * .52)), paint(new THREE.BoxGeometry(.1, .09, 1.2), C.wood, M4(s * .52, .9, 0)));   // the frame
  parts.push(paint(new THREE.ConeGeometry(1.12, .62, 9), C.thatch, M4(0, 1.24, 0), .08), paint(new THREE.CylinderGeometry(.05, .07, .24, 5), C.wood, M4(0, 1.62, 0)));   // the cover
  const b = [.05, -.32], t = [.62, .8], len = Math.hypot(t[0] - b[0], t[1] - b[1]), tilt = -Math.atan2(t[0] - b[0], t[1] - b[1]);                   // the ladder (in the x-y plane)
  for (const z of [-.15, .15]) parts.push(paint(new THREE.CylinderGeometry(.028, .028, len, 4), C.woodLight, M4((b[0] + t[0]) / 2, (b[1] + t[1]) / 2, z, 0, 0, tilt)));
  for (const f of [.4, .6, .8, .95]) parts.push(paint(new THREE.BoxGeometry(.05, .04, .34), C.woodLight, M4(b[0] + (t[0] - b[0]) * f, b[1] + (t[1] - b[1]) * f, 0)));
  return merge(parts);
}
function woodpileGeo(block) {   // stacked split logs; some with a chopping block and an axe
  const parts = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) parts.push(paint(new THREE.CylinderGeometry(.17, .17, 1.8, 6), r % 2 ? C.woodLight : C.wood, M4(0, .17 + r * .3, (c - (3 - r) / 2) * .36, 0, 0, Math.PI / 2)));   // along x, stacked across z
  if (block) parts.push(paint(new THREE.CylinderGeometry(.3, .34, .5, 7), C.wood, M4(1.4, .25, .3)), paint(new THREE.CylinderGeometry(.025, .025, .75, 4), C.woodLight, M4(1.4, .7, .3, 0, 0, .5)), paint(new THREE.BoxGeometry(.06, .18, .16), C.iron, M4(1.25, .5, .3, 0, 0, .5)));
  return merge(parts);
}
function buildGarden(statics, G) {   // wattle-fenced plot (entrance gap toward the market) with rows of vegetables
  const gp = [], { w, d } = G, corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const rail = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(z1 - z0, x1 - x0); for (const y of [.4, .75]) gp.push(paint(new THREE.BoxGeometry(len, .06, .06), C.woodLight, M4((x0 + x1) / 2, y, (z0 + z1) / 2, 0, -a, 0))); };
  for (let s = 0; s < 4; s++) { const [x0, z0] = corners[s], [x1, z1] = corners[(s + 1) % 4], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2), gate = s === 2;
    for (let i = 0; i <= n; i++) { const t = i / n; if (gate && t > .3 && t < .7) continue; gp.push(paint(new THREE.CylinderGeometry(.06, .07, 1, 5), C.wood, M4(lerp(x0, x1, t), .5, lerp(z0, z1, t)))); }
    if (gate) { rail(x0, z0, lerp(x0, x1, .3), lerp(z0, z1, .3)); rail(lerp(x0, x1, .7), lerp(z0, z1, .7), x1, z1); } else rail(x0, z0, x1, z1); }
  for (let r = -d / 2 + .8; r < d / 2 - .5; r += .8) for (let c = -w / 2 + .8; c < w / 2 - .5; c += .7) gp.push(paint(new THREE.IcosahedronGeometry(.2, 0), rand() < .5 ? C.canopyLight : C.grassShade, M4(c, .15, r + .1)));
  for (let c = -w / 2 + .9; c < w / 2 - .5; c += .9) gp.push(paint(new THREE.CylinderGeometry(.02, .02, 1.1, 3), C.woodLight, M4(c, .55, -d / 2 + .45)), paint(new THREE.IcosahedronGeometry(.16, 0), C.lush, M4(c, .7, -d / 2 + .45, 0, 0, 0, 1, 2.2, 1)));   // beans on sticks
  const c = Math.cos(G.rot), s = Math.sin(G.rot), toW = (lx, lz) => [G.x + lx * c + lz * s, G.z - lx * s + lz * c], geo = merge(gp), y0 = heightAt(G.x, G.z);
  if (G.soft) { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + heightAt(...toW(p.getX(i), p.getZ(i))) - y0); }   // a yard's garden has no pad: it lies on the slope
  statics.add(geo, G.x, G.z, M4(G.x, y0, G.z, 0, G.rot, 0));
  for (let si = 0; si < 4; si++) { const [x0, z0] = corners[si], [x1, z1] = corners[(si + 1) % 4];
    for (let t = 0; t <= 1; t += .05) { if (si === 2 && t > .3 && t < .7) continue; const [x, z] = toW(lerp(x0, x1, t), lerp(z0, z1, t)); markBlocked(x, z, .2); } }
  for (let lx = -w / 2; lx <= w / 2; lx += .5) for (let lz = -d / 2; lz <= d / 2; lz += .5) { const [x, z] = toW(lx, lz); markOccupied(x, z, .5); }
}
function cartGeo() {   // a two-wheeled wooden cart, shafts resting on the ground (local: shafts toward +z)
  const parts = [], wy = .62;
  parts.push(paint(new THREE.BoxGeometry(1.5, .1, 2.3), C.woodLight, M4(0, .9, -.2)));
  for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.06, .42, 2.3), C.wood, M4(s * .75, 1.15, -.2)));
  parts.push(paint(new THREE.BoxGeometry(1.5, .42, .06), C.wood, M4(0, 1.15, -1.33)));
  parts.push(paint(new THREE.BoxGeometry(1.95, .12, .12), C.wood, M4(0, wy, -.2)));   // axle
  for (const s of [-1, 1]) {
    parts.push(paint(new THREE.CylinderGeometry(wy, wy, .09, 12, 1, true), C.wood, M4(s * .95, wy, -.2, 0, 0, Math.PI / 2)), paint(new THREE.CylinderGeometry(.12, .12, .16, 6), C.woodLight, M4(s * .95, wy, -.2, 0, 0, Math.PI / 2)));
    for (let k = 0; k < 4; k++) parts.push(paint(new THREE.BoxGeometry(.05, wy * 2 - .08, .06), C.woodLight, M4(s * .95, wy, -.2, k * Math.PI / 4, 0, 0)));
    parts.push(paint(new THREE.BoxGeometry(.08, .08, 2.6), C.wood, M4(s * .45, .5, 1.95, -.33, 0, 0)));   // shafts, tips on the ground
  }
  parts.push(...barrelGeo(-.35, -.7, .6).map(g => g.applyMatrix4(M4(0, .95, 0))), paint(jitter(new THREE.IcosahedronGeometry(.32, 0), .08), C.daub, M4(.3, 1.2, -.1, 0, 0, 0, 1, .8, 1.1), .08));
  return merge(parts);
}

/* ---------- the princely court's enclosure: a lower palisade with one gate toward the market ---------- */
function buildCourtEnclosure(scene, posts, statics) {
  const LCOURT = T.court, F = T.K.court.fence, P = F.posts, gate = LCOURT.gateIn, courtFenceAt = LCOURT.fenceAt, wc = () => pickR(C.palisade);
  const n = Math.round(TAU * Math.sqrt((F.rx * F.rx + F.rz * F.rz) / 2) / P.spacing);
  for (let i = 0; i < n; i++) { const p = courtFenceAt(i / n * TAU); if (Math.hypot(p.x - gate.x, p.z - gate.z) < F.gateHalf + .05) continue;
    posts.add(p.x, heightAt(p.x, p.z) - .25, p.z, rr(0, 6), P.girth * rr(.9, 1.1), P.height * rr(.9, 1.08), P.girth * rr(.9, 1.1), 0, wc().clone().multiplyScalar(rr(.95, 1.12)), rr(-.04, .04), rr(-.04, .04));
    markBlocked(p.x, p.z, .3); }
  // the gate: two posts, a lintel, two door leaves standing open inward
  const ry = LCOURT.ry, gh = 2.5, hw = F.gateHalf, parts = [];
  for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.24, gh, .24), C.wood, M4(t * hw, gh / 2, 0)));
  parts.push(paint(new THREE.BoxGeometry(2 * hw + .6, .22, .3), C.wood, M4(0, gh - .05, 0)), paint(new THREE.BoxGeometry(2 * hw + .2, .12, .14), C.woodLight, M4(0, gh + .14, 0)));
  for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(hw - .05, 1.9, .1), C.wood, M4(t * (hw - .2), 1.0, -(hw - .05) / 2 - .1, 0, t * 1.35, 0)));
  statics.add(merge(parts), gate.x, gate.z, M4(gate.x, heightAt(gate.x, gate.z) - .05, gate.z, 0, ry, 0));
  for (const t of [-1, 1]) { const q = LCOURT.toW(t * hw, F.cz + F.rz); markBlocked(q.x, q.z, .2); }
}
