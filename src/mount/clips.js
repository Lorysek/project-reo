// Riding-animal clips, generated in code: every clip is sampled from a pose function on an unskinned copy of the skeleton
// (mount/rig.js), one quaternion track per bone plus the spine's position. No randomness.
// - The body (spine bob / pitch / roll / yaw, the back's flex, neck, head, jaw, ears, tail, the shoulder blades) comes from
//   per-gait functions of the phase.
// - The legs are solved from their hooves: in STANCE the sole stays on the ground and moves back exactly stride × duty per
//   cycle (so a playback that follows the speed never slides), the lower leg tilts with it; in SWING the knee (front) / hock
//   (hind) travels from its lift-off to its touch-down place on a raised arc while the lower leg folds back (knee and hock
//   flex, the fetlock folds the hoof under) and unfolds for the landing. The upper leg and the forearm / gaskin are an analytic
//   two-bone IK from the point of the shoulder / hip joint to the knee / hock (the elbow points back, the stifle forward).
// Gaits (CONFIG.mountAnim): walk = a 4-beat lateral walk (left hind, left fore, right hind, right fore) with the head nodding
// twice per stride; run = a transverse gallop, right lead (left hind, right hind, left fore, right fore, then a suspension),
// with the body bouncing and see-sawing and the neck moving with it. Idle = weight shifts with one hind leg resting, tail
// swishes, ear flicks, slow head turns, breathing; graze = the head down at the grass, chewing.
// Everything that depends on the skeleton's proportions lives in a KIT (quadKit(build, opts)): the riding animals use the
// horse's (HORSE), the wild and farm animals (animals/clips.js) their own, with the gait lengths scaled by their leg length,
// their own muzzle point and a neck carry (a constant tilt of the neck and head added to every pose: the boar's low head).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { HORSE, LEGS, MOUNT_BONES, buildKey, buildMountBones, hoofSole, legBones, mountBonePositions } from './rig.js';

const TAU = Math.PI * 2;
const clamp01 = t => Math.min(1, Math.max(0, t)), smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
// a pulse: 0 outside [t0, t0 + len], rising and falling smoothly inside (for swishes, flicks, the resting leg)
const pulse = (t, t0, len) => { const u = (t - t0) / len; return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u) ** 2; };
const plateau = (t, t0, t1, ramp) => smooth((t - t0) / ramp) * (1 - smooth((t - t1 + ramp) / ramp));

const V = (a) => new THREE.Vector3(...a);
const _x = new THREE.Vector3(1, 0, 0), rotX = (v, a) => v.clone().applyAxisAngle(_x, a);
// gait lengths of the horse scaled to another leg length k (stride, reach, lift, the fetlock's sink, the leg length used for
// the lower leg's tilt and the swinging hoof's clearance)
export const scaleGait = (G, k) => k === 1 ? G : { ...G, stride: G.stride * k, reachF: G.reachF * k, reachH: G.reachH * k, liftF: G.liftF * k, liftH: G.liftH * k,
  bob: G.bob * k, legLen: 1.1 * k, clear: .035 * k };

