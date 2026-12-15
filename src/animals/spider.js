// The giant spider (Pavouk) of the sandstone rock town: its own skeleton of 45 bones, ONE SkinnedMesh (+ the x-ray
// silhouette) and clips generated in code, the same way as the quadrupeds (mount/rig.js, mount/clips.js).
//   root ─ body (cephalothorax) ─┬ abdomen
//                                ├ fangL, fangR                       (the chelicerae with their fangs)
//                                ├ palpL1 ─ palpL2, palpR1 ─ palpR2   (the pedipalps)
//                                └ l1Coxa ─ l1Femur ─ l1Tibia ─ l1Tarsus  … l4, r1 … r4   (eight legs, 1 = the front pair)
// Bind pose: standing, facing +z, the feet on y = 0, its left side at +x. A leg is solved from its foot: the coxa turns
// toward the foot, the femur and the tibia are an analytic two-bone IK from the femur's root to the ankle (the knee high
// above the body, as a spider's), the tarsus reaches down to the foot at its bind slant.
// Gait: the alternating tetrapod (left 1, right 2, left 3, right 4 against the other four, each leg a little after the one in
// front of it); walk and run differ in stride and duty, the body bobs twice per cycle and the abdomen sways. Idle: legs
// shifting one at a time, the palps and the fangs twitching, the abdomen breathing. Windup: it rears up, the front legs
// raised, the fangs spread; strike: the pounce (the body lunges, the front legs slam down, the fangs bite at the impact);
// death: the body drops and the legs curl in under it.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG } from '../config.js';
import { makePartFn } from '../items/models.js';
import { bakeFrames, rigid } from '../hero/rig.js';
import { bodyMaterial } from '../hero/model.js';
import { ellipse, loft } from '../mount/model.js';
import { silhouetteMesh } from './model.js';

const TAU = Math.PI * 2, Y = new THREE.Vector3(0, 1, 0);
const clamp01 = t => Math.min(1, Math.max(0, t)), smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeOut = t => 1 - (1 - clamp01(t)) ** 3, lerp = (a, b, t) => a + (b - a) * t;
const pulse = (t, t0, len) => { const u = (t - t0) / len; return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2; };
const V = a => new THREE.Vector3(...a);

/* ---------- the skeleton ---------- */
export const SPIDER_LEGS = ['l1', 'l2', 'l3', 'l4', 'r1', 'r2', 'r3', 'r4'];
const SEG = ['Coxa', 'Femur', 'Tibia', 'Tarsus'];
const legBones = l => SEG.map(s => l + s);
export const SPIDER_BONES = ['root', 'body', 'abdomen', 'fangL', 'fangR', 'palpL1', 'palpL2', 'palpR1', 'palpR2', ...SPIDER_LEGS.flatMap(legBones)];
const SBONE = Object.fromEntries(SPIDER_BONES.map((n, i) => [n, i]));
const YAW = [55, 20, -15, -50].map(d => d * Math.PI / 180), LEN = [1.12, 1, .92, 1.06];   // the legs' directions from the side, lengths
const BODY_Y = .52;
// a leg's joints at bind: coxa, femur root, knee, ankle, foot (model space)
function legJoints(l) {
  const i = +l[1] - 1, s = l[0] === 'l' ? 1 : -1, a = YAW[i], f = LEN[i], d = new THREE.Vector3(Math.cos(a) * s, 0, Math.sin(a));
  const C = new THREE.Vector3(.15 * d.x, BODY_Y, .05 + .15 * d.z), F = C.clone().addScaledVector(d, .07);
  const K = F.clone().addScaledVector(d, .34 * f).add(new THREE.Vector3(0, .3 * f, 0));
  const A = K.clone().addScaledVector(d, .4 * f).add(new THREE.Vector3(0, -.42 * f, 0));
  const Ft = A.clone().addScaledVector(d, .2 * f); Ft.y = 0;
  return { d, J: [C, F, K, A, Ft], s, i };
}
const LJ = Object.fromEntries(SPIDER_LEGS.map(l => [l, legJoints(l)]));
const PARENT = { body: 'root', abdomen: 'body', fangL: 'body', fangR: 'body', palpL1: 'body', palpL2: 'palpL1', palpR1: 'body', palpR2: 'palpR1' };
for (const l of SPIDER_LEGS) legBones(l).forEach((b, i, a) => { PARENT[b] = i ? a[i - 1] : 'body'; });
function bonePositions() {
  const P = { root: [0, 0, 0], body: [0, BODY_Y + .03, .05], abdomen: [0, .58, -.17], fangL: [.055, .5, .3], fangR: [-.055, .5, .3],
    palpL1: [.09, .5, .28], palpL2: [.16, .47, .42], palpR1: [-.09, .5, .28], palpR2: [-.16, .47, .42] };
  for (const l of SPIDER_LEGS) legBones(l).forEach((b, i) => { P[b] = LJ[l].J[i].toArray(); });
  return P;
}
const BP = bonePositions();
function buildBones() {
  const bones = {};
  for (const n of SPIDER_BONES) { const b = new THREE.Bone(); b.name = n; bones[n] = b; }
  for (const n of SPIDER_BONES) if (n !== 'root') { const p = BP[n], q = BP[PARENT[n]]; bones[n].position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); bones[PARENT[n]].add(bones[n]); }
  return bones;
}
let template = null;
function createSpiderRig() {
  if (!template) {
    const bones = buildBones(), group = new THREE.Group(); group.add(bones.root);
    const g = new THREE.BufferGeometry();
    for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['shine', 1], ['skinWeight', 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute([], n));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([], 4));
    const skeleton = new THREE.Skeleton(SPIDER_BONES.map(n => bones[n])), body = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    body.name = 'spiderMesh'; group.add(body); group.updateMatrixWorld(true); body.bind(skeleton);   // (the bone 'body' has the plain name)
    template = group;
  }
  const root = cloneSkinned(template), body = root.getObjectByName('spiderMesh'), skeleton = body.skeleton;
  return { root, body, skeleton, bones: Object.fromEntries(skeleton.bones.map(b => [b.name, b])) };
}

