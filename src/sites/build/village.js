// A village (the `village` prefab, src/sites/village.js plans it): houses, smoke, palisade & gate towers, props, gardens, fields,
// jetties, the training dummies; its fire pit (sites/build/firePits.js) and court (court.js). Also the shared house, roof,
// smoke and gate-tower builders the town uses.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { pickR, rand, rr } from '../../utils/random.js';
import { angDiff, lerp } from '../../utils/math.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { ChunkedInstances } from '../../world/chunks.js';
import { heightAt } from '../../world/worldData.js';
import { GN, cellCenter, forCircle, markBlocked, markOccupied, markRect, occupied } from '../../nav/grid.js';
import { buildCourt, buildGranary } from './court.js';
import { buildFirePit } from './firePits.js';
import { workshopGeo } from './town.js';
import { houseGeometry } from './houseParts.js';
import { LOOK, palisadePostGeo, shieldGeo } from './look.js';
import { buildLandmarks } from '../landmarks/index.js';
export { houseGeometry, roofParts, thatchSlabGeo } from './houseParts.js';   // (moved)

const RING = CONFIG.sites.village.ring;   // the gate towers' defaults

/* =====================================================================
   VILLAGE — houses on levelled pads, palisade, well, fire, gardens, fields, jetties, dummies
   ===================================================================== */
