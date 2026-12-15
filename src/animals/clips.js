// Wild and farm animal clips (quadrupeds; the spider's: animals/spider.js), generated in code from the riding animals' kit
// (mount/clips.js quadKit) with the species' proportions, muzzle and neck carry:
//   idle, graze (the head down at the grass; the boar roots in the soil), walk, run (stride phase scrubbed, the strides scale
//   with the leg length), windup (scrubbed by the charge of the swing timer: the animal gathers itself), strike (the attack,
//   from the full wind-up through the impact at CONFIG.combat.strikeTime back to standing), death (scrubbed by the time
//   since death: the legs buckle and the body rolls onto its side).
// The attack of a species (CONFIG.animalLooks[s].attack): butt (sheep, goat: head down, a lunge with the forehead), swipe (cow:
// the horns swept sideways and up), rear (doe, moose: up on the hind legs, the front hooves strike down), thrust (stag: the
// antlers lowered and driven forward), charge (boar: a low rush with an upward rip of the tusks), lunge (wolf: crouch, spring,
// snap), maul (bear: up on its hind legs, one paw swipes down).
// Key poses are plain numbers (body offsets, Euler angles, the hind-leg pivot `rear`, hoof offsets) and are blended, then
// turned into the kit's poses (the rear pivot keeps the hips in place; the legs are the kit's planted / lifted hooves).
import { CONFIG } from '../config.js';
import { quadKit } from '../mount/clips.js';
import { LEGS } from '../mount/rig.js';
import { animalMuzzle } from './model.js';

const TAU = Math.PI * 2;
const clamp01 = t => Math.min(1, Math.max(0, t)), smooth = t => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeOut = t => 1 - (1 - clamp01(t)) ** 3;

// blend two key poses (numbers, arrays, nested objects; a missing value counts as 0)
function mix(a = {}, b = {}, t) {
  const o = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k], y = b[k];
    if (typeof (x ?? y) === 'number') o[k] = (x || 0) + ((y || 0) - (x || 0)) * t;
    else if (Array.isArray(x ?? y)) o[k] = [0, 1, 2].map(i => ((x || [])[i] || 0) + (((y || [])[i] || 0) - ((x || [])[i] || 0)) * t);
    else o[k] = mix(x || {}, y || {}, t);
  }
  return o;
}

// the attack's key poses: W = fully wound up, I = the impact (horse units: spineY / spineZ × the species' body / length)
const ATTACKS = {
  butt: { W: { spineY: -.05, spineZ: -.1, neck1: [.5, 0, 0], neck2: [.15, 0, 0], head: [.35, 0, 0], earL: [.3, 0, -.3], earR: [.3, 0, .3], legs: { hl: { z: -.04 }, hr: { z: -.04 } } },
          I: { spineZ: .18, spine: [.04, 0, 0], neck1: [.3, 0, 0], head: [.05, 0, 0], earL: [.4, 0, -.4], earR: [.4, 0, .4], legs: { fl: { z: .08 } } } },
  swipe: { W: { spineZ: -.05, neck1: [.4, .55, 0], neck2: [.1, .2, 0], head: [.25, .25, .15], legs: { fl: { z: .05 } } },
           I: { spineZ: .1, neck1: [.05, -.55, 0], neck2: [0, -.2, 0], head: [-.25, -.35, -.25], legs: { fr: { z: .08 } } } },
  rear: { W: { rear: -.42, neck1: [-.2, 0, 0], head: [.1, 0, 0], earL: [.3, 0, -.2], earR: [.3, 0, .2], tail1: [.3, 0, 0],
               legs: { fl: { y: .42, z: .12, fold: 1.1 }, fr: { y: .38, z: .1, fold: 1.0 } } },
          I: { rear: -.05, spineZ: .05, neck1: [.2, 0, 0], head: [.1, 0, 0], legs: { fl: { y: .02, z: .3, fold: .05 }, fr: { y: .05, z: .26, fold: .15 } } } },
  thrust: { W: { spineY: -.06, spineZ: -.1, neck1: [.85, 0, 0], neck2: [.2, 0, 0], head: [.55, 0, 0], legs: { hl: { z: -.05 }, hr: { z: -.05 } } },
            I: { spineZ: .24, spine: [-.05, 0, 0], neck1: [.55, 0, 0], neck2: [.05, 0, 0], head: [.05, 0, 0], legs: { fl: { z: .1 } } } },
  charge: { W: { spineY: -.08, spineZ: -.12, spine: [.04, 0, 0], neck1: [.25, 0, 0], head: [.25, 0, 0], earL: [.3, 0, -.2], earR: [.3, 0, .2], legs: { hl: { z: -.06, fold: .2 }, hr: { z: -.06, fold: .2 } } },
            I: { spineZ: .32, spine: [-.06, 0, 0], neck1: [-.25, 0, 0], head: [-.3, 0, 0], tail1: [-.3, 0, 0], legs: { fl: { z: .12 } } } },
  lunge: { W: { spineY: -.12, spineZ: -.12, spine: [.08, 0, 0], neck1: [.25, 0, 0], head: [-.15, 0, 0], jaw: [.12, 0, 0], earL: [.6, 0, -.3], earR: [.6, 0, .3], tail1: [.3, 0, 0],
                legs: { fl: { fold: .3 }, fr: { fold: .3 }, hl: { z: -.06, fold: .35 }, hr: { z: -.06, fold: .35 } } },
           I: { spineY: .04, spineZ: .36, spine: [-.06, 0, 0], neck1: [-.05, 0, 0], head: [-.1, 0, 0], jaw: [.05, 0, 0], earL: [.4, 0, -.3], earR: [.4, 0, .3], tail1: [.2, 0, 0],
                legs: { fl: { y: .03, z: .16 }, fr: { y: .05, z: .14 } } } },
  maul: { W: { rear: -.78, neck1: [-.25, 0, 0], head: [.25, 0, 0], jaw: [.45, 0, 0], earL: [.3, 0, -.2], earR: [.3, 0, .2],
               legs: { fl: { y: .75, z: .25, fold: .7 }, fr: { y: .7, z: .2, fold: .8 } } },
          I: { rear: -.3, spineZ: .1, spine: [0, -.15, 0], neck1: [.2, 0, 0], head: [.1, 0, 0], jaw: [.35, 0, 0],
               legs: { fl: { y: .1, z: .42, fold: .1 }, fr: { y: .55, z: .2, fold: .9 } } } },
};
const NEUTRAL = { neck1: [.08, 0, 0], head: [-.04, 0, 0], jaw: [.02, 0, 0], earL: [-.15, 0, -.12], earR: [-.15, 0, .12], tail1: [.05, 0, 0] };

