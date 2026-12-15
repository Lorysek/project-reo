// Animal models for the Enemy entity: a quadruped (animals/model.js, clips.js) or the spider (animals/spider.js), each with
// the animal animator (animals/animator.js). → parts with the characters' interface where the Fighter uses it: root, body,
// silMesh / sil (the x-ray silhouette), bones, skeleton, mats.merged (the hit flash, the fade of a body), anim, gear (none).
import { CONFIG } from '../config.js';
import { buildQuadModel } from './model.js';
import { getAnimalClips } from './clips.js';
import { buildSpiderModel, getSpiderClips } from './spider.js';
import { createAnimalAnimator } from './animator.js';

export function buildAnimalModel(scene, species, size = 1, id = '') {
  const LK = CONFIG.animalLooks[species];
  let parts;
  if (LK.body === 'spider') {
    const S = CONFIG.animalAnim.spider; parts = buildSpiderModel(scene, size);
    parts.anim = createAnimalAnimator(parts, getSpiderClips(), { id, blend: { move: S.moveBlend, run: S.runBlend }, flinch: { body: 'body', neck: 'abdomen' }, halfLength: .5 });
  } else {
    parts = buildQuadModel(scene, species, size);
    parts.anim = createAnimalAnimator(parts, getAnimalClips(species), { id, halfLength: .62 * LK.build.len });
  }
  return Object.assign(parts, { gear: {}, look: { silhouette: LK.silhouette }, key: null, animal: true });
}
