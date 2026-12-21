// Shoreline distance field (CPU) and the bank-edge noise mirror used by vegetation.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../utils/math.js';
import { HALF, TER, W } from './constants.js';
import { reedInfo } from './layout.js';
import { waterLevelAt } from './waterLevel.js';
import { FC, FH, FV, SR, TN, TPM, TV, coarseHeightAt, sampleV, shoreCell, vx } from './heightmap.js';

/* =====================================================================
   SHORELINES — one fixed rule for every shore (river, lake, ford), by DISTANCE to the water edge:
   water | wet dark mud (0–0.5) | muddy bank (0.5–1.5) | damp green (1.5–3) | grass. Lhota's moat has its own water
   level (waterLevelAt): the field is traced against it there, so the moat's banks get the same zones.
   A signed distance field (+ on land) is traced from the faceted surface at the water level
   (marching squares), blurred, and stored in a DataTexture that the terrain shader samples per
   pixel. Cells near the edge are rebuilt 4×4 finer with heights that follow the smooth field, so
   the water plane meets the terrain along a smooth curve instead of triangle steps.
   ===================================================================== */
export const SHO = TER.shore, SNN = Math.round(W.size / SHO.res) + 1, SDF = new Float32Array(SNN * SNN), SREED = new Float32Array(SNN * SNN);
export const sAt = i => -HALF + i * SHO.res;
export function sampleSDF(x, z) { const fx = clamp((x + HALF) / SHO.res, 0, SNN - 1.0001), fz = clamp((z + HALF) / SHO.res, 0, SNN - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * SNN + i;
  return lerp(lerp(SDF[a], SDF[a + 1], u), lerp(SDF[a + SNN], SDF[a + SNN + 1], u), v); }
export function sampleS(arr, x, z) { const fx = clamp((x + HALF) / SHO.res, 0, SNN - 1.0001), fz = clamp((z + HALF) / SHO.res, 0, SNN - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * SNN + i;
  return lerp(lerp(arr[a], arr[a + 1], u), lerp(arr[a + SNN], arr[a + SNN + 1], u), v); }
// CPU mirror of the shore shader's value noise (float32 emulated), so vegetation follows the same bank ↔ green border
export const f32 = Math.fround, F45 = f32(45.32), FHA = f32(123.34), FHB = f32(456.21);
export function shH(x, y) { let px = f32(f32(x) * FHA); px = f32(px - Math.floor(px)); let py = f32(f32(y) * FHB); py = f32(py - Math.floor(py));
  const dt = f32(f32(px * f32(px + F45)) + f32(py * f32(py + F45))); px = f32(px + dt); py = f32(py + dt); const r = f32(px * py); return r - Math.floor(r); }
export function shN(x, y) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return lerp(lerp(shH(i, j), shH(i + 1, j), u), lerp(shH(i, j + 1), shH(i + 1, j + 1), u), v); }
export function bankEdge(x, z) {   // same maths as shoreShader: t = 0 bare brown bank … 1 green; be = border distance, w = blend half-width
  const S = SHO, E = S.edge, d = sampleSDF(x, z), n2 = (s, o) => shN(x * s + o, z * s + o);
  const m = 1 + S.widthNoise * (n2(S.noiseScale, 3.7) * 2 - 1), b1 = S.zones[0] * m * (1 + S.reedMudBoost * sampleS(SREED, x, z)), b2 = Math.max(S.zones[1] * m, b1 + .7), bw = S.blend;
  const qx = x + (n2(E.warpScale, 21) * 2 - 1) * E.warp, qz = z + (n2(E.warpScale, 47) * 2 - 1) * E.warp, nq = (s, o) => shN(qx * s + o, qz * s + o);
  const med = clamp(((nq(E.medScale, 5) * .65 + nq(+(E.medScale * 2.06).toFixed(4), 9) * .35) * 2 - 1) * 1.5, -1, 1) * E.medAmp;
  const fin = clamp((nq(E.fineScale, 13) * 2 - 1) * 1.4, -1, 1) * E.fineAmp;
  const ws = smooth(.35, .65, n2(E.widthScale, 31)), w = lerp(E.halfWidth[0], E.halfWidth[1], ws), be = Math.max(b2 + med + fin, b1 + bw + .1 + w);
  const band = (1 - smooth(w, w + E.patchReach, Math.abs(d - be))) * smooth(b1 + bw, b1 + bw + .3, d);
  const gp = smooth(E.patchThr[0], E.patchThr[1], nq(E.patchScale, 61)) * band, mp = smooth(E.patchThr[0], E.patchThr[1], nq(E.patchScale, 83)) * band;
  return { d, b1, be, w, t: Math.min(Math.max(smooth(be - w, be + w, d), gp), 1 - mp) };
}
export let shoreTex = null;
export function computeShore() {
  const N = SNN, H = new Float32Array(N * N), R = SHO.range[1] + 1, rc = Math.ceil(R / SHO.res);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = coarseHeightAt(sAt(i), sAt(j)) - waterLevelAt(sAt(i), sAt(j));
  SDF.fill(R);
  const seg = (ax, az, bx, bz) => {   // unsigned distance from every nearby sample to one contour segment
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) + HALF) / SHO.res) - rc), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + HALF) / SHO.res) + rc);
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) + HALF) / SHO.res) - rc), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + HALF) / SHO.res) + rc);
    const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz || 1e-9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = sAt(i), z = sAt(j), t = clamp(((x - ax) * sx + (z - az) * sz) / l2, 0, 1), d = Math.hypot(x - ax - sx * t, z - az - sz * t), k = j * N + i;
      if (d < SDF[k]) SDF[k] = d; } };
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {   // marching squares on the water level
    const k = j * N + i, c = [H[k], H[k + 1], H[k + N + 1], H[k + N]], px = [sAt(i), sAt(i + 1), sAt(i + 1), sAt(i)], pz = [sAt(j), sAt(j), sAt(j + 1), sAt(j + 1)], p = [];
    for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if ((a < 0) !== (b < 0)) { const t = a / (a - b); p.push(lerp(px[e], px[(e + 1) % 4], t), lerp(pz[e], pz[(e + 1) % 4], t)); } }
    if (p.length >= 4) seg(p[0], p[1], p[2], p[3]); if (p.length === 8) seg(p[4], p[5], p[6], p[7]); }
  for (let k = 0; k < N * N; k++) if (H[k] < 0) SDF[k] = -SDF[k];
  const tmp = new Float32Array(N * N), K = [1, 4, 6, 4, 1];   // slight blur → smooth shoreline curves
  for (let pass = 0; pass < SHO.blur; pass++) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += K[q + 2] * SDF[j * N + clamp(i + q, 0, N - 1)]; tmp[j * N + i] = s / 16; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += K[q + 2] * tmp[clamp(j + q, 0, N - 1) * N + i]; SDF[j * N + i] = s / 16; } }
  const data = new Uint8Array(N * N * 4), [d0, d1] = SHO.range;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, x = sAt(i), z = sAt(j), Rd = reedInfo(x, z);
    SREED[k] = Rd.m * (1 - smooth(Rd.W - 1.5, Rd.W + 1.5, Rd.din)) * smooth(-4, -2.5, Rd.din);   // reed shallows (and their bank)
    data[k * 4] = Math.round(clamp((SDF[k] - d0) / (d1 - d0), 0, 1) * 255); data[k * 4 + 1] = Math.round(SREED[k] * 255);
    data[k * 4 + 2] = Math.round(clamp(sampleV(TPM, x, z), 0, 1) * 255); data[k * 4 + 3] = 255; }
  shoreTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat); shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter; shoreTex.needsUpdate = true;
  // finer shore cells: heights follow the smooth field (h = waterLevelAt + distance × local slope) right at the edge, blending back to the
  // coarse surface away from it and to exactly zero change on every vertex that touches a normal cell (no cracks)
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++)
    if (Math.min(Math.abs(sampleSDF(vx(i), vx(j))), Math.abs(sampleSDF(vx(i + 1), vx(j))), Math.abs(sampleSDF(vx(i), vx(j + 1))), Math.abs(sampleSDF(vx(i + 1), vx(j + 1)))) < SHO.band) shoreCell[j * TN + i] = 1;
  const SW = new Float32Array(TV * TV), done = new Uint8Array(FV * FV);
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) { let all = true;
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const ci = i + di, cj = j + dj; if (ci < 0 || cj < 0 || ci >= TN || cj >= TN || !shoreCell[cj * TN + ci]) { all = false; break; } }
    SW[j * TV + i] = all ? 1 : 0; }
  const ch = coarseHeightAt;
  for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { if (!shoreCell[j * TN + i]) continue;
    for (let sj = 0; sj <= SR; sj++) for (let si = 0; si <= SR; si++) { const fi = i * SR + si, fj = j * SR + sj, k = fj * FV + fi; if (done[k]) continue; done[k] = 1;
      const x = -HALF + fi * FC, z = -HALF + fj * FC, d = sampleSDF(x, z);
      const g = clamp(Math.hypot(ch(x + 1.5, z) - ch(x - 1.5, z), ch(x, z + 1.5) - ch(x, z - 1.5)) / 3, .06, 1.2);
      FH[k] = lerp(ch(x, z), waterLevelAt(x, z) + d * g, sampleV(SW, x, z) * (1 - smooth(SHO.flatten[0], SHO.flatten[1], Math.abs(d)))); } }
}
