// Sun (shadow-casting) and hemisphere light; shadow frustum follows the hero.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { C } from './constants.js';

export const SUN_DIR = (() => {   // unit vector towards the sun (also used to shade rocks and to project cloud shadows)
  const el = CONFIG.light.elevationDeg * Math.PI / 180, az = CONFIG.light.azimuthDeg * Math.PI / 180;
  return new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
})();

export function setupLighting(scene) {   // → the shadow-casting sun
  scene.add(new THREE.HemisphereLight(C.skyBottom, C.hemiGround, CONFIG.light.hemiIntensity));
  const sun = new THREE.DirectionalLight(C.sun, CONFIG.light.sunIntensity); sun.castShadow = true;
  const s = CONFIG.light.shadowSize; sun.shadow.mapSize.set(CONFIG.light.shadowMapSize, CONFIG.light.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 180 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  return sun;
}

export function updateShadowCamera(sun, focus) {   // shadow frustum follows the hero (texel-snapped against shimmer)
  const texel = 2 * CONFIG.light.shadowSize / CONFIG.light.shadowMapSize, x = Math.round(focus.x / texel) * texel, z = Math.round(focus.z / texel) * texel;
  sun.target.position.set(x, focus.y, z); sun.position.set(x + SUN_DIR.x * 80, focus.y + SUN_DIR.y * 80, z + SUN_DIR.z * 80);
}
