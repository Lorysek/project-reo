// Character model (hero and enemies): low-poly body, swappable weapon mesh, optional x-ray silhouette, and the
// procedural animation with an upper / lower body split (legs walk, torso and arms aim and swing).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { C } from '../world/constants.js';
import { getWeapon, windupTime } from '../combat/swing.js';

const colorOf = c => C[c] || new THREE.Color(c);

// look = { tunic, pants, wraps, skin, hair, head: 'helmet' | 'hood', helmet, hood, shield, silhouette } (colour keys from CONFIG.colors;
// silhouette = false, or the colour key of the x-ray silhouette shown where scenery hides the character)
// → parts { root, body, torso, legs, arms, head, hand, weapon, mats, sil }
export function buildCharacterModel(scene, look) {
  const mats = {}; const mat = c => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: colorOf(c), flatShading: true }));
  const part = (par, geo, c, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geo, mat(c)); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz); o.castShadow = true; o.receiveShadow = true; par.add(o); return o; };
  const L = look, root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const legs = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(.12 * s, .9, 0); body.add(g);
    part(g, new THREE.CylinderGeometry(.09, .07, .8, 6), L.pants, 0, -.4, 0); part(g, new THREE.CylinderGeometry(.076, .076, .3, 6), L.wraps, 0, -.62, 0); part(g, new THREE.BoxGeometry(.14, .12, .26), '#3E2C1E', 0, -.84, .04); return g; });
  const torso = new THREE.Group(); torso.position.y = .9; body.add(torso);
  part(torso, new THREE.CylinderGeometry(.21, .27, .66, 8), L.tunic, 0, .33, 0); part(torso, new THREE.CylinderGeometry(.27, .34, .32, 8), L.tunic, 0, -.04, 0);
  part(torso, new THREE.CylinderGeometry(.265, .265, .07, 8), '#3A2616', 0, .1, 0); part(torso, new THREE.BoxGeometry(.08, .07, .04), 'metal', 0, .1, .27);
  const arms = {}; for (const s of [-1, 1]) { const g = new THREE.Group(); g.position.set(.29 * s, .6, 0); torso.add(g);
    part(g, new THREE.CylinderGeometry(.07, .06, .56, 6), L.tunic, 0, -.28, 0); part(g, new THREE.IcosahedronGeometry(.07, 0), L.skin, 0, -.6, 0); arms[s < 0 ? 'R' : 'L'] = g; }
  const head = new THREE.Group(); head.position.y = .78; torso.add(head);
  part(head, new THREE.CylinderGeometry(.06, .07, .12, 6), L.skin, 0, -.03, 0); part(head, new THREE.IcosahedronGeometry(.15, 1), L.skin, 0, .13, 0, 0, 0, 0, 1, 1.08, 1);
  part(head, new THREE.DodecahedronGeometry(.1, 0), L.hair, 0, .04, .08, 0, 0, 0, 1, .9, .8);
  if (L.head === 'helmet') {   // conical helmet with a nose guard
    part(head, new THREE.ConeGeometry(.165, .25, 8), L.helmet, 0, .3, 0); part(head, new THREE.CylinderGeometry(.168, .168, .05, 8), L.helmet, 0, .19, 0); part(head, new THREE.BoxGeometry(.025, .12, .02), L.helmet, 0, .12, .155);
  } else if (L.head === 'hood') {   // pointed cloth hood with a short cape over the shoulders
    part(head, new THREE.ConeGeometry(.2, .38, 7), L.hood, 0, .26, -.03, -.18, 0, 0); part(head, new THREE.CylinderGeometry(.19, .2, .14, 7), L.hood, 0, .13, -.02);
    part(torso, new THREE.CylinderGeometry(.24, .36, .22, 7), L.hood, 0, .6, 0);
  }
  const hand = new THREE.Group(); hand.position.set(0, -.6, 0); hand.rotation.x = -1.05; arms.R.add(hand);   // the weapon's blade leads the chop (local −z)
  if (L.shield) { const shield = new THREE.Group(); shield.position.set(.09, -.35, .05); arms.L.add(shield);
    part(shield, new THREE.CylinderGeometry(.34, .34, .05, 10), 'shield', 0, 0, 0, 0, 0, Math.PI / 2); part(shield, new THREE.BoxGeometry(.056, .62, .1), 'shieldPaint', 0, 0, 0); part(shield, new THREE.IcosahedronGeometry(.07, 0), 'metal', .04, 0, 0); }
  // x-ray silhouette: drawn in the opaque pass before the character, only where scenery is in front of it
  const sil = L.silhouette ? new THREE.MeshBasicMaterial({ color: colorOf(L.silhouette === true ? 'silhouette' : L.silhouette), depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, opacity: .55,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }) : null;
  const parts = { root, body, torso, legs, arms, head, hand, weapon: null, mats, sil, part };
  if (sil) addSilhouette(root, sil);
  scene.add(root);
  return parts;
}

function addSilhouette(obj, sil) {
  const meshes = []; obj.traverse(o => { if (o.isMesh && o.material !== sil) meshes.push(o); });
  for (const m of meshes) { m.renderOrder = 2; const s = new THREE.Mesh(m.geometry, sil); s.renderOrder = 1; m.add(s); }
}

