// Animal animator (quadrupeds and the spider): one THREE.AnimationMixer per animal playing its clips (animals/clips.js,
// animals/spider.js): idle, graze, walk, run, windup, strike, death. It offers the characters' animator interface the
// Fighter drives (update(e, dt, t, aim), hit, hitStop, block, reset, mixer).
// - Locomotion: walk ↔ run by the speed (CONFIG.mountAnim / animalAnim.spider blends, measured at scale 1 and the leg
//   length, so a small animal changes gait at a lower speed), both scrubbed by one stride phase that advances with the real
//   speed (distance / stride), so the planted feet do not slide. A standing animal out of a fight lowers its head to graze
//   now and then (the timer starts from the animal's id; the spider has no grazing).
// - Fight: while it has a target the wind-up clip is scrubbed by the charge of its swing timer (within recharge range), a new
//   swing plays the strike clip from its start (the hit-stop holds it), the death clip runs with the time since death.
// - Hit reaction: a short procedural flinch (the body jerks away, the head tosses), added after the mixer.
// - The body pitches with the ground between its front and hind feet (on the root bone; the entity turns the whole model).
// - opts.post(e, dt, anim): a per-frame addition after the mixer (the centipede's rattle); opts.procBones: bones it changes on
//   top of the clips, kept on the clips' clean pose like the flinching bones.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, lerp } from '../utils/math.js';
import { groundY } from '../world/worldData.js';
import { chargeProgress, inRechargeRange, isReady } from '../combat/swing.js';

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };
const _q = new THREE.Quaternion(), _e = new THREE.Euler();
const LOOPS = ['idle', 'graze', 'walk', 'run'];

