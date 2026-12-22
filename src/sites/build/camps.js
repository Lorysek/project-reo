// The work camps (prefabs `lumbercamp`, `charcoal`; src/sites/camp.js plans them, DESIGN.md §8.0.9): shelters, log stacks, felled trees, stumps, the
// workplaces, the charcoal kilns, the fire with its pot. Everything solid of a camp is merged per chunk (one or two meshes); the flames
// are four small meshes, the smoke one instanced mesh (campSmoke.js). Things without a level pad lie on the slope as it is (lay()).
// Local frames as everywhere: w along x, d along z, a shelter's opening toward +z. Colours: the palette (a site's style may replace them).
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { pickR, rand, rr } from '../../utils/random.js';
import { lerp, smooth } from '../../utils/math.js';
import { hash2, vnoise } from '../../utils/noise.js';
import { M4, jitter, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { ChunkedMerge } from '../../world/chunks.js';
import { heightAt } from '../../world/worldData.js';
import { GN, cellCenter, forCircle, markBlocked, markOccupied, markRect, occupied } from '../../nav/grid.js';
import { logGeo } from './stoneWall.js';
import { campFires } from './firePits.js';
import { buildCampSmoke } from './campSmoke.js';

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0), DARK = '#1C1512';
const box = (w, h, d, col, x, y, z, rx = 0, ry = 0, rz = 0, v = .08) => paint(new THREE.BoxGeometry(w, h, d), col, M4(x, y, z, rx, ry, rz), v);

export function buildCamp(scene, P) {
  const statics = new ChunkedMerge(), smoke = [], K = P.K;
  for (const q of P.items) { const make = THINGS[q.kind](q, P), m = q.pad || UPRIGHT.has(q.kind) ? M4(q.x, heightAt(q.x, q.z), q.z, 0, q.ry, 0) : lay(q);
    for (const s of make.smoke || []) { const p = new THREE.Vector3(s[0], s[1], s[2]).applyMatrix4(m); smoke.push({ x: p.x, y: p.y, z: p.z, k: s[3] }); }
    statics.add(merge(make.parts), q.x, q.z, m);
    if (q.r) { markBlocked(q.x, q.z, q.r + (q.kind === 'stump' ? 0 : .1)); markOccupied(q.x, q.z, q.r + .5); } else { markRect(q.x, q.z, q.w / 2, q.d / 2, q.ry, .1); } }
  const F = P.fire, y = heightAt(F.x, F.z); statics.add(merge(fireParts()), F.x, F.z, M4(F.x, y, F.z, 0, rr(0, 6), 0)); markBlocked(F.x, F.z, F.r + .15); markOccupied(F.x, F.z, F.r + .8); smoke.push({ x: F.x, y: y + 1.1, z: F.z, k: .8 });
  const flames = [], m1 = new THREE.MeshBasicMaterial({ color: C.flameOuter }), m2 = new THREE.MeshBasicMaterial({ color: C.flameInner });
  for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(.2 - i * .035, .62 - i * .08, 5), i % 2 ? m2 : m1); f.position.set(F.x + rr(-.09, .09), y + .4, F.z + rr(-.09, .09)); f.rotation.y = rr(0, 6); scene.add(f); flames.push(f); }
  campFires.push({ id: P.id, flames });
  chips(statics, P); statics.build(scene); buildCampSmoke(scene, smoke, CONFIG.sites.campSmoke);
  // no grass on the trodden ground and the soot
  forCircle(P.x, P.z, P.ring.reach + 2, k => { const x = cellCenter(k % GN), z = cellCenter(Math.floor(k / GN)); if (P.trodden(x, z) > .55 || P.items.some(q => q.kind === 'kiln' && Math.hypot(x - q.x, z - q.z) < q.r + K.soot * .7)) occupied[k] = 1; });
}
const UPRIGHT = new Set(['stump', 'block', 'barrel', 'tools']);   // these stand straight on any ground
// a thing lying on the ground as it slopes: turned by ry, then tilted with the ground under its footprint
function lay(q) {
  const c = Math.cos(q.ry), s = Math.sin(q.ry), hw = (q.w || 2 * q.r) / 2, hd = (q.d || 2 * q.r) / 2, H = (lx, lz) => heightAt(q.x + lx * c + lz * s, q.z - lx * s + lz * c);
  const a = (H(hw, 0) - H(-hw, 0)) / (2 * hw), b = (H(0, hd) - H(0, -hd)) / (2 * hd), n = new THREE.Vector3(-a, 1, -b).normalize(), Q = new THREE.Quaternion().setFromAxisAngle(UP, q.ry).multiply(new THREE.Quaternion().setFromUnitVectors(UP, n));
  return new THREE.Matrix4().compose(new THREE.Vector3(q.x, (H(hw, 0) + H(-hw, 0) + H(0, hd) + H(0, -hd)) / 4 - .02, q.z), Q, new THREE.Vector3(1, 1, 1));
}

