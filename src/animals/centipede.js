// The Chřestinoh: a giant centipede of the dark forest ravines, longer than a horse and low to the ground. Its own skeleton,
// ONE SkinnedMesh (+ the x-ray silhouette) and clips generated in code, the same way as the spider (animals/spider.js).
//   root ─ b6 (the middle segment) ─┬ b5 ─ b4 ─ … ─ b0 ─ head ─ mandL, mandR, antL, antR   (toward the head)
//                                   └ b7 ─ b8 ─ … ─ b12                                   (toward the tail)
//   every segment bN ─ pN (its back plate: the rattle shivers it) and Na ─ Nb per side (L / R: the hip and the knee of its leg)
// Bind pose: lying, facing +z, the feet on y = 0, its left side at +x; the body is CONFIG.animalLooks.centipede.segments
// segments long. The segments are rigid (the overlapping plates and the glowing joints between them hide the bends).
// Gait: a metachronal wave running from the front legs to the back (each leg a set share of the cycle after the one in front
// of it, the two sides half a cycle apart), every leg swinging forward in the air and pushing back on the ground; the body
// undulates slightly from side to side. The stride (the distance per cycle) follows from the legs' swing, so the animator
// advancing the cycle by the distance keeps the feet from sliding. Idle: the antennae twitch, the mandibles click, the body
// shifts. Windup: it rears up its front segments like a cobra, the mandibles spread; strike: it lunges and bites down;
// death: it curls up on its side. The rattle (a shiver of the plates and the legs when aggroed or running) is added per frame
// by the animator (centipedeRattle).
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
const N = 13, MID = 6, SP = .31, Y0 = .34, Z0 = 1.75;   // segments, the middle one, spacing, body height, the first one's z
const WIDTH = [.3, .33, .35, .36, .37, .37, .37, .36, .35, .33, .3, .26, .21];   // half widths
const zc = i => Z0 - i * SP, SIDES = [['L', 1], ['R', -1]];
const SEGS = Array.from({ length: N }, (_, i) => 'b' + i), PLATES = SEGS.map((_, i) => 'p' + i);
const LEGS = SEGS.flatMap((_, i) => SIDES.map(([s]) => s + i));   // 'L0', 'R0', … 'L12', 'R12'
export const CENTIPEDE_BONES = ['root', ...SEGS, 'head', 'mandL', 'mandR', 'antL', 'antR', ...PLATES, ...LEGS.flatMap(l => [l + 'a', l + 'b'])];
const CBONE = Object.fromEntries(CENTIPEDE_BONES.map((n, i) => [n, i]));
// a leg's joints at bind: hip, knee, foot (the front legs reach a little forward, the back ones back)
function legJoints(i, s) {
  const w = WIDTH[i] * .85, dz = (MID - i) * .014, z = zc(i);
  return { H: [s * w, Y0 - .06, z], K: [s * (w + .34), Y0 + .1, z + dz], F: [s * (w + .6), 0, z + dz * 1.8] };
}
const LJ = Object.fromEntries(LEGS.map(l => [l, legJoints(+l.slice(1), l[0] === 'L' ? 1 : -1)]));
const PARENT = { head: 'b0', mandL: 'head', mandR: 'head', antL: 'head', antR: 'head' };
SEGS.forEach((b, i) => { PARENT[b] = i === MID ? 'root' : i < MID ? SEGS[i + 1] : SEGS[i - 1]; PARENT[PLATES[i]] = b; });
for (const l of LEGS) { PARENT[l + 'a'] = 'b' + l.slice(1); PARENT[l + 'b'] = l + 'a'; }
const HEAD_Z = 2.08;
function bonePositions() {
  const P = { root: [0, 0, 0], head: [0, Y0 + .02, HEAD_Z], mandL: [.12, Y0 - .05, 2.3], mandR: [-.12, Y0 - .05, 2.3], antL: [.09, Y0 + .08, 2.32], antR: [-.09, Y0 + .08, 2.32] };
  SEGS.forEach((b, i) => { P[b] = [0, Y0, zc(i)]; P[PLATES[i]] = [0, Y0, zc(i)]; });
  for (const l of LEGS) { P[l + 'a'] = LJ[l].H; P[l + 'b'] = LJ[l].K; }
  return P;
}
const BP = bonePositions();
function buildBones() {
  const bones = {};
  for (const n of CENTIPEDE_BONES) { const b = new THREE.Bone(); b.name = n; bones[n] = b; }
  // parents before children: the chain from the middle outward
  const order = ['root', ...[MID, ...Array.from({ length: MID }, (_, k) => MID - 1 - k), ...Array.from({ length: N - MID - 1 }, (_, k) => MID + 1 + k)].map(i => SEGS[i])];
  for (const n of CENTIPEDE_BONES) if (!order.includes(n)) order.push(n);
  for (const n of order) if (n !== 'root') { const p = BP[n], q = BP[PARENT[n]]; bones[n].position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); bones[PARENT[n]].add(bones[n]); }
  return bones;
}
let template = null;
function createRig() {
  if (!template) {
    const bones = buildBones(), group = new THREE.Group(); group.add(bones.root);
    const g = new THREE.BufferGeometry();
    for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['shine', 1], ['skinWeight', 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute([], n));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([], 4));
    const skeleton = new THREE.Skeleton(CENTIPEDE_BONES.map(n => bones[n])), body = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial());
    body.name = 'centipedeMesh'; group.add(body); group.updateMatrixWorld(true); body.bind(skeleton);
    template = group;
  }
  const root = cloneSkinned(template), body = root.getObjectByName('centipedeMesh'), skeleton = body.skeleton;
  return { root, body, skeleton, bones: Object.fromEntries(skeleton.bones.map(b => [b.name, b])) };
}

