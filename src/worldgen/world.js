// The generated world's data: one object `Wd` holding every world-sized typed array and the lookups on them. The passes in
// worldgen/ fill it in order (water levels → elevation → roads → forest → shores → colours → rock faces → placement); the game's
// world modules re-export its arrays under their old names (TH, FH, TPM …) and the facade world/worldData.js answers from it.
// Pure: no three.js, no CONFIG; the grid is described by { size: [sx, sz], origin: [ox, oz], cell, refine, shoreRes }.
import { clamp, lerp } from '../utils/math.js';

export function createWorldData({ size, origin, cell = 1, refine = 4, shoreRes = .5, alloc = (T, n) => new T(n), fresh = true }) {   // alloc(type, n): the arrays' memory (the baker shares it among its workers; fresh: false there, the arrays are in use)
  const [sx, sz] = size, [ox, oz] = origin, NX = Math.round(sx / cell), NZ = Math.round(sz / cell), VNX = NX + 1, VNZ = NZ + 1, NV = VNX * VNZ;
  const SR = refine, FNX = NX * SR, FNZ = NZ * SR, FVX = FNX + 1, FC = cell / SR;
  const SNX = Math.round(sx / shoreRes) + 1, SNZ = Math.round(sz / shoreRes) + 1;
  const f32 = n => alloc(Float32Array, n), u8 = n => alloc(Uint8Array, n);
  const Wd = {
    sx, sz, ox, oz, cell, NX, NZ, VNX, VNZ, SR, FNX, FNZ, FVX, FC, SNX, SNZ, shoreRes,
    vx: i => ox + i * cell, vz: j => oz + j * cell,                     // vertex i / j → world x / z
    TH: f32(NV),                     // heights of the 1-unit vertices
    TPM: f32(NV),                    // path mask 0…1
    TRD: f32(NV),          // distance to the nearest river's centre line
    TRS: f32(NV),                    // where along that river (0 source … 1 mouth)
    TRH: f32(NV),                    // that river's half-width there
    TFM: f32(NV),                    // forest density 0…1 (all types)
    TCUT: f32(NV),                   // how much road cut & fill reshaped the vertex
    WLV: f32(NV),                    // the water surface of the lakes and rivers (no site water), per vertex
    VCOL: f32(NV * 3),               // terrain colour (linear RGB)
    RW: f32(NV), WV: f32(NV),        // rock-face weight; the same, zero on every vertex touching a non-rock cell
    shoreCell: u8(NX * NZ), rockCell: u8(NX * NZ),
    FH: f32(FVX * (FNZ + 1)),        // heights of the refined shore cells (SR × SR per cell)
    SDF: f32(SNX * SNZ), SREED: f32(SNX * SNZ),   // signed distance to the shore (+ on land), reed shallows mask
    hooks: { siteWater: null },      // siteWater(x, z) → a site's own water level (a moat) or null
  };
  if (fresh) Wd.TRD.fill(999);
  const TH = Wd.TH, FH = Wd.FH, shoreCell = Wd.shoreCell;
  Wd.sampleV = (arr, x, z) => { let fx = (x - ox) / cell, fz = (z - oz) / cell; fx = clamp(fx, 0, NX - 1e-4); fz = clamp(fz, 0, NZ - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VNX + i; return lerp(lerp(arr[a], arr[a + 1], u), lerp(arr[a + VNX], arr[a + VNX + 1], u), v); };
  Wd.coarseHeightAt = (x, z) => {   // exact height of the 1-unit triangulated surface
    let fx = (x - ox) / cell, fz = (z - oz) / cell; fx = clamp(fx, 0, NX - 1e-4); fz = clamp(fz, 0, NZ - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VNX + i, ha = TH[a], hd = TH[a + 1], hb = TH[a + VNX], hc = TH[a + VNX + 1];
    return (u + v <= 1) ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
  };
  Wd.heightAt = (x, z) => {   // exact height of the faceted surface, refined shore cells included (what is drawn)
    let fx = (x - ox) / cell, fz = (z - oz) / cell; fx = clamp(fx, 0, NX - 1e-4); fz = clamp(fz, 0, NZ - 1e-4);
    if (!shoreCell[(fz | 0) * NX + (fx | 0)]) return Wd.coarseHeightAt(x, z);
    fx = clamp((x - ox) / FC, 0, FNX - 1e-4); fz = clamp((z - oz) / FC, 0, FNZ - 1e-4);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * FVX + i, ha = FH[a], hd = FH[a + 1], hb = FH[a + FVX], hc = FH[a + FVX + 1];
    return (u + v <= 1) ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
  };
  Wd.slopeAt = (x, z) => Math.hypot(Wd.heightAt(x + .5, z) - Wd.heightAt(x - .5, z), Wd.heightAt(x, z + .5) - Wd.heightAt(x, z - .5));   // rise per unit
  Wd.vertexSlope = (k, i, j) => Math.hypot(TH[k + (i < NX ? 1 : 0)] - TH[k - (i > 0 ? 1 : 0)], TH[k + (j < NZ ? VNX : 0)] - TH[k - (j > 0 ? VNX : 0)]) / (2 * cell);
  Wd.pathMaskAt = (x, z) => Wd.sampleV(Wd.TPM, x, z);
  Wd.riverDistAt = (x, z) => Wd.sampleV(Wd.TRD, x, z);
  Wd.forestAt = (x, z) => Wd.sampleV(Wd.TFM, x, z);
  Wd.waterBodyLevelAt = (x, z) => Wd.sampleV(Wd.WLV, x, z);
  Wd.waterLevelAt = (x, z) => { const s = Wd.hooks.siteWater?.(x, z); return s == null ? Wd.sampleV(Wd.WLV, x, z) : s; };
  Wd.sampleS = (arr, x, z) => { const fx = clamp((x - ox) / shoreRes, 0, SNX - 1.0001), fz = clamp((z - oz) / shoreRes, 0, SNZ - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * SNX + i;
    return lerp(lerp(arr[a], arr[a + 1], u), lerp(arr[a + SNX], arr[a + SNX + 1], u), v); };
  Wd.shoreDistAt = (x, z) => Wd.sampleS(Wd.SDF, x, z);
  Wd.sAtX = i => ox + i * shoreRes; Wd.sAtZ = j => oz + j * shoreRes;
  // visit the vertices near each segment of a polyline: fn(k, dist, segIndex, t)
  Wd.rasterLine = (line, radius, fn) => {
    for (let s = 0; s < line.length - 1; s++) { const a = line[s], b = line[s + 1];
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - radius - ox) / cell)), i1 = Math.min(NX, Math.ceil((Math.max(a.x, b.x) + radius - ox) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - radius - oz) / cell)), j1 = Math.min(NZ, Math.ceil((Math.max(a.z, b.z) + radius - oz) / cell));
      const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = ox + i * cell, z = oz + j * cell, t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), d = Math.hypot(x - a.x - sx * t, z - a.z - sz * t);
        if (d <= radius) fn(j * VNX + i, d, s, t); } }
  };
  // chunks of `size` units (64 in the streamed world): { cx, cz, x0, z0, x1, z1 } in world units
  Wd.chunks = (size = 64) => { const out = []; for (let cz = 0; cz * size < sz; cz++) for (let cx = 0; cx * size < sx; cx++) out.push({ cx, cz, x0: ox + cx * size, z0: oz + cz * size, x1: ox + Math.min(sx, (cx + 1) * size), z1: oz + Math.min(sz, (cz + 1) * size) }); return out; };
  return Wd;
}