export const smokeSources = [], smokePuffs = [], smokeTime = { value: 0 };   // smokeTime: the clock of the camps' smoke (campSmoke.js)
export function buildSmoke(scene, from = 0) {   // faint thin wisps of low-poly puffs rising through the roof ridge (sources from index `from`)
  const geo = new THREE.IcosahedronGeometry(1, 0);
  for (const src of smokeSources.slice(from)) for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: C.smoke, transparent: true, opacity: 0, depthWrite: false, flatShading: true }));
    m.renderOrder = 6; scene.add(m); smokePuffs.push({ m, src, ph: i / 8, sp: rr(.9, 1.1) }); }
}
export function updateSmoke(t) { smokeTime.value = t;
  for (const s of smokePuffs) { const p = (t * .1 * s.sp + s.ph) % 1;
    s.m.position.set(s.src.x + p * 1.6 + Math.sin(t * .8 + s.ph * 9) * .15, s.src.y + p * 3.4, s.src.z + p * .7);
    s.m.scale.setScalar(.12 + p * .45); s.m.rotation.set(p * 3, p * 2, 0); s.m.material.opacity = Math.sin(Math.PI * p) * .2; }
}
export function buildHouse(scene, H) {
  if (H.type === 'workshop') return placeProp(scene, [workshopGeo(H)], H.x, H.z, H.ry), markRect(H.x, H.z, H.w / 2 + .3, H.d / 2 + .3, H.ry);
  if (H.type === 'granary') return buildGranary(scene, H);
  const { w, d } = H, { geo, yR } = houseGeometry(H.type === 'barn' ? { ...H, type: 'wattle' } : H);
  const mesh = new THREE.Mesh(geo, matVC); mesh.castShadow = mesh.receiveShadow = true;   // no chimneys anywhere
  mesh.position.set(H.x, heightAt(H.x, H.z) - .05, H.z); mesh.rotation.y = H.ry; scene.add(mesh);
  if (H.smoke) { mesh.updateMatrixWorld(true); smokeSources.push(mesh.localToWorld(new THREE.Vector3(w * .18, yR + .3, .15))); }   // smoke seeping through the thatch
  markRect(H.x, H.z, w / 2 + .35, d / 2 + .35, H.ry);
}
export const vanes = [];
// log tower with gate passage, open doors, lookout gallery, shingled pyramid roof, finial + vane, steps up from the causeway.
// T (optional) resizes it: { B tower half-width, P passage half-width, wallH, passH, steps } (Lhota's towers: a wagon-wide passage)
export function buildGateTower(scene, g, T = {}) {
  const B = T.B ?? RING.towerHalf, P = T.P ?? RING.passageHalf, wallH = T.wallH ?? 3.4, passH = T.passH ?? 2.3, lh = .34, parts = [], wood = () => pickR(C.palisade);
  const foot = T.footing ?? 1.5;   // the footing sunk into the rampart: deep enough for the ditch side of the tower
  parts.push(paint(new THREE.BoxGeometry(2 * B + .3, foot, 2 * B + .3), C.greyB, M4(0, -foot / 2, 0), .1));
  for (let y = lh / 2; y < wallH; y += lh) {                                                                             // horizontal log walls
    for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.26, lh * .9, 2 * B), wood(), M4(s * B, y, 0)));
    for (const s of [-1, 1]) { if (y > passH) parts.push(paint(new THREE.BoxGeometry(2 * B + .26, lh * .9, .26), wood(), M4(0, y, s * B)));
      else for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(B - P, lh * .9, .26), wood(), M4(t * (B + P) / 2, y, s * B))); } }
  for (const s of [-1, 1]) { for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.26, passH + .2, .34), C.wood, M4(t * P, (passH + .2) / 2, s * B)));
    parts.push(paint(new THREE.BoxGeometry(2 * P + .7, .24, .38), C.wood, M4(0, passH + .12, s * B))); }               // door posts & lintels
  parts.push(paint(new THREE.BoxGeometry(2 * P, .1, 2 * B), C.path, M4(0, .05, 0)));                                  // passage floor
  const Gw = B + .45, gy = wallH;                                                                                        // lookout gallery, wider than the base
  parts.push(paint(new THREE.BoxGeometry(2 * Gw, .22, 2 * Gw), C.wood, M4(0, gy + .11, 0)));
  for (const s of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.3, .3, 2 * Gw), C.wood, M4(s * (Gw - .25), gy - .12, 0)));
  for (const a of [-1, -1 / 3, 1 / 3, 1]) for (const b of [-1, 1]) {
    parts.push(paint(new THREE.BoxGeometry(.18, 1.9, .18), wood(), M4(a * Gw, gy + 1.17, b * Gw)));
    if (Math.abs(a) < 1) parts.push(paint(new THREE.BoxGeometry(.18, 1.9, .18), wood(), M4(b * Gw, gy + 1.17, a * Gw))); }
  for (let side = 0; side < 4; side++) { const ry = side * Math.PI / 2, at = (y, geo, col) => parts.push(paint(geo, col, M4(Math.sin(ry) * Gw, y, Math.cos(ry) * Gw, 0, ry, 0)));
    at(gy + .45, new THREE.BoxGeometry(2 * Gw, .5, .08), wood());               // parapet boards
    at(gy + 1.0, new THREE.BoxGeometry(2 * Gw + .1, .1, .12), C.woodLight);     // railing (window openings above it, between the posts)
    at(gy + 2.1, new THREE.BoxGeometry(2 * Gw + .2, .18, .18), C.wood); }       // top beam
  if (LOOK.shields) for (const x of [-.62, 0, .62]) parts.push(shieldGeo(.38).applyMatrix4(M4(x * Gw, gy + .62, Gw + .06)));   // the style's shields on the outer parapet
  const roofR = Gw * Math.SQRT2 + .8, roofH = 3.4, roofY = gy + 2.2;             // steep overhanging four-sided roof, dark shingles
  parts.push(paint(new THREE.ConeGeometry(roofR, roofH, 4, 3), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.shingle).multiplyScalar(.82 + rand() * .32), M4(0, roofY + roofH / 2, 0, 0, Math.PI / 4, 0), .1));
  parts.push(paint(new THREE.CylinderGeometry(.05, .09, .7, 5), C.wood, M4(0, roofY + roofH + .3, 0)), paint(new THREE.OctahedronGeometry(.13, 0), C.woodLight, M4(0, roofY + roofH + .65, 0)));
  for (const t of [-1, 1]) { const dx = .17 * t, dz = .985;                     // two heavy door leaves standing open (outward)
    parts.push(paint(new THREE.BoxGeometry(P, passH - .15, .13), C.wood, M4(t * P + dx * P / 2, (passH - .15) / 2, B + .1 + dz * P / 2, 0, Math.atan2(-dz, dx), 0)));
    parts.push(paint(new THREE.BoxGeometry(P * .9, .12, .16), C.greyB, M4(t * P + dx * P / 2, passH * .7, B + .1 + dz * P / 2, 0, Math.atan2(-dz, dx), 0))); }
  const nSteps = g.span ? 0 : T.steps ?? RING.steps, rise = RING.crest / RING.steps, run = RING.stepRun;   // steps from the causeway up the bank to the gate
  for (let i = 0; i < nSteps; i++) { const top = -(i + .5) * rise; parts.push(paint(new THREE.BoxGeometry(2 * P + .5, top + 1.4, run), i % 2 ? C.wood : C.woodLight, M4(0, (top - 1.4) / 2, B + .15 + i * run + run / 2))); }
  const mesh = new THREE.Mesh(merge(parts), matVC); mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(g.crest.x, heightAt(g.crest.x, g.crest.z), g.crest.z); mesh.rotation.y = Math.atan2(g.dx, g.dz); scene.add(mesh);
  const vane = new THREE.Mesh(merge([paint(new THREE.BoxGeometry(.75, .04, .04), '#2E2A26', M4(0, 0, 0)), paint(new THREE.BoxGeometry(.03, .24, .34), '#2E2A26', M4(-.3, .1, 0)),
    paint(new THREE.ConeGeometry(.06, .16, 4), '#2E2A26', M4(.42, 0, 0, 0, 0, -Math.PI / 2))]), matVC);
  vane.position.set(0, roofY + roofH + .85, 0); vane.userData.ph = rand() * 6; mesh.add(vane); vanes.push(vane);
}
export function buildFortification(scene, V) {
  const R = V.ring, KR = V.K.ring, cx = V.x, cz = V.z, wall = a => V.sideAt(a).wall > .5, ditch = a => V.sideAt(a).ditch > .5;
  const posts = new ChunkedInstances(palisadePostGeo());   // closed ring of sharpened logs on the rampart crest, joining both towers (the look's posts)
  for (let a = 0; a < Math.PI * 2; a += KR.postSpacing / R.R(a)) {
    const p = R.point(a), x = p.x, z = p.z; if (!wall(a) || R.info(x, z).lat < KR.towerHalf + .12) continue;
    posts.add(x, heightAt(x, z) - .25, z, rr(0, 6), rr(.9, 1.1), rr(.85, 1.12), rr(.9, 1.1), 0, pickR(C.palisade).clone().multiplyScalar(rr(.9, 1.1)), rr(-.05, .05), rr(-.05, .05));
    markBlocked(x, z, .3); }
  posts.build(scene);
  V.gates.forEach(g => buildGateTower(scene, g, { B: KR.towerHalf, P: KR.passageHalf, steps: KR.steps, footing: KR.footing }));
  const cand = [];   // small shallow puddles in the lowest spots of the ditch
  for (let a = 0; a < Math.PI * 2; a += .05) { if (!ditch(a)) continue; const F = R.frame(a), q = F.at(2.25), x = q.x, z = q.z; if (R.info(x, z).lat > 3.5) cand.push({ x, z, a, h: heightAt(x, z) }); }
  cand.sort((p, q) => p.h - q.h);
  const pm = new THREE.MeshLambertMaterial({ color: C.fordWater, transparent: true, opacity: .8, flatShading: true }), used = [];
  for (const c of cand) { if (used.length >= RING.puddles) break; if (used.some(u => Math.abs(angDiff(u.a, c.a)) < .5)) continue; used.push(c);
    const m = new THREE.Mesh(new THREE.CircleGeometry(rr(.4, .7), 6).rotateX(-Math.PI / 2), pm); m.scale.set(rr(1.2, 1.8), 1, 1); m.rotation.y = -c.a + Math.PI / 2; m.position.set(c.x, c.h + .04, c.z); m.receiveShadow = true; scene.add(m); }
  forCircle(cx, cz, R.reach + 6, k => { const x = cellCenter(k % GN), z = cellCenter(Math.floor(k / GN)), I = R.info(x, z); if (I.s > -3.4 && I.s < 4.8 && wall(I.a)) occupied[k] = 1; });   // no scenery on the earthworks
}
export function placeProp(scene, parts, x, z, ry = 0) { const m = new THREE.Mesh(merge(parts), matVC); m.position.set(x, heightAt(x, z), z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; }
export function wellParts() {
  return [paint(new THREE.CylinderGeometry(.85, .95, .8, 8, 1, true), C.rock, M4(0, .4, 0)), paint(new THREE.CylinderGeometry(.7, .7, .05, 8), '#2E6E78', M4(0, .3, 0)),
    paint(new THREE.CylinderGeometry(.9, .9, .12, 8), C.greyC, M4(0, .8, 0)), paint(new THREE.BoxGeometry(.14, 1.9, .14), C.wood, M4(-.95, .95, 0)), paint(new THREE.BoxGeometry(.14, 1.9, .14), C.wood, M4(.95, .95, 0)),
    paint(new THREE.CylinderGeometry(.07, .07, 2.1, 5), C.woodLight, M4(0, 1.55, 0, 0, 0, Math.PI / 2)), paint(new THREE.BoxGeometry(2.4, .1, 1.0), C.thatch, M4(0, 2.05, .35, .6, 0, 0)),
    paint(new THREE.BoxGeometry(2.4, .1, 1.0), C.thatch, M4(0, 2.05, -.35, -.6, 0, 0)), paint(new THREE.CylinderGeometry(.16, .13, .26, 6), C.woodLight, M4(0, 1.15, 0))];
}
export function buildVillageProps(scene, V) {
  if (V.well) { const wp = V.well; placeProp(scene, wellParts(), wp.x, wp.z, wp.ry); markBlocked(wp.x, wp.z, 1.05); markOccupied(wp.x, wp.z, 1.6); }
  buildFirePit(scene, V.id);   // the settlement's fire pit (data/settlements.json firePit)
  for (const p of V.logStacks) { const parts = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) parts.push(paint(new THREE.CylinderGeometry(.17, .17, 1.8, 6), r % 2 ? C.woodLight : C.wood, M4(0, .17 + r * .3, (c - (3 - r) / 2) * .36, 0, 0, Math.PI / 2)));   // the logs lie along x, stacked across z
    placeProp(scene, parts, p.x, p.z, p.ry); markRect(p.x, p.z, .95, .8, p.ry, .1); }
  V.gardens.forEach(G => buildVillageGarden(scene, G));
  for (const F of V.fields) forRect(F, .5, (x, z) => markOccupied(x, z, .5));   // no grass, flowers or bushes on the fields
  V.jetties.forEach(J => buildJetty(scene, J));
}
const forRect = (R, step, fn) => { const c = Math.cos(R.ry), s = Math.sin(R.ry);
  for (let lx = -R.w / 2; lx <= R.w / 2; lx += step) for (let lz = -R.d / 2; lz <= R.d / 2; lz += step) fn(R.x + lx * c + lz * s, R.z - lx * s + lz * c); };
