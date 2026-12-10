// Debug (F3 mode, K): the shield clearance check. Every weapon with the round shield, for the male and the female body, in the
// high-detail portrait (guard, sampled over its breathing loop) and on the in-world model (guard, the whole wind-up, the whole
// strike, and the block raise over the guard and the wind-up). For each pose the shield's bounding box is taken in the
// shield's own frame (an oriented box round the disc) and every vertex of the right arm (sleeves included) and the weapon is
// measured against it: the smallest distance is the clearance, a vertex inside the box is an intersection. The world models
// are temporary (built off-scene, then disposed); the portrait is restored to the hero afterwards.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { ITEMS, makeItem } from '../items/items.js';
import { buildCharacterModel, setEquipmentModel } from '../hero/model.js';
import { getClips } from '../hero/clips.js';
import { defaultHero } from '../state/gameState.js';

const _v = new THREE.Vector3(), _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();

// smallest distance from the points to the box (0 inside) and how many points are inside
function against(box, points) {
  let min = Infinity, inside = 0;
  for (const p of points) { const d = box.distanceToPoint(p); if (d === 0) inside++; if (d < min) min = d; }
  return { min, inside };
}

// world model: the skinned vertices of a tagged range, in the frame of `bone`
function skinnedPoints(body, range, bone) {
  _inv.copy(bone.matrixWorld).invert(); _m.multiplyMatrices(_inv, body.matrixWorld);
  const out = []; for (let i = range[0]; i < range[0] + range[1]; i++) out.push(body.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(_m));
  return out;
}
// portrait: the vertices of every visible mesh under `root` (skipping `skip`), in the frame of `frame`
function meshPoints(root, frame, skip) {
  _inv.copy(frame.matrixWorld).invert(); const out = [];
  root.traverse(o => {
    if (!o.isMesh || !o.visible || (skip && isUnder(o, skip))) return;
    _m.multiplyMatrices(_inv, o.matrixWorld); const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) out.push(_v.fromBufferAttribute(p, i).clone().applyMatrix4(_m));
  });
  return out;
}
const isUnder = (o, a) => { for (; o; o = o.parent) if (o === a) return true; return false; };
const boxOf = pts => new THREE.Box3().setFromPoints(pts);

function checkWorld(sex, weaponId) {
  const holder = new THREE.Group();
  const parts = buildCharacterModel(holder, { ...CONFIG.player.look, sex, silhouette: false });
  setEquipmentModel(parts, { weapon: makeItem(weaponId), shield: makeItem('round_shield'), chest: makeItem('mail_shirt') });
  const { anim, body, bones, skeleton } = parts, R = body.geometry.userData.ranges, clips = getClips();
  const res = {}, note = (key, r) => { const o = res[key] ??= { min: Infinity, inside: 0 }; o.min = Math.min(o.min, r.min); o.inside += r.inside; };
  const measure = key => {
    parts.root.updateMatrixWorld(true); skeleton.update();
    const shield = skinnedPoints(body, R.shield, bones.foreL), box = boxOf(shield);
    note(key, against(box, [...skinnedPoints(body, R.weapon, bones.foreL), ...skinnedPoints(body, R.armR, bones.foreL)]));
  };
  const strikeDur = clips.durations.strike, N = 24;
  anim.preview({ armR: ['windup', 0], armL: ['guard', 0] }); measure('guard');
  for (let i = 0; i <= N; i++) { anim.preview({ armR: ['windup', i / N * .999], armL: ['guard', 0] }); measure('windup'); }
  for (let i = 0; i <= N; i++) { anim.preview({ armR: ['strike', i / N * strikeDur], armL: ['guard', 0] }); measure('strike'); }
  for (let i = 0; i <= 8; i++) for (const k of [0, .5, .999]) { anim.preview({ armR: ['windup', k], armL: ['guard', 0] }, i / 8 * clips.additive.block.duration); measure('block'); }
  anim.mixer.stopAllAction(); anim.mixer.uncacheRoot(parts.root); parts.mats.merged.dispose(); skeleton.dispose();
  return res;
}

function checkPortrait(model, sex, weaponId) {
  const h = defaultHero(sex);
  model.setHero({ sex, name: h.name, appearance: h.appearance }, {});
  model.setEquipment({ weapon: makeItem(weaponId), shield: makeItem('round_shield'), chest: makeItem('mail_shirt') });
  let out = { min: Infinity, inside: 0 };
  for (const t of [0, 1.1, 2.15, 3.2, 4.3, 5.4, 6.45, 7.5]) {
    const P = model.debugPose(t); if (!P?.frame) continue;
    const box = boxOf(meshPoints(P.shield, P.frame)), r = against(box, meshPoints(P.arm, P.frame));
    out = { min: Math.min(out.min, r.min), inside: out.inside + r.inside };
  }
  return out;
}

// → { rows: [{ where, sex, weapon, pose, min, inside }], minGap, ok }
export function runClearanceCheck({ portraitModel, hero, equipment }) {
  const weapons = Object.keys(ITEMS).filter(id => ITEMS[id].slot === 'weapon'), rows = [];
  for (const sex of ['male', 'female']) for (const w of weapons) {
    for (const [pose, r] of Object.entries(checkWorld(sex, w))) rows.push({ where: 'world', sex, weapon: w, pose, min: +r.min.toFixed(3), inside: r.inside });
    if (portraitModel) { const r = checkPortrait(portraitModel, sex, w); rows.push({ where: 'portrait', sex, weapon: w, pose: 'guard', min: +r.min.toFixed(3), inside: r.inside }); }
  }
  if (portraitModel && hero) { portraitModel.setHero(hero, equipment); portraitModel.setEquipment(equipment); }   // back to the hero
  const minGap = Math.min(...rows.map(r => r.min)), ok = rows.every(r => r.inside === 0 && r.min >= CONFIG.debug.minShieldGap);
  return { rows, minGap, ok };
}
