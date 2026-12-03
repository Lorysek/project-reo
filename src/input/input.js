// Mouse input: right button walks (hold to steer), left button swings the axe, picking.
// In debug mode, Shift + right button teleports the hero.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { angDiff } from '../utils/math.js';
import { groundY } from '../nav/ground.js';
import { findPath } from '../nav/pathfinding.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';
import { entityOfObject } from '../entities/Entity.js';
import { startAttack } from '../hero/combat.js';
import { marker } from '../hero/effects.js';

// ctx = { renderer, camera, entities }; opts = { canTeleport(): bool, onTeleport(x, z), isPaused(): bool }
export function setupInput({ renderer, camera, entities }, pickTargets, opts = {}) {   // installs the mouse handlers; returns the per-frame update (re-path while RMB is held)
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), mouse = { x: 0, y: 0, rmb: false, lastPick: 0 };
  const hero = () => entities.player;
  const targets = () => entities.all().filter(e => e.hittable && e.alive && e.mesh);
  function setRay(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); }
  function pickGround(x, y) { setRay(x, y); const hit = raycaster.intersectObjects(pickTargets, false)[0]; return hit ? hit.point : null; }
  function pickAttackPoint(x, y) {   // clicking a hittable entity aims at it (a ground ray lands behind it in iso view); else aim-assist toward one in reach
    const h = hero(), list = targets();
    setRay(x, y); const hit = raycaster.intersectObjects(list.map(e => e.mesh), true)[0];
    if (hit) { const e = entityOfObject(hit.object); if (e) return { x: e.x, z: e.z }; }
    const p = pickGround(x, y); if (!p) return null;
    const aim = Math.atan2(p.x - h.x, p.z - h.z);
    for (const e of list) if (Math.hypot(e.x - h.x, e.z - h.z) < CONFIG.hero.attackRange + .6 && Math.abs(angDiff(aim, Math.atan2(e.x - h.x, e.z - h.z))) < .8) return { x: e.x, z: e.z };
    return p;
  }
  function walkTo(p, showMarker) {
    const h = hero(), path = findPath(h.x, h.z, p.x, p.z); if (!path || !path.length) return;
    h.path = path;
    if (showMarker) { const end = path[path.length - 1]; marker.position.set(end.x, groundY(end.x, end.z) + .06, end.z); marker.material.opacity = 1; marker.scale.setScalar(1); }
  }
  function teleport(p) {   // to the picked point, or the nearest free cell if it is blocked
    const s = nearestFree(cellOf(p.x), cellOf(p.z), 12); if (!s) return;
    const free = s[0] === cellOf(p.x) && s[1] === cellOf(p.z), x = free ? p.x : cellCenter(s[0]), z = free ? p.z : cellCenter(s[1]);
    opts.onTeleport?.(x, z);
  }
  const cv = renderer.domElement;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => { mouse.x = e.clientX; mouse.y = e.clientY;
    if (opts.isPaused?.()) return;
    if (e.button === 2 && e.shiftKey && opts.canTeleport?.()) { const p = pickGround(e.clientX, e.clientY); if (p) teleport(p); return; }
    if (e.button === 2) { mouse.rmb = true; const p = pickGround(e.clientX, e.clientY); if (p) walkTo(p, true); mouse.lastPick = performance.now(); }
    if (e.button === 0) startAttack(hero(), pickAttackPoint(e.clientX, e.clientY)); });
  addEventListener('pointerup', e => { if (e.button === 2) mouse.rmb = false; });
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  addEventListener('blur', () => mouse.rmb = false);
  return function updateInput() {
    if (!mouse.rmb || opts.isPaused?.() || performance.now() - mouse.lastPick < CONFIG.hero.repathInterval * 1000) return;
    mouse.lastPick = performance.now(); const p = pickGround(mouse.x, mouse.y); if (p) walkTo(p, false);
  };
}
