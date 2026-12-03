// True-isometric orthographic camera: follow, zoom, resize.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp, lerp } from '../utils/math.js';
import { C, HALF } from '../world/constants.js';

export const ISO_DIR = new THREE.Vector3(1, 1, 1).normalize();          // 45° around Y, 35.264° down

export function createCameraRig(renderer, scene) {   // → { camera, target, zoomTarget }; also sets the fog and the resize / wheel handlers
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 1000);
  const rig = { camera, target: new THREE.Vector3(), zoomTarget: CONFIG.view.zoom };
  camera.zoom = CONFIG.view.zoom;
  scene.fog = new THREE.Fog(C.skyBottom, CONFIG.view.distance + CONFIG.fog.near, CONFIG.view.distance + CONFIG.fog.far);
  const onResize = () => { const a = innerWidth / innerHeight, h = CONFIG.view.height;
    Object.assign(camera, { left: -h * a / 2, right: h * a / 2, top: h / 2, bottom: -h / 2 }); camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); };
  addEventListener('resize', onResize); onResize();
  renderer.domElement.addEventListener('wheel', e => { e.preventDefault(); rig.zoomTarget = clamp(rig.zoomTarget * (e.deltaY > 0 ? .9 : 1.1), CONFIG.view.zoomMin, CONFIG.view.zoomMax); }, { passive: false });
  return rig;
}

export function updateCamera(rig, dt, focus, snap = false) {
  const { camera, target: camTarget } = rig;
  const V = CONFIG.view, k = snap ? 1 : 1 - Math.exp(-dt * V.followSharpness), ky = snap ? 1 : 1 - Math.exp(-dt * V.heightSharpness);
  camTarget.x = lerp(camTarget.x, focus.x, k); camTarget.z = lerp(camTarget.z, focus.z, k); camTarget.y = lerp(camTarget.y, focus.y, ky);   // height follows more softly
  camTarget.x = clamp(camTarget.x, -HALF + 8, HALF - 8); camTarget.z = clamp(camTarget.z, -HALF + 8, HALF - 8);
  camera.position.copy(camTarget).addScaledVector(ISO_DIR, V.distance); camera.lookAt(camTarget);
  if (Math.abs(camera.zoom - rig.zoomTarget) > 1e-4) { camera.zoom = lerp(camera.zoom, rig.zoomTarget, snap ? 1 : 1 - Math.exp(-dt * 10)); camera.updateProjectionMatrix(); }
}
