// The water surface: one height per point (ARCHITECTURE-WORLD.md §2.5). Every comparison with "the water level" asks
// waterLevelAt(x, z) at the place it is about. The lakes' and rivers' levels come from the layer set (worldgen/water.js: a lake's
// level, a river's level falling toward its mouth), stored per vertex in Wd.WLV while the elevation is generated; a site's own
// water (Lhota's moat) comes in through Wd.hooks.siteWater.
// Read through the facade (world/worldData.js); the generation passes below it import this module directly.
import { W } from './constants.js';
import { Wd } from './landform.js';
import { moatLevelAt } from './lhotaLayout.js';

// The level of the main water body (index.json `waterBase` in the baked world): only for what has no position, the water
// shaders' constants. Everything with a position asks waterLevelAt.
export const WATER_BASE = W.waterLevel;
Wd.hooks.siteWater = moatLevelAt;

// The water surface at (x, z): the water of a site where there is one (Lhota's moat), else the lakes' and rivers'.
export const waterLevelAt = Wd.waterLevelAt;
// The level of the lakes and rivers at (x, z), without the water a site makes and draws itself (Lhota's moat): what the water
// planes (world/water.js) draw.
export const waterBodyLevelAt = Wd.waterBodyLevelAt;
