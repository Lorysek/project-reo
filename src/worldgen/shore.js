// Shores (ARCHITECTURE-WORLD.md §2.2 pass 5): the signed distance to the water edge (+ on land), traced by marching squares from
// the faceted surface against the LOCAL water level (waterLevelAt: lakes, rivers and site water such as a moat), blurred; the
// reed-shallows mask; the refined shore cells (SR × SR sub-quads whose heights follow the smooth field). One fixed rule for every
// shore: water | wet mud | muddy bank | damp green | grass, drawn per pixel by the terrain shader from the field.
// Also the CPU mirror of the shader's bank ↔ green border (bankEdge), so vegetation follows the same line.
import { clamp, lerp, smooth } from '../utils/math.js';

// S: the shore params (CONFIG.terrain.shore); reedBeds: every lake's reed beds (worldgen/water.js makeReedBed)
export function computeShore(Wd, S, reedBeds = []) {
  const { SNX, SNZ, SDF, SREED, sAtX, sAtZ, NX, NZ, VNX, VNZ, SR, FVX, FC, FH, shoreCell, ox, oz, shoreRes: res, vx, vz } = Wd;
  const H = new Float32Array(SNX * SNZ), R = S.range[1] + 1, rc = Math.ceil(R / res);
  for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) H[j * SNX + i] = Wd.coarseHeightAt(sAtX(i), sAtZ(j)) - Wd.waterLevelAt(sAtX(i), sAtZ(j));
  SDF.fill(R);
  const seg = (ax, az, bx, bz) => {   // unsigned distance from every nearby sample to one contour segment
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - ox) / res) - rc), i1 = Math.min(SNX - 1, Math.ceil((Math.max(ax, bx) - ox) / res) + rc);
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - oz) / res) - rc), j1 = Math.min(SNZ - 1, Math.ceil((Math.max(az, bz) - oz) / res) + rc);
    const sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz || 1e-9;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = sAtX(i), z = sAtZ(j), t = clamp(((x - ax) * sx + (z - az) * sz) / l2, 0, 1), d = Math.hypot(x - ax - sx * t, z - az - sz * t), k = j * SNX + i;
      if (d < SDF[k]) SDF[k] = d; } };
  for (let j = 0; j < SNZ - 1; j++) for (let i = 0; i < SNX - 1; i++) {   // marching squares on the water level
    const k = j * SNX + i, c = [H[k], H[k + 1], H[k + SNX + 1], H[k + SNX]], px = [sAtX(i), sAtX(i + 1), sAtX(i + 1), sAtX(i)], pz = [sAtZ(j), sAtZ(j), sAtZ(j + 1), sAtZ(j + 1)], p = [];
    for (let e = 0; e < 4; e++) { const a = c[e], b = c[(e + 1) % 4]; if ((a < 0) !== (b < 0)) { const t = a / (a - b); p.push(lerp(px[e], px[(e + 1) % 4], t), lerp(pz[e], pz[(e + 1) % 4], t)); } }
    if (p.length >= 4) seg(p[0], p[1], p[2], p[3]); if (p.length === 8) seg(p[4], p[5], p[6], p[7]); }
  for (let k = 0; k < SNX * SNZ; k++) if (H[k] < 0) SDF[k] = -SDF[k];
  const tmp = new Float32Array(SNX * SNZ), K = [1, 4, 6, 4, 1];   // slight blur → smooth shoreline curves
  for (let pass = 0; pass < S.blur; pass++) {
    for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += K[q + 2] * SDF[j * SNX + clamp(i + q, 0, SNX - 1)]; tmp[j * SNX + i] = s / 16; }
    for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) { let s = 0; for (let q = -2; q <= 2; q++) s += K[q + 2] * tmp[clamp(j + q, 0, SNZ - 1) * SNX + i]; SDF[j * SNX + i] = s / 16; } }
  for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) { const k = j * SNX + i, x = sAtX(i), z = sAtZ(j);
    let reed = 0; for (const b of reedBeds) { const Rd = b.info(x, z); if (Rd.m > 0) reed = Math.max(reed, Rd.m * (1 - smooth(Rd.W - 1.5, Rd.W + 1.5, Rd.din)) * smooth(-4, -2.5, Rd.din)); }   // reed shallows (and their bank)
    SREED[k] = reed; }
  // finer shore cells: heights follow the smooth field (h = water level + distance × local slope) right at the edge, blending back to
  // the coarse surface away from it and to exactly zero change on every vertex that touches a normal cell (no cracks)
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++)
    if (Math.min(Math.abs(Wd.shoreDistAt(vx(i), vz(j))), Math.abs(Wd.shoreDistAt(vx(i + 1), vz(j))), Math.abs(Wd.shoreDistAt(vx(i), vz(j + 1))), Math.abs(Wd.shoreDistAt(vx(i + 1), vz(j + 1)))) < S.band) shoreCell[j * NX + i] = 1;
  const SW = new Float32Array(VNX * VNZ), done = new Uint8Array(FH.length);
  for (let j = 0; j < VNZ; j++) for (let i = 0; i < VNX; i++) { let all = true;
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const ci = i + di, cj = j + dj; if (ci < 0 || cj < 0 || ci >= NX || cj >= NZ || !shoreCell[cj * NX + ci]) { all = false; break; } }
    SW[j * VNX + i] = all ? 1 : 0; }
  const ch = Wd.coarseHeightAt;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { if (!shoreCell[j * NX + i]) continue;
    for (let sj = 0; sj <= SR; sj++) for (let si = 0; si <= SR; si++) { const fi = i * SR + si, fj = j * SR + sj, k = fj * FVX + fi; if (done[k]) continue; done[k] = 1;
      const x = ox + fi * FC, z = oz + fj * FC, d = Wd.shoreDistAt(x, z);
      const g = clamp(Math.hypot(ch(x + 1.5, z) - ch(x - 1.5, z), ch(x, z + 1.5) - ch(x, z - 1.5)) / 3, .06, 1.2);
      FH[k] = lerp(ch(x, z), Wd.waterLevelAt(x, z) + d * g, Wd.sampleV(SW, x, z) * (1 - smooth(S.flatten[0], S.flatten[1], Math.abs(d)))); } }
}
// The RGBA bytes of the shore texture from the fields (distance, reeds, path mask), SNX × SNZ.
export function shoreTexture(Wd, S) {
  const { SNX, SNZ, SDF, SREED, sAtX, sAtZ } = Wd, data = new Uint8Array(SNX * SNZ * 4), [d0, d1] = S.range;
  for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) { const k = j * SNX + i;
    data[k * 4] = Math.round(clamp((SDF[k] - d0) / (d1 - d0), 0, 1) * 255); data[k * 4 + 1] = Math.round(SREED[k] * 255);
    data[k * 4 + 2] = Math.round(clamp(Wd.pathMaskAt(sAtX(i), sAtZ(j)), 0, 1) * 255); data[k * 4 + 3] = 255; }
  return data;
}

