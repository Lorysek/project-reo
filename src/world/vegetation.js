// Chunk-instanced vegetation (trees, bushes, grass, flowers, pebbles); the forest mask is world/placing.js.
import * as THREE from 'three';
import { mulberry32, rand, rr } from '../utils/random.js';
import { clamp, lerp, smooth } from '../utils/math.js';
import { hash2 } from '../utils/noise.js';
import { M4, _col, jitter, merge, paint } from '../utils/geometry.js';
import { C } from './constants.js';
import { ChunkedInstances } from './chunks.js';
import { greyFace, ledgePlants } from './rocks.js';
import { TOWN_PLANTS } from '../sites/build/rocktown.js';
import { addRecords, place } from './placing.js';
export { computeForest } from './placing.js';

/* =====================================================================
   VEGETATION (chunked instancing)
   ===================================================================== */
export function canopyFace(cx, cy, cz, nx, ny, nz, out) { out.copy(C.canopyDark).lerp(C.canopyLight, clamp(ny * .6 + .45 + (rand() - .5) * .3, 0, 1)); }
export function deciduousGeo(blobs, detail, seed) {   // ≤300 tris
  const R = mulberry32(seed), parts = [paint(new THREE.CylinderGeometry(.13, .22, 2.6, 6, 1, true), C.wood, M4(0, 1.0, 0))];
  for (let i = 0; i < blobs; i++) { const a = R() * 6.28, d = i === 0 ? 0 : .55 + R() * .45, r = (i === 0 ? 1.2 : .85) + R() * .3;
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, detail), .18), canopyFace, M4(Math.cos(a) * d, 2.6 + (i === 0 ? .35 : R() * .6), Math.sin(a) * d, 0, 0, 0, 1, .9, 1), .05)); }
  return merge(parts);
}
export function coniferGeo(tiers, seed) {
  const R = mulberry32(seed), parts = [paint(new THREE.CylinderGeometry(.1, .17, 1.8, 6, 1, true), C.wood, M4(0, .5, 0))];
  for (let i = 0; i < tiers; i++) { const t = i / (tiers - 1), r = lerp(1.35, .6, t), h = lerp(1.9, 1.4, t);
    parts.push(paint(new THREE.ConeGeometry(r, h, 7), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.conifer).multiplyScalar(ny < -.5 ? .7 : .9 + rand() * .25), M4(0, 1.2 + i * 1.05 + h / 2, 0, rr(-.05, .05), R() * 6.28, rr(-.05, .05)), .04)); }
  return merge(parts);
}
export function pineGeo(seed) {   // Scots pine, ≤250 tris: crooked trunk (grey-brown → orange-red), bare lower 2/3, flat umbrella crown
  const R = mulberry32(seed), parts = [], H = 7.5 + R() * 2, crownY = H * .7;
  let x = 0, z = 0;
  for (let i = 0; i < 4; i++) { const y0 = H * .82 * i / 4, y1 = H * .82 * (i + 1) / 4, nx = x + (R() - .5) * .4, nz = z + (R() - .5) * .4, len = y1 - y0;
    parts.push(paint(new THREE.CylinderGeometry(.13 - i * .022, .2 - i * .022, len + .05, 6, 1, true), (cx, cy) => _col.copy(C.pineBarkLow).lerp(C.pineBark, smooth(H * .3, H * .6, cy)),
      M4((x + nx) / 2, (y0 + y1) / 2, (z + nz) / 2, (nz - z) / len, 0, -(nx - x) / len), .03)); x = nx; z = nz; }
  const tx = x, tz = z, n = 3 + Math.floor(R() * 4);
  for (let i = 0; i < n; i++) { const top = i === 0, a = R() * 6.28, d = top ? 0 : .7 + R() * .7, by = top ? H * .9 : crownY + R() * H * .2, r = top ? 1.25 : .8 + R() * .5;
    const cx = tx + Math.cos(a) * d, cz = tz + Math.sin(a) * d;
    if (!top) parts.push(paint(new THREE.CylinderGeometry(.035, .06, d + .2, 4, 1, true), C.pineBark, M4((tx + cx) / 2, by - .25, (tz + cz) / 2, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1), .03));
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, 0), .2, seed + i), (px, py, pz, nx, ny) => _col.copy(C.pineB).lerp(C.pineA, clamp(ny * .5 + .5, 0, 1)), M4(cx, by, cz, 0, R() * 6, 0, 1, .38, 1), .03)); }
  return merge(parts);
}
export function birchGeo(seed) {   // slender white trunk with dark marks, small light crown (~130 tris)
  const R = mulberry32(seed), parts = [], H = 5 + R() * 1.5;
  parts.push(paint(new THREE.CylinderGeometry(.08, .14, H, 6, 4, true), (cx, cy) => _col.copy(hash2(Math.round(cy * 3.3), seed) < .3 ? C.birchMark : C.birchBark), M4(0, H / 2, 0), .02));
  for (let i = 0; i < 4; i++) { const a = R() * 6.28, d = i ? .4 + R() * .3 : 0;
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(.6 + R() * .3, 0), .15, seed + i), (px, py, pz, nx, ny) => _col.copy(C.birchLeaf).multiplyScalar(.8 + .25 * (ny * .5 + .5)), M4(Math.cos(a) * d, H * .78 + R() * H * .25, Math.sin(a) * d, 0, 0, 0, 1, 1.35, 1), .03)); }
  return merge(parts);
}
export function bushGeo(seed) { const R = mulberry32(seed), parts = [], n = 2 + Math.floor(R() * 2);
  for (let i = 0; i < n; i++) { const a = R() * 6.28, d = i ? .35 : 0, r = .45 + R() * .25; parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, 0), .12), canopyFace, M4(Math.cos(a) * d, r * .7, Math.sin(a) * d, 0, 0, 0, 1, .8, 1), .06)); }
  return merge(parts); }
