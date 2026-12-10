// Character model (hero and enemies): low-poly body, worn equipment (head gear, chest armour, leg armour, shield and the
// weapon, all from items/models.js), optional x-ray silhouette, and the procedural animation with an upper / lower body
// split (legs walk, torso and arms aim and swing; the left arm raises the shield on a block). In a fight stance the right
// hand holds the weapon upright (blade / head up, slightly forward and outward) at waist-to-chest height and the shield on
// the left forearm faces forward in front of the left side of the torso. Each rigid body-part group is drawn as one merged
// mesh (see mergeParts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { C } from '../world/constants.js';
import { chargeProgress, getWeapon, inRechargeRange, inStance, isReady } from '../combat/swing.js';
import { getItem } from '../items/items.js';
import { ITEM_MODELS, makePartFn } from '../items/models.js';

const colorOf = c => C[c] || new THREE.Color(c);

// Hair (and beard) of the low-poly head by look.hairStyle; it stays under any head gear, braids hang below it.
function lowPolyHair(part, head, L, F) {
  const st = L.hairStyle || (F ? 'braid' : 'short'), hc = L.hair, Ico = r => new THREE.IcosahedronGeometry(r, 0);
  if (!F && L.beard !== false) part(head, new THREE.DodecahedronGeometry(.1, 0), hc, 0, .04, .08, 0, 0, 0, 1, .9, .8);   // beard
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

// look = { tunic, pants, skin, hair, head: 'bare' | 'hood', hood, silhouette, sex?, hairStyle?, beard? } (colour keys from
// CONFIG.colors or hex; head = what shows with no head gear; silhouette = false, or the colour key of the x-ray silhouette
// shown where scenery hides the character; sex 'female' = narrower shoulders, slightly wider hips, a smaller head and no
// beard; hairStyle: 'short' | 'tied' | 'braid' | 'braids' | 'covered'; beard defaults to true for men)
// → parts { root, body, torso, legs, arms, head, hand, gear, weapon, mats, sil, part, look }
// The equipment builders (items/models.js) fit both bodies unchanged: the female torso stays inside every armour shell.
export function buildCharacterModel(scene, look) {
  const { p: part, mats } = makePartFn();
  const L = look, F = L.sex === 'female', root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const B = F ? { shoulder: .19, waist: .26, hem: .35, arm: .265, armR: .062, head: .95 } : { shoulder: .21, waist: .27, hem: .34, arm: .29, armR: .07, head: 1 };
  const legs = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(.12 * s, .9, 0); body.add(g);
    part(g, new THREE.CylinderGeometry(.09, .07, .8, 6), L.pants, 0, -.4, 0); part(g, new THREE.BoxGeometry(.14, .12, .26), 'boots', 0, -.84, .04); return g; });
  const torso = new THREE.Group(); torso.position.y = .9; body.add(torso);
  part(torso, new THREE.CylinderGeometry(B.shoulder, B.waist, .66, 8), L.tunic, 0, .33, 0); part(torso, new THREE.CylinderGeometry(B.waist, B.hem, .32, 8), L.tunic, 0, -.04, 0);
  part(torso, new THREE.CylinderGeometry(B.waist - .005, B.waist - .005, .07, 8), '#3A2616', 0, .1, 0); part(torso, new THREE.BoxGeometry(.08, .07, .04), 'metal', 0, .1, B.waist);
  const arms = {}; for (const s of [-1, 1]) { const g = new THREE.Group(); g.position.set(B.arm * s, .6, 0); torso.add(g);
    part(g, new THREE.CylinderGeometry(B.armR, B.armR - .01, .56, 6), L.tunic, 0, -.28, 0); part(g, new THREE.IcosahedronGeometry(B.armR, 0), L.skin, 0, -.6, 0); arms[s < 0 ? 'R' : 'L'] = g; }
  const head = new THREE.Group(); head.position.y = .78; torso.add(head);
  part(head, new THREE.CylinderGeometry(.06, .07, .12, 6), L.skin, 0, -.03, 0); part(head, new THREE.IcosahedronGeometry(.15 * B.head, 1), L.skin, 0, .13, 0, 0, 0, 0, 1, 1.08, 1);
  lowPolyHair(part, head, L, F);
  const hand = new THREE.Group(); hand.position.set(0, -.6, 0); hand.rotation.x = HAND_X; arms.R.add(hand);   // the weapon's blade leads the chop (local −z); turned upright in the stance
  // gear holders, rebuilt by setEquipmentModel
  const gear = { head: new THREE.Group(), chest: new THREE.Group(), armR: new THREE.Group(), armL: new THREE.Group(), legs: legs.map(() => new THREE.Group()), shield: new THREE.Group() };
  head.add(gear.head); torso.add(gear.chest); arms.R.add(gear.armR); arms.L.add(gear.armL); legs.forEach((l, i) => l.add(gear.legs[i]));
  // the shield is strapped to the forearm, its face (the model's +x) turned forward, its back against the arm; tilted so that
  // it stands upright in the fight stance (GUARD.lx)
  gear.shield.position.set(-.03, -.36, .1); gear.shield.rotation.set(-GUARD.lx, -Math.PI / 2, 0); arms.L.add(gear.shield);
  // x-ray silhouette: drawn in the opaque pass before the character, only where scenery is in front of it
  const sil = L.silhouette ? new THREE.MeshBasicMaterial({ color: colorOf(L.silhouette === true ? 'silhouette' : L.silhouette), depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, opacity: .55,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }) : null;
  mats.merged = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });   // in mats, so the hit flash tints it too
  const parts = { root, body, torso, legs, arms, head, hand, gear, weapon: null, mats, sil, part, look: L, worn: {} };
  mergeParts(parts);
  scene.add(root);
  return parts;
}

