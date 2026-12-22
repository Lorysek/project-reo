// The baker (ARCHITECTURE-WORLD.md §2): makes the whole world from a layer set and writes it as files the game loads instead of generating it.
//   node tools/bake/bake.js                     the world of the game: CONFIG.world.layers → CONFIG.world.baked; nothing to do when it is up to date
//     --layers <dir>  --out <dir>               another layer set, another folder (e.g. --layers layers/ --out world-real/)
//     --region rx,rz                            write only this region's file (more: --region 0,0 --region 1,0); the others are marked older when they would differ
//     --workers N                               worker threads (default: the processor's cores − 1, at most 8; 1: everything in one thread). The result is the same
//     --exact | --compact                       the numbers as generated, or rounded (chunkFormat.js); default: project.json bake.precision, else compact
//     --force                                   make every file again
//     --status [--json]                         only say whether the world is up to date (exit code 0), missing or outdated (1)
//     --progress                                progress lines for a program: @@ <percent> <text>
// It always generates the whole world (a road or a river may reach across regions), then makes only the region files whose content changed: bake-cache.json
// keeps a key per region (regions.js regionKey). A partial bake gives the same bytes as a full one: tools/bake/test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readLayerSet } from '../../src/worldgen/layers.js';
import { genConfig } from '../../src/worldgen/params.js';
import { PASS_LIST, createWorld, elevation, finishWorld, inline, plan, roads, stamp } from '../../src/worldgen/pipeline.js';
import { FORMAT, REGION, chunkGrid, regionFile, snapField } from '../../src/worldgen/chunkFormat.js';
import { chunksOf, makeIndex, packCoarse, packRoads } from '../../src/worldgen/baked.js';
import { hashBytes, hashText } from '../../src/worldgen/hash.js';
import { probeTiles } from '../../src/sites/probe.js';
import { codeHash, layersHash, status } from './inputs.js';
import { deflate, gameConfig, inRoot, pngDeflate, pngInflate, readerOf, rel, writeWhole } from './node.js';
import { Pool, parts } from './pool.js';
import { MESH, chunksIn, packRegionFile, regionKey, regionPreview } from './regions.js';

const mb = n => n < 1e6 ? `${(n / 1e3).toFixed(0)} KB` : `${(n / 1e6).toFixed(2)} MB`;
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
export const defaultWorkers = () => Math.max(1, Math.min(8, (os.availableParallelism?.() ?? os.cpus().length) - 1));

