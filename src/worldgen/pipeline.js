// The generation passes of a whole world in their one order (ARCHITECTURE-WORLD.md §2.2), pure: the baker (tools/bake/) runs them, alone or with
// its workers, and gets the same world the game generates at boot (src/main.js runs the same passes between its builders).
// createWorld() makes the state `W` both sides of the baker share: its arrays live in memory the workers see (alloc), the rest is made again in every
// worker from the same inputs. A pass that goes row by row takes the rows to do; a placement pass takes its chunks.
//   elevation → sites planned on it → stamps, pads → roads and crossings → forest → shores → colours → rock faces → rock towns → grey rocks and the
//   faces' details → the sites' marks → fords, reeds → trees, bushes → the walk grid's rules → barriers → room for mounts → spawn points
// quantize: null (exact: the numbers as generated) or chunkFormat.js snap(): a field is rounded to what its file stores as soon as it is final, so
// every later pass works on the very numbers the game will load.
import { makeNoise } from './noise.js';
import { applyStamps, computeElevation, flattenPads, makeGuide } from './elevation.js';
import { buildWaterBodies } from './water.js';
import { createWorldData } from './world.js';
import { addCrossings, bridgeAtIn, crossingLists, fordAtIn } from './crossings.js';
import { planRoads, roadOpts } from './roads.js';
import { computeShore, makeBankEdge } from './shore.js';
import { computeTerrainColors } from './colors.js';
import { createRockFaces } from './rockFaces.js';
import { PASSES, computeForest, createPlacement } from './placement.js';
import { createNav, finalizeNav, markFordStones, roomyCells } from './nav.js';
import { applyBarriers } from './navRules.js';
import { zoneSpawns } from './spawnZones.js';
import { markReeds, reedClumps } from './reeds.js';
import { streamOf } from './rng.js';
import { dataReserve, genParams, maxWalk, palette, siteParams } from './params.js';
import { SETTLEMENT_PREFABS, accessRoads, planSites } from '../sites/index.js';
import { makeProbe } from '../sites/probe.js';
import { markHitching, markSite } from '../sites/marks.js';
import { markRocktown, rocktownLayout } from '../sites/rocktownLayout.js';
import { fordStones } from '../sites/fordStones.js';
import { resolveSettlements } from '../sites/settlements.js';

// L: the layer set; cfg: params.js genConfig(); alloc(type, n): the arrays' memory; fresh: false in a worker (the arrays are the main thread's, in use)
export function createWorld({ L, cfg, alloc, fresh = true, quantize = null }) {
  const GEN = genParams(cfg, L.project), noise = makeNoise(cfg.seed), C = palette(cfg.colors), TER = cfg.terrain;
  const { guide, up } = makeGuide(L, GEN), water = buildWaterBodies(L, GEN, noise, guide);
  const Wd = createWorldData({ size: L.size, origin: L.origin, cell: cfg.world.terrainCell, refine: TER.shore.refine, shoreRes: TER.shore.res, alloc, fresh });
  const nav = createNav(Wd, { cell: cfg.world.gridCell, alloc }), roomy = (alloc || ((T, n) => new T(n)))(Uint8Array, nav.nx * nav.nz);
  const W = { L, cfg, seed: cfg.seed, GEN, noise, C, guide, up, water, Wd, nav, roomy, quantize, ground: null, sites: null, probe: null, X: null, paths: [], placed: [], roadProblems: [], stranded: [], instances: [], spawns: [], problems: [] };
  Wd.hooks.siteWater = (x, z) => W.sites ? W.sites.water(x, z) : null;
  // made on first use: the test ground (tools/siteWorld.js) puts another seed and other sites into the state before
  let rock = null; Object.defineProperties(W, { rock: { get: () => rock ??= createRockFaces(Wd, L, cfg.layout.rockFaces, noise, C, W.seed, { earthworks: (x, z) => W.sites.earthworks(x, z) }) },
    settled: { get: () => L.V.sites.filter(s => SETTLEMENT_PREFABS.includes(s.prefab)) } });
  W.bankEdge = makeBankEdge(Wd, TER.shore);
  W.placement = createPlacement(Wd, placementCtx(W, nav));
  W.crossingAt = (x, z) => bridgeAtIn(W.X.bridges, x, z) ? 1 : fordAtIn(W.X.fords, x, z, W.X.zone) ? 2 : 0;   // 1 a bridge's deck, 2 a ford
  W.G = { heightAt: Wd.heightAt, waterLevelAt: Wd.waterLevelAt, pathMaskAt: Wd.pathMaskAt };
  return W;
}
// what the placement passes ask about the world (the sites' and the bridges' hooks are read when a pass runs)
export function placementCtx(W, nav) {
  const S = k => (x, z) => W.sites[k](x, z);
  return { get seed() { return W.seed; }, get rock() { return W.rock; }, L: W.L, D: W.cfg.worldgen, up: W.up, water: W.water, bankEdge: W.bankEdge, flowerColors: W.C.flowers.length, nav,
    hooks: { exclude: S('exclude'), treeOut: S('treeOut'), bushOut: S('bushOut'), onBridge: (x, z) => bridgeAtIn(W.X.bridges, x, z) !== null } };
}
const snap = (W, ...names) => { if (W.quantize) for (const n of names) W.quantize(W.Wd, n); };

