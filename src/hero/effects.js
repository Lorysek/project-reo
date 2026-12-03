// Hit effects (straw bursts), dummy wobble and the click marker.
import * as THREE from 'three';
import { rr } from '../utils/random.js';
import { C } from '../world/constants.js';
import { groundY } from '../nav/ground.js';
import { dummies } from '../world/village.js';

/* ---------- hit effects & click marker ---------- */
export const STRAW_N = 160, strawMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.05, .05, .2), new THREE.MeshLambertMaterial({ color: C.straw, flatShading: true }), STRAW_N);
export const straws = Array.from({ length: STRAW_N }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler() })); export let strawIdx = 0; strawMesh.frustumCulled = false;
export function spawnStraw(x, y, z, dx, dz) { for (let i = 0; i < 14; i++) { const s = straws[strawIdx = (strawIdx + 1) % STRAW_N]; s.life = rr(.6, 1.1); s.p.set(x, y, z);
  s.v.set(dx * rr(1, 3) + rr(-1.5, 1.5), rr(1.5, 4), dz * rr(1, 3) + rr(-1.5, 1.5)); s.r.set(rr(0, 6), rr(0, 6), rr(0, 6)); } }
export const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _ax = new THREE.Quaternion();
export const marker = new THREE.Mesh(new THREE.RingGeometry(.3, .45, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#FFF4C8', transparent: true, opacity: 0, depthWrite: false }));
export function updateEffects(dt) {
  for (let i = 0; i < STRAW_N; i++) { const s = straws[i];
    if (s.life > 0) { s.life -= dt; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt); const gy = groundY(s.p.x, s.p.z) + .03; if (s.p.y < gy) { s.p.y = gy; s.v.set(0, 0, 0); } s.r.x += dt * 6; }
    const k = s.life > 0 ? Math.min(1, s.life * 3) : 0; _m.compose(s.p, _q.setFromEuler(s.r), _s.set(k, k, k)); strawMesh.setMatrixAt(i, _m); }
  strawMesh.instanceMatrix.needsUpdate = true;
  for (const d of dummies) { d.flash = Math.max(0, d.flash - dt); d.mat.emissive.setRGB(d.flash * 4, d.flash * 3.2, d.flash * 2.2);
    d.wobT += dt; d.g.quaternion.copy(d.baseQ).premultiply(_ax.setFromAxisAngle(d.axis, .32 * Math.exp(-d.wobT * 4) * Math.sin(d.wobT * 14))); }
  if (marker.material.opacity > 0) { marker.material.opacity = Math.max(0, marker.material.opacity - dt * 1.2); marker.scale.setScalar(1 + (1 - marker.material.opacity) * .8); }
}
