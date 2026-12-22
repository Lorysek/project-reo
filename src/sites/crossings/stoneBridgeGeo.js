// The stone bridge's geometry (a town on both banks: DESIGN.md §8.5): two or three arches of rubble stone with voussoirs, piers with
// cutwaters up and down the stream, a paved roadway wide enough for a cart, solid parapets with coping stones and four end posts.
// Local: x along the bridge (across the river), z across it, y in world heights. No world imports.
import * as THREE from 'three';
import { hash2 } from '../../utils/noise.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { stoneArches, stoneDeckY } from './stoneDeck.js';

// B: { hl, hNear, hFar, rise, level (the water), depth (the bed below it), water (the river's half-width), off (the river's middle along the bridge, 0: its own) }; K: CONFIG.layout.stoneBridge
export function stoneBridgeGeometry(B, K) {
  const parts = [], L = B.hl, y = x => stoneDeckY(B, x), { n, a, xs } = stoneArches(B.water, K, B.off), pw = K.parapet.width, out = K.halfWidth + pw, bed = B.level - B.depth - .5, ys = B.level + K.springing;
  const stones = [C.greyA, C.rkWarm, C.greyB, C.rkB], st = (i, j) => stones[Math.floor(hash2(i, j) * 3.99)], crownAt = x => y(x) - K.crown, box = (w, h, d, col, x, yy, z, rz = 0, ry = 0, v = .1) => paint(new THREE.BoxGeometry(w, h, d), col, M4(x, yy, z, 0, ry, rz), v);
  // the body: its side's outline with the arches cut out, through the whole width
  const S = new THREE.Shape(); S.moveTo(-L, y(-L) - .06); for (let i = 1; i <= 24; i++) { const x = -L + 2 * L * i / 24; S.lineTo(x, y(x) - .06); }
  S.lineTo(L, bed); const arc = xs.map(x => { const top = crownAt(x), pts = []; for (let i = 0; i <= 10; i++) { const t = Math.PI * i / 10; pts.push([x + Math.cos(t) * a, ys + Math.sin(t) * (top - ys)]); } return { x, top, pts }; });
  for (const A of arc.slice().reverse()) { S.lineTo(A.x + a, bed); for (const [px, py] of A.pts) S.lineTo(px, py); S.lineTo(A.x - a, bed); }
  S.lineTo(-L, bed); S.closePath();
  parts.push(paint(new THREE.ExtrudeGeometry(S, { depth: 2 * out - .1, bevelEnabled: false }), (cx, cy, cz, nx, ny, nz, o) => o.copy(C.greyB).lerp(C.rkWarm, .35).multiplyScalar(Math.abs(nz) > .5 ? 1 : .8), M4(0, 0, -out + .05), .05));
  const openAt = (x, yy, m) => arc.some(A => { const u = (x - A.x) / (a + m); return Math.abs(u) < 1 && yy < ys + Math.sqrt(1 - u * u) * (A.top + m - ys); });
  for (const s of [1, -1]) {
    // coursed rubble on the faces, voussoirs round the arches
    for (let j = 0, yy = B.level - .5; yy < Math.max(y(0), y(L), y(-L)); yy += .36, j++) for (let x = -L + .3 + (j % 2) * .35, i = 0; x < L; i++) { const w = .5 + hash2(i + j * 31, 3 + s) * .5;
      if (yy + .2 < y(x) - .1 && x + w / 2 < L && !openAt(x, yy, K.rib + .32) && hash2(i * 7 + j, 11 + s) < .72) parts.push(box(w - .06, .3, .12, st(i + j * 17, 2 + s), x, yy, s * out)); x += w; }
    for (const A of arc) for (let k = 0; k < 9; k++) { const t = Math.PI * (k + .5) / 9, h = A.top - ys, px = A.x + Math.cos(t) * (a + K.rib / 2), py = ys + Math.sin(t) * (h + K.rib / 2), rot = Math.atan2(Math.cos(t) * h, -Math.sin(t) * a);
      parts.push(box(Math.PI * (a + h) / 2 / 9 - .05, K.rib, .24, k === 4 ? C.greyC : k % 2 ? C.greyA : C.rkWarm, px, py, s * (out + .02), rot)); }
    // the cutwaters
    for (let i = 0; i < n - 1; i++) { const x = (xs[i] + xs[i + 1]) / 2, h = B.level + .95 - bed, r = K.pier * .72; parts.push(paint(new THREE.CylinderGeometry(r, r * 1.08, h, 3), C.greyB, M4(x, bed + h / 2, s * (out + r * .32), 0, s > 0 ? 0 : Math.PI, 0), .12), paint(new THREE.ConeGeometry(r * 1.06, .55, 3), C.greyA, M4(x, bed + h + .27, s * (out + r * .32), 0, s > 0 ? 0 : Math.PI, 0), .1)); }
    // the parapet: blocks along the roadway's curve, coping stones, an end post at each bank
    const m = Math.max(8, Math.round(2 * L / 1.15)), z = s * (K.halfWidth + pw / 2);
    for (let i = 0; i < m; i++) { const x0 = -L + 2 * L * i / m, x1 = x0 + 2 * L / m, y0 = y(x0), y3 = y(x1), rot = Math.atan2(y3 - y0, x1 - x0), l = Math.hypot(x1 - x0, y3 - y0), mx = (x0 + x1) / 2, my = (y0 + y3) / 2;
      parts.push(box(l + .04, K.parapet.height + .2, pw, st(i, 21 + s), mx, my + K.parapet.height / 2 - .1, z, rot), box(l - .04, .15, pw + .16, i % 2 ? C.greyC : C.greyA, mx, my + K.parapet.height + .06, z, rot)); }
    for (const e of [1, -1]) parts.push(box(.72, 1.75, pw + .3, C.greyB, e * (L - .1), y(e * L) + .42, z), box(.86, .18, pw + .44, C.greyC, e * (L - .1), y(e * L) + 1.36, z));
  }
  // the paving: rows of flat stones, worn paler along the middle
  for (let x = -L, i = 0; x < L - .01; x += .55, i++) { const rot = Math.atan2(y(x + .55) - y(x), .55); for (let k = 0; k < 3; k++) { const w = 2 * K.halfWidth / 3; parts.push(box(.52, .12, w - .04, k === 1 ? C.greyC : st(i, k), x + .275, (y(x) + y(x + .55)) / 2 - .05, (k - 1) * w + (i % 2 ? .05 : -.05), rot, 0, .09)); } }
  return merge(parts);
}
