// Boulders, outcrops and fallen sandstone blocks; rock generation entry point (the rock town, then the placed grey rocks).
import * as THREE from 'three';
import { inStream, rand } from '../utils/random.js';
import { clamp } from '../utils/math.js';
import { jitter, paint } from '../utils/geometry.js';
import { C } from './constants.js';
import { ChunkedInstances } from './chunks.js';
import { heightAt } from './worldData.js';
import { addRecords, place } from './placing.js';
import { buildRockTown } from '../sites/build/rocktown.js';
import { sitesOf } from './sites.js';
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
// grey rocks (grey-rock ground, cliffs, high tops, meadow groups, river banks, loose) and the rock faces' outcrops and scree:
// worldgen/placement.js, per chunk with derived streams; here they become instances
let ledges = [];   // the ledge plants: vegetation's (world/vegetation.js)
export const ledgePlants = () => ledges;
export function buildGreyRocks() {
  const recs = [...place('rocks'), ...place('faces')]; ledges = recs;
  addRecords(recs, { outcrop: OUTCROPS, boulder: GBOULDERS });
}
export function buildRocks(scene) {
  inStream(['geometry', 'rocks'], () => { SBLOCKS = [0, 1].map(s => new ChunkedInstances(sandBlockGeo(s)));
    GBOULDERS = [0, 1, 2].map(s => new ChunkedInstances(greyBoulderGeo(s))); OUTCROPS = [0, 1, 2].map(s => new ChunkedInstances(outcropGeo(s))); });
  for (const P of sitesOf('rocktown')) inStream(['site', P.id], () => buildRockTown(scene, P));   // every rock town in its own stream
  buildGreyRocks();
  [...SBLOCKS, ...GBOULDERS, ...OUTCROPS].forEach(c => c.build(scene));
}
