// Character animation clips, generated in code: keyframe tracks (bone quaternions, the hips position) sampled from pose
// functions. Each clip belongs to ONE layer (legs / torso / armR / armL, see rig.js LAYER_BONES) and has tracks only for that
// layer's bones, so the animator can play an upper-body clip (wind-up, strike, guard) over a lower-body clip (walk, run) at the
// same time. Walk and run legs are solved with an analytic two-bone leg IK from foot paths: the stance foot moves backward
// exactly as far as the body moves forward (no sliding when the playback follows the speed), knees bend in the swing and
// straighten at heel strike, the heel lifts at toe-off. Clips are shared by every character (both bodies use the same legs and
// arm rotations). No randomness.
import * as THREE from 'three';
import { BONE_NAMES, LAYER_BONES, LEG } from './rig.js';
import { CONFIG } from '../config.js';

const A = () => CONFIG.animation;
const lerp = (a, b, t) => a + (b - a) * t, clamp01 = t => Math.min(1, Math.max(0, t));
const smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeIn = t => t * t * t, easeOut = t => 1 - (1 - t) ** 3;
const TAU = Math.PI * 2;

/* ---------- poses: { bone: [x, y, z] (Euler XYZ, radians) | THREE.Quaternion, hipsPos: [x, y, z] } ---------- */
const mixE = (a = [0, 0, 0], b = [0, 0, 0], t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export function mixPose(a, b, t) { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) o[k] = mixE(a[k], b[k], t); return o; }
// piecewise pose curve: keys [[t, pose, ease?]] → pose at time t (each segment eased by the ease of its end key)
function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, p0] = keys[i - 1], [t1, p1, e = smooth] = keys[i]; return mixPose(p0, p1, e((t - t0) / (t1 - t0))); }
  return keys[keys.length - 1][1];
}

// Right arm (weapon): IDLE hangs relaxed with the weapon forward-down; GUARD = the fight stance, fist at waist-to-chest height
// in front, the blade / axe head pointing up, slightly forward and outward; MID / TOP = the wind-up (TOP: raised over the
// shoulder, the elbow bent so the weapon lies back behind the head); END = the strike's end (arm forward-down, elbow nearly
// straight); OVER = the overshoot past it.
export const ARM_R = {
  idle: { armR: [-.12, 0, -.07], foreR: [-.38, 0, 0], handR: [-.6, 0, 0] },
  guard: { armR: [-.42, 0, -.36], foreR: [-1.2, 0, 0], handR: [-1.32, 0, .22] },
  mid: { armR: [-1.75, 0, -.32], foreR: [-1.55, 0, 0], handR: [-.95, 0, .1] },
  top: { armR: [-3.0, .1, -.32], foreR: [-1.4, 0, 0], handR: [-.42, 0, 0] },
  antic: { armR: [-3.18, .1, -.34], foreR: [-1.55, 0, 0], handR: [-.36, 0, 0] },
  end: { armR: [-.62, 0, -.22], foreR: [-.18, 0, 0], handR: [-.5, 0, 0] },
  over: { armR: [-.36, 0, -.2], foreR: [-.08, 0, 0], handR: [-.42, 0, 0] },
};
// Left arm (shield strapped to the forearm, its face along the forearm's +x): IDLE hangs with the shield at the side, face
// out; GUARD lifts the upper arm forward, turns it in and bends the elbow so the forearm lies across the front of the body and
// the shield covers the left side of the torso, its face toward the enemy.
export const ARM_L = {
  idle: { armL: [.04, 0, .08], foreL: [-.22, 0, 0], handL: [0, 0, 0] },
  guard: { armL: [-.4, -.8, .4], foreL: [-2, .8, 0], handL: [0, 0, 0] },   // the forearm across behind the shield, its face forward; fitted with the K clearance check
};