/* ---------- wood ---------- */
// a log with its bark on and fresh cuts at its ends, along x from the middle (x, y, z), turned by ry in the plane
function barkLog(len, r, x, y, z, { ry = 0, rz = 0, r1 = r, sides = 7, bark = pickR([C.bark, C.wood, C.woodLight]) } = {}) {
  const g = paint(new THREE.CylinderGeometry(r1, r, len, sides), (cx, cy, cz, nx, ny, nz, o) => o.copy(Math.abs(ny) > .9 ? C.cutWood : bark), M4(0, 0, 0, 0, rr(0, 6), 0), .09);
  return g.applyMatrix4(M4(0, 0, 0, 0, 0, -Math.PI / 2)).applyMatrix4(M4(x, y, z, 0, ry, rz));
}
// a split billet standing or lying: a three-sided piece, bark on one side
const billet = (len, r, m) => paint(new THREE.CylinderGeometry(r, r, len, 3), (cx, cy, cz, nx, ny, nz, o) => o.copy(rand() < .5 ? C.cutWood : C.woodLight), m, .12);
// courses of bark or turf slabs over a sloping roof: along x over len, from the line (y0, z0) at the eave to (y1, z1) at the top
function slabs(parts, len, [y0, z0], [y1, z1], rows, cols, colour, th = .07, rag = .12) {
  const dy = y1 - y0, dz = z1 - z0, L = Math.hypot(dy, dz), rx = Math.atan2(-dy, dz), ny = Math.abs(dz) / L, nz = -Math.sign(dz) * dy / L;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const t = (r + .5) / rows, lift = (rows - r) * .012 + rr(0, .03) + th / 2, w = len / cols; 
    parts.push(box(w * rr(1.02, 1.1), th, L / rows * rr(1.12, 1.28), colour(t), -len / 2 + (c + .5) * w + rr(-.03, .03), lerp(y0, y1, t) + ny * lift, lerp(z0, z1, t) + nz * lift, rx + rr(-.03, .03), 0, rr(-.04, .04) * rag / .12, .1)); }
}
const barkTone = () => pickR([C.bark, C.wood, C.bark, C.woodLight]).clone().multiplyScalar(rr(.85, 1.1)), turfTone = t => C.turf.clone().lerp(C.kilnEarth, rand() < .3 ? .6 : rr(0, .3)).multiplyScalar(rr(.85, 1.08));

