// A baked world, whole: what tools/bake/ writes beside the region files (index.json, coarse.bin) and how the game and verify.js put the world
// together again from all of it. The sites are not stored as geometry: they are planned again at load, by the same code, on the same ground (the parts of it
// the plans read, kept from before their stamps), so the builders get the very plans the baker had; planHash says whether they did.
//   index.json   what the world was made of (project, vectors, the configuration's hash) and what is in it: sites with their chunks, roads, crossings,
//                labels, spawn points, the region files with their checksums, the regions baked from older inputs (stale)
//   coarse.bin   heights and the water mask every 4 units (the map, the editor, far queries), the elevation layer (the guide height: water levels,
//                uplands), the ground under the sites before their stamps
// Pure: files come through read(name) → bytes or null and inflate(bytes) (raw deflate), so it runs in the browser and in Node.
import { makeLayerSet } from './layers.js';
import { createWorld } from './pipeline.js';
import { crossingLists } from './crossings.js';
import { configHash } from './params.js';
import { hashBytes, hashText } from './hash.js';
import { PROBE_TILE, probeTiles } from '../sites/probe.js';
import { CHUNK, ENC_BYTES, ENC_F32, ENC_I16, FORMAT, REGION, chunkGrid, installChunk, packSections, readChunk, readRegion, readSections } from './chunkFormat.js';

export const COARSE = 4;   // units between two coarse points
const SEC = { HEIGHT: 1, WATER: 2, ELEVATION: 3, TILES: 4, TILE_H: 5, TILE_WL: 6 };

// why a world cannot be used: kind 'missing' | 'outdated' | 'damaged'
export class WorldError extends Error { constructor(kind, message) { super(message); this.kind = kind; } }

/* ---------- coarse.bin ---------- */
// touch: the probe's tiles the plans read (worldgen/pipeline.js plan); ground: { H, WL } the heights and water of before the stamps
export function packCoarse(W, { touch, ground, exact }) {
  const { Wd, L } = W, w = Math.round(Wd.sx / COARSE) + 1, h = Math.round(Wd.sz / COARSE) + 1, H = new Float32Array(w * h), M = new Uint8Array(w * h), st = Math.round(COARSE / Wd.cell);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = Math.min(Wd.NZ, j * st) * Wd.VNX + Math.min(Wd.NX, i * st); H[j * w + i] = Wd.TH[k]; M[j * w + i] = Wd.TH[k] < Wd.WLV[k] ? 1 : 0; }
  const { w: tw } = probeTiles(Wd), tiles = []; touch.forEach((v, t) => { if (v) tiles.push(t); });
  const T = PROBE_TILE, of = A => { const out = new Float32Array(tiles.length * T * T); let o = 0; for (const t of tiles) eachOf(Wd, t, tw, k => { out[o++] = k < 0 ? 0 : A[k]; }); return out; }, enc = exact ? { enc: ENC_F32 } : { enc: ENC_I16, k: 256 };
  return packSections('BDCO', w, h, [{ id: SEC.HEIGHT, enc: ENC_I16, k: 256, w, data: H }, { id: SEC.WATER, enc: ENC_BYTES, w, data: M }, { id: SEC.ELEVATION, enc: ENC_BYTES, w: L.rasters.elevation.w, data: L.rasters.elevation.data },
    { id: SEC.TILES, enc: ENC_F32, data: Float32Array.from(tiles) }, { id: SEC.TILE_H, w: T, data: of(ground.H), ...enc }, { id: SEC.TILE_WL, w: T, data: of(ground.WL), ...enc }]);
}
function eachOf(Wd, t, tw, fn) { const T = PROBE_TILE, i0 = t % tw * T, j0 = Math.floor(t / tw) * T; for (let j = j0; j < j0 + T; j++) for (let i = i0; i < i0 + T; i++) fn(i < Wd.VNX && j < Wd.VNZ ? j * Wd.VNX + i : -1); }
// → { w, h, heights, water, elevation, ground(Wd) → { H, WL } }
export function readCoarse(u8) {
  const R = readSections('BDCO', u8);
  return { w: R.a, h: R.b, heights: R.get(SEC.HEIGHT), water: R.get(SEC.WATER), elevation: R.get(SEC.ELEVATION),
    ground(Wd) { const { w: tw } = probeTiles(Wd), tiles = R.get(SEC.TILES), put = A => { const out = new Float32Array(Wd.TH.length); let o = 0; for (const t of tiles) eachOf(Wd, t, tw, k => { if (k >= 0) out[k] = A[o]; o++; }); return out; };
      return { H: put(R.get(SEC.TILE_H)), WL: put(R.get(SEC.TILE_WL)) }; } };
}

