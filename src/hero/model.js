// Character model (hero and enemies): a skinned low-poly body on the skeleton of hero/rig.js, dressed in the worn equipment
// (head gear, chest armour, leg armour, shield and the weapon, all from items/models.js), with an optional x-ray silhouette,
// animated by hero/animator.js (clips in hero/clips.js). The body and every worn piece are baked into ONE skinned geometry
// (rigid per piece on its bone: the helmet on the head, sleeves on the upper arm / forearm, greaves on the shin, the shield on
// the left forearm, the weapon in the right hand, a second dagger in the left one), so a character is one SkinnedMesh + its
// silhouette. Each piece is coloured by its item's material (items/models.js materialPart); the body's Phong material takes its
// specular strength per vertex (`shine`: polished bronze a little, steel strongly, everything else not at all).
import * as THREE from 'three';
import { C } from '../world/constants.js';
import { getWeapon } from '../combat/swing.js';
import { getItem, offhandWeaponOf } from '../items/items.js';
import { ITEM_MODELS, makePartFn, materialPart } from '../items/models.js';
import { bakeFrames, bonePositions, createRig, headSkin, limb, rigid, torsoSkin } from './rig.js';
import { createAnimator } from './animator.js';

const colorOf = c => C[c] || new THREE.Color(c);
export const SHIELD_OFFSET = [.08, -.16, 0];   // the shield's centre in the left forearm's frame (its face is the forearm's +x)

// Hair (and beard) of the low-poly head by look.hairStyle; it stays under any head gear, braids hang below it.
function lowPolyHair(part, head, L, F) {
  const st = L.hairStyle || (F ? 'braid' : 'short'), hc = L.hair, Ico = r => new THREE.IcosahedronGeometry(r, 0);
  if (!F && L.beard !== false) part(head, new THREE.DodecahedronGeometry(.1, 0), hc, 0, .04, .08, 0, 0, 0, 1, .9, .8);   // beard
  if (!F && L.beard === 'long') part(head, new THREE.ConeGeometry(.085, .22, 6), hc, 0, -.07, .1, Math.PI - .25, 0, 0);   // a long beard down to the chest (an elder)
  if (st === 'covered') {   // a linen head covering: a cap over the hair and a cloth falling onto the back
    part(head, new THREE.SphereGeometry(.158, 8, 4, 0, Math.PI * 2, 0, Math.PI * .62), 'linen', 0, .14, -.01, 0, 0, 0, 1, 1.08, 1.04);
    part(head, new THREE.CylinderGeometry(.13, .2, .26, 7, 1, true), 'linen', 0, -.02, -.06, -.22, 0, 0); return;
  }
  part(head, Ico(.14), hc, 0, .19, -.04, 0, 0, 0, 1, .7, 1);   // the hair on the crown
  const chain = (x, z, n, r) => { for (let i = 0; i < n; i++) part(head, Ico(r * (1 - i * .1)), hc, x, .02 - i * .085, z, 0, 0, 0, 1, 1.25, 1); };
  if (st === 'tied') part(head, new THREE.CylinderGeometry(.045, .02, .24, 5), hc, 0, .0, -.16, .35, 0, 0);   // tied back at the nape
  else if (st === 'braid') chain(0, -.15, 5, .05);                       // one long braid down the back
  else if (st === 'braids') { chain(-.12, .0, 4, .042); chain(.12, .0, 4, .042); }   // two braids in front of the shoulders
}

const modelOf = inst => ITEM_MODELS[getItem(inst?.id)?.model] || null;
const matPart = (part, inst) => materialPart(part, getItem(inst?.id)?.material);   // the part factory in the item's material
const equipKey = eq => ['head', 'chest', 'legs', 'weapon', 'shield'].map(s => eq?.[s]?.id ?? '-').join('|');

// The body's material: flat-shaded vertex colours lit like Lambert, plus a specular highlight whose strength is the vertex's
// `shine` attribute (hero/rig.js bakeMesh), so only polished metal parts glint.
export function bodyMaterial() {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0xffffff, shininess: 38 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float shine;\nvarying float vShine;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvShine = shine;');
    sh.fragmentShader = 'varying float vShine;\n' + sh.fragmentShader.replace('#include <specularmap_fragment>', 'float specularStrength = vShine;');
  };
  m.customProgramCacheKey = () => 'bodyShine';
  return m;
}