// parts = the model ({ root, bones, scale }); clips = { idle, graze?, walk, run, windup, strike, death, strides: { walk, run },
// legK }; opts = { id, blend: { move: [a, b], run: [a, b] } (speeds at scale 1), flinch: { body, neck, head } bone names,
// halfLength (front / hind feet from the centre at scale 1, for the slope) }
export function createAnimalAnimator(parts, clips, opts = {}) {
  const AA = CONFIG.animalAnim, MA = CONFIG.mountAnim, mixer = new THREE.AnimationMixer(parts.root), acts = {};
  const B = parts.bones, blend = opts.blend || { move: MA.moveBlend, run: MA.runBlend }, FL = opts.flinch || { body: 'spine', neck: 'neck1', head: 'head' };
  for (const k of ['idle', 'graze', 'walk', 'run', 'windup', 'strike', 'death']) {
    if (!clips[k]) continue;
    const a = mixer.clipAction(clips[k]); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0);
    if (k !== 'idle' && k !== 'graze') a.timeScale = 0;   // scrubbed
    acts[k] = { a, w: k === 'idle' ? 1 : 0 };
  }
  const seed = hash(opts.id || '');
  acts.idle.a.time = seed * clips.idle.duration;   // a herd does not breathe and swish in step
  const A = MA.graze, flinchBones = [...new Set([FL.body, FL.neck, FL.head, ...(opts.procBones || [])])].filter(n => B[n]);
  const clean = Object.fromEntries(flinchBones.map(n => [n, new THREE.Quaternion()]));
  const anim = { mixer, phase: seed, grazeIn: A.every * (.3 + seed), grazeT: 0, pitch: 0, stop: 0, strikeT: 99, lastSince: 99, hitT: 99, hitK: 0, side: 1 };

  anim.update = function (e, dt) {
    const c = e.combat, alive = e.alive, frozen = anim.stop > 0; anim.stop -= dt; const da = frozen ? 0 : dt;
    const sc = parts.scale * (clips.legK || 1), spd = alive ? (e.speed || 0) / sc : 0;
    const mv = sstep(blend.move[0], blend.move[1], spd), r = sstep(blend.run[0], blend.run[1], spd);
    const stride = lerp(clips.strides.walk, clips.strides.run, r);
    if (spd > .01) anim.phase = (anim.phase + da * spd / stride) % 1;
    // the fight: a target (or a swing running); the wind-up follows the charge within recharge range
    const fight = alive && (!!c.target || c.phase !== 'idle');
    const ch = fight && inRechargeRange(e) ? (isReady(c) ? 1 : chargeProgress(c)) : 0;
    e.raise = lerp(e.raise || 0, ch * ch * (3 - 2 * ch), 1 - Math.exp(-da * 8));
    if (c.sinceSwing < anim.lastSince && c.phase === 'strike') anim.strikeT = 0;
    anim.lastSince = c.sinceSwing; anim.strikeT += da;
    const sk = alive && anim.strikeT < clips.strike.duration ? 1 : 0;
    // grazing: a standing animal out of a fight, every `every` s (± jitter) for `time` s
    if (clips.graze && mv < .05 && !fight && alive) {
      if (anim.grazeT > 0) anim.grazeT -= da;
      else if ((anim.grazeIn -= da) <= 0) { anim.grazeT = A.time; anim.grazeIn = A.every + A.jitter * (hash((opts.id || '') + Math.floor(anim.phase * 1e3 + e.x * 7)) * 2 - 1); }
    } else anim.grazeT = 0;
    const gz = anim.grazeT > .6 ? 1 : 0, d = alive ? 0 : 1, live = 1 - d, wu = live * (1 - sk) * e.raise * (1 - mv * .7);
    const loco = live * (1 - sk) * (1 - wu);
    const want = { idle: loco * (1 - mv) * (1 - gz), graze: loco * (1 - mv) * gz, walk: loco * mv * (1 - r), run: loco * mv * r, windup: wu, strike: live * sk, death: d };
    const kf = 1 - Math.exp(-dt / AA.fade), kFast = 1 - Math.exp(-dt / .04); let sum = 0;
    for (const [n, s] of Object.entries(acts)) { s.w += (want[n] - s.w) * (n === 'strike' || n === 'death' ? kFast : kf); sum += s.w; }
    for (const s of Object.values(acts)) s.a.setEffectiveWeight(sum > 1e-4 ? s.w / sum : 0);
    acts.walk.a.time = anim.phase * clips.walk.duration; acts.run.a.time = anim.phase * clips.run.duration;
    acts.windup.a.time = clamp(e.raise, 0, 1) * clips.windup.duration * .999;
    acts.strike.a.time = Math.min(anim.strikeT, clips.strike.duration);
    acts.death.a.time = Math.min(e.deadT || 0, clips.death.duration);
    // the mixer rewrites a bone only when its blend changed: put back the clean pose of the flinching bones first
    for (const n of flinchBones) B[n].quaternion.copy(clean[n]);
    mixer.update(da);
    for (const n of flinchBones) clean[n].copy(B[n].quaternion);
    // the hit flinch: away from the blow and up, fading out
    anim.hitT += da;
    const HT = AA.hit, k = alive && anim.hitT < HT.time ? anim.hitK * Math.sin(Math.PI * anim.hitT / HT.time) * HT.jerk : 0;
    if (k) {
      if (B[FL.body]) B[FL.body].quaternion.multiply(_q.setFromEuler(_e.set(-.25 * k, 0, .35 * k * anim.side)));
      if (B[FL.neck]) B[FL.neck].quaternion.multiply(_q.setFromEuler(_e.set(-.6 * k, .4 * k * anim.side, 0)));
      if (B[FL.head]) B[FL.head].quaternion.multiply(_q.setFromEuler(_e.set(-.4 * k, 0, .3 * k * anim.side)));
    }
    if (opts.post) opts.post(e, da, anim);
    // the slope: pitch the body with the ground between the front and the hind feet (on the root bone)
    const fx = Math.sin(e.rot), fz = Math.cos(e.rot), h = (opts.halfLength || .62) * parts.scale;
    const yf = groundY(e.x + fx * h, e.z + fz * h), yh = groundY(e.x - fx * h, e.z - fz * h), y0 = groundY(e.x, e.z);
    const want2 = alive ? -Math.atan2(yf - yh, 2 * h) * MA.slopePitch : anim.pitch;
    anim.pitch = lerp(anim.pitch, want2, 1 - Math.exp(-da * 8));
    B.root.quaternion.setFromAxisAngle(_x, anim.pitch);
    B.root.position.y = (Math.min(y0, (yf + yh) / 2) - y0) / parts.scale;
  };
  anim.hit = (strength = 1) => { anim.hitT = 0; anim.hitK = clamp(strength, .3, 1.3); anim.side = -anim.side; };
  anim.block = () => {};
  anim.hitStop = s => { anim.stop = Math.max(anim.stop, s); };
  anim.reset = () => { anim.stop = 0; anim.strikeT = 99; anim.hitT = 99; };
  return anim;
}
const _x = new THREE.Vector3(1, 0, 0);
