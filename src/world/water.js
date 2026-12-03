// Water planes (one per chunk that holds water).
import * as THREE from 'three';
import { C, HALF, WL } from './constants.js';
import { CS, NCH } from './chunks.js';
import { TC, TH, TV } from './heightmap.js';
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
    let low = false; for (let j = cz * cpc; j <= (cz + 1) * cpc && !low; j++) for (let i = cx * cpc; i <= (cx + 1) * cpc; i++) if (TH[j * TV + i] < WL + .1) { low = true; break; }
    if (!low) continue;
    const w = new THREE.Mesh(geo, m); w.position.set(-HALF + (cx + .5) * CS, WL, -HALF + (cz + .5) * CS); w.receiveShadow = true; w.renderOrder = 3; scene.add(w);
  }
}
