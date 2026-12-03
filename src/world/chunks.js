// Chunked instancing: instances are bucketed per 32-unit chunk so off-screen chunks are culled.
import * as THREE from 'three';
import { rand } from '../utils/random.js';
import { clamp } from '../utils/math.js';
import { M4 } from '../utils/geometry.js';
import { HALF, W } from './constants.js';
import { matVC } from './materials.js';

/* =====================================================================
   CHUNKS — terrain, water and every instanced object is split into
   square chunks so off-screen chunks are frustum-culled (also in the
   shadow pass). Draw cost no longer grows with the map area.
   ===================================================================== */
export const CS = W.chunkSize, NCH = Math.round(W.size / CS);
export const chunkOf = (x, z) => clamp(Math.floor((x + HALF) / CS), 0, NCH - 1) + clamp(Math.floor((z + HALF) / CS), 0, NCH - 1) * NCH;
export class ChunkedInstances {
  constructor(geo, cast = true) { this.geo = geo; this.cast = cast; this.lists = new Map(); }
  add(x, y, z, ry, sx, sy = sx, sz = sx, tint = .08, color = null, rx = 0, rz = 0) {
    const k = chunkOf(x, z); let l = this.lists.get(k); if (!l) this.lists.set(k, l = []);
    l.push(M4(x, y, z, rx, ry, rz, sx, sy, sz), color || new THREE.Color(1 + (rand() - .5) * tint, 1 + (rand() - .5) * tint, 1 + (rand() - .5) * tint));
  }
  build(scene) {
    for (const l of this.lists.values()) { const n = l.length / 2, im = new THREE.InstancedMesh(this.geo, matVC, n);
      for (let i = 0; i < n; i++) { im.setMatrixAt(i, l[i * 2]); im.setColorAt(i, l[i * 2 + 1]); }
      im.castShadow = this.cast; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); }
  }
}