let cache = {};
export function getAnimalClips(species) {
  if (cache[species]) return cache[species];
  const LK = CONFIG.animalLooks[species], B = LK.build, AA = CONFIG.animalAnim, MA = CONFIG.mountAnim;
  const K = quadKit(B, { muzzle: animalMuzzle(LK), carry: LK.carry, name: species });
  const legK = K.legK, hipsRel = K.BP.hips.map((v, i) => v - K.BP.spine[i]);
  const walkG = { ...MA.walk, ...LK.gait?.walk }, runG = { ...MA.run, ...LK.gait?.run };

  // a key pose → the kit's pose: the rear pivot (about the hips), translations scaled, hoof offsets scaled by the leg
  const realize = P => {
    const a = P.rear || 0, c = Math.cos(a), s = Math.sin(a), [, hy, hz] = hipsRel;
    const dy = a ? hy - (hy * c - hz * s) : 0, dz = a ? hz - (hy * s + hz * c) : 0;
    const legs = P.fk ? Object.fromEntries(LEGS.map(l => [l, { fk: P.fk[l] }]))
      : K.standLegs(Object.fromEntries(LEGS.map(l => { const m = P.legs?.[l] || {}; return [l, { y: (m.y || 0) * legK, z: (m.z || 0) * legK, fold: m.fold || 0 }]; })));
    const sp = P.spine || [0, 0, 0];
    return { ...P, spineY: (P.spineY || 0) * B.body + dy, spineZ: (P.spineZ || 0) * B.len + dz, spine: [sp[0] + a, sp[1], sp[2]], tops: {}, legs };
  };
  const att = ATTACKS[LK.attack] || ATTACKS.butt, N = NEUTRAL, Wk = mix(N, att.W, 1), Ik = mix(N, att.I, 1);
  // the wind-up: neutral → W, a slight tremble of the held tension at the end
  const windup = u => { const k = smooth(u), P = mix(N, Wk, k); P.spine = (P.spine || [0, 0, 0]).map((v, i) => v + (i === 2 ? .01 * Math.sin(u * 40) * k : 0)); return realize(P); };
  // the strike: W → I by the impact (strikeTime), a short hold, then I → neutral
  const ti = CONFIG.combat.strikeTime, dur = AA.strike, hold = .08;
  const strike = t => realize(t < ti ? mix(Wk, Ik, easeOut(t / ti)) : t < ti + hold ? Ik : mix(Ik, N, smooth((t - ti - hold) / (dur - ti - hold))));
  // death: the legs buckle (0 … 0.45 of it), the body rolls onto its side and goes limp (0.25 … 1)
  const side = species.length % 2 ? 1 : -1, spineH = K.BP.spine[1];
  const lie = spineH - .3 * B.wide * (LK.shape.girth || 1) * 1.05;   // the spine's drop until the barrel's side lies on the ground
  const death = t => {
    const u = t / AA.death, b = smooth(u / .45), r = easeOut((u - .25) / .75);
    const fold = f => [.15 * f, .6 * f, -.9 * f, .5 * f, .3 * f];
    const P = mix(N, { neck1: [.35, .35 * side, 0], head: [.3, .2 * side, 0], jaw: [.18, 0, 0], earL: [.4, 0, -.4], earR: [.4, 0, .4], tail1: [-.2, 0, 0] }, r);
    P.spineY = (-.12 * legK * b - (lie - .12 * legK) * r) / B.body; P.spine = [.05 * b, 0, side * 1.45 * r];
    P.fk = Object.fromEntries(LEGS.map(l => [l, fold((l[0] === 'f' ? .9 : 1.1) * (.6 * b + .4 * r))]));
    return realize(P);
  };
  // grazing; the boar roots: the snout pushes through the soil instead of chewing
  const graze = K.grazePose(), root = LK.tusks ? t => { const P = graze(t), w = Math.sin(TAU * t * 1.1);
    return { ...P, neck1: [P.neck1[0] + .06 * w, P.neck1[1] + .08 * Math.sin(TAU * t * .5), 0], head: [P.head[0] - .12 * w, P.head[1], 0], spineZ: (P.spineZ || 0) + .02 * w * legK }; } : graze;

  cache[species] = {
    idle: K.sample('idle', 9, 72, K.idlePose()),
    graze: K.sample('graze', 6, 48, root),
    walk: K.sample('walk', 1, 32, K.gaitPose(walkG, false)),
    run: K.sample('run', 1, 32, K.gaitPose(runG, true)),
    windup: K.sample('windup', 1, 12, windup),
    strike: K.sample('strike', dur, Math.round(dur * 40), strike),
    death: K.sample('death', AA.death, Math.round(AA.death * 30), death),
    strides: { walk: walkG.stride * legK, run: runG.stride * legK }, legK,
  };
  return cache[species];
}