/* ---------- the model ---------- */
let geoCached = null;
function centipedeGeometry() {
  if (geoCached) return geoCached;
  const LK = CONFIG.animalLooks.centipede, { p: part, mats } = makePartFn(), root = new THREE.Group(), frames = [];
  const frame = (bone, tag) => { const g = new THREE.Group(); g.userData.skin = rigid(bone); g.userData.tag = tag || bone; root.add(g); frames.push(g); return g; };
  const seg = (par, a, b, ra, rb, c, n = 6) => {
    const A = V(a), B = V(b), d = A.clone().sub(B), o = part(par, new THREE.CylinderGeometry(ra, rb, d.length(), n), c);
    o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.setFromUnitVectors(Y, d.normalize()); return o;
  };
  const ball = (par, at, r, c, s = [1, 1, 1], det = 1) => part(par, new THREE.IcosahedronGeometry(r, det), c, ...at, 0, 0, 0, ...s);
  const shiny = (o, k) => { o.material.userData.shine = k; return o; };
  for (let i = 0; i < N; i++) {
    const w = WIDTH[i], h = w * .42, z = zc(i), f = frame(SEGS[i]), pl = frame(PLATES[i]);
    // the underbelly (amber) and the glowing joint behind the segment (seen between the plates)
    ball(f, [0, Y0 - .05, z], 1, LK.belly, [w * .94, h * .78, SP * .6]);
    if (i < N - 1) part(f, new THREE.CylinderGeometry(w * .8, w * .8, .06, 10), LK.glow, 0, Y0 - .01, z - SP * .5, Math.PI / 2, 0, 0, 1, 1, .7);
    // the back plate: a low dome overlapping the next one, its rear edge lifted, a bluish sheen ridge and rims (rings from the
    // back to the front, as loft() expects)
    const rings = [[-SP * .62, .9, .03], [-SP * .2, 1.02, .005], [SP * .3, 1, 0], [SP * .58, .8, -.01]].map(([dz, k, dy]) => ({ c: [0, Y0 - h * .15 + dy, z + dz], pts: ellipse(w * 1.04 * k, h * 1.25 * k, 14, .95) }));
    shiny(part(pl, loft(rings, { capPush: .01 }), LK.chitin), LK.chitinShine);
    shiny(part(pl, new THREE.BoxGeometry(.05, .02, SP * .95), LK.sheen, 0, Y0 + h * 1.05 + .005, z - .02), LK.sheenShine);
    for (const [, s] of SIDES) shiny(part(pl, new THREE.BoxGeometry(.03, .02, SP * .9), LK.sheen, s * w * .78, Y0 + h * .55, z - .02, 0, 0, s * -.6), LK.sheenShine);
    // the legs: hip, upper leg, knee, lower leg with a dark hooked tip
    for (const [S, s] of SIDES) {
      const { H, K, F } = LJ[S + i], a = frame(S + i + 'a'), b = frame(S + i + 'b');
      ball(a, H, .055, LK.legDark); seg(a, H, K, .05, .04, LK.leg);
      ball(b, K, .045, LK.legDark);
      const T = V(K).lerp(V(F), .78).toArray(); T[0] += s * .02;
      seg(b, K, T, .04, .028, LK.leg); seg(b, T, F, .028, .006, LK.legTip, 5);
      part(b, new THREE.ConeGeometry(.018, .07, 4), LK.legTip, T[0] - s * .025, T[1] - .02, T[2] + .02, .9, 0, s * .4);   // the hook
    }
  }
  // the head: a broad flat capsule, the eyes, the plate; the forcipules (mandibles) and the antennae on their own bones
  const hd = frame('head'), HZ = HEAD_Z;
  shiny(part(hd, loft([[-.12, .78], [0, 1], [.14, .92], [.26, .62], [.31, .3]].map(([dz, k]) => ({ c: [0, Y0 + .01, HZ + dz], pts: ellipse(.36 * k, .15 * k, 14, .7) })), { capPush: .02 }), LK.chitin), LK.chitinShine);
  ball(hd, [0, Y0 - .06, HZ + .08], 1, LK.belly, [.26, .06, .18]);
  shiny(part(hd, new THREE.BoxGeometry(.06, .02, .3), LK.sheen, 0, Y0 + .16, HZ + .06), LK.sheenShine);
  for (const [, s] of SIDES) for (const [x, y, z, r] of [[.2, .1, .26, .028], [.24, .08, .2, .022], [.17, .12, .19, .02], [.26, .06, .13, .018]]) {
    shiny(ball(hd, [s * x, Y0 + y, HZ + z], r, LK.eye), 1); ball(hd, [s * (x + .006), Y0 + y + r * .55, HZ + z + r * .4], r * .32, LK.eyeGlint, [1, 1, 1], 0);
  }
  for (const [n, s] of [['mandL', 1], ['mandR', -1]]) {
    const m = frame(n), P = [BP[n], [.2 * s, Y0 - .07, 2.47], [.17 * s, Y0 - .08, 2.62], [.06 * s, Y0 - .07, 2.7]];
    ball(m, P[0], .065, LK.legDark);
    seg(m, P[0], P[1], .06, .05, LK.mandible); seg(m, P[1], P[2], .05, .035, LK.mandible); seg(m, P[2], P[3], .035, .006, LK.legTip, 5);
  }
  for (const [n, s] of [['antL', 1], ['antR', -1]]) {
    const a = frame(n), P = [BP[n], [.22 * s, Y0 + .22, 2.62], [.32 * s, Y0 + .26, 2.9], [.37 * s, Y0 + .22, 3.08]];
    for (let k = 0; k < 3; k++) { seg(a, P[k], P[k + 1], .022 - k * .005, .017 - k * .005, k ? LK.leg : LK.legDark, 4); ball(a, P[k + 1], .02 - k * .004, LK.legDark, [1, 1, 1], 0); }
  }
  // the tail: the long ultimate legs trailing back
  const tl = frame(SEGS[N - 1], 'tail'), tz = zc(N - 1);
  for (const [, s] of SIDES) {
    const P = [[s * .14, Y0, tz - .1], [s * .3, Y0 + .06, tz - .5], [s * .4, Y0 + .02, tz - .85], [s * .44, Y0 - .06, tz - 1.05]];
    seg(tl, P[0], P[1], .045, .035, LK.leg); seg(tl, P[1], P[2], .035, .022, LK.leg); seg(tl, P[2], P[3], .022, .005, LK.legTip, 5);
  }
  const g = bakeFrames(root, frames, CBONE, new THREE.Sphere(new THREE.Vector3(0, .35, 0), 3.2));
  root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); Object.values(mats).forEach(m => m.dispose());
  return (geoCached = g);
}