/* ---------- index.json ---------- */
// the roads and the crossings as laid, plain data (a crossing's river by its number)
export const packRoads = W => ({ paths: W.paths, crossings: W.water.crossings.map(({ river, ...c }) => ({ ...c, river: W.water.rivers.indexOf(river) })), stranded: W.stranded, placed: W.placed.map(c => c.id), problems: W.roadProblems });
export function setRoads(W, R) {
  W.water.crossings.length = 0; W.water.crossings.push(...R.crossings.map(c => ({ ...c, river: W.water.rivers[c.river] ?? null })));
  Object.assign(W, { paths: R.paths, stranded: R.stranded, roadProblems: R.problems, placed: R.placed.map(id => W.water.crossings.find(c => c.id === id)) }); W.X = crossingLists(W.water.crossings, W.settled, W.cfg.layout);
}
// where everything of the sites' plans stands (to a millimetre): the same after planning again?
const LISTS = ['houses', 'workshops', 'stalls', 'pits', 'woodpiles', 'sheds', 'yards', 'closers', 'corners', 'gates', 'items', 'fields', 'landmarks', 'logStacks', 'dummies'];
export function planHash(S) {
  const n = v => Math.round(v * 1e3) || 0, out = [];
  for (const P of S.sites) { out.push(P.id, P.prefab, n(P.x), n(P.z)); for (const k of LISTS) for (const q of P[k] || []) out.push(k, n(q.x ?? q[0] ?? q.a ?? 0), n(q.z ?? q[1] ?? 0), n(q.ry ?? 0)); }
  return hashText(out.join(' '));
}
export const chunksOf = (W, x, z, r) => { const { cw, ch } = chunkGrid(W.Wd), out = [], a = v => Math.floor(v / CHUNK); for (let cz = Math.max(0, a(z - r - W.Wd.oz)); cz <= Math.min(ch - 1, a(z + r - W.Wd.oz)); cz++) for (let cx = Math.max(0, a(x - r - W.Wd.ox)); cx <= Math.min(cw - 1, a(x + r - W.Wd.ox)); cx++) out.push([cx, cz]); return out; };
export function makeIndex(W, { exact, inputs, regions, coarse, problems = [] }) {
  const { Wd, L } = W, { cw, ch } = chunkGrid(Wd);
  return { format: FORMAT, precision: exact ? 'exact' : 'compact', seed: W.seed, config: configHash(W.cfg), inputs,
    size: L.size, origin: L.origin, chunk: CHUNK, region: REGION, chunks: [cw, ch], waterBase: W.GEN.waterBase, project: L.project, vectors: L.vectors, layerProblems: L.problems,
    sites: W.sites.sites.map(P => ({ id: P.id, prefab: P.prefab, name: P.name || null, x: P.x, z: P.z, r: P.reach || P.R || 0, chunks: chunksOf(W, P.x, P.z, P.reach || P.R || 0) })), plan: planHash(W.sites),
    settlements: W.sites.settlements.map(P => P.id), labels: L.V.labels.map(({ text, x, z, kind }) => ({ text, x, z, kind })), roads: packRoads(W), spawns: W.spawns, problems, coarse, regions };
}
const json = b => { try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; } };
// reads and checks index.json: cfg (params.js genConfig) must be the configuration the world was baked with
export async function readIndex(read, cfg = null) {
  const b = await read('index.json'); if (!b) throw new WorldError('missing', 'there is no baked world (index.json was not found)');
  const I = json(b); if (!I?.regions) throw new WorldError('damaged', 'index.json is damaged');
  if (I.format !== FORMAT) throw new WorldError('outdated', `it was baked in format ${I.format}, the game reads format ${FORMAT}`);
  if (cfg && I.config !== configHash(cfg)) throw new WorldError('outdated', 'the configuration (src/config.js or the files in data/) has changed since it was baked');
  return I;
}

