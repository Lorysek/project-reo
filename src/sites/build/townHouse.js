// The buildings of a dense town (params.urbanCore; DESIGN.md §8.0.3): the two-storey timber town house, the small sheds and the
// fences of the yards behind the rows, and the corner towers where the wall of a town on both banks meets the river. Local frames:
// the front (the door) toward +z, y 0 at the floor. No world imports.
import * as THREE from 'three';
import { hash2 } from '../../utils/noise.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { roofParts } from './houseParts.js';
import { LOOK, withRoof } from './look.js';

const box = (w, h, d, col, x, y, z, rx = 0, ry = 0, rz = 0, v = .06) => paint(new THREE.BoxGeometry(w, h, d), col, M4(x, y, z, rx, ry, rz), v);
const DARK = '#2A1E14';

// H: a plan's row house of type 'town' (sites/rows.js): w (the front), d, ground, upper (the storeys' heights), pitch, gable (its gable
// to the street, else its eaves), over (the upper floor's overhang at the front), frame ('log' | 'timber': the ground floor), roof
// ('thatch' | 'shingle'), v ('narrow' | 'middle' | 'broad'), a (its own number), foot (the footing's depth below the floor)
// → { geo, yR (the ridge's height) }
export function townHouseGeometry(H) {
  const parts = [], { w, d, over } = H, g = H.ground * LOOK.wall, u = H.upper * LOOK.wall, seed = Math.round(H.a) + 1, pick = k => hash2(seed, k), W2 = w - .16;   // W2: the walls stand .08 inside the plot: shared walls do not flicker
  const base = .16, y1 = base + g, y2 = y1 + .2, top = y2 + u, foot = H.foot || .5, plank = pick(1) < .5;   // the upper floor: planked, or a timber frame filled with daub
  parts.push(box(w - .06, foot + base, d + .04, C.greyB, 0, (base - foot) / 2, 0, 0, 0, 0, .12));   // the stone footing
  // the ground floor
  const doorX = (H.v === 'narrow' ? .5 : H.v === 'middle' ? .24 : .02) * (pick(2) < .5 ? -1 : 1) * (W2 / 2 - .75), zF = d / 2;
  if (H.frame === 'log') { const n = Math.max(4, Math.round(g / .42)), lh = g / n;
    parts.push(box(W2 - .12, g, d - .2, C.daub, 0, base + g / 2, 0));
    for (let k = 0; k < n; k++) { const c = k % 2 ? C.woodLight : C.wood, y = base + (k + .5) * lh;
      for (const s of [1, -1]) parts.push(paint(new THREE.CylinderGeometry(lh * .52, lh * .52, W2 - .02, 5), c, M4(0, y, s * (d / 2 - .14), 0, 0, Math.PI / 2)), paint(new THREE.CylinderGeometry(lh * .5, lh * .5, d + .1, 5), c, M4(s * (W2 / 2 - .13), y + (k < n - 1 ? lh / 2 : 0), 0, Math.PI / 2, 0, 0))); }
  } else {
    parts.push(box(W2 - .1, g, d - .12, C.daub, 0, base + g / 2, 0, 0, 0, 0, .04));
    frame(parts, W2, g, base, zF - .04, H.v === 'broad' ? 4 : 3, seed, doorX); frame(parts, W2, g, base, -zF + .04, 3, seed + 3);
    for (const s of [1, -1]) parts.push(box(.18, .2, d - .1, C.wood, s * (W2 / 2 - .08), y1 - .1, 0)); }
  // the upper floor on its joists, over the street by `over`
  const du = d + over, zu = over / 2, zU = d / 2 + over;
  parts.push(box(W2, .2, du, C.wood, 0, y1 + .1, zu));
  for (let k = 0, n = Math.max(3, Math.round(w / .95)); k < n; k++) parts.push(box(.17, .2, .42, C.woodLight, -W2 / 2 + .2 + k * (W2 - .4) / (n - 1), y1 - .03, zF + over * .5 - .02));   // the joists' ends under it
  if (plank) { const n = Math.round(W2 / .42);
    parts.push(box(W2 - .08, u, du - .08, C.wood, 0, y2 + u / 2, zu));
    for (const s of [1, -1]) for (let k = 0; k < n; k++) parts.push(box(W2 / n - .03, u, .07, (k + seed) % 3 ? C.woodLight : C.wood, -W2 / 2 + (k + .5) * W2 / n, y2 + u / 2, zu + s * (du / 2 - .02), 0, 0, 0, .1));
    for (const sx of [1, -1]) for (const sz of [1, -1]) parts.push(box(.2, u, .2, C.wood, sx * (W2 / 2 - .08), y2 + u / 2, zu + sz * (du / 2 - .06)));
  } else { parts.push(box(W2 - .1, u, du - .12, C.daub, 0, y2 + u / 2, zu, 0, 0, 0, .04)); frame(parts, W2, u, y2, zU - .04, H.v === 'broad' ? 5 : 3, seed + 7, null, true); frame(parts, W2, u, y2, zu - du / 2 + .04, 3, seed + 9); }
  parts.push(box(W2 + .06, .18, .2, C.wood, 0, top - .02, zU - .06), box(W2 + .06, .18, .2, C.wood, 0, top - .02, zu - du / 2 + .06));   // the wall plates
  for (const s of [1, -1]) parts.push(box(.18, .18, du, C.wood, s * (W2 / 2 - .07), top - .02, zu));
  // the door to the street, a stone step before it, a window beside it where there is room
  parts.push(box(.95, 1.72, .1, C.woodDark || C.wood, doorX, base + .86, zF + .02), box(.13, 1.9, .2, C.woodLight, doorX - .54, base + .95, zF + .03), box(.13, 1.9, .2, C.woodLight, doorX + .54, base + .95, zF + .03),
    box(1.32, .16, .22, C.woodLight, doorX, base + 1.86, zF + .04), box(1.15, .16, .4, C.greyA, doorX, .04, zF + .2, 0, 0, 0, .1), box(.07, .07, .06, C.iron || C.greyB, doorX + .3, base + .9, zF + .09));
  const win = (x, y, z, s = 1, open = .5) => { parts.push(box(.46, .56, .08, DARK, x, y, z), box(.6, .09, .12, C.woodLight, x, y - .32, z + s * .02), box(.6, .09, .12, C.woodLight, x, y + .32, z + s * .02));
    for (const t of [1, -1]) parts.push(box(.27, .58, .05, C.woodLight, x + t * (.27 + .12 * Math.cos(open)), y, z + s * (.05 + .12 * Math.sin(open)), 0, -t * s * open, 0, .08)); };   // two shutters, standing open
  const gx = doorX > 0 ? doorX - 1.35 : doorX + 1.35; if (Math.abs(gx) < W2 / 2 - .5) win(gx, base + g * .6, zF + .03);
  if (H.v === 'broad') win(-gx, base + g * .6, zF + .03);
  const nw = H.v === 'narrow' ? 1 : H.v === 'middle' ? 2 : 3; for (let k = 0; k < nw; k++) win(nw === 1 ? 0 : (k / (nw - 1) - .5) * (W2 - 1.5), y2 + u * .54, zU + .03, 1, .35 + .5 * pick(20 + k));
  win(0, y2 + u * .54, zu - du / 2 - .03, -1, .4);
  // the steep roof: its gable to the street (the ridge along z), or its eaves
  const ridge = withRoof(H.roof, () => { const rp = [], P = H.pitch + LOOK.pitch, gab = plank ? C.daub : C.wood; let yR;
    if (H.gable) yR = roofParts(du, W2, top, P, .24, rp, gab, seed, .42); else yR = roofParts(W2, du, top, P, .5, rp, gab, seed, .14);
    if (LOOK.roof.kind === 'shingle') courses(rp, H.gable ? du + .84 : W2 + .28, (H.gable ? W2 : du) / 2, H.gable ? .24 : .5, top, P);
    for (const q of rp) parts.push(H.gable ? q.applyMatrix4(M4(0, 0, zu, 0, -Math.PI / 2, 0)) : q.applyMatrix4(M4(0, 0, zu)));
    return yR; });
  if (H.gable) { const h = ridge - top, z = zU + .1; parts.push(box(.36, .5, .08, DARK, 0, top + h * .38, z), box(.52, .08, .1, C.woodLight, 0, top + h * .38 - .28, z), box(.52, .08, .1, C.woodLight, 0, top + h * .38 + .28, z));   // the loft's hatch
    parts.push(box(W2 * .52, .13, .1, C.woodLight, 0, top + h * .64 - .2, z - .02)); }
  return { geo: merge(parts), yR: ridge };
}
// a timber frame on a wall's face at z: posts, a sill and a head, a brace in the end panels
function frame(parts, w, h, y0, z, n, seed, doorX = null, braces = true) {
  for (const y of [y0 + .08, y0 + h - .08]) parts.push(box(w, .17, .17, C.wood, 0, y, z));
  for (let k = 0; k < n; k++) { const x = -w / 2 + .09 + k * (w - .18) / (n - 1); if (doorX != null && Math.abs(x - doorX) < .5) continue; parts.push(box(.17, h, .17, C.wood, x, y0 + h / 2, z)); }
  if (!braces) return; const pw = (w - .18) / (n - 1), a = Math.atan2(h - .3, pw - .1), l = Math.hypot(h - .3, pw - .1);
  for (const s of [1, -1]) { const x = s * (w / 2 - .09 - pw / 2); if (doorX != null && Math.abs(x - doorX) < pw / 2 + .5) continue; if (hash2(seed, 40 + s) < .75) parts.push(box(l, .12, .12, C.wood, x, y0 + h / 2, z, 0, 0, s * a)); }
}
// rows of shingles on both slopes: a thin raised edge along each course
function courses(parts, len, half, ov, top, pitchDeg) {
  const a = pitchDeg * Math.PI / 180, ta = Math.tan(a), th = LOOK.roof.th, n = Math.max(3, Math.round((half + ov) / Math.cos(a) / .62));
  for (const s of [1, -1]) for (let k = 0; k < n; k++) { const f = (k + .5) / n, z = f * (half + ov), y = top + (half - z) * ta;
    parts.push(paint(new THREE.BoxGeometry(len, .05, .13), k % 2 ? C.thatch : C.thatchUnder, M4(0, y + Math.cos(a) * (th + .01), s * (z + Math.sin(a) * (th + .01)), s * a, 0, 0), .08)); }
}