// The leg's targets for a gait phase q (0 = touch-down): stance → the sole on the ground; swing → the knee / hock on its arc.
// The lower leg's angles (rad about x, + = its lower end backward): aC cannon, aP pastern, aH hoof.
function legTargets(L, q, G) {
  const D = G.stride * G.duty, z0 = L.S.z + (L.front ? G.reachF : G.reachH), tilt = G.tilt * Math.atan(D / 2 / (G.legLen ?? 1.1));
  const stance = u => {   // u 0 … 1 over the stance: the sole from D/2 ahead to D/2 behind; the lower leg tilts with the leg
    const aC = lerp(-tilt, tilt, u) * (L.front ? 1 : .6), sink = G.sink * Math.sin(Math.PI * u);   // the fetlock sinks under load
    return { S: new THREE.Vector3(L.S.x, L.S.y, z0 + D / 2 - u * D), aC, aP: aC - sink * (L.front ? 1 : .8), aH: 0 };
  };
  const kneeOf = s => s.S.clone().sub(rotX(L.h, s.aH)).sub(rotX(L.p, s.aP)).sub(rotX(L.c, s.aC));
  if (q < G.duty) { const s = stance(q / G.duty); return { mode: 'stance', ...s, K: kneeOf(s) }; }
  const u = (q - G.duty) / (1 - G.duty), off = stance(1), on = stance(0);
  const fold = Math.sin(Math.PI * Math.min(1, u * 1.08)) ** .9, e = smooth(u);
  const K = kneeOf(off).lerp(kneeOf(on), e); K.y += (L.front ? G.liftF : G.liftH) * Math.sin(Math.PI * u);
  const aC = lerp(off.aC, on.aC, e) + (L.front ? G.foldF : G.foldH) * fold;
  const aP = aC + G.fetFold * Math.sin(Math.PI * Math.min(1, u * 1.15)), aH = aP + G.fetFold * .3 * fold;
  // keep the swinging hoof off the ground until the touch-down (raise the knee / hock by what is missing)
  const sy = K.y + rotX(L.c, aC).y + rotX(L.p, aP).y + rotX(L.h, aH).y, need = (G.clear ?? .035) * Math.sin(Math.PI * Math.min(1, u * 1.05)) ** .5;
  if (sy < need) K.y += need - sy;
  return { mode: 'swing', K, aC, aP, aH };
}

export const stretch = { max: 0, by: {} };   // debug: the largest hip-to-knee distance / leg length met while sampling (over 1 = the hoof cannot reach)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _P = new THREE.Vector3(), _E = new THREE.Vector3(),
  _d = new THREE.Vector3(), _pole = new THREE.Vector3();
// world (model) rotation that turns the bind segment `from` onto `to`
const _a = new THREE.Vector3(), aim = (from, to) => new THREE.Quaternion().setFromUnitVectors(_a.copy(from).normalize(), to.clone().normalize());

// the muzzle's tip in the head bone's frame (bind; mount/model.js builds the head to end here)
export const MUZZLE = [0, -.36, .5];

/* =====================================================================
   The kit of one skeleton proportion: build = proportions (mount/rig.js HORSE or an animal's), opts = { muzzle (in the head
   frame), carry: [neck1, head] (rad added to every pose), name (clip name prefix) }. Cached by its proportions.
   ===================================================================== */
