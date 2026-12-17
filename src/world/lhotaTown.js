// Lhota's town plan (no meshes, no rand), from CONFIG.layout.lhota.town: houses, workshops, storage pits, woodpiles, gardens,
// the market (stalls, well), the princely court with its own enclosure, the cart outside a gate. Positions are [dx, dz] from
// Lhota's centre; doors face the market unless `face` says otherwise. LPADS are levelled under the buildings (heightmap),
// LRECTS keep the planned streets clear (paths.js).
import { LGATES, LH, LX, LZ, facing, toLocal } from './lhotaLayout.js';

const T = LH.town, at = ([dx, dz]) => ({ x: LX + dx, z: LZ + dz });
export const LMARKET = at(T.market.at);
const faceOf = (p, f) => facing(p, f ? at(f) : LMARKET);
const place = (o, i, seed) => { const p = at(o.at); return { ...o, ...p, ry: faceOf(p, o.face), a: seed + i * 37 }; };
export const LHOUSES = T.houses.map((H, i) => place(H, i, 11));
export const LWORKSHOPS = T.workshops.map((W, i) => place(W, i, 5));
export const LSTALLS = T.market.stalls.map(S => { const p = at([T.market.at[0] + S.at[0], T.market.at[1] + S.at[1]]); return { ...S, ...p, ry: facing(p, LMARKET) }; });
export const LWELL = at([T.market.at[0] + T.market.well[0], T.market.at[1] + T.market.well[1]]);
export const LPITS = T.pits.map(at), LWOODPILES = T.woodpiles.map(q => { const p = at(q); return { ...p, ry: facing(p, LMARKET) + Math.PI / 2 }; });
export const LGARDENS = T.gardens.map(G => { const p = at(G.at); return { ...G, ...p, rot: faceOf(p) }; });

// princely court: the same descriptor as Radim's COURT (layout.js): local x along the long side, local +z toward the front
export const LCOURT = (() => { const K = T.court, p = at(K.at), ry = faceOf(p, K.face), c = Math.cos(ry), s = Math.sin(ry);
  const toW = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c }), centre = toW(0, 0);
  const sub = ([lx, lz]) => { const q = toW(lx, lz); return { ...q, ry: facing(q, centre) }; };
  const yard0 = K.wid / 2 + K.porch;
  return { ...K, ...p, ry, toW, yard1: yard0 + K.yardDepth, granaryP: sub(K.granary), shedP: sub(K.stable) }; })();
const LY0 = LCOURT.wid / 2 + LCOURT.porch;
export const LCOURT_RECTS = [
  { ...LCOURT.toW(0, LCOURT.porch / 2), hw: LCOURT.len / 2 + .6, hd: (LCOURT.wid + LCOURT.porch) / 2 + .4, rot: LCOURT.ry, raise: LCOURT.raise },
  { ...LCOURT.toW(0, (LY0 + LCOURT.yard1) / 2), hw: LCOURT.yardHalf + .3, hd: LCOURT.yardDepth / 2 + .2, rot: LCOURT.ry },
  { x: LCOURT.granaryP.x, z: LCOURT.granaryP.z, hw: 1.7, hd: 1.7, rot: LCOURT.granaryP.ry },
  { x: LCOURT.shedP.x, z: LCOURT.shedP.z, hw: 2.3, hd: 1.8, rot: LCOURT.shedP.ry },
];
// the court's enclosure (inner palisade): an ellipse in court-local coordinates, one gate on the front axis
const F = T.court.fence;
export const courtFenceAt = t => LCOURT.toW(Math.cos(t) * F.rx, F.cz + Math.sin(t) * F.rz);   // t = angle in court-local x/z
export const courtFenceIn = (x, z, pad = 0) => { const c = Math.cos(LCOURT.ry), s = Math.sin(LCOURT.ry), dx = x - LCOURT.x, dz = z - LCOURT.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c; return (lx / (F.rx + pad)) ** 2 + ((lz - F.cz) / (F.rz + pad)) ** 2 < 1; };
export const LCOURT_GATE = LCOURT.toW(0, F.cz + F.rz + 1.6);   // just outside the enclosure's gate (the street ends here)
export const LCOURT_GATE_IN = LCOURT.toW(0, F.cz + F.rz);

// the cart outside a gate, beside the road
export const LCART = (() => { const C = T.cart, G = LGATES[C.gate], q = G.at(LH.ring.lip + C.at); const sx = -G.dz, sz = G.dx;
  return { x: q.x + sx * C.side, z: q.z + sz * C.side, ry: Math.atan2(G.dx, G.dz) + .35 }; })();

const rect = (o, pad = .6) => ({ x: o.x, z: o.z, hw: o.w / 2 + pad, hd: o.d / 2 + pad, rot: o.ry ?? o.rot });
export const LPADS = [...LHOUSES.map(h => rect(h)), ...LWORKSHOPS.map(w => rect(w, .4)), ...LGARDENS.map(g => rect(g, .4)), ...LCOURT_RECTS,
                      ...LSTALLS.map(s => rect(s, .3))];
export const LRECTS = [...LHOUSES.map(h => rect(h, .2)), ...LWORKSHOPS.map(w => rect(w, .2)), ...LGARDENS.map(g => rect(g, .1)), ...LCOURT_RECTS,
                       ...LSTALLS.map(s => rect(s, .3)), ...LPITS.map(p => ({ ...p, hw: 1.1, hd: 1.1, rot: 0 })), ...LWOODPILES.map(w => ({ ...w, hw: 1.1, hd: .9, rot: w.ry })),
                       { ...LWELL, hw: 1.2, hd: 1.2, rot: 0 }];
export { toLocal };
