// Item icons and the hero preview of the character window, drawn by one small offscreen WebGL renderer.
// At startup every item's low-poly model is rendered into the offscreen canvas and kept as a data URL (no image files);
// afterwards the same canvas becomes the preview viewport: a separate small scene with its own copy of the hero model.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { ITEMS } from './items.js';
import { ITEM_MODELS, makePartFn } from './models.js';
import { animateCharacter, buildCharacterModel, setEquipmentModel } from '../hero/model.js';

function lightRig(scene) {
  scene.add(new THREE.HemisphereLight('#FFF6E8', '#6A5A48', 1.7));
  const sun = new THREE.DirectionalLight('#FFE4BC', 2.4); sun.position.set(2.5, 4, 5); scene.add(sun);
}

// The model of one item posed for its icon: weapons diagonal (tip up-right), armour in a three-quarter view.
function iconModel(item, p) {
  const m = ITEM_MODELS[item.model] || ITEM_MODELS.none, outer = new THREE.Group(), g = new THREE.Group(); outer.add(g);
  if (m.kind === 'hand') { m.build(p, g); g.rotation.set(.25, Math.PI / 2, 0); outer.rotation.z = Math.PI * .75; }
  else if (m.kind === 'shield') { m.build(p, g); g.rotation.set(.2, -Math.PI / 2 + .45, 0); }
  else if (m.kind === 'head') { m.build(p, g); g.rotation.set(.3, .6, 0); }
  else if (m.kind === 'chest') {
    const armR = new THREE.Group(), armL = new THREE.Group(); armR.position.set(-.29, .6, 0); armL.position.set(.29, .6, 0);
    armR.rotation.z = -.18; armL.rotation.z = .18; g.add(armR, armL); m.build(p, { torso: g, armR, armL }); g.rotation.set(.18, .5, 0);
  }
  else if (m.kind === 'leg') { for (const s of [-1, 1]) { const l = new THREE.Group(); l.position.x = .13 * s; g.add(l); m.build(p, l); } g.rotation.set(.2, .45, 0); }
  else { m.build(p, g); g.rotation.set(.55, .5, 0); }
  return outer;
}

function disposeTree(o) { o.traverse(c => c.geometry?.dispose()); }

export function createItemRenderer() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor(0x000000, 0);
  const iconScene = new THREE.Scene(); lightRig(iconScene);
  const cam = new THREE.PerspectiveCamera(28, 1, .01, 50), box = new THREE.Box3(), sphere = new THREE.Sphere();
  const { p } = makePartFn();

  // id → data URL, rendered once at startup
  const icons = {}, S = CONFIG.inventory.iconSize;
  renderer.setSize(S, S, false);
  for (const [id, item] of Object.entries(ITEMS)) {
    const o = iconModel(item, p); iconScene.add(o); o.updateMatrixWorld(true);
    box.setFromObject(o).getBoundingSphere(sphere); o.position.sub(sphere.center);
    cam.position.set(0, 0, sphere.radius / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2)) * 1.02); cam.lookAt(0, 0, 0);
    renderer.render(iconScene, cam); icons[id] = canvas.toDataURL('image/png');
    iconScene.remove(o); disposeTree(o);
  }

  /* ---------- the hero preview: same canvas, its own scene and hero model; rotates slowly, drag to turn ---------- */
  const scene = new THREE.Scene(); lightRig(scene);
  const pcam = new THREE.PerspectiveCamera(26, 1, .1, 50); pcam.position.set(0, 1.25, 5.2); pcam.lookAt(0, .92, 0);
  const parts = buildCharacterModel(scene, { ...CONFIG.player.look, silhouette: false });
  const puppet = { parts, speed: 0, phase: 0, alive: true, rot: 0, aimYaw: 0, blockT: 0, combat: { phase: 'idle', weapon: null } };
  let yaw = .5, drag = null;
  function attach(container) {
    container.appendChild(canvas); canvas.className = 'preview-canvas';
    canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, yaw }; canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
    canvas.addEventListener('pointermove', e => { if (drag) yaw = drag.yaw + (e.clientX - drag.x) * .012; });
    const end = () => { drag = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }
  function setSize(w, h) { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); pcam.aspect = w / h; pcam.updateProjectionMatrix(); }
  function setEquipment(eq) { setEquipmentModel(parts, eq); puppet.combat.weapon = eq.weapon?.id ?? null; }
  function render(dt, t) {
    if (!drag) yaw += dt * CONFIG.inventory.previewSpin;
    parts.root.rotation.y = yaw; animateCharacter(puppet, dt, t, null);
    renderer.render(scene, pcam);
  }
  return { icons, attach, setSize, setEquipment, render };
}