const kits = new Map();
export function quadKit(build = HORSE, opts = {}) {
  const key = buildKey(build) + '|' + (opts.name || '');
  if (kits.has(key)) return kits.get(key);
  const BP = mountBonePositions(build), SOLE = V(hoofSole(build)), MZ = opts.muzzle || MUZZLE, carry = opts.carry || [0, 0], prefix = opts.name || 'mount';
  const legK = build.leg ?? 1;
  const LEG = Object.fromEntries(LEGS.map(l => {
  const b = legBones(l), J = b.map(n => V(BP[n])), S = J[5].clone().add(SOLE).setX(J[5].x);
  return [l, { bones: b, J, S, L1: J[2].distanceTo(J[1]), L2: J[3].distanceTo(J[2]),
    c: J[4].clone().sub(J[3]), p: J[5].clone().sub(J[4]), h: S.clone().sub(J[5]),
    bind: [J[1].clone().sub(J[0]), J[2].clone().sub(J[1]), J[3].clone().sub(J[2]), J[4].clone().sub(J[3]), J[5].clone().sub(J[4])],
    front: l[0] === 'f', side: l[1] === 'l' ? 1 : -1 }];
}));
let curClip = '';
const bones = buildMountBones(build), bindPos = Object.fromEntries(MOUNT_BONES.map(n => [n, bones[n].position.clone()]));
const setE = (b, r) => { if (r) bones[b].quaternion.setFromEuler(_e.set(r[0], r[1], r[2])); };

// Pose one leg: its top bone already placed by the body pose; P = the upper bone's pivot after the body FK.
function solveLeg(L, T) {
  const top = bones[L.bones[0]], up = bones[L.bones[1]];
  top.updateMatrixWorld(true); up.getWorldPosition(_P);
  const K = T.K;
  // two-bone IK P → E → K (the elbow bends back, the stifle forward)
  _d.subVectors(K, _P); const dist = Math.min(Math.max(_d.length(), Math.abs(L.L1 - L.L2) + 1e-3), L.L1 + L.L2 - 1e-3); _d.normalize();
  const a = (L.L1 * L.L1 - L.L2 * L.L2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L.L1 * L.L1 - a * a));
  _pole.set(0, 0, L.front ? -1 : 1); _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
  { const s = _P.distanceTo(K) / (L.L1 + L.L2), key = curClip + ':' + L.bones[0].slice(0, 2); stretch.max = Math.max(stretch.max, s); stretch.by[key] = Math.max(stretch.by[key] || 0, s); }
  _E.copy(_P).addScaledVector(_d, a).addScaledVector(_pole, h);
  const Kr = _P.clone().addScaledVector(_d, dist);   // the knee actually reached
  const F = Kr.clone().add(rotX(L.c, T.aC)), C = F.clone().add(rotX(L.p, T.aP));
  const world = [aim(L.bind[1], _E.clone().sub(_P)), aim(L.bind[2], Kr.clone().sub(_E)), aim(L.bind[3], F.clone().sub(Kr)), aim(L.bind[4], C.clone().sub(F)),
    new THREE.Quaternion().setFromAxisAngle(_x, T.aH)];
  top.getWorldQuaternion(_q2);
  for (let i = 0; i < 5; i++) { const b = bones[L.bones[i + 1]]; b.quaternion.copy(_q2.clone().invert().multiply(world[i])); _q2.copy(world[i]); }
}

// pose(t) → { spineY, spineZ, spine, hips, chest, neck1, neck2, head, jaw, earL, earR, tail1…3, tops: { fl: rad … },
// legs: { fl: targets … } } (a leg's targets may instead be { fk: [x rad of its 5 lower bones] }: set directly, no IK)
function applyPose(P) {
  for (const n of MOUNT_BONES) { bones[n].position.copy(bindPos[n]); bones[n].quaternion.identity(); }
  bones.spine.position.y += P.spineY || 0; bones.spine.position.z += P.spineZ || 0;
  for (const n of ['spine', 'hips', 'chest', 'neck1', 'neck2', 'head', 'jaw', 'earL', 'earR', 'tail1', 'tail2', 'tail3']) setE(n, P[n]);
  if (carry[0]) bones.neck1.quaternion.premultiply(_q.setFromAxisAngle(_x, carry[0]));
  if (carry[1]) bones.head.quaternion.premultiply(_q.setFromAxisAngle(_x, carry[1]));
  for (const l of LEGS) bones[l + (l[0] === 'f' ? 'Shoulder' : 'Hip')].quaternion.setFromAxisAngle(_x, P.tops?.[l] || 0);
  bones.root.updateMatrixWorld(true);
  for (const l of LEGS) { const T = P.legs[l]; if (T.fk) T.fk.forEach((a, i) => bones[LEG[l].bones[i + 1]].quaternion.setFromAxisAngle(_x, a)); else solveLeg(LEG[l], T); }
}
function sample(name, duration, n, pose) {
  name = prefix + ':' + name; curClip = name;
  const times = [], q = Object.fromEntries(MOUNT_BONES.map(b => [b, []])), sp = [], last = {};
  for (let i = 0; i <= n; i++) {
    const t = duration * i / n; times.push(t); applyPose(pose(t));
    for (const b of MOUNT_BONES) {
      _q.copy(bones[b].quaternion); if (last[b] && last[b].dot(_q) < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w);
      (last[b] ||= new THREE.Quaternion()).copy(_q); q[b].push(_q.x, _q.y, _q.z, _q.w);
    }
    sp.push(...bones.spine.position.toArray());
  }
  const tracks = MOUNT_BONES.filter(b => b !== 'root').map(b => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, q[b]));
  tracks.push(new THREE.VectorKeyframeTrack('spine.position', times, sp));
  return new THREE.AnimationClip(name, duration, tracks);
}

