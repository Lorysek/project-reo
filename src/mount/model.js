// Riding-animal models (Osel, Valach, Válečný oř): ONE SkinnedMesh per animal on the quadruped skeleton of mount/rig.js,
// low-poly and flat-shaded like the characters. The body is lofted from elliptical rings (the barrel from the rump to the
// breast, the neck, the head, the tail), the legs are tapered segments with joint balls, the tack is boxes and shells on the
// back. Everything is built in model space (scale 1: a riding horse 1.55 at the withers) and baked with its skin weights:
// the barrel spreads from the hips over the spine to the chest along its length, the neck from the chest over neck1 / neck2
// to the head, the tail along its bones, every leg piece rigid on its bone, the reins from the bit to the withers. The look
// (colours, ear length, mane, tail, body build, tack) comes from CONFIG.mountLooks[model]; the size is the entity's `scale`.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { makePartFn } from '../items/models.js';
import { bakeFrames, rigid } from '../hero/rig.js';
import { bodyMaterial } from '../hero/model.js';
import { HOOF_SOLE, LEGS, MBONE, SADDLE, createMountRig, legBones, mountBonePositions } from './rig.js';
import { MUZZLE } from './clips.js';

const TAU = Math.PI * 2, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = a => new THREE.Vector3(...a);

/* ---------- lofted shapes ----------
   rings: [{ c: [x, y, z], pts: [[across, up], …] }] (the same count each), placed across the path: `across` along x, `up`
   perpendicular to the path in the y-z plane. closed = the ring closes; caps = fan the first / last ring to a point pushed
   out along the path by capPush. The winding is turned outward afterwards. */
export function loft(rings, { closed = true, caps = true, capPush = 0 } = {}) {
  const pos = [], idx = [], n = rings[0].pts.length, C = rings.map(r => V(r.c));
  rings.forEach((r, i) => {
    const T = C[Math.min(i + 1, C.length - 1)].clone().sub(C[Math.max(i - 1, 0)]).normalize(), U = T.clone().cross(X).normalize();
    for (const [a, u] of r.pts) pos.push(C[i].x + a, C[i].y + U.y * u, C[i].z + U.z * u);
  });
  const m = closed ? n : n - 1;
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m; j++) {
    const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n; idx.push(a, c, b, b, c, d);
  }
  if (caps) for (const [i, s] of [[0, -1], [rings.length - 1, 1]]) {
    const T = C[Math.min(i + 1, C.length - 1)].clone().sub(C[Math.max(i - 1, 0)]).normalize(), k = pos.length / 3;
    const o = C[i].clone().addScaledVector(T, s * capPush); pos.push(o.x, o.y, o.z);
    for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; idx.push(...(s < 0 ? [k, a, b] : [k, b, a])); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  // turn the faces outward: the first face's normal against the direction from its ring's centre
  const P = g.attributes.position, A = new THREE.Vector3().fromBufferAttribute(P, idx[0]), B = new THREE.Vector3().fromBufferAttribute(P, idx[1]),
    D = new THREE.Vector3().fromBufferAttribute(P, idx[2]), N = B.clone().sub(A).cross(D.clone().sub(A));
  if (N.dot(A.clone().add(B).add(D).divideScalar(3).sub(C[0])) < 0) for (let t = 0; t < idx.length; t += 3) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; }
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export const ellipse = (w, h, n = 10, flat = 0) => Array.from({ length: n }, (_, j) => {   // flat: flattens the lower half (a belly)
  const a = j / n * TAU - Math.PI / 2, s = Math.sin(a); return [w * Math.cos(a), h * s * (s < 0 ? 1 - flat : 1)];
});

