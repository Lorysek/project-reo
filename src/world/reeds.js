// Lake reed bed: reed tufts, cattails, lily pads (sway shader).
import * as THREE from 'three';
import { rand, rr } from '../utils/random.js';
import { clamp, lerp, smooth } from '../utils/math.js';
import { vnoise } from '../utils/noise.js';
import { M4, merge, paint } from '../utils/geometry.js';
import { C } from './constants.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { ChunkedInstances } from './chunks.js';
import { REED, reedInfo, reedPos } from './layout.js';
import { heightAt, waterLevelAt } from './worldData.js';
import { waveTime } from './water.js';
import { markBlocked, markOccupied } from '../nav/grid.js';

/* =====================================================================
   REED BED — on the shallow shelf at the lake's meadow side: dense reed tufts (green blades mixed with
   dry yellowish ones), cattails, lily pads at the outer edge. Gentle wind sway in the vertex shader,
   with the phase varied per instance. The whole bed is water or wet mud and is not walkable.
   ===================================================================== */
export function ribbonBlade(pos, col, a, ox, oz, H, bend, w0, shadeFn) {   // thin tapering blade, bent outward, 3 segments (6 tris)
  const ca = Math.cos(a + 1.5708), sa = Math.sin(a + 1.5708), rows = [0, .35, .7, 1].map(t => { const w = w0 * Math.pow(1 - t, .7) + .002, cx = ox + Math.cos(a) * bend * t * t, cz = oz + Math.sin(a) * bend * t * t;
    return [[cx - ca * w, t * H, cz - sa * w], [cx + ca * w, t * H, cz + sa * w], shadeFn(t)]; });
  const put = (p, s) => { pos.push(...p); col.push(s[0], s[1], s[2]); };
  for (let r = 0; r < 3; r++) { const A = rows[r], B = rows[r + 1]; put(A[0], A[2]); put(A[1], A[2]); put(B[0], B[2]); put(A[1], A[2]); put(B[1], B[2]); put(B[0], B[2]); }
}
export function reedTuftGeo() {   // 3 blades, 18 tris; local height 0…1 drives the sway
  const pos = [], col = [], g = new THREE.BufferGeometry();
  for (let b = 0; b < 3; b++) { const a = b * 2.1 + .3; ribbonBlade(pos, col, a, Math.cos(a) * .05, Math.sin(a) * .05, [1, .86, .72][b], .1 + b * .05, .035, t => { const s = lerp(.72, 1.12, t); return [s, s, s]; }); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
export function cattailGeo() {   // stem + two leaves (reed green) + brown cylindrical head and a thin spike
  const pos = [], col = [], g = new THREE.BufferGeometry(), green = t => { const s = lerp(.6, 1.05, t); return [C.reed.r * s, C.reed.g * s, C.reed.b * s]; };
  ribbonBlade(pos, col, .4, 0, 0, 1, .02, .012, green); ribbonBlade(pos, col, 2.2, .03, 0, .8, .14, .03, green); ribbonBlade(pos, col, 4.1, -.02, .02, .7, .16, .03, green);
  const parts = [g];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  parts.push(paint(new THREE.CylinderGeometry(.045, .045, .2, 6, 1), C.cattail, M4(0, .84, 0), .06), paint(new THREE.ConeGeometry(.012, .1, 3), C.reedDry, M4(0, .99, 0), .05));
  const m = merge(parts); m.computeVertexNormals(); return m;
}
export function reedMaterial(sway = REED.sway) {   // the reeds' wind-sway material (lake reed bed, Lhota's moat)
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => { sh.uniforms.uTime = waveTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 1.7 + ip.z * 2.3 + fract(sin(dot(ip.xz, vec2(12.9898, 78.233))) * 43758.5453) * 6.28;   // per-instance phase
        float k = position.y * position.y * ${sway.toFixed(3)};
        vec2 sw = vec2(sin(uTime * 1.5 + ph) + .45 * sin(uTime * 2.7 + ph * 1.3) + .6, .5 * cos(uTime * 1.2 + ph * .7) + .2) * k;   // gentle gusts, slight lean downwind
        transformed += inverse(mat3(instanceMatrix)) * vec3(sw.x, 0., sw.y); }`);
    injectCloudShadow(sh); };
  return mat;
}
export function buildReeds(scene) {
  const RD = REED, half = RD.length / 2, colr = new THREE.Color(), rv = (a, b) => rr(a, b), mat = reedMaterial();
  const reeds = new THREE.InstancedMesh(reedTuftGeo(), mat, RD.clumps), cats = new THREE.InstancedMesh(cattailGeo(), mat, RD.cattails);
  let n = 0, nc = 0;
  for (let t = 0; t < RD.clumps * 40 && n < RD.clumps; t++) {   // densest at the shore, thinning toward open water, irregular outer edge (reach W varies along the shore)
    const along = rv(-half - .5, half + .5), W0 = reedInfo(reedPos(along, 1).x, reedPos(along, 1).z).W, din = rv(-.5, W0 * 1.1), p = reedPos(along, din), I = reedInfo(p.x, p.z), h = heightAt(p.x, p.z);
    const dens = I.m * (1 - smooth(I.W * .55, I.W * 1.08, din)) * smooth(-.6, .1, din) * (.75 + .5 * vnoise(along * .8 + 9, din * .8));
    const wl = waterLevelAt(p.x, p.z);
    if (rand() > dens || h > wl + .22 || h < wl - .8) continue;
    const s = rv(.8, 1.25), dry = rand() < RD.dryShare;
    colr.copy(C.reed).lerp(C.reedDry, dry ? rv(.65, 1) : rv(0, .2)).multiplyScalar(rv(.9, 1.08));
    reeds.setMatrixAt(n, M4(p.x, h - .05, p.z, rv(-.13, .13), rv(0, 6.28), rv(-.13, .13), s, rv(RD.height[0], RD.height[1]) * lerp(1, .75, clamp(din / I.W, 0, 1)), s)); reeds.setColorAt(n, colr); n++;
    markBlocked(p.x, p.z, 0); markOccupied(p.x, p.z, .4);
    if (nc < RD.cattails && din > .2 && din < I.W * .85 && rand() < .06) {
      cats.setMatrixAt(nc, M4(p.x + rv(-.2, .2), h - .05, p.z + rv(-.2, .2), rv(-.08, .08), rv(0, 6.28), rv(-.08, .08), rv(.9, 1.2), rv(1.5, 2.3), rv(.9, 1.2))); cats.setColorAt(nc, colr.setRGB(1, 1, 1).multiplyScalar(rv(.92, 1.06))); nc++; }
  }
  reeds.count = n; cats.count = nc;
  for (const im of [reeds, cats]) { im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); }   // reeds cast no shadow
  const padG = new THREE.CircleGeometry(.36, 10, .35, Math.PI * 2 - .7).rotateX(-Math.PI / 2), pads = [new ChunkedInstances(paint(padG.clone(), C.lily, null, .08), false),
    new ChunkedInstances(merge([paint(padG.clone(), C.lily, null, .08), paint(new THREE.OctahedronGeometry(.07, 0), C.lilyFlower, M4(.05, .05, .05, 0, 0, 0, 1, .7, 1), .04)]), false)];
  const placed = [];
  for (let i = 0, t = 0; i < RD.lilyPads && t < 4000; t++) {   // lily pads on the water at the outer edge of the reed bed
    const along = rv(-half, half), W0 = reedInfo(reedPos(along, 1).x, reedPos(along, 1).z).W, din = rv(W0 * .7, W0 + .5), p = reedPos(along, din), I = reedInfo(p.x, p.z);
    const wl = waterLevelAt(p.x, p.z);
    if (I.m < .35 || heightAt(p.x, p.z) > wl - .2 || placed.some(q => Math.hypot(q.x - p.x, q.z - p.z) < .65)) continue;
    pads[rand() < .2 ? 1 : 0].add(p.x, wl + .045, p.z, rv(0, 6.28), rv(.7, 1.3), 1, undefined, .1); placed.push(p); i++; }
  pads.forEach(c => c.build(scene));
}