// → { W, index, made: [region names], kept, stale, ms, bytes, upToDate }
export async function bake({ layers, out, regions = null, workers = defaultWorkers(), exact = null, force = false, say = () => {}, progress = () => {} }) {
  const t0 = performance.now(), CONFIG = await gameConfig(), cfg = genConfig(CONFIG); if (CONFIG.world.chunkSize !== MESH) throw new Error(`tools/bake/regions.js MESH is ${MESH}, CONFIG.world.chunkSize ${CONFIG.world.chunkSize}`);
  if (!fs.existsSync(path.join(layers, 'project.json'))) throw new Error(`no layer set in ${rel(layers)}/ (project.json is missing)`);
  exact ??= readJson(path.join(layers, 'project.json'))?.bake?.precision === 'exact';
  const now = await status(layers, out, cfg, exact); if (now.state === 'ok' && !force) return { index: now.index, upToDate: true, made: [], kept: now.index.regions.length, stale: 0, ms: performance.now() - t0 };
  say(`baking ${rel(layers)}/ → ${rel(out)}/ (${exact ? 'exact' : 'compact'}, ${workers} ${workers > 1 ? 'workers' : 'thread'})${now.why.length ? `: ${now.why.join('; ')}` : ''}`); progress(2, 'the layers');
  const inputs = { layers: layersHash(layers), code: codeHash() }, L = await readLayerSet(readerOf(layers), pngInflate);
  for (const R of Object.values(L.rasters)) R.data = shared(R.data);
  const arrays = [], alloc = (T, n) => { const A = new T(new SharedArrayBuffer(n * T.BYTES_PER_ELEMENT)); arrays.push(A); return A; };
  const W = createWorld({ L, cfg, alloc, quantize: exact ? null : snapField }), before = { H: alloc(Float32Array, W.Wd.TH.length), WL: alloc(Float32Array, W.Wd.WLV.length) };
  const pool = workers > 1 ? new Pool(workers, { project: L.project, vectors: L.vectors, rasters: L.rasters, cfg, arrays, exact }) : null;
  try {
    const steps = ['elevation', 'sites', 'roads', 'forest', 'shores, colours', 'rock faces', 'rocks', 'sites, fords, reeds', 'trees, bushes', 'walk grid', 'spawn points']; let done = 0;
    const note = (name, ms) => { done++; say(`  ${name.padEnd(22)} ${ms.toFixed(0).padStart(6)} ms`); progress(5 + Math.round(done / steps.length * 65), name); }, timed = async (name, fn) => { const t = performance.now(), r = await fn(); note(name, performance.now() - t); return r; };
    await timed('elevation', () => { elevation(W); before.H.set(W.Wd.TH); before.WL.set(W.Wd.WLV); }); const planned = pool?.all('sites');
    const { w, h } = probeTiles(W.Wd), touch = new Uint8Array(w * h); W.ground = before; await timed('sites', () => plan(W, touch));
    await timed('roads', async () => { stamp(W); roads(W); await planned; await pool?.all('roads', packRoads(W)); });
    await finishWorld(W, pool ? shares(W, pool, workers) : inline(W), note);

    // the regions: each a file of its own, made again only when what it holds has changed
    const { cw, ch } = chunkGrid(W.Wd), RW = Math.ceil(cw / REGION), RH = Math.ceil(ch / REGION), oldIndex = now.state === 'missing' ? null : readJson(path.join(out, 'index.json')), cache = readJson(path.join(out, 'bake-cache.json')) || {}, keys = {}, list = [], made = [];
    const { settlements, npcs, spawning, sites, hitching, ...consts } = cfg, base = hashText(JSON.stringify([FORMAT, inputs.code, exact, consts]));   // (what the sites' and the data's constants do shows in the fields themselves)
    if (regions) for (const r of regions) if (!(r[0] >= 0 && r[1] >= 0 && r[0] < RW && r[1] < RH)) throw new Error(`there is no region ${r.join(',')}: the world has ${RW} × ${RH} (0,0 … ${RW - 1},${RH - 1})`);
    const siteChunks = W.sites.sites.map(P => new Set(chunksOf(W, P.x, P.z, P.reach || P.R || 0).map(c => c.join(',')))), t1 = performance.now(); let n = 0, raw = 0;
    const all = []; for (let rz = 0; rz < RH; rz++) for (let rx = 0; rx < RW; rx++) all.push([rx, rz]);
    await Promise.all(all.map(async ([rx, rz], i) => {
      const name = `${rx},${rz}`, file = regionFile(rx, rz), was = oldIndex?.regions?.find(R => R.rx === rx && R.rz === rz), whole = was?.bytes && isFile(path.join(out, file), was), known = whole && !force ? cache.regions?.[name] : null, wanted = !regions || regions.some(r => r[0] === rx && r[1] === rz);
      const cells = chunksIn(W, rx, rz), extra = { inst: cells.map(C => C ? W.instances.map((g, q) => ({ pass: q, recs: g.recs[C.cz * cw + C.cx] })).filter(g => g.recs.length) : []), sites: cells.map(C => C ? siteChunks.flatMap((s, q) => s.has(`${C.cx},${C.cz}`) ? [q] : []) : []),
        spawns: cells.map(C => C ? W.spawns.flatMap((s, q) => Math.floor((s.x - W.Wd.ox) / 64) === C.cx && Math.floor((s.z - W.Wd.oz) / 64) === C.cz ? [q] : []) : []) };
      const r = pool ? await pool.run('region', { rx, rz, extra, base, known }) : await oneRegion(W, { rx, rz, extra, base, known, exact });
      if (r.key === known) { list[i] = { rx, rz, file, bytes: was.bytes, hash: was.hash }; keys[name] = r.key; }
      else if (!wanted) { list[i] = { rx, rz, file, bytes: whole ? was.bytes : 0, hash: whole ? was.hash : null, stale: true }; if (whole && cache.regions?.[name]) keys[name] = cache.regions[name]; }
      else { const b = Buffer.from(r.bytes); writeWhole(path.join(out, file), b); writeWhole(path.join(out, `preview/r_${rx}_${rz}.png`), r.preview); list[i] = { rx, rz, file, bytes: b.length, hash: hashBytes(new Uint8Array(b)) }; keys[name] = r.key; made.push(name); raw += r.raw; }
      progress(70 + Math.round(++n / all.length * 27), 'the region files');
    }));
    say(`  ${'region files'.padEnd(22)} ${(performance.now() - t1).toFixed(0).padStart(6)} ms`);
    const coarse = deflate(packCoarse(W, { touch, ground: before, exact })); writeWhole(path.join(out, 'coarse.bin'), coarse);
    const index = makeIndex(W, { exact, inputs, regions: list, coarse: { file: 'coarse.bin', bytes: coarse.length, hash: hashBytes(coarse) }, problems: [...new Set([...W.sites.problems, ...W.problems])] });
    writeWhole(path.join(out, 'bake-cache.json'), JSON.stringify({ about: 'keys of the region files (tools/bake/bake.js); safe to delete: everything is then made again', regions: Object.fromEntries(Object.entries(keys).sort(([a], [b]) => a < b ? -1 : 1)) }, null, 1)); writeWhole(path.join(out, 'index.json'), JSON.stringify(index));
    const keep = new Set(list.map(R => path.basename(R.file))); for (const d of ['regions', 'preview']) for (const f of fs.existsSync(path.join(out, d)) ? fs.readdirSync(path.join(out, d)) : []) if (/^r_\d+_\d+\.(bin|png)$/.test(f) && !keep.has(f.replace('.png', '.bin'))) fs.unlinkSync(path.join(out, d, f));   // of a larger world baked here before
    progress(100, 'done');
    return { W, index, made, kept: list.filter(R => !R.stale).length - made.length, stale: list.filter(R => R.stale).length, raw, ms: performance.now() - t0, bytes: list.reduce((s, R) => s + R.bytes, 0) + coarse.length + fs.statSync(path.join(out, 'index.json')).size };
  } finally { await pool?.close(); }
}
const shared = A => { const s = new A.constructor(new SharedArrayBuffer(A.byteLength)); s.set(A); return s; };
const isFile = (f, R) => { try { return fs.statSync(f).size === R.bytes && hashBytes(new Uint8Array(fs.readFileSync(f))) === R.hash; } catch { return false; } };
async function oneRegion(W, { rx, rz, extra, base, known, exact }) { const key = regionKey(W, rx, rz, extra, base); return key === known ? { key } : { key, ...packRegionFile(W, rx, rz, extra, exact, deflate), preview: await regionPreview(W, rx, rz, pngDeflate) }; }
// finishWorld's passes shared out among the workers (pipeline.js inline() does the same alone)
const shares = (W, pool, k) => ({
  rows: (name, n) => Promise.all(parts(n, k * 3, 16).map(rows => pool.run('rows', { name, rows }))), ready: what => what === 'features' ? pool.all('features') : null,
  place: async pass => { const R = await Promise.all(parts(W.placement.chunks.length, k * 3).map(([from, to]) => pool.run('place', { pass, from, to }))); return { recs: R.flatMap(r => r.recs), marks: R.flatMap(r => r.marks) }; },
});

