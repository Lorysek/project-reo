// Princely court: long house, courtyard, granary, shed, banners.
import * as THREE from 'three';
import { lerp, smooth } from '../../utils/math.js';
import { fbm } from '../../utils/noise.js';
import { M4, _col, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt } from '../../world/worldData.js';
import { markBlocked, markRect } from '../../nav/grid.js';
import { smokeSources } from './village.js';

/* ---------- princely court: log long house with shingle roof, porch, courtyard, granary, shed, bench, banner ---------- */
export const banners = [];
export function shingleRows(len, sl, seed) {   // overlapping rows of wooden shingles in slab space (x along the ridge, z ridge(−) → eave(+), y outward)
  const parts = [], n = Math.ceil(sl / .42), stp = sl / n, pal = C.courtShingle, light = new THREE.Color('#8A8078');
  for (let i = 0; i < n; i++) { const base = pal[(i + seed) % 3];
    parts.push(paint(new THREE.BoxGeometry(len, .07, stp * 1.3, 3, 1, 1), (cx, cy, cz) => out(base, cx, i), M4(0, .05 + (i % 2) * .012, -sl / 2 + (i + .5) * stp, -.09, 0, 0), .03)); }
  function out(base, cx, i) { return _col.copy(base).lerp(light, smooth(.55, .72, fbm(cx * .18 + seed, i * .35, 2)) * .55); }
  return merge(parts);
}
export function buildCourt(scene, K) {   // K: the court descriptor a village or town plan made (x, z, ry, toW, sizes, granaryP, shedP, yard1)
  const L = K.len, Wd = K.wid, P = K.porch, parts = [], wc = C.courtWood, wallH = 3.3, lh = .47, n = Math.round(wallH / lh), top = .25 + wallH;
  parts.push(paint(new THREE.BoxGeometry(L + .6, .45, Wd + .6), C.greyB, M4(0, .02, 0), .08));                  // low stone sill
  parts.push(paint(new THREE.BoxGeometry(L - .3, wallH, Wd - .3), '#3B2A1C', M4(0, .25 + wallH / 2, 0)));        // dark gaps between the logs
  const doorHW = 1.25, doorH = 2.3;
  for (let k = 0; k < n; k++) { const y = .25 + k * lh + lh / 2;                                                   // horizontal logs, notched & overlapping corners
    for (const s of [1, -1]) for (const [a, b] of (s > 0 && y < .25 + doorH ? [[-L / 2 - .4, -doorHW], [doorHW, L / 2 + .4]] : [[-L / 2 - .4, L / 2 + .4]]))
      parts.push(paint(new THREE.CylinderGeometry(.24, .24, b - a, 6), wc[k % 3], M4((a + b) / 2, y, s * Wd / 2, 0, 0, Math.PI / 2), .04));
    for (const s of [1, -1]) parts.push(paint(new THREE.CylinderGeometry(.24, .24, Wd + .8, 6), wc[(k + 1) % 3], M4(s * L / 2, y + lh / 2, 0, Math.PI / 2, 0, 0), .04)); }
  for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(doorHW - .05, doorH, .12), '#5A3E26', M4(t * doorHW / 2, .25 + doorH / 2, Wd / 2 + .12)));   // wide double main door
  parts.push(paint(new THREE.BoxGeometry(2 * doorHW + .5, .25, .3), wc[1], M4(0, .25 + doorH + .1, Wd / 2 + .15)));
  for (const s of [1, -1]) for (const wx of [-7.5, -4.2, 4.2, 7.5]) {                                             // small windows with open shutters
    parts.push(paint(new THREE.BoxGeometry(.7, .5, .1), '#140E09', M4(wx, 1.9, s * (Wd / 2 + .2))));
    for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.36, .52, .05), wc[2], M4(wx + t * .52, 1.9, s * (Wd / 2 + .32), 0, t * s * 1.1, 0))); }
  const a = 55 * Math.PI / 180, ta = Math.tan(a), ov = .8, hs = Wd / 2 + ov, yR = top + (Wd / 2) * ta, yE = top - ov * ta, sl = hs / Math.cos(a), len = L + 1.2;
  for (const s of [1, -1]) parts.push(shingleRows(len, sl, s > 0 ? 0 : 1).applyMatrix4(M4(0, (yR + yE) / 2 + Math.cos(a) * .06, s * hs / 2 + s * Math.sin(a) * .06, s * a, s < 0 ? Math.PI : 0, 0)));   // steep shingled gable roof
  for (const s of [1, -1]) parts.push(paint(new THREE.BoxGeometry(len + .2, .07, .45), wc[0], M4(0, yR + .2, s * .16, s * a, 0, 0)));   // ridge board
  const sh = new THREE.Shape(); sh.moveTo(-Wd / 2, 0); sh.lineTo(Wd / 2, 0); sh.lineTo(0, (Wd / 2) * ta); sh.closePath();
  for (const s of [1, -1]) {                                                                                      // gables: board fill, smoke hole, crossed carved boards
    parts.push(paint(new THREE.ExtrudeGeometry(sh, { depth: .12, bevelEnabled: false }), wc[1], M4(s * L / 2 - .06, top, 0, 0, Math.PI / 2, 0)));
    parts.push(paint(new THREE.BoxGeometry(.14, .3, .5), '#140E09', M4(s * (L / 2 + .02), yR - 1.1, 0)));
    for (const side of [1, -1]) { const dc = (sl - 1) / 2, dy = -Math.sin(a), dz = side * Math.cos(a);
      parts.push(paint(new THREE.BoxGeometry(.12, .32, sl + 1), wc[0], M4(s * (len / 2 + .05), yR + .25 + dy * dc, dz * dc, side * a, 0, 0)));
      parts.push(paint(new THREE.OctahedronGeometry(.17, 0), wc[2], M4(s * (len / 2 + .05), yR + .25 - dy * 1, -dz * 1))); } }
  const pl = L * K.porchLen, pz0 = Wd / 2 + ov - .2, pz1 = Wd / 2 + P, py0 = yE + .02, py1 = 2.1;                  // covered porch on carved posts
  parts.push(paint(new THREE.BoxGeometry(pl, .15, P), wc[2], M4(0, .1, Wd / 2 + P / 2)));
  for (const px of [-pl / 2 + .3, -pl / 6, pl / 6, pl / 2 - .3]) { if (Math.abs(px) < doorHW + .4) continue;
    parts.push(paint(new THREE.CylinderGeometry(.13, .16, py1, 6), wc[1], M4(px, py1 / 2, pz1 - .25)), paint(new THREE.CylinderGeometry(.21, .21, .16, 6), wc[0], M4(px, py1 * .55, pz1 - .25)),
      paint(new THREE.CylinderGeometry(.19, .13, .3, 6), wc[0], M4(px, py1 - .12, pz1 - .25)), paint(new THREE.BoxGeometry(.5, .14, .5), wc[2], M4(px, py1 + .05, pz1 - .25))); }
  parts.push(paint(new THREE.BoxGeometry(pl + .3, .18, .22), wc[0], M4(0, py1 + .15, pz1 - .25)));
  { const pa = Math.atan2(py0 - py1, pz1 - pz0), psl = Math.hypot(pz1 - pz0, py0 - py1) + .5;
    parts.push(shingleRows(pl + .4, psl, 2).applyMatrix4(M4(0, (py0 + py1) / 2 + .18, (pz0 + pz1) / 2 + .1, pa, 0, 0))); }
  const mesh = new THREE.Mesh(merge(parts), matVC); mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(K.x, heightAt(K.x, K.z) - .05, K.z); mesh.rotation.y = K.ry; scene.add(mesh); mesh.updateMatrixWorld(true);
  smokeSources.push(mesh.localToWorld(new THREE.Vector3(L / 2 + .3, yR - 1, 0)));                                // faint smoke from the gable smoke hole
  { const c0 = K.toW(0, 0); markRect(c0.x, c0.z, L / 2 + .45, Wd / 2 + .45, K.ry); }
  for (const px of [-pl / 2 + .3, -pl / 6, pl / 6, pl / 2 - .3]) { const q = K.toW(px, pz1 - .25); markBlocked(q.x, q.z, .2); }
  buildCourtyard(scene, pz1, K);
  buildGranary(scene, K.granaryP); buildShed(scene, K.shedP);
}
export function buildCourtyard(scene, z0, K) {   // low wattle fence with its own gateway, bench on the porch, tall banner pole
  const z1 = K.yard1, hw = K.yardHalf, g = K.yardGate, parts = [], blocks = [];
  const fence = (x0, zA, x1, zB) => { const len = Math.hypot(x1 - x0, zB - zA), n = Math.max(1, Math.round(len / 1.1)), ang = Math.atan2(zB - zA, x1 - x0);
    for (let i = 0; i <= n; i++) { const t = i / n; parts.push(paint(new THREE.CylinderGeometry(.05, .06, .95, 4), C.wood, M4(lerp(x0, x1, t), .47, lerp(zA, zB, t)))); }
    for (const y of [.35, .7]) parts.push(paint(new THREE.BoxGeometry(len, .1, .06), C.woodLight, M4((x0 + x1) / 2, y, (zA + zB) / 2, 0, -ang, 0)));
    for (let t = 0; t <= 1; t += .5 / len) blocks.push([lerp(x0, x1, t), lerp(zA, zB, t)]); };
  fence(-hw, z0, -hw, z1); fence(hw, z0, hw, z1); fence(-hw, z1, -g, z1); fence(g, z1, hw, z1);
  for (const t of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(.11, .13, 1.9, 6), C.wood, M4(t * g, .95, z1)));   // gateway
  parts.push(paint(new THREE.BoxGeometry(2 * g + .5, .16, .18), C.wood, M4(0, 1.85, z1)));
  parts.push(paint(new THREE.BoxGeometry(2.2, .1, .45), C.woodLight, M4(-4.2, .5, z0 - 1.2)), paint(new THREE.BoxGeometry(.12, .4, .4), C.wood, M4(-5.1, .25, z0 - 1.2)), paint(new THREE.BoxGeometry(.12, .4, .4), C.wood, M4(-3.3, .25, z0 - 1.2)));   // bench
  parts.push(paint(new THREE.CylinderGeometry(.07, .1, 6.5, 6), C.wood, M4(g + 1.2, 3.25, z1 + .6)), paint(new THREE.BoxGeometry(1.5, .08, .08), C.wood, M4(g + 1.9, 6.1, z1 + .6)));   // banner pole
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true; m.position.set(K.x, heightAt(K.x, K.z) - .05, K.z); m.rotation.y = K.ry; scene.add(m);
  const flag = new THREE.Mesh(merge([paint(new THREE.BoxGeometry(1.3, .95, .04), C.banner, M4(.65, -.48, 0), .04), paint(new THREE.BoxGeometry(1.3, .16, .05), C.bannerTrim, M4(.65, -.5, 0), .02)]), matVC);
  flag.position.set(g + 1.25, 6.05, z1 + .6); m.add(flag); banners.push(flag);
  for (const [x, z] of blocks) { const q = K.toW(x, z); markBlocked(q.x, q.z, .2); }
  { const q = K.toW(g + 1.2, z1 + .6); markBlocked(q.x, q.z, .2); }
}
export function buildGranary(scene, p) {   // raised granary on posts with mushroom stones, plank body, shingle roof, ladder (<600 tris)
  const parts = [], wc = C.courtWood;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(new THREE.CylinderGeometry(.12, .14, 1.1, 4), wc[1], M4(sx * .95, .55, sz * .95)), paint(new THREE.CylinderGeometry(.28, .22, .12, 5), C.greyA, M4(sx * .95, 1.15, sz * .95)));
  parts.push(paint(new THREE.BoxGeometry(2.6, .15, 2.6), wc[2], M4(0, 1.27, 0)), paint(new THREE.BoxGeometry(2.3, 1.7, 2.3), wc[0], M4(0, 2.2, 0)));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.18, 1.8, .18), wc[1], M4(sx * 1.15, 2.2, sz * 1.15)));
  parts.push(paint(new THREE.BoxGeometry(.7, 1.1, .08), '#3A2818', M4(0, 2.05, 1.17)));
  for (const s of [1, -1]) parts.push(shingleRows(3.1, 1.9, s > 0 ? 0 : 1).applyMatrix4(M4(0, 3.55, s * .72, s * .85, s < 0 ? Math.PI : 0, 0)));
  for (const t of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.07, 1.6, .07), wc[1], M4(t * .3, .7, 1.75, -.35, 0, 0)));
  for (let i = 0; i < 4; i++) parts.push(paint(new THREE.BoxGeometry(.6, .05, .07), wc[2], M4(0, .25 + i * .35, 1.98 - i * .13)));
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true; m.position.set(p.x, heightAt(p.x, p.z) - .05, p.z); m.rotation.y = p.ry; scene.add(m);
  markRect(p.x, p.z, 1.35, 1.35, p.ry, .1);
}
export function buildShed(scene, p) {   // small open-fronted stable/shed with a lean-to roof, hay and a manger (<600 tris)
  const parts = [], wc = C.courtWood;
  parts.push(paint(new THREE.BoxGeometry(4, 2.2, .15), wc[0], M4(0, 1.1, -1.4)));
  for (const s of [1, -1]) parts.push(paint(new THREE.BoxGeometry(.15, 2.2, 2.8), wc[1], M4(s * 2, 1.1, 0)));
  for (const s of [1, -1]) parts.push(paint(new THREE.CylinderGeometry(.1, .12, 1.9, 6), wc[1], M4(s * 1.9, .95, 1.35)));
  parts.push(shingleRows(4.6, 3.4, 1).applyMatrix4(M4(0, 2.15, 0, -.32, Math.PI, 0)));   // lean-to roof falling to the back
  parts.push(paint(new THREE.IcosahedronGeometry(.8, 0), C.thatch, M4(-1, .45, -.6, 0, 0, 0, 1.2, .6, 1)), paint(new THREE.BoxGeometry(1.4, .5, .5), wc[2], M4(1, .35, -1)));
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true; m.position.set(p.x, heightAt(p.x, p.z) - .05, p.z); m.rotation.y = p.ry; scene.add(m);
  markRect(p.x, p.z, 2.1, 1.5, p.ry, .1);
}
