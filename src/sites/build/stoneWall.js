// A town's early medieval stone fortification (params.wall "stone"; DESIGN.md §8.0.8): an earth-and-timber rampart (the terrain, sites/town.js) with a
// dry-stone front wall leaning back, the ends of its cross timbers in the face, flat stones on top, a breastwork of horizontal
// logs and a plank wall-walk behind it, log steps up from the town; gates cut through the rampart between dry-stone cheeks, with a
// timber passage, heavy doors and a timber tower with a lookout over it; the corner towers by the river on a dry-stone base.
// The wall's line: sites/stoneWall.js; the masonry: dryStone.js. The wall is merged per chunk; a gate is one mesh.
import * as THREE from 'three';
import { pickR, rand, rr } from '../../utils/random.js';
import { lerp } from '../../utils/math.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { chunkOf } from '../../world/chunks.js';
import { heightAt } from '../../world/worldData.js';
import { markBlocked } from '../../nav/grid.js';
import { runFace, stoneLine } from '../stoneWall.js';
import { StoneSink, copingStones, dryStoneFace, stoneBlock } from './dryStone.js';
import { LOOK, shieldGeo } from './look.js';
import { vanes } from './village.js';

const DARK = '#2A1E14', box = (w, h, d, col, x, y, z, rx = 0, ry = 0, rz = 0, v = .07) => paint(new THREE.BoxGeometry(w, h, d), col, M4(x, y, z, rx, ry, rz), v);
const Y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), wood = () => pickR(C.palisade);
// a round log from a to b ([x, y, z])
export function logGeo(a, b, r, col, sides = 5, r1 = r) { _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const len = _d.length(); _q.setFromUnitVectors(Y, _d.normalize());
  return paint(new THREE.CylinderGeometry(r1, r, len, sides), col, new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, one), .08); }

