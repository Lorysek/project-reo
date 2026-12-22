// Water planes of the lakes and rivers (one per chunk that holds water), each at the level of its centre (world/waterLevel.js
// waterBodyLevelAt); where the level changes across it (a river falling, a moat joined to one: sites/moat.js) its vertices follow the
// level, so neighbouring planes and joins meet without a step. A town's moat with a level of its own draws itself (sites/build/town.js).
import * as THREE from 'three';
import { C, HALF } from './constants.js';
import { CS, NCH } from './chunks.js';
import { TC, TH, TV, vx } from './heightmap.js';
import { waterBodyLevelAt } from './waterLevel.js';
import { waterShader } from '../shaders/water.js';

/* =====================================================================
   WATER — one translucent plane per chunk that actually holds water
   ===================================================================== */
export const waveTime = { value: 0 };
// the plane's geometry with its vertices at the water's level (the shared one where the level is the same all over it)
function levelled(geo, x, y, z) {
  const p = geo.attributes.position, dy = Array.from({ length: p.count }, (_, k) => waterBodyLevelAt(x + p.getX(k), z + p.getZ(k)) - y); if (dy.every(d => Math.abs(d) < 1e-4)) return geo;
  const g = geo.clone(); dy.forEach((d, k) => g.attributes.position.setY(k, d)); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
export function buildWater(scene) {
  const m = new THREE.MeshLambertMaterial({ color: C.water, transparent: true, opacity: .72, flatShading: true });
  m.onBeforeCompile = waterShader;
  const geo = new THREE.PlaneGeometry(CS, CS, 32, 32); geo.rotateX(-Math.PI / 2);
  const cpc = Math.round(CS / TC);
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    let low = false; for (let j = cz * cpc; j <= (cz + 1) * cpc && !low; j++) for (let i = cx * cpc; i <= (cx + 1) * cpc; i++) if (TH[j * TV + i] < waterBodyLevelAt(vx(i), vx(j)) + .1) { low = true; break; }
    if (!low) continue;
    const x = -HALF + (cx + .5) * CS, z = -HALF + (cz + .5) * CS, y = waterBodyLevelAt(x, z), w = new THREE.Mesh(levelled(geo, x, y, z), m); w.position.set(x, y, z); w.receiveShadow = true; w.renderOrder = 3; scene.add(w);
  }
}