/* ---------- the ground, the sites, the roads (one after the other) ---------- */
export function elevation(W) { computeElevation(W.Wd, W.L, W.GEN, W.noise, W.water, W.guide); snap(W, 'TH', 'WLV'); }
// every site planned on the ground as the layers made it (in a baked world, whose heights are stamped already, the kept part of it: W.ground); touch: Uint8Array of the probe's tiles the plans read (sites/probe.js), for the game's own planning
export function plan(W, touch = null) {
  W.probe = makeProbe(W.Wd, W.water, touch, W.ground);
  return W.sites = planSites({ L: W.L, probe: W.probe, noise: W.noise, seed: W.seed, K: siteParams(W.cfg), water: W.water, reserve: dataReserve(W.cfg, W.L) });
}
export const planCrossings = W => addCrossings(W.water, W.sites.crossings);   // the bridges of gates that face a river
export function stamp(W) { planCrossings(W); applyStamps(W.Wd, W.water, W.sites.stamps, W.GEN.maxHeight); flattenPads(W.Wd, W.sites.pads, W.cfg.sites.pads, W.sites.ramps); }
export function roads(W) {
  const S = W.sites, R = planRoads(W.Wd, accessRoads(W.L), { ...roadOpts(W.cfg), water: W.water, ford: W.GEN.ford, settlements: W.settled, resolve: (tok, prevP, prevTok, nextTok) => S.anchor(tok, prevTok, prevP, nextTok), bad: S.roadBad, keep: S.roadKeep });
  Object.assign(W, { paths: R.paths, placed: R.placed, roadProblems: R.problems, stranded: R.stranded }); listCrossings(W);
  if (W.quantize) W.paths = W.paths.map(p => ({ ...p, pts: p.pts.map(q => ({ ...q, x: Math.round(q.x * 1e3) / 1e3, z: Math.round(q.z * 1e3) / 1e3 })) }));   // (new points: a gate's belong to its site's plan)
  snap(W, 'TH', 'TPM', 'WLV', 'TRD');
}
export function listCrossings(W) { W.X = crossingLists(W.water.crossings, W.settled, W.cfg.layout); }

/* ---------- the fields ---------- */
export const forest = (W, rows) => computeForest(W.Wd, W.L, { lakes: W.water.lakes, forest: W.sites.forest }, rows);
export function shore(W) { computeShore(W.Wd, W.cfg.terrain.shore, W.water.lakes.flatMap(l => l.reeds)); snap(W, 'FH', 'SDF', 'SREED'); }
export const colours = (W, rows) => computeTerrainColors(W.Wd, W.L, W.GEN, W.noise, W.C, W.water, { paintSite: (c, x, z) => W.sites.paintSite(c, x, z, W.C, W.noise), earthworks: (c, x, z) => W.sites.paintEarthworks(c, x, z, W.C) }, rows);
export const rockWeights = (W, rows) => W.rock.weights(rows);
export function rockCells(W) { W.rock.cells(); snap(W, 'WV'); }

/* ---------- the objects and their marks ---------- */
const drawsOf = (W, ...keys) => streamOf(W.seed, 'site', ...keys);
export function rocktowns(W) {
  for (const P of W.sites.sites) if (P.prefab === 'rocktown') { P.layout = rocktownLayout(P, W.cfg.layout.rockTown, W.G, drawsOf(W, P.id)); markRocktown(W.nav, P.layout, W.cfg.layout.rockTown); } }
