// Footpaths: the roads of the layer set (vectors.json roads) planned with a slope-aware A* and cut into the terrain
// (worldgen/roads.js). The sites (src/sites/) resolve their anchors (gates, a town's market and court) and keep the roads off
// their buildings and earthworks.
import { LAY, W } from './constants.js';
import { LAYERS, WATER, Wd } from './landform.js';
import { planRoads } from '../worldgen/roads.js';
import { SITES } from './sites.js';

/* =====================================================================
   PATHS — planned over the terrain with a slope-aware A*: steep grades
   are forbidden, so paths wind around slopes and climb in serpentines.
   ===================================================================== */
export const PATHS = [];
export let ROAD_REPORT = null;   // { found: river crossings a road needed and the layers do not have, problems }
// a road's anchors at the sites: '<site>' (its centre), '<site>/gate-a' … (straight through the tower and over the causeway or
// the moat bridge, entered from the side the road comes from), '<site>/market', '<site>/court' (the court's gate)
export function planPaths() {
  const R = planRoads(Wd, [...LAYERS.V.mainRoads, ...LAYERS.V.roads], { cell: W.pathGridCell, halfWidth: LAY.pathHalfWidth, maxGrade: LAY.pathMaxGrade,
    gradeCost: LAY.pathGradeCost, reuse: LAY.pathReuse, water: WATER, resolve: (tok, prevP, prevTok, nextTok) => SITES.anchor(tok, prevTok, prevP, nextTok), bad: SITES.roadBad, keep: SITES.roadKeep });
  PATHS.push(...R.paths); ROAD_REPORT = { found: R.found, problems: R.problems };
  if (R.problems.length || R.found.length) console.warn('[roads]', [...R.problems, ...R.found.map(f => `road ${f.road} crosses river ${f.river} at ${f.x.toFixed(1)}, ${f.z.toFixed(1)} without a crossing`)].join('; '));
}