/* ---------- the model ---------- */
let geoCached = null;
function spiderGeometry() {
  if (geoCached) return geoCached;
  const LK = CONFIG.animalLooks.spider, { p: part, mats } = makePartFn(), root = new THREE.Group(), frames = [];
  const frame = (skin, tag) => { const g = new THREE.Group(); g.userData.skin = skin; g.userData.tag = tag; root.add(g); frames.push(g); return g; };
  const seg = (par, a, b, ra, rb, c, n = 6) => {
    const A = V(a), B = V(b), d = A.clone().sub(B), o = part(par, new THREE.CylinderGeometry(ra, rb, d.length(), n), c);
    o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.setFromUnitVectors(Y, d.normalize()); return o;
  };
  const ball = (par, at, r, c, s = [1, 1, 1], det = 1) => part(par, new THREE.IcosahedronGeometry(r, det), c, ...at, 0, 0, 0, ...s);
  // the cephalothorax: a low, flattened shield, darker at the rim, a pale radial pattern and the eye mound
  const body = frame(rigid('body'), 'body');
  const CR = [[-.17, .55, .08, .05], [-.1, .56, .16, .09], [.02, .57, .2, .11], [.15, .57, .18, .1], [.26, .55, .13, .08], [.33, .52, .06, .05]];
  part(body, loft(CR.map(([z, y, w, h]) => ({ c: [0, y, z], pts: ellipse(w, h, 10, .35) })), { capPush: .02 }), LK.chitin);
  for (let i = 0; i < 6; i++) { const a = -Math.PI / 2 + (i - 2.5) * .45;   // the radial furrows
    part(body, new THREE.BoxGeometry(.012, .01, .12), LK.pattern, Math.cos(a) * .075, .655 - .01 * Math.abs(i - 2.5), .04 - Math.sin(a) * .075, 0, a + Math.PI / 2, 0); }
  ball(body, [0, .665, .03], .022, LK.chitinDark, [1, .4, 1.4]);   // the fovea
  const eye = (x, y, z, r) => { const e = ball(body, [x, y, z], r, LK.eye); e.material.userData.shine = .95; };
  for (const s of [1, -1]) { eye(.03 * s, .64, .3, .026); eye(.075 * s, .625, .285, .017); eye(.05 * s, .66, .25, .015); eye(.1 * s, .63, .22, .015); }
  // the abdomen: big and round behind the pedicel, a pale folium with chevrons on the back, the spinnerets at the tip
  const abd = frame(rigid('abdomen'), 'abdomen');
  const AR = [[-.17, .58, .06, .06], [-.26, .6, .19, .18], [-.42, .64, .29, .26], [-.6, .66, .31, .27], [-.76, .64, .26, .23], [-.88, .61, .15, .14], [-.94, .59, .04, .04]];
  part(abd, loft(AR.map(([z, y, w, h]) => ({ c: [0, y, z], pts: ellipse(w, h, 12, .1) })), { capPush: .02 }), LK.chitin);
  for (let i = 0; i < 5; i++) {   // the chevrons: a V of two flattened bars per row, getting smaller toward the tip
    const z = -.36 - i * .11, r = AR.reduce((b, R) => Math.abs(R[0] - z) < Math.abs(b[0] - z) ? R : b), y = r[1] + r[3] * .97 - i * .005, w = .13 - i * .018;
    for (const s of [1, -1]) part(abd, new THREE.BoxGeometry(w, .012, .03), LK.pattern, s * w * .42, y - .012, z + .02, .12, s * .55, 0);
  }
  part(abd, new THREE.BoxGeometry(.05, .012, .3), LK.chitinDark, 0, .925, -.47, -.08, 0, 0);   // the dark heart mark
  for (const s of [1, -1]) part(abd, new THREE.ConeGeometry(.02, .07, 5), LK.chitinDark, .025 * s, .56, -.93, -Math.PI / 2 - .4, 0, 0);   // spinnerets
  for (let i = 0; i < 10; i++) { const a = i * 2.4, z = -.3 - (i % 5) * .12;   // sparse bristles
    part(abd, new THREE.ConeGeometry(.008, .06, 3), LK.hair, Math.cos(a) * .24, .66 + Math.sin(a) * .2, z, Math.sin(a) * .6, 0, -Math.cos(a) * .9); }
  // the chelicerae with their fangs
  for (const [b, s] of [['fangL', 1], ['fangR', -1]]) {
    const f = frame(rigid(b), b), P = BP[b];
    seg(f, P, [P[0] + .01 * s, P[1] - .12, P[2] + .05], .045, .035, LK.chitinDark);
    seg(f, [P[0] + .01 * s, P[1] - .12, P[2] + .05], [P[0] - .02 * s, P[1] - .18, P[2] + .02], .022, .006, LK.fangTip, 5);
  }
  // the pedipalps: two short segments each
  for (const [b1, b2, s] of [['palpL1', 'palpL2', 1], ['palpR1', 'palpR2', -1]]) {
    const p1 = frame(rigid(b1), b1), p2 = frame(rigid(b2), b2), A = BP[b1], B = BP[b2];
    seg(p1, A, B, .022, .02, LK.chitin); ball(p1, B, .022, LK.joint);
    seg(p2, B, [B[0] + .03 * s, .3, B[2] + .1], .02, .025, LK.chitinDark); ball(p2, [B[0] + .03 * s, .3, B[2] + .1], .028, LK.hair, [1, 1, 1.2]);
  }
  // the legs: coxa, femur (thick, bristly), knee, tibia (a pale band), ankle, tarsus with a claw
  for (const l of SPIDER_LEGS) {
    const { J, d } = LJ[l], [C, F, K, A, Ft] = J.map(v => v.toArray()), b = legBones(l), fr = b.map(n => frame(rigid(n), n));
    ball(fr[0], C, .05, LK.chitinDark, [1, .8, 1]); seg(fr[0], C, F, .045, .042, LK.chitin);
    seg(fr[1], F, K, .044, .034, LK.chitin);
    for (let k = 1; k <= 3; k++) { const p = V(F).lerp(V(K), k / 4); part(fr[1], new THREE.ConeGeometry(.007, .05, 3), LK.hair, p.x, p.y + .035, p.z, 0, 0, -d.x * .5); }
    ball(fr[2], K, .04, LK.joint);
    seg(fr[2], K, A, .033, .026, LK.chitin);
    seg(fr[2], V(K).lerp(V(A), .78).toArray(), V(K).lerp(V(A), .9).toArray(), .031, .029, LK.pattern);   // the band
    ball(fr[3], A, .027, LK.joint);
    seg(fr[3], A, Ft, .024, .01, LK.chitinDark, 5);
    part(fr[3], new THREE.ConeGeometry(.008, .03, 3), LK.fangTip, Ft[0], .012, Ft[2], 0, 0, 0);
  }
  const g = bakeFrames(root, frames, SBONE, new THREE.Sphere(new THREE.Vector3(0, .4, -.2), 1.6));
  root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); Object.values(mats).forEach(m => m.dispose());
  return (geoCached = g);
}

