// Heightmap: generated from the layer set by worldgen/elevation.js (guide height + relief noise, rivers, fords, the lake), then
// the hand-built sites' stamps (Lhota's hill, Radim's terrace and ring) and the levelled pads. The arrays live in the world-data
// object Wd (world/landform.js); this module re-exports them under the names the world modules have always used.
import { lerp, smooth } from '../utils/math.js';
import { NOISE } from '../utils/noise.js';
import { TER, VIL, VX, VZ } from './constants.js';
import { GEN, LAYERS, WATER, Wd, guide } from './landform.js';
import { computeElevation, flattenPads } from '../worldgen/elevation.js';
import { PADS, ringOffset } from './layout.js';
import { lhotaTerrain } from './lhotaLayout.js';
import { LPADS } from './lhotaTown.js';

/* =====================================================================
   HEIGHTMAP — the world's 1-unit vertex grid (TN × TN cells, TV × TV vertices, origin −HALF), refined shore cells
   (SR × SR sub-quads per cell, heights in FH) and the per-vertex masks: path TPM, river distance TRD / position TRS, forest TFM
   ===================================================================== */
export const TN = Wd.NX, TV = Wd.VNX, TC = Wd.cell, SR = Wd.SR, FN = Wd.FNX, FV = Wd.FVX, FC = Wd.FC;
export const { TH, TPM, TRD, TRS, TFM, FH, shoreCell } = Wd;
export const vx = Wd.vx;
export const { coarseHeightAt, heightAt, sampleV, slopeAt, pathMaskAt, riverDistAt, forestAt, rasterLine } = Wd;

// the hand-built sites shape the generated terrain (step 4 turns them into prefab stamps)
const lhotaStamp = (h, x, z, rd, ld) => lhotaTerrain(h, x, z, rd, ld);                                  // Lhota's hill: plateau, rampart, moat, flanks
const radimStamp = (h, x, z) => { const dv = Math.hypot(x - VX, z - VZ), th = VIL.terrace - (z - VZ) * VIL.tilt;   // village terrace, tilted toward the river
  return lerp(th, h, smooth(VIL.r, VIL.r + TER.terraceBlend, dv)) + ringOffset(x, z); };                // + the rampart and ditch dug into it
export function buildHeightmap() {
  computeElevation(Wd, LAYERS, GEN, NOISE, WATER, guide, [lhotaStamp, radimStamp]);
  flattenPads(Wd, [...PADS, ...LPADS]);   // flatten exactly under each house and garden (Radim's and Lhota's)
}