// CPU mirror of the shore shader's value noise (float32 emulated), so vegetation follows the same bank ↔ green border
const f32 = Math.fround, F45 = f32(45.32), FHA = f32(123.34), FHB = f32(456.21);
function shH(x, y) { let px = f32(f32(x) * FHA); px = f32(px - Math.floor(px)); let py = f32(f32(y) * FHB); py = f32(py - Math.floor(py));
  const dt = f32(f32(px * f32(px + F45)) + f32(py * f32(py + F45))); px = f32(px + dt); py = f32(py + dt); const r = f32(px * py); return r - Math.floor(r); }
function shN(x, y) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  return lerp(lerp(shH(i, j), shH(i + 1, j), u), lerp(shH(i, j + 1), shH(i + 1, j + 1), u), v); }
// same maths as shoreShader: t = 0 bare brown bank … 1 green; be = border distance, w = blend half-width
export function makeBankEdge(Wd, S) {
  return (x, z) => {
    const E = S.edge, d = Wd.shoreDistAt(x, z), n2 = (s, o) => shN(x * s + o, z * s + o);
    const m = 1 + S.widthNoise * (n2(S.noiseScale, 3.7) * 2 - 1), b1 = S.zones[0] * m * (1 + S.reedMudBoost * Wd.sampleS(Wd.SREED, x, z)), b2 = Math.max(S.zones[1] * m, b1 + .7), bw = S.blend;
    const qx = x + (n2(E.warpScale, 21) * 2 - 1) * E.warp, qz = z + (n2(E.warpScale, 47) * 2 - 1) * E.warp, nq = (s, o) => shN(qx * s + o, qz * s + o);
    const med = clamp(((nq(E.medScale, 5) * .65 + nq(+(E.medScale * 2.06).toFixed(4), 9) * .35) * 2 - 1) * 1.5, -1, 1) * E.medAmp;
    const fin = clamp((nq(E.fineScale, 13) * 2 - 1) * 1.4, -1, 1) * E.fineAmp;
    const ws = smooth(.35, .65, n2(E.widthScale, 31)), w = lerp(E.halfWidth[0], E.halfWidth[1], ws), be = Math.max(b2 + med + fin, b1 + bw + .1 + w);
    const band = (1 - smooth(w, w + E.patchReach, Math.abs(d - be))) * smooth(b1 + bw, b1 + bw + .3, d);
    const gp = smooth(E.patchThr[0], E.patchThr[1], nq(E.patchScale, 61)) * band, mp = smooth(E.patchThr[0], E.patchThr[1], nq(E.patchScale, 83)) * band;
    return { d, b1, be, w, t: Math.min(Math.max(smooth(be - w, be + w, d), gp), 1 - mp) };
  };
}