/* ---------- the poses ---------- */
// all four hooves planted square under the body; mod[leg] = { y, z, fold } lifts / moves a hoof and flexes the lower leg (a
// resting hind leg: the hoof tipped onto its toe, the fetlock and the hock bent)
const standLegs = (mod = {}) => Object.fromEntries(LEGS.map(l => {
  const L = LEG[l], m = mod[l] || {}, f = m.fold || 0, S = L.S.clone(); S.y += m.y || 0; S.z += m.z || 0;
  const T = { mode: 'stance', S, aC: f * .25, aP: f, aH: f * 1.1 };
  T.K = S.clone().sub(rotX(L.h, T.aH)).sub(rotX(L.p, T.aP)).sub(rotX(L.c, T.aC));
  return [l, T];
}));

function gaitPose(G, run) {
  G = scaleGait(G, legK);
  return p => {
    const legs = {}, tops = {};
    for (const l of LEGS) { const q = ((p - G.order[l]) % 1 + 1) % 1; legs[l] = legTargets(LEG[l], q, G);
      tops[l] = (l[0] === 'f' ? 1 : .35) * G.scap * .5 * (1 + Math.sin(TAU * (q - G.duty / 2))); }   // the shoulder blade swings back with the stance (rotated forward it would lift the leg out of reach)
    if (run) {   // gallop: one bounce per stride (lowest in the support, highest in the suspension), the see-saw pitch, the back flexing
      const bob = G.bob * Math.cos(TAU * (p - .86)), pitch = -G.pitch * Math.sin(TAU * (p + .05)), nod = G.nod * Math.sin(TAU * (p - .3));
      return { spineY: bob, spine: [pitch, 0, .012 * Math.sin(TAU * p)], hips: [-G.flex * Math.sin(TAU * (p + .1)), 0, 0], chest: [G.flex * Math.sin(TAU * (p - .2)), 0, 0],
        neck1: [G.neck + nod * .6 - pitch * .8, 0, 0], neck2: [nod * .5, 0, 0], head: [-.1 - nod * .3, 0, 0], jaw: [.04, 0, 0],
        earL: [-.25, 0, -.1], earR: [-.25, 0, .1], tail1: [G.tail + .08 * Math.sin(TAU * (p - .2)), .06 * Math.sin(TAU * p), 0], tail2: [.15 + .1 * Math.sin(TAU * (p - .35)), 0, 0], tail3: [.1 * Math.sin(TAU * (p - .5)), 0, 0],
        tops, legs };
    }
    // walk: the body rises over each supporting leg (twice per stride), rolls a little, the head nods with each fore step
    const nod = G.nod * Math.sin(2 * TAU * (p - .17)), bob = G.bob * Math.cos(2 * TAU * (p - .1));
    return { spineY: bob, spine: [G.pitch * Math.sin(2 * TAU * p), .015 * Math.sin(TAU * (p - .1)), .018 * Math.sin(TAU * (p - .1))],
      neck1: [G.neck + nod, .03 * Math.sin(TAU * p), 0], neck2: [nod * .4, 0, 0], head: [-nod * .5, 0, 0],
      earL: [-.1 + .06 * Math.sin(TAU * p), 0, -.1], earR: [-.1 + .06 * Math.sin(TAU * (p + .5)), 0, .1],
      tail1: [G.tail, .12 * Math.sin(TAU * (p - .1)), 0], tail2: [.1, .08 * Math.sin(TAU * (p - .25)), 0], tail3: [0, .06 * Math.sin(TAU * (p - .4)), 0], tops, legs };
  };
}

