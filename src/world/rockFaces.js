// Large rock faces: steep slopes rebuilt as finer displaced meshes (Voronoi blocks, ledges, cracks).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { mulberry32, pickR, rand, rr } from '../utils/random.js';
import { clamp, lerp, smooth } from '../utils/math.js';
import { fbm, hash2, vnoise } from '../utils/noise.js';
import { C, HALF, LAY } from './constants.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { CS, NCH } from './chunks.js';
import { RH, inRockTown, ringInfo } from './layout.js';
import { LR, lhotaInfo } from './lhotaLayout.js';
import { waterLevelAt } from './waterLevel.js';
import { TC, TH, TN, TPM, TRD, TV, coarseHeightAt, heightAt, pathMaskAt, sampleV, shoreCell, slopeAt, vx } from './heightmap.js';
import { VCOL } from './terrain.js';
import { rockShader } from '../shaders/rock.js';
import { canPlace, markOccupied } from '../nav/grid.js';
import { GBOULDERS, OUTCROPS } from './rocks.js';

/* =====================================================================
   LARGE ROCK FACES — steep grey slopes are rebuilt as finer meshes (3×3 per cell), displaced as
   irregularly assembled rock (Voronoi blocks & slabs, domain warp, rare ledges, bulges, gullies) +
   small lateral jitter; smooth vertex colours (ledges, crevices, warm patches, moss) and a triplanar
   procedural shader (grain, cracks, very faint irregular bands, lichen).
   The displacement fades to zero at the patch border, so it joins the terrain without cracks.
   ===================================================================== */
export const TCUT = new Float32Array(TV * TV);   // how much path cut & fill reshaped each vertex (those banks stay earth, not rock faces)
export const RW = new Float32Array(TV * TV), WV = new Float32Array(TV * TV), rockCell = new Uint8Array(TN * TN), rockChunks = [], ROCK_PLANTS = [];
export function computeRockFaces() {
  const RF = LAY.rockFaces;
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) { const k = j * TV + i, x = vx(i), z = vx(j), h = TH[k], wl = waterLevelAt(x, z);
    const slope = Math.hypot(TH[k + (i < TN ? 1 : 0)] - TH[k - (i > 0 ? 1 : 0)], TH[k + (j < TN ? TV : 0)] - TH[k - (j > 0 ? TV : 0)]) / (2 * TC);
    const ri = ringInfo(x, z), ls = lhotaInfo(x, z).s, ew = Math.max(smooth(-4.4, -3.4, ri.s) * (1 - smooth(4.6, 5.6, ri.s)),
      smooth(LR.rampart[0] - 1.5, LR.rampart[0] - .5, ls) * (1 - smooth(LR.lip, LR.lip + 1.5, ls)));   // no rock on Radim's or Lhota's earthworks
    RW[k] = smooth(RF.slope[0], RF.slope[1], slope) * (1 - ew) * (inRockTown(x, z, 6) ? 0 : 1) * smooth(wl + .4, wl + 1.4, h) * (1 - smooth(.05, .3, TPM[k]))
      * (1 - smooth(.04, .25, TCUT[k])) * smooth(RH + 4, RH + 8, TRD[k]); }   // not on path cuttings or river banks
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { const a = j * TV + i; if (!shoreCell[j * TN + i] && Math.max(RW[a], RW[a + 1], RW[a + TV], RW[a + TV + 1]) > .04) rockCell[j * TN + i] = 1; }
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) { let all = true;   // weight is 0 on any vertex touching a non-rock cell → seamless border
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const ci = i + di, cj = j + dj; if (ci < 0 || cj < 0 || ci >= TN || cj >= TN || !rockCell[cj * TN + ci]) { all = false; break; } }
    WV[j * TV + i] = all ? RW[j * TV + i] : 0; }
}
/* Irregularly assembled rock: 3D Voronoi blocks in a domain-warped space (strongly varying sizes; each block protrudes,
   recedes and is tilted on its own), smaller slabs in some regions, grooves between blocks, ridged multi-frequency noise,
   and sparse features: a few short tilted ledges at random heights, big embedded bulges/slabs, diagonal or vertical
   gullies and cracks. No periodic term anywhere, so there are no stair-like strata. */