/* ---------- the model geometry ---------- */
const geoCache = new Map();
function mountGeometry(model) {
  if (geoCache.has(model)) return geoCache.get(model);
  const LK = CONFIG.mountLooks[model], { p: part, mats } = makePartFn(), BP = mountBonePositions();
  const root = new THREE.Group(), frames = [];
  const frame = (skin, tag) => { const g = new THREE.Group(); g.userData.skin = skin; g.userData.tag = tag; root.add(g); frames.push(g); return g; };
  const geo = (par, g, c) => part(par, g, c);
  const W = LK.girth || 1, NK = LK.neck || 1, HD = LK.head || 1;
  // a tapered segment from a to b (model space), radii ra at a and rb at b
  const seg = (par, a, b, ra, rb, c, n = 6) => {
    const A = V(a), B = V(b), d = A.clone().sub(B), o = part(par, new THREE.CylinderGeometry(ra, rb, d.length(), n), c);
    o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.setFromUnitVectors(Y, d.normalize()); return o;
  };
  const ball = (par, at, r, c, s = [1, 1, 1]) => part(par, new THREE.IcosahedronGeometry(r, 1), c, ...at, 0, 0, 0, ...s);

  /* the barrel: hips → spine → chest along z */
  const barrel = frame(v => { const h = 1 - sstep(-.55, -.05, v.z), c = sstep(.05, .5, v.z); return [['hips', h], ['spine', Math.max(0, 1 - h - c)], ['chest', c]]; }, 'barrel');
  const B = [[-.9, 1.33, .1, .1], [-.84, 1.31, .2, .22], [-.7, 1.27, .27, .29], [-.5, 1.24, .3, .32], [-.25, 1.21, .3, .32], [0, 1.19, .31, .32],
    [.25, 1.2, .3, .33], [.48, 1.24, .26, .33], [.66, 1.2, .2, .27], [.78, 1.14, .1, .14]];
  geo(barrel, loft(B.map(([z, y, w, h]) => ({ c: [0, y, z], pts: ellipse(w * W, h * (W > 1 ? 1.03 : 1), 12, .12) })), { capPush: .05 }), LK.coat);
  if (LK.belly) {   // the light belly: a shell just outside the barrel's lower part
    const arcPts = (w, h) => { const p = []; for (let j = 0; j <= 8; j++) { const a = -Math.PI / 2 - .95 + j / 8 * 1.9, s = Math.sin(a); p.push([w * Math.cos(a), h * s * (1 - .12)]); } return p; };
    geo(barrel, loft(B.slice(2, 8).map(([z, y, w, h]) => ({ c: [0, y, z], pts: arcPts(w * W * 1.015, h * 1.015) })), { closed: false, caps: false }), LK.belly);
  }
  if (LK.stripe) geo(barrel, loft([[-.82, 1.43], [-.4, 1.535], [0, 1.52], [.4, 1.585], [.58, 1.6]].map(([z, y]) => ({ c: [0, y, z], pts: ellipse(.035, .012, 4) })), { capPush: .02 }), LK.stripe);   // the donkey's dorsal stripe

  /* the neck: chest → neck1 → neck2 → head, a deep narrow tube */
  const nA = V([0, 1.32, .5]), nB = V([0, 1.97, 1.02]), nD = nB.clone().sub(nA), nL = nD.length(); nD.normalize();
  const neckSkin = v => { const t = _t.copy(v).sub(nA).dot(nD) / nL, c = 1 - sstep(0, .28, t), hd = sstep(.86, 1, t), n2 = sstep(.38, .7, t) * (1 - hd);
    return [['chest', c], ['neck1', Math.max(0, 1 - c - n2 - hd)], ['neck2', n2], ['head', hd]]; };
  const neck = frame(neckSkin, 'neck');
  const NR = [[0, 1.3, .48, .22, .31], [0, 1.43, .66, .2, .28], [0, 1.6, .82, .16, .23], [0, 1.77, .93, .13, .18], [0, 1.92, 1.0, .11, .14], [0, 2.0, 1.04, .095, .1]];
  geo(neck, loft(NR.map(([x, y, z, w, h]) => ({ c: [x, y, z], pts: ellipse(w * NK, h * NK, 10) })), { caps: false }), LK.coat);
  // the mane along the neck's crest (Valach, oř: flowing to one side; osel: short and upright)
  for (let i = 0; i < 7; i++) {
    const t = i / 6, y = 1.5 + t * .5, z = .58 + t * .44, crest = .2 * NK * (1 - t * .45) + .012;
    if (LK.maneStyle === 'upright') part(neck, new THREE.BoxGeometry(.035, .1, .11), LK.mane, 0, y + crest * .55, z - crest * .62, -.55 + t * .2, 0, 0);
    else { part(neck, new THREE.BoxGeometry(.04, .2 + .04 * Math.sin(i * 1.7), .13), LK.mane, .05, y + crest * .32 - .06, z - crest * .74, -.55 + t * .25, 0, .28);
      part(neck, new THREE.BoxGeometry(.03, .05, .12), LK.mane, 0, y + crest * .62, z - crest * .62, -.55 + t * .2, 0, 0); }
  }

  /* the head (rigid on `head`, the lower jaw on `jaw`): poll → cheek → face → muzzle */
  const head = frame(rigid('head'), 'head'), H = BP.head, at = (x, y, z) => [H[0] + x * HD, H[1] + y * HD, H[2] + z * HD];
  const mz = MUZZLE, M = (k, off = 0) => [0, mz[1] * k + off * .81, mz[2] * k + off * .58];   // a point on the head's axis, k of the way to the muzzle (off: toward the face)
  const ring = (k, w, h, off) => ({ c: at(...M(k, off)), pts: ellipse(w * HD, h * HD, 8, .1) });
  geo(head, loft([ring(-.08, .09, .1, .02), ring(.12, .12, .14, .0), ring(.35, .1, .12, .02), ring(.6, .085, .095, .02), ring(.72, .08, .09, .015)], { capPush: .02 }), LK.coat);
  geo(head, loft([ring(.7, .081, .091, .015), ring(.85, .078, .085, .01), ring(.97, .07, .07, .0)], { capPush: .03 }), LK.muzzle || LK.coat);
  for (const s of [1, -1]) {
    ball(head, at(.112 * s, -.07, .13), .028, LK.eye || '#1E1814', [.6, 1, 1]);                // eyes
    ball(head, at(.032 * s, mz[1] * .99 + .022, mz[2] * .99 + .016), .018, '#2A201A');         // nostrils
    ball(head, at(.085 * s, -.12, .1), .075, LK.coat, [.5, 1, 1.2]);                          // the cheek
  }
  if (LK.forelock) part(head, new THREE.BoxGeometry(.06, .14, .04), LK.mane, ...at(0, .02, .1), .5, 0, 0);
  const jaw = frame(rigid('jaw'), 'jaw');
  part(jaw, new THREE.BoxGeometry(.1 * HD, .06 * HD, .24 * HD), LK.muzzle || LK.coat, ...at(...M(.82, -.08)), Math.atan2(-mz[1], mz[2]), 0, 0);
  // ears (rigid on their bones): a flattened cone, long on the donkey, its tip dark
  for (const [b, s] of [['earL', 1], ['earR', -1]]) {
    const e = frame(rigid(b), b), E = BP[b], len = LK.ears, wide = len > .2 ? 1.5 : 1, pv = new THREE.Group();
    pv.position.set(E[0] + .01 * s, E[1] - .01, E[2]); pv.rotation.set(-.12, 0, -.2 * s); e.add(pv);
    part(pv, new THREE.ConeGeometry(.045 * wide, len, 5), LK.coat, 0, len / 2, 0, 0, 0, 0, 1, 1, .55);
    if (LK.earTip) part(pv, new THREE.ConeGeometry(.045 * wide * .32, len * .3, 5), LK.earTip, 0, len * .85, .002, 0, 0, 0, 1, 1, .62);
  }

  /* the tail: a dock along tail1 → tail2, then the hair (long and full, or thin with a tuft) */
  const tailSkin = v => { const a = sstep(1.3, 1.15, v.y), b = sstep(1.0, .8, v.y); return [['tail1', 1 - a], ['tail2', a * (1 - b)], ['tail3', a * b]]; };
  const tail = frame(tailSkin, 'tail'), T1 = BP.tail1, T2 = BP.tail2, T3 = BP.tail3;
  seg(tail, [0, T1[1] + .03, T1[2] + .04], T2, .055, .04, LK.coat);
  if (LK.tail === 'tuft') { seg(tail, T2, T3, .035, .028, LK.coat); seg(tail, T3, [0, .74, -1.04], .028, .02, LK.coat); ball(tail, [0, .68, -1.04], .06, LK.mane, [1, 1.7, 1]); }
  else geo(tail, loft([[1.3, -.92, .06, .07], [1.18, -.99, .09, .1], [1.0, -1.03, .1, .11], [.8, -1.04, .095, .1], [.62, -1.03, .07, .075], [.5, -1.01, .03, .03]].map(([y, z, w, h]) =>
    ({ c: [0, y, z], pts: ellipse(w, h, 7) })), { capPush: .04 }), LK.mane);

  /* the legs: rigid pieces on their bones */
  for (const l of LEGS) {
    const b = legBones(l), J = b.map(n => BP[n]), s = l[1] === 'l' ? 1 : -1, front = l[0] === 'f', lo = LK.points || LK.coat;
    const F = n => frame(rigid(b[n]), b[n]);
    const top = F(0), up = F(1), mid = F(2), can = F(3), fet = F(4), hoof = F(5);
    if (front) {   // the shoulder blade's muscle, the upper arm, the forearm
      ball(top, [J[0][0] * .85 + .03 * s, (J[0][1] + J[1][1]) / 2, (J[0][2] + J[1][2]) / 2], .13 * W, LK.coat, [.5, 1.35, .95]);
      ball(up, [J[1][0] + .005 * s, (J[1][1] + J[2][1]) / 2 + .02, (J[1][2] + J[2][2]) / 2 + .02], .12 * W, LK.coat, [.7, 1.3, 1.05]);
      seg(mid, [J[2][0], J[2][1] + .04, J[2][2] + .02], J[3], .095 * W, .065, LK.coat);
      ball(mid, [J[2][0], J[2][1] - .07, J[2][2] + .015], .088 * W, LK.coat, [.9, 1.45, 1]);   // the forearm's muscle
    } else {       // the hindquarter (point of hip), the thigh, the gaskin
      ball(top, [J[0][0] * .85, J[0][1] - .1, J[0][2] - .05], .16 * W, LK.coat, [.55, 1.1, 1.1]);
      ball(up, [J[1][0] * .95, (J[1][1] + J[2][1]) / 2, (J[1][2] + J[2][2]) / 2 - .06], .18 * W, LK.coat, [.55, 1.2, 1.12]);
      seg(mid, J[2], J[3], .105 * W, .065, LK.coat);
      ball(mid, [J[2][0], J[2][1] - .1, J[2][2] - .06], .09 * W, LK.coat, [.8, 1.4, 1]);   // the gaskin's muscle
      ball(can, [J[3][0], J[3][1] + .01, J[3][2] - .05], .05, lo);                           // the point of the hock
    }
    ball(can, J[3], .064, lo, [.9, 1.15, 1]);                                       // knee / hock
    seg(can, J[3], J[4], .054, .05, lo);                                            // cannon
    ball(fet, J[4], .06, lo, [.95, 1, 1.15]);                                        // fetlock
    seg(fet, J[4], J[5], .048, .05, lo);                                            // pastern
    const sole = [J[5][0], J[5][1] + HOOF_SOLE[1], J[5][2] + HOOF_SOLE[2]];
    const h = part(hoof, new THREE.CylinderGeometry(.055, .072, .09, 7), LK.hoof, sole[0], sole[1] + .045, sole[2] - .005); h.rotation.x = -.15;
    if (LK.feather) part(hoof, new THREE.CylinderGeometry(.06, .075, .05, 7), LK.feather, J[5][0], J[5][1] - .005, J[5][2] + .01);
  }

  /* the tack: on `spine` (saddle, pad, girth, stirrups), on `chest` (the breast collar), on `head` (bridle, bit), reins */
  const tack = LK.tack, back = frame(rigid('spine'), 'saddle'), sp = BP.spine;
  const shell = (par, z0, z1, w, h, yc, arc, c, drop = 0) => {   // a shell over the back from z0 to z1 (half arc `arc` from the top), skirts `drop` down
    const pts = []; for (let j = 0; j <= 8; j++) { const a = Math.PI / 2 - arc + j / 8 * 2 * arc; pts.push([w * Math.cos(a), h * Math.sin(a)]); }
    if (drop) { pts.unshift([pts[0][0], pts[0][1] - drop]); pts.push([pts[pts.length - 1][0], pts[pts.length - 1][1] - drop]); }
    return geo(par, loft([z0, (z0 + z1) / 2, z1].map(z => ({ c: [0, yc, z], pts: pts.slice().reverse() })), { closed: false, caps: false }), c);
  };
  // girth band around the barrel behind the elbows
  geo(back, loft([.24, .3].map(z => ({ c: [0, 1.2, z], pts: ellipse(.305 * W, .34, 12, .12) })), { caps: false }), LK.strap);
  if (tack === 'pad') {
    shell(back, -.25, .3, .325 * W, .335, 1.19, 1.05, LK.pad, .06);
    shell(back, -.22, .27, .33 * W, .34, 1.19, .3, LK.padTop);
  } else {
    if (tack !== 'war') shell(back, -.34, .36, .325 * W, .335, 1.19, 1.0, LK.pad, .05);               // the saddle cloth (the oř: the caparison)
    const seat = [0, sp[1] + SADDLE.seat[1], SADDLE.seat[2]];
    part(back, new THREE.BoxGeometry(.3 * W, .07, .5), LK.saddle, 0, seat[1] - .035, seat[2]);         // the seat
    part(back, new THREE.BoxGeometry(.24 * W, .14, .07), LK.saddle, 0, seat[1] + .05, seat[2] + .25, -.25, 0, 0);    // pommel
    part(back, new THREE.BoxGeometry(.3 * W, tack === 'war' ? .2 : .13, .07), LK.saddle, 0, seat[1] + .06, seat[2] - .25, .3, 0, 0);   // cantle
    for (const s of [1, -1]) {   // the flaps, the stirrup leathers and the iron stirrups
      part(back, new THREE.BoxGeometry(.03, .26, .3), LK.saddle, .33 * W * s, seat[1] - .2, seat[2] + .02, 0, 0, .12 * s);
      const sx = SADDLE.stirrupX * W * s, sy = sp[1] + SADDLE.stirrupY;
      part(back, new THREE.BoxGeometry(.02, seat[1] - sy - .05, .04), LK.strap, (sx + .3 * W * s) / 2, (seat[1] + sy) / 2, seat[2], 0, 0, .04 * s);
      part(back, new THREE.TorusGeometry(.055, .012, 4, 8), LK.metal, sx, sy - .02, seat[2], 0, Math.PI / 2, 0, 1, .8, 1);
      part(back, new THREE.BoxGeometry(.04, .015, .1), LK.metal, sx, sy - .07, seat[2]);
      if (tack === 'war') for (const z of [-.15, .05, .25]) ball(back, [.31 * W * s, seat[1] - .02, seat[2] + z], .018, LK.metal);   // studs
    }
  }
  if (tack === 'war') {   // the caparison: quilted cloth over the barrel down past the belly, ochre zigzag trim at the hem
    const capa = frame(v => { const h = 1 - sstep(-.5, -.1, v.z), c = sstep(.1, .45, v.z); return [['hips', h], ['spine', Math.max(0, 1 - h - c)], ['chest', c]]; }, 'caparison');
    const zs = [-.78, -.55, -.3, 0, .3, .5];
    const rows = zs.map(z => { const w = (z < -.6 ? .31 : .36) * W, h = z < -.6 ? .3 : .355;
      const pts = []; for (let j = 0; j <= 10; j++) { const a = j / 10 * Math.PI; pts.push([w * Math.cos(a), h * Math.sin(a)]); }
      pts.unshift([w, -.38]); pts.push([-w, -.38]); return { c: [0, z < -.6 ? 1.23 : 1.19, z], pts: pts.reverse() }; });
    geo(capa, loft(rows, { closed: false, caps: false }), LK.cloth);
    for (const z of [-.5, -.3, -.1, .15, .35]) for (const s of [1, -1]) part(capa, new THREE.BoxGeometry(.012, .36, .025), LK.clothDark, (.362 * W) * s, 1.02, z);   // quilting seams
    for (let i = 0; i < 12; i++) for (const s of [1, -1]) {   // the trim: a dark band with ochre triangles
      const z = -.72 + i * .11; part(capa, new THREE.BoxGeometry(.014, .07, .11), LK.trimDark, .368 * W * s, .84, z);
      part(capa, new THREE.BoxGeometry(.016, .05, .05), LK.trim, .37 * W * s, .84, z, Math.PI / 4, 0, 0);
    }
    // the breast collar (peytral) with metal plaques, on the chest
    const chest = frame(rigid('chest'), 'peytral');
    geo(chest, loft([[.62, 1.24], [.68, 1.2]].map(([z, y]) => ({ c: [0, y, z], pts: ellipse(.23 * W, .29, 12, .1) })), { caps: false }), LK.cloth);
    for (let i = -2; i <= 2; i++) ball(chest, [Math.sin(i * .5) * .22 * W, 1.1, .66 + Math.cos(i * .5) * .1], .03, LK.metal, [1, 1, .4]);
  }
  if (tack !== 'pad') {   // the bridle: noseband, cheek straps, browband, throat latch, the bit rings (+ metal fittings on the oř)
    geo(head, loft([.5, .56].map(k => ring(k, .092, .1, .02)), { caps: false }), LK.strap);
    geo(head, loft([-.06, -.01].map(k => ring(k, .1, .115, .02)), { caps: false }), LK.strap);
    for (const s of [1, -1]) {
      const a = at(.1 * s, -.04, .05), b = at(.09 * s, mz[1] * .55, mz[2] * .55);
      seg(head, a, b, .012, .012, LK.strap, 4);
      ball(head, at(.085 * s, mz[1] * .84 - .02, mz[2] * .84 - .03), .022, LK.metal);
      if (tack === 'war') ball(head, at(.1 * s, mz[1] * .5, mz[2] * .5), .025, LK.metal, [.5, 1, 1]);
    }
    if (tack === 'war') ball(head, at(0, -.02, .16), .03, LK.metal, [1, 1, .5]);
  } else {   // the donkey: a simple rope halter
    geo(head, loft([.5, .55].map(k => ring(k, .09, .098, .02)), { caps: false }), LK.strap);
    for (const s of [1, -1]) seg(head, at(.095 * s, -.05, .04), at(.088 * s, mz[1] * .53, mz[2] * .53), .012, .012, LK.strap, 4);
  }
  if (tack !== 'pad') {   // the reins: from the bit up to the pommel, skinned from the head over the neck to the withers
    const bit = s => V(at(.085 * s, mz[1] * .84 - .02, mz[2] * .84 - .03)), end = s => V([.11 * s, sp[1] + .3, .32]);
    for (const s of [1, -1]) {
      const A = bit(s), Bp = end(s), D = Bp.clone().sub(A), len = D.length();
      const rs = frame(v => { const t = Math.min(1, Math.max(0, _t.copy(v).sub(A).dot(D) / (len * len))); return [['head', 1 - sstep(.05, .5, t)], ['neck2', sstep(.05, .5, t) * (1 - sstep(.5, .95, t))], ['chest', sstep(.5, .95, t)]]; }, 'reins');
      const mid = A.clone().lerp(Bp, .5); mid.y -= .1;
      seg(rs, A.toArray(), mid.toArray(), .01, .01, LK.strap, 4); seg(rs, mid.toArray(), Bp.toArray(), .01, .01, LK.strap, 4);
    }
  }
  const g = bakeFrames(root, frames, MBONE, new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 1.9));
  root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); Object.values(mats).forEach(m => m.dispose());
  geoCache.set(model, g);
  return g;
}
const _t = new THREE.Vector3();

// A riding animal's model: { root, body, bones, skeleton, scale } (root scaled; mount/animator.js plays its clips).
export function buildMountModel(scene, model, scale = 1) {
  const rig = createMountRig();
  rig.body.geometry = mountGeometry(model); rig.body.material = bodyMaterial();
  rig.body.castShadow = rig.body.receiveShadow = true; rig.body.renderOrder = 2;
  rig.root.scale.setScalar(scale);
  scene.add(rig.root);
  return { ...rig, scale, model };
}