/* ---------- the shelters ---------- */
function leanTo(q) {   // open toward the fire: a low log wall at the back, log sides, a bark roof on poles
  const { w, d } = q, parts = [], hf = 2.35, hb = .85, X = w / 2 - .2, zf = d / 2 - .25, zb = -d / 2 + .3, top = z => lerp(hb, hf, (z - zb) / (zf - zb));
  for (const s of [-1, 1]) { parts.push(logGeo([s * X, -.2, zf], [s * X, hf, zf], .1, C.wood, 6), logGeo([s * X, -.2, zb], [s * X, hb, zb], .1, C.wood, 6));
    for (let k = 0, y = .14; y < hf - .2; k++, y += .27) { const z0 = zb + Math.max(0, (y + .12 - hb) / (hf - hb)) * (zf - zb), z1 = zf - (k % 3) * .06; if (z1 - z0 < .3) break; parts.push(logGeo([s * (X + .02), y, z0 - .1], [s * (X + .02), y, z1], .135, k % 2 ? C.woodLight : C.wood, 6)); } }
  for (let y = .14; y < hb; y += .27) parts.push(barkLog(w - .1, .135, 0, y, zb, { sides: 6 }));
  parts.push(logGeo([-X - .25, hf, zf], [X + .25, hf, zf], .1, C.woodLight, 6), logGeo([-X - .2, hb, zb], [X + .2, hb, zb], .09, C.woodLight, 6));
  for (let i = 0; i < 5; i++) { const x = lerp(-X, X, i / 4); parts.push(logGeo([x, top(zb - .25) + .1, zb - .25], [x, top(zf + .3) + .1, zf + .3], .06, C.wood)); }
  slabs(parts, w + .2, [top(zb - .3) + .16, zb - .3], [top(zf + .35) + .16, zf + .35], 4, 5, barkTone);
  for (const z of [zb + .5, zf - .3]) parts.push(logGeo([-w / 2 - .02, top(z) + .33, z], [w / 2 + .02, top(z) + .33, z], .05, C.woodLight));   // poles that hold the bark down
  parts.push(box(w - 1, .16, 1.15, C.straw, 0, .08, zb + .85, 0, 0, 0, .14), box(1.15, .1, .9, C.hide, -.45, .2, zb + .85, 0, .12, 0), box(.95, .09, .8, C.hideDark, .7, .2, zb + .9, 0, -.2, 0));   // a bed of straw and hides
  parts.push(box(.5, .34, .36, C.woodLight, X - .45, .18, zf - .75, 0, .2, 0));
  return { parts };
}
function hideTent(q) {   // two poles crossed at each end, a ridge pole, hides sewn together over them, open at the front
  const { w, d } = q, parts = [], h = 2.05, X = w / 2 - .12, zf = d / 2 - .2, zb = -d / 2 + .2, n = 4, tone = [C.hideTent, C.hide, C.hideTent, C.hideInner, C.hideTent];
  for (const z of [zf, zb]) for (const s of [-1, 1]) parts.push(logGeo([s * X, -.1, z], [-s * .16, h + .38, z], .055, C.wood));
  parts.push(logGeo([0, h, zb - .15], [0, h, zf + .2], .06, C.woodLight));
  for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(1, 1, n, 3), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) + .5, v = p.getY(i) + .5, sag = Math.sin(Math.PI * v) * .11 * (1 - Math.abs(Math.cos(Math.PI * u * 2)) * .5); p.setXYZ(i, s * (lerp(X + .06, .02, v) - sag), lerp(.03, h + .07, v) - sag * .3, lerp(zb, zf, u)); }
    const col = (cx, cy, cz, nx, ny, nz, o) => { const k = Math.floor((cz - zb) / (zf - zb) * n) * 2 + (cy > h * .36 ? 1 : 0) + (s > 0 ? 3 : 0); o.copy(tone[((k % 5) + 5) % 5]).multiplyScalar(cy < .5 ? .84 : 1); };
    const back = g.clone(), ix = back.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]];   // seen from both sides
    parts.push(paint(g, col, null, .06), paint(back, col, null, .06));
    for (const z of [zb + .2, 0, zf - .2]) parts.push(logGeo([s * (X + .08), .16, z], [s * (X + .02), -.1, z], .035, C.woodLight, 4)); }
  const tri = (z, col, x0 = -X, x1 = X, y1 = h, fold = 0) => { const g = new THREE.BufferGeometry(), a = [x0, .02, z], b = [x1, .02, z + fold], c = [0, y1, z]; g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...b, ...a, ...c], 3)); g.computeVertexNormals(); parts.push(paint(g, col, null, .05)); };
  tri(zb, C.hideTent); tri(zf - .02, C.hide, -X, -X * .35, h, .3); tri(zf - .02, C.hideTent, X * .42, X, h, -.02); tri(zf - .55, DARK, -X * .74, X * .74, h * .8);
  parts.push(box(w * .5, .12, d * .5, C.hideDark, 0, .06, zf - .5));
  return { parts };
}
function logHut(q) {   // a small cabin of round logs with a bark roof
  const { w, d } = q, parts = [], W = w - .5, D = d - .5, lh = .29, n = 6, top = n * lh, rise = 1.15;
  for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const y = (k + .5) * lh; if (s > 0 && k < 5) for (const e of [-1, 1]) parts.push(barkLog(W / 2 - .28, .155, e * (W / 4 + .28), y, D / 2, { sides: 6 })); else parts.push(barkLog(W + .42, .155, 0, y, s * D / 2, { sides: 6 }));
    parts.push(barkLog(D + .42, .155, s * W / 2, y + (k < n - 1 ? lh / 2 : 0), 0, { ry: Math.PI / 2, sides: 6 })); }
  parts.push(box(W - .2, top, D - .25, DARK, 0, top / 2, -.06, 0, 0, 0, .02), box(.1, 1.45, .14, C.woodLight, -.45, .72, D / 2 + .08), box(.1, 1.45, .14, C.woodLight, .45, .72, D / 2 + .08), box(.52, 1.36, .07, C.wood, .66, .7, D / 2 + .22, 0, .25, 0));
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) parts.push(barkLog((D + .1) * (1 - (k + .4) / 4.2), .13, s * W / 2, top + (k + .5) * .27, 0, { ry: Math.PI / 2, sides: 5 }));   // the gables
  for (const s of [-1, 1]) slabs(parts, w - .02, [top - .16, s * (d / 2 - .05)], [top + rise, s * .02], 4, 5, barkTone);
  parts.push(barkLog(w + .02, .1, 0, top + rise + .1, 0, { sides: 6 })); for (const s of [-1, 1]) parts.push(logGeo([-w / 2 + .05, top + rise * .42, s * D * .36], [w / 2 - .05, top + rise * .42, s * D * .36], .05, C.woodLight));
  return { parts };
}
function turfHut(q) {   // the roof down to the ground under turf, its front of split logs
  const { w, d } = q, parts = [], h = 2.15, W = w - .3, zf = d / 2 - .3, zb = -d / 2 + .1, L = zf - zb, m = M4(0, 0, (zf + zb) / 2, 0, Math.PI / 2, 0), roof = [];
  for (const s of [-1, 1]) slabs(roof, L + .1, [.05, s * W / 2], [h, s * .03], 5, 4, turfTone, .17, .2);
  parts.push(...roof.map(g => g.applyMatrix4(m)));
  for (let i = 0; i < 9; i++) { const x = lerp(-W / 2 + .3, W / 2 - .3, i / 8), y = h * (1 - Math.abs(x) / (W / 2)) - .05; if (Math.abs(x) < .4) continue; for (const z of [zf - .08, zb + .08]) if (y > .2) parts.push(logGeo([x, -.05, z], [x, y, z], .15, i % 2 ? C.woodLight : C.wood, 6)); }
  for (const x of [-.32, 0, .32]) parts.push(logGeo([x, -.05, zb + .08], [x, h * (1 - Math.abs(x) / (W / 2)) - .05, zb + .08], .15, C.wood, 6));
  parts.push(box(.9, 1.35, .08, DARK, 0, .68, zf - .2, 0, 0, 0, .02), box(1.05, .12, .18, C.woodLight, 0, 1.42, zf - .02), box(.34, 1.3, .06, C.wood, -.48, .66, zf + .08, 0, -.5, 0), box(.6, .4, .1, C.wood, 0, 1.68, zf - .1));
  for (const s of [-1, 1]) parts.push(logGeo([s * (W / 2 + .02), -.05, zf + .06], [-s * .15, h + .32, zf + .06], .065, C.woodLight));
  parts.push(barkLog(L + .2, .09, 0, h + .16, (zf + zb) / 2, { ry: Math.PI / 2, sides: 5 }));
  return { parts };
}