/* The skinned geometry of a look in an equipment set: the primitives are built in frames at the bones' bind positions (the
   same frames the item builders were written for: torso at the waist, arms at the shoulders, legs at the hips, head, the
   weapon at the fist, the shield on the forearm), then baked with their skin weights. Cached: equal characters share it. */
const geoCache = new Map();
function characterGeometry(look, eq) {
  const key = JSON.stringify([look.sex, look.tunic, look.pants, look.skin, look.hair, look.head, look.hood, look.hairStyle, look.beard, look.robe]) + equipKey(eq);
  if (geoCache.has(key)) return geoCache.get(key);
  const { p: part, mats } = makePartFn(), L = look, F = L.sex === 'female', P = bonePositions(L.sex);
  const B = F ? { shoulder: .19, waist: .26, hem: .35, armR: .062, head: .95 } : { shoulder: .21, waist: .27, hem: .34, armR: .07, head: 1 };
  const root = new THREE.Group(), frames = [];
  const frame = (pos, skin, tag) => { const g = new THREE.Group(); g.position.set(...pos); g.userData.skin = skin; g.userData.tag = tag; root.add(g); frames.push(g); return g; };
  const Cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n), Ico = r => new THREE.IcosahedronGeometry(r, 0);
  // legs: thigh, knee, shin, boot (frame at the hip; knee at −0.41, ankle at −0.8)
  const legs = ['R', 'L'].map(s => { const g = frame(P['thigh' + s], limb('thigh' + s, 'shin' + s, 'foot' + s, -.405, -.79));
    part(g, Cyl(.09, .08, .41, 6), L.pants, 0, -.205, 0); part(g, Ico(.078), L.pants, 0, -.41, 0);
    part(g, Cyl(.078, .07, .39, 6), L.pants, 0, -.6, 0); part(g, new THREE.BoxGeometry(.14, .12, .26), 'boots', 0, -.84, .04); return g; });
  // torso (frame at the waist): tunic, skirt, belt; skinned from the pelvis over the spine to the chest
  const torso = frame([0, .9, 0], torsoSkin);
  part(torso, Cyl(B.shoulder, B.waist, .66, 8), L.tunic, 0, .33, 0);
  if (L.robe) part(torso, Cyl(B.waist, B.hem + .1, .74, 8), L.tunic, 0, -.25, 0);   // a long tunic down to the shins (an elder)
  else part(torso, Cyl(B.waist, B.hem, .32, 8), L.tunic, 0, -.04, 0);
  part(torso, Cyl(B.waist - .005, B.waist - .005, .07, 8), '#3A2616', 0, .1, 0); part(torso, new THREE.BoxGeometry(.08, .07, .04), 'metal', 0, .1, B.waist);
  // arms (frame at the shoulder; elbow at −0.3, wrist at −0.56): upper arm, elbow, forearm, hand
  const arms = {}; for (const s of ['R', 'L']) { const g = arms[s] = frame(P['arm' + s], limb('arm' + s, 'fore' + s, 'hand' + s, -.3, -.565), 'arm' + s);
    part(g, Cyl(B.armR, B.armR - .004, .3, 6), L.tunic, 0, -.15, 0); part(g, Ico(B.armR * .95), L.tunic, 0, -.3, 0);
    part(g, Cyl(B.armR - .004, B.armR - .012, .27, 6), L.tunic, 0, -.43, 0); part(g, Ico(B.armR), L.skin, 0, -.6, 0); }
  // head (frame at the head bone)
  const head = frame(P.head, headSkin);
  part(head, Cyl(.06, .07, .12, 6), L.skin, 0, -.03, 0); part(head, new THREE.IcosahedronGeometry(.15 * B.head, 1), L.skin, 0, .13, 0, 0, 0, 0, 1, 1.08, 1);
  lowPolyHair(part, head, L, F);
  // equipment on its bones
  const hm = modelOf(eq.head);
  if (hm) hm.build(matPart(part, eq.head), head);
  else if (L.head === 'hood') {   // pointed cloth hood with a short cape over the shoulders (the cape follows the chest)
    part(head, new THREE.ConeGeometry(.2, .38, 7), L.hood, 0, .26, -.03, -.18, 0, 0); part(head, Cyl(.19, .2, .14, 7), L.hood, 0, .13, -.02);
    part(head, Cyl(.24, .36, .22, 7), L.hood, 0, -.18, 0);
  }
  modelOf(eq.chest)?.build(matPart(part, eq.chest), { torso, armR: arms.R, armL: arms.L });
  const lm = modelOf(eq.legs); if (lm) for (const g of legs) lm.build(matPart(part, eq.legs), g);
  const off = offhandWeaponOf(eq), sm = off ? null : modelOf(eq.shield);   // the left hand holds a shield or a second dagger
  if (sm) sm.build(matPart(part, eq.shield), frame([P.foreL[0] + SHIELD_OFFSET[0], P.foreL[1] + SHIELD_OFFSET[1], SHIELD_OFFSET[2]], rigid('foreL'), 'shield'));
  (ITEM_MODELS[getWeapon(eq.weapon?.id ?? null).model] || ITEM_MODELS.none).build(matPart(part, eq.weapon), frame([P.handR[0], P.handR[1] - .04, 0], rigid('handR'), 'weapon'));   // at the fist
  if (off) (ITEM_MODELS[getItem(off)?.model] || ITEM_MODELS.none).build(matPart(part, eq.shield), frame([P.handL[0], P.handL[1] - .04, 0], rigid('handL'), 'offhand'));
  const geo = bakeFrames(root, frames);
  root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); Object.values(mats).forEach(m => m.dispose());
  geoCache.set(key, geo);
  return geo;
}

