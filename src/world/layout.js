// Layout geometry: river, lake & reed bed, ridge, crossings, rock town, village, court, fortification ring.
import * as THREE from 'three';
import { angDiff, clamp, lerp, smooth } from '../utils/math.js';
import { vnoise } from '../utils/noise.js';
import { HALF, LAY, NX, VIL, VX, VZ, W, polar } from './constants.js';

/* =====================================================================
   RIVER, LAKE, RIDGE, CROSSINGS (layout geometry)
   ===================================================================== */
export function smoothLine(pts, step) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0], 0, p[1])), false, 'centripetal');
  return c.getSpacedPoints(Math.max(2, Math.ceil(c.getLength() / step))).map(v => ({ x: v.x, z: v.z }));
}
export function nearestOnLine(line, x, z) {
  let best = 1e18, bx = 0, bz = 0, tx = 1, tz = 0;
  for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1], sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9;
    const t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), px = a.x + sx * t, pz = a.z + sz * t, d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; bx = px; bz = pz; const l = Math.sqrt(l2); tx = sx / l; tz = sz / l; } }
  return { x: bx, z: bz, tx, tz, d: Math.sqrt(best) };
}
export const RIVER = smoothLine(LAY.river.points.map(p => [NX(p[0]), NX(p[1])]), 1.0), RH = LAY.river.halfWidth;
export const LAKE = { x: NX(LAY.lake.x), z: NX(LAY.lake.z), r: NX(LAY.lake.r) };
export const lakeShoreR = a => LAKE.r * (1 + .15 * Math.sin(3 * a + 1) + .08 * Math.sin(5 * a + 2));
export const lakeEdgeDist = (x, z) => { const dx = x - LAKE.x, dz = z - LAKE.z; return Math.hypot(dx, dz) - lakeShoreR(Math.atan2(dz, dx)); };
export const REED = LAY.lake.reeds, REED_A = REED.angle * Math.PI / 180;
export function reedInfo(x, z) {   // reed-bed frame: m = mask along the shore, along = arc distance, din = distance into the lake, W = shelf reach (irregular)
  const a = Math.atan2(z - LAKE.z, x - LAKE.x), along = angDiff(REED_A, a) * lakeShoreR(REED_A), half = REED.length / 2;
  const W = lerp(REED.reach[0], REED.reach[1], vnoise(along * .3 + 5, 3.1)) * (1 - .35 * smooth(half - 3, half + .5, Math.abs(along)));
  return { m: 1 - smooth(half - 2.5, half + .5, Math.abs(along)), along, din: -lakeEdgeDist(x, z), W };
}
export const reedPos = (along, din) => { const a = REED_A + along / lakeShoreR(REED_A), r = lakeShoreR(a) - din; return { x: LAKE.x + Math.cos(a) * r, z: LAKE.z + Math.sin(a) * r }; };
export function ridgeAt(x) {   // ridge boundary line and how wide (gentle) or narrow (cliff) its slope is
  const R = LAY.ridge, u = x / HALF;
  const zr = NX(R.z + R.wave * Math.sin(u * R.waveFreq + 1));
  const gentle = smooth(-.35, .35, Math.sin(u * R.gentleFreq + R.gentlePhase));
  return { zr, w: lerp(R.cliffWidth, R.slopeWidth, gentle) };
}
export const uplandAt = (x, z) => { const r = ridgeAt(x); return smooth(0, r.w, r.zr - z); };   // 0 lowland … 1 on top of the ridge
export function makeCrossing(hint, extra) {   // straight line across the river, `near` end facing the village
  const n = nearestOnLine(RIVER, NX(hint[0]), NX(hint[1])); let ax = -n.tz, az = n.tx; const hl = RH + extra;
  if (Math.hypot(n.x + ax * hl - VX, n.z + az * hl - VZ) > Math.hypot(n.x - ax * hl - VX, n.z - az * hl - VZ)) { ax = -ax; az = -az; }
  return { cx: n.x, cz: n.z, ax, az, hl, tx: n.tx, tz: n.tz, near: { x: n.x + ax * hl, z: n.z + az * hl }, far: { x: n.x - ax * hl, z: n.z - az * hl } };   // (tx,tz) = downstream
}
export const BRIDGE = makeCrossing(LAY.bridgeHint, 3.6); BRIDGE.hw = 1.25;
export const FORD = makeCrossing(LAY.fordHint, LAY.ford.widen + 3.5);
export const TOWN = { x: NX(LAY.rockTown.x), z: NX(LAY.rockTown.z), r: NX(LAY.rockTown.r) };
export const inRockTown = (x, z, pad = 0) => Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.r + pad;
export const HOUSES = VIL.houses.map(H => { const p = polar(H.a, H.r); return { ...H, ...p, ry: Math.atan2(VX - p.x, VZ - p.z) }; });
export const GARDEN = (() => { const p = polar(VIL.garden.a, VIL.garden.r); return { ...p, w: VIL.garden.w, d: VIL.garden.d, rot: -VIL.garden.a * Math.PI / 180 }; })();
export const toLocal = (x, z, cx, cz, rot) => { const dx = x - cx, dz = z - cz, c = Math.cos(rot), s = Math.sin(rot); return [dx * c - dz * s, dx * s + dz * c]; };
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
