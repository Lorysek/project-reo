// Boulders, outcrops and fallen sandstone blocks; rock generation entry point.
import * as THREE from 'three';
import { rand, rr } from '../utils/random.js';
import { clamp } from '../utils/math.js';
import { jitter, paint } from '../utils/geometry.js';
import { C, HALF, LAY, NX } from './constants.js';
import { ChunkedInstances } from './chunks.js';
import { BRIDGE, FORD, RH, RIVER, inRockTown, lakeEdgeDist, ridgeAt, ringInfo, uplandAt } from './layout.js';
import { LR, lhotaS } from './lhotaLayout.js';
import { forestAt, heightAt, pathMaskAt, slopeAt, waterLevelAt } from './worldData.js';
import { decorateRockFaces } from './rockFaces.js';
import { canPlace, markBlocked, markOccupied } from '../nav/grid.js';
import { buildRockTown } from './sandstone.js';
import { SUN_DIR } from './lighting.js';

/* =====================================================================
   ROCKS — sandstone pillars (mostly on the upland and cliff edges) & boulders
   ===================================================================== */
export const sandFace = () => (cx, cy, cz, nx, ny, nz, out) => {   // fallen blocks: same palette as the towers, shaded by orientation (no random noise)
  const lit = nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z;
  out.copy(C.ssMid).lerp(C.ssA, clamp(lit * .5 + .5, 0, 1) * .8); if (ny > .75) out.lerp(C.moss, .45); if (ny < -.3) out.copy(C.ssCrevice);
};
export const greyFace = (cx, cy, cz, nx, ny, nz, out) => {   // classic grey rock with occasional moss on top faces
  const lit = nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z, r = rand();
  out.copy(r < .4 ? C.greyA : r < .75 ? C.greyC : C.greyB); if (lit < -.3) out.lerp(C.greyB, .6);
  if (ny > .72 && rand() < .35) out.lerp(C.moss, .85);
};
export function sandBlockGeo(seed) { return paint(jitter(new THREE.BoxGeometry(1, 1, 1), .22, seed), sandFace(.05), null, .05); }                              // fallen sandstone block, 12 tris
export function greyBoulderGeo(seed) { const g = jitter(new THREE.DodecahedronGeometry(1, 0), .38, seed); g.scale(1, .72, 1); return paint(g, greyFace, null, .05); }   // 36 tris
export function outcropGeo(seed) { const g = new THREE.CylinderGeometry(.8, 1, 1, 7, 2); g.translate(0, .5, 0); return paint(jitter(g, .3, seed + 11), greyFace, null, .05); }   // 42 tris
export const minGround = (x, z, r) => { let m = heightAt(x, z); for (let a = 0; a < 6.28; a += 1.05) m = Math.min(m, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); return m; };
export let SBLOCKS, GBOULDERS, OUTCROPS;
export function placeGreyBoulder(x, z, s) { if (!canPlace(x, z, s * .8)) return false;
  GBOULDERS[Math.floor(rand() * 3)].add(x, minGround(x, z, s * .7) - .22 * s, z, rr(0, 6.28), s * rr(.8, 1.2), s * rr(.75, 1.15), s * rr(.8, 1.2)); markBlocked(x, z, s * .85); markOccupied(x, z, s + .4); return true; }
export function placeOutcrop(x, z, r, h) { if (!canPlace(x, z, r)) return false;
  OUTCROPS[Math.floor(rand() * 3)].add(x, minGround(x, z, r * .8) - .3, z, rr(0, 6.28), r, h, r * rr(.75, 1.1), .08, null, rr(-.08, .08), rr(-.08, .08)); markBlocked(x, z, r * .95); markOccupied(x, z, r + .6); return true; }