/* Merged body parts: the primitives of each rigid group (each leg, the torso, each arm, the right hand with the weapon, the
   left arm with the shield, the head with its head gear) are baked into ONE mesh with vertex colours in that group's frame,
   plus one x-ray silhouette mesh sharing its geometry: about 7 + 7 draw calls (and 7 shadow draws) per character instead of
   about 45 + 45 (+ 45). The hand is its own group so the weapon can turn upright in the fight stance. The
   primitives stay in the hierarchy as invisible sources (they still answer the picking raycasts), so dressing only swaps
   sources and re-runs this. Colours are the parts' material colours; no rand is used. */
const _inv = new THREE.Matrix4(), _rel = new THREE.Matrix4();
function bakePart(mesh, rel) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.applyMatrix4(rel);
  const p = g.attributes.position, n = p.count, c = mesh.material.color, col = new Float32Array(n * 3);
  if (rel.determinant() < 0) for (const a of [p, g.attributes.normal]) if (a) for (let i = 0; i < n; i += 3) {   // mirrored part: keep the winding
    for (let k = 0; k < 3; k++) { const t = a.array[(i + 1) * 3 + k]; a.array[(i + 1) * 3 + k] = a.array[(i + 2) * 3 + k]; a.array[(i + 2) * 3 + k] = t; } }
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
export function mergeParts(parts) {
  const anchors = [...parts.legs, parts.torso, parts.arms.R, parts.arms.L, parts.head, parts.hand];
  parts.root.updateMatrixWorld(true);
  for (const a of anchors) {
    const old = a.userData.merged; if (old) { a.remove(old); old.geometry.dispose(); a.userData.merged = null; }
    _inv.copy(a.matrixWorld).invert(); const geos = [];
    const walk = o => { for (const c of o.children) {
      if (c.userData.merged || (c !== a && anchors.includes(c))) continue;   // another group's parts are merged there
      if (c.isMesh && c.material !== parts.sil) { c.visible = false; geos.push(bakePart(c, _rel.multiplyMatrices(_inv, c.matrixWorld))); }
      walk(c); } };
    walk(a);
    if (!geos.length) continue;
    const m = new THREE.Mesh(mergeGeometries(geos), parts.mats.merged); geos.forEach(g => g.dispose());
    m.castShadow = m.receiveShadow = true; m.userData.merged = true; a.add(m); a.userData.merged = m;
    if (parts.sil) { m.renderOrder = 2; const s = new THREE.Mesh(m.geometry, parts.sil); s.renderOrder = 1; s.userData.merged = true; m.add(s); }   // silhouette first
  }
  parts.silOn = undefined;   // re-apply the silhouette visibility at the next sync
}

function clearGroup(g) {
  for (const o of [...g.children]) { g.remove(o); o.traverse(c => { if (c.isMesh) c.geometry.dispose(); }); }
}
const modelOf = inst => ITEM_MODELS[getItem(inst?.id)?.model] || null;

