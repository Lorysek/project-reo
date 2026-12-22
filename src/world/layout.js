// Layout geometry of the water and its crossings (from the layer set, world/landform.js): the main river, the lake & its reed
// bed, every bridge and ford (worldgen/water.js crossings on a river). The settlements and the rock town are prefab sites
// (src/sites/, world/sites.js).
import { CROSSINGS, WATER, WORLD, uplandAt } from './landform.js';
import { listCrossings } from '../worldgen/pipeline.js';
import { isBridge } from '../worldgen/crossings.js';
import { nearestOnLine, smoothLine, toLocal } from '../worldgen/geom.js';
import { LAY } from './constants.js';

/* =====================================================================
   RIVER, LAKE, CROSSINGS (from the layer set: worldgen/water.js)
   ===================================================================== */
export { nearestOnLine, smoothLine, toLocal, uplandAt };   // uplandAt: 0 lowland … 1 upland (the guide height)
const RIV = WATER.rivers[0];
export const RIVER = RIV ? RIV.line : [], RH = RIV ? RIV.line[0].w / 2 : 3;   // the main river's centre line and half-width
const LK = WATER.lakes[0];
export const lakeEdgeDist = LK ? LK.edgeDist : () => 999;                      // + outside the lake, − inside
export const LAKE = LK ? { x: LK.poly.cx, z: LK.poly.cz, r: LK.poly.length / (2 * Math.PI), level: LK.level } : { x: 0, z: 0, r: 0, level: 0 };   // centre, mean radius
// the lake's reed bed (its shelf and the reeds stand on it): info(x, z) → { m, along, din, W }, pos(along, din) → { x, z }
const BED = LK?.reeds[0];
export const REED = LAY.lake.reeds;
export const reedInfo = BED ? BED.info : () => ({ m: 0, along: 99, din: 0, W: 0 });
export const reedPos = BED ? BED.pos : () => ({ x: 0, z: 0 });
export { isBridge };   // wooden or stone: a deck to walk on
export const CROSSING_LIST = [], BRIDGES = [], FORDS = [];
// the first ford (the debug views)
export let FORD = null;
// the lists from the world's crossings: at import those of the layer set; again when the sites and the roads have laid theirs (world/heightmap.js, world/paths.js)
export function refreshCrossings() {
  const put = (to, list) => { to.length = 0; to.push(...list); };
  listCrossings(WORLD); const X = WORLD.X;   // each a straight line across the river, its `near` end facing the nearest settlement (worldgen/crossings.js makeCrossing)
  put(CROSSINGS, WATER.crossings.filter(c => c.river)); put(CROSSING_LIST, X.list); put(BRIDGES, X.bridges); put(FORDS, X.fords);
  FORD = FORDS[0] || null;
}
refreshCrossings();
