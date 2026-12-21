// The landmark kinds' geometry makers (one small module per kind in this folder): kind → fn(slot) → a merged geometry in the slot's
// local frame. No world imports: the game (landmarks/index.js) and tools/sites.html use the same.
import { stoneTowerGeo } from './stoneTower.js';

export const LANDMARK_GEO = { stoneTower: stoneTowerGeo };
