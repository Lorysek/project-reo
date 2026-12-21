// Footpaths: the roads of the layer set (vectors.json roads) planned with a slope-aware A* and cut into the terrain
// (worldgen/roads.js). The hand-built sites resolve their anchors (gates, Lhota's market and court) and keep the roads off their
// buildings and earthworks.
import { smooth } from '../utils/math.js';
import { LAY, VX, VZ, W } from './constants.js';
import { COURT_RECTS, GARDEN, GATES, HOUSES, ringInfo, toLocal } from './layout.js';
import { LAYERS, WATER, Wd } from './landform.js';
import { planRoads } from '../worldgen/roads.js';
import { LGATES, LR, lhotaInfo } from './lhotaLayout.js';
import { LCOURT_GATE, LMARKET, LRECTS, courtFenceIn } from './lhotaTown.js';

/* =====================================================================
   PATHS — planned over the terrain with a slope-aware A*: steep grades
   are forbidden, so paths wind around slopes and climb in serpentines.
   ===================================================================== */
export const PATHS = [];
// a road's anchors at the sites: 'radim', 'radim/gate-a' | 'radim/gate-b' (straight through the tower and over the causeway),
// 'lhota/gate-a' | 'lhota/gate-b' (over the moat bridge and through the tower), 'lhota/market', 'lhota/court' (the court's gate)
const inRadim = t => t === 'radim', inLhota = t => t === 'lhota/market' || t === 'lhota/court';
function resolve(tok, prevP, prevTok) {
  if (tok === 'radim') return [{ p: { x: VX, z: VZ } }];
  const g = /^(radim|lhota)\/gate-([ab])$/.exec(tok);
  if (g) { const G = (g[1] === 'radim' ? GATES : LGATES)[g[2] === 'a' ? 0 : 1], inside = g[1] === 'radim' ? inRadim(prevTok) : inLhota(prevTok);
    return inside ? [{ p: G.inner, cross: true }, { p: G.outer }] : [{ p: G.outer, cross: true }, { p: G.inner }]; }
  if (tok === 'lhota/market') return [{ p: LMARKET }];
  if (tok === 'lhota/court') return [{ p: LCOURT_GATE }];
  return null;
}
const inRect = (x, z, r, pad) => { const [lx, lz] = toLocal(x, z, r.x, r.z, r.rot); return Math.abs(lx) < r.hw + pad && Math.abs(lz) < r.hd + pad; };
function bad(x, z) {   // where the roads must not go: buildings, gardens, the ramparts, ditches and the moat (only through the gates)
  for (const h of HOUSES) { const [lx, lz] = toLocal(x, z, h.x, h.z, h.ry); if (Math.abs(lx) < h.w / 2 + 1.2 && Math.abs(lz) < h.d / 2 + 1.2) return true; }
  for (const r of COURT_RECTS) if (inRect(x, z, r, 1)) return true;
  { const [lx, lz] = toLocal(x, z, GARDEN.x, GARDEN.z, GARDEN.rot); if (Math.abs(lx) < GARDEN.w / 2 + 1 && Math.abs(lz) < GARDEN.d / 2 + 1) return true; }
  { const s = ringInfo(x, z).s; if (s > -3.4 && s < 5) return true; }
  { const s = lhotaInfo(x, z).s; if (s > LR.rampart[0] - .8 && s < LR.lip + .6) return true; }
  if (courtFenceIn(x, z, 1.2)) return true;                          // the princely court's enclosure (its street ends at the gate)
  for (const r of LRECTS) if (inRect(x, z, r, 1)) return true;
  return false;
}
function keep(x, z) {   // never flatten the ramparts, ditch or moat
  const rs = ringInfo(x, z).s, ls = lhotaInfo(x, z).s;
  return (1 - smooth(-5.5, -3.6, rs) * (1 - smooth(5, 7, rs))) * (1 - smooth(LR.rampart[0] - 2, LR.rampart[0] - .5, ls) * (1 - smooth(LR.lip, LR.lip + 2, ls)));
}
export let ROAD_REPORT = null;   // { found: river crossings a road needed and the layers do not have, problems }
export function planPaths() {
  const R = planRoads(Wd, [...LAYERS.V.mainRoads, ...LAYERS.V.roads], { cell: W.pathGridCell, halfWidth: LAY.pathHalfWidth, maxGrade: LAY.pathMaxGrade,
    gradeCost: LAY.pathGradeCost, reuse: LAY.pathReuse, water: WATER, resolve, bad, keep });
  PATHS.push(...R.paths); ROAD_REPORT = { found: R.found, problems: R.problems };
  if (R.problems.length || R.found.length) console.warn('[roads]', [...R.problems, ...R.found.map(f => `road ${f.road} crosses river ${f.river} at ${f.x.toFixed(1)}, ${f.z.toFixed(1)} without a crossing`)].join('; '));
}