/* ---------- the woodcutters' things ---------- */
const axe = (x, y, z, ry, lean) => { const m = M4(x, y, z, 0, ry, 0); return [box(.045, .82, .05, C.woodLight, .1, .36, 0, 0, 0, -lean), box(.3, .17, .05, C.iron, -.03, 0, 0, 0, 0, -lean), box(.06, .22, .04, C.metal, -.17, .02, 0, 0, 0, -lean)].map(g => g.applyMatrix4(m)); };
function stack({ w, d, rows = 3 }) {   // felled logs between stakes
  const parts = [], r = .225, n = 4;
  for (let k = 0; k < rows; k++) for (let i = 0; i < n - k; i++) { const q = r * rr(.86, 1.04); parts.push(barkLog(w - rr(0, .4), q, rr(-.1, .1), r + k * r * 1.72, (i - (n - k - 1) / 2) * r * 2.02, { r1: q * rr(.82, .95), ry: rr(-.012, .012) + (rand() < .5 ? Math.PI : 0) })); }
  for (const x of [-w * .32, w * .32]) for (const s of [-1, 1]) parts.push(logGeo([x, -.15, s * (d / 2 - .06)], [x, .95, s * (d / 2 - .01)], .055, C.woodLight));
  return { parts };
}
function felled({ w, d }) {   // a felled spruce: the trunk cut at −x, its lower branches lopped, the crown still on
  const parts = [], r = .27, len = w - .5, x0 = -w / 2, from = rr(.34, .46), crown = 6, y = .32, col = C.conifer.clone().lerp(C.dry, .22);
  parts.push(barkLog(len, r, x0 + len / 2, y, 0, { r1: .07, bark: C.bark, rz: .015 }), paint(new THREE.ConeGeometry(r * .85, .3, 7), C.cutWood, M4(x0 - .06, y, 0, 0, 0, Math.PI / 2), .05));
  for (let i = 0; i < 6; i++) { const t = rr(.1, from), a = rr(-1.3, 1.3), l = rr(.18, .34); parts.push(logGeo([x0 + t * len, y, 0], [x0 + t * len + .08, y + Math.cos(a) * (r + l), Math.sin(a) * (r + l)], .035, C.wood, 4)); }   // stubs
  for (let k = 0; k < crown; k++) { const t = lerp(from + .06, 1, k / (crown - 1)), R = lerp(d * .47, .3, k / (crown - 1)), l = len * (1 - from) / crown * 1.9, g = jitter(new THREE.ConeGeometry(R, l, 8, 1), .2, k + 3);
    parts.push(paint(g, (cx, cy, cz, nx, ny, nz, o) => o.copy(col).multiplyScalar(ny < -.5 ? .62 : 1 + (k % 2) * .08), M4(Math.min(x0 + t * len, w / 2 - l * .5 + .05), Math.max(y, R * .5), 0, 0, 0, -Math.PI / 2, .62, 1, 1), .1)); }
  for (let i = 0; i < 4; i++) { const x = x0 + rr(.12, .42) * len, s = i % 2 ? 1 : -1; parts.push(paint(jitter(new THREE.ConeGeometry(.24, .95, 5), .1, i), col, M4(x, .13, s * rr(.55, .85), 0, rr(-.5, .5), Math.PI / 2, .5, 1, 1), .12)); }   // lopped branches
  return { parts };
}
const cone = (r0, r1, h, n, col, x, y, z) => paint(new THREE.CylinderGeometry(r1, r0, h, n), (cx, cy, cz, nx, ny, nz, o) => o.copy(ny > .9 ? C.cutWood : col), M4(x, y, z, 0, rr(0, 6), 0), .09);
function block({ r }) {   // the chopping block, the axe in it, a billet on the ground
  const parts = [cone(.36, .33, .52, 8, C.bark, 0, .26, 0), ...axe(.05, .56, 0, rr(0, 6), .42)];
  for (let i = 0; i < 3; i++) { const a = rr(0, 6); parts.push(billet(.34, .09, M4(Math.cos(a) * r * .8, .06, Math.sin(a) * r * .8, Math.PI / 2, 0, rr(0, 3)))); }
  return { parts };
}
function sawhorse({ w, d }) {
  const parts = [], X = w * .3, Z = d / 2 - .14; for (const s of [-1, 1]) { for (const e of [-1, 1]) parts.push(logGeo([s * X, 0, e * Z], [s * X, 1.02, -e * Z * .52], .055, C.woodLight)); }
  parts.push(logGeo([-X, .36, 0], [X, .36, 0], .045, C.wood), barkLog(w - .1, .16, 0, .86, 0, {}));
  parts.push(cone(.17, .17, .26, 7, C.bark, w * .4, .13, d * .3), cone(.16, .16, .26, 7, C.bark, w * .36, .13, -d * .3), box(.02, .16, .9, C.metal, -.1, 1.06, 0), box(.05, .2, .06, C.wood, -.1, 1.1, .44), box(.05, .2, .06, C.wood, -.1, 1.1, -.44));   // cut rounds, the saw in its cut
  return { parts };
}
function wood({ w, d }) {   // split wood stacked between stakes
  const parts = [], s = .2, n = Math.floor((w - .24) / s), rows = 4; for (let k = 0; k < rows; k++) for (let i = 0; i < n; i++) { if (k === rows - 1 && rand() < .35) continue;
    parts.push(paint(new THREE.CylinderGeometry(.125, .125, d - rr(.06, .24), 3 + (i + k) % 3), (cx, cy, cz, nx, ny, nz, o) => o.copy(Math.abs(ny) > .9 ? C.cutWood : rand() < .45 ? C.bark : C.woodLight), M4(-w / 2 + .12 + (i + .5) * s, .11 + k * .2, rr(-.04, .04), Math.PI / 2, rr(0, 6), 0), .1)); }
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(logGeo([x * (w / 2 - .05), -.1, z * d * .3], [x * (w / 2 - .05), .98, z * d * .3], .045, C.wood));
  return { parts };
}
function cart({ w, d }) {   // a two-wheeled handcart with a few logs, its shafts on the ground (toward +z)
  const parts = [], wy = .46, B = w / 2 - .28, zb = -d / 2 + .1, L = d * .56; parts.push(box(2 * B, .07, L, C.woodLight, 0, wy + .2, zb + L / 2), box(w - .12, .09, .09, C.wood, 0, wy, zb + L * .5));
  for (const s of [-1, 1]) { parts.push(box(.05, .28, L, C.wood, s * B, wy + .36, zb + L / 2), paint(new THREE.CylinderGeometry(wy, wy, .08, 11, 1, true), C.wood, M4(s * (w / 2 - .1), wy, zb + L * .5, 0, 0, Math.PI / 2)), paint(new THREE.CylinderGeometry(wy - .07, wy - .07, .06, 11, 1, true).scale(-1, 1, 1), C.woodLight, M4(s * (w / 2 - .1), wy, zb + L * .5, 0, 0, Math.PI / 2)));
    for (let k = 0; k < 3; k++) parts.push(box(.04, wy * 2 - .06, .05, C.woodLight, s * (w / 2 - .1), wy, zb + L * .5, k * Math.PI / 3));
    parts.push(logGeo([s * B * .8, wy + .18, zb + L - .1], [s * B * .72, .07, d / 2 - .1], .04, C.woodLight)); }
  for (let i = 0; i < 4; i++) parts.push(barkLog(L * .92, .115, (i < 3 ? i - 1 : 0) * .25, wy + (i < 3 ? .35 : .55), zb + L / 2, { ry: Math.PI / 2, sides: 6 }));
  return { parts };
}
function stump({ r }) { const h = rr(.26, .5), parts = [cone(r * 1.25, r, h, 8, C.bark, 0, h / 2 - .06, 0)]; for (let i = 0; i < 3; i++) { const a = i * 2.1 + rr(0, 1); parts.push(logGeo([Math.cos(a) * r * .7, h * .4, Math.sin(a) * r * .7], [Math.cos(a) * r * 1.6, -.06, Math.sin(a) * r * 1.6], r * .24, C.bark, 5, r * .1)); } return { parts }; }
const seat = ({ w }) => ({ parts: [barkLog(w - .1, .21, 0, .19, 0, {})] });

