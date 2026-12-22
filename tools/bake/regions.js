// The region files of a finished world: what a region is made from, as a key (bake-cache.json: the same key → the same file, not made again), the file
// itself, and its preview for the map editor. Pure but for the deflate it is given; run by bake.js and its workers (worker.js).
import { CHUNK, REGION, chunkGrid, packChunk, packRegion, rockLists } from '../../src/worldgen/chunkFormat.js';
import { hashBytes, hashText } from '../../src/worldgen/hash.js';
import { RGB } from '../../src/worldgen/colors.js';
import { encodePng } from '../../src/worldgen/png.js';

const MESH = 32, MARGIN = 16;   // a rock mesh's side (CONFIG.world.chunkSize, checked in bake.js); how far round a region its content looks (features of the rock faces, slopes)
const FIELDS = ['TH', 'WLV', 'TPM', 'TRD', 'TFM', 'VCOL', 'WV', 'TRS', 'RW', 'TCUT'];
// one region's chunks: [{ cx, cz } or null beyond the world's edge] in the file's order
export const chunksIn = (W, rx, rz) => { const { cw, ch } = chunkGrid(W.Wd); return Array.from({ length: REGION * REGION }, (_, i) => { const cx = rx * REGION + i % REGION, cz = rz * REGION + Math.floor(i / REGION); return cx < cw && cz < ch ? { cx, cz } : null; }); };
// a window of an array (c numbers per point) as bytes
function win(A, w, h, x0, z0, x1, z1, c = 1) { x0 = Math.max(0, x0); z0 = Math.max(0, z0); x1 = Math.min(w, x1); z1 = Math.min(h, z1); const n = (x1 - x0) * c, out = new A.constructor(n * (z1 - z0)); for (let j = z0; j < z1; j++) out.set(A.subarray((j * w + x0) * c, (j * w + x0) * c + n), (j - z0) * n); return new Uint8Array(out.buffer); }
// extra: what comes with the region: { inst: per chunk [{ pass, recs }], sites: per chunk [index], spawns: per chunk [index] }; base: the hash of the code, the precision and the constants
export function regionKey(W, rx, rz, extra, base) {
  const { Wd, nav, L, rock } = W, n = REGION * CHUNK, a = rx * n, b = rz * n, m = MARGIN, out = [base], add = u8 => out.push(hashBytes(u8));
  for (const f of FIELDS) add(win(Wd[f], Wd.VNX, Wd.VNZ, a - m, b - m, a + n + m + 1, b + n + m + 1, f === 'VCOL' ? 3 : 1));
  for (const f of ['shoreCell', 'rockCell']) add(win(Wd[f], Wd.NX, Wd.NZ, a - m, b - m, a + n + m, b + n + m)); { const s = 1 / Wd.shoreRes; for (const f of ['SDF', 'SREED']) add(win(Wd[f], Wd.SNX, Wd.SNZ, a * s, b * s, (a + n) * s + 1, (b + n) * s + 1)); }
  add(win(Wd.FH, Wd.FVX, Wd.FNZ + 1, (a - 1) * Wd.SR, (b - 1) * Wd.SR, (a + n + 1) * Wd.SR + 1, (b + n + 1) * Wd.SR + 1)); for (const A of [nav.blocked, nav.occupied, W.roomy]) add(win(A, nav.nx, nav.nz, a, b, a + n, b + n));
  { const R = L.rasters.ground, p = n / L.upp, q = m / L.upp; add(win(R.data, R.w, R.h, Math.floor(rx * p - q), Math.floor(rz * p - q), Math.ceil((rx + 1) * p + q), Math.ceil((rz + 1) * p + q))); }
  const x0 = Wd.ox + a - m, z0 = Wd.oz + b - m, near = q => q.cx > x0 && q.cx < x0 + n + 2 * m && q.cz > z0 && q.cz < z0 + n + 2 * m;
  const F = new Set(); for (let z = z0; z < z0 + n + 2 * m; z += 8) for (let x = x0; x < x0 + n + 2 * m; x += 8) for (const f of rock.featuresAt(x, z)) F.add(f);
  out.push(hashText(JSON.stringify([[...F], W.X.list.filter(near).map(c => [c.id, c.type, c.cx, c.cz, c.ax, c.az, c.hl, c.hw, c.near, c.far]), extra])));
  return hashText(out.join(' '));
}
export function packRegionFile(W, rx, rz, extra, exact, deflate) {
  const rgb = new RGB(), sizes = {}; let raw = 0;
  const records = chunksIn(W, rx, rz).map((C, i) => { if (!C) return null; const b = packChunk(W, C.cx, C.cz, { exact, rock: rockLists(W, C.cx, C.cz, MESH, rgb), inst: extra.inst[i], sites: extra.sites[i], spawns: extra.spawns[i] }); raw += b.length; return deflate(b); });
  return { bytes: packRegion(rx, rz, records), raw };
}
// the region from above, 1 px = 1 unit: the ground's own colours under a slanting light, the water over it (the map editor lays it over the painting)
export async function regionPreview(W, rx, rz, pngDeflate) {
  const { Wd } = W, n = REGION * CHUNK, a = rx * n, b = rz * n, w = Math.min(n, Wd.NX - a), h = Math.min(n, Wd.NZ - b), data = new Uint8Array(w * h * 3), srgb = v => Math.round(255 * Math.min(1, Math.max(0, v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055)));
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (b + j) * Wd.VNX + a + i, H = Wd.TH, gx = H[k + 1] - H[k], gz = H[k + Wd.VNX] - H[k], l = Math.min(1.35, Math.max(.35, (gx * .6 + gz * .6 + .8) / Math.hypot(gx, gz, 1) * 1.25)), wet = Wd.WLV[k] > H[k], o = (j * w + i) * 3;
    const c = wet ? [.03, .2, .33].map(v => v * (1.25 - Math.min(.6, (Wd.WLV[k] - H[k]) * .3))) : [0, 1, 2].map(q => Wd.VCOL[k * 3 + q] * l); for (let q = 0; q < 3; q++) data[o + q] = srgb(c[q]); }
  return encodePng({ width: w, height: h, channels: 3, data }, pngDeflate);
}
export { MESH };
