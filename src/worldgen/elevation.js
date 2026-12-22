// Elevation from the layers (ARCHITECTURE-WORLD.md §2.2 passes 1–3): the guide height (elevation.png, blurred), detail noise whose
// amplitude follows relief.png, ridge and peak vectors, the river valleys and channels (fords widen and raise the bed), the lake
// basins, beds, islands and reed shelves, then the sites' stamps and the levelled pads. Also the water-surface field WLV.
import { clamp, lerp, smooth } from '../utils/math.js';
import { polygonDist, smoothLine, toLocal } from './geom.js';
import { fordDist } from './crossings.js';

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
      let fk = 0; for (const c of fords) if (c.river === water.rivers[rIdx[k]]) fk = Math.max(fk, 1 - smooth(4, 9, fordDist(c, x, z)));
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
// boxes: [{ x0, x1, z0, z1, fn(h, x, z, riverDist, lakeDist, riverHalfWidth, waterLevel) → h, level?(w, x, z, …) → w }]
// level: the site's water that belongs to the world's (a town's moat joined to the river): written into WLV before the ground is cut
export function applyStamps(Wd, water, stamps, maxHeight) {
  const { TH, TRD, TRH, WLV, VNX, VNZ, vx, vz } = Wd;
  for (const st of stamps) for (let j = 0; j < VNZ; j++) { const z = vz(j); if (z < st.z0 || z > st.z1) continue;
    for (let i = 0; i < VNX; i++) { const x = vx(i); if (x < st.x0 || x > st.x1) continue;
      const k = j * VNX + i; let ld = 999; for (const l of water.lakes) ld = Math.min(ld, l.edgeDist(x, z));
      const rhw = TRD[k] < 900 ? TRH[k] : 3; if (st.level) WLV[k] = st.level(WLV[k], x, z, TRD[k], ld, rhw);
      TH[k] = clamp(st.fn(TH[k], x, z, TRD[k], ld, rhw, WLV[k]), 0, maxHeight); } }
}