function buildVillageGarden(scene, GARDEN) {   // fenced garden (entrance gap on one side)
  const gp = [], { w, d } = GARDEN, corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]];
  const rail = (x0, z0, x1, z1) => { const len = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(z1 - z0, x1 - x0); for (const y of [.4, .75]) gp.push(paint(new THREE.BoxGeometry(len, .06, .06), C.woodLight, M4((x0 + x1) / 2, y, (z0 + z1) / 2, 0, -a, 0))); };
  for (let s = 0; s < 4; s++) { const [x0, z0] = corners[s], [x1, z1] = corners[(s + 1) % 4], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1.2);
    for (let i = 0; i <= n; i++) { const t = i / n; if (s === 3 && t > .3 && t < .7) continue; gp.push(paint(new THREE.CylinderGeometry(.06, .07, 1, 5), C.wood, M4(lerp(x0, x1, t), .5, lerp(z0, z1, t)))); }
    if (s === 3) { rail(x0, z0, lerp(x0, x1, .3), lerp(z0, z1, .3)); rail(lerp(x0, x1, .7), lerp(z0, z1, .7), x1, z1); } else rail(x0, z0, x1, z1); }
  for (let r = -d / 2 + .8; r < d / 2 - .5; r += .8) for (let c = -w / 2 + .8; c < w / 2 - .5; c += .7) gp.push(paint(new THREE.IcosahedronGeometry(.2, 0), rand() < .5 ? C.canopyLight : C.grassShade, M4(c, .15, r + .4)));
  placeProp(scene, gp, GARDEN.x, GARDEN.z, GARDEN.rot);
  const c = Math.cos(GARDEN.rot), s = Math.sin(GARDEN.rot), toW = (lx, lz) => [GARDEN.x + lx * c + lz * s, GARDEN.z - lx * s + lz * c];
  for (let si = 0; si < 4; si++) { const [x0, z0] = corners[si], [x1, z1] = corners[(si + 1) % 4];
    for (let t = 0; t <= 1; t += .05) { if (si === 3 && t > .3 && t < .7) continue; const [x, z] = toW(lerp(x0, x1, t), lerp(z0, z1, t)); markBlocked(x, z, .2); } }
  for (let lx = -w / 2; lx <= w / 2; lx += .5) for (let lz = -d / 2; lz <= d / 2; lz += .5) { const [x, z] = toW(lx, lz); markOccupied(x, z, .5); }
}
function buildJetty(scene, J) {   // a plank jetty on piles from the shore into the lake (local x along the jetty)
  const parts = [], y = J.y, ry = Math.atan2(-J.dz, J.dx);
  for (let t = .2; t < J.len; t += .36) parts.push(paint(new THREE.BoxGeometry(.32, .1, J.w), rand() < .5 ? C.wood : C.woodLight, M4(t, y - .05, 0, 0, 0, rr(-.03, .03))));
  for (let t = 1; t < J.len; t += 2.2) for (const s of [-1, 1]) { const q = { x: J.x0 + J.dx * t, z: J.z0 + J.dz * t }, bot = heightAt(q.x - J.dz * s * J.w / 2, q.z + J.dx * s * J.w / 2) - .3;
    parts.push(paint(new THREE.CylinderGeometry(.1, .12, y - bot + .3, 5), C.wood, M4(t, (y + .3 + bot) / 2, s * (J.w / 2 - .05)))); }
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true; m.position.set(J.x0, 0, J.z0); m.rotation.y = ry; scene.add(m);
}
export const dummySpawns = [];   // { x, z, g, mat }: meshes built with the world (they draw from `rand`); entities/Dummy.js adopts them
export function buildDummies(scene, V) {
  for (const [x, z] of V.dummies) {
    const parts = [paint(new THREE.CylinderGeometry(.08, .1, 1.9, 6), C.wood, M4(0, .95, 0)), paint(new THREE.CylinderGeometry(.3, .36, .9, 7), C.straw, M4(0, 1.2, 0), .1),
      paint(new THREE.CylinderGeometry(.33, .33, .07, 7), C.wood, M4(0, 1.0, 0)), paint(new THREE.CylinderGeometry(.33, .33, .07, 7), C.wood, M4(0, 1.45, 0)),
      paint(new THREE.CylinderGeometry(.09, .09, 1.4, 6), C.straw, M4(0, 1.45, 0, 0, 0, Math.PI / 2), .1), paint(new THREE.IcosahedronGeometry(.25, 0), C.straw, M4(0, 1.95, 0), .1),
      paint(new THREE.BoxGeometry(.7, .08, .12), C.wood, M4(0, .04, 0)), paint(new THREE.BoxGeometry(.12, .08, .7), C.wood, M4(0, .04, 0))];
    const mat = matVC.clone(), mesh = new THREE.Mesh(merge(parts), mat); mesh.castShadow = mesh.receiveShadow = true;
    const g = new THREE.Group(); g.position.set(x, heightAt(x, z), z); g.rotation.y = rr(0, 6); g.add(mesh); scene.add(g);
    dummySpawns.push({ x, z, g, mat }); markBlocked(x, z, .45); markOccupied(x, z, 1.2); }
}

export function buildVillage(scene, V) {
  const smoke0 = smokeSources.length;
  V.houses.forEach(H => buildHouse(scene, H)); if (V.court) buildCourt(scene, V.court); buildSmoke(scene, smoke0);
  if (V.palisade) buildFortification(scene, V);
  buildVillageProps(scene, V); buildDummies(scene, V); markOccupied(V.x, V.z, 4);
  buildLandmarks(scene, V);
}