// The weapon in the right hand, by item id (no weapon → empty hand).
export function setWeaponModel(parts, weaponId, merge = true) {
  if (parts.weapon) { parts.hand.remove(parts.weapon); parts.weapon.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); }
  const g = new THREE.Group(), m = ITEM_MODELS[getWeapon(weaponId).model] || ITEM_MODELS.none;
  m.build(parts.part, g);
  parts.hand.add(g); parts.weapon = g;
  if (merge) mergeParts(parts);
}

// Dress the model from an equipment record { head, chest, legs, weapon, shield } (item instances or null).
// Only slots whose item changed are rebuilt. With no head gear the look's default shows (a hood for bandits, bare for the hero).
export function setEquipmentModel(parts, eq = {}) {
  const G = parts.gear, P = parts.part, worn = parts.worn, id = s => eq[s]?.id ?? null; let changed = false;
  const dress = (slot, fn, ...groups) => {
    if (worn[slot] === id(slot)) return; worn[slot] = id(slot); changed = true;
    for (const g of groups) clearGroup(g);
    fn();
  };
  dress('head', () => {
    const m = modelOf(eq.head);
    if (m) m.build(P, G.head);
    else if (parts.look.head === 'hood') {   // pointed cloth hood with a short cape over the shoulders
      const h = parts.look.hood;
      P(G.head, new THREE.ConeGeometry(.2, .38, 7), h, 0, .26, -.03, -.18, 0, 0); P(G.head, new THREE.CylinderGeometry(.19, .2, .14, 7), h, 0, .13, -.02);
      P(G.head, new THREE.CylinderGeometry(.24, .36, .22, 7), h, 0, -.18, 0);
    }
  }, G.head);
  dress('chest', () => modelOf(eq.chest)?.build(P, { torso: G.chest, armR: G.armR, armL: G.armL }), G.chest, G.armR, G.armL);
  dress('legs', () => { const m = modelOf(eq.legs); if (m) for (const l of G.legs) m.build(P, l); }, ...G.legs);
  dress('shield', () => modelOf(eq.shield)?.build(P, G.shield), G.shield);
  if (worn.weapon !== id('weapon') || !parts.weapon) { worn.weapon = id('weapon'); setWeaponModel(parts, id('weapon'), false); changed = true; }
  if (changed) mergeParts(parts);
}

export function setFlash(parts, k) {   // hit flash: warm emissive on every body material
  for (const m of Object.values(parts.mats)) m.emissive.setRGB(k * 4, k * 3.2, k * 2.2);
}

const eo = x => 1 - (1 - x) ** 2, ei = x => x * x;
/* Right-arm poses: arm pitch ax / roll az, hand pitch hx / roll hz (the weapon follows the hand), upper-body twist tw.
   RELAXED: walking around in peace, the weapon hanging forward-down. GUARD: the fight stance, the arm forward-down so the
   fist is at waist-to-chest height and the blade (or axe head) rises upward, slightly forward and outward. TOP: the full
   wind-up, raised behind the head (the held swing). The strike chops from the raise it started at down to STRIKE_END, the
   follow-through settles back into the current stance. The left arm: lx / lz (RELAXED 0, GUARD holds the shield upright in
   front of the left side of the torso). */
const HAND_X = -1.05;
const GUARD = { ax: -.78, az: -.12, hx: -1.99, hz: -.22, tw: 0, lx: -.55, lz: -.22 };
const TOP = { ax: -3.2, az: -.3, hx: HAND_X, hz: 0, tw: .55 };
const STRIKE_END = { ax: -.1, az: -.3, hx: HAND_X, hz: 0, tw: -.5 };
const KEYS = ['ax', 'az', 'hx', 'hz', 'tw'];
const mixPose = (a, b, k) => { const o = {}; for (const key of KEYS) o[key] = lerp(a[key], b[key], k); return o; };
const raised = k => mixPose(GUARD, TOP, k);   // the wind-up, k = 0 (the guard) … 1 (held swing)