// Left arm with a second dagger (dual wield): GUARD = the weapon arm's guard mirrored; the left hand stabs where the right
// one slashes: MID / BACK = the wind-up (the fist drawn back to the hip, the forearm level, the point forward), ANTIC = drawn
// a little further, END = the thrust (arm straight forward, a little across toward the middle), OVER = its overshoot.
export const ARM_LD = {
  guard: { armL: [-.42, 0, .36], foreL: [-1.2, 0, 0], handL: [-1.32, 0, -.22] },
  mid: { armL: [-.05, 0, .3], foreL: [-1.6, 0, 0], handL: [-.6, 0, 0] },
  back: { armL: [.45, 0, .22], foreL: [-1.95, 0, 0], handL: [-.25, 0, 0] },
  antic: { armL: [.55, 0, .22], foreL: [-2.05, 0, 0], handL: [-.2, 0, 0] },
  end: { armL: [-1.4, 0, -.12], foreL: [-.08, 0, 0], handL: [-.12, 0, 0] },
  over: { armL: [-1.5, 0, -.14], foreL: [-.04, 0, 0], handL: [-.1, 0, 0] },
};
// Two-handed weapons: no clips for the arms but keys of the grip, solved by IK in hero/animator.js. G = the right fist's grip
// centre (model bind space; the chest's frame turns it with the body), D = the direction of the blade or head from the grip,
// pole = where the right elbow points (the left one mirrored). CARRY = out of a fight, the weapon over the right shoulder. GUARD holds the weapon up and forward across the body; the
// wind-up (MID, TOP) lifts it over the right shoulder until it hangs back behind the head, ANTIC drops it further down the
// back (a wider wind-up than one hand can make), APEX = the weapon passing upright over the head, END is the chop's end in front and below, OVER its overshoot; PARRY lifts
// the weapon across in front of the face to catch a blow (a parry without a shield).
export const TWO_HAND = {
  guard: { G: [.03, 1.22, .38], D: [.12, .8, .55], pole: [-.6, -1, -.2] },
  mid: { G: [-.1, 1.45, .3], D: [-.15, .9, -.35], pole: [-.8, -.4, .3] },
  top: { G: [-.15, 1.72, .08], D: [-.25, .35, -.9], pole: [-.8, 0, .6] },
  antic: { G: [-.17, 1.76, .02], D: [-.2, .05, -1], pole: [-.8, 0, .6] },
  apex: { G: [-.1, 1.62, .25], D: [-.05, 1, .15], pole: [-.8, -.2, .5] },
  end: { G: [-.03, 1.1, .36], D: [0, -.45, 1], pole: [-.5, -1, -.2] },
  over: { G: [-.02, 1.08, .36], D: [0, -.75, .65], pole: [-.5, -1, -.2] },
  parry: { G: [0, 1.36, .3], D: [-.95, .3, .1], pole: [-.6, -.8, 0] },
  // out of a fight: resting over the right shoulder, the right fist in front of the shoulder, the haft over its top (clear of
  // the head and the shoulder armour), the head or blade behind the shoulder and the back; reached through MID (carryKey)
  carry: { G: [-.25, 1.5, .2], D: [-.09, .5, -.86], pole: [-.55, -1, .05] },
};
const mixKey = (a, b, t) => ({ G: mixE(a.G, b.G, t), D: mixE(a.D, b.D, t), pole: mixE(a.pole, b.pole, t) });
// the two-handed grip key: the wind-up by the raise 0…1, the strike by its clock t (or null)
export function twoHandKey(raise, t) {
  const K = TWO_HAND, C = CONFIG.combat, s = C.strikeTime, f = C.followTime;
  if (t === null) return raise < .5 ? mixKey(K.guard, K.mid, smooth(raise * 2)) : mixKey(K.mid, K.top, smooth(raise * 2 - 1));
  if (t < s * .28) return mixKey(K.top, K.antic, easeOut(t / (s * .28)));
  if (t < s * .62) return mixKey(K.antic, K.apex, easeIn((t - s * .28) / (s * .34)));
  if (t < s) return mixKey(K.apex, K.end, (t - s * .62) / (s * .38));
  if (t < s + .05) return mixKey(K.end, K.over, easeOut((t - s) / .05));
  return mixKey(K.over, K.guard, smooth((t - s - .05) / (f - .05)));
}
export const mixTwoHand = mixKey;
// the grip between the shoulder rest (k = 0) and the fight key `fight` (k = 1), passing MID (the wind-up's way over the right
// shoulder), so the weapon never sweeps through the head
export const carryKey = (k, fight) => k < .5 ? mixKey(TWO_HAND.carry, TWO_HAND.mid, smooth(k * 2)) : mixKey(TWO_HAND.mid, fight, smooth(k * 2 - 1));

