// Lhota, the fortified town on the broad hill south of the river: layout geometry only (no meshes, no rand).
// The town ring is an irregular rounded ellipse whose enclosed area is CONFIG.layout.lhota.ring.area × Radim's. Everything is
// measured by s = the signed distance outward from the palisade line (normal-corrected, so the moat keeps its width round the
// ellipse) and lat = the sideways distance from the nearest gate's axis. The hill: a plateau (`top`, a gentle rise toward the
// princely court), the rampart, the water-filled moat and a flat counterscarp, then natural flanks down to the countryside.
import { clamp, lerp, smooth } from '../utils/math.js';
import { fbm, vnoise } from '../utils/noise.js';
import { LAY } from './constants.js';
import { SITES } from './landform.js';
import { RH, ringInfo, ringRadius, toLocal } from './layout.js';

export const LH = LAY.lhota, LR = LH.ring, LM = LR.moat, LX = SITES.lhota.x, LZ = SITES.lhota.z;   // vectors.json site "lhota"
const ROT = LR.rot * Math.PI / 180, TAU = Math.PI * 2;
const shape = a => { const t = a - ROT, c = Math.cos(t), s = Math.sin(t);
  return (1 / Math.hypot(c / LR.rx, s / LR.rz)) * (1 + LR.wobble * (.55 * Math.sin(3 * t + .7) + .45 * Math.sin(5 * t + 2.1))); };
export const ringArea = f => { let A = 0; const N = 4096; for (let i = 0; i < N; i++) A += .5 * f(i / N * TAU) ** 2; return A * TAU / N; };
const LK = Math.sqrt(LR.area * ringArea(ringRadius) / ringArea(shape));   // scale: Lhota's enclosed area = area × Radim's
export const lhotaR = a => LK * shape(a);
const REACH = LK * Math.max(LR.rx, LR.rz) * (1 + LR.wobble) + LR.lip + LH.gentle.width + 6;   // beyond this nothing of Lhota

