// Character animator (hero and enemies): one THREE.AnimationMixer per character playing the code-generated clips of
// hero/clips.js in four layers (legs / torso / right arm / left arm). Every layer is a small blend tree: each frame the
// animator computes a target weight per clip from the fighter's state (speed, fight stance, wind-up, strike, death), eases the
// action weights toward it (cross-fades of about 0.2 s) and normalizes them within the layer, so a layer never blends with the
// bind pose. Upper and lower body run different clips at once (walking legs under a guarding, winding-up or striking upper
// body). Walk and run are scrubbed by a stride phase that advances with the actual speed (distance / stride length), so the
// planted foot never slides, also when slowed by a load, wading or a slope. The hit reaction and the shield block are
// additive one-shots on top. A short hit-stop freezes the animation (never the game logic) on impacts. After the mixer, the
// upper body turns toward the aim (and twists with the wind-up and the chop) and CCDIKSolver puts the feet on the terrain.
// Heavy weapons add three procedural layers on top: the strain of a swing held near its holdLimit (the weapon arm trembles),
// the lowering at the limit (the weapon sinks slowly, the chest bows), and the follow-through of the recovery after a strike
// (the upper body follows the chop forward and the arm's settle is slowed to fill the recovery).
// Two daggers (dual wield): the hands alternate; the hand whose strike comes next winds up (the left one draws its dagger back
// to stab, the right one raises it to slash), the other holds its guard, and each strike plays on its own arm with the twist
// mirrored for the left. Two-handed weapons: both arms are solved by two-bone IK onto the grip each frame (the right fist on it,
// the left one gripGap toward the pommel), the grip following the keys of hero/clips.js TWO_HAND (a wider wind-up over the
// shoulder, a heavier chop, a stronger twist, a parry across the face on a block); out of the fight stance the clips run.
import * as THREE from 'three';
import { CCDIKSolver } from 'three/addons/animation/CCDIKSolver.js';
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { chargeProgress, getWeapon, holdStrain, inRechargeRange, inStance, isDual, isReady } from '../combat/swing.js';
import { groundY } from '../nav/ground.js';
import { BONE } from './rig.js';
import { getClips, mixTwoHand, strikeTwist, TWO_HAND, twoHandKey } from './clips.js';

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _yAxis = new THREE.Vector3(0, 1, 0), _xAxis = new THREE.Vector3(1, 0, 0), _e = new THREE.Euler();

