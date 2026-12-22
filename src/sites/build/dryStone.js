// Dry-stone work (DESIGN.md §8.0.8): field stones laid flat without mortar in uneven courses. A face is any surface with a length and two
// edges; it is filled with single stones (a front, a top, two sides: 8 triangles each) standing out of a dark backing by different amounts,
// so the joints read as shadow. A block is four such faces with a slight batter and flat stones on top. Draws from the current stream.
// Colours: C.stoneWall, C.stoneWallJoint, C.moss (a site's style may replace them). No world imports.
import * as THREE from 'three';
import { pickR, rand, rr } from '../../utils/random.js';
import { C } from '../../world/constants.js';

const _c = new THREE.Color();

// collects triangles: one geometry per key (keyOf(x, z): the world's chunks; without it a single geometry)
export class StoneSink {
  constructor(keyOf = null) { this.keyOf = keyOf; this.lists = new Map(); }
  quad(a, b, c, d, col, shade = 1) {   // a → b → c → d, counter-clockwise seen from outside
    const k = this.keyOf ? this.keyOf(a[0], a[2]) : 0; let L = this.lists.get(k); if (!L) this.lists.set(k, L = { pos: [], col: [], x: a[0], z: a[2] });
    L.pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let t = 0; t < 2; t++) { const s = shade * (1 + (rand() - .5) * .09); for (let i = 0; i < 3; i++) L.col.push(col.r * s, col.g * s, col.b * s); }
  }
  // → [{ geo, x, z }] (x, z: a point of it, for its chunk)
  build() { return [...this.lists.values()].map(L => { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(L.pos, 3)); geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.Float32BufferAttribute(L.col, 3)); return { geo, x: L.x, z: L.z }; }); }
}

export const stoneColour = moss => { const c = _c.copy(pickR(C.stoneWall)); if (rand() < moss) c.lerp(C.moss, rr(.3, .65)); return c.multiplyScalar(rr(.9, 1.1)); };

// F: { L: its length, y0(u), y1(u): its lower and upper edge, at(u, y, out) → [x, y, z] (out: outward from the face) }
// K: { height, length: [a, b], depth: [a, b], moss }; back: how far the stones reach in behind the face
export function dryStoneFace(sink, F, K, { back = .14 } = {}) {
  const L = F.L, N = Math.max(2, Math.ceil(L / 3)); let H = 0; for (let i = 0; i <= N; i++) H += (F.y1(L * i / N) - F.y0(L * i / N)) / (N + 1); if (!(H > .05) || L < .1) return;
  const n = Math.max(1, Math.round(H / K.height)), v = Array.from({ length: n + 1 }, (_, k) => (k + (k && k < n ? rr(-.2, .2) : 0)) / n);
  // which way round is outward: u × up against the face's own outward direction
  const um = L / 2, ym = (F.y0(um) + F.y1(um)) / 2, p = F.at(um, ym, 0), pu = F.at(Math.min(L, um + .1), ym, 0), po = F.at(um, ym, .2);
  const flip = (pu[0] - p[0]) * (po[2] - p[2]) - (pu[2] - p[2]) * (po[0] - p[0]) < 0;
  const quad = (a, b, c, d, col, s) => flip ? sink.quad(b, a, d, c, col, s) : sink.quad(a, b, c, d, col, s);
  for (let i = 0, m = Math.max(1, Math.ceil(L / .45)); i < m; i++) { const a = L * i / m, b = L * (i + 1) / m; quad(F.at(a, F.y0(a), -.09), F.at(b, F.y0(b), -.09), F.at(b, F.y1(b) - .02, -.09), F.at(a, F.y1(a) - .02, -.09), C.stoneWallJoint); }   // (short pieces: at an inward bend a long one would stand out before the stones)
  for (let k = 0; k < n; k++) for (let u = -rr(0, K.length[0]); u < L - .01;) {
    let u1 = u + rr(K.length[0], K.length[1]) * (k === 0 ? 1.2 : 1); if (L - u1 < K.length[0] * .6) u1 = L; const a = Math.max(0, u) + .02, b = Math.min(L, u1) - .02; u = u1; if (b - a < .1) continue;
    const m = (a + b) / 2, y0 = F.y0(m), h = F.y1(m) - y0, ya = y0 + h * v[k] + .018, yb = y0 + h * v[k + 1] - .012, o = rr(K.depth[0], K.depth[1]), j = () => rr(-.028, .028);   // each stone lies level: on a slope the courses step
    const A = [a + j(), ya + j() * .6, o + j()], B = [b + j(), ya + j() * .6, o + j()], T = [b + j(), yb + j() * .7, o + j() - .02], D = [a + j(), yb + j() * .7, o + j() - .02], P = q => F.at(Math.min(L, Math.max(0, q[0])), q[1], q[2]), I = q => F.at(Math.min(L, Math.max(0, q[0])), q[1], -back);
    const col = stoneColour(K.moss * (k <= 1 || k === n - 1 ? 1.8 : 1)).clone(), fa = P(A), fb = P(B), ft = P(T), fd = P(D), ia = I(A), ib = I(B), it = I(T), id = I(D);
    quad(fa, fb, ft, fd, col); quad(fd, ft, it, id, col, 1.06); quad(ia, fa, fd, id, col, .94); quad(fb, ib, it, ft, col, .94); }
}