// signed distance from the palisade line (+ outside), normal-corrected for the ellipse
export function lhotaS(x, z) {
  const px = x - LX, pz = z - LZ, a = Math.atan2(pz, px), R = lhotaR(a), d = (lhotaR(a + 1e-3) - lhotaR(a - 1e-3)) / 2e-3;
  return (Math.hypot(px, pz) - R) / Math.sqrt(1 + (d / R) ** 2);
}
export const ringPoint = a => { const R = lhotaR(a); return { x: LX + Math.cos(a) * R, z: LZ + Math.sin(a) * R }; };
// the gates: ring point, outward normal (gate axis), points along the axis; tower centred so its outer face meets the moat
export const LGATES = LR.gates.map((deg, i) => {
  const a = deg * Math.PI / 180, P = ringPoint(a), e = .05, gx = lhotaS(P.x + e, P.z) - lhotaS(P.x - e, P.z), gz = lhotaS(P.x, P.z + e) - lhotaS(P.x, P.z - e), l = Math.hypot(gx, gz);
  const dx = gx / l, dz = gz / l, at = s => ({ x: P.x + dx * s, z: P.z + dz * s });
  return { i, a, dx, dz, P, at, tower: at(LR.bridge.from - LR.towerHalf), inner: at(LR.rampart[0] - 1.6), outer: at(LR.lip + 1.2) };
});
// s, the nearest gate (lat = sideways distance from its axis, on its side of the town) and the ring angle
export function lhotaInfo(x, z) {
  const px = x - LX, pz = z - LZ, a = Math.atan2(pz, px);
  if (px * px + pz * pz > REACH * REACH) return { s: 999, lat: 99, g: -1, a };
  const s = lhotaS(x, z); let lat = 99, g = -1;
  for (const G of LGATES) { const ox = x - G.P.x, oz = z - G.P.z; if (ox * G.dx + oz * G.dz < -14) continue;
    const l = Math.abs(-ox * G.dz + oz * G.dx); if (l < lat) { lat = l; g = G.i; } }
  return { s, lat, g, a };
}
const arcTo = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
// partly silted moat: in some stretches the bottom rises to reed depth (never under the bridges)
export function siltAt(a) {
  const S = LM.silt, n = vnoise(Math.cos(a) * S.scale + 31.3, Math.sin(a) * S.scale + 7.7);
  let g = 1; for (const G of LGATES) g = Math.min(g, smooth(.12, .22, arcTo(a, G.a)));
  return smooth(1 - S.share - .07, 1 - S.share + .07, n) * g;
}
// height of the earthworks relative to the plateau: rampart, moat (rounded bottom), counterscarp; flattened in the gate passages
export function earthworks(s, lat, silt) {
  const Cr = LR.crest, [r0, r1] = LR.rampart, D = lerp(LM.depth, LM.silt.depth, silt);
  let h;
  if (s < r0) h = 0; else if (s < r1) h = Cr * smooth(r0, r1, s); else if (s < LM.inner[0]) h = Cr;
  else if (s < LM.inner[1]) h = lerp(Cr, -D, smooth(LM.inner[0], LM.inner[1], s));
  else if (s < LM.outer[0]) h = -D - .25 * Math.sin(Math.PI * (s - LM.inner[1]) / (LM.outer[0] - LM.inner[1])) * (1 - silt);
  else if (s < LM.outer[1]) h = lerp(-D, 0, smooth(LM.outer[0], LM.outer[1], s)); else h = 0;
  if (s < LM.inner[0]) { const cw = 1 - smooth(LR.towerHalf - .2, LR.towerHalf + .9, lat); h = lerp(h, 0, cw); }   // cut for the gate passage
  return h;
}
// the hilltop's highest point: a low flat-topped mound under the princely court (flat within `flat`, easing down to `R`)
export const DOME = { x: LX + LH.dome.at[0], z: LZ + LH.dome.at[1] };
export const plateauAt = (x, z) => LH.top + LH.dome.h * (.5 + .5 * Math.cos(Math.PI * Math.min(1, Math.max(0, Math.hypot(x - DOME.x, z - DOME.z) - LH.dome.flat) / (LH.dome.R - LH.dome.flat))));
export const WM = LH.top - LM.water;   // the moat's water level
// width of the hill's flank at ring angle a: noisy, wider round the gates (gentle path approaches)
export function flankWidth(a) {
  let w = lerp(LH.slope[0], LH.slope[1], vnoise(Math.cos(a) * 1.7 + 11, Math.sin(a) * 1.7 + 3));
  for (const G of LGATES) w = lerp(w, LH.gentle.width, 1 - smooth(0, LH.gentle.spread / lhotaR(G.a), arcTo(a, G.a)));
  return w;
}
// the hill: the terrain h pulled up to the plateau + earthworks inside the counterscarp, natural flanks outside it;
// rd = distance to the river, ld = distance to the lake edge (both keep their banks)
export function lhotaTerrain(h, x, z, rd, ld) {
  const I = lhotaInfo(x, z); if (I.s > 900) return h;
  const W = flankWidth(I.a), u = smooth(LR.lip, LR.lip + W, I.s), K = (1 - u) * smooth(RH + 1.5, RH + 8, rd) * smooth(2, 12, ld);
  if (K <= 0) return h;
  const bumps = (fbm(x * .07 + 13, z * .07 - 4, 3) - .5) * LH.slopeNoise * 4 * u * (1 - u);
  const top = plateauAt(x, z) + (I.s < LR.lip ? earthworks(I.s, I.lat, siltAt(I.a)) : 0) + bumps;
  return lerp(h, top, K);
}
// the moat's water level at (x, z) inside its banks, else null (world/waterLevel.js waterLevelAt adds the lake's and river's)
export function moatLevelAt(x, z) {
  const px = x - LX, pz = z - LZ; if (px * px + pz * pz > REACH * REACH) return null;
  const s = lhotaS(x, z); return s > -1 && s < LM.outer[1] + 1 ? WM : null;
}
// the moat bridges (walkable decks): from the tower's outer face to the counterscarp, as wide as the gate passage
export const LBRIDGES = LGATES.map(G => { const B = LR.bridge, a = G.at(B.from), b = G.at(B.to);
  return { g: G.i, x0: a.x, z0: a.z, ax: G.dx, az: G.dz, len: B.to - B.from, hw: LR.passageHalf, cx: (a.x + b.x) / 2, cz: (a.z + b.z) / 2,
           y0: plateauAt(a.x, a.z) + .12, y1: plateauAt(b.x, b.z) + .12 }; });
export function lhotaDeckAt(x, z) {   // deck height on a moat bridge, or null
  for (const Bd of LBRIDGES) { const ox = x - Bd.x0, oz = z - Bd.z0, t = ox * Bd.ax + oz * Bd.az, l = -ox * Bd.az + oz * Bd.ax;
    if (t < -.2 || t > Bd.len + .2 || Math.abs(l) > Bd.hw) continue;
    const u = clamp(t / Bd.len, 0, 1); return lerp(Bd.y0, Bd.y1, u) + LR.bridge.rise * Math.sin(Math.PI * u); }
  return null;
}
// town-local polar placement (a° like Radim's polar(), r from Lhota's centre) facing a point
export const lpolar = (a, r) => ({ x: LX + Math.cos(a * Math.PI / 180) * r, z: LZ + Math.sin(a * Math.PI / 180) * r });
export const facing = (p, q) => Math.atan2(q.x - p.x, q.z - p.z);
export { toLocal };
// Radim's and Lhota's earthworks (ramparts, ditch, moat): weights 0…1 where they shape the ground (no bare rock, no rock faces,
// their own colours). ri / li: the ring infos of Radim and Lhota.
export function earthworksAt(x, z) {
  const ri = ringInfo(x, z), li = lhotaInfo(x, z);
  const lew = li.s > 900 ? 0 : smooth(LR.rampart[0] - 1.5, LR.rampart[0] - .5, li.s) * (1 - smooth(LR.lip, LR.lip + 1.5, li.s));
  const rew = smooth(-4.4, -3.4, ri.s) * (1 - smooth(4.6, 5.6, ri.s));
  return { ri, li, rew, lew, w: Math.max(rew, lew) };
}