// a small shed in a yard: plank walls, open toward the yard, a lean-to roof falling to the back. Q: { w, d, a, foot }
export function yardShedGeometry(Q) {
  const parts = [], { w, d } = Q, h1 = 1.95, h0 = 1.45, foot = Q.foot || .3, a = Math.atan2(h1 - h0, d);
  parts.push(box(w, foot, d, C.greyB, 0, .05 - foot / 2, 0, 0, 0, 0, .1), box(w, h0, .08, C.wood, 0, h0 / 2, -d / 2 + .05));
  for (const s of [1, -1]) parts.push(box(.08, h0, d - .1, C.woodLight, s * (w / 2 - .05), h0 / 2, 0), box(.13, h1, .13, C.wood, s * (w / 2 - .07), h1 / 2, d / 2 - .07));
  const n = 5, sl = Math.hypot(d + .5, h1 - h0) + .1; for (let i = 0; i < n; i++) parts.push(box((w + .4) / n - .02, .08, sl, i % 2 ? C.woodLight : C.wood, -(w + .4) / 2 + (i + .5) * (w + .4) / n, (h0 + h1) / 2 + .1, 0, -a, 0, 0, .1));
  if (hash2(Q.a, 3) < .5) for (let i = 0; i < 3; i++) parts.push(paint(new THREE.CylinderGeometry(.13, .13, w * .55, 5), i % 2 ? C.wood : C.woodLight, M4(0, .16 + (i === 2 ? .23 : 0), -d / 2 + .3 + (i % 2) * .28, 0, 0, Math.PI / 2)));
  else parts.push(box(w * .5, .55, d * .4, C.straw, 0, .3, -d * .18, 0, .1, 0, .1));   // firewood, or a heap of straw
  return merge(parts);
}
// a yard's low wattle fence: along its back and the back half of its sides (open toward the house). at(lx, lz) → the ground there
export function yardFenceGeometry(Y, at) {
  const parts = [], hw = Y.w / 2, hd = Y.d / 2, run = [[-hw, 0], [-hw, -hd], [hw, -hd], [hw, 0]];
  for (let s = 0; s < 3; s++) { const [x0, z0] = run[s], [x1, z1] = run[s + 1], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 1.1)), P = Array.from({ length: n + 1 }, (_, i) => { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n; return [x, at(x, z), z]; });
    P.forEach(([x, y, z], i) => { parts.push(paint(new THREE.CylinderGeometry(.045, .055, 1, 4), C.wood, M4(x, y + .45, z)));
      if (i < n) { const [xb, yb, zb] = P[i + 1], l = Math.hypot(xb - x, zb - z), ry = -Math.atan2(zb - z, xb - x), rz = Math.atan2(yb - y, l); for (const h of [.3, .62]) parts.push(box(Math.hypot(l, yb - y), .2, .05, C.woodLight, (x + xb) / 2, (y + yb) / 2 + h, (z + zb) / 2, 0, ry, rz, .1)); } }); }
  return merge(parts);
}

