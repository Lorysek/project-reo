// Hit effects (straw bursts from the dummies, wood splinters from a blocking shield) and the click marker.
// (The dummy flash / wobble lives in entities/Dummy.js.)
import * as THREE from 'three';
import { rr } from '../utils/random.js';
import { C } from '../world/constants.js';
import { groundY } from '../world/worldData.js';

/* ---------- particle bursts: one InstancedMesh per kind, small boxes thrown up that fall and rest on the ground ---------- */
function burstSystem(n, geo, color) {
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), n); mesh.frustumCulled = false;
  const ps = Array.from({ length: n }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), s: 1 }));
  return { mesh, ps, idx: 0 };
}
export const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();   // shared scratch (also sites/crossings/ford.js)
function updateBurst(B, dt) {
  for (let i = 0; i < B.ps.length; i++) { const s = B.ps[i];
    if (s.life > 0) { s.life -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt); const gy = groundY(s.p.x, s.p.z) + .03; if (s.p.y < gy) { s.p.y = gy; s.v.set(0, 0, 0); } s.r.x += dt * 6; }
    const k = s.life > 0 ? Math.min(1, s.life * 3) * s.s : 0; _m.compose(s.p, _q.setFromEuler(s.r), _s.set(k, k, k)); B.mesh.setMatrixAt(i, _m); }
  B.mesh.instanceMatrix.needsUpdate = true;
}

const straw = burstSystem(160, new THREE.BoxGeometry(.05, .05, .2), C.straw);
export const STRAW_N = 160, strawMesh = straw.mesh;
// straw bursts draw from the world stream after generation (cannot change the world)
export function spawnStraw(x, y, z, dx, dz) { for (let i = 0; i < 14; i++) { const s = straw.ps[straw.idx = (straw.idx + 1) % STRAW_N]; s.life = rr(.6, 1.1); s.p.set(x, y, z);
  s.v.set(dx * rr(1, 3) + rr(-1.5, 1.5), rr(1.5, 4), dz * rr(1, 3) + rr(-1.5, 1.5)); s.r.set(rr(0, 6), rr(0, 6), rr(0, 6)); s.s = 1; } }

// small wooden splinters off a shield that blocked a hit (runtime randomness, Math.random)
const splinters = burstSystem(96, new THREE.BoxGeometry(.03, .03, .13), C.splinter);
export const splinterMesh = splinters.mesh;
const mr = (a, b) => a + Math.random() * (b - a);
export function spawnSplinters(x, y, z, dx, dz) { for (let i = 0; i < 10; i++) { const s = splinters.ps[splinters.idx = (splinters.idx + 1) % splinters.ps.length]; s.life = mr(.45, .8); s.p.set(x, y, z);
  s.v.set(-dx * mr(.5, 2) + mr(-1.6, 1.6), mr(1, 3), -dz * mr(.5, 2) + mr(-1.6, 1.6)); s.r.set(mr(0, 6), mr(0, 6), mr(0, 6)); s.s = mr(.6, 1.1); } }

export const marker = new THREE.Mesh(new THREE.RingGeometry(.3, .45, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFF4C8', transparent: true, opacity: 0, depthWrite: false }));
export function updateEffects(dt) {
  updateBurst(straw, dt); updateBurst(splinters, dt);
  if (marker.material.opacity > 0) { marker.material.opacity = Math.max(0, marker.material.opacity - dt * 1.2); marker.scale.setScalar(1 + (1 - marker.material.opacity) * .8); }
}