export function siteMarks(W) {
  const env = { heightAt: W.Wd.heightAt, firePits: resolveSettlements(W.sites, W.cfg.settlements).map(d => ({ site: d.id, ...d.firePit })) };
  for (const P of W.sites.sites) markSite(W.nav, P, env);
}
export const fords = W => { for (const F of W.X.fords) F.stones = fordStones(F, W.cfg.layout.ford, W.G, drawsOf(W, F.id)); };
export function reeds(W) {
  const bed = W.water.lakes[0]?.reeds[0]; if (!bed) return;   // (the first lake's first bed: world/reeds.js builds that one)
  markReeds(W.nav, reedClumps(bed, W.cfg.layout.lake.reeds, W.G, W.noise, drawsOf(W, 'reeds'), true)); }
export const hitchVillage = S => S.sites.find(P => P.prefab === 'village' && P.hitch) || null;
// The hitching post stands in the walk grid but keeps no cell from the plants: the game builds it when they stand.
export function hitching(W) { const V = hitchVillage(W.sites); if (!V) return; const occ = W.nav.occupied.slice(); markHitching(W.nav, V, W.cfg.hitching); W.nav.occupied.set(occ); }

/* ---------- the walk grid ---------- */
export const walkRules = (W, rows) => finalizeNav(W.nav, { sites: W.sites, X: W.X, maxWalk: maxWalk(W.cfg) }, rows);
export function walkMarks(W) { markFordStones(W.nav, W.X, W.cfg.layout.ford.bigStone); hitching(W); W.problems.push(...applyBarriers(W)); }
export const mountRoom = (W, rows) => roomyCells(W.nav, { sites: W.sites, X: W.X, paths: W.paths, pathHalf: W.cfg.layout.pathHalfWidth }, W.roomy, rows);
export function spawnPoints(W) { const R = zoneSpawns(W); W.spawns = R.spawns; W.problems.push(...R.problems); }

/* ---------- all of it ---------- */
export const GROUPS = ['rocks', 'faces', 'plants'];   // the baked placement groups, in order (the scatter is drawn by the game)
export const PASS_LIST = GROUPS.flatMap(g => PASSES[g]);
// Everything after the roads in one thread, or with the baker's pool: par.rows(name, n) runs a row pass over n rows (→ a promise), par.place(pass) a
// placement pass over all chunks (→ its { recs: [per chunk], marks })
export async function finishWorld(W, par, say = () => {}) {
  const { Wd } = W, T = async (name, fn) => { const t = performance.now(); await fn(); say(name, performance.now() - t); };
  await T('forest', async () => { await par.rows('forest', Wd.VNZ); snap(W, 'TFM'); });
  await T('shores, colours', async () => { const p = [par.rows('colours', Wd.VNZ), par.rows('rockWeights', Wd.VNZ)]; shore(W); await Promise.all(p); snap(W, 'VCOL'); });
  await T('rock faces', async () => { rockCells(W); W.rock.setupFeatures(); await par.ready('features'); });
  const place = async g => { for (const p of PASSES[g]) { const { recs, marks } = await par.place(p); W.placement.applyMarks(marks); W.instances.push({ pass: p, recs }); } };
  await T('rocks', async () => { rocktowns(W); await place('rocks'); await place('faces'); });
  await T('sites, fords, reeds', async () => { siteMarks(W); fords(W); reeds(W); await par.ready('fords'); });
  await T('trees, bushes', () => place('plants'));
  await T('walk grid', async () => { await par.rows('walkRules', W.nav.nz); walkMarks(W); await par.rows('mountRoom', W.nav.nz); });
  await T('spawn points', async () => spawnPoints(W));
}
export const ROW_PASSES = { forest, colours, rockWeights, walkRules, mountRoom };
// one thread
export const inline = W => ({
  rows: async (name, n) => ROW_PASSES[name](W, [0, n]), ready: async () => {},
  place: async pass => { const recs = [], marks = []; for (const C of W.placement.chunks) { const r = W.placement.runPass(pass, [C]); recs.push(r.recs); marks.push(...r.marks); } return { recs, marks }; },
});
export async function generate(W, { par = inline(W), touch = null, say } = {}) {
  const t0 = performance.now(); elevation(W); plan(W, touch); stamp(W); roads(W); say?.('elevation, sites, roads', performance.now() - t0);
  await finishWorld(W, par, say); return W;
}