export function buildSpiderModel(scene, size = 1) {
  const LK = CONFIG.animalLooks.spider, rig = createSpiderRig(), mat = bodyMaterial();
  rig.body.geometry = spiderGeometry(); rig.body.material = mat; rig.body.castShadow = rig.body.receiveShadow = true; rig.body.renderOrder = 2;
  const S = LK.silhouette ? silhouetteMesh(rig.body, LK.silhouette) : null;
  const scale = LK.scale * size; rig.root.scale.setScalar(scale);
  scene.add(rig.root);
  return { ...rig, silMesh: S?.mesh || null, sil: S?.mat || null, mats: { merged: mat }, scale, species: 'spider' };
}

/* ---------- the clips ---------- */
const bones = buildBones(), bindPos = Object.fromEntries(SPIDER_BONES.map(n => [n, bones[n].position.clone()]));
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _P = new THREE.Vector3(), _d = new THREE.Vector3();
const aim = (from, to) => new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
const LEGGEO = Object.fromEntries(SPIDER_LEGS.map(l => { const { J, d } = LJ[l];
  return [l, { J, d, Lf: J[2].distanceTo(J[1]), Lt: J[3].distanceTo(J[2]), tar: J[4].clone().sub(J[3]), bind: [J[1].clone().sub(J[0]), J[2].clone().sub(J[1]), J[3].clone().sub(J[2]), J[4].clone().sub(J[3])] }]; }));