// look = { tunic, pants, skin, hair, head: 'bare' | 'hood', hood, silhouette, sex?, hairStyle?, beard? } (colour keys from
// CONFIG.colors or hex; head = what shows with no head gear; silhouette = false, or the colour key of the x-ray silhouette
// shown where scenery hides the character; sex 'female' = narrower shoulders, slightly wider hips, a smaller head and no
// beard; hairStyle: 'short' | 'tied' | 'braid' | 'braids' | 'covered'; beard defaults to true for men, 'long' = a long beard; robe: a long tunic
// down to the shins)
// → parts { root, body, silMesh, bones, skeleton, anim, mats, sil, gear: { shield }, look }
export function buildCharacterModel(scene, look) {
  const rig = createRig(look.sex), mat = bodyMaterial();   // own material: the hit flash
  rig.body.material = mat; rig.body.castShadow = rig.body.receiveShadow = true; rig.body.renderOrder = 2;
  // x-ray silhouette: drawn in the opaque pass before the character, only where scenery is in front of it
  const sil = look.silhouette ? new THREE.MeshBasicMaterial({ color: colorOf(look.silhouette === true ? 'silhouette' : look.silhouette), depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, opacity: .55,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }) : null;
  if (sil) { rig.sil.material = sil; rig.sil.renderOrder = 1; } else rig.sil.visible = false;
  const shieldMark = new THREE.Object3D(); shieldMark.position.set(...SHIELD_OFFSET); rig.bones.foreL.add(shieldMark);   // where a block thunks
  const parts = { root: rig.root, body: rig.body, silMesh: rig.sil, bones: rig.bones, skeleton: rig.skeleton, anim: createAnimator(rig),
    mats: { merged: mat }, sil, gear: { shield: shieldMark }, look, key: null };
  scene.add(rig.root);
  return parts;
}

// Dress the model from an equipment record { head, chest, legs, weapon, shield } (item instances or null): swaps in the
// (cached) skinned geometry of that set. With no head gear the look's default shows (a hood for bandits, bare for the hero).
export function setEquipmentModel(parts, eq = {}) {
  if (parts.animal) return;   // an animal (animals/) wears nothing
  const key = equipKey(eq); if (key === parts.key) return; parts.key = key;
  const geo = characterGeometry(parts.look, eq); parts.body.geometry = geo; parts.silMesh.geometry = geo;
}

export function setFlash(parts, k) {   // hit flash: warm emissive on the body
  parts.mats.merged.emissive.setRGB(k * 4, k * 3.2, k * 2.2);
}

// e = a fighter entity: speed, phase (stride), rot, combat, deadT … (see hero/animator.js); aim = the angle to face or null
export function animateCharacter(e, dt, t, aim) { e.parts.anim.update(e, dt, t, aim); }

// Show or hide the x-ray silhouette (hidden on the dead, so bodies do not glow through the scenery).
export function setSilhouette(parts, on) {
  if (!parts.sil || parts.silOn === on) return;
  parts.silOn = on; parts.silMesh.visible = on;
}
