// The landmark kinds' geometry makers (one small module per kind in this folder): kind → fn(slot) → a merged geometry in the slot's
// local frame. No world imports.
import { stoneTowerGeo } from './stoneTower.js';

export const LANDMARK_GEO = { stoneTower: stoneTowerGeo };
