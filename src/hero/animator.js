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
import * as THREE from 'three';
import { CCDIKSolver } from 'three/addons/animation/CCDIKSolver.js';
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { chargeProgress, getWeapon, holdStrain, inRechargeRange, inStance, isReady } from '../combat/swing.js';
import { groundY } from '../nav/ground.js';
import { BONE } from './rig.js';
import { getClips, strikeTwist } from './clips.js';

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
  const B = rig.bones, POST = ['spine', 'chest', 'armR', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];   // bones edited after the mixer
  const anim = { mixer, layers, solver, stop: 0, strikeT: 99, lastSince: 99, footQ: { R: new THREE.Quaternion(), L: new THREE.Quaternion() }, ankle: { R: new THREE.Vector3(), L: new THREE.Vector3() },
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
    if (c.sinceSwing < anim.lastSince && c.phase === 'strike') anim.strikeT = 0;
    anim.lastSince = c.sinceSwing;   // past the chop the settle is slowed to fill a long recovery (a heavy follow-through)
    anim.strikeT += anim.strikeT > CB.strikeTime ? da * CB.followTime / Math.max(CB.followTime, W.recovery || 0) : da;
    const strikeDur = clips.durations.strike, sk = alive && anim.strikeT < strikeDur ? 1 : 0;
    const d = alive ? 0 : 1, live = 1 - d, idle = 1 - m, walk = m * (1 - r), run = m * r;
    // target weights per layer
    blend('legs', { idle: live * idle * (1 - G), stance: live * idle * G, walk: live * walk, run: live * run, death: d, fast: { death: 1 } }, dt, snap);
    blend('torso', { idle: live * idle * (1 - G), guard: live * G * (1 - m * .4), walk: live * walk * (1 - G * .6), run: live * run * (1 - G * .6), death: d, fast: { death: 1 } }, dt, snap);
    blend('armR', { idle: live * idle * (1 - G) * (1 - sk), walk: live * walk * (1 - G) * (1 - sk), run: live * run * (1 - G) * (1 - sk), windup: live * G * (1 - sk), strike: live * sk, death: d,
      fast: { strike: 1, death: 1 } }, dt, snap);
    blend('armL', { idle: live * idle * (1 - G), guard: live * G, walk: live * walk * (1 - G), run: live * run * (1 - G), death: d, fast: { death: 1 } }, dt, snap);
    // scrubbed clips: locomotion by the stride phase, the wind-up by the raise, the strike and the death by their clocks
    for (const L of Object.values(layers)) for (const [k, s] of Object.entries(L)) if (s.scrub) {
      const dur = s.a.getClip().duration;
      s.a.time = k === 'walk' || k === 'run' ? p * dur : k === 'windup' ? clamp(e.raise, 0, 1) * dur * .999
        : k === 'strike' ? Math.min(anim.strikeT, dur) : k === 'death' ? Math.min(e.deadT || 0, dur) : 0;
    }
    // the mixer writes a bone only when its blended value changed since its last write (PropertyMixer), so a held pose (the
    // hit-stop, a static clip) would keep last frame's twist and IK: put the clean clip pose back first, then update
    for (const n of POST) B[n].quaternion.copy(anim.clean[n]); B.hips.position.copy(anim.clean.hipsPos);
    mixer.update(da);
    for (const n of POST) anim.clean[n].copy(B[n].quaternion); anim.clean.hipsPos.copy(B.hips.position);

    // upper body toward the aim (clamped twist relative to the legs), plus the wind-up / chop twist of the chest
    const want = aim === null || !alive ? 0 : clamp(angDiff(e.rot, aim), -CB.maxTwist, CB.maxTwist);
    e.aimYaw = lerp(e.aimYaw || 0, want, 1 - Math.exp(-da * CB.twistSharpness));
    const tw = live * G * (sk ? strikeTwist(anim.strikeT) : -AN.twist.windup * e.raise);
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
      if (amp) B.armR.quaternion.multiply(_q.setFromEuler(_e.set(amp * Math.sin(t * S.freq), 0, amp * .6 * Math.sin(t * S.freq * 1.31 + 1))));
      const pitch = G * (lw + fol) - S.lean * k + amp * .25 * Math.sin(t * S.freq * .87);
      if (pitch) { B.spine.quaternion.multiply(_q.setFromAxisAngle(_xAxis, pitch * .6)); B.chest.quaternion.multiply(_q.setFromAxisAngle(_xAxis, pitch * .4)); }
    }
    if (alive && !e.vanish) placeFeet(e);
  };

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
  anim.block = () => { blockA.reset(); blockA.setEffectiveWeight(1); blockA.play(); };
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
  anim.reset = () => { anim.stop = 0; anim.strikeT = 99; hitA.stop(); blockA.stop(); };
  return anim;
}
