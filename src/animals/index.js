// Animal models for the Enemy entity: a quadruped (animals/model.js, clips.js), the spider (animals/spider.js) or the
// centipede (animals/centipede.js), each with
// the animal animator (animals/animator.js). → parts with the characters' interface where the Fighter uses it: root, body,
// silMesh / sil (the x-ray silhouette), bones, skeleton, mats.merged (the hit flash, the fade of a body), anim, gear (none).
import { CONFIG } from '../config.js';
import { buildQuadModel } from './model.js';
import { getAnimalClips } from './clips.js';
import { buildSpiderModel, getSpiderClips } from './spider.js';
import { createAnimalAnimator } from './animator.js';
import { buildCentipedeModel, centipedeRattle, centipedeRattleBones, getCentipedeClips } from './centipede.js';

export function buildAnimalModel(scene, species, size = 1, id = '') {
  const LK = CONFIG.animalLooks[species];
  let parts;
  if (LK.body === 'spider') {
    const S = CONFIG.animalAnim.spider; parts = buildSpiderModel(scene, size);
    parts.anim = createAnimalAnimator(parts, getSpiderClips(), { id, blend: { move: S.moveBlend, run: S.runBlend }, flinch: { body: 'body', neck: 'abdomen' }, halfLength: .5 });
  } else if (LK.body === 'centipede') {
    const S = CONFIG.animalAnim.centipede; parts = buildCentipedeModel(scene, size);
    // the rattle: aggroed (a target) or running fast, it fades in and out over rattle.fade per second
    let k = 0, clock = 0;
    const post = (e, dt) => {
      clock += dt; const want = e.alive && (e.combat?.target || (e.speed || 0) > S.rattle.speed * parts.scale) ? 1 : 0;
      k += (want - k) * Math.min(1, dt * S.rattle.fade); centipedeRattle(parts.bones, k, clock);
    };
    parts.anim = createAnimalAnimator(parts, getCentipedeClips(), { id, blend: { move: S.moveBlend, run: S.runBlend }, flinch: { body: 'b6', neck: 'b3', head: 'head' },
      halfLength: S.halfLength, procBones: centipedeRattleBones, post });
  } else {
    parts = buildQuadModel(scene, species, size);
    parts.anim = createAnimalAnimator(parts, getAnimalClips(species), { id, halfLength: .62 * LK.build.len });
  }
  return Object.assign(parts, { gear: {}, look: { silhouette: LK.silhouette }, key: null, animal: true });
}
