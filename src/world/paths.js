// Footpaths: the roads of the layer set (vectors.json roads) planned with a slope-aware A* and cut into the terrain
// (worldgen/roads.js). The sites (src/sites/) resolve their anchors (gates, a town's market and court) and keep the roads off
// their buildings and earthworks.
import { BAKED, WORLD } from './landform.js';
import { refreshCrossings } from './layout.js';
import { restoreRoads } from '../worldgen/baked.js';
import { roads } from '../worldgen/pipeline.js';

/* =====================================================================
   PATHS — planned over the terrain with a slope-aware A*: steep grades
   are forbidden, so paths wind around slopes and climb in serpentines.
   ===================================================================== */
export const PATHS = [];
export let ROAD_REPORT = null;   // { placed: the crossings laid where a road needed one and the layers have none, problems, stranded: the sites without an access road }
// a road's anchors at the sites: '<site>' (its centre), '<site>/gate-a' … (straight through the tower and over the causeway or
// the moat bridge, entered from the side the road comes from), '<site>/market', '<site>/court' (the court's gate)
export function planPaths() {
  if (BAKED) restoreRoads(WORLD, BAKED); else roads(WORLD);
  const R = ROAD_REPORT = { placed: WORLD.placed, problems: WORLD.roadProblems, stranded: WORLD.stranded };
  PATHS.length = 0; PATHS.push(...WORLD.paths); WORLD.paths = PATHS;
  refreshCrossings();   // with the bridges the sites and the roads have laid
  if (R.problems.length) console.warn('[roads]', R.problems.join('; '));
  if (R.placed.length) console.info('[roads]', R.placed.map(c => `${c.id}: a ${c.type} over river ${c.river.id} at ${c.cx.toFixed(1)}, ${c.cz.toFixed(1)}`).join('; '));
}