// the wall between the gates; posts: the town's palisade posts (stakes in the river's shallows), statics: its merged pieces
export function buildStoneWall(T, posts, statics) {
  const K = T.K.stone, KF = K.face, line = stoneLine(T, heightAt), sink = new StoneSink(chunkOf), PH = K.parapet.height * LOOK.palisade.height;
  for (const run of line.runs) {
    const F = runFace(run, KF), up = (u, s, dy) => { const p = F.point(u, s); return [p.x, F.y1(u) + dy, p.z]; };
    dryStoneFace(sink, F, K.courses); copingStones(sink, F, K.courses, K.coping);
    for (const e of [0, F.L]) { const cu = e ? F.L : 0, w = KF.top + .5;   // the stretch's ends closed across the rampart's crest
      dryStoneFace(sink, { L: w, y0: () => F.y0(cu), y1: () => F.y1(cu), at: (t, y, o) => { const p = F.point(cu, KF.top - t), q = F.point(e ? F.L - .3 : .3, KF.top - t), l = Math.hypot(p.x - q.x, p.z - q.z) || 1; return [p.x + (p.x - q.x) / l * o, y, p.z + (p.z - q.z) / l * o]; } }, K.courses); }
    // the ends of the rampart's cross timbers, in two rows, staggered
    for (let u = K.ties.step / 2, i = 0; u < F.L - .5; u += K.ties.step * rr(.85, 1.15), i++) { const y = lerp(F.y0(u) + KF.bury, F.y1(u), i % 2 ? .42 : .74), a = F.at(u, y, -.3), b = F.at(u, y, K.courses.depth[1] + K.ties.out * rr(.7, 1.3)); if (F.y1(u) - F.y0(u) < 2.2) continue;
      statics.add(logGeo(a, b, .13, C.wood, 6), a[0], a[2]); }
    // the breastwork: posts, horizontal logs between them; behind it the planks of the wall-walk, a kerb log at their inner edge
    const n = Math.max(1, Math.round(F.L / K.parapet.step)), rl = PH / K.parapet.logs / 2; let prevW = false;
    for (let i = 0; i <= n; i++) { const u = F.L * i / n, u0 = F.L * (i - 1) / n, parts = [], top = up(u, K.parapet.s - .16, 0);
      parts.push(logGeo(up(u, K.parapet.s - .16, -.5), up(u, K.parapet.s - .16, PH + rr(.12, .26)), .1, C.wood, 5, .085));
      if (i) { for (let k = 0; k < K.parapet.logs; k++) parts.push(logGeo(up(u0 - .06, K.parapet.s, K.coping.height + rl * (2 * k + 1) - .02), up(u + .06, K.parapet.s, K.coping.height + rl * (2 * k + 1) - .02 + rr(-.02, .02)), rl * 1.04, wood().clone().multiplyScalar(rr(.9, 1.1)), 6));
        const w = F.walk(u) && F.walk(u0); if (w) { const [s0, s1] = [K.walk.from, K.walk.to], m = 4;
          for (let k = 0; k < m; k++) { const s = lerp(s0, s1, (k + .5) / m), a = up(u0, s, .1), b = up(u, s, .1), dx = b[0] - a[0], dz = b[2] - a[2], h = Math.hypot(dx, dz);
            parts.push(paint(new THREE.BoxGeometry(Math.hypot(h, b[1] - a[1]) + .02, .08, Math.abs(s1 - s0) / m - .03), rand() < .5 ? C.wood : C.woodLight, M4((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + rr(-.012, .012), (a[2] + b[2]) / 2, 0, Math.atan2(-dz, dx), Math.atan2(b[1] - a[1], h)), .1)); }
          parts.push(logGeo(up(u0, s1 - .06, .08), up(u, s1 - .06, .08), .12, C.woodLight)); { const q = F.point(u, s1 - .1), dy = heightAt(q.x, q.z) - F.y1(u); if (i % 2 || dy < -.6) parts.push(logGeo(up(u, s1 - .1, Math.min(-.7, dy - .3)), up(u, s1 - .1, .3), .08, C.wood)); } }
        prevW = w; }
      statics.add(merge(parts), top[0], top[2]); }
    for (let u = 0; u <= F.L; u += .4) for (const s of [0, KF.foot - .2]) { const p = F.point(u, s); markBlocked(p.x, p.z, .35); }
    for (let k = 1, m = Math.max(1, Math.round(F.L / line.length * K.walk.stairs)); k <= m; k++) { const u = F.L * (k - .5) / m; if (F.walk(u) && F.L > 8) statics.add(...logSteps(F, u, K)); }
  }
  for (const { geo, x, z } of sink.build()) statics.add(geo, x, z);
  // the last stretch into the river: stakes, as a palisade has them
  const P = T.K.ring.posts; let last = -9;
  for (const q of line.samples) { if (!q.stakes || q.u - last < P.spacing) continue; last = q.u; const p = q.F.P;
    posts.add(p.x, heightAt(p.x, p.z) - .3, p.z, rr(0, 6), P.girth * rr(.9, 1.1), P.height * rr(.8, 1.05), P.girth * rr(.9, 1.1), 0, wood().clone().multiplyScalar(rr(.9, 1.1)), rr(-.05, .05), rr(-.05, .05)); markBlocked(p.x, p.z, .32); }
}
// log steps laid on the rampart's inner slope, up to the wall-walk → [geometry, x, z]
function logSteps(F, u, K) {
  const parts = [], s1 = K.walk.to - .2, y1 = F.y1(u) + .06, n = 9, side = [-.55, .55], at = (v, s) => F.point(u + v, s), foot = s1 - K.walk.run, H = (p, s) => heightAt(p.x, p.z), p0 = at(0, foot), y0 = Math.min(H(p0) + .1, y1 - .5);
  for (const v of side) { const a = at(v, foot - .1), b = at(v, s1), m = at(v, (foot + s1) / 2), ym = Math.max(lerp(y0, y1, .5), H(m) + .08); parts.push(logGeo([a.x, y0 - .15, a.z], [m.x, ym, m.z], .08, C.wood), logGeo([m.x, ym, m.z], [b.x, y1, b.z], .08, C.wood)); }
  for (let k = 0; k <= n; k++) { const t = k / n, s = lerp(foot, s1, t), a = at(side[0] - .05, s), b = at(side[1] + .05, s), c = at(0, s), y = Math.max(t < .5 ? lerp(y0, Math.max(lerp(y0, y1, .5), H(at(0, (foot + s1) / 2)) + .08), t * 2) : lerp(Math.max(lerp(y0, y1, .5), H(at(0, (foot + s1) / 2)) + .08), y1, t * 2 - 1), H(c)) + .09;
    parts.push(logGeo([a.x, y, a.z], [b.x, y, b.z], .1, k % 2 ? C.wood : C.woodLight)); }
  return [merge(parts), p0.x, p0.z];
}

/* ---------- the gate: dry-stone cheeks, the timbered passage with its doors, the log storey and the lookout over it ---------- */
export function buildStoneGate(scene, G, T) {
  const K = T.K.stone, KG = K.gate, KR = T.K.ring, ry = Math.atan2(G.dx, G.dz), c = Math.cos(ry), s = Math.sin(ry), x0 = G.tower.x, z0 = G.tower.z, base = heightAt(x0, z0);
  const ground = (lx, lz) => heightAt(x0 + lx * c + lz * s, z0 - lx * s + lz * c) - base;
  const m = new THREE.Mesh(stoneGateGeometry(K, KR, ground), matVC); m.castShadow = m.receiveShadow = true; m.position.set(x0, base, z0); m.rotation.y = ry; scene.add(m);
  const vane = new THREE.Mesh(merge([box(.75, .04, .04, '#2E2A26', 0, 0, 0), box(.03, .24, .34, '#2E2A26', -.3, .1, 0), paint(new THREE.ConeGeometry(.06, .16, 4), '#2E2A26', M4(.42, 0, 0, 0, 0, -Math.PI / 2))]), matVC);
  vane.position.set(0, m.geometry.userData.top + .1, 0); vane.userData.ph = rand() * 6; m.add(vane); vanes.push(vane);
}
// local: z outward, 0 at the tower's middle; ground(x, z): the ground's height there from the passage floor
export function stoneGateGeometry(K, KR, ground = () => 0) {
  const KG = K.gate, P = KR.passageHalf, B = KR.towerHalf, off = KR.towerHalf - KR.bridge.from, zi = KG.from + off, zo = KG.to + off, H = KG.height, parts = [], sink = new StoneSink();
  // the cheeks: solid dry stone on both sides, leaning back outward, upright along the passage
  for (const t of [-1, 1]) { const xa = t * KG.inner, xb = t * KG.outer, [a, b] = t > 0 ? [xa, xb] : [xb, xa], bat = .1, zt = zo - bat * H, y0 = [[a, zi], [b, zi], [b, zo], [a, zo]].map(([x, z]) => Math.min(ground(x, z), ground(x * .9, z + (z > 0 ? .5 : -.3)), 0) - .45);
    stoneBlock(sink, { x0: a, x1: b, z0: zi, z1: zt, y0, y1: H, batter: { z1: bat, z0: .04 } }, K.courses); }
  parts.push(...sink.build().map(q => q.geo));
  // the passage: a frame of posts and lintels along the cheeks, a plank floor of the tower over it, trodden ground
  const zs = [zi + .3, lerp(zi, zo - .5, .36), lerp(zi, zo - .5, .7), zo - .62], lh = .3;
  for (const z of zs) { for (const t of [-1, 1]) parts.push(box(.24, H + .5, .26, C.wood, t * (P + .12), H / 2 - .25, z)); parts.push(box(2 * KG.inner + .7, .28, .3, C.wood, 0, H + .1, z)); }
  for (const t of [-1, 1]) parts.push(box(.26, .24, zs[3] - zs[0] + .5, C.woodLight, t * (P + .12), H - .02, (zs[0] + zs[3]) / 2));
  const y1 = H + .24, Bx = B + .25; parts.push(box(2 * Bx + .3, .16, 2 * B + .3, C.wood, 0, y1 + .08, 0)); parts.push(box(2 * P, .1, zo - zi - .3, C.path, 0, .02, (zi + zo) / 2 - .1));
  // the doors: two heavy leaves of planks with iron straps, open inward against the passage's sides
  const L = P - .06, D = H - .22, zh = zs[3] - .2;
  for (const t of [-1, 1]) { const a = .1 * -t, at = (d, y, w, h, th, col) => { const x = t * (P - .1) - t * d * Math.sin(.1), z = zh - d * Math.cos(.1); parts.push(box(th, h, w, col, x, y, z, 0, -a, 0)); };
    for (let k = 0; k < 4; k++) at((k + .5) * L / 4, D / 2 + .06, L / 4 - .02, D - (k % 2) * .05, .13, k % 2 ? C.wood : C.palisade[0]);
    for (const y of [.55, D * .52, D - .35]) at(L / 2, y, L * .94, .13, .18, C.iron); at(L * .86, D * .42, .1, .22, .24, C.iron); }
  // the log storey, with slits to the front and doorways to the wall-walk
  const n = Math.round(KG.storey / lh), y2 = y1 + .16 + n * lh, r = lh * .53;
  for (let k = 0; k < n; k++) { const y = y1 + .16 + (k + .5) * lh; for (const q of [-1, 1]) parts.push(logGeo([-Bx - .22, y, q * B], [Bx + .22, y, q * B], r, wood(), 6), logGeo([q * Bx, y + (k < n - 1 ? lh / 2 : 0), -B - .22], [q * Bx, y + (k < n - 1 ? lh / 2 : 0), B + .22], r, wood(), 6)); }
  for (const x of [-1.25, 0, 1.25]) parts.push(box(.42, .34, .1, DARK, x, y1 + .16 + n * lh * .62, B + r, 0, 0, 0, .02));
  for (const q of [-1, 1]) parts.push(box(.1, 1.36, .8, DARK, q * (Bx + r), y1 + .84, 1.15, 0, 0, 0, .02), box(.14, .12, 1.05, C.wood, q * (Bx + r + .01), y1 + 1.58, 1.15));
  // the lookout: an open gallery wider than the storey, its boards, posts and rail
  const Gx = Bx + .42, Gz = B + .45, gh = 1.72; parts.push(box(2 * Gx, .2, 2 * Gz, C.wood, 0, y2 + .1, 0));
  for (const x of [-1, -.4, .4, 1]) for (const q of [-1, 1]) parts.push(logGeo([x * Bx, y2 - .1, q * (B - .4)], [x * Bx, y2 - .02, q * (Gz + .16)], .1, C.woodLight));   // the ends of the joists that carry it
  for (const a of [-1, -1 / 3, 1 / 3, 1]) for (const b of [-1, 1]) { parts.push(box(.17, gh, .17, wood(), a * Gx, y2 + .2 + gh / 2, b * Gz)); if (Math.abs(a) < 1) parts.push(box(.17, gh, .17, wood(), b * Gx, y2 + .2 + gh / 2, a * Gz)); }
  for (const q of [-1, 1]) { for (let k = 0; k < 2; k++) parts.push(box(2 * Gx + .1, .3, .09, wood(), 0, y2 + .38 + k * .32, q * Gz), box(.09, .3, 2 * Gz + .1, wood(), q * Gx, y2 + .38 + k * .32, 0));
    parts.push(box(2 * Gx + .16, .1, .15, C.woodLight, 0, y2 + .92, q * Gz), box(.15, .1, 2 * Gz + .16, C.woodLight, q * Gx, y2 + .92, 0), box(2 * Gx + .3, .18, .2, C.wood, 0, y2 + .2 + gh, q * Gz), box(.2, .18, 2 * Gz + .3, C.wood, q * Gx, y2 + .2 + gh, 0)); }
  if (LOOK.shields) for (const x of [-.62, 0, .62]) parts.push(shieldGeo(.36).applyMatrix4(M4(x * Gx, y2 + .56, Gz + .06)));
  // the shingled roof
  const roofY = y2 + .28 + gh, rh = 2.9; parts.push(shingleRoof(Gx + .5, Gz + .5, rh, roofY));
  parts.push(paint(new THREE.CylinderGeometry(.05, .09, .7, 5), C.wood, M4(0, roofY + rh + .25, 0)), paint(new THREE.OctahedronGeometry(.13, 0), C.woodLight, M4(0, roofY + rh + .6, 0)));
  const geo = merge(parts); geo.userData = { top: roofY + rh + .7 }; return geo;
}
// a steep four-sided roof of shingle courses: each a little wider than the one above it, so their lower edges cast a line
function shingleRoof(hx, hz, h, y) {
  const n = 6, parts = [], f = t => 1 - t * .985;
  for (let k = 0; k < n; k++) { const a = f(k / n), b = f((k + 1) / n) + .045, c = pickR([.86, .95, 1.04, 1.12]), g = new THREE.CylinderGeometry(b * Math.SQRT2, a * Math.SQRT2, h / n + .03, 4, 1, k > 0 && k < n - 1);
    parts.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => o.copy(C.shingle).multiplyScalar(c * (.88 + rand() * .24)), new THREE.Matrix4().makeScale(hx, 1, hz).premultiply(M4(0, y + (k + .5) * h / n, 0)).multiply(M4(0, 0, 0, 0, Math.PI / 4, 0)), .08)); }
  return merge(parts);
}