export function buildCentipedeModel(scene, size = 1) {
  const LK = CONFIG.animalLooks.centipede, rig = createRig(), mat = bodyMaterial();
  rig.body.geometry = centipedeGeometry(); rig.body.material = mat; rig.body.castShadow = rig.body.receiveShadow = true; rig.body.renderOrder = 2;
  const S = LK.silhouette ? silhouetteMesh(rig.body, LK.silhouette) : null;
  const scale = LK.scale * size; rig.root.scale.setScalar(scale);
  scene.add(rig.root);
  return { ...rig, silMesh: S?.mesh || null, sil: S?.mat || null, mats: { merged: mat }, scale, species: 'centipede' };
}

/* ---------- the clips ---------- */
const bones = buildBones(), bindPos = Object.fromEntries(CENTIPEDE_BONES.map(n => [n, bones[n].position.clone()]));
const TRACKED = CENTIPEDE_BONES.filter(n => n !== 'root' && !PLATES.includes(n));   // the plates belong to the rattle
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const AX = { y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1), x: new THREE.Vector3(1, 0, 0) };

// pose: { y, z (the middle segment's offset), bend: [yaw per segment], pitch: [per segment], roll (the middle one),
// head, mandL, mandR, antL, antR: [x, y, z], legs: { L0: { yaw, lift, fold } … } }
// bend / pitch are given along the body (0 = the head end); the bones of the tail half bend the other way round, so one sign
// of bend is one curve of the whole body.
function applyPose(P) {
  for (const n of CENTIPEDE_BONES) { bones[n].position.copy(bindPos[n]); bones[n].quaternion.identity(); }
  bones.b6.position.y += P.y || 0; bones.b6.position.z += P.z || 0;
  for (let i = 0; i < N; i++) {
    const s = i > MID ? -1 : 1, yaw = (P.bend?.[i] || 0) * s, pitch = (P.pitch?.[i] || 0) * s;
    bones[SEGS[i]].quaternion.setFromEuler(_e.set(pitch, yaw, i === MID ? P.roll || 0 : 0, 'YXZ'));
  }
  for (const n of ['head', 'mandL', 'mandR', 'antL', 'antR']) if (P[n]) bones[n].quaternion.setFromEuler(_e.set(...P[n]));
  for (const l of LEGS) {
    const L = P.legs?.[l]; if (!L) continue;
    const s = l[0] === 'L' ? 1 : -1;
    bones[l + 'a'].quaternion.copy(_qa.setFromAxisAngle(AX.y, -s * (L.yaw || 0))).multiply(_qb.setFromAxisAngle(AX.z, s * (L.lift || 0)));
    bones[l + 'b'].quaternion.setFromAxisAngle(AX.z, -s * (L.fold || 0));
  }
}
function sample(name, duration, n, pose) {
  const times = [], q = Object.fromEntries(TRACKED.map(b => [b, []])), bp = [], last = {};
  for (let i = 0; i <= n; i++) {
    const t = duration * i / n; times.push(t); applyPose(pose(t));
    for (const b of TRACKED) {
      _q.copy(bones[b].quaternion); if (last[b] && last[b].dot(_q) < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      (last[b] ||= new THREE.Quaternion()).copy(_q); q[b].push(_q.x, _q.y, _q.z, _q.w);
    }
    bp.push(...bones.b6.position.toArray());
  }
  const tracks = TRACKED.map(b => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, q[b]));
  tracks.push(new THREE.VectorKeyframeTrack('b6.position', times, bp));
  return new THREE.AnimationClip('centipede:' + name, duration, tracks);
}