// Pose a leg toward its foot target T (model space) after the body's FK.
function solveLeg(l, T) {
  const L = LEGGEO[l], b = legBones(l).map(n => bones[n]);
  bones.body.updateMatrixWorld(true); b[1].getWorldPosition(_P);
  const h = new THREE.Vector3(T.x - _P.x, 0, T.z - _P.z), hd = h.length() > 1e-4 ? h.normalize() : L.d.clone();
  // the tarsus keeps its bind slant (in the plane of the leg), the ankle is above and inside the foot
  const tl = L.tar.length(), slant = Math.atan2(-L.tar.y, Math.hypot(L.tar.x, L.tar.z));
  const A = T.clone().sub(hd.clone().multiplyScalar(Math.cos(slant) * tl)).add(new THREE.Vector3(0, Math.sin(slant) * tl, 0));
  _d.subVectors(A, _P); const dist = Math.min(Math.max(_d.length(), Math.abs(L.Lf - L.Lt) + 1e-3), L.Lf + L.Lt - 1e-3); _d.normalize();
  const a = (L.Lf * L.Lf - L.Lt * L.Lt + dist * dist) / (2 * dist), hh = Math.sqrt(Math.max(0, L.Lf * L.Lf - a * a));
  const pole = new THREE.Vector3(0, 1, 0).addScaledVector(_d, -_d.y).normalize();
  const K = _P.clone().addScaledVector(_d, a).addScaledVector(pole, hh), Ar = _P.clone().addScaledVector(_d, dist);
  const yaw = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(L.d.x, 0, L.d.z).normalize(), hd);
  const world = [yaw, aim(L.bind[1], K.clone().sub(_P)), aim(L.bind[2], Ar.clone().sub(K)), aim(L.bind[3], T.clone().sub(Ar))];
  bones.body.getWorldQuaternion(_q2);
  for (let i = 0; i < 4; i++) { b[i].quaternion.copy(_q2.clone().invert().multiply(world[i])); _q2.copy(world[i]); }
}
// pose: { body: { y, z, rot: [x, y, z] }, abdomen, fangL, fangR, palpL1 … : [x, y, z], feet: { l1: Vector3 … } | fk: { l1: [4 angles] } }
function applyPose(P) {
  for (const n of SPIDER_BONES) { bones[n].position.copy(bindPos[n]); bones[n].quaternion.identity(); }
  const Bd = P.body || {}; bones.body.position.y += Bd.y || 0; bones.body.position.z += Bd.z || 0;
  if (Bd.rot) bones.body.quaternion.setFromEuler(_e.set(...Bd.rot));
  for (const n of ['abdomen', 'fangL', 'fangR', 'palpL1', 'palpL2', 'palpR1', 'palpR2']) if (P[n]) bones[n].quaternion.setFromEuler(_e.set(...P[n]));
  bones.root.updateMatrixWorld(true);
  for (const l of SPIDER_LEGS) {
    if (P.fk) { const { d } = LJ[l], axis = new THREE.Vector3(-d.z, 0, d.x).normalize(); legBones(l).forEach((n, i) => { if (i) bones[n].quaternion.setFromAxisAngle(axis, P.fk[l][i]); }); }
    else solveLeg(l, P.feet[l]);
  }
}
function sample(name, duration, n, pose) {
  const times = [], q = Object.fromEntries(SPIDER_BONES.map(b => [b, []])), bp = [], last = {};
  for (let i = 0; i <= n; i++) {
    const t = duration * i / n; times.push(t); applyPose(pose(t));
    for (const b of SPIDER_BONES) {
      _q.copy(bones[b].quaternion); if (last[b] && last[b].dot(_q) < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      (last[b] ||= new THREE.Quaternion()).copy(_q); q[b].push(_q.x, _q.y, _q.z, _q.w);
    }
    bp.push(...bones.body.position.toArray());
  }
  const tracks = SPIDER_BONES.filter(b => b !== 'root').map(b => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, q[b]));
  tracks.push(new THREE.VectorKeyframeTrack('body.position', times, bp));
  return new THREE.AnimationClip('spider:' + name, duration, tracks);
}

