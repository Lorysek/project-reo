// Debug (F3 mode, K): the shield clearance check. Every weapon with the round shield, for the male and the female body, in the
// high-detail portrait (guard, sampled over its breathing loop) and on the in-world model (guard, the whole wind-up, the whole
// strike, and the block raise over the guard and the wind-up). For each pose the shield's bounding box is taken in the
// shield's own frame (an oriented box round the disc) and every vertex of the right arm (sleeves included) and the weapon is
// measured against it: the smallest distance is the clearance, a vertex inside the box is an intersection. The world models
// are temporary (built off-scene, then disposed); the portrait is restored to the hero afterwards.
// Portrait shield grip (every sex × weapon × chest armour, 8 times of the loop), in the shield's frame: every left-arm vertex
// over the board must be behind its back face, every one in the opening inside the hole and the boss's hollow (none through
// the face or the boss); the bounding box of the hand's part in front of the board must lie inside the hollow; the knuckles'
// clearance to the inside of the boss must be within debug.knuckleGap; the fist's grip axis must lie on the handgrip's axis.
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
  setEquipmentModel(parts, { weapon: makeItem(weaponId), shield: makeItem('round_shield'), chest: makeItem('iron_mail') });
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

// Portrait shield grip: the left arm against the shield, in the shield's frame (y out of the face, the boss on the y axis).
// The shield's back surface by radius; the hollow = the hole through the board up to the boss's base, then the inside of the dome.
const backAt = (S, r) => { const p = S.profile; for (let i = 0; i < p.length - 1; i++) if (r <= p[i + 1][0]) return p[i][1] + (p[i + 1][1] - p[i][1]) * Math.max(0, r - p[i][0]) / (p[i + 1][0] - p[i][0]) - S.thick; return -S.thick; };
const bossGap = (S, p) => S.bossIn - Math.hypot(p.x, p.y - S.bossY, p.z);          // > 0 inside the dome
const inHollow = (S, p) => p.y <= S.bossY ? Math.hypot(p.x, p.z) < S.hole : bossGap(S, p) > 0;
function gripCheck(P) {
  const S = CONFIG.portrait.shield, back0 = backAt(S, S.hole), res = { through: 0, board: Infinity, knuckle: Infinity, wall: Infinity, boxIn: true, gripErr: 0 };
  // 1. every vertex of the left arm (sleeves, armour, hand), the shield itself left out
  for (const p of meshPoints(P.armL, P.frame, P.shield)) {
    const rho = Math.hypot(p.x, p.z);
    if (rho > S.radius + .01) continue;                                   // beside the shield
    if (rho >= S.hole || p.y <= back0) {                                  // over the board (or behind the hole): must stay behind its back face
      if (rho >= S.hole) { const g = backAt(S, rho) - p.y; res.board = Math.min(res.board, g); if (g <= 0) res.through++; }
      continue;
    }
    if (!inHollow(S, p)) { res.through++; continue; }                     // in the opening: inside the hole and the boss, never through them
    if (p.y > S.bossY) res.knuckle = Math.min(res.knuckle, bossGap(S, p)); else res.wall = Math.min(res.wall, S.hole - rho);
  }
  // 2. bounding box: the part of the hand in front of the board's back face, boxed in the shield's frame, lies inside the hollow
  const front = meshPoints(P.handL, P.frame, P.shield).filter(p => p.y > back0);
  if (front.length) {
    const b = boxOf(front);
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) if (!inHollow(S, new THREE.Vector3(x, y, z))) res.boxIn = false;
  }
  // 3. the fist's grip axis on the handgrip's axis (shield x through (0, gripY, 0))
  _inv.copy(P.frame.matrixWorld).invert(); _m.multiplyMatrices(_inv, P.gripL.matrixWorld);
  const o = new THREE.Vector3().setFromMatrixPosition(_m), ax = new THREE.Vector3(0, 1, 0).transformDirection(_m);
  res.gripErr = Math.hypot(o.y - S.gripY, o.z) + Math.abs(o.x) + (1 - Math.abs(ax.x));
  return res;
}

function checkPortrait(model, sex, weaponId, chestId) {
  const h = defaultHero(sex);
  model.setHero({ sex, name: h.name, appearance: h.appearance }, {});
  model.setEquipment({ weapon: makeItem(weaponId), shield: makeItem('round_shield'), chest: chestId ? makeItem(chestId) : null });
  let out = { min: Infinity, inside: 0, through: 0, board: Infinity, knuckle: Infinity, wall: Infinity, boxIn: true, gripErr: 0 };
  for (const t of [0, 1.1, 2.15, 3.2, 4.3, 5.4, 6.45, 7.5]) {
    const P = model.debugPose(t); if (!P?.frame) continue;
    const box = boxOf(meshPoints(P.shield, P.frame)), r = against(box, meshPoints(P.arm, P.frame)), g = gripCheck(P);
    out = { min: Math.min(out.min, r.min), inside: out.inside + r.inside, through: out.through + g.through, board: Math.min(out.board, g.board),
      knuckle: Math.min(out.knuckle, g.knuckle), wall: Math.min(out.wall, g.wall), boxIn: out.boxIn && g.boxIn, gripErr: Math.max(out.gripErr, g.gripErr) };
  }
  return out;
}

const PORTRAIT_CHESTS = [null, 'gambeson', 'leather_armor', 'iron_mail'];
// → { rows: [{ where, sex, weapon, pose, min, inside }], grips: [{ sex, weapon, chest, through, boxInHollow, knuckleGap, holeWallGap,
//   behindBoard, gripErr }] (the portrait's shield grip), gripOk, minGap, ok }
export function runClearanceCheck({ portraitModel, hero, equipment }) {
  // one weapon per model (the material tiers share it), only one-handed ones: a two-handed weapon is never worn with a shield
  const weapons = [...new Map(Object.keys(ITEMS).filter(id => ITEMS[id].slot === 'weapon' && (ITEMS[id].stats.hands ?? 1) < 2).map(id => [ITEMS[id].model, id])).values()], rows = [], grips = [];
  for (const sex of ['male', 'female']) for (const w of weapons) {
    for (const [pose, r] of Object.entries(checkWorld(sex, w))) rows.push({ where: 'world', sex, weapon: w, pose, min: +r.min.toFixed(3), inside: r.inside });
    if (portraitModel) for (const chest of PORTRAIT_CHESTS) {   // the right arm with the mail shirt (as the world check); the grip with every chest
      const r = checkPortrait(portraitModel, sex, w, chest), f = v => +v.toFixed(3);
      if (chest === 'iron_mail') rows.push({ where: 'portrait', sex, weapon: w, pose: 'guard', min: f(r.min), inside: r.inside });
      grips.push({ sex, weapon: w, chest: chest || '-', through: r.through, boxInHollow: r.boxIn, knuckleGap: f(r.knuckle), holeWallGap: f(r.wall), behindBoard: f(r.board), gripErr: f(r.gripErr) });
    }
  }
  if (portraitModel && hero) { portraitModel.setHero(hero, equipment); portraitModel.setEquipment(equipment); }   // back to the hero
  const [k0, k1] = CONFIG.debug.knuckleGap;
  const gripOk = grips.every(g => g.through === 0 && g.boxInHollow && g.knuckleGap >= k0 && g.knuckleGap <= k1 && g.holeWallGap > 0 && g.behindBoard > 0 && g.gripErr < .001);
  const minGap = Math.min(...rows.map(r => r.min)), ok = gripOk && rows.every(r => r.inside === 0 && r.min >= CONFIG.debug.minShieldGap);
  return { rows, grips, gripOk, minGap, ok };
}