const zeros = () => new Array(N).fill(0);
// the metachronal gait: each leg WAVE of a cycle after the one in front, the right side half a cycle after the left
function gaitPose(G) {
  return p => {
    const legs = {}, bend = zeros();
    for (const l of LEGS) {
      const i = +l.slice(1), q = ((p - i * G.wave + (l[0] === 'R' ? .5 : 0)) % 1 + 1) % 1;
      if (q < G.duty) legs[l] = { yaw: G.swing * (1 - 2 * q / G.duty), lift: 0, fold: 0 };
      else { const u = (q - G.duty) / (1 - G.duty); legs[l] = { yaw: -G.swing + 2 * G.swing * smooth(u), lift: G.lift * Math.sin(Math.PI * u), fold: G.fold * Math.sin(Math.PI * u) }; }
    }
    for (let i = 0; i < N; i++) bend[i] = G.undulate * Math.sin(TAU * (p - i / G.wavelength));
    return { y: G.bob * Math.sin(2 * TAU * p), bend, legs, antL: [-.15 + .08 * Math.sin(TAU * p), .1, 0], antR: [-.15 + .08 * Math.sin(TAU * p + 1), -.1, 0], head: [0, -bend[0] * .6, 0] };
  };
}
const restLegs = (mod = {}) => Object.fromEntries(LEGS.map(l => [l, mod[l] || { yaw: 0, lift: 0, fold: 0 }]));
function idlePose() {   // 8 s: the body shifting slowly, the antennae twitching, the mandibles clicking, a few legs shifting
  return t => {
    const sh = Math.sin(TAU * t / 8), bend = Array.from({ length: N }, (_, i) => .035 * sh * Math.sin(Math.PI * i / (N - 1) * 1.5 + .4));
    const mod = {};
    for (const [l, t0] of [['L3', 1.6], ['R7', 2.8], ['L10', 4.1], ['R2', 5.3], ['L6', 6.7]]) { const k = pulse(t, t0, .45); if (k) mod[l] = { yaw: .2 * k, lift: .35 * k, fold: .2 * k }; }
    const twL = pulse(t, .6, .22) + pulse(t, 3.3, .2) + pulse(t, 6.1, .25), twR = pulse(t, 1.9, .2) + pulse(t, 4.6, .22) + pulse(t, 7.2, .2);
    const click = pulse(t, 1.0, .16) + pulse(t, 1.22, .16) + pulse(t, 5.0, .16) + pulse(t, 5.22, .16) + pulse(t, 5.44, .16);
    return { y: .006 * Math.sin(TAU * t / 2.7), bend, legs: restLegs(mod), head: [.04 * Math.sin(TAU * t / 4), .08 * sh, 0],
      antL: [-.1 - .35 * twL, .15 * Math.sin(TAU * t / 3.1) + .2 * twL, 0], antR: [-.1 - .35 * twR, -.15 * Math.sin(TAU * t / 3.4) - .2 * twR, 0],
      mandL: [0, -.3 * click, 0], mandR: [0, .3 * click, 0] };
  };
}
// the attack's key poses: W = reared up like a cobra, I = the bite at the end of the lunge
const FRONT = 6;   // the segments that rear: b0 … b5
const key = (pitch, o) => ({ y: 0, z: 0, pitch, head: [0, 0, 0], mandL: [0, 0, 0], mandR: [0, 0, 0], antL: [0, 0, 0], antR: [0, 0, 0], frontLegs: 0, ...o });
const Nk = key(zeros());
const Wk = key([.3, .35, -.1, -.4, -.35, -.15, 0, 0, 0, 0, 0, 0, 0], { y: .02, z: -.12, head: [.3, 0, 0], mandL: [0, .5, 0], mandR: [0, -.5, 0], antL: [-.5, .3, 0], antR: [-.5, -.3, 0], frontLegs: 1 });
const Ik = key([.12, .05, .06, .05, .03, .02, 0, 0, 0, 0, 0, 0, 0], { y: -.04, z: .42, head: [.18, 0, 0], mandL: [0, -.2, 0], mandR: [0, .2, 0], antL: [.2, .2, 0], antR: [.2, -.2, 0], frontLegs: .3 });
function mixK(a, b, t) {
  const m = (x, y) => x.map((v, i) => v + (y[i] - v) * t);
  return { y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), pitch: m(a.pitch, b.pitch), frontLegs: lerp(a.frontLegs, b.frontLegs, t),
    ...Object.fromEntries(['head', 'mandL', 'mandR', 'antL', 'antR'].map(k => [k, m(a[k], b[k])])) };
}
// the raised front segments lift their legs and paw the air; the rest stand braced a little wider
const realize = K => {
  const mod = {};
  for (const l of LEGS) { const i = +l.slice(1), k = i < FRONT ? K.frontLegs * (1 - i / FRONT * .5) : 0; mod[l] = { yaw: .35 * k, lift: .7 * k, fold: .5 * k }; }
  return { ...K, legs: mod };
};
function deathPose(dur) {   // it curls up on its side, the legs folding in, a last twitch
  return t => {
    const u = t / dur, k = easeOut(u / .75), tw = pulse(u, .6, .25);
    const bend = Array.from({ length: N }, (_, i) => .38 * k * (i === MID ? .5 : 1) + .05 * tw * Math.sin(i));
    const legs = Object.fromEntries(LEGS.map(l => [l, { yaw: .1 * Math.sin(+l.slice(1)) * k, lift: (.35 + .15 * tw) * k, fold: 1.1 * k }]));
    return { y: -.08 * smooth(u / .5), roll: .7 * k, bend, legs, head: [.3 * k, 0, 0], mandL: [0, -.3 * k, 0], mandR: [0, .3 * k, 0], antL: [.6 * k, 0, 0], antR: [.6 * k, 0, 0] };
  };
}