const REST = Object.fromEntries(SPIDER_LEGS.map(l => [l, LJ[l].J[4].clone()]));
const restFeet = (mod = {}) => Object.fromEntries(SPIDER_LEGS.map(l => { const p = REST[l].clone(), m = mod[l]; if (m) p.add(V(m)); return [l, p]; }));
// the tetrapod gait: set A (l1, r2, l3, r4) against set B, each leg a little after the one in front of it
const OFFSET = Object.fromEntries(SPIDER_LEGS.map(l => [l, (('l1 r2 l3 r4'.includes(l)) ? 0 : .5) + (+l[1] - 1) * .035]));
function gaitPose(G) {
  return p => {
    const feet = {}, D = G.stride * G.duty;
    for (const l of SPIDER_LEGS) {
      const q = ((p - OFFSET[l]) % 1 + 1) % 1, R = REST[l], f = R.clone();
      if (q < G.duty) f.z = R.z + D / 2 - q / G.duty * D;
      else { const u = (q - G.duty) / (1 - G.duty), e = smooth(u); f.z = R.z - D / 2 + e * D; f.y = G.lift * Math.sin(Math.PI * u);
        f.x = R.x * (1 - .08 * Math.sin(Math.PI * u)); }
      feet[l] = f;
    }
    const bob = G.bob * Math.cos(2 * TAU * p);
    return { body: { y: bob, rot: [G.pitch * Math.sin(2 * TAU * p), .04 * Math.sin(TAU * p), .025 * Math.sin(TAU * p)] }, abdomen: [.04 * Math.sin(2 * TAU * p + 1), .07 * Math.sin(TAU * p), 0],
      palpL1: [.15 * Math.sin(TAU * p), 0, 0], palpR1: [-.15 * Math.sin(TAU * p), 0, 0], feet };
  };
}
function idlePose() {   // 8 s: breathing, the palps tapping, a fang twitch, three legs shifting one at a time
  return t => {
    const br = Math.sin(TAU * t / 2.7), mod = {};
    for (const [l, t0] of [['l2', 1.2], ['r3', 3.4], ['l4', 5.6], ['r1', 6.6]]) { const k = pulse(t, t0, .5); if (k) mod[l] = [0, .08 * k, .04 * k]; }
    const tapL = pulse(t, .5, .4) + pulse(t, 4.4, .4), tapR = pulse(t, 2.3, .4) + pulse(t, 6.1, .4), tw = pulse(t, 3.0, .25);
    return { body: { y: .006 * br }, abdomen: [-.03 * br, 0, 0], palpL1: [-.3 * tapL, 0, 0], palpL2: [.2 * tapL, 0, 0], palpR1: [-.3 * tapR, 0, 0], palpR2: [.2 * tapR, 0, 0],
      fangL: [-.2 * tw, 0, .15 * tw], fangR: [-.2 * tw, 0, -.15 * tw], feet: restFeet(mod) };
  };
}
// the attack's key poses: W = reared up, I = the bite at the end of the pounce
const N = { body: { y: 0, z: 0, rot: [0, 0, 0] }, abdomen: [0, 0, 0], fangL: [0, 0, 0], fangR: [0, 0, 0], palpL1: [0, 0, 0], palpR1: [0, 0, 0],
  mod: Object.fromEntries(SPIDER_LEGS.map(l => [l, [0, 0, 0]])) };
