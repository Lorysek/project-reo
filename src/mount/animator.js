// Riding-animal animator: one THREE.AnimationMixer per animal playing the clips of mount/clips.js (idle, graze, walk, run).
// Each frame the target weights come from the speed (standing → walking → galloping, CONFIG.mountAnim moveBlend / runBlend,
// measured at scale 1, so a small donkey changes gait at a lower speed) and the grazing timer; the action weights ease toward
// them (cross-fades of about 0.3 s) and are normalized, so the animal never blends with the bind pose. Walk and run are
// scrubbed by one stride phase that advances with the actual speed (distance / (stride × scale)), so the planted hooves never
// slide. A standing animal nobody rides lowers its head to graze now and then (deterministic: the timer starts from the
// animal's id). The body pitches with the ground between its front and hind hooves (CONFIG.mountAnim.slopePitch).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, lerp } from '../utils/math.js';
import { groundY } from '../world/worldData.js';
import { getMountClips } from './clips.js';

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

export function createMountAnimator(parts, id = '') {
  const clips = getMountClips(), A = CONFIG.mountAnim, mixer = new THREE.AnimationMixer(parts.root), acts = {};
  for (const [k, clip] of Object.entries(clips)) {
    const a = mixer.clipAction(clip); a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0);
    if (k === 'walk' || k === 'run') a.timeScale = 0;
    acts[k] = { a, w: k === 'idle' ? 1 : 0 };
  }
  const seed = hash(id);
  acts.idle.a.time = seed * clips.idle.duration;   // the animals at the post do not swish their tails in step
  const anim = { mixer, phase: seed, grazeIn: A.graze.every * (.4 + seed), grazeT: 0, pitch: 0 };

  // m = { x, y?, z, rot, speed, ridden }
  anim.update = function (m, dt) {
    const sc = parts.scale, spd = (m.speed || 0) / sc;
    const mv = sstep(A.moveBlend[0], A.moveBlend[1], spd), r = sstep(A.runBlend[0], A.runBlend[1], spd);
    const stride = lerp(A.walk.stride, A.run.stride, r);
    if (spd > .01) anim.phase = (anim.phase + dt * spd / stride) % 1;
    // grazing: only an idle animal nobody rides, every `every` s (± jitter) for `time` s
    if (mv < .05 && !m.ridden) {
      if (anim.grazeT > 0) anim.grazeT -= dt;
      else if ((anim.grazeIn -= dt) <= 0) { anim.grazeT = A.graze.time; anim.grazeIn = A.graze.every + A.graze.jitter * (hash(id + Math.floor(anim.phase * 1e3 + performance.now() % 997)) * 2 - 1); }
    } else anim.grazeT = 0;
    const gz = anim.grazeT > .6 ? 1 : 0;   // the head comes up a little before the time runs out
    const want = { idle: (1 - mv) * (1 - gz), graze: (1 - mv) * gz, walk: mv * (1 - r), run: mv * r };
    const k = 1 - Math.exp(-dt / A.fade); let sum = 0;
    for (const [n, s] of Object.entries(acts)) { s.w += (want[n] - s.w) * k; sum += s.w; }
    for (const s of Object.values(acts)) s.a.setEffectiveWeight(sum > 1e-4 ? s.w / sum : 0);
    acts.walk.a.time = anim.phase * clips.walk.duration; acts.run.a.time = anim.phase * clips.run.duration;
    mixer.update(dt);
    // the body on the ground, pitched with the slope between the front and the hind hooves
    const fx = Math.sin(m.rot), fz = Math.cos(m.rot), h = .62 * sc;
    const yf = groundY(m.x + fx * h, m.z + fz * h), yh = groundY(m.x - fx * h, m.z - fz * h), y0 = m.y ?? groundY(m.x, m.z);
    anim.pitch = lerp(anim.pitch, -Math.atan2(yf - yh, 2 * h) * A.slopePitch, 1 - Math.exp(-dt * 8));
    parts.root.position.set(m.x, Math.min(y0, (yf + yh) / 2), m.z);
    parts.root.rotation.set(anim.pitch, m.rot, 0, 'YXZ');
    parts.root.updateMatrixWorld(true);
  };
  return anim;
}