/* ---------- the whole world again ---------- */
const checked = async (read, file, e) => { const b = await read(file); if (!b) throw new WorldError('missing', `the file ${file} is missing`); if (b.length !== e.bytes || hashBytes(b) !== e.hash) throw new WorldError('damaged', `the file ${file} does not match index.json`); return b; };
// → the state worldgen/pipeline.js generate() ends with, without the baker's own leftovers: W with its fields and walk grid filled, W.instances by pass and
// chunk, W.rockMesh (chunkFormat.js rockLists of every chunk), W.ground; the sites are planned later (plan(W), then restoreRoads(W, index)). cfg: genConfig(CONFIG)
export async function loadWorld({ read, inflate, cfg, index, passes, alloc }) {
  const C = readCoarse(await inflate(await checked(read, 'coarse.bin', index.coarse)));
  const p = index.project, ppu = p.pxPerUnit ?? .5, none = ch => ({ w: 2, h: 2, ch, data: new Uint8Array(4 * ch), present: false });   // the painted layers but the elevation: not needed any more
  const rasters = { elevation: { w: Math.round(p.world[0] * ppu), h: Math.round(p.world[1] * ppu), ch: 1, data: C.elevation, present: true }, relief: none(1), forest: none(4), ground: none(1), clear: none(1) };
  const L = makeLayerSet(p, index.vectors, rasters, { problems: [...index.layerProblems] }), W = createWorld({ L, cfg, alloc }), { n, SR, cw, ch } = chunkGrid(W.Wd), exact = index.precision === 'exact';
  W.ground = C.ground(W.Wd); W.coarse = C; W.spawns = index.spawns; W.rockMesh = new Array(cw * ch).fill(null); W.instances = passes.map(pass => ({ pass, recs: Array.from({ length: cw * ch }, () => []) })); W.chunkInfo = [];
  await Promise.all(index.regions.map(async R => {
    const { records } = readRegion(await checked(read, R.file, R));
    await Promise.all(records.map(async (rec, i) => { if (!rec) return; const cx = R.rx * REGION + i % REGION, cz = R.rz * REGION + Math.floor(i / REGION), raw = await inflate(rec);
      const c = readChunk(raw, { exact, n, SR, x0: W.Wd.ox + cx * CHUNK, z0: W.Wd.oz + cz * CHUNK }); if (c.cx !== cx || c.cz !== cz) throw new WorldError('damaged', `${R.file}: chunk ${cx}, ${cz} is not where it should be`);
      installChunk(W, c); W.rockMesh[cz * cw + cx] = c.rock; for (const g of c.inst) W.instances[g.pass].recs[cz * cw + cx] = g.recs; W.chunkInfo[cz * cw + cx] = { bytes: rec.length, raw: raw.length, sizes: c.sizes, nav: c.nav, sites: c.sites, spawns: c.spawns }; }));
  }));
  return W;
}
export const restoreRoads = (W, index) => setRoads(W, index.roads);
// the next vertex of a baked rock mesh, for rockFaces.js lattice(): list: W.rockMesh[chunk][mesh square]; compact worlds keep x and z against the lattice
export function rockReader(list, exact) { let i = 0; return exact ? () => list[i++] : (x, z) => { const v = list[i++]; return [x + v[0], v[1], z + v[2], v[3], v[4], v[5], v[6]]; }; }
