// Layout geometry of the hand-built sites and the water they stand by: the river, the lake & its reed bed, the crossings (from the
// layer set, world/landform.js), the rock town, Radim (village, court, fortification ring).
import { lerp, smooth } from '../utils/math.js';
import { LAY, VIL, VX, VZ, polar } from './constants.js';
import { CROSSINGS, SITES, WATER, uplandAt } from './landform.js';
import { nearestOnLine, smoothLine, toLocal } from '../worldgen/geom.js';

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
function makeCrossing(c) {   // straight line across the river, `near` end facing the village
  let ax = c.ax, az = c.az; const hl = c.hl;
  if (Math.hypot(c.cx + ax * hl - VX, c.cz + az * hl - VZ) > Math.hypot(c.cx - ax * hl - VX, c.cz - az * hl - VZ)) { ax = -ax; az = -az; }
  return { cx: c.cx, cz: c.cz, ax, az, hl, tx: c.tx, tz: c.tz, level: c.level, depth: c.depth, near: { x: c.cx + ax * hl, z: c.cz + az * hl }, far: { x: c.cx - ax * hl, z: c.cz - az * hl } };   // (tx,tz) = downstream
}
export const BRIDGE = makeCrossing(CROSSINGS.bridge); BRIDGE.hw = 1.25;
export const FORD = makeCrossing(CROSSINGS.ford);
export const TOWN = { x: SITES.rocktown.x, z: SITES.rocktown.z, r: SITES.rocktown.params.r ?? 15 };   // the rock town (vectors.json site "rocktown")
export const inRockTown = (x, z, pad = 0) => Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.r + pad;
export const HOUSES = VIL.houses.map(H => { const p = polar(H.a, H.r); return { ...H, ...p, ry: Math.atan2(VX - p.x, VZ - p.z) }; });
export const GARDEN = (() => { const p = polar(VIL.garden.a, VIL.garden.r); return { ...p, w: VIL.garden.w, d: VIL.garden.d, rot: -VIL.garden.a * Math.PI / 180 }; })();
export const PADS = [...HOUSES.map(h => ({ x: h.x, z: h.z, hw: h.w / 2 + .6, hd: h.d / 2 + .6, rot: h.ry })), { x: GARDEN.x, z: GARDEN.z, hw: GARDEN.w / 2 + .4, hd: GARDEN.d / 2 + .4, rot: GARDEN.rot }];
// princely court: local x along the long side, local +z toward the village centre (front, porch, courtyard)
export const COURT = (() => { const K = VIL.court, p = polar(K.a, K.r), ry = Math.atan2(VX - p.x, VZ - p.z), c = Math.cos(ry), s = Math.sin(ry);
  const at = (q) => ({ ...q, ry: Math.atan2(VX - q.x, VZ - q.z) });
  return { ...K, ...p, ry, toW: (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c }), granaryP: at(polar(K.granary.a, K.granary.r)), shedP: at(polar(K.shed.a, K.shed.r)) }; })();
export const YARD0 = COURT.wid / 2 + COURT.porch, YARD1 = YARD0 + COURT.yardDepth;
export const COURT_RECTS = [   // also used as levelled pads (the court itself slightly raised) and as path-planning obstacles
  { ...COURT.toW(0, COURT.porch / 2), hw: COURT.len / 2 + .6, hd: (COURT.wid + COURT.porch) / 2 + .4, rot: COURT.ry, raise: COURT.raise },
  { ...COURT.toW(0, (YARD0 + YARD1) / 2), hw: COURT.yardHalf + .3, hd: COURT.yardDepth / 2 + .2, rot: COURT.ry },
  { x: COURT.granaryP.x, z: COURT.granaryP.z, hw: 1.7, hd: 1.7, rot: COURT.granaryP.ry },
  { x: COURT.shedP.x, z: COURT.shedP.z, hw: 2.3, hd: 1.8, rot: COURT.shedP.ry },
];
PADS.push(...COURT_RECTS);

/* ---------- village fortification ring: s = signed distance outward from the palisade line ---------- */
export const RING = VIL.ring;
export const ringRadius = a => { const c = Math.cos(a), s = Math.sin(a); return (1 / Math.hypot(c / RING.rx, s / RING.rz)) * (1 + RING.wobble * (.6 * Math.sin(3 * a + 1.3) + .4 * Math.sin(5 * a + .4))); };
export const GATES = RING.gates.map(deg => { const a = deg * Math.PI / 180, dx = Math.cos(a), dz = Math.sin(a), R = ringRadius(a), at = s => ({ x: VX + dx * (R + s), z: VZ + dz * (R + s) });
  return { a, dx, dz, R, crest: at(0), inner: at(RING.innerReach), outer: at(RING.outerReach) }; });
export function ringInfo(x, z) {   // s: outward distance from the palisade; lat: sideways distance from the nearest gate axis
  const px = x - VX, pz = z - VZ, s = Math.hypot(px, pz) - ringRadius(Math.atan2(pz, px)); let lat = 99;
  for (const g of GATES) if (px * g.dx + pz * g.dz > 0) lat = Math.min(lat, Math.abs(-px * g.dz + pz * g.dx));
  return { s, lat };
}
export function ringProfile(s) {   // rampart bank, steep inner ditch wall, rounded bottom, gentle outer side
  const Cr = RING.crest, D = RING.ditchDepth;
  if (s < -3.2) return 0; if (s < -.8) return Cr * smooth(-3.2, -.8, s); if (s < .8) return Cr;
  if (s < 2.0) return lerp(Cr, -D, smooth(.8, 2.0, s)); if (s < 2.5) return -D; if (s < 4.4) return lerp(-D, 0, smooth(2.5, 4.4, s)); return 0;
}
export function ringOffset(x, z) {   // height added to the terrain; at the gates the ditch becomes a causeway with steps up to the tower
  const { s, lat } = ringInfo(x, z); if (s < -4.5 || s > 5) return 0;
  const ring = ringProfile(s), T = RING.towerHalf, Cr = RING.crest, half = Math.abs(s) < T + .2 ? T + .1 : RING.causewayHalf, cw = 1 - smooth(half, half + .9, lat);
  if (cw <= 0) return ring;
  const cause = s < -T - 1.9 ? 0 : s < -T ? lerp(0, Cr, (s + T + 1.9) / 1.9) : s < T ? Cr : s < T + RING.steps * RING.stepRun ? lerp(Cr, 0, (s - T) / (RING.steps * RING.stepRun)) : 0;
  return lerp(ring, cause, cw);
}
