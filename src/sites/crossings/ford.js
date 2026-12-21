// A ford (every vectors.json crossing of type ford; world/layout.js FORDS): stepping stones, foam rings, wading splashes.
import * as THREE from 'three';
import { pickR, rand, rr } from '../../utils/random.js';
import { clamp } from '../../utils/math.js';
import { hash2 } from '../../utils/noise.js';
import { M4, jitter, merge, paint } from '../../utils/geometry.js';
import { C, LAY } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { ChunkedInstances } from '../../world/chunks.js';
import { fordAt } from '../../nav/ground.js';
import { heightAt, waterLevelAt } from '../../world/worldData.js';
import { greyFace } from '../../world/rocks.js';
import { _m, _q, _s } from '../../hero/effects.js';

/* =====================================================================
   FORD — wide shallow crossing with stepping stones, foam rings, splashes
   ===================================================================== */
export const fordFX = [];   // one per ford: its stones, foam rings, splash drops, wading rings
export function buildFord(scene, F) {
  const A = LAY.ford; let u0 = null, u1 = null;
  for (let u = -F.hl; u <= F.hl; u += .1) { const x = F.cx + F.ax * u, z = F.cz + F.az * u; if (heightAt(x, z) < waterLevelAt(x, z) - .02) { if (u0 === null) u0 = u; u1 = u; } }
  const P = (u, t) => ({ x: F.cx + F.ax * u + F.tx * t, z: F.cz + F.az * u + F.tz * t });   // u = across the river, t = along the flow
  const stones = [], fits = (x, z, r) => stones.every(s => Math.hypot(s.x - x, s.z - z) > s.r + r + .06), underwater = s => s.top < waterLevelAt(s.x, s.z);
  // 1) a loose zig-zag line of stones across (purely decorative now: the hero wades)
  for (let u = u0 + .35, t = rr(-1.2, 1.2), side = rand() < .5 ? 1 : -1; u < u1 - .15;) {
    const p = P(u, t); stones.push({ ...p, u, t, r: rr(.32, .47), top: waterLevelAt(p.x, p.z) + rr(.12, .34), chain: true });
    const step = rr(1.0, 1.45), ang = side * rr(.35, .9); side = -side;
    u += step * Math.cos(ang); t = clamp(t + step * Math.sin(ang), -A.zone, A.zone); }
  { const l = stones[stones.length - 1]; if (u1 + .3 - l.u > 1.4) { const u = u1 - .3, t = clamp(l.t + rr(-.4, .4), -A.zone, A.zone); const p = P(u, t); stones.push({ ...p, u, t, r: rr(.32, .45), top: waterLevelAt(p.x, p.z) + rr(.12, .3), chain: true }); } }   // close the last gap to the far bank
  // 2) natural scatter around it: clusters, loners, big and small, a few just under the surface
  const total = A.stones[0] + Math.floor(rand() * (A.stones[1] - A.stones[0] + 1));
  for (let tries = 0; stones.length < total && tries < 800; tries++) {
    const cl = rand() < .45 ? pickR(stones) : null, r = rand() < .25 ? rr(.6, .95) : rr(.2, .5);
    const u = cl ? cl.u + rr(-1.4, 1.4) : rr(u0 - .2, u1 + .2), t = cl ? cl.t + rr(-1.4, 1.4) : rr(-A.zone, A.zone), p = P(u, t);
    const wl = waterLevelAt(p.x, p.z);
    if (Math.abs(t) > A.zone + .5 || heightAt(p.x, p.z) > wl - .05 || !fits(p.x, p.z, r)) continue;
    const sub = stones.filter(underwater).length < A.submerged && rand() < .4;
    stones.push({ ...p, u, t, r, top: sub ? wl - rr(.04, .12) : wl + rr(.05, .42) * (r > .6 ? 1.25 : 1) }); }
  F.stones = stones;   // big ones become obstacles in finalizeGrid, small/submerged ones are waded over
  const parts = [];
  for (const s of stones) {   // irregular boulders: varied facets, flattened tops, darker wet band at the waterline
    const bed = heightAt(s.x, s.z) - .25, h = Math.max(.3, s.top - bed), seg = 6 + Math.floor(rand() * 3), g = new THREE.CylinderGeometry(s.r * rr(.6, .85), s.r, h, seg, 3), p = g.attributes.position;
    const sx = rr(.75, 1.25), sz = rr(.75, 1.25), key0 = Math.floor(rand() * 1e5);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = hash2(Math.round(x * 97) * 7 + Math.round(y * 89) * 13 + Math.round(z * 83) * 31, key0);
      p.setXYZ(i, x * sx * (.82 + k * .36), y + (y > h / 2 - 1e-3 ? (k - .5) * .07 : 0), z * sz * (.82 + k * .36)); }
    parts.push(paint(g, (cx, cy, cz, nx, ny, nz, out) => { greyFace(cx, cy, cz, nx, ny, nz, out); if (ny < .5 && Math.abs(cy - waterLevelAt(cx, cz)) < .2) out.multiplyScalar(.6); },
      M4(s.x, bed + h / 2, s.z, 0, rr(0, 6.28), 0), .03)); }
  const mesh = new THREE.Mesh(merge(parts), matVC); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
  const peb = new ChunkedInstances(paint(jitter(new THREE.DodecahedronGeometry(1, 0), .3, 5), greyFace, null, .1), false);   // pebbles on the visible bed
  for (let i = 0, t = 0; i < A.pebbles && t < 5000; t++) { const u = rr(-F.hl, F.hl), l = rr(-7, 7), x = F.cx + F.ax * u - F.az * l, z = F.cz + F.az * u + F.ax * l, h = heightAt(x, z);
    if (h > waterLevelAt(x, z) - .08) continue; const s = rr(.06, .16); peb.add(x, h + s * .25, z, rr(0, 6), s, s * .6, s, .25); i++; }
  peb.build(scene);
  const rings = [];
  for (const s of stones) for (let k = 0; k < 2; k++) { const m = new THREE.Mesh(new THREE.RingGeometry(s.r * 1.05, s.r * 1.05 + .09, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C.foam, transparent: true, opacity: 0, depthWrite: false }));
    m.position.set(s.x, waterLevelAt(s.x, s.z) + .09, s.z); m.renderOrder = 5; scene.add(m); rings.push({ m, ph: k * .5 + rand() * .2, w: underwater(s) ? .45 : 1 }); }
  const SPL = 90, spl = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.07, 0), new THREE.MeshBasicMaterial({ color: C.foam }), SPL); spl.frustumCulled = false; scene.add(spl);
  const wade = Array.from({ length: 12 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(.18, .26, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: C.foam, transparent: true, opacity: 0, depthWrite: false }));
    m.renderOrder = 5; scene.add(m); return { m, life: 0 }; });   // expanding rings at the hero's feet
  fordFX.push({ F, stones: stones.filter(s => s.top > waterLevelAt(s.x, s.z)), rings, spl, wade, wi: 0, drops: Array.from({ length: SPL }, () => ({ life: 0, wl: 0, p: new THREE.Vector3(0, -99, 0), v: new THREE.Vector3() })), di: 0, acc: 0 });
  return mesh;
}
export function spawnWadeSplash(x, z) {   // one footstep in the water: a ripple ring and a few splash drops
  const at = fordAt(x, z), F = fordFX.find(q => q.F === at) || fordFX[0]; if (!F) return;
  const w = F.wade[F.wi = (F.wi + 1) % F.wade.length], wl = waterLevelAt(x, z); w.life = 1; w.m.position.set(x, wl + .08, z);
  for (let i = 0; i < 5; i++) { const d = F.drops[F.di = (F.di + 1) % F.drops.length]; d.life = rr(.3, .5); d.wl = wl; d.p.set(x + rr(-.15, .15), wl + .06, z + rr(-.15, .15)); d.v.set(rr(-.9, .9), rr(1, 1.8), rr(-.9, .9)); }
}
export function updateFord(dt, t) { for (const F of fordFX) updateOne(F, F.F, dt, t); }
function updateOne(F, FORD, dt, t) {
  for (const r of F.rings) { const p = (t * .55 + r.ph) % 1; r.m.scale.setScalar(1 + p * 1.1); r.m.material.opacity = (1 - p) * .55 * r.w; }
  for (const w of F.wade) { if (w.life <= 0) { w.m.material.opacity = 0; continue; } w.life -= dt * 1.4; w.m.scale.setScalar(1 + (1 - w.life) * 4); w.m.material.opacity = Math.max(0, w.life) * .7; }
  F.acc += dt;
  while (F.acc > .04) { F.acc -= .04; const s = pickR(F.stones), d = F.drops[F.di = (F.di + 1) % F.drops.length];   // spray where the current hits the upstream face
    d.life = rr(.35, .6); d.wl = waterLevelAt(s.x, s.z); d.p.set(s.x - FORD.tx * s.r * .9 + rr(-.15, .15), d.wl + .08, s.z - FORD.tz * s.r * .9 + rr(-.15, .15));
    d.v.set(-FORD.tx * rr(.2, .6) + rr(-.4, .4), rr(.8, 1.6), -FORD.tz * rr(.2, .6) + rr(-.4, .4)); }
  for (let i = 0; i < F.drops.length; i++) { const d = F.drops[i]; if (d.life > 0) { d.life -= dt; d.v.y -= 6 * dt; d.p.addScaledVector(d.v, dt); }
    const k = d.life > 0 && d.p.y > d.wl ? Math.min(1, d.life * 4) : 0; _m.compose(d.p, _q.identity(), _s.set(k, k, k)); F.spl.setMatrixAt(i, _m); }
  F.spl.instanceMatrix.needsUpdate = true;
}
