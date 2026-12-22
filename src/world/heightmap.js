// Heightmap: generated from the layer set by worldgen/elevation.js (guide height + relief noise, rivers, fords, the lake), then
// the sites (src/sites/, world/sites.js): planned on the probe of that ground, their stamps (terraces, a town's plateau and
// earthworks, a village's rampart and ditch) and the levelled pads under their buildings. The arrays live in the world-data
// object Wd (world/landform.js); this module re-exports them under the names the world modules have always used.
import { CONFIG } from '../config.js';
import { GEN, LAYERS, WATER, Wd, guide } from './landform.js';
import { NOISE } from '../utils/noise.js';
import { applyStamps, computeElevation, flattenPads } from '../worldgen/elevation.js';
import { planWorldSites } from './sites.js';
import { addCrossings } from '../worldgen/crossings.js';

/* =====================================================================
   HEIGHTMAP — the world's 1-unit vertex grid (TN × TN cells, TV × TV vertices, origin −HALF), refined shore cells
   (SR × SR sub-quads per cell, heights in FH) and the per-vertex masks: path TPM, river distance TRD / position TRS, forest TFM
   ===================================================================== */
export const TN = Wd.NX, TV = Wd.VNX, TC = Wd.cell, SR = Wd.SR, FN = Wd.FNX, FV = Wd.FVX, FC = Wd.FC;
export const { TH, TPM, TRD, TRS, TFM, FH, shoreCell } = Wd;
export const vx = Wd.vx;
export const { coarseHeightAt, heightAt, sampleV, slopeAt, pathMaskAt, riverDistAt, forestAt, rasterLine } = Wd;

export function buildHeightmap() {
  computeElevation(Wd, LAYERS, GEN, NOISE, WATER, guide);
  const S = planWorldSites();                         // the sites plan on the ground as the layers made it
  addCrossings(WATER, S.crossings);                   // the bridges of gates that face a river (world/paths.js planPaths puts them into the crossing lists)
  applyStamps(Wd, WATER, S.stamps, GEN.maxHeight);    // terraces, plateaus, earthworks
  flattenPads(Wd, S.pads, CONFIG.sites.pads, S.ramps); // a level pad under each building and garden, soft banks round it, lanes eased over them
}