// e = a fighter entity: speed, phase (walk cycle), rot, combat, aimYaw, blockT, raise, guard (transient), dead / deadT
export function animateCharacter(e, dt, t, aim) {
  const P = e.parts, spd = e.speed, amp = Math.min(.8, spd * .14), idle = spd < .1;
  if (!e.alive) {   // fall over sideways and lie still
    const k = clamp((e.deadT || 0) / .5, 0, 1);
    P.body.rotation.z = lerp(0, 1.45, eo(k)); P.body.position.y = .12 * k; P.torso.rotation.y = lerp(P.torso.rotation.y, 0, .2);
    P.arms.R.rotation.x = lerp(P.arms.R.rotation.x, -.6, .1); P.legs.forEach(l => l.rotation.x = lerp(l.rotation.x, 0, .2));
    return;
  }
  P.body.rotation.z = 0;
  if (!idle) e.phase += dt * (3 + spd * 1.2);
  const s = Math.sin(e.phase), breath = Math.sin(t * 2.2) * .04;
  // lower body: walk cycle (unchanged while fighting)
  P.legs[0].rotation.x = lerp(P.legs[0].rotation.x, s * amp, .35); P.legs[1].rotation.x = lerp(P.legs[1].rotation.x, -s * amp, .35);
  P.body.position.y = idle ? 0 : Math.abs(Math.cos(e.phase)) * amp * .08;
  P.torso.scale.y = idle ? 1 + Math.sin(t * 2.2) * .015 : 1;
  P.head.rotation.y = idle && aim === null ? Math.sin(t * .6) * .25 : lerp(P.head.rotation.y, 0, .1);
  // the fight stance (a target selected or a recent swing) blends in and out
  const c = e.combat, CB = CONFIG.combat, stance = inStance(c);
  e.guard = lerp(e.guard || 0, stance ? 1 : 0, 1 - Math.exp(-dt * 6));
  const G = e.guard;
  // left arm: hanging and swinging with the walk, or holding the shield up in front; a block raises it further
  P.arms.L.rotation.x = lerp(P.arms.L.rotation.x, lerp(idle ? -.15 + breath : -s * amp * .7, GUARD.lx + (idle ? breath * .5 : s * amp * .12), G), .25);
  P.arms.L.rotation.z = lerp(P.arms.L.rotation.z, GUARD.lz * G, .25);
  if (e.blockT > 0) {   // shield raise after a block: quick up, short hold, down
    const k = 1 - e.blockT / CB.blockTime, env = Math.min(1, k * 6) * Math.min(1, (1 - k) * 3);
    P.arms.L.rotation.x = lerp(P.arms.L.rotation.x, -1.4, env); P.arms.L.rotation.z = lerp(P.arms.L.rotation.z, -.45, env);
  }
  // upper body: turn toward the target (clamped twist), then add the swing
  const want = aim === null ? 0 : clamp(angDiff(e.rot, aim), -CB.maxTwist, CB.maxTwist);
  e.aimYaw = lerp(e.aimYaw || 0, want, 1 - Math.exp(-dt * CB.twistSharpness));
  // the visible wind-up: the weapon rises with the recharge only in the stance AND within rechargeRange × reach of the target;
  // farther away it stays lowered in the guard even when charged, and catches up quickly once in range
  const p = isReady(c) ? 1 : chargeProgress(c), rw = stance && inRechargeRange(e) ? p * p * (3 - 2 * p) : 0;   // 0 right after a strike
  e.raise = lerp(e.raise || 0, rw, 1 - Math.exp(-dt * CB.raiseSharpness));
  const relaxed = { ax: idle ? -.3 + Math.sin(t * 2.2 + 1) * .04 : -.3 + s * amp * .45, az: 0, hx: HAND_X, hz: 0, tw: 0 };
  const held = raised(e.raise); held.ax += idle ? breath * .5 : s * amp * .1;
  const cur = mixPose(relaxed, held, G);
  let pose = cur;
  if (c.phase === 'strike') pose = mixPose(raised(c.strikeFrom), STRIKE_END, ei(clamp(c.phaseT / CB.strikeTime, 0, 1)));
  else if (c.phase === 'follow') pose = mixPose(STRIKE_END, cur, eo(clamp(c.phaseT / CB.followTime, 0, 1)));
  P.arms.R.rotation.x = pose.ax; P.arms.R.rotation.z = pose.az; P.hand.rotation.x = pose.hx; P.hand.rotation.z = pose.hz;
  P.torso.rotation.y = e.aimYaw + pose.tw;
}

// Show or hide the x-ray silhouette (hidden on the dead, so bodies do not glow through the scenery).
export function setSilhouette(parts, on) {
  if (!parts.sil || parts.silOn === on) return;
  parts.silOn = on; parts.root.traverse(o => { if (o.isMesh && o.material === parts.sil) o.visible = on; });
}
