// Geometry helpers: matrices, per-face painting, merging, closed-mesh jitter.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand } from './random.js';
import { hash2 } from './noise.js';

export const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/* ---------- geometry painting: one solid colour per face ---------- */
export const _col = new THREE.Color(), _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _vc = new THREE.Vector3();
export function paint(geo, colour, matrix, vary = .06) {   // colour: hex | Color | fn(cx,cy,cz,nx,ny,nz,out)
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv'); if (matrix) g.applyMatrix4(matrix);
  const p = g.attributes.position, arr = new Float32Array(p.count * 3);
  for (let f = 0; f < p.count; f += 3) {
    _va.fromBufferAttribute(p, f); _vb.fromBufferAttribute(p, f + 1); _vc.fromBufferAttribute(p, f + 2);
    if (typeof colour === 'function') {
      const cx = (_va.x + _vb.x + _vc.x) / 3, cy = (_va.y + _vb.y + _vc.y) / 3, cz = (_va.z + _vb.z + _vc.z) / 3;
      _vb.sub(_va); _vc.sub(_va); _vb.cross(_vc).normalize(); colour(cx, cy, cz, _vb.x, _vb.y, _vb.z, _col);
    } else _col.set(colour);
    const k = 1 + (rand() - .5) * 2 * vary;
    for (let v = 0; v < 3; v++) { arr[(f + v) * 3] = _col.r * k; arr[(f + v) * 3 + 1] = _col.g * k; arr[(f + v) * 3 + 2] = _col.b * k; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
export const merge = parts => mergeGeometries(parts);
export function jitter(geo, amt, seed = 0) {   // move shared vertices together so the mesh stays closed
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.round(x * 97) * 7 + Math.round(y * 89) * 13 + Math.round(z * 83) * 31 + seed * 7919;
    p.setXYZ(i, x + (hash2(k, 1) - .5) * amt, y + (hash2(k, 2) - .5) * amt, z + (hash2(k, 3) - .5) * amt); }
  return geo;
}
