// Hero model (with x-ray silhouette) and its procedural animation. Used by the Player entity (entities/Player.js).
import * as THREE from 'three';
import { lerp } from '../utils/math.js';
import { C } from '../world/constants.js';

export function buildHeroModel(scene) {   // → { root, body, torso, legs, arms, head }
  const mats = {}; const mat = c => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: C[c] || new THREE.Color(c), flatShading: true }));
  const part = (par, geo, c, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { const o = new THREE.Mesh(geo, mat(c)); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz); o.castShadow = true; o.receiveShadow = true; par.add(o); return o; };
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const legs = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(.12 * s, .9, 0); body.add(g);
    part(g, new THREE.CylinderGeometry(.09, .07, .8, 6), 'pants', 0, -.4, 0); part(g, new THREE.CylinderGeometry(.076, .076, .3, 6), 'wraps', 0, -.62, 0); part(g, new THREE.BoxGeometry(.14, .12, .26), '#3E2C1E', 0, -.84, .04); return g; });
  const torso = new THREE.Group(); torso.position.y = .9; body.add(torso);
  part(torso, new THREE.CylinderGeometry(.21, .27, .66, 8), 'tunic', 0, .33, 0); part(torso, new THREE.CylinderGeometry(.27, .34, .32, 8), 'tunic', 0, -.04, 0);
  part(torso, new THREE.CylinderGeometry(.265, .265, .07, 8), '#3A2616', 0, .1, 0); part(torso, new THREE.BoxGeometry(.08, .07, .04), 'metal', 0, .1, .27);
  const arms = {}; for (const s of [-1, 1]) { const g = new THREE.Group(); g.position.set(.29 * s, .6, 0); torso.add(g);
    part(g, new THREE.CylinderGeometry(.07, .06, .56, 6), 'tunic', 0, -.28, 0); part(g, new THREE.IcosahedronGeometry(.07, 0), 'skin', 0, -.6, 0); arms[s < 0 ? 'R' : 'L'] = g; }
  const head = new THREE.Group(); head.position.y = .78; torso.add(head);
  part(head, new THREE.CylinderGeometry(.06, .07, .12, 6), 'skin', 0, -.03, 0); part(head, new THREE.IcosahedronGeometry(.15, 1), 'skin', 0, .13, 0, 0, 0, 0, 1, 1.08, 1);
  part(head, new THREE.DodecahedronGeometry(.1, 0), 'hair', 0, .04, .08, 0, 0, 0, 1, .9, .8);
  part(head, new THREE.ConeGeometry(.165, .25, 8), 'metal', 0, .3, 0); part(head, new THREE.CylinderGeometry(.168, .168, .05, 8), 'metal', 0, .19, 0); part(head, new THREE.BoxGeometry(.025, .12, .02), 'metal', 0, .12, .155);
  const axe = new THREE.Group(); axe.position.set(0, -.6, 0); axe.rotation.x = -1.05; arms.R.add(axe);   // blade leads the chop (local −z)
  part(axe, new THREE.CylinderGeometry(.025, .03, .82, 5), 'woodLight', 0, -.32, 0); part(axe, new THREE.BoxGeometry(.04, .22, .2), 'metal', 0, -.66, -.11); part(axe, new THREE.BoxGeometry(.035, .14, .1), 'metal', 0, -.57, -.19, .55, 0, 0);
  const shield = new THREE.Group(); shield.position.set(.09, -.35, .05); arms.L.add(shield);
  part(shield, new THREE.CylinderGeometry(.34, .34, .05, 10), 'shield', 0, 0, 0, 0, 0, Math.PI / 2); part(shield, new THREE.BoxGeometry(.056, .62, .1), 'shieldPaint', 0, 0, 0); part(shield, new THREE.IcosahedronGeometry(.07, 0), 'metal', .04, 0, 0);
  // x-ray silhouette: drawn in the opaque pass before the hero, only where scenery is in front of him
  const sil = new THREE.MeshBasicMaterial({ color: C.silhouette, depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, opacity: .55,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
  const meshes = []; root.traverse(o => { if (o.isMesh) meshes.push(o); });
  for (const m of meshes) { m.renderOrder = 2; const s = new THREE.Mesh(m.geometry, sil); s.renderOrder = 1; m.add(s); }
  scene.add(root); return { root, body, torso, legs, arms, head };
}
export function animateHero(hero, dt, t) {   // hero = the Player entity (speed, phase, attackT) with its model parts
  const P = hero.parts;
  const spd = hero.speed, amp = Math.min(.8, spd * .14), idle = spd < .1;
  if (!idle) hero.phase += dt * (3 + spd * 1.2);
  const s = Math.sin(hero.phase);
  P.legs[0].rotation.x = lerp(P.legs[0].rotation.x, s * amp, .35); P.legs[1].rotation.x = lerp(P.legs[1].rotation.x, -s * amp, .35);
  P.body.position.y = idle ? 0 : Math.abs(Math.cos(hero.phase)) * amp * .08;
  P.torso.scale.y = idle ? 1 + Math.sin(t * 2.2) * .015 : 1;
  P.head.rotation.y = idle ? Math.sin(t * .6) * .25 : lerp(P.head.rotation.y, 0, .1);
  P.arms.L.rotation.x = lerp(P.arms.L.rotation.x, idle ? -.15 + Math.sin(t * 2.2) * .04 : -s * amp * .7, .25);
  if (hero.attackT >= 0) {
    const a = hero.attackT, eo = x => 1 - (1 - x) ** 2, ei = x => x * x; let ax, tw;
    if (a < .32) { const k = eo(a / .32); ax = lerp(-.3, -3.2, k); tw = lerp(0, .55, k); }
    else if (a < .55) { const k = ei((a - .32) / .23); ax = lerp(-3.2, -.1, k); tw = lerp(.55, -.5, k); }
    else { const k = (a - .55) / .45; ax = lerp(-.1, -.3, k); tw = lerp(-.5, 0, k); }
    P.arms.R.rotation.x = ax; P.arms.R.rotation.z = -.3 * Math.sin(a * Math.PI); P.torso.rotation.y = tw;
  } else {
    P.arms.R.rotation.x = lerp(P.arms.R.rotation.x, idle ? -.3 + Math.sin(t * 2.2 + 1) * .04 : -.3 + s * amp * .45, .2);
    P.arms.R.rotation.z = lerp(P.arms.R.rotation.z, 0, .2); P.torso.rotation.y = lerp(P.torso.rotation.y, 0, .2);
  }
}
