// The smoke of a work camp (its kilns' vents, its fire): thin columns of low-poly puffs like the houses' (village.js buildSmoke), but all of a
// camp's in one instanced mesh that the vertex shader moves (one draw call, nothing to update per frame but the shared clock).
import * as THREE from 'three';
import { rand, rr } from '../../utils/random.js';
import { C } from '../../world/constants.js';
import { smokeTime } from './village.js';

let mat = null;
function smokeMaterial() {
  if (mat) return mat;
  mat = new THREE.MeshLambertMaterial({ color: C.smoke, transparent: true, depthWrite: false, flatShading: true });
  mat.onBeforeCompile = sh => { sh.uniforms.uSmokeT = smokeTime;
    sh.vertexShader = 'attribute vec3 aPuff;\nuniform float uSmokeT;\nvarying float vPuff;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      float q = fract(uSmokeT * .1 * aPuff.y + aPuff.x), k = aPuff.z;   // aPuff: its phase, its speed, the column's strength
      vPuff = sin(3.14159 * q) * .3 * min(1., .55 + k * .45);
      vec3 transformed = position * (.07 + q * .4 * k) + vec3(q * 1.5 + sin(uSmokeT * .8 + aPuff.x * 9.) * .14 * q, q * 3.6 * k, q * .65);`);
    sh.fragmentShader = 'varying float vPuff;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.a *= vPuff;'); };
  return mat;
}
// sources: [{ x, y, z, k: how strong (1: a kiln's vent) }]
export function buildCampSmoke(scene, sources, puffs) {
  if (!sources.length) return null;
  const n = sources.length * puffs, geo = new THREE.IcosahedronGeometry(1, 0), a = new Float32Array(n * 3), m = new THREE.InstancedMesh(geo, smokeMaterial(), n), M = new THREE.Matrix4();
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(.8, 1.9, .3), 3.2);   // where a column's puffs can be
  sources.forEach((s, i) => { const ph = rand(); for (let k = 0; k < puffs; k++) { const j = i * puffs + k; a[j * 3] = (ph + k / puffs) % 1; a[j * 3 + 1] = rr(.94, 1.06); a[j * 3 + 2] = s.k; m.setMatrixAt(j, M.makeTranslation(s.x, s.y, s.z)); } });
  geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(a, 3)); m.computeBoundingSphere(); m.renderOrder = 6; scene.add(m); return m;
}
