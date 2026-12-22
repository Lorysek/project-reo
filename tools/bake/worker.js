// One worker thread of the baker (pool.js): the world state of worldgen/pipeline.js over the main thread's shared arrays, its sites planned here again (plans are
// functions and cannot be sent), then the jobs: a part of a row pass, a placement pass over some chunks, a region's file.
import { parentPort, workerData } from 'node:worker_threads';
import { makeLayerSet } from '../../src/worldgen/layers.js';
import { ROW_PASSES, createWorld, plan } from '../../src/worldgen/pipeline.js';
import { setRoads } from '../../src/worldgen/baked.js';
import { deflate, pngDeflate } from './node.js';
import { packRegionFile, regionKey, regionPreview } from './regions.js';

const { project, vectors, rasters, cfg, arrays, exact } = workerData;
let next = 0; const alloc = () => arrays[next++];
const W = createWorld({ L: makeLayerSet(project, vectors, rasters), cfg, alloc, fresh: false });
const JOBS = {
  sites: () => { W.ground = { H: arrays.at(-2), WL: arrays.at(-1) }; plan(W); },   // once the elevation is made: main keeps the ground of before the stamps in the last two arrays
  roads: R => setRoads(W, R),
  features: () => W.rock.setupFeatures(),
  rows: ({ name, rows }) => ROW_PASSES[name](W, rows) && null,
  place: ({ pass, from, to }) => { const recs = [], marks = []; for (const C of W.placement.chunks.slice(from, to)) { const r = W.placement.runPass(pass, [C]); recs.push(r.recs); marks.push(...r.marks); } return { recs, marks }; },
  // → { key } alone when the key is the one of before (known), else also { bytes, raw, preview }
  region: async ({ rx, rz, extra, base, known }) => { const key = regionKey(W, rx, rz, extra, base); if (key === known) return { key }; const F = packRegionFile(W, rx, rz, extra, exact, deflate); return { key, ...F, preview: await regionPreview(W, rx, rz, pngDeflate) }; },
};
parentPort.on('message', async ({ id, type, args }) => { try { parentPort.postMessage({ id, result: await JOBS[type](args) }); } catch (e) { parentPort.postMessage({ id, error: `${type}: ${e.stack || e}` }); } });
parentPort.postMessage({ up: true });
