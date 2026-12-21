// Mouse input. Right button: walk (hold to steer), unchanged. Left button: click a fighter or dummy to make it the
// combat target (another one switches it); click the ground to clear the target, or, with no target, to swing freely
// toward the cursor (also while walking). Left click on a loot bag opens it (or walks to it first).
// Right click on a friendly NPC talks to it (trade with a merchant: opts.onTalk, which walks there first if needed); a left
// click on one does nothing (friendly NPCs cannot be targeted or attacked). Right click on a fire pit opens it for cooking
// (opts.onFire, walking there first if needed). In debug mode, Shift + right button teleports the hero.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { groundY } from '../world/worldData.js';
import { findPath } from '../nav/pathfinding.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';
import { entityOfObject } from '../entities/Entity.js';
import { requestFreeSwing } from '../combat/swing.js';
import { marker } from '../hero/effects.js';

const PICK_PX = 30, BAG_PX = 22;   // a click this close (screen pixels) to a fighter's chest / a loot bag still picks it

// ctx = { renderer, camera, entities }; opts = { canTeleport(): bool, onTeleport(x, z), isPaused(): bool, onLoot(bag), onTalk(npc), onWalk(),
// firePits: [{ x, y, z, group }], onFire(pit) }
export function setupInput({ renderer, camera, entities }, pickTargets, opts = {}) {   // installs the mouse handlers; returns the per-frame update (re-path while RMB is held)
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), mouse = { x: 0, y: 0, rmb: false, lastPick: 0 }, _v = new THREE.Vector3();
  const hero = () => entities.player;
  const targets = () => entities.all().filter(e => e.hittable && e.alive && e.mesh && e !== hero());
  function setRay(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); raycaster.setFromCamera(ndc, camera); }
  function pickGround(x, y) { setRay(x, y); const hit = raycaster.intersectObjects(pickTargets, false)[0]; return hit ? hit.point : null; }
  const nearestOnScreen = (list, x, y, lift, px) => {
    let best = null, bd = px;
    for (const o of list) { _v.set(o.x, o.y + lift, o.z).project(camera);
      const d = Math.hypot((_v.x + 1) / 2 * innerWidth - x, (1 - _v.y) / 2 * innerHeight - y); if (d < bd) { bd = d; best = o; } }
    return { e: best, d: bd };
  };
  // A loot bag under the cursor or within BAG_PX wins; else the fighter / dummy mesh under the cursor, else the nearest chest within PICK_PX.
  // (Bags lie next to fighters during a fight and are small, so they get the first pick.)
  function pickEntity(x, y) {
    const list = targets(), bags = entities.byType('loot'); setRay(x, y);
    const bagHit = raycaster.intersectObjects(bags.map(e => e.mesh), true)[0];
    if (bagHit) return entityOfObject(bagHit.object);
    const b = nearestOnScreen(bags, x, y, .25, BAG_PX); if (b.e) return b.e;
    const hit = raycaster.intersectObjects(list.map(e => e.mesh), true)[0], e = hit && entityOfObject(hit.object);
    return e || nearestOnScreen(list, x, y, 1.1, PICK_PX).e;
  }
  // A friendly NPC under the cursor (its body or the pouch above it), or the nearest one within CONFIG.npc.pickPx of its chest.
  function pickNpc(x, y) {
    const list = entities.byType('npc').filter(n => n.alive && n.mesh); if (!list.length) return null; setRay(x, y);
    const hit = raycaster.intersectObjects(list.flatMap(n => n.pouch ? [n.mesh, n.pouch] : [n.mesh]), true)[0];
    return (hit && entityOfObject(hit.object)) || nearestOnScreen(list, x, y, 1.1, CONFIG.npc.pickPx).e;
  }
  // A fire pit under the cursor, or the nearest one within PICK_PX of its centre (half a unit up).
  function pickFire(x, y) {
    const list = opts.firePits || []; if (!list.length) return null; setRay(x, y);
    const hit = raycaster.intersectObjects(list.map(p => p.group), true).find(h => h.object.isMesh);
    if (hit) { let o = hit.object; while (o && !o.userData.firePit) o = o.parent; const p = o && list.find(q => q.group === o); if (p) return p; }
    return nearestOnScreen(list, x, y, .5, PICK_PX).e;
  }
  function walkTo(p, showMarker) {
    const h = hero(); if (h.mounting) return false;   // no walking while climbing on or off an animal
    const path = findPath(h.x, h.z, p.x, p.z, h.riding?.def.clearance || 0); if (!path || !path.length) return false;   // mounted: only where the animal fits
    h.path = path;
    if (showMarker) { const end = path[path.length - 1]; marker.position.set(end.x, groundY(end.x, end.z) + .06, end.z); marker.material.opacity = 1; marker.scale.setScalar(1); }
    return true;
  }
  function teleport(p) {   // to the picked point, or the nearest free cell if it is blocked
    const s = nearestFree(cellOf(p.x), cellOf(p.z), 12); if (!s) return;
    const free = s[0] === cellOf(p.x) && s[1] === cellOf(p.z), x = free ? p.x : cellCenter(s[0]), z = free ? p.z : cellCenter(s[1]);
    opts.onTeleport?.(x, z);
  }
  function leftClick(x, y) {
    const h = hero(); if (!h.alive) return;
    const e = pickEntity(x, y);
    if (e?.type === 'loot') { opts.onLoot?.(e); return; }                // open a loot bag (walking to it if needed)
    if (e) { h.setTarget(e); return; }                                   // select / switch target
    if (pickNpc(x, y)) return;                                            // a friendly NPC: never a target, no swing at it
    opts.onWalk?.();
    if (h.target) { h.setTarget(null); return; }                          // ground click clears the target
    const p = pickGround(x, y); if (p) requestFreeSwing(h, Math.atan2(p.x - h.x, p.z - h.z));   // free swing toward the cursor
  }
  const cv = renderer.domElement;
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => { mouse.x = e.clientX; mouse.y = e.clientY;
    if (opts.isPaused?.()) return;
    if (e.button === 2 && e.shiftKey && opts.canTeleport?.()) { const p = pickGround(e.clientX, e.clientY); if (p) teleport(p); return; }
    if (e.button === 2 && hero().alive) { const n = pickNpc(e.clientX, e.clientY); if (n) { opts.onTalk?.(n); return; } }
    if (e.button === 2 && hero().alive) { const f = pickFire(e.clientX, e.clientY); if (f) { opts.onFire?.(f); return; } }
    if (e.button === 2) { mouse.rmb = true; if (!hero().alive) return; opts.onWalk?.(); const p = pickGround(e.clientX, e.clientY); if (p) walkTo(p, true); mouse.lastPick = performance.now(); }
    if (e.button === 0) leftClick(e.clientX, e.clientY); });
  addEventListener('pointerup', e => { if (e.button === 2) mouse.rmb = false; });
  addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
  addEventListener('blur', () => mouse.rmb = false);
  const updateInput = function updateInput() {
    if (!mouse.rmb || opts.isPaused?.() || !hero().alive || performance.now() - mouse.lastPick < CONFIG.hero.repathInterval * 1000) return;
    mouse.lastPick = performance.now(); const p = pickGround(mouse.x, mouse.y); if (p) walkTo(p, false);
  };
  updateInput.walkTo = walkTo;   // used to walk up to a loot bag or an NPC
  return updateInput;
}
