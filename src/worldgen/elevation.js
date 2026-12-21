// Elevation from the layers (ARCHITECTURE-WORLD.md §2.2 passes 1–3): the guide height (elevation.png, blurred), detail noise whose
// amplitude follows relief.png, ridge and peak vectors, the river valleys and channels (fords widen and raise the bed), the lake
// basins, beds, islands and reed shelves, then the sites' stamps and the levelled pads. Also the water-surface field WLV.
import { clamp, lerp, smooth } from '../utils/math.js';
import { polygonDist, smoothLine, toLocal } from './geom.js';

// The guide height: elevation.png blurred by a Gaussian of `elevationBlur` units, mapped 0…255 → elevationBase…maxHeight.
// Returns guide(x, z) (bilinear) and up(x, z) = 0 lowland … 1 upland (by the guide height, for spawn habitats and placement).
export function makeGuide(L, P) {
  const R = L.rasters.elevation, w = R.w, h = R.h, src = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) src[i] = R.data[i] / 255;
  const sig = (P.elevationBlur || 0) / L.upp;
  if (sig > .3) {   // separable Gaussian, clamped edges
    const r = Math.ceil(sig * 3), K = []; let ks = 0; for (let q = -r; q <= r; q++) { const v = Math.exp(-q * q / (2 * sig * sig)); K.push(v); ks += v; }
    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let q = -r; q <= r; q++) s += K[q + r] * src[y * w + clamp(x + q, 0, w - 1)]; tmp[y * w + x] = s / ks; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let q = -r; q <= r; q++) s += K[q + r] * tmp[clamp(y + q, 0, h - 1) * w + x]; src[y * w + x] = s / ks; }
  }
  const [ox, oz] = L.origin, upp = L.upp, base = P.elevationBase, top = P.maxHeight;
  const guide = (x, z) => { const fx = clamp((x - ox) / upp - .5, 0, w - 1.0001), fz = clamp((z - oz) / upp - .5, 0, h - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * w + i;
    return base + (top - base) * lerp(lerp(src[a], src[a + 1], u), lerp(src[a + w], src[a + w + 1], u), v); };
  return { guide, up: (x, z) => smooth(P.upland[0], P.upland[1], guide(x, z)) };
}
const reliefAmp = (A, r) => r < .5 ? lerp(A[0], A[1], r * 2) : lerp(A[1], A[2], (r - .5) * 2);

