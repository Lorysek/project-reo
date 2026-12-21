// A wooden bridge over a river (every vectors.json crossing of type bridge; world/layout.js BRIDGES).
import * as THREE from 'three';
import { rand, rr } from '../../utils/random.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt } from '../../world/worldData.js';
import { deckY as deckAt } from '../../nav/ground.js';

export function buildBridge(scene, BRIDGE) {
  const deckY = lx => deckAt(BRIDGE, lx), RH = BRIDGE.hl - 3.6;   // the river's half-width there
  BRIDGE.hNear = heightAt(BRIDGE.near.x, BRIDGE.near.z) + .12; BRIDGE.hFar = heightAt(BRIDGE.far.x, BRIDGE.far.z) + .12;
  const parts = [], L = BRIDGE.hl;
  for (let s = -L; s <= L; s += .36) parts.push(paint(new THREE.BoxGeometry(.32, .12, BRIDGE.hw * 2 + .3), rand() < .5 ? C.wood : C.woodLight, M4(s, deckY(s) - .06, 0, 0, 0, rr(-.03, .03))));
  for (const side of [-1, 1]) {
    for (let s = -L; s <= L + .01; s += L / 3) parts.push(paint(new THREE.BoxGeometry(.14, .9, .14), C.wood, M4(s, deckY(s) + .4, side * (BRIDGE.hw + .1))));
    for (let i = 0; i < 12; i++) { const s0 = -L + i * L / 6, s1 = s0 + L / 6, y0 = deckY(s0) + .8, y1 = deckY(s1) + .8;
      parts.push(paint(new THREE.BoxGeometry(Math.hypot(s1 - s0, y1 - y0) + .03, .08, .09), C.woodLight, M4((s0 + s1) / 2, (y0 + y1) / 2, side * (BRIDGE.hw + .1), 0, 0, Math.atan2(y1 - y0, s1 - s0)))); }
    for (const s of [-RH * .5, 0, RH * .5]) { const top = deckY(s), bot = BRIDGE.level - BRIDGE.depth - .3; parts.push(paint(new THREE.CylinderGeometry(.15, .17, top - bot, 6), C.wood, M4(s, (top + bot) / 2, side * (BRIDGE.hw - .2)))); }
  }
  const m = new THREE.Mesh(merge(parts), matVC); m.castShadow = m.receiveShadow = true;
  m.position.set(BRIDGE.cx, 0, BRIDGE.cz); m.rotation.y = Math.atan2(-BRIDGE.az, BRIDGE.ax); scene.add(m);
  return m;
}