// Levels the terrain under each pad (houses, gardens, courts, gate towers): { x, z, hw, hd, rot, raise?, at?: { x, z } }.
// A pad's level is the ground at its centre (or at `at`: one level for a group, a court) before any pad, + raise. Round the pad
// the ground blends back to its own height over a soft bank: `minBank` wide, wider where the pad is cut deeper into a slope, so the
// bank stays under about `bankSlope` (35°) and is never vertical. Where one pad's bank reaches another pad at another level, that
// pad's bank widens to reach back, and the levels mix by inverse distance: between the two the ground runs evenly from one edge to
// the other; a pad's own footprint keeps its level (the plans keep pads at different heights far enough apart, terrace.js padGap).
// On level ground, with no two pads close, this is the old 2.2-wide blend exactly.
// ramps: [{ a, b }] lanes (a: the fixed end, a gate or a court) eased afterwards to at most rampGrade along their centre line, the
// change spread sideways over a soft bank, never into a pad's footprint (sites on a slope only: there pads' banks cross the lanes).
// { pts: [{ x, z }, …] }: the same along a bent street (its first point fixed).
export function flattenPads(Wd, pads, { bankSlope = .7, minBank = 2.2, rampGrade = .19, rampHalf = 1.4, rampRounds = 3 } = {}, ramps = []) {
  const { TH, VNX, VNZ, vx, vz } = Wd;
  const rim = (Pd, m, fn) => { const c = Math.cos(Pd.rot), s = Math.sin(Pd.rot), hw = Pd.hw + m, hd = Pd.hd + m;   // 32 points round a pad
    for (let q = 0; q < 32; q++) { const t = q / 32 * 4, e = t | 0, f = t - e;
      const lx = e === 0 ? -hw + 2 * hw * f : e === 1 ? hw : e === 2 ? hw - 2 * hw * f : -hw, lz = e === 0 ? -hd : e === 1 ? -hd + 2 * hd * f : e === 2 ? hd : hd - 2 * hd * f;
      fn(Pd.x + lx * c + lz * s, Pd.z - lx * s + lz * c); } };
  const outOf = (Pd, x, z) => { const [lx, lz] = toLocal(x, z, Pd.x, Pd.z, Pd.rot); return Math.hypot(Math.max(0, Math.abs(lx) - Pd.hw), Math.max(0, Math.abs(lz) - Pd.hd)); };
  const lev = pads.map(Pd => {
    const a = Pd.at || Pd, y = Wd.coarseHeightAt(a.x, a.z) + (Pd.raise || 0);
    let D = 0;   // the deepest cut or fill just outside the pad's edge
    rim(Pd, .5, (x, z) => { D = Math.max(D, Math.abs(Wd.coarseHeightAt(x, z) - y)); });
    return { y, w: Math.max(minBank, 1.5 * D / Math.max(.2, bankSlope - .3)) };   // a smoothstep's steepest part is 1.5× its mean; the slope of the ground adds the rest
  });
  const w0 = lev.map(L => L.w);   // a bank that reaches another pad at another level: that pad's bank reaches back
  pads.forEach((Pi, i) => pads.forEach((Pj, j) => { if (i === j || Math.abs(lev[i].y - lev[j].y) < .1) return;
    if (Math.hypot(Pi.x - Pj.x, Pi.z - Pj.z) > Math.hypot(Pi.hw, Pi.hd) + Math.hypot(Pj.hw, Pj.hd) + w0[j]) return;
    let G = Infinity; rim(Pi, 0, (x, z) => { G = Math.min(G, outOf(Pj, x, z)); });
    if (G > 0 && G < w0[j]) lev[i].w = Math.max(lev[i].w, G + 1); }));
  const acc = new Map();
  pads.forEach((Pd, n) => {
    const { y, w } = lev[n], R = Math.hypot(Pd.hw, Pd.hd) + w + 1;
    for (let j = 0; j < VNZ; j++) { const z = vz(j); if (Math.abs(z - Pd.z) > R) continue;
      for (let i = 0; i < VNX; i++) { const x = vx(i); if (Math.abs(x - Pd.x) > R) continue;
        const [lx, lz] = toLocal(x, z, Pd.x, Pd.z, Pd.rot), out = Math.hypot(Math.max(0, Math.abs(lx) - Pd.hw), Math.max(0, Math.abs(lz) - Pd.hd));
        if (out >= w) continue;
        const k = j * VNX + i, b = 1 - smooth(0, w, out), om = b / (out + .15); if (!(b > 0)) continue;   // on the bank's very edge (a court at 90°): no weight, and 0 / 0 below
        let A = acc.get(k); if (!A) acc.set(k, A = [0, 0, 0, null, -1]); A[0] += om; A[1] += om * y; A[2] = Math.max(A[2], b);
        if (out <= 0) { const inset = Math.min(Pd.hw - Math.abs(lx), Pd.hd - Math.abs(lz)); if (inset >= A[4]) { A[3] = y; A[4] = inset; } } } }
  });
  for (const [k, A] of acc) TH[k] = A[3] !== null ? A[3] : lerp(TH[k], A[1] / A[0], A[2]);   // inside overlapping pads: the one it lies deepest in
  // the ramps
  // a ramp leaves the pads alone: its change fades out toward a pad over a bank as wide as the change needs (a cut or fill beside a
  // pad keeps the bank slope, never a wall at the pad's edge)
  const padDist = (x, z, cap) => { let p = cap;
    for (const Pd of pads) { const r = Pd.hw + Pd.hd + cap; if (Math.abs(x - Pd.x) > r || Math.abs(z - Pd.z) > r) continue;
      const [lx, lz] = toLocal(x, z, Pd.x, Pd.z, Pd.rot); p = Math.min(p, Math.hypot(Math.max(0, Math.abs(lx) - Pd.hw), Math.max(0, Math.abs(lz) - Pd.hd))); }
    return p; }, bankRun = dv => Math.max(1.2, 1.5 * Math.abs(dv) / Math.max(.2, bankSlope - .3));
  // the change along a profile h0 (points ds apart) that keeps it under the grade: see the straight ramp below
  const eased = (h0, ds) => { const n = h0.length - 1, g = rampGrade * ds, U = h0.slice(), Lo = h0.slice();
    for (let i = 1; i <= n; i++) { U[i] = Math.min(U[i], U[i - 1] + g); Lo[i] = Math.max(Lo[i], Lo[i - 1] - g); }
    for (let i = n - 1; i >= 0; i--) { U[i] = Math.min(U[i], U[i + 1] + g); Lo[i] = Math.max(Lo[i], Lo[i + 1] - g); }
    U[0] = Lo[0] = h0[0]; for (let i = 1; i <= n; i++) { U[i] = clamp(U[i], U[i - 1] - g, U[i - 1] + g); Lo[i] = clamp(Lo[i], Lo[i - 1] - g, Lo[i - 1] + g); }
    return h0.map((h, i) => (U[i] + Lo[i]) / 2 - h); };
  const bentRamp = pts => { const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); const L = S.at(-1); if (L < 2) return;
    const n = Math.ceil(L / .5), ds = L / n, h0 = []; let q = 0;
    for (let i = 0; i <= n; i++) { const s = Math.min(L, i * ds); while (q < pts.length - 2 && S[q + 1] < s) q++; const t = (s - S[q]) / (S[q + 1] - S[q] || 1); h0.push(Wd.coarseHeightAt(lerp(pts[q].x, pts[q + 1].x, t), lerp(pts[q].z, pts[q + 1].z, t))); }
    const dl = eased(h0, ds), D = Math.max(...dl.map(Math.abs)); if (D < .02) return;
    const bw = Math.max(2, 1.5 * D / Math.max(.2, bankSlope - .3)), R = rampHalf + bw, xs = pts.map(p => p.x), zs = pts.map(p => p.z), x0 = Math.min(...xs) - R, x1 = Math.max(...xs) + R, z0 = Math.min(...zs) - R, z1 = Math.max(...zs) + R, a = pts[0], b = pts[1];
    for (let j = 0; j < VNZ; j++) { const z = vz(j); if (z < z0 || z > z1) continue;
      for (let i = 0; i < VNX; i++) { const x = vx(i); if (x < x0 || x > x1) continue;
        if ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z) < 0 && Math.hypot(x - a.x, z - a.z) < R) continue;   // nothing behind the fixed end
        let d = R, s = 0; for (let k = 0; k + 1 < pts.length; k++) { const p = pts[k], sx = pts[k + 1].x - p.x, sz = pts[k + 1].z - p.z, t = clamp(((x - p.x) * sx + (z - p.z) * sz) / (sx * sx + sz * sz || 1e-9), 0, 1), e = Math.hypot(x - p.x - sx * t, z - p.z - sz * t); if (e < d) { d = e; s = lerp(S[k], S[k + 1], t); } }
        if (d >= R) continue; const f = clamp(s / ds, 0, n), i0 = Math.min(n - 1, f | 0), dv = lerp(dl[i0], dl[i0 + 1], f - i0) * (1 - smooth(rampHalf, R, d)); if (dv === 0) continue;
        const run = bankRun(dv); TH[j * VNX + i] += dv * smooth(0, run, padDist(x, z, run)); } } };
  for (const { a, b, pts } of Array.from({ length: rampRounds }, () => ramps).flat()) {   // rounds: where the lanes meet, a later ramp's bank can steepen an earlier lane
    if (pts) { bentRamp(pts); continue; }
    const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 2) continue;
    // the profile limited to the grade with the least change: the mean of the highest profile under it and the lowest over it (both
    // keep the grade, so does their mean; where the lane keeps the grade already, nothing changes); none at the fixed end
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, n = Math.ceil(L / .5), ds = L / n, g = rampGrade * ds, h0 = [];
    for (let i = 0; i <= n; i++) h0.push(Wd.coarseHeightAt(a.x + ux * ds * i, a.z + uz * ds * i));
    const U = h0.slice(), Lo = h0.slice();
    for (let i = 1; i <= n; i++) { U[i] = Math.min(U[i], U[i - 1] + g); Lo[i] = Math.max(Lo[i], Lo[i - 1] - g); }
    for (let i = n - 1; i >= 0; i--) { U[i] = Math.min(U[i], U[i + 1] + g); Lo[i] = Math.max(Lo[i], Lo[i + 1] - g); }
    U[0] = Lo[0] = h0[0];   // the fixed end stays: from it both keep the grade again
    for (let i = 1; i <= n; i++) { U[i] = clamp(U[i], U[i - 1] - g, U[i - 1] + g); Lo[i] = clamp(Lo[i], Lo[i - 1] - g, Lo[i - 1] + g); }
    const dl = h0.map((h, i) => (U[i] + Lo[i]) / 2 - h), D = Math.max(...dl.map(Math.abs));
    if (D < .02) continue;
    const bw = Math.max(2, 1.5 * D / Math.max(.2, bankSlope - .3)), R = rampHalf + bw;
    const delta = t => { const f = clamp(t / L * n, 0, n), i = Math.min(n - 1, f | 0), u = f - i; return lerp(dl[i], dl[i + 1], u); };
    const x0 = Math.min(a.x, b.x) - R, x1 = Math.max(a.x, b.x) + R, z0 = Math.min(a.z, b.z) - R, z1 = Math.max(a.z, b.z) + R;
    for (let j = 0; j < VNZ; j++) { const z = vz(j); if (z < z0 || z > z1) continue;
      for (let i = 0; i < VNX; i++) { const x = vx(i); if (x < x0 || x > x1) continue;
        const t = (x - a.x) * ux + (z - a.z) * uz, d = Math.abs(-(x - a.x) * uz + (z - a.z) * ux); if (d >= R) continue;
        if (t < 0) continue; let w = 1 - smooth(rampHalf, R, d); if (t > L) w *= 1 - smooth(0, bw, t - L); if (w <= 0) continue;
        const dv = delta(t) * w; if (dv === 0) continue;
        const run = bankRun(dv); TH[j * VNX + i] += dv * smooth(0, run, padDist(x, z, run)); } }
  }
}