let cache = null;
export function getCentipedeClips() {
  if (cache) return cache;
  const S = CONFIG.animalAnim.centipede, AA = CONFIG.animalAnim, ti = CONFIG.combat.strikeTime, dur = AA.strike, hold = .08;
  // the stride: the feet travel 2 × reach × sin(swing) on the ground while the body moves the whole stride in duty of the cycle
  const reach = Math.abs(LJ.L6.F[0] - LJ.L6.H[0]), stride = G => 2 * reach * Math.sin(G.swing) / G.duty;
  const walk = { ...S.walk, wave: S.wave, wavelength: S.wavelength }, run = { ...S.run, wave: S.wave, wavelength: S.wavelength };
  cache = {
    idle: sample('idle', 8, 96, idlePose()),
    walk: sample('walk', 1, 48, gaitPose(walk)),
    run: sample('run', 1, 48, gaitPose(run)),
    windup: sample('windup', 1, 12, u => realize(mixK(Nk, Wk, smooth(u)))),
    strike: sample('strike', dur, Math.round(dur * 40), t => realize(t < ti ? mixK(Wk, Ik, easeOut(t / ti)) : t < ti + hold ? Ik : mixK(Ik, Nk, smooth((t - ti - hold) / (dur - ti - hold))))),
    death: sample('death', AA.death, Math.round(AA.death * 30), deathPose(AA.death)),
    strides: { walk: stride(walk), run: stride(run) }, legK: 1,
  };
  return cache;
}

// The rattle, per frame after the mixer: when aggroed or running the plates shiver (they have no clip tracks: their pose is
// set here) and the knees jitter (on the animator's clean pose). k = 0…1.
const RATTLE_KNEES = LEGS.map(l => l + 'b');
export const centipedeRattleBones = RATTLE_KNEES;
export function centipedeRattle(B, k, t) {
  const R = CONFIG.animalAnim.centipede.rattle;
  for (let i = 0; i < N; i++) {
    const p = B[PLATES[i]]; if (!p) continue;
    if (k < .01) { p.quaternion.identity(); continue; }
    p.quaternion.setFromEuler(_e.set(R.plate * k * Math.sin(t * R.freq + i * 1.7), 0, R.plate * .8 * k * Math.sin(t * R.freq * 1.13 + i * 2.3)));
  }
  if (k < .01) return;
  for (const [j, n] of RATTLE_KNEES.entries()) B[n]?.quaternion.multiply(_q.setFromAxisAngle(AX.z, R.leg * k * Math.sin(t * R.freq * .9 + j * 2.1)));
}