/* ---------- the command line ---------- */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; }, many = n => args.flatMap((a, i) => a === n ? [args[i + 1]] : []), has = n => args.includes(n);
  try {
    const known = ['--layers', '--out', '--region', '--workers'], flags = ['--exact', '--compact', '--force', '--status', '--json', '--progress']; for (let i = 0; i < args.length; i++) { if (known.includes(args[i])) i++; else if (!flags.includes(args[i])) throw new Error(`unknown option ${args[i]} (see the top of tools/bake/bake.js)`); }
    const CONFIG = await gameConfig(), layers = inRoot(opt('--layers') || CONFIG.world.layers), out = inRoot(opt('--out') || CONFIG.world.baked), exact = has('--exact') ? true : has('--compact') ? false : null;
    if (out === inRoot('.') || out === layers || fs.existsSync(path.join(out, 'project.json')) || fs.existsSync(path.join(out, 'index.html'))) throw new Error(`${rel(out)} is not a folder for a baked world`);
    if (has('--status')) { const S = await status(layers, out, genConfig(CONFIG), exact ?? readJson(path.join(layers, 'project.json'))?.bake?.precision === 'exact'); console.log(has('--json') ? JSON.stringify({ state: S.state, why: S.why, layers: rel(layers), out: rel(out) }) : `${rel(out)}/: ${S.state}${S.why.length ? ` – ${S.why.join('; ')}` : ''}`); process.exitCode = S.state === 'ok' ? 0 : 1; }
    else {
      const regions = many('--region').map(r => { const m = /^(\d+),(\d+)$/.exec(r || ''); if (!m) throw new Error(`--region ${r}: give it as rx,rz`); return [+m[1], +m[2]]; }), P = has('--progress');
      const R = await bake({ layers, out, regions: regions.length ? regions : null, workers: opt('--workers') ? Math.max(1, Math.min(64, +opt('--workers') | 0)) : undefined, exact, force: has('--force'), say: m => console.log(m), progress: (p, m) => { if (P) console.log(`@@ ${p} ${m}`); } });
      if (R.upToDate) console.log(`${rel(out)}/ is up to date (${R.index.regions.length} region${R.index.regions.length > 1 ? 's' : ''}, ${(R.ms / 1e3).toFixed(1)} s)`);
      else { for (const p of new Set([...R.index.layerProblems, ...R.index.roads.problems, ...R.index.problems])) console.log(`  ! ${p}`);
        console.log(`${rel(out)}/: ${R.made.length} region file${R.made.length === 1 ? '' : 's'} made, ${R.kept} unchanged${R.stale ? `, ${R.stale} left older` : ''}; ${mb(R.bytes)} (${mb(R.raw)} before compression) in ${(R.ms / 1e3).toFixed(1)} s`); }
    }
  } catch (e) { console.error(`bake: ${e.message}${process.env.DEBUG ? '\n' + e.stack : ''}`); process.exitCode = 2; }
}