export const h3 = (i, j, k, s) => hash2(i * 1619 + k * 31337 + s * 1013, j * 6971 + s * 7 + k * 3);
export function cell3(x, y, z, s) {   // 3D Voronoi → [F1, F2, cell id, feature point x, y, z]
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let f1 = 9, f2 = 9, id = 0, fx = 0, fy = 0, fz = 0;
  for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    const X = ix + a, Y = iy + b, Z = iz + c, px = X + h3(X, Y, Z, s), py = Y + h3(X, Y, Z, s + 1), pz = Z + h3(X, Y, Z, s + 2), d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < f1) { f2 = f1; f1 = d; id = h3(X, Y, Z, s + 3); fx = px; fy = py; fz = pz; } else if (d < f2) f2 = d; }
  return [Math.sqrt(f1), Math.sqrt(f2), id, fx, fy, fz];
}
export let RFEAT = new Map(), _rockShade = .5;
export const FBK = 8, fbKey = (x, z) => Math.floor((z + HALF) / FBK) * 1000 + Math.floor((x + HALF) / FBK);
export function setupRockFeatures() {   // sparse ledges, bulges/slabs, gullies & cracks, bucketed by 8-unit squares
  const RF = LAY.rockFaces, R = mulberry32(CONFIG.seed + 77), cells = []; for (let k = 0; k < TN * TN; k++) if (rockCell[k]) cells.push(k);
  if (!cells.length) return;
  const n = cells.length, rv = (a, b) => a + (b - a) * R(), ch = coarseHeightAt;
  const add = (f, x, z, r) => { for (let bz = Math.floor((z - r + HALF) / FBK); bz <= Math.floor((z + r + HALF) / FBK); bz++) for (let bx = Math.floor((x - r + HALF) / FBK); bx <= Math.floor((x + r + HALF) / FBK); bx++) {
    const key = bz * 1000 + bx; let l = RFEAT.get(key); if (!l) RFEAT.set(key, l = []); l.push(f); } };
  const pt = () => { const c = cells[Math.floor(R() * n)]; return [vx(c % TN) + R() * TC, vx(Math.floor(c / TN)) + R() * TC]; };
  for (let i = 0; i < Math.round(n * RF.ledges); i++) { const [x, z] = pt(), len = rv(...RF.ledgeLen), a = R() * 6.28;   // short ledges, random heights & tilts
    add({ t: 0, x, z, y: ch(x, z) + rv(-.8, .8), len, H: rv(...RF.ledgeStep), k: rv(.5, .95), tilt: rv(-.28, .28), tx: Math.cos(a), tz: Math.sin(a) }, x, z, len * .5); }
  for (let i = 0; i < Math.round(n * RF.bulges); i++) { const [x, z] = pt(), r = rv(...RF.bulgeR);                    // embedded boulders and slabs
    add({ t: 1, x, z, y: ch(x, z) + rv(-.5, .5), r, amp: rv(...RF.bulgeAmp), slab: R() < .5, sy: rv(.45, 1.4) }, x, z, r * 1.4); }
  const line = (len, w, dep) => { const [x, z] = pt(), y = ch(x, z), gx = ch(x + .5, z) - ch(x - .5, z), gz = ch(x, z + .5) - ch(x, z - .5), gl = Math.hypot(gx, gz) || 1;
    const hx = -gx / gl, hz = -gz / gl, al = rv(-.9, .9), vl = Math.hypot(1, gl);                                        // vertical (down the face) or diagonal
    let dx = hx / vl * Math.cos(al) - hz * Math.sin(al), dy = -gl / vl * Math.cos(al), dz = hz / vl * Math.cos(al) + hx * Math.sin(al); const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
    add({ t: 2, ax: x - dx * len / 2, ay: y - dy * len / 2, az: z - dz * len / 2, dx, dy, dz, len, w, dep }, x, z, len / 2 + w); };
  for (let i = 0; i < Math.round(n * RF.gullies); i++) line(rv(3, 9), rv(.45, 1.0), rv(.4, .8));
  for (let i = 0; i < Math.round(n * RF.cracks); i++) line(rv(1.5, 4.5), rv(.15, .3), rv(.22, .4));
}
export function rockDisp(x, z, h) {
  const RF = LAY.rockFaces, wa = RF.warp * 2;
  const px = x + (fbm(x * .08 + 3, h * .08 + 1, 2) - .5) * wa, py = h + (fbm(z * .08 + 7, x * .08 - 4, 2) - .5) * wa, pz = z + (fbm(h * .08 - 2, z * .08 + 5, 2) - .5) * wa;   // domain warp
  const s0 = RF.cells[0], B = cell3(px / s0, py / (s0 * .8), pz / s0, 11), k = Math.floor(B[2] * 1e6);                 // big blocks
  let d = lerp(RF.protrude[0], RF.protrude[1], B[2]) + ((hash2(k, 1) - .5) * (px - B[3] * s0) + (hash2(k, 2) - .5) * (py - B[4] * s0 * .8) + (hash2(k, 3) - .5) * (pz - B[5] * s0)) * 2 * RF.tilt;
  d -= RF.groove * (1 - smooth(0, .14, B[1] - B[0]));
  _rockShade = B[2];
  const sm = smooth(.45, .7, vnoise(x * .06 + 13, z * .06 + h * .05 - 4));                                              // smaller slabs in some regions
  if (sm > 0) { const s1 = RF.cells[1], sy = lerp(.45, 1.6, hash2(k, 4)), Q = cell3(px / s1, py / (s1 * sy), pz / s1, 23), q = Math.floor(Q[2] * 1e6);
    d += sm * RF.slabs * ((Q[2] - .5) * 1.6 + ((hash2(q, 1) - .5) * (px - Q[3] * s1) + (hash2(q, 2) - .5) * (pz - Q[5] * s1)) * .8 - .6 * (1 - smooth(0, .12, Q[1] - Q[0])));
    _rockShade = lerp(B[2], Q[2], sm * .6); }
  d += ((1 - Math.abs(2 * fbm(x * .5 + 7, z * .5 + h * .3, 3) - 1)) - .5) * RF.ridged + (fbm(x * 1.7 + 2, z * 1.7 + h * .9, 2) - .5) * .12;
  const list = RFEAT.get(fbKey(x, z));
  if (list) for (const F of list) {
    if (F.t === 0) { const m = 1 - smooth(F.len * .3, F.len * .5, Math.hypot(x - F.x, z - F.z)); if (m <= 0) continue;   // one ledge: flat bench + riser
      const fr = (h - F.y - F.tilt * ((x - F.x) * F.tx + (z - F.z) * F.tz)) / F.H; if (fr > 0 && fr < 1) d += (smooth(.55, 1, fr) - fr) * F.H * F.k * m; }
    else if (F.t === 1) { const q = Math.hypot(x - F.x, (h - F.y) / F.sy, z - F.z) / F.r; if (q < 1) d += F.amp * (F.slab ? 1 - smooth(.6, 1, q) : (1 - q * q) ** 2); }
    else { const rx = x - F.ax, ry = h - F.ay, rz = z - F.az, t = clamp(rx * F.dx + ry * F.dy + rz * F.dz, 0, F.len), dist = Math.hypot(rx - F.dx * t, ry - F.dy * t, rz - F.dz * t);
      if (dist < F.w) d -= F.dep * (1 - smooth(0, F.w, dist)) * smooth(0, F.len * .15, t) * (1 - smooth(F.len * .85, F.len, t)); }
  }
  return d;
}
export const rockY = (x, z) => { const w = sampleV(WV, x, z), h = heightAt(x, z); return w > 0 ? h + rockDisp(x, z, h) * w : h; };
export const rockNormalY = (x, z) => { const e = .22, gx = (rockY(x + e, z) - rockY(x - e, z)) / (2 * e), gz = (rockY(x, z + e) - rockY(x, z - e)) / (2 * e); return 1 / Math.hypot(gx, 1, gz); };
export const _tc = new THREE.Color();
export function rockVertex(x, z, out) {   // → [x, y, z, w] and colour in `out`
  const w = sampleV(WV, x, z), y = rockY(x, z), shade = _rockShade, J = LAY.rockFaces.jitter * w;
  const e = .22, y1 = rockY(x + e, z), y0 = rockY(x - e, z), y3 = rockY(x, z + e), y2 = rockY(x, z - e), ny = 1 / Math.hypot((y1 - y0) / (2 * e), 1, (y3 - y2) / (2 * e)), conc = (y0 + y1 + y2 + y3) / 4 - y;
  out.copy(C.greyA).lerp(C.rkB, vnoise(x * .3 + 4, z * .3)).lerp(C.rkWarm, smooth(.55, .7, fbm(x * .06 + 20, z * .06, 2)) * .7);   // greys + warmer patches
  out.multiplyScalar(1 + (shade - .5) * .14);                                                                       // each block a slightly different tone
  out.lerp(C.greyC, smooth(.72, .93, ny) * .65);                                                                   // lighter ledge tops
  out.lerp(C.moss, smooth(.86, .97, ny) * smooth(.42, .58, vnoise(x * .22 + 7, z * .22)) * .9);                    // moss on flatter ledges
  out.lerp(C.rkDark, smooth(.55, .2, ny) * .45).lerp(C.rkDark, smooth(.04, .22, conc) * .7);                      // risers, crevices, ledge undersides
  _tc.setRGB(sampleV(VCOLR, x, z), sampleV(VCOLG, x, z), sampleV(VCOLB, x, z)); out.copy(_tc.lerp(out, smooth(0, .35, w)));   // blend into the surrounding ground
  return [x + (vnoise(x * .9 + 5, z * .9) - .5) * J, y, z + (vnoise(x * .9, z * .9 + 9) - .5) * J, w];
}
export let VCOLR, VCOLG, VCOLB;
export function buildRockFaces(scene) {
  setupRockFeatures();
  VCOLR = new Float32Array(TV * TV); VCOLG = new Float32Array(TV * TV); VCOLB = new Float32Array(TV * TV);
  for (let k = 0; k < TV * TV; k++) { VCOLR[k] = VCOL[k * 3]; VCOLG[k] = VCOL[k * 3 + 1]; VCOLB[k] = VCOL[k * 3 + 2]; }
  const S = LAY.rockFaces.subdiv, st = TC / S, cpc = Math.round(CS / TC), c = new THREE.Color();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); mat.onBeforeCompile = sh => { rockShader(sh); injectCloudShadow(sh); };
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    const pos = [], col = [], aw = [], cache = new Map();
    const V = (x, z) => { const key = Math.round((x + HALF) / st) * 100003 + Math.round((z + HALF) / st); let v = cache.get(key); if (!v) { v = rockVertex(x, z, c); v.push(c.r, c.g, c.b); cache.set(key, v); } return v; };
    const put = v => { pos.push(v[0], v[1], v[2]); col.push(v[4], v[5], v[6]); aw.push(v[3]); };
    for (let j = cz * cpc; j < (cz + 1) * cpc; j++) for (let i = cx * cpc; i < (cx + 1) * cpc; i++) { if (!rockCell[j * TN + i]) continue;
      for (let sj = 0; sj < S; sj++) for (let si = 0; si < S; si++) { const x0 = vx(i) + si * st, z0 = vx(j) + sj * st;
        const a = V(x0, z0), b = V(x0, z0 + st), cc = V(x0 + st, z0 + st), d = V(x0 + st, z0); put(a); put(b); put(d); put(b); put(cc); put(d); } }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aRock', new THREE.Float32BufferAttribute(aw, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; scene.add(m); rockChunks.push(m);
  }
}