/* ---------- analytic two-bone leg IK (used to build the leg keyframes) ---------- */
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _e = new THREE.Euler(), _d = new THREE.Vector3(), _x = new THREE.Vector3(1, 0, 0), _z = new THREE.Vector3(0, 0, 1);
// hips = { pos [x,y,z], rot [x,y,z] } in model space; foot target = ankle position in model space; pitch = foot pitch relative
// to the ground (− toes up, + heel up). → { thighX: Quaternion, shinX: Quaternion, footX: Quaternion }
function legIK(hips, side, target, pitch) {
  const { thigh: l1, shin: l2, hipX } = LEG;
  _q.setFromEuler(_e.set(...hips.rot)); _qi.copy(_q).invert();
  _d.set(target[0] - hips.pos[0], target[1] - hips.pos[1], target[2] - hips.pos[2]).applyQuaternion(_qi);   // into the hips frame
  _d.x -= side * hipX;
  const dist = Math.min(Math.max(_d.length(), .25), (l1 + l2) * .999);
  const ck = Math.min(1, Math.max(-1, (dist * dist - l1 * l1 - l2 * l2) / (2 * l1 * l2))), k = Math.acos(ck);   // knee flexion (+x)
  const uy = -(l1 + l2 * Math.cos(k)), uz = -l2 * Math.sin(k);                                    // ankle in the thigh frame
  const r = Math.asin(Math.min(1, Math.max(-1, _d.x / Math.abs(uy))));                             // sideways (roll)
  const wy = uy * Math.cos(r), wz = uz, p = Math.atan2(_d.z, _d.y) - Math.atan2(wz, wy);           // forward / back (pitch)
  const thigh = new THREE.Quaternion().setFromEuler(_e.set(p, 0, r)), shin = new THREE.Quaternion().setFromAxisAngle(_x, k);
  // the foot keeps its pitch relative to the model (the ground), whatever the leg does
  const parent = _qa.copy(_q).multiply(thigh).multiply(shin);
  const foot = parent.invert().multiply(new THREE.Quaternion().setFromAxisAngle(_x, pitch));
  return { thigh, shin, foot };
}
function legsPose(hips, feet) {   // feet = { R: [x, y, z, pitch], L: … } → pose of the legs layer
  const o = { hipsPos: hips.pos, hips: hips.rot };
  for (const [s, side] of [['R', -1], ['L', 1]]) { const f = feet[s], L = legIK(hips, side, f, f[3]); o['thigh' + s] = L.thigh; o['shin' + s] = L.shin; o['foot' + s] = L.foot; }
  return o;
}

/* ---------- gait: walk and run, phase p ∈ [0, 1), the right heel strikes at p = 0, the left at 0.5 ---------- */
export function gaitParams(run) {
  const G = A().gait[run ? 'run' : 'walk'];
  return G;
}
function gait(p, G) {
  const c = Math.cos(TAU * p), ank = LEG.ankleY, reach = G.beta * G.stride, zf = reach * .5 + G.forward, zb = zf - reach;
  const feet = {};
  for (const [s, side, off] of [['R', -1, 0], ['L', 1, .5]]) {
    const q = (p + off) % 1; let z, y, pitch;
    if (q < G.beta) {   // stance: the foot moves back with the ground, flat; the heel lifts toward toe-off
      const u = q / G.beta; z = zf - u * reach; y = ank + G.heelLift * smooth((u - .62) / .38);
      pitch = u < .15 ? lerp(-.22, 0, u / .15) : u > .62 ? lerp(0, .55, (u - .62) / .38) : 0;
    } else {             // swing: the foot lifts (the knee bends) and swings forward, toes up for the heel strike
      const u = (q - G.beta) / (1 - G.beta), e = smooth(u);
      z = lerp(zb, zf, e); y = ank + G.heelLift * (1 - u) ** 2 + G.lift * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.2;
      pitch = lerp(.55, -.22, smooth(u * 1.3));
    }
    feet[s] = [side * G.footX, y, z, pitch];
  }
  // pelvis: bob (low at the heel strikes for the walk, low in mid-stance for the run), sway over the stance foot, yaw with the
  // forward leg (the right hip leads at p = 0), roll down on the swing side
  const bob = G.run ? -Math.cos(TAU * 2 * (p - G.beta / 2)) : -Math.cos(TAU * 2 * p);
  const hips = { pos: [G.sway * Math.sin(TAU * (p - G.beta / 2) - Math.PI / 2), G.hipY + G.bob * bob, 0], rot: [G.lean * .3, G.yaw * c, G.roll * Math.sin(TAU * p)] };
  const legs = legsPose(hips, feet);
  // upper body: counter-rotation of the shoulders, lean, the head kept forward; arms swing against the legs with the elbows
  // bent (more when running), the forward swing bending them most
  const torso = { spine: [G.lean * .7, -G.yaw * c * .4, 0], chest: [G.lean * .3, -G.yaw * c * 1.1, 0], neck: [-G.lean * .6, G.yaw * c * .5, 0], head: [0, 0, 0] };
  const fwdR = Math.max(0, -c), fwdL = Math.max(0, c);
  const ax = G.armBias + G.armSwing * c, fx = -(G.elbow + G.elbowFwd * fwdR);   // the wrist keeps the weapon at a steady angle
  const armR = { armR: [ax, 0, -.08], foreR: [fx, 0, 0], handR: [G.weapon - ax - fx, 0, 0] };
  const armL = { armL: [G.armBias - G.armSwing * c, 0, .08], foreL: [-(G.elbow + G.elbowFwd * fwdL), 0, 0], handL: [0, 0, 0] };
  return { ...legs, ...torso, ...armR, ...armL };
}

