// Chunked instancing: instances are bucketed per 32-unit chunk so off-screen chunks are culled.
import * as THREE from 'three';
import { rand } from '../utils/random.js';
import { clamp } from '../utils/math.js';
import { M4 } from '../utils/geometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  constructor(geo, cast = true, mat = matVC) { this.geo = geo; this.cast = cast; this.mat = mat; this.lists = new Map(); }
  add(x, y, z, ry, sx, sy = sx, sz = sx, tint = .08, color = null, rx = 0, rz = 0) {
    const k = chunkOf(x, z); let l = this.lists.get(k); if (!l) this.lists.set(k, l = []);
    l.push(M4(x, y, z, rx, ry, rz, sx, sy, sz), color || new THREE.Color(1 + (rand() - .5) * tint, 1 + (rand() - .5) * tint, 1 + (rand() - .5) * tint));
  }
  build(scene) {
    for (const l of this.lists.values()) { const n = l.length / 2, im = new THREE.InstancedMesh(this.geo, this.mat, n);
      for (let i = 0; i < n; i++) { im.setMatrixAt(i, l[i * 2]); im.setColorAt(i, l[i * 2 + 1]); }
      im.castShadow = this.cast; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); }
  }
}
// Chunked merging: static geometries (already painted, in local space) placed by a matrix and merged into ONE mesh per chunk:
// a whole town quarter is a single draw call, still culled per chunk. Bucketed by the given (x, z).
export class ChunkedMerge {
  constructor(mat = matVC, cast = true) { this.mat = mat; this.cast = cast; this.lists = new Map(); }
  add(geo, x, z, matrix) { const k = chunkOf(x, z); let l = this.lists.get(k); if (!l) this.lists.set(k, l = []); l.push(matrix ? geo.applyMatrix4(matrix) : geo); }
  build(scene) {
    const out = [];
    for (const l of this.lists.values()) { const m = new THREE.Mesh(mergeGeometries(l), this.mat); m.castShadow = this.cast; m.receiveShadow = true; scene.add(m); out.push(m); }
    return out;
  }
}