/* ---------- the charcoal burners' things ---------- */
const dome = (r, h) => [[r * 1.04, -.12], [r, .16], [r * .93, .5], [r * .76, 1], [r * .52, h * .78], [r * .24, h * .95], [0.001, h]].map(p => new THREE.Vector2(...p));
const wall = (r, h, y) => { const P = dome(r, h); for (let i = 1; i < P.length; i++) if (y <= P[i].y) return lerp(P[i - 1].x, P[i].x, (y - P[i - 1].y) / (P[i].y - P[i - 1].y)); return 0; };   // the mound's radius at height y
function kiln(q) { return q.state === 'burning' ? kilnBurning(q) : q.state === 'built' ? kilnBuilt(q) : kilnOpened(q); }
function kilnBurning({ r }) {   // the mound under earth and turf, its vents and their smoke
  const parts = [], smoke = [], h = r * rr(.9, 1), n = 4, a0 = rr(0, TAU), sd = rr(0, 50), vents = Array.from({ length: n }, (_, i) => { const y = h * (i % 2 ? .62 : .46), R = wall(r, h, y), a = a0 + i * TAU / n + rr(-.25, .25); return [Math.cos(a) * R, y, Math.sin(a) * R, a]; });
  parts.push(paint(jitter(new THREE.LatheGeometry(dome(r, h), 14).toNonIndexed(), .13, 5), (x, y, z, nx, ny, nz, o) => { const g = vnoise(x * 1.1 + sd, z * 1.1 + y + sd); o.copy(C.kilnEarth).lerp(C.turf, smooth(.45, .62, g) * smooth(h * .85, h * .25, y) * .75);
    let s = smooth(h * .72, h, y) * .7; for (const v of vents) s = Math.max(s, 1 - smooth(.15, .85, Math.hypot(x - v[0], y - v[1], z - v[2]))); o.lerp(C.charGround, s * .85); }, null, .08));
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + rr(-.05, .05), R = r * 1.01; parts.push(box(rr(.28, .5), rr(.16, .28), .24, C.kilnEarth.clone().lerp(C.sack, rr(0, .5)), Math.cos(a) * R, .08, Math.sin(a) * R, 0, -a + Math.PI / 2, 0, .12)); }   // stones and clods round its foot
  for (const [x, y, z, a] of vents) { parts.push(paint(new THREE.CylinderGeometry(.13, .16, .12, 6), (cx, cy, cz, nx, ny, nz, o) => o.copy(ny > .9 || Math.abs(ny) < .2 ? C.charcoal : C.charGround), M4(0, 0, 0, 0, 0, -Math.PI / 2 + .55).premultiply(M4(x * 1.01, y, z * 1.01, 0, -a, 0)), .04), paint(new THREE.CylinderGeometry(.06, .06, .03, 5), C.ember, M4(.07, .045, 0, 0, 0, -Math.PI / 2 + .55).premultiply(M4(x * 1.01, y, z * 1.01, 0, -a, 0)), .05)); smoke.push([x * 1.06, y + .08, z * 1.06, 1]); }
  parts.push(cone(.17, .15, .2, 7, C.kilnEarth, 0, h + .02, 0), paint(new THREE.CylinderGeometry(.11, .11, .02, 6), C.charcoal, M4(0, h + .13, 0))); smoke.push([0, h + .2, 0, 1.15]);
  { const a = a0 + TAU / n / 2, y = h * .74, R = wall(r, h, y) + .1; parts.push(logGeo([Math.cos(a) * (r + .1), .02, Math.sin(a) * (r + .1)], [Math.cos(a) * R, y, Math.sin(a) * R], .07, C.woodLight, 5)); for (let k = 1; k < 5; k++) { const t = k / 5, x = lerp(Math.cos(a) * (r + .1), Math.cos(a) * R, t), z = lerp(Math.sin(a) * (r + .1), Math.sin(a) * R, t); parts.push(box(.44, .05, .1, C.wood, x, lerp(.06, y, t) + .07, z, 0, -a + Math.PI / 2, 0)); } }   // a notched pole to climb it
  return { parts, smoke };
}
function kilnBuilt({ r }) {   // upright wood round the central pole, in two tiers, leaning in; no earth on it yet
  const parts = [logGeo([0, -.1, 0], [.03, 2.75, 0], .09, C.woodLight, 6)], tier = (y, h, rings, lean) => { for (const R of rings) { const n = Math.round(TAU * R / .235), miss = R === rings.at(-1) ? .1 : 0; for (let i = 0; i < n; i++) { if (rand() < miss) continue; const a = i / n * TAU + rr(-.03, .03), q = R + rr(-.04, .04), l = h * rr(.92, 1.06), c = Math.cos(a), s = Math.sin(a), b = pickR([C.bark, C.wood, C.woodLight, C.cutWood]);
    const g = paint(new THREE.CylinderGeometry(rr(.085, .11), rr(.1, .125), l, 5), (cx, cy, cz, nx, ny, nz, o) => o.copy(Math.abs(ny) > .9 ? C.cutWood : b), null, .1), m = new THREE.Matrix4().compose(new THREE.Vector3(c * (q - lean * l / 2), y + l / 2 * .985, s * (q - lean * l / 2)), new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(-c * lean, 1, -s * lean).normalize()), new THREE.Vector3(1, 1, 1)); parts.push(g.applyMatrix4(m)); } } };
  tier(-.02, 1.05, [r * .4, r * .66, r * .9], .17); tier(1.0, .92, [r * .2, r * .42, r * .62], .26);
  for (let i = 0; i < 4; i++) { const a = rr(0, 6); parts.push(barkLog(.9, .1, Math.cos(a) * r * .62, 1.12, Math.sin(a) * r * .62, { ry: -a, sides: 5 })); }
  for (let i = 0; i < 9; i++) { const a = 1 + i * .16; parts.push(box(rr(.3, .5), rr(.2, .32), .26, turfTone(), Math.cos(a) * r * .99, .12 + (i % 2) * .16, Math.sin(a) * r * .99, 0, -a + Math.PI / 2, 0, .1)); }   // the first turf at its foot
  return { parts };
}
function kilnOpened({ r }) {   // the mantle raked off to one side, the charcoal lying bare and black
  const parts = [], h = r * .52, a0 = rr(0, TAU);
  parts.push(paint(jitter(new THREE.LatheGeometry([[r * .86, -.1], [r * .74, .2], [r * .5, h * .7], [r * .2, h * .97], [.001, h]].map(p => new THREE.Vector2(...p)), 12).toNonIndexed(), .2, 9), (x, y, z, nx, ny, nz, o) => o.copy(C.charcoal).lerp(C.charGround, hash2(Math.round(x * 9), Math.round(z * 9)) * .6), null, .15));
  for (let i = 0; i < 46; i++) { const a = rr(0, TAU), q = Math.sqrt(rand()) * r * .97, y = Math.max(.02, h * (1 - (q / (r * .86)) ** 1.3)), s = rr(.08, .17); parts.push(paint(new THREE.CylinderGeometry(s * .6, s * .7, s * 3.2, 5), rand() < .16 ? C.ash : rand() < .5 ? C.charcoal : C.charGround, M4(Math.cos(a) * q * .94, y + s * .4, Math.sin(a) * q * .94, rr(0, 3), rr(0, 3), rr(1.1, 1.9)), .12)); }
  for (let i = 0; i < 15; i++) { const a = a0 + (i / 14 - .5) * 2.9, s = rr(.3, .5), q = r * rr(.84, .95); parts.push(paint(jitter(new THREE.DodecahedronGeometry(s, 0), .14, i), rand() < .3 ? C.turf : C.kilnEarth, M4(Math.cos(a) * q, s * .42 + .05, Math.sin(a) * q, 0, a, 0, 1, .8 + Math.cos((i / 14 - .5) * 2.4) * .75, 1), .1)); }   // what is left of the mantle
  for (let i = 0; i < 5; i++) { const a = rr(0, TAU), q = r * rr(.1, .5); parts.push(paint(new THREE.IcosahedronGeometry(.055, 0), C.ember, M4(Math.cos(a) * q, h * (1 - (q / (r * .86)) ** 1.3) + .07, Math.sin(a) * q), .05)); }
  return { parts, smoke: [[rr(-.3, .3), h + .05, rr(-.3, .3), .55]] };
}
function sacks({ w, d }) {   // sacks and baskets of charcoal
  const parts = [], sack = (x, z, h, lean) => parts.push(paint(jitter(new THREE.CylinderGeometry(.2, .3, h, 7, 2), .07, Math.round(x * 9)), (cx, cy, cz, nx, ny, nz, o) => o.copy(C.sack).lerp(C.charGround, smooth(.3, -.3, cy) * .45 + .08), M4(x, h / 2, z, 0, 0, lean), .07), paint(new THREE.ConeGeometry(.19, .22, 6), C.sack, M4(x - lean * h * .5, h + .08, z, 0, 0, lean), .06), paint(new THREE.CylinderGeometry(.1, .1, .06, 6), C.sackTie, M4(x - lean * h * .5, h + .09, z)));
  sack(-w / 2 + .4, -.22, .82, .06); sack(-w / 2 + .92, -.3, .74, -.07); sack(-w / 2 + .62, .26, .7, .05);
  for (const [x, z, R] of [[w / 2 - .42, -.16, .34], [w / 2 - .95, .22, .28]]) { parts.push(paint(new THREE.CylinderGeometry(R, R * .76, .42, 9), (cx, cy, cz, nx, ny, nz, o) => o.copy(ny > .9 ? C.charcoal : cy > .08 ? C.straw : C.woodLight), M4(x, .21, z), .12), paint(new THREE.TorusGeometry(R, .035, 4, 9), C.straw, M4(x, .42, z, Math.PI / 2, 0, 0)));
    for (let i = 0; i < 8; i++) { const a = rr(0, 6), q = rr(0, R * .75); parts.push(paint(new THREE.DodecahedronGeometry(rr(.06, .1), 0), rand() < .5 ? C.charcoal : C.charGround, M4(x + Math.cos(a) * q, .45 + rr(0, .07), z + Math.sin(a) * q, rr(0, 3)), .14)); } }
  for (let i = 0; i < 7; i++) parts.push(paint(new THREE.DodecahedronGeometry(rr(.04, .08), 0), C.charcoal, M4(rr(-.3, w / 2 - .1), .04, rr(.2, d / 2 - .08), rr(0, 3)), .14));
  return { parts };
}
function tools({ w, d }) {   // rakes and shovels leaning on a rail
  const parts = [], y = 1.05, X = w / 2 - .12, zr = -.1; for (const s of [-1, 1]) { parts.push(logGeo([s * X, -.15, zr], [s * X, y + .1, zr], .05, C.wood)); for (const e of [-1, 1]) parts.push(logGeo([s * X, y, zr], [s * X, y + .18, zr + e * .08], .03, C.wood, 4)); } parts.push(logGeo([-X - .1, y + .08, zr], [X + .1, y + .08, zr], .04, C.woodLight));
  for (let i = 0; i < 4; i++) { const x = lerp(-X + .22, X - .22, i / 3), foot = d / 2 - .06, H = rr(1.6, 1.8), z1 = zr - .12, at = t => [x, H * t, lerp(foot, z1, t)], up = i % 2 === 0; parts.push(logGeo(at(0), at(1), .028, C.woodLight, 5));
    const [hx, hy, hz] = at(up ? .97 : .93), tilt = -Math.atan2(foot - z1, H);
    if (up) { parts.push(box(.5, .06, .07, C.wood, hx, hy, hz, tilt)); for (let k = 0; k < 5; k++) parts.push(box(.03, .05, .17, C.woodLight, hx - .2 + k * .1, hy, hz + .1, tilt)); }   // a rake, its teeth up
    else parts.push(box(.25, .36, .04, C.woodLight, hx, hy + .06, hz + .02, tilt), box(.27, .08, .045, C.iron, hx, hy + .24, hz - .02, tilt)); }                                  // a wooden shovel with an iron edge
  return { parts };
}
function barrel({ r }) { const R = r - .08; return { parts: [paint(new THREE.CylinderGeometry(R, R * .88, .82, 9), (x, y, z, nx, ny, nz, o) => o.copy(ny > .9 ? C.moatWater : C.woodLight), M4(0, .41, 0)), ...[.2, .64].map(y => paint(new THREE.CylinderGeometry(R + .015, R + .015, .06, 9, 1, true), C.iron, M4(0, y, 0)))] }; }