/* ---------- standing ---------- */
function stand(t, hipY = LEG.hipY - .006) {   // relaxed standing: slow weight shift, feet under the hips
  const w = Math.sin(TAU * t / 4);
  return legsPose({ pos: [w * .012, hipY, 0], rot: [0, 0, -w * .012] }, { R: [-.115, LEG.ankleY, .01, 0], L: [.115, LEG.ankleY, -.01, 0] });
}
function stanceLegs(t) {   // fight stance: feet apart, the left (shield) foot forward, knees bent, pelvis turned a little
  const b = Math.sin(TAU * t / 3);
  return legsPose({ pos: [0, .855 + b * .004, -.01], rot: [.05, -.22, 0] }, { R: [-.19, LEG.ankleY, -.15, 0], L: [.15, LEG.ankleY, .17, 0] });
}

/* ---------- the death: knees buckle, the body tips over sideways, a small bounce, lies still ---------- */
const DEATH_KEYS = [
  [0, { hipsPos: [0, .86, 0], hips: [0, 0, 0], spine: [-.15, 0, 0], chest: [-.1, 0, 0], neck: [-.15, 0, 0], ...ARM_R.idle, ...ARM_L.idle,
    thighR: [-.12, 0, 0], shinR: [.25, 0, 0], footR: [-.12, 0, 0], thighL: [-.1, 0, 0], shinL: [.2, 0, 0], footL: [-.1, 0, 0] }],
  [.28, { hipsPos: [0, .55, .05], hips: [.15, 0, .15], spine: [.35, 0, .05], chest: [.2, 0, 0], neck: [.25, 0, 0],
    armR: [-.2, 0, -.4], foreR: [-.6, 0, 0], handR: [-.4, 0, 0], armL: [-.3, 0, .5], foreL: [-.7, 0, 0], handL: [0, 0, 0],
    thighR: [-.75, 0, .05], shinR: [1.35, 0, 0], footR: [-.55, 0, 0], thighL: [-.7, 0, -.05], shinL: [1.3, 0, 0], footL: [-.55, 0, 0] }, easeIn],
  [.62, { hipsPos: [-.05, .28, .05], hips: [.05, 0, 1.52], spine: [.12, 0, .1], chest: [.05, 0, 0], neck: [.1, 0, .25],
    armR: [-1.1, 0, -.35], foreR: [-.45, 0, 0], handR: [-.2, 0, 0], armL: [-.55, 0, -.35], foreL: [-.75, 0, 0], handL: [0, 0, 0],
    thighR: [-.3, 0, 0], shinR: [.4, 0, 0], footR: [-.2, 0, 0], thighL: [-.45, 0, .1], shinL: [.7, 0, 0], footL: [-.2, 0, 0] }, easeIn],
  [.74, { hipsPos: [-.05, .33, .05], hips: [.05, 0, 1.42], spine: [.1, 0, .05], chest: [.05, 0, 0], neck: [.05, 0, .1],
    armR: [-1.25, 0, -.2], foreR: [-.4, 0, 0], handR: [-.15, 0, 0], armL: [-.6, 0, -.4], foreL: [-.7, 0, 0], handL: [0, 0, 0],
    thighR: [-.28, 0, 0], shinR: [.38, 0, 0], footR: [-.2, 0, 0], thighL: [-.42, 0, .1], shinL: [.65, 0, 0], footL: [-.2, 0, 0] }, easeOut],
  [.95, { hipsPos: [-.05, .3, .05], hips: [.05, 0, 1.5], spine: [.1, 0, .08], chest: [.05, 0, 0], neck: [.1, 0, .3],
    armR: [-1.35, 0, -.1], foreR: [-.35, 0, 0], handR: [-.1, 0, 0], armL: [-.65, 0, -.5], foreL: [-.65, 0, 0], handL: [0, 0, 0],
    thighR: [-.25, 0, 0], shinR: [.35, 0, 0], footR: [-.2, 0, 0], thighL: [-.4, 0, .1], shinL: [.6, 0, 0], footL: [-.25, 0, 0] }],
];

