// The world-data facade (ARCHITECTURE-WORLD.md §4.1, migration step 1; DESIGN.md §2.2): the one place everything outside world
// generation reads the world from. Gameplay, entities, the hero, input, the camera, the map, the debug tools and the builders of
// villages, rocks, reeds and the ford ask these functions and never touch the world's arrays (TH, FH, VCOL, the walk grid …).
// Today they read the arrays the generation passes fill at boot (world/heightmap.js, shoreline.js, terrain.js, rockFaces.js,
// nav/grid.js). With streaming (step 6) the same functions read the resident chunks (stream/chunkStore.js) and fall back to the
// coarse height grid outside them, so none of their callers change again.
// Below the facade (they own the arrays and import each other directly): world/heightmap.js, shoreline.js, terrain.js,
// rockFaces.js, paths.js, vegetation.js (the forest mask), water.js, waterLevel.js, layout.js, lhotaLayout.js, nav/grid.js,
// nav/ground.js.
import { HALF, TER, W } from './constants.js';
import { TC, TH, heightAt, sampleV } from './heightmap.js';
import { WV } from './rockFaces.js';
import { GN, blocked, cellOf, inGrid } from '../nav/grid.js';
import { waterLevelAt } from './waterLevel.js';

/* ---------- extent ---------- */
export const WORLD_SIZE = W.size, WORLD_HALF = HALF, TERRAIN_CELL = TC, MAX_HEIGHT = TER.maxHeight;   // today centred: x, z ∈ [−HALF, HALF]

/* ---------- terrain ---------- */
// heightAt: the exact height of the faceted surface, refined shore cells included (what is drawn).
// coarseHeightAt: the same without the refined shore cells. slopeAt: rise per unit over ±0.5.
export { heightAt, coarseHeightAt, slopeAt } from './heightmap.js';
export const smoothHeightAt = (x, z) => sampleV(TH, x, z);   // bilinear over the 1-unit vertex heights (the map's hillshade)
// groundY: what the feet stand on, the terrain or a bridge deck (the river bridge, Lhota's moat bridges); the ford's wading zone; the bridge
export { groundY, inFordZone, onBridge } from '../nav/ground.js';

/* ---------- water ---------- */
// waterLevelAt: the water surface at (x, z) (the lake's / river's level, Lhota's moat inside its banks); depth > 0 = under water.
// waterBodyLevelAt: the lakes' and rivers' level only (without site water such as the moat). WATER_BASE: the main lake's level.
export { WATER_BASE, waterBodyLevelAt, waterLevelAt } from './waterLevel.js';
export const waterDepthAt = (x, z) => waterLevelAt(x, z) - heightAt(x, z);
export { sampleSDF as shoreDistAt } from './shoreline.js';   // signed distance to the shoreline (+ on land), 0.5-unit field

/* ---------- surface masks and colours ---------- */
export { forestAt, pathMaskAt, riverDistAt } from './heightmap.js';   // forest density 0…1, path mask 0…1, distance to the river line
export { vcolAt } from './terrain.js';                                 // the terrain's linear vertex colour, bilinear → out[0..2]
export const rockFaceAt = (x, z) => sampleV(WV, x, z);                 // rock-face weight 0…1 (where the cliffs are drawn as rock)
export { uplandAt } from './landform.js';                              // 0 lowland … 1 upland (the guide height of the layer set)

/* ---------- walkability (static: water, slopes, walls, trunks, rocks) ---------- */
export const isBlocked = (x, z) => { const i = cellOf(x), j = cellOf(z); return !inGrid(i, j) || blocked[j * GN + i] === 1; };
