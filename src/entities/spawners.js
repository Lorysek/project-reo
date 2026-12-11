// Spawn points (CONFIG.spawners, data/spawners.json): each places `count` enemies of one kind (data/enemies.csv) around a
// point, member i using the i-th row of the kind, and brings dead ones back.
// The point and its member places are found when the world is built, deterministically without drawing from `rand`: the
// most forest-edge-like free cell near `near` (relative to the village centre), members on a golden-angle spiral round it.
// Enemies are dynamic entities (saved with their records). The respawn timer of a member starts at its death and lasts its
// type's respawnTime (game time); when it is due the member comes back only while the hero is farther than
// CONFIG.spawning.minHeroDistance from the spawn point and none of its places is on screen, so enemies never pop into view
// (if the hero is near, it waits). A body still lying there is removed at that moment.
// State in gameState.spawners[id] = { slots: [{ enemy: entity id | null, respawnAt: game time | null }] } (plain JSON, saved).
import * as THREE from 'three';
import { CONFIG, enemyDef } from '../config.js';
import { VX, VZ } from '../world/constants.js';
import { forestAt } from '../world/heightmap.js';
import { cellCenter, cellOf, isFree, nearestFree } from '../nav/grid.js';
import { groundY } from '../nav/ground.js';
import { gameState } from '../state/gameState.js';
import { Enemy } from './Enemy.js';

function forestEdgeNear(cx, cz, search) {   // free cell with forest density closest to 0.45 (half forest, half open), preferring the centre
  let best = null, bs = Infinity;
  for (let z = cz - search; z <= cz + search; z += 1) for (let x = cx - search; x <= cx + search; x += 1) {
    if (!isFree(cellOf(x), cellOf(z))) continue;
    const s = Math.abs(forestAt(x, z) - .45) + Math.hypot(x - cx, z - cz) * .01;
    if (s < bs) { bs = s; best = { x, z }; }
  }
  return best || { x: cx, z: cz };
}

// ctx = { scene, camera, entities }
export function createSpawners({ scene, camera, entities }) {
  const points = CONFIG.spawners.map(S => {
    const c = forestEdgeNear(VX + S.near[0], VZ + S.near[1], S.search), slots = [];
    for (let i = 0; i < S.count; i++) {
      const a = i * 2.39996, r = S.spread * Math.sqrt(i + .5);   // golden-angle spiral
      const s = nearestFree(cellOf(c.x + Math.cos(a) * r), cellOf(c.z + Math.sin(a) * r), 6);
      slots.push(s ? { x: cellCenter(s[0]), z: cellCenter(s[1]), rot: a } : { x: c.x, z: c.z, rot: a });
    }
    return { def: S, x: c.x, z: c.z, slots };
  });

  // this spawner's saved state (created empty for a new game or an older save: then every member spawns at once)
  function stateOf(P) {
    const all = gameState.spawners ||= {};
    let st = all[P.def.id], fresh = false;
    if (!st || !Array.isArray(st.slots)) { st = all[P.def.id] = { slots: [] }; fresh = true; }
    while (st.slots.length < P.slots.length) st.slots.push({ enemy: null, respawnAt: fresh ? null : gameState.time });
    st.slots.length = P.slots.length;
    return { st, fresh };
  }

  function spawn(P, i, slot) {
    const S = P.def, at = P.slots[i];
    const e = new Enemy(scene, entities.newId(S.id), { x: at.x, z: at.z, rot: at.rot, enemyType: S.type, member: i, wander: S.wander, spawner: S.id, slot: i });
    e.dynamic = true; entities.add(e);
    slot.enemy = e.id; slot.respawnAt = null;
    return e;
  }

  // On screen: any member place (at chest height) inside the view, with a margin.
  const _v = new THREE.Vector3();
  function onScreen(P) {
    const m = 1 + CONFIG.spawning.screenMargin;
    for (const p of [P, ...P.slots]) {
      _v.set(p.x, groundY(p.x, p.z) + 1, p.z).project(camera);
      if (Math.abs(_v.x) <= m && Math.abs(_v.y) <= m && _v.z < 1) return true;
    }
    return false;
  }
  function canRespawn(P) {
    const h = entities.player;
    return !h || (Math.hypot(h.x - P.x, h.z - P.z) > CONFIG.spawning.minHeroDistance && !onScreen(P));
  }

  // After the boot, a load or a new game: a fresh spawner fills every place at once; otherwise members whose entity is
  // missing get a timer due now (it still waits for the hero to be away), dead ones keep the timer from their death.
  function sync() {
    for (const P of points) {
      const { st, fresh } = stateOf(P);
      st.slots.forEach((slot, i) => {
        const e = slot.enemy && entities.get(slot.enemy);
        if (e && e.alive) { slot.respawnAt = null; return; }
        if (fresh && !e) { spawn(P, i, slot); return; }
        if (slot.respawnAt == null) slot.respawnAt = e ? (e.state.diedAt ?? gameState.time) + respawnTime(P, i) : gameState.time;
      });
    }
  }
  const respawnTime = (P, i) => enemyDef(P.def.type, i)?.respawnTime ?? 60;

  // Per frame while the game runs: start timers at deaths, respawn members that are due when nobody can see it happen.
  function update() {
    for (const P of points) {
      const { st } = stateOf(P);
      st.slots.forEach((slot, i) => {
        const e = slot.enemy && entities.get(slot.enemy);
        if (e && e.alive) return;
        if (slot.respawnAt == null) slot.respawnAt = e ? (e.state.diedAt ?? gameState.time) + respawnTime(P, i) : gameState.time;
        if (gameState.time < slot.respawnAt || !canRespawn(P)) return;
        if (e) entities.remove(e);   // the old body, if it is still lying there (out of sight)
        spawn(P, i, slot);
      });
    }
  }

  return { points, sync, update };
}