/* ---------- the fire: a ring of stones, half-burnt logs, a pot on a tripod ---------- */
function fireParts() {
  const parts = []; for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; parts.push(paint(jitter(new THREE.DodecahedronGeometry(rr(.13, .18), 0), .06, i), i % 3 ? C.greyB : C.greyA, M4(Math.cos(a) * .58, .08, Math.sin(a) * .58))); }
  parts.push(paint(new THREE.CylinderGeometry(.5, .52, .05, 9), (x, y, z, nx, ny, nz, o) => o.copy(C.ash).lerp(C.charcoal, hash2(Math.round(x * 7), Math.round(z * 7))), M4(0, .02, 0)));
  for (let i = 0; i < 5; i++) { const a = i * 1.27; parts.push(logGeo([Math.cos(a) * .46, .06, Math.sin(a) * .46], [-Math.cos(a) * .06, .3, -Math.sin(a) * .06], .06, i % 2 ? C.charcoal : C.wood)); }
  const top = 1.78; for (let i = 0; i < 3; i++) { const a = i / 3 * TAU + .3; parts.push(logGeo([Math.cos(a) * .78, 0, Math.sin(a) * .78], [-Math.cos(a) * .1, top + .16, -Math.sin(a) * .1], .04, C.woodLight)); }
  parts.push(box(.025, .72, .025, C.iron, 0, top - .4, 0), paint(new THREE.SphereGeometry(.25, 8, 5, 0, TAU, Math.PI * .28, Math.PI * .72), C.iron, M4(0, .92, 0), .05), paint(new THREE.CylinderGeometry(.2, .2, .03, 8), C.clay, M4(0, 1.05, 0), .1), paint(new THREE.TorusGeometry(.2, .025, 4, 10), C.greyB, M4(0, 1.08, 0, Math.PI / 2, 0, 0)));
  for (const s of [-1, 1]) parts.push(logGeo([s * .2, 1.08, 0], [0, 1.4, 0], .013, C.iron, 4));
  return parts;
}
// chips scattered round the workplaces: small flat flakes, one little merged piece per workplace
function chips(statics, P) {
  for (const q of P.items) { const R = P.K.chips?.[q.kind]; if (!R || R < 1) continue; const parts = [], r0 = q.r || q.d / 2;
    for (let i = 0; i < 46; i++) { const a = rr(0, TAU), d = r0 + rand() * rand() * R, x = q.x + Math.cos(a) * d * (q.r ? 1 : 1.3), z = q.z + Math.sin(a) * d; parts.push(box(rr(.08, .2), .02, rr(.05, .1), pickR([C.woodChip, C.cutWood, C.woodLight]), x, heightAt(x, z) + .025, z, rr(-.2, .2), rr(0, 6), rr(-.2, .2), .1)); }
    statics.add(merge(parts), q.x, q.z); }
}
const THINGS = { hut: q => q.hut === 'log' ? logHut(q) : q.hut === 'turf' ? turfHut(q) : leanTo(q), tent: hideTent, block, sawhorse, stack, felled, wood, cart, stump, seat, kiln, sacks, tools, barrel };
