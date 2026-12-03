// Sky life: birds and drifting clouds (which also drive the cloud-shadow uniform).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { rand, rr } from '../utils/random.js';
import { clamp, lerp, smooth } from '../utils/math.js';
import { M4, merge, paint } from '../utils/geometry.js';
import { C, HALF } from './constants.js';
import { CLOUD_N, cloudU } from '../shaders/cloudShadow.js';
import { heightAt } from './heightmap.js';
import { ISO_DIR } from '../camera/camera.js';
import { SUN_DIR } from './lighting.js';

/* =====================================================================
   SKY LIFE: birds & clouds
   ===================================================================== */
export const birds = [], clouds = [];
export function buildSkyLife(scene) {
  const wingG = new THREE.BufferGeometry(); wingG.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .25, 0, 0, -.15, .9, 0, -.35], 3)); wingG.computeVertexNormals();
  const bm = new THREE.MeshLambertMaterial({ color: C.bird, side: THREE.DoubleSide, flatShading: true });
  for (let i = 0; i < CONFIG.counts.birds; i++) { const g = new THREE.Group(), l = new THREE.Mesh(wingG, bm), r = new THREE.Mesh(wingG, bm); r.scale.x = -1; g.add(l, r); g.scale.setScalar(rr(.8, 1.2)); scene.add(g);
    birds.push({ g, l, r, cx: rr(-HALF * .7, HALF * .7), cz: rr(-HALF * .7, HALF * .7), cy: rr(24, 30), rad: rr(10, 24), speed: rr(.25, .45) * (rand() < .5 ? 1 : -1), ph: rr(0, 6.28), flap: rr(7, 10) }); }
  const CL = CONFIG.clouds, top = new THREE.Color(CL.top), under = new THREE.Color(CL.under);
  for (let i = 0; i < CONFIG.counts.clouds; i++) {   // softer, smaller clusters of flattened icospheres, white with blue-grey undersides
    const parts = [], n = 3 + Math.floor(rand() * 3); let ext = 0;
    for (let k = 0; k < n; k++) { const r = rr(1.5, 2.7), ox = k * 2 - n + rr(-.4, .4), oz = rr(-1, 1); ext = Math.max(ext, Math.abs(ox) + r, Math.abs(oz) + r);
      parts.push(paint(new THREE.IcosahedronGeometry(r, 0), (cx, cy, cz, nx, ny, nz, out) => out.copy(under).lerp(top, smooth(-.4, .5, ny)), M4(ox, rr(-.2, .4), oz, 0, rr(0, 3), 0, 1, .42, 1), 0)); }
    const cm = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: CL.opacity, depthWrite: false });
    const m = new THREE.Mesh(merge(parts), cm), x = rr(-HALF, HALF), z = rr(-HALF, HALF); m.position.set(x, cloudTargetY(x, z, ext), z); m.renderOrder = 4; scene.add(m);
    clouds.push({ m, v: rr(CL.speed[0], CL.speed[1]), ext, fade: 1 });
  }
}
export const WIND = new THREE.Vector2(...CONFIG.clouds.wind).normalize();
export function cloudTargetY(x, z, ext) {   // keep clouds well above the terrain (and trees/towers) under them and just ahead of them
  const CL = CONFIG.clouds; let m = 0;
  for (const [ox, oz] of [[0, 0], [ext, 0], [-ext, 0], [0, ext], [0, -ext], [WIND.x * CL.lookAhead, WIND.y * CL.lookAhead]]) m = Math.max(m, heightAt(clamp(x + ox, -HALF, HALF), clamp(z + oz, -HALF, HALF)));
  return Math.max(CL.minY, m + CL.clearance);
}
export function updateSkyLife(dt, t, focus) {
  for (const b of birds) { b.ph += b.speed * dt; const sg = Math.sign(b.speed);
    b.g.position.set(b.cx + Math.cos(b.ph) * b.rad, b.cy + Math.sin(t * .7 + b.rad) * 1.2, b.cz + Math.sin(b.ph) * b.rad); b.g.rotation.y = Math.atan2(-Math.sin(b.ph) * sg, Math.cos(b.ph) * sg);
    const f = Math.sin(t * b.flap + b.rad) * .55; b.l.rotation.z = f; b.r.rotation.z = -f; }
  const CL = CONFIG.clouds, E = HALF + 25;
  clouds.forEach((c, i) => { const p = c.m.position;
    p.x += WIND.x * c.v * dt; p.z += WIND.y * c.v * dt;                                   // one consistent wind, wrapping at the world edges
    if (p.x > E) p.x -= 2 * E; if (p.x < -E) p.x += 2 * E; if (p.z > E) p.z -= 2 * E; if (p.z < -E) p.z += 2 * E;
    const ty = cloudTargetY(p.x, p.z, c.ext); p.y += (ty - p.y) * Math.min(1, dt * (ty > p.y ? CL.rise * 2 : CL.rise * .5));   // rise early over hills, sink slowly
    const back = (p.y - focus.y) / ISO_DIR.y, fx = p.x - ISO_DIR.x * back, fz = p.z - ISO_DIR.z * back;   // where it covers the ground on screen
    c.fade = lerp(c.fade, Math.hypot(fx - focus.x, fz - focus.z) < c.ext + 9 ? 0 : 1, 1 - Math.exp(-dt * 3));   // never hide the hero
    c.m.material.opacity = CL.opacity * (.05 + .95 * c.fade);
    const g = heightAt(clamp(p.x, -HALF, HALF), clamp(p.z, -HALF, HALF)), sd = (p.y - g) / SUN_DIR.y;      // ground shadow: projected along the sunlight
    if (i < CLOUD_N) cloudU.value[i].set(p.x - SUN_DIR.x * sd, p.z - SUN_DIR.z * sd, c.ext * CL.shadowRadius); });
}
