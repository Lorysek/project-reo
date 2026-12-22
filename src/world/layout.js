// Layout geometry of the water and its crossings (from the layer set, world/landform.js): the main river, the lake & its reed
// bed, every bridge and ford (worldgen/water.js crossings on a river). The settlements and the rock town are prefab sites
// (src/sites/, world/sites.js).
import { CROSSINGS, LAYERS, WATER, uplandAt } from './landform.js';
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
// a crossing as a straight line across the river; its `near` end faces the nearest settlement (vectors.json sites)
const SETTLED = LAYERS.V.sites.filter(s => s.prefab === 'village' || s.prefab === 'town');
export function makeCrossing(c) {
  let ax = c.ax, az = c.az; const hl = c.hl;
  let S = null, bd = Infinity; for (const s of SETTLED) { const d = Math.hypot(s.x - c.cx, s.z - c.cz); if (d < bd) { bd = d; S = s; } }
  if (S && Math.hypot(c.cx + ax * hl - S.x, c.cz + az * hl - S.z) > Math.hypot(c.cx - ax * hl - S.x, c.cz - az * hl - S.z)) { ax = -ax; az = -az; }
  return { id: c.id, type: c.type, cx: c.cx, cz: c.cz, ax, az, hl, tx: c.tx, tz: c.tz, level: c.level, depth: c.depth, hw: c.hw,
           near: { x: c.cx + ax * hl, z: c.cz + az * hl }, far: { x: c.cx - ax * hl, z: c.cz - az * hl } };   // (tx,tz) = downstream
}
export const CROSSING_LIST = CROSSINGS.map(makeCrossing);
export const isBridge = c => c.type === 'bridge' || c.type === 'stoneBridge';   // wooden or stone: a deck to walk on
export const BRIDGES = CROSSING_LIST.filter(isBridge), FORDS = CROSSING_LIST.filter(c => !isBridge(c));
for (const B of BRIDGES) B.hw = (B.type === 'stoneBridge' ? LAY.stoneBridge : LAY.bridge).halfWidth;
// the first ford: the water shaders' single ford uniform (shaders/shore.js, water.js)
export const FORD = FORDS[0] || null;