// Weapon meshes by `model` name (CONFIG.weapons[*].model); local −y runs from the grip to the tip, −z is the edge.
const WEAPON_MODELS = {
  axe: (p, g) => { p(g, new THREE.CylinderGeometry(.025, .03, .82, 5), 'woodLight', 0, -.32, 0); p(g, new THREE.BoxGeometry(.04, .22, .2), 'metal', 0, -.66, -.11); p(g, new THREE.BoxGeometry(.035, .14, .1), 'metal', 0, -.57, -.19, .55, 0, 0); },
  sword: (p, g) => { p(g, new THREE.CylinderGeometry(.022, .022, .2, 5), 'leather', 0, .02, 0); p(g, new THREE.BoxGeometry(.05, .04, .26), 'metal', 0, -.09, 0);
    p(g, new THREE.BoxGeometry(.025, .72, .075), 'metal', 0, -.47, 0); p(g, new THREE.ConeGeometry(.04, .1, 4), 'metal', 0, -.88, 0, Math.PI, Math.PI / 4, 0, 1, 1, .6); p(g, new THREE.IcosahedronGeometry(.035, 0), 'metal', 0, .13, 0); },
  dagger: (p, g) => { p(g, new THREE.CylinderGeometry(.02, .02, .14, 5), 'leather', 0, .02, 0); p(g, new THREE.BoxGeometry(.04, .03, .14), 'metal', 0, -.06, 0);
    p(g, new THREE.BoxGeometry(.022, .3, .055), 'metal', 0, -.23, 0); p(g, new THREE.ConeGeometry(.03, .07, 4), 'metal', 0, -.41, 0, Math.PI, Math.PI / 4, 0, 1, 1, .6); },
};
export function setWeaponModel(parts, weaponId) {
  if (parts.weapon) { parts.hand.remove(parts.weapon); parts.weapon.traverse(o => o.geometry?.dispose()); }
  const g = new THREE.Group(), model = WEAPON_MODELS[getWeapon(weaponId).model] || WEAPON_MODELS.axe;
  model(parts.part, g); if (parts.sil) addSilhouette(g, parts.sil);
  parts.hand.add(g); parts.weapon = g;
}

export function setFlash(parts, k) {   // hit flash: warm emissive on every body material
  for (const m of Object.values(parts.mats)) m.emissive.setRGB(k * 4, k * 3.2, k * 2.2);
}

const eo = x => 1 - (1 - x) ** 2, ei = x => x * x;
// Swing pose from the combat phase: right-arm pitch, roll and upper-body twist.
function swingPose(c) {
  const W = getWeapon(c.weapon), CB = CONFIG.combat;
  if (c.phase === 'windup') { const k = eo(clamp(c.phaseT / windupTime(W), 0, 1)); return { ax: lerp(-.3, -3.2, k), tw: lerp(0, .55, k), az: -.3 * k }; }
  if (c.phase === 'strike') { const k = ei(clamp(c.phaseT / CB.strikeTime, 0, 1)); return { ax: lerp(-3.2, -.1, k), tw: lerp(.55, -.5, k), az: -.3 }; }
  if (c.phase === 'follow') { const k = clamp(c.phaseT / CB.followTime, 0, 1); return { ax: lerp(-.1, -.3, k), tw: lerp(-.5, 0, k), az: -.3 * (1 - k) }; }
  return null;
}

// e = a fighter entity: speed, phase (walk cycle), rot, combat, aimYaw (transient), dead / deadT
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
  const s = Math.sin(e.phase);
  // lower body: walk cycle (unchanged while fighting)
  P.legs[0].rotation.x = lerp(P.legs[0].rotation.x, s * amp, .35); P.legs[1].rotation.x = lerp(P.legs[1].rotation.x, -s * amp, .35);
  P.body.position.y = idle ? 0 : Math.abs(Math.cos(e.phase)) * amp * .08;
  P.torso.scale.y = idle ? 1 + Math.sin(t * 2.2) * .015 : 1;
  P.head.rotation.y = idle && aim === null ? Math.sin(t * .6) * .25 : lerp(P.head.rotation.y, 0, .1);
  P.arms.L.rotation.x = lerp(P.arms.L.rotation.x, idle ? -.15 + Math.sin(t * 2.2) * .04 : -s * amp * .7, .25);
  // upper body: turn toward the target (clamped twist), then add the swing
  const CB = CONFIG.combat, want = aim === null ? 0 : clamp(angDiff(e.rot, aim), -CB.maxTwist, CB.maxTwist);
  e.aimYaw = lerp(e.aimYaw || 0, want, 1 - Math.exp(-dt * CB.twistSharpness));
  const pose = swingPose(e.combat);
  if (pose) {
    P.arms.R.rotation.x = pose.ax; P.arms.R.rotation.z = pose.az; P.torso.rotation.y = e.aimYaw + pose.tw;
  } else {
    P.arms.R.rotation.x = lerp(P.arms.R.rotation.x, idle ? -.3 + Math.sin(t * 2.2 + 1) * .04 : -.3 + s * amp * .45, .2);
    P.arms.R.rotation.z = lerp(P.arms.R.rotation.z, 0, .2); P.torso.rotation.y = lerp(P.torso.rotation.y, e.aimYaw, .2);
  }
}

// Show or hide the x-ray silhouette (hidden on the dead, so bodies do not glow through the scenery).
export function setSilhouette(parts, on) {
  if (!parts.sil || parts.silOn === on) return;
  parts.silOn = on; parts.root.traverse(o => { if (o.isMesh && o.material === parts.sil) o.visible = on; });
}