// Wd: worldgen/world.js; L: the layer set; P: params (see world/landform.js GEN); water: worldgen/water.js; guide: makeGuide();
// stamps: [(h, x, z, riverDist, lakeDist) → h] applied in order after the water (the sites' terrain: terraces, hills, earthworks).
export function computeElevation(Wd, L, P, noise, water, guide, stamps = []) {
  const { TH, TRD, TRS, TRH, WLV, VNX, VNZ, vx, vz } = Wd, NV = VNX * VNZ, rHW = TRH;
  const rDep = new Float32Array(NV), rLvl = new Float32Array(NV).fill(P.waterBase), rVF = new Float32Array(NV), rIdx = new Int16Array(NV).fill(-1);
  water.rivers.forEach((R, ri) => {
    const maxHW = Math.max(...R.line.map(p => p.w)) / 2, n = R.line.length;
    Wd.rasterLine(R.line, maxHW + P.valleyWidth + 2, (k, d, s, t) => { if (d < TRD[k]) { const a = R.line[s], b = R.line[s + 1];
      TRD[k] = d; TRS[k] = (s + t) / (n - 1); rHW[k] = lerp(a.w, b.w, t) / 2; rDep[k] = lerp(a.d, b.d, t); rLvl[k] = lerp(R.level[s], R.level[s + 1], t); rVF[k] = lerp(R.floor[s], R.floor[s + 1], t); rIdx[k] = ri; } });
  });
  for (let k = 0; k < NV; k++) if (TRD[k] > 900) TRS[k] = .5;
  const fords = water.crossings.filter(c => c.type === 'ford' && c.river), F = P.ford;
  const ridges = L.V.ridges.map(r => { const line = smoothLine(r.pts, 1.5), m = Math.max(...line.map(p => p.w)) + 2; return { ...r, line, x0: Math.min(...line.map(p => p.x)) - m, x1: Math.max(...line.map(p => p.x)) + m, z0: Math.min(...line.map(p => p.z)) - m, z1: Math.max(...line.map(p => p.z)) + m }; }), peaks = L.V.peaks.filter(p => p.height > 0);
  const lakes = water.lakes;
  for (let j = 0; j < VNZ; j++) for (let i = 0; i < VNX; i++) {
    const k = j * VNX + i, x = vx(i), z = vz(j), rd = TRD[k];
    // lake distance (+ outside) and the nearest lake
    let ld = 999, lake = null; for (const l of lakes) { const d = l.edgeDist(x, z); if (d < ld) { ld = d; lake = l; } }
    // the water surface: the nearer of the river and the lake
    WLV[k] = rIdx[k] >= 0 && (rd - rHW[k] < ld || !lake) && rd < 200 ? rLvl[k] : lake && ld < 200 ? lake.level : P.waterBase;
    let h = guide(x, z) + (noise.fbm(x * P.noiseScale, z * P.noiseScale, P.octaves) - .5) * reliefAmp(P.reliefAmp, L.value('relief', x, z)) + (noise.vnoise(x * .15, z * .15) - .5) * P.fineAmp;
    for (const R of ridges) {   // crest lines: a flat or rounded top, flanks falling to the surrounding ground
      if (x < R.x0 || x > R.x1 || z < R.z0 || z > R.z1) continue;
      let best = 1e9, H = 0, Wr = 1; for (let s = 0; s < R.line.length - 1; s++) { const a = R.line[s], b = R.line[s + 1], sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9,
        t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), d = Math.hypot(x - a.x - sx * t, z - a.z - sz * t); if (d < best) { best = d; H = lerp(a.h, b.h, t); Wr = lerp(a.w, b.w, t); } }
      const c = R.cliffs ?? .3, f = R.profile === 'plateau' ? .55 + .35 * c : .1 + .5 * c, p = 1 - smooth(f, 1, best / Wr);
      if (p > 0) h = Math.max(h, lerp(h, H + (noise.fbm(x * .05 + 11, z * .05, 2) - .5) * 2 * (1 - c * .5), p));
    }
    for (const pk of peaks) { const r = Math.max(14, pk.height * 2.5), d = Math.hypot(x - pk.x, z - pk.z); if (d < r) h = Math.max(h, lerp(h, pk.height, .5 + .5 * Math.cos(Math.PI * d / r))); }
    if (rIdx[k] >= 0) {   // river: the valley floor flattens the noise, then the channel with sloped banks (gentle and shallow at a ford)
      const vf = rVF[k], hw = rHW[k], lvl = rLvl[k];
      h = lerp(Math.min(h, vf + Math.max(0, h - vf) * .1), h, smooth(hw + 1, hw + P.valleyWidth, rd));
      let fk = 0; for (const c of fords) if (c.river === water.rivers[rIdx[k]]) fk = Math.max(fk, 1 - smooth(4, 9, Math.hypot(x - c.cx, z - c.cz)));
      const hwf = hw + F.widen * fk;
      h = lerp(lerp(lvl - rDep[k], lvl - F.depth, fk), h, smooth(hwf - 1.6, hwf + 2.2 + F.bankWiden * fk, rd));
    }
    if (lake) {   // basin around the lake, its bed, islands, reed shelves
      h = lerp(Math.min(h, lake.level + P.lakeShoreRise), h, smooth(0, P.basinWidth, ld));
      h = lerp(lake.level - P.lakeDepth, h, smooth(-5, 1.5, ld));
      for (const s of lake.islands) { const d = polygonDist(s.P, x, z); if (d < 2) h = Math.max(h, lake.level - .6 + (s.height ?? 4) * smooth(2, -14, d) + (noise.fbm(x * .08, z * .08, 3) - .5) * 1.5 * smooth(0, -6, d)); }
      for (const bed of lake.reeds) { const R = bed.info(x, z);
        if (R.m > 0 && R.din > -4) { const shelf = lake.level - lerp(bed.R.depth[0], bed.R.depth[1], clamp(R.din / R.W, 0, 1)) + Math.max(0, -R.din) * .45;
          h = lerp(h, R.din >= 0 ? lerp(shelf, h, smooth(R.W - .5, R.W + 2.5, R.din)) : Math.min(h, shelf), R.m); } }
    }
    for (const st of stamps) h = st(h, x, z, rd, ld);
    TH[k] = clamp(h, 0, P.maxHeight);
  }
}

// The sites' terrain (src/sites/): stamps planned on the probe of the ground computeElevation made, applied in order inside their
// boxes: [{ x0, x1, z0, z1, fn(h, x, z, riverDist, lakeDist, riverHalfWidth) → h }]
export function applyStamps(Wd, water, stamps, maxHeight) {
  const { TH, TRD, TRH, VNX, VNZ, vx, vz } = Wd;
  for (const st of stamps) for (let j = 0; j < VNZ; j++) { const z = vz(j); if (z < st.z0 || z > st.z1) continue;
    for (let i = 0; i < VNX; i++) { const x = vx(i); if (x < st.x0 || x > st.x1) continue;
      const k = j * VNX + i; let ld = 999; for (const l of water.lakes) ld = Math.min(ld, l.edgeDist(x, z));
      TH[k] = clamp(st.fn(TH[k], x, z, TRD[k], ld, TRD[k] < 900 ? TRH[k] : 3), 0, maxHeight); } }
}

// Flattens the terrain exactly under each pad (houses, gardens, courts): { x, z, hw, hd, rot, raise? }
export function flattenPads(Wd, pads) {
  const { TH, VNX, VNZ, vx, vz } = Wd;
  for (const Pd of pads) {
    const pad = Wd.coarseHeightAt(Pd.x, Pd.z) + (Pd.raise || 0), R = Math.hypot(Pd.hw, Pd.hd) + 3;
    for (let j = 0; j < VNZ; j++) { const z = vz(j); if (Math.abs(z - Pd.z) > R) continue;
      for (let i = 0; i < VNX; i++) { const x = vx(i); if (Math.abs(x - Pd.x) > R) continue;
        const [lx, lz] = toLocal(x, z, Pd.x, Pd.z, Pd.rot), out = Math.hypot(Math.max(0, Math.abs(lx) - Pd.hw), Math.max(0, Math.abs(lz) - Pd.hd));
        const k = j * VNX + i; TH[k] = lerp(TH[k], pad, 1 - smooth(0, 2.2, out)); } }
  }
}
