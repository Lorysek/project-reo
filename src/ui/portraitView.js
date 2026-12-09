// The portrait viewport: the high-detail hero (hero/portrait.js) in a small studio scene, drawn into the item renderer's
// canvas (one extra WebGL context for icons, the character window and the creation dialog). Warm key light with soft
// shadows, cool fill, rim light, a code-generated room environment for reflections, ACES tone mapping, sRGB output,
// antialiasing and a higher pixel ratio for this small viewport only. The background is the container's CSS parchment
// gradient (the canvas is transparent); a soft contact shadow and the key light's shadow sit under the feet.
// Controls: drag to turn, wheel to zoom between full body and upper body, double-click to reset. It renders only when
// asked (while the character window or the creation dialog is open).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG } from '../config.js';
import { contactShadowTexture } from '../hero/textures.js';

export function createPortraitView({ renderer, canvas }, model) {
  const P = CONFIG.portrait, L = P.light, scene = new THREE.Scene();
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = L.exposure; renderer.outputColorSpace = THREE.SRGBColorSpace;
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; pm.dispose();
  scene.environmentIntensity = L.env;

  const key = new THREE.DirectionalLight(L.key[0], L.key[1]); key.position.set(2.2, 3.4, 2.8); key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -1.1, right: 1.1, top: 2.1, bottom: -.2, near: .5, far: 9 });
  key.shadow.mapSize.set(P.shadowSize, P.shadowSize); key.shadow.bias = -.0004; key.shadow.normalBias = .015; key.shadow.radius = 5;
  const fill = new THREE.DirectionalLight(L.fill[0], L.fill[1]); fill.position.set(-2.8, 1.4, 1.8);
  const rim = new THREE.DirectionalLight(L.rim[0], L.rim[1]); rim.position.set(-1.2, 2.6, -3.2);
  scene.add(key, key.target, fill, rim, new THREE.HemisphereLight('#FFF4E2', '#7A6248', L.ambient));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.ShadowMaterial({ opacity: .22 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(.9, .7), new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, toneMapped: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.set(0, .002, .02);
  scene.add(ground, contact, model.root);

  const cam = new THREE.PerspectiveCamera(P.fov, 1, .05, 30);
  let yaw = P.yaw, zoom = 0, spin = false, drag = null, w = 1, h = 1;
  const reset = () => { yaw = P.yaw; zoom = 0; };
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw }; canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener('pointermove', e => { if (drag) yaw = drag.yaw + (e.clientX - drag.x) * .012; });
  const end = () => { drag = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); zoom = Math.min(1, Math.max(0, zoom - e.deltaY * P.zoomSpeed)); }, { passive: false });
  canvas.addEventListener('dblclick', e => { e.stopPropagation(); reset(); });

  function setSize(cw, ch) {
    w = Math.max(1, cw); h = Math.max(1, ch);
    renderer.setPixelRatio(Math.min(P.pixelRatio, Math.sqrt(P.maxPixels / (w * h)))); renderer.setSize(w, h, false);
    cam.aspect = w / h; cam.updateProjectionMatrix();
  }
  return {
    // put the canvas into a container (the character window's preview or the creation dialog) and size it to it
    mount(container, opts = {}) {
      if (canvas.parentElement !== container) container.appendChild(canvas);
      canvas.className = 'preview-canvas'; spin = !!opts.spin; if (opts.reset !== false) reset();
      const r = container.getBoundingClientRect(); setSize(Math.round(r.width), Math.round(r.height));
    },
    setSize,
    setHero: (hero, eq) => model.setHero(hero, eq),
    setEquipment: eq => model.setEquipment(eq),
    reset,
    render(dt, t) {
      if (spin && !drag) yaw += dt * P.spin;
      model.root.rotation.y = yaw; model.animate(t);
      const z = zoom * zoom * (3 - 2 * zoom), ty = P.full.y + (P.upper.y - P.full.y) * z, d = P.full.dist + (P.upper.dist - P.full.dist) * z;
      cam.position.set(0, ty + .1 + d * .04, d); cam.lookAt(0, ty, 0);
      renderer.render(scene, cam);
    },
  };
}