// Idle (9 s loop): the weight on three legs with one hind leg resting on its toe (right, then left), small roll with it,
// breathing, slow head turns, two tail swishes and ear flicks at their own times.
function idlePose() {
  const T = 9;
  return t => {
    const restR = plateau(t, .4, 4.3, .7), restL = plateau(t, 4.9, 8.7, .7), br = Math.sin(TAU * t / 3);
    const swish = Math.sin(TAU * t * 1.6) * (pulse(t, 1.8, 1.1) + pulse(t, 6.2, 1.3)), look = Math.sin(TAU * t / T + 1);
    const flickL = pulse(t, 1.1, .35) + pulse(t, 7.0, .3), flickR = pulse(t, 3.3, .35) + pulse(t, 7.05, .3);
    const rest = { hr: { y: .035 * legK * restR, z: .07 * legK * restR, fold: .55 * restR }, hl: { y: .035 * legK * restL, z: .07 * legK * restL, fold: .55 * restL } };
    return { spineY: .004 * br - .025 * (restR + restL), spine: [0, 0, .022 * (restL - restR)], hips: [0, 0, .02 * (restR - restL)], chest: [-.006 * br, 0, 0],
      neck1: [.08 + .03 * Math.sin(TAU * t / T * 2), .18 * look, 0], neck2: [.02, .08 * look, 0], head: [-.04, .12 * Math.sin(TAU * t / T + 1.6), 0], jaw: [.02, 0, 0],
      earL: [-.15 - .55 * flickL, .2 * look, -.12 - .4 * flickL], earR: [-.15 - .5 * flickR, .2 * look, .12 + .4 * flickR],
      tail1: [.05 + .15 * Math.abs(swish), .55 * swish, 0], tail2: [.05, .35 * swish, 0], tail3: [0, .25 * swish, 0],
      tops: {}, legs: standLegs(rest) };
  };
}
// Graze (6 s loop): the neck lowered until the muzzle reaches the grass, chewing, a front leg a step forward, an idle tail.
let grazeK = null;
function grazePose() {
  if (grazeK === null) {   // how far to lower the neck so the muzzle (in the head frame: MZ) touches y ≈ 0.07 × leg
    const at = k => { applyPose({ neck1: [1.0 * k, 0, 0], neck2: [.5 * k, 0, 0], head: [.3 * k, 0, 0], legs: standLegs({ fl: { z: .15 * legK } }), tops: {} });
      bones.head.updateMatrixWorld(true); return bones.head.localToWorld(V(MZ)).y; };
    let lo = 0, hi = 1.6; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (at(m) > .07 * legK) lo = m; else hi = m; }
    grazeK = lo;
  }
  const k = grazeK;
  return t => {
    const chew = Math.max(0, Math.sin(TAU * t * 1.4)), swish = Math.sin(TAU * t * 1.5) * pulse(t, 2.5, 1.2), step = Math.sin(TAU * t / 6);
    return { spineY: -.01, spine: [.03, 0, 0], neck1: [1.0 * k, .05 * step, 0], neck2: [.5 * k, 0, 0], head: [.3 * k + .03 * step, .06 * step, 0], jaw: [.06 + .12 * chew, 0, 0],
      earL: [.1, .3, -.3], earR: [.1, -.3, .3], tail1: [.05, .45 * swish, 0], tail2: [.05, .3 * swish, 0], tail3: [0, .2 * swish, 0],
      tops: { fl: .08 }, legs: standLegs({ fl: { z: .15 * legK } }) };
  };
}

  const kit = { build, BP, LEG, bones, legK, muzzle: MZ, applyPose, sample, standLegs, gaitPose, idlePose, grazePose, legTargets, rotX };
  kits.set(key, kit);
  return kit;
}

// The riding animals' clips: { idle, graze, walk, run } (walk and run: duration 1, scrubbed by the stride phase).
let cache = null;
export function getMountClips() {
  if (cache) return cache;
  const A = CONFIG.mountAnim, K = quadKit(HORSE);
  cache = {
    idle: K.sample('idle', 9, 72, K.idlePose()),
    graze: K.sample('graze', 6, 48, K.grazePose()),
    walk: K.sample('walk', 1, 32, K.gaitPose(A.walk, false)),
    run: K.sample('run', 1, 32, K.gaitPose(A.run, true)),
  };
  return cache;
}