export function decorateRockFaces() {   // embedded outcrops & slabs, scree at the base and on ledges, grass & bushes on ledges
  const RF = LAY.rockFaces, cells = []; for (let k = 0; k < TN * TN; k++) if (rockCell[k]) cells.push(k); if (!cells.length) return;
  const inCell = () => { const c = pickR(cells); return [vx(c % TN) + rand() * TC, vx(Math.floor(c / TN)) + rand() * TC]; };
  for (let i = 0, t = 0; i < RF.outcrops && t < 3000; t++) { const [x, z] = inCell(); if (sampleV(WV, x, z) < .5 || !canPlace(x, z, 1)) continue; const r = rr(.8, 1.8);
    OUTCROPS[Math.floor(rand() * 3)].add(x, rockY(x, z) - r * .6, z, rr(0, 6.28), r, rr(.6, 1.4), r * rr(.6, 1), .08, null, rr(-.25, .25), rr(-.25, .25)); markOccupied(x, z, r); i++; }
  for (let i = 0, t = 0; i < RF.scree && t < 8000; t++) { let [x, z] = inCell();
    if (rand() < .6) {   // roll downslope to the foot of the face
      for (let s = 0; s < 14; s++) { const gx = heightAt(x + .5, z) - heightAt(x - .5, z), gz = heightAt(x, z + .5) - heightAt(x, z - .5), gl = Math.hypot(gx, gz) || 1; x -= gx / gl * .5; z -= gz / gl * .5; if (sampleV(RW, x, z) < .1) break; }
      if (sampleV(RW, x, z) > .25 || slopeAt(x, z) > .5 || heightAt(x, z) < waterLevelAt(x, z) + .3 || pathMaskAt(x, z) > .3) continue;
      const s = rr(.12, .38); GBOULDERS[Math.floor(rand() * 3)].add(x, heightAt(x, z) - s * .3, z, rr(0, 6), s, s * .7, s, .1); }
    else { if (rockNormalY(x, z) < .85) continue; const s = rr(.1, .28); GBOULDERS[Math.floor(rand() * 3)].add(x, rockY(x, z) - s * .25, z, rr(0, 6), s, s * .7, s, .1); }   // on ledges
    i++; }
  for (let i = 0, t = 0; i < RF.ledgePlants && t < 6000; t++) { const [x, z] = inCell(); if (rockNormalY(x, z) < .86 || sampleV(WV, x, z) < .3) continue;
    ROCK_PLANTS.push({ x, y: rockY(x, z) - .03, z, bush: rand() < .18 }); i++; }
}
