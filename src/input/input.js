// Mouse input: right button walks (hold to steer), left button swings the axe, picking.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { angDiff } from '../utils/math.js';
import { groundY } from '../nav/ground.js';
import { findPath } from '../nav/pathfinding.js';
import { dummies } from '../world/village.js';
import { hero } from '../hero/state.js';
import { startAttack } from '../hero/combat.js';
import { marker } from '../hero/effects.js';

export function setupInput({ renderer, camera }, pickTargets) {   // installs the mouse handlers; returns the per-frame update (re-path while RMB is held)
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), mouse = { x: 0, y: 0, rmb: false, lastPick: 0 };
  function setRay(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); }
  function pickGround(x, y) { setRay(x, y); const hit = raycaster.intersectObjects(pickTargets, false)[0]; return hit ? hit.point : null; }
  function pickAttackPoint(x, y) {   // clicking a dummy aims at it (a ground ray lands behind it in iso view); else aim-assist toward a dummy in reach
    setRay(x, y); const hit = raycaster.intersectObjects(dummies.map(d => d.g), true)[0];
    if (hit) { const d = dummies.find(d => hit.object.parent === d.g || hit.object.parent?.parent === d.g); if (d) return { x: d.x, z: d.z }; }
    const p = pickGround(x, y); if (!p) return null;
    const aim = Math.atan2(p.x - hero.x, p.z - hero.z);
    for (const d of dummies) if (Math.hypot(d.x - hero.x, d.z - hero.z) < CONFIG.hero.attackRange + .6 && Math.abs(angDiff(aim, Math.atan2(d.x - hero.x, d.z - hero.z))) < .8) return { x: d.x, z: d.z };
    return p;
  }
  function walkTo(p, showMarker) {
    const path = findPath(hero.x, hero.z, p.x, p.z); if (!path || !path.length) return;
    hero.path = path;
    if (showMarker) { const end = path[path.length - 1]; marker.position.set(end.x, groundY(end.x, end.z) + .06, end.z); marker.material.opacity = 1; marker.scale.setScalar(1); }
  }
  const cv = renderer.domElement;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => { mouse.x = e.clientX; mouse.y = e.clientY;
    if (e.button === 2) { mouse.rmb = true; const p = pickGround(e.clientX, e.clientY); if (p) walkTo(p, true); mouse.lastPick = performance.now(); }
    if (e.button === 0) startAttack(pickAttackPoint(e.clientX, e.clientY)); });
  addEventListener('pointerup', e => { if (e.button === 2) mouse.rmb = false; });
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  addEventListener('blur', () => mouse.rmb = false);
  return function updateInput() {
    if (!mouse.rmb || performance.now() - mouse.lastPick < CONFIG.hero.repathInterval * 1000) return;
    mouse.lastPick = performance.now(); const p = pickGround(mouse.x, mouse.y); if (p) walkTo(p, false);
  };
}