export function grassGeo() { const parts = []; for (let i = 0; i < 3; i++) { const a = i * 2.1;
  parts.push(paint(new THREE.ConeGeometry(.06, .5 + i * .08, 3, 1, true), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.grassShade).lerp(C.meadow, rand() * .5), M4(Math.cos(a) * .08, .25, Math.sin(a) * .08, Math.sin(a) * .35, 0, -Math.cos(a) * .35), .05)); }
  return merge(parts); }
export function flowerGeo() { return merge([paint(new THREE.OctahedronGeometry(.11, 0), '#FFFFFF', M4(0, .32, 0), 0), paint(new THREE.CylinderGeometry(.015, .015, .3, 3, 1, true), '#8FB860', M4(0, .15, 0), 0)]); }
// trees by the forest layer, bushes, grass, flowers, bank tufts and pebbles (worldgen/placement.js, per chunk with derived
// streams), the rock faces' ledge plants placed with the rocks, and the plants on the sandstone towers
export function buildVegetation(scene) {
  const DEC = [deciduousGeo(2, 1, 11), deciduousGeo(3, 1, 23), deciduousGeo(4, 0, 37)].map(g => new ChunkedInstances(g));
  const CON = [coniferGeo(3, 5), coniferGeo(4, 9), coniferGeo(4, 13)].map(g => new ChunkedInstances(g));
  const BUSH = [bushGeo(41), bushGeo(57)].map(g => new ChunkedInstances(g, false)), GRASS = new ChunkedInstances(grassGeo(), false), FLOW = new ChunkedInstances(flowerGeo(), false);   // bushes and ground cover cast no shadow
  const PINE = [pineGeo(61), pineGeo(73), pineGeo(89)].map(g => new ChunkedInstances(g)), BIRCH = [birchGeo(97), birchGeo(103)].map(g => new ChunkedInstances(g));
  const PEB = new ChunkedInstances(paint(jitter(new THREE.DodecahedronGeometry(1, 0), .3, 9), greyFace, null, .1), false);
  const pick = set => set[Math.floor(rand() * set.length)];
  const recs = [...ledgePlants(), ...place('plants'), ...place('scatter')];
  addRecords(recs, { dec: DEC, con: CON, pine: PINE, birch: BIRCH, bush: BUSH, grass: [GRASS], flower: [FLOW], pebble: [PEB] }, r => r.set === 'flower' ? C.flowers[r.fc].clone() : null);
  for (const p of TOWN_PLANTS) { if (p.pine) pick(PINE).add(p.x, p.y, p.z, rr(0, 6.28), p.s, p.s * rr(.8, 1.2), p.s, .12, null, rr(-.12, .12), rr(-.12, .12));   // pines & bushes on tower tops
    else pick(BUSH).add(p.x, p.y, p.z, rr(0, 6.28), p.s * 1.4, p.s * 1.2, p.s * 1.4, .14); }
  [...DEC, ...CON, ...PINE, ...BIRCH, ...BUSH, GRASS, FLOW, PEB].forEach(c => c.build(scene));
}