/* ---------- the corner tower by the river: a dry-stone base, a log storey and a lookout ---------- */
export function stoneCornerGeometry(half, K, foot) {
  const KT = K.tower, B = half, parts = [], sink = new StoneSink(), h = KT.stone, lh = .3; stoneBlock(sink, { x0: -B - .18, x1: B + .18, z0: -B - .18, z1: B + .18, y0: -foot, y1: h, batter: { x0: .07, x1: .07, z0: .07, z1: .07 } }, K.courses); parts.push(...sink.build().map(q => q.geo));
  parts.push(box(2 * B + .5, .16, 2 * B + .5, C.wood, 0, h + .12, 0)); const n = Math.round(KT.storey / lh), y2 = h + .2 + n * lh, r = lh * .53, Q = B - .02;
  for (let k = 0; k < n; k++) { const y = h + .2 + (k + .5) * lh; for (const q of [-1, 1]) parts.push(logGeo([-Q - .18, y, q * Q], [Q + .18, y, q * Q], r, wood(), 6), logGeo([q * Q, y + (k < n - 1 ? lh / 2 : 0), -Q - .18], [q * Q, y + (k < n - 1 ? lh / 2 : 0), Q + .18], r, wood(), 6)); }
  parts.push(box(.36, .3, .1, DARK, 0, h + .2 + n * lh * .6, Q + r, 0, 0, 0, .02), box(.72, 1.3, .1, DARK, 0, h + .85, -Q - r, 0, 0, 0, .02));   // a slit outward, the door from the wall-walk
  const G = B + .32; parts.push(box(2 * G, .18, 2 * G, C.wood, 0, y2 + .09, 0));
  for (const q of [1, -1]) { for (let k = 0; k < 2; k++) parts.push(box(2 * G, .3, .09, wood(), 0, y2 + .36 + k * .32, q * G), box(.09, .3, 2 * G, wood(), q * G, y2 + .36 + k * .32, 0)); for (const t of [1, -1]) parts.push(box(.17, 1.75, .17, C.wood, q * G, y2 + 1.05, t * G)); }
  parts.push(box(2 * G + .1, .14, 2 * G + .1, C.wood, 0, y2 + 1.95, 0), shingleRoof(G + .3, G + .3, 2.1, y2 + 2), paint(new THREE.OctahedronGeometry(.13, 0), C.woodLight, M4(0, y2 + 4.2, 0)));
  return merge(parts);
}
