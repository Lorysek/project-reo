// Water planes of the lakes and rivers (one per chunk that holds water), each at the level of its centre (world/waterLevel.js
// waterBodyLevelAt). Site water draws itself (a town's moat: sites/build/town.js).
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
export function buildWater(scene) {
  const m = new THREE.MeshLambertMaterial({ color: C.water, transparent: true, opacity: .72, flatShading: true });
  m.onBeforeCompile = waterShader;
  const geo = new THREE.PlaneGeometry(CS, CS, 32, 32); geo.rotateX(-Math.PI / 2);
  const cpc = Math.round(CS / TC);
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    let low = false; for (let j = cz * cpc; j <= (cz + 1) * cpc && !low; j++) for (let i = cx * cpc; i <= (cx + 1) * cpc; i++) if (TH[j * TV + i] < waterBodyLevelAt(vx(i), vx(j)) + .1) { low = true; break; }
    if (!low) continue;
    const x = -HALF + (cx + .5) * CS, z = -HALF + (cz + .5) * CS, w = new THREE.Mesh(geo, m); w.position.set(x, waterBodyLevelAt(x, z), z); w.receiveShadow = true; w.renderOrder = 3; scene.add(w);
  }
}