export function buildGreyRocks() {
  const G = LAY.greyRocks;
  const dry = (x, z) => pathMaskAt(x, z) < .05 && heightAt(x, z) > waterLevelAt(x, z) + .6 && Math.abs(x) < HALF - 4 && Math.abs(z) < HALF - 4 && !inRockTown(x, z, 8) && ringInfo(x, z).s > 6 && lhotaS(x, z) > LR.lip + 3;
  for (const A of G.areas) { const ax = NX(A.x), az = NX(A.z), ar = NX(A.r);
    for (let i = 0, t = 0; i < A.outcrops && t < 300; t++) { const a = rr(0, 6.28), d = Math.sqrt(rand()) * ar, x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d; if (dry(x, z) && placeOutcrop(x, z, rr(1.2, 2.6), rr(1.2, 3))) i++; }
    for (let i = 0; i < A.boulders; i++) { const a = rr(0, 6.28), d = rr(0, ar * 1.3), x = ax + Math.cos(a) * d, z = az + Math.sin(a) * d; if (dry(x, z)) placeGreyBoulder(x, z, rr(.4, 1.1)); } }
  for (let i = 0, t = 0; i < G.cliffOutcrops && t < 5000; t++) {                       // cliff edges
    const x = rr(-HALF + 6, HALF - 6), R = ridgeAt(x), z = R.zr - R.w * rr(.2, .8);
    if (R.w > 12 || !dry(x, z) || slopeAt(x, z) < .8) continue; if (placeOutcrop(x, z, rr(1.2, 2.4), rr(1.4, 3.2))) i++; }
  for (let i = 0, t = 0; i < G.ridgeTopOutcrops && t < 3000; t++) {                    // ridge tops
    const x = rr(-HALF + 6, HALF - 6), R = ridgeAt(x), z = R.zr - R.w - rr(3, 50);
    if (z < -HALF + 5 || !dry(x, z) || uplandAt(x, z) < .95) continue;
    if (placeOutcrop(x, z, rr(1, 2.2), rr(.8, 2))) { i++; for (let b = 0; b < 2; b++) { const bx = x + rr(-3, 3), bz = z + rr(-3, 3); if (dry(bx, bz)) placeGreyBoulder(bx, bz, rr(.4, .8)); } } }
  for (let gI = 0, t = 0; gI < G.meadowGroups && t < 2000; t++) {                      // boulder groups in the meadows
    const x = rr(-HALF + 8, HALF - 8), z = rr(-HALF + 8, HALF - 8); if (!dry(x, z) || forestAt(x, z) > .2 || slopeAt(x, z) > .3) continue; gI++;
    for (let b = 0, n = 3 + Math.floor(rand() * 3); b < n; b++) { const bx = x + rr(-2.5, 2.5), bz = z + rr(-2.5, 2.5); if (dry(bx, bz)) placeGreyBoulder(bx, bz, rr(.4, 1.2)); } }
  for (let i = 0, t = 0; i < G.riverRocks && t < 2000; t++) {                          // rocks along the river, partly in the water
    const q = 1 + Math.floor(rand() * (RIVER.length - 2)), a = RIVER[q - 1], b = RIVER[q + 1], l = Math.hypot(b.x - a.x, b.z - a.z), side = rand() < .5 ? -1 : 1, d = RH + rr(-.4, 1.6);
    const x = RIVER[q].x - (b.z - a.z) / l * d * side, z = RIVER[q].z + (b.x - a.x) / l * d * side;
    if (Math.abs(x) > HALF - 3 || Math.abs(z) > HALF - 3 || lakeEdgeDist(x, z) < 2 || Math.hypot(x - BRIDGE.cx, z - BRIDGE.cz) < 9 || Math.hypot(x - FORD.cx, z - FORD.cz) < 11) continue;
    if (placeGreyBoulder(x, z, rr(.35, .9))) i++; }
  for (let i = 0; i < G.loose; i++) { const x = rr(-HALF + 4, HALF - 4), z = rr(-HALF + 4, HALF - 4); if (dry(x, z)) placeGreyBoulder(x, z, rr(.3, .7)); }
}
export function buildRocks(scene) {
  SBLOCKS = [0, 1].map(s => new ChunkedInstances(sandBlockGeo(s)));
  GBOULDERS = [0, 1, 2].map(s => new ChunkedInstances(greyBoulderGeo(s))); OUTCROPS = [0, 1, 2].map(s => new ChunkedInstances(outcropGeo(s)));
  buildRockTown(scene); buildGreyRocks(); decorateRockFaces();
  [...SBLOCKS, ...GBOULDERS, ...OUTCROPS].forEach(c => c.build(scene));
}