export function createAnimator(rig) {
  const clips = getClips(), mixer = new THREE.AnimationMixer(rig.root), AN = CONFIG.animation;
  const layers = {};
  for (const [name, set] of Object.entries(clips)) {
    if (name === 'additive' || name === 'durations') continue;
    layers[name] = {};
    for (const [k, clip] of Object.entries(set)) {
      const a = mixer.clipAction(clip); a.play(); a.setEffectiveWeight(0);
      const scrub = k !== 'idle' && k !== 'stance' && k !== 'guard';   // looping idles run on their own; the rest is positioned by hand
      if (scrub) a.timeScale = 0;
      layers[name][k] = { a, w: 0, scrub };
    }
    const first = Object.values(layers[name])[0]; first.w = 1;
  }
  const oneShot = clip => { const a = mixer.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; return a; };
  const hitA = oneShot(clips.additive.hit), blockA = oneShot(clips.additive.block);
  // foot IK: the ankle (foot bone) reaches for a target bone; the knee bends only on its hinge, the hip within limits
  const leg = s => ({ target: BONE['ikFoot' + s], effector: BONE['foot' + s], iteration: AN.ik.iterations, minAngle: 0, maxAngle: .6,
    links: [{ index: BONE['shin' + s], limitation: new THREE.Vector3(1, 0, 0), rotationMin: new THREE.Vector3(.02, 0, 0), rotationMax: new THREE.Vector3(2.6, 0, 0) },
            { index: BONE['thigh' + s], rotationMin: new THREE.Vector3(-2, -.8, -.8), rotationMax: new THREE.Vector3(1.2, .8, .8) }] });
  const solver = new CCDIKSolver(rig.body, [leg('R'), leg('L')]);
  const B = rig.bones, POST = ['spine', 'chest', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];   // bones edited after the mixer
  const anim = { mixer, layers, solver, stop: 0, strikeT: 99, strikeHand: 'R', blockT: 99, lastSince: 99, footQ: { R: new THREE.Quaternion(), L: new THREE.Quaternion() }, ankle: { R: new THREE.Vector3(), L: new THREE.Vector3() },
    clean: { hipsPos: B.hips.position.clone(), ...Object.fromEntries(POST.map(n => [n, B[n].quaternion.clone()])) } };

  // set the targets of a layer (missing = 0), ease and normalize, write them into the actions
  function blend(name, targets, dt, snap) {
    const L = layers[name], k = snap ? 1 : 1 - Math.exp(-dt / AN.fade); let sum = 0;
    for (const [key, s] of Object.entries(L)) { s.w += ((targets[key] || 0) - s.w) * (targets.fast?.[key] ? 1 - Math.exp(-dt / AN.fastFade) : k); sum += s.w; }
    for (const s of Object.values(L)) s.a.setEffectiveWeight(sum > 1e-4 ? s.w / sum : 0);
  }

  anim.update = function (e, dt, t, aim) {
    const c = e.combat, CB = CONFIG.combat, alive = e.alive, snap = !!e.snapAnim; e.snapAnim = false;
    const frozen = anim.stop > 0; anim.stop -= dt; const da = frozen ? 0 : dt;   // hit-stop: the pose holds, the game goes on
    // locomotion: stride phase from the real speed; walk ↔ run by speed
    const spd = alive ? e.speed : 0, m = sstep(AN.moveBlend[0], AN.moveBlend[1], spd), r = sstep(AN.runBlend[0], AN.runBlend[1], spd);
    const stride = lerp(AN.gait.walk.stride, AN.gait.run.stride, r);
    if (spd > .01) e.phase = (e.phase + da * spd / stride * TAU) % (TAU * 1000);
    const p = ((e.phase / TAU) % 1 + 1) % 1;
    // fight stance (target or a recent swing) and the visible wind-up (only within recharge range)
    const stance = alive && inStance(c);
    e.guard = snap ? (stance ? 1 : 0) : lerp(e.guard || 0, stance ? 1 : 0, 1 - Math.exp(-da * 6));
    const G = e.guard, ch = isReady(c) ? 1 : chargeProgress(c), rw = stance && inRechargeRange(e) ? ch * ch * (3 - 2 * ch) : 0;
    const W = getWeapon(c.weapon), lowering = alive && c.lowered < AN.lower.time;   // the weapon sinks slowly at its holdLimit
    const rt = lowering ? rw * (1 - AN.lower.depth * Math.sin(Math.PI * c.lowered / AN.lower.time)) : rw;   // the lowering dips below the kept charge
    e.raise = lerp(e.raise || 0, rt, 1 - Math.exp(-da * (lowering ? AN.lower.sharpness : CB.raiseSharpness)));
    // the strike: its own clock (so the hit-stop can hold it), restarted with every swing
    if (c.sinceSwing < anim.lastSince && c.phase === 'strike') { anim.strikeT = 0; anim.strikeHand = c.lastHand || 'R'; }
    anim.blockT += da;
    anim.lastSince = c.sinceSwing;   // past the chop the settle is slowed to fill a long recovery (a heavy follow-through)
    anim.strikeT += anim.strikeT > CB.strikeTime ? da * CB.followTime / Math.max(CB.followTime, W.recovery || 0) : da;
    const strikeDur = clips.durations.strike, skAny = alive && anim.strikeT < strikeDur ? 1 : 0;
    const dual = isDual(c), two = (W.hands || 1) > 1, left = dual && anim.strikeHand === 'L', next = dual ? c.hand : 'R';
    const sk = left ? 0 : skAny, skL = left ? skAny : 0;   // the right arm's strike, the left one's (two daggers)
    const d = alive ? 0 : 1, live = 1 - d, idle = 1 - m, walk = m * (1 - r), run = m * r;
    // target weights per layer
    blend('legs', { idle: live * idle * (1 - G), stance: live * idle * G, walk: live * walk, run: live * run, death: d, fast: { death: 1 } }, dt, snap);
    blend('torso', { idle: live * idle * (1 - G), guard: live * G * (1 - m * .4), walk: live * walk * (1 - G * .6), run: live * run * (1 - G * .6), death: d, fast: { death: 1 } }, dt, snap);
    blend('armR', { idle: live * idle * (1 - G) * (1 - sk), walk: live * walk * (1 - G) * (1 - sk), run: live * run * (1 - G) * (1 - sk), windup: live * G * (1 - sk), strike: live * sk, death: d,
      fast: { strike: 1, death: 1 } }, dt, snap);
    blend('armL', dual
      ? { idle: live * idle * (1 - G) * (1 - skL), walk: live * walk * (1 - G) * (1 - skL), run: live * run * (1 - G) * (1 - skL), windupL: live * G * (1 - skL), strikeL: live * skL, death: d, fast: { strikeL: 1, death: 1 } }
      : { idle: live * idle * (1 - G), guard: live * G, walk: live * walk * (1 - G), run: live * run * (1 - G), death: d, fast: { death: 1 } }, dt, snap);
    // scrubbed clips: locomotion by the stride phase, the wind-up by the raise, the strike and the death by their clocks
    for (const L of Object.values(layers)) for (const [k, s] of Object.entries(L)) if (s.scrub) {
      const dur = s.a.getClip().duration;
      s.a.time = k === 'walk' || k === 'run' ? p * dur : k === 'windup' ? (next === 'R' ? clamp(e.raise, 0, 1) * dur * .999 : 0)
        : k === 'windupL' ? (next === 'L' ? clamp(e.raise, 0, 1) * dur * .999 : 0)
        : k === 'strike' || k === 'strikeL' ? Math.min(anim.strikeT, dur) : k === 'death' ? Math.min(e.deadT || 0, dur) : 0;
    }
    // the mixer writes a bone only when its blended value changed since its last write (PropertyMixer), so a held pose (the
    // hit-stop, a static clip) would keep last frame's twist and IK: put the clean clip pose back first, then update
    for (const n of POST) B[n].quaternion.copy(anim.clean[n]); B.hips.position.copy(anim.clean.hipsPos);
    mixer.update(da);
    for (const n of POST) anim.clean[n].copy(B[n].quaternion); anim.clean.hipsPos.copy(B.hips.position);

    // upper body toward the aim (clamped twist relative to the legs), plus the wind-up / chop twist of the chest
    const want = aim === null || !alive ? 0 : clamp(angDiff(e.rot, aim), -CB.maxTwist, CB.maxTwist);
    e.aimYaw = lerp(e.aimYaw || 0, want, 1 - Math.exp(-da * CB.twistSharpness));
    const tw = live * G * (two ? AN.twoHand.twist : 1) * (skAny ? strikeTwist(anim.strikeT) * (left ? -1 : 1) : -AN.twist.windup * e.raise * (next === 'L' ? -1 : 1));
    if (e.aimYaw || tw) {
      B.spine.quaternion.premultiply(_q.setFromAxisAngle(_yAxis, e.aimYaw * AN.twist.aimSpine));
      B.chest.quaternion.premultiply(_q.setFromAxisAngle(_yAxis, e.aimYaw * (1 - AN.twist.aimSpine) + tw));
    }
    // heavy weapons: strain near the holdLimit, the bow of the lowering, the follow-through of the recovery
    if (alive && G > .01) {
      const S = AN.strain, k = live * G * sstep(1 - S.from, 1, holdStrain(c)) * e.raise, amp = S.shake * k;
      const lw = lowering ? Math.sin(Math.PI * c.lowered / AN.lower.time) * AN.lower.bow : 0;
      const R = AN.recovery, u = W.recovery ? 1 - c.recover / W.recovery : 1;
      const fol = c.recover > 0 ? R.lean * Math.min(1, W.recovery / R.full) * sstep(0, .2, u) * (1 - sstep(.5, 1, u)) : 0;
      if (amp && !two) B.armR.quaternion.multiply(_q.setFromEuler(_e.set(amp * Math.sin(t * S.freq), 0, amp * .6 * Math.sin(t * S.freq * 1.31 + 1))));
      const pitch = G * (lw + fol) - S.lean * k + amp * .25 * Math.sin(t * S.freq * .87);
      if (pitch) { B.spine.quaternion.multiply(_q.setFromAxisAngle(_xAxis, pitch * .6)); B.chest.quaternion.multiply(_q.setFromAxisAngle(_xAxis, pitch * .4)); }
      if (two) twoHanded(live * G, skAny ? anim.strikeT : null, e.raise, amp, t);
    }
    if (alive && !e.vanish) placeFeet(e);
  };

  // Two-handed grip: the key of the grip (wind-up or strike, blended toward the parry after a block) in the chest's frame, the
  // right fist on the grip and the left one gripGap toward the pommel, both arms by analytic two-bone IK (the elbows toward
  // their poles), the hands turned with the weapon; blended over the clip pose by w (the fight stance). amp = the strain's tremble.
  const _G = new THREE.Vector3(), _D = new THREE.Vector3(), _P = new THREE.Vector3(), _W = new THREE.Vector3(), _S = new THREE.Vector3(), _E = new THREE.Vector3(),
    _a = new THREE.Vector3(), _b = new THREE.Vector3(), _ex = new THREE.Vector3(), _ey = new THREE.Vector3(), _ez = new THREE.Vector3(), _dn = new THREE.Vector3(0, -1, 0),
    _cq = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _m = new THREE.Matrix4(), _sc = new THREE.Vector3(), _T = new THREE.Vector3(), _pole = new THREE.Vector3();
  const chestBind = (() => { const v = new THREE.Vector3(); for (let b = rig.bones.chest; b && b !== rig.bones.root; b = b.parent) v.add(b.position); return v; })();
  const saved = ['armR', 'foreR', 'handR', 'armL', 'foreL', 'handL'].map(n => [n, new THREE.Quaternion()]);
  function aimBone(bone, dirW) {   // turn a bone (no rest rotation, pointing along its −y) so its −y points along dirW (world)
    bone.parent.getWorldQuaternion(_hq).invert();
    bone.quaternion.setFromUnitVectors(_dn, _a.copy(dirW).applyQuaternion(_hq).normalize());
    bone.updateMatrixWorld(true);
  }
  function armIK(s, wrist, pole) {
    const up = B['arm' + s], fo = B['fore' + s], hand = B['hand' + s];
    up.getWorldPosition(_S); fo.getWorldPosition(_E); const L1 = _S.distanceTo(_E); hand.getWorldPosition(_a); const L2 = _E.distanceTo(_a);
    _b.subVectors(wrist, _S); const d = clamp(_b.length(), Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-3); _b.normalize();
    const x = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - x * x));
    _P.copy(pole).addScaledVector(_b, -pole.dot(_b)).normalize();
    _E.copy(_S).addScaledVector(_b, x).addScaledVector(_P, h);
    aimBone(up, _W.subVectors(_E, _S));
    aimBone(fo, _W.copy(_S).addScaledVector(_b, d).sub(_E));
  }
  function twoHanded(w, strikeT, raise, amp, t) {
    if (w < .01) return;
    const TH = AN.twoHand, CB = CONFIG.combat, bt = anim.blockT, k = twoHandKey(clamp(raise, 0, 1), strikeT);
    const pw = bt < CB.blockTime ? (bt < .07 ? bt / .07 : bt < .2 ? 1 : 1 - (bt - .2) / (CB.blockTime - .2)) : 0;   // the parry
    const K = pw > 0 ? mixTwoHand(k, TWO_HAND.parry, clamp(pw, 0, 1)) : k;
    for (const [n, q] of saved) q.copy(B[n].quaternion);
    rig.root.updateMatrixWorld(true);
    const ch = B.chest; ch.getWorldQuaternion(_cq); ch.getWorldScale(_sc); const sc = _sc.x;
    _G.set(K.G[0] - chestBind.x, K.G[1] - chestBind.y, K.G[2] - chestBind.z);
    if (amp) _G.add(_a.set(Math.sin(t * AN.strain.freq), Math.sin(t * AN.strain.freq * 1.31 + 1), 0).multiplyScalar(amp * .25));
    ch.localToWorld(_G);
    _D.set(...K.D).normalize();
    // the weapon's frame (= the right hand's): y toward the pommel (−D), z against the edge, which leads the swing
    _ey.copy(_D).negate(); _ez.crossVectors(_xAxis, _D); if (_ez.lengthSq() < .0025) _ez.set(0, 0, 1); _ez.normalize().negate();
    _ez.addScaledVector(_ey, -_ez.dot(_ey)).normalize(); _ex.crossVectors(_ey, _ez);
    const qW = _q2.setFromRotationMatrix(_m.makeBasis(_ex, _ey, _ez)).premultiply(_cq);   // the hands' world rotation
    _D.applyQuaternion(_cq);
    for (const s of ['R', 'L']) {
      const r = s === 'R', pole = _pole.set(K.pole[0] * (r ? 1 : -1), K.pole[1], K.pole[2]).applyQuaternion(_cq).normalize();
      // wrist targets: the right wrist .04 behind the grip centre (the weapon's frame offset), the left fist gripGap further
      _T.copy(_G).addScaledVector(_D, -(r ? .04 : TH.gripGap + .035) * sc);
      armIK(s, _T, pole);
      const hand = B['hand' + s]; hand.parent.getWorldQuaternion(_hq).invert(); hand.quaternion.copy(_hq.multiply(qW)); hand.updateMatrixWorld(true);
    }
    if (w < .999) for (const [n, q] of saved) B[n].quaternion.slerpQuats(q, B[n].quaternion.clone(), w);
  }

  // Feet on the terrain: each ankle moves up or down by the ground height under it relative to the ground under the body
  // (CCD on thigh + knee hinge), the pelvis drops so the lower foot can reach, and the foot tilts with the slope.
  function placeFeet(e) {
    const I = AN.ik, root = rig.root, gy0 = e.state.y;
    root.position.set(e.state.x, gy0, e.state.z); root.rotation.set(0, e.state.rot, 0); root.updateMatrixWorld(true);
    let lo = 0, hi = 0; const dl = {};
    for (const s of ['R', 'L']) {
      const a = B['foot' + s].getWorldPosition(anim.ankle[s]);
      dl[s] = clamp(groundY(a.x, a.z) - gy0, -I.maxStep, I.maxStep); lo = Math.min(lo, dl[s]); hi = Math.max(hi, dl[s]);
      B['foot' + s].getWorldQuaternion(anim.footQ[s]);
    }
    if (hi - lo < .012 && Math.abs(lo) < .012) return;   // flat ground: the clip's feet are already right
    B.hips.position.y += lo; root.updateMatrixWorld(true);   // lo ≤ 0: the pelvis drops for the lower foot
    for (const s of ['R', 'L']) {
      const tg = B['ikFoot' + s]; _v.copy(anim.ankle[s]); _v.y += dl[s];
      tg.position.copy(B.root.worldToLocal(_v)); tg.updateMatrixWorld(true);
    }
    solver.update();
    for (const s of ['R', 'L']) {   // tilt the foot with the ground: the clip's orientation, turned from "up" to the ground normal
      const a = anim.ankle[s], h = .18, f = B['foot' + s];
      _n.set(groundY(a.x - h, a.z) - groundY(a.x + h, a.z), 2 * h, groundY(a.x, a.z - h) - groundY(a.x, a.z + h)).normalize();
      _q.setFromUnitVectors(_up, _n).multiply(anim.footQ[s]);
      f.parent.getWorldQuaternion(_q2); f.quaternion.copy(_q2.invert().multiply(_q));
    }
  }

  // Impacts (game feel): a hit jolts the target (additive reaction) and holds both poses for a moment; a block raises the shield.
  anim.hit = (strength = 1) => { hitA.reset(); hitA.setEffectiveWeight(clamp(strength, .3, 1.3)); hitA.play(); };
  anim.block = () => { anim.blockT = 0; blockA.reset(); blockA.setEffectiveWeight(1); blockA.play(); };   // (two-handed: the parry, twoHanded)
  anim.hitStop = s => { anim.stop = Math.max(anim.stop, s); };
  // debug (shield clearance check): hold the given clips at the given times, e.g. { armR: ['strike', .1], armL: ['guard', 0] },
  // optionally with the block raise at blockT; the other clips of those layers get weight 0
  anim.preview = (sel, blockT = null) => {
    for (const [name, [key, time]] of Object.entries(sel)) for (const [k, s] of Object.entries(layers[name])) {
      s.w = k === key ? 1 : 0; s.a.setEffectiveWeight(s.w); if (k === key) s.a.time = time;
    }
    if (blockT === null) blockA.stop(); else { blockA.reset(); blockA.setEffectiveWeight(1); blockA.play(); blockA.time = blockT; }
    mixer.update(0);
  };
  anim.reset = () => { anim.stop = 0; anim.strikeT = 99; anim.blockT = 99; hitA.stop(); blockA.stop(); };
  return anim;
}