// a flat course of capping stones along a face's top: from `out` before it to `depth` behind it
export function copingStones(sink, F, K, { depth, height, out = .1 }) {
  const N = { L: F.L, y0: F.y1, y1: u => F.y1(u) + height, at: (u, y, o) => F.at(u, F.y1(Math.min(F.L, Math.max(0, u))), o).map((q, i) => i === 1 ? y : q) };
  dryStoneFace(sink, N, { ...K, height, length: [K.length[0] * 1.3, K.length[1]], depth: [out - .05, out + .06], moss: K.moss * 1.6 }, { back: depth });
}

// a block x0 … x1 by z0 … z1 (its size at the top), from y0 (a number, or per corner [−−, +−, ++, −+]) up to y1; batter: how much farther out its foot
// stands per unit of height, on the sides it is given for: { x0, x1, z0, z1 }; K: the courses
export function stoneBlock(sink, { x0, x1, z0, z1, y0, y1, batter = {} }, K) {
  const c = Array.isArray(y0) ? y0 : [y0, y0, y0, y0], lo = Math.min(...c), B = { x0: 0, x1: 0, z0: 0, z1: 0, ...batter }, g = (k, y) => B[k] * Math.max(0, y1 - y);
  const X0 = y => x0 - g('x0', y), X1 = y => x1 + g('x1', y), Z0 = y => z0 - g('z0', y), Z1 = y => z1 + g('z1', y), top = () => y1, mix = (a, b, t) => a + (b - a) * t;
  const face = (L, a, b, at) => dryStoneFace(sink, { L, y0: u => mix(a, b, u / L), y1: top, at }, K);
  face(x1 - x0, c[3], c[2], (u, y, o) => [mix(X0(y), X1(y), u / (x1 - x0)), y, Z1(y) + o]);
  face(x1 - x0, c[0], c[1], (u, y, o) => [mix(X0(y), X1(y), u / (x1 - x0)), y, Z0(y) - o]);
  face(z1 - z0, c[1], c[2], (u, y, o) => [X1(y) + o, y, mix(Z0(y), Z1(y), u / (z1 - z0))]);
  face(z1 - z0, c[0], c[3], (u, y, o) => [X0(y) - o, y, mix(Z0(y), Z1(y), u / (z1 - z0))]);
  const nx = Math.max(1, Math.round((x1 - x0) / .85)), nz = Math.max(1, Math.round((z1 - z0) / .7));   // the flat stones on top
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) { const a = mix(x0, x1, i / nx) + .015, b = mix(x0, x1, (i + 1) / nx) - .015, d = mix(z0, z1, k / nz) + .015, e = mix(z0, z1, (k + 1) / nz) - .015, y = y1 + rr(0, .05);
    sink.quad([a, y, e], [b, y, e], [b, y, d], [a, y, d], stoneColour(K.moss * 1.6).clone()); }
  return lo;
}