// a plank fence between two fronts of a row, sometimes with a wicket: Q: { w }; at(lx) → the ground along it
export function closerGeometry(Q, seed, at) {
  const parts = [], n = Math.max(2, Math.round(Q.w / .24)), door = Q.w > 1.3 && hash2(seed, 5) < .7 ? Math.floor(n / 2) : -9;
  for (let i = 0; i < n; i++) { const x = -Q.w / 2 + (i + .5) * Q.w / n, h = Math.abs(i - door) <= 1 ? 1.62 : 1.78 + hash2(i, seed) * .16, y = at(x); parts.push(box(Q.w / n - .02, h, .07, Math.abs(i - door) <= 1 ? C.wood : i % 3 ? C.woodLight : C.wood, x, y + h / 2 - .05, 0, 0, 0, 0, .1)); }
  const y0 = at(-Q.w / 2), y1 = at(Q.w / 2), rz = Math.atan2(y1 - y0, Q.w); for (const h of [.45, 1.35]) parts.push(box(Q.w, .1, .06, C.wood, 0, (y0 + y1) / 2 + h, -.06, 0, 0, rz));
  return merge(parts);
}

// the tower at a wall's end on the river's bank: a stone base down to the water, log walls, a covered look-out. K: K.bothBanks.corner
export function cornerTowerGeometry(K) {
  const parts = [], B = K.half, h = K.wallH, lh = .34, n = Math.round(h / lh), pal = C.palisade;
  parts.push(box(2 * B + .5, K.footing + .7, 2 * B + .5, C.greyB, 0, .7 - (K.footing + .7) / 2, 0, 0, 0, 0, .14), box(2 * B + .7, .16, 2 * B + .7, C.greyA, 0, .74, 0, 0, 0, 0, .1));
  for (let i = 0; i < 14; i++) { const s = i % 4, t = (hash2(i, 5) - .5) * 2 * B, y = -.6 + hash2(i, 6) * 1.1, e = B + .27, [x, z, ry] = s === 0 ? [t, e, 0] : s === 1 ? [e, t, Math.PI / 2] : s === 2 ? [t, -e, 0] : [-e, t, Math.PI / 2]; parts.push(box(.5 + hash2(i, 7) * .3, .3, .1, C.greyA, x, y, z, 0, ry, 0, .16)); }   // stones of the base
  for (let k = 0; k < n; k++) { const y = .82 + (k + .5) * lh, c = pal[k % pal.length]; for (const s of [1, -1]) parts.push(box(2 * B + .3, lh * .92, .24, c, 0, y + (k % 2) * .02, s * B), box(.24, lh * .92, 2 * B + .3, c, s * B, y, 0)); }
  const y0 = .82 + n * lh, G = B + .32; parts.push(box(2 * G, .18, 2 * G, C.wood, 0, y0 + .09, 0));
  for (const s of [1, -1]) { parts.push(box(2 * G, .75, .1, pal[0], 0, y0 + .55, s * G), box(.1, .75, 2 * G, pal[1 % pal.length], s * G, y0 + .55, 0)); for (const t of [1, -1]) parts.push(box(.17, 1.75, .17, C.wood, s * G, y0 + 1.05, t * G)); }
  parts.push(box(2 * G + .1, .14, 2 * G + .1, C.wood, 0, y0 + 1.95, 0));
  const R = G * Math.SQRT2 + .45, H = 2.1; parts.push(paint(new THREE.ConeGeometry(R, H, 4, 2), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.shingle).multiplyScalar(.86 + hash2(Math.round(cx * 9 + cy * 31), Math.round(cz * 9)) * .3), M4(0, y0 + 2 + H / 2, 0, 0, Math.PI / 4, 0), .1), paint(new THREE.OctahedronGeometry(.13, 0), C.woodLight, M4(0, y0 + 2 + H + .1, 0)));
  parts.push(box(.7, 1.3, .1, DARK, 0, .82 + .65, -B - .1));   // its door, from the wall's inner side
  return merge(parts);
}