const Wk = { body: { y: .1, z: -.1, rot: [-.45, 0, 0] }, abdomen: [.35, 0, 0], fangL: [-.5, 0, .45], fangR: [-.5, 0, -.45], palpL1: [-.6, 0, .2], palpR1: [-.6, 0, -.2],
  mod: { l1: [.05, .8, .25], r1: [-.05, .8, .25], l2: [.05, .45, .12], r2: [-.05, .45, .12], l3: [0, 0, -.06], r3: [0, 0, -.06], l4: [0, 0, -.1], r4: [0, 0, -.1] } };
const Ik = { body: { y: -.12, z: .38, rot: [.2, 0, 0] }, abdomen: [-.1, 0, 0], fangL: [.5, 0, -.1], fangR: [.5, 0, .1], palpL1: [.3, 0, 0], palpR1: [.3, 0, 0],
  mod: { l1: [-.08, 0, .55], r1: [.08, 0, .55], l2: [0, 0, .4], r2: [0, 0, .4], l3: [0, 0, .25], r3: [0, 0, .25], l4: [0, 0, .12], r4: [0, 0, .12] } };
function mixK(a, b, t) {
  const m = (x, y) => x.map((v, i) => v + (y[i] - v) * t);
  return { body: { y: lerp(a.body.y, b.body.y, t), z: lerp(a.body.z, b.body.z, t), rot: m(a.body.rot, b.body.rot) },
    ...Object.fromEntries(['abdomen', 'fangL', 'fangR', 'palpL1', 'palpR1'].map(k => [k, m(a[k], b[k])])),
    mod: Object.fromEntries(SPIDER_LEGS.map(l => [l, m(a.mod[l], b.mod[l])])) };
}
const realize = K => ({ ...K, feet: restFeet(K.mod) });
function deathPose(dur) {   // the body drops, the legs curl in under it (in FK), a last twitch
  return t => {
    const u = t / dur, k = easeOut(u / .7), tw = .15 * pulse(u, .55, .25);
    const fk = Object.fromEntries(SPIDER_LEGS.map(l => [l, [0, -(.35 + tw) * k, 1.9 * k, 1.3 * k]]));
    return { body: { y: -(BODY_Y - .2) * smooth(u / .5), rot: [.08 * k, 0, 0] }, abdomen: [.12 * k, 0, 0], fangL: [.3 * k, 0, 0], fangR: [.3 * k, 0, 0], palpL1: [.6 * k, 0, 0], palpR1: [.6 * k, 0, 0], fk };
  };
}

let cache = null;
export function getSpiderClips() {
  if (cache) return cache;
  const S = CONFIG.animalAnim.spider, AA = CONFIG.animalAnim, ti = CONFIG.combat.strikeTime, dur = AA.strike, hold = .08;
  const walk = { stride: S.walk.stride, duty: .62, lift: .13, bob: .012, pitch: .015 }, run = { stride: S.run.stride, duty: .5, lift: .18, bob: .025, pitch: .03 };
  cache = {
    idle: sample('idle', 8, 64, idlePose()),
    walk: sample('walk', 1, 32, gaitPose(walk)),
    run: sample('run', 1, 32, gaitPose(run)),
    windup: sample('windup', 1, 12, u => realize(mixK(N, Wk, smooth(u)))),
    strike: sample('strike', dur, Math.round(dur * 40), t => realize(t < ti ? mixK(Wk, Ik, easeOut(t / ti)) : t < ti + hold ? Ik : mixK(Ik, N, smooth((t - ti - hold) / (dur - ti - hold))))),
    death: sample('death', AA.death, Math.round(AA.death * 30), deathPose(AA.death)),
    strides: { walk: walk.stride, run: run.stride }, legK: 1,
  };
  return cache;
}