/* ---------- the strike (right arm; the left one's stab with a second dagger), keyed to CONFIG.combat strikeTime + followTime ---------- */
function strikeKeys(P = ARM_R, back = 'top') {
  const C = CONFIG.combat, s = C.strikeTime, f = C.followTime;
  return [[0, P[back]], [s * .28, P.antic, easeOut], [s, P.end, easeIn], [s + .05, P.over, easeOut], [s + f, P.guard, smooth]];
}
// the chest's twist during the wind-up and the strike (added by the animator): the right shoulder goes back as the weapon
// rises and swings forward with the chop
export function strikeTwist(t) {
  const C = CONFIG.combat, s = C.strikeTime, f = C.followTime, W = A().twist;
  if (t < s * .28) return lerp(-W.windup, -W.windup * 1.1, easeOut(t / (s * .28)));
  if (t < s) return lerp(-W.windup * 1.1, W.strike, easeIn((t - s * .28) / (s * .72)));
  return lerp(W.strike, 0, smooth((t - s) / f));
}

/* ---------- clip sampling ---------- */
const _qq = new THREE.Quaternion();
function toQuat(v, out) { return v ? (v.isQuaternion ? out.copy(v) : out.setFromEuler(_e.set(v[0], v[1], v[2]))) : out.identity(); }
// sample pose(t) at n + 1 times over the duration into tracks for `bones` (+ the hips position if 'hips' is among them;
// opts.hips = its default position, opts.scale = bones that also get a scale track from pose[bone + 'Scale'])
export function sampleClip(name, duration, n, pose, bones, opts = {}) {
  const times = [], q = Object.fromEntries(bones.map(b => [b, []])), hp = [], last = {}, sc = Object.fromEntries((opts.scale || []).map(b => [b, []]));
  for (let i = 0; i <= n; i++) {
    const t = duration * i / n, P = pose(t); times.push(t);
    for (const b of bones) {
      toQuat(P[b], _qq);
      if (last[b] && last[b].dot(_qq) < 0) _qq.set(-_qq.x, -_qq.y, -_qq.z, -_qq.w);   // keep the shortest path between keys
      (last[b] ||= new THREE.Quaternion()).copy(_qq); q[b].push(_qq.x, _qq.y, _qq.z, _qq.w);
    }
    if (bones.includes('hips')) hp.push(...(P.hipsPos || opts.hips || [0, LEG.hipY, 0]));
    for (const b in sc) sc[b].push(...(P[b + 'Scale'] || [1, 1, 1]));
  }
  const tracks = bones.map(b => new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, q[b]));
  if (bones.includes('hips')) tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, hp));
  for (const b in sc) tracks.push(new THREE.VectorKeyframeTrack(`${b}.scale`, times, sc[b]));
  return new THREE.AnimationClip(name, duration, tracks);
}

