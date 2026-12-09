// Triangle draw order for less overdraw. The camera always looks along the same isometric direction, so the triangles of a
// static mesh can be stored front to back once: the GPU then rejects hidden pixels with the depth test before shading them
// (walls under a roof, the far side of a rock). Instanced geometries (trees, posts) are rotated per instance, so they are
// stored top down instead (crowns before trunks). Only the order of opaque triangles changes, so the image is the same.
import * as THREE from 'three';
import { ISO_DIR } from '../camera/camera.js';

const _v = new THREE.Vector3();
function sortTriangles(geo, key) {   // non-indexed geometry, sorted by descending key(vertex) summed per triangle
  const pos = geo.attributes.position, n = pos.count / 3, k = new Float32Array(n);
  for (let t = 0; t < n; t++) { let s = 0; for (let j = 0; j < 3; j++) s += key(_v.fromBufferAttribute(pos, t * 3 + j)); k[t] = s; }
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => k[b] - k[a]);
  for (const a of Object.values(geo.attributes)) {
    const w = a.itemSize * 3, src = a.array.slice();
    for (let i = 0; i < n; i++) a.array.set(src.subarray(order[i] * w, order[i] * w + w), i * w);
    a.needsUpdate = true;
  }
}

// systems (userData.sys from tagSystem) whose static meshes are sorted; the terrain gained nothing (a height field hardly overlaps itself)
export function sortDrawOrder(scene, frontToBack = ['village', 'rocks'], topDown = ['vegetation', 'village']) {
  const seen = new Set();
  for (const o of scene.children) {
    const sys = o.userData.sys;
    o.traverse(m => {
      if (!m.isMesh || m.geometry.index || seen.has(m.geometry) || m.material.transparent) return;
      if (m.isInstancedMesh) { if (topDown.includes(sys)) { seen.add(m.geometry); sortTriangles(m.geometry, v => v.y); } return; }
      if (!frontToBack.includes(sys)) return;
      seen.add(m.geometry); m.updateMatrixWorld(true);
      const M = m.matrixWorld; sortTriangles(m.geometry, v => v.applyMatrix4(M).dot(ISO_DIR));   // nearest to the camera first
    });
  }
}
