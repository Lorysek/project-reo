// A stone bridge over a river (every crossing of type stoneBridge; world/layout.js BRIDGES): the centre of a town on both banks. Its
// roadway's height comes from stoneDeck.js, for the builder and the walkable ground alike.
import * as THREE from 'three';
import { LAY } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt } from '../../world/worldData.js';
import { stoneBridgeGeometry } from './stoneBridgeGeo.js';
import { stoneRise } from './stoneDeck.js';

export function buildStoneBridge(scene, B) {
  const K = LAY.stoneBridge; B.hNear = B.yNear ?? heightAt(B.near.x, B.near.z) + .1; B.hFar = heightAt(B.far.x, B.far.z) + .1; B.rise = stoneRise(B, B.level, K);
  const m = new THREE.Mesh(stoneBridgeGeometry({ ...B, water: B.span ?? B.hl - K.reach }, K), matVC); m.castShadow = m.receiveShadow = true;
  m.position.set(B.cx, 0, B.cz); m.rotation.y = Math.atan2(-B.az, B.ax); scene.add(m);
  return m;
}