// All clips by layer: { legs: { idle, stance, walk, run, death }, torso: { idle, guard, walk, run, death },
// armR: { idle, walk, run, windup, strike, death }, armL: { idle, guard, walk, run, death, windupL, strikeL }, additive: { hit, block } }
// (windupL / strikeL: the left hand's dagger with two daggers, scrubbed like the right arm's).
let cache = null;
export function getClips() {
  if (cache) return cache;
  const Lb = LAYER_BONES, Gw = gaitParams(false), Gr = gaitParams(true), N = 24;
  const breathe = (t, T) => Math.sin(TAU * t / T);
  const deathDur = DEATH_KEYS[DEATH_KEYS.length - 1][0], death = t => curve(DEATH_KEYS, t);
  const C = CONFIG.combat, strikeDur = C.strikeTime + C.followTime, sk = strikeKeys(), skL = strikeKeys(ARM_LD, 'back');
  const layer = (name, defs) => Object.fromEntries(Object.entries(defs).map(([k, [dur, n, fn]]) => [k, sampleClip(`${name}:${k}`, dur, n, fn, Lb[name])]));
  cache = {
    legs: layer('legs', {
      idle: [4, 16, t => stand(t)], stance: [3, 12, stanceLegs],
      walk: [1, N, t => gait(t, Gw)], run: [1, N, t => gait(t, Gr)], death: [deathDur, 38, death] }),
    torso: layer('torso', {
      idle: [8.4, 42, t => ({ spine: [.01, 0, 0], chest: [-breathe(t, 4.2) * .025, 0, 0], neck: [0, breathe(t, 8.4) * .12, 0], head: [.03, breathe(t, 8.4) * .14, 0] })],
      guard: [3, 12, t => ({ spine: [.1, .1, 0], chest: [.04 - breathe(t, 3) * .02, .14, 0], neck: [-.08, -.18, 0], head: [-.04, -.06, 0] })],
      walk: [1, N, t => gait(t, Gw)], run: [1, N, t => gait(t, Gr)], death: [deathDur, 38, death] }),
    armR: layer('armR', {
      idle: [4.2, 12, t => ({ ...ARM_R.idle, armR: [-.12 + breathe(t, 4.2) * .03, 0, -.07] })],
      walk: [1, N, t => gait(t, Gw)], run: [1, N, t => gait(t, Gr)],
      windup: [1, 20, k => k < .5 ? mixPose(ARM_R.guard, ARM_R.mid, smooth(k * 2)) : mixPose(ARM_R.mid, ARM_R.top, smooth(k * 2 - 1))],   // time = the raise 0…1
      strike: [strikeDur, 40, t => curve(sk, t)], death: [deathDur, 38, death] }),
    armL: layer('armL', {
      idle: [4.2, 12, t => ({ ...ARM_L.idle, armL: [.04 + breathe(t, 4.2) * .03, 0, .08] })],
      guard: [3, 12, t => ({ ...ARM_L.guard, armL: [ARM_L.guard.armL[0] + breathe(t, 3) * .02, ARM_L.guard.armL[1], ARM_L.guard.armL[2]] })],
      walk: [1, N, t => gait(t, Gw)], run: [1, N, t => gait(t, Gr)], death: [deathDur, 38, death],
      windupL: [1, 20, k => k < .5 ? mixPose(ARM_LD.guard, ARM_LD.mid, smooth(k * 2)) : mixPose(ARM_LD.mid, ARM_LD.back, smooth(k * 2 - 1))],
      strikeL: [strikeDur, 40, t => curve(skL, t)] }),
  };
  // additive one-shots (deltas from the identity, played over whatever runs): the hit reaction jolts the upper body back and
  // dips the hips, then eases out; the block snaps the shield up in front and a little to the left, clear of the weapon arm (fitted with the K check)
  const hitKeys = [[0, {}], [.06, { hipsPos: [0, -.045, 0], spine: [-.16, .06, 0], chest: [-.12, 0, .04], neck: [-.1, 0, 0], head: [-.12, 0, 0] }, easeOut], [.36, {}, smooth]];
  const hitBones = ['hips', ...Lb.torso], hit = sampleClip('add:hit', .36, 18, t => { const P = curve(hitKeys, t); return { ...P, hipsPos: P.hipsPos || [0, 0, 0] }; }, hitBones);
  const blockKeys = [[0, {}], [.07, { armL: [0, 0, 1], foreL: [-.2, .4, 0] }, easeOut], [.2, { armL: [0, 0, 1], foreL: [-.2, .4, 0] }], [CONFIG.combat.blockTime, {}, smooth]];
  const block = sampleClip('add:block', CONFIG.combat.blockTime, 16, t => curve(blockKeys, t), Lb.armL);
  for (const c of [hit, block]) THREE.AnimationUtils.makeClipAdditive(c, 0);
  cache.additive = { hit, block };
  cache.durations = { strike: strikeDur, death: deathDur };
  return cache;
}
export const ALL_BONES = BONE_NAMES;
