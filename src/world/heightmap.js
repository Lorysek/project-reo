// Heightmap: loaded (world/landform.js) or generated from the layer set by worldgen/elevation.js (guide height + relief noise, rivers, fords, the lake), then
// the sites (src/sites/, world/sites.js): planned on the probe of that ground, their stamps (terraces, a town's plateau and
// earthworks, a village's rampart and ditch) and the levelled pads under their buildings. The arrays live in the world-data
// object Wd (world/landform.js); this module re-exports them under the names the world modules have always used.
import { BAKED, WORLD, Wd } from './landform.js';
import { elevation, stamp } from '../worldgen/pipeline.js';
import { planHash } from '../worldgen/baked.js';
import { planWorldSites } from './sites.js';

/* =====================================================================
   HEIGHTMAP — the world's 1-unit vertex grid (TN × TN cells, TV × TV vertices, origin −HALF), refined shore cells
   (SR × SR sub-quads per cell, heights in FH) and the per-vertex masks: path TPM, river distance TRD / position TRS, forest TFM
   ===================================================================== */
export const TN = Wd.NX, TV = Wd.VNX, TC = Wd.cell, SR = Wd.SR, FN = Wd.FNX, FV = Wd.FVX, FC = Wd.FC;
export const { TH, TPM, TRD, TRS, TFM, FH, shoreCell } = Wd;
export const vx = Wd.vx;
export const { coarseHeightAt, heightAt, sampleV, slopeAt, pathMaskAt, riverDistAt, forestAt, rasterLine } = Wd;

export function buildHeightmap() {
  if (BAKED) { planWorldSites(); if (planHash(WORLD.sites) !== BAKED.plan) console.error('[sites] this browser plans the sites otherwise than the baker did: buildings may stand beside their pads'); return; }   // the ground is there; the plans are made again on what the baker planned on
  elevation(WORLD);
  planWorldSites();   // the sites plan on the ground as the layers made it
  stamp(WORLD);       // the bridges of gates that face a river, terraces, plateaus, earthworks; a level pad under each building and garden, lanes eased over them
}
