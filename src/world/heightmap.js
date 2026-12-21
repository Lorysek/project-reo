// Heightmap: fBm noise + hand-placed landforms, faceted height lookup, refined shore cells.
import { clamp, lerp, smooth } from '../utils/math.js';
import { fbm, vnoise } from '../utils/noise.js';
import { HALF, LAY, NX, TER, VIL, VX, VZ, W } from './constants.js';
import { FORD, PADS, REED, RH, RIVER, lakeEdgeDist, reedInfo, ridgeAt, ringOffset, toLocal } from './layout.js';
import { lhotaTerrain } from './lhotaLayout.js';
import { LPADS } from './lhotaTown.js';
import { waterLevelAt } from './waterLevel.js';

/* =====================================================================
   HEIGHTMAP — fBm noise + hand-placed landforms from CONFIG.layout
   ===================================================================== */
export const TN = Math.round(W.size / W.terrainCell), TV = TN + 1, TC = W.size / TN;
export const TH = new Float32Array(TV * TV), TPM = new Float32Array(TV * TV), TRD = new Float32Array(TV * TV).fill(999), TRS = new Float32Array(TV * TV), TFM = new Float32Array(TV * TV);
export const vx = i => -HALF + i * TC;
// near shorelines the terrain is refined (SR×SR sub-quads per cell, heights in FH) so the water edge is a smooth curve
export const SR = TER.shore.refine, FN = TN * SR, FV = FN + 1, FC = TC / SR;
export const shoreCell = new Uint8Array(TN * TN), FH = new Float32Array(FV * FV);
export function coarseHeightAt(x, z) {   // exact height of the 1-unit triangulated surface
  let fx = (x + HALF) / TC, fz = (z + HALF) / TC; fx = clamp(fx, 0, TN - 1e-4); fz = clamp(fz, 0, TN - 1e-4);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * TV + i, ha = TH[a], hd = TH[a + 1], hb = TH[a + TV], hc = TH[a + TV + 1];
  return (u + v <= 1) ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
export function heightAt(x, z) {   // exact height of the triangulated (faceted) surface, refined shore cells included
  let fx = (x + HALF) / TC, fz = (z + HALF) / TC; fx = clamp(fx, 0, TN - 1e-4); fz = clamp(fz, 0, TN - 1e-4);
  if (!shoreCell[(fz | 0) * TN + (fx | 0)]) return coarseHeightAt(x, z);
  fx = clamp((x + HALF) / FC, 0, FN - 1e-4); fz = clamp((z + HALF) / FC, 0, FN - 1e-4);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * FV + i, ha = FH[a], hd = FH[a + 1], hb = FH[a + FV], hc = FH[a + FV + 1];
  return (u + v <= 1) ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}
export function sampleV(arr, x, z) { let fx = (x + HALF) / TC, fz = (z + HALF) / TC; fx = clamp(fx, 0, TN - 1e-4); fz = clamp(fz, 0, TN - 1e-4);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * TV + i; return lerp(lerp(arr[a], arr[a + 1], u), lerp(arr[a + TV], arr[a + TV + 1], u), v); }
export const slopeAt = (x, z) => Math.hypot(heightAt(x + .5, z) - heightAt(x - .5, z), heightAt(x, z + .5) - heightAt(x, z - .5));   // rise per unit
export const pathMaskAt = (x, z) => sampleV(TPM, x, z), riverDistAt = (x, z) => sampleV(TRD, x, z), forestAt = (x, z) => sampleV(TFM, x, z);

export function rasterLine(line, radius, fn) {   // visit terrain vertices near each segment: fn(k, dist, segIndex, t)
  for (let s = 0; s < line.length - 1; s++) { const a = line[s], b = line[s + 1];
    const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius + HALF) / TC)), i1 = Math.min(TN, Math.ceil((Math.max(a.x, b.x) + radius + HALF) / TC));
    const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - radius + HALF) / TC)), j1 = Math.min(TN, Math.ceil((Math.max(a.z, b.z) + radius + HALF) / TC));
    const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = vx(i), z = vx(j), t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), d = Math.hypot(x - a.x - sx * t, z - a.z - sz * t);
      if (d <= radius) fn(j * TV + i, d, s, t); } }
}
export function rawHeight(x, z, rd, rs) {
  let h = TER.plainBase + (fbm(x * TER.noiseScale, z * TER.noiseScale, TER.octaves) - .5) * TER.plainAmp + (vnoise(x * .15, z * .15) - .5) * .35;
  const R = ridgeAt(x), up = smooth(0, R.w, R.zr - z);                                       // wooded upland with cliffs
  h = lerp(h, TER.ridgeBase + fbm(x * .02 + 50, z * .02 + 9, 4) * TER.ridgeAmp, up);
  for (const Hl of LAY.hills) { const d = Math.hypot(x - NX(Hl.x), z - NX(Hl.z)) / NX(Hl.r); if (d < 1) h += Hl.h * (.5 + .5 * Math.cos(Math.PI * Math.max(0, d - Hl.flat) / (1 - Hl.flat))); }   // rounded hills (cosine bell)
  const vf = lerp(TER.valleyStart, TER.valleyEnd, rs);                                       // valley floor descends toward the lake
  h = lerp(Math.min(h, vf + Math.max(0, h - vf) * .1), h, smooth(RH + 1, RH + TER.valleyWidth, rd));
  const fk = 1 - smooth(4, 9, Math.hypot(x - FORD.cx, z - FORD.cz)), RHf = RH + LAY.ford.widen * fk;   // wider & shallower at the ford
  h = lerp(lerp(TER.riverBed, TER.fordBed, fk), h, smooth(RHf - 1.6, RHf + 2.2 + LAY.ford.bankWiden * fk, rd));   // channel with sloped banks (gentle, walkable at the ford)
  const ld = lakeEdgeDist(x, z);
  h = lerp(Math.min(h, TER.lakeShore), h, smooth(0, TER.basinWidth, ld));                  // basin around the lake
  h = lerp(TER.lakeBed, h, smooth(-5, 1.5, ld));
  { const R = reedInfo(x, z);                                                              // shallow reed shelf on the meadow side of the lake
    if (R.m > 0 && R.din > -4) { const shelf = waterLevelAt(x, z) - lerp(REED.depth[0], REED.depth[1], clamp(R.din / R.W, 0, 1)) + Math.max(0, -R.din) * .45;
      h = lerp(h, R.din >= 0 ? lerp(shelf, h, smooth(R.W - .5, R.W + 2.5, R.din)) : Math.min(h, shelf), R.m); } }
  h = lhotaTerrain(h, x, z, rd, ld);                                                       // Lhota's hill: plateau, rampart, moat, flanks
  const dv = Math.hypot(x - VX, z - VZ), th = VIL.terrace - (z - VZ) * VIL.tilt;           // village terrace, tilted toward the river
  h = lerp(th, h, smooth(VIL.r, VIL.r + TER.terraceBlend, dv));
  h += ringOffset(x, z);                                                                   // rampart + ditch dug into the heightmap
  return clamp(h, 0, TER.maxHeight);
}
export function buildHeightmap() {
  rasterLine(RIVER, RH + TER.valleyWidth + 2, (k, d, s, t) => { if (d < TRD[k]) { TRD[k] = d; TRS[k] = (s + t) / (RIVER.length - 1); } });
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) { const k = j * TV + i; TH[k] = rawHeight(vx(i), vx(j), TRD[k], TRD[k] > 900 ? .5 : TRS[k]); }
  for (const P of [...PADS, ...LPADS]) {   // flatten exactly under each house and the garden (Radim's and Lhota's)
    const pad = heightAt(P.x, P.z) + (P.raise || 0), R = Math.hypot(P.hw, P.hd) + 3;
    for (let j = 0; j < TV; j++) { const z = vx(j); if (Math.abs(z - P.z) > R) continue;
      for (let i = 0; i < TV; i++) { const x = vx(i); if (Math.abs(x - P.x) > R) continue;
        const [lx, lz] = toLocal(x, z, P.x, P.z, P.rot), out = Math.hypot(Math.max(0, Math.abs(lx) - P.hw), Math.max(0, Math.abs(lz) - P.hd));
        const k = j * TV + i; TH[k] = lerp(TH[k], pad, 1 - smooth(0, 2.2, out)); } } }
}
