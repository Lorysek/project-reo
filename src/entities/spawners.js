// Spawn points (CONFIG.spawners, data/spawners.json): each places `count` enemies of one kind (data/enemies.csv) around a
// point, member i using the i-th row of the kind, and brings dead ones back.
// The point and its member places are found when the world is built, deterministically without drawing from `rand`: the
// free cell within `search` of `near` (relative to the village centre) that best fits the spawner's `habitat` (default
// 'edge': the forest edge; meadow, forest, deepForest, upland, rocks, ravine: see HABITAT below), members on a golden-angle spiral
// round it. Aggressive and pack animals keep CONFIG.spawning.safeDistance (+ their wander radius) from every settlement's
// edge: cells closer are never chosen (a warning if the whole search square is too close).
// Enemies are dynamic entities (saved with their records). The respawn timer of a member starts at its death and lasts its
// type's respawnTime (game time); when it is due the member comes back only while the hero is farther than
// CONFIG.spawning.minHeroDistance from the spawn point and none of its places is on screen, so enemies never pop into view
// (if the hero is near, it waits). A body still lying there is removed at that moment.
// State in gameState.spawners[id] = { slots: [{ enemy: entity id | null, respawnAt: game time | null }] } (plain JSON, saved).
import * as THREE from 'three';
import { CONFIG, enemyDef } from '../config.js';
import { VX, VZ } from '../world/constants.js';
import { forestAt, groundY, heightAt, pathMaskAt, riverDistAt, slopeAt, waterLevelAt } from '../world/worldData.js';
import { inRockTown } from '../world/layout.js';
import { uplandAt } from '../world/worldData.js';
import { getSettlements } from '../world/settlements.js';
import { cellCenter, cellOf, isFree, nearestFree } from '../nav/grid.js';
import { gameState } from '../state/gameState.js';
import { Enemy } from './Enemy.js';

// Habitat scores (lower fits better) of a free cell; forestAt = forest density 0…1, uplandAt = 0 lowland … 1 on the ridge.
const ringMin = (fn, x, z, r) => { let m = fn(x, z); for (let a = 0; a < 8; a++) m = Math.min(m, fn(x + Math.cos(a * .785) * r, z + Math.sin(a * .785) * r)); return m; };
const ringMax = (fn, x, z, r) => -ringMin((a, b) => -fn(a, b), x, z, r);
const ringMean = (fn, x, z, r) => { let s = 0; for (let a = 0; a < 8; a++) s += fn(x + Math.cos(a * .785) * r, z + Math.sin(a * .785) * r); return s / 8; };
const HABITAT = {
  edge:       (x, z) => Math.abs(forestAt(x, z) - .45),                                                 // half forest, half open
  meadow:     (x, z) => ringMin((a, b) => 1 - forestAt(a, b), x, z, 5) < .8 ? 9 : forestAt(x, z) + slopeAt(x, z) * .6 + uplandAt(x, z),   // open, flat lowland
  forest:     (x, z) => Math.abs(forestAt(x, z) - .75),
  deepForest: (x, z) => 1 - ringMin(forestAt, x, z, 6) + uplandAt(x, z) * .1,                          // forest all round
  upland:     (x, z) => (1 - uplandAt(x, z)) * 3 + Math.abs(forestAt(x, z) - .6) * .5,
  rocks:      (x, z) => inRockTown(x, z) ? 0 : 9,
  // a dark, damp hollow in deep forest: forest all round, lower than its surroundings, near water, far from any path
  ravine:     (x, z) => Math.max(ringMax(pathMaskAt, x, z, 4), ringMax(pathMaskAt, x, z, 8), pathMaskAt(x, z)) > .02 ? 9
    : (1 - ringMin(forestAt, x, z, 6)) * 2 + (heightAt(x, z) - ringMean(heightAt, x, z, 8)) * .6 + Math.min(riverDistAt(x, z), 40) / 40 * .3,
};
function habitatNear(cx, cz, search, habitat, keepOut) {   // keepOut: [{ x, z, r }] circles the point must stay out of
  const score = HABITAT[habitat] || HABITAT.edge;
  let best = null, bs = Infinity, any = null, as = Infinity;
  for (let z = cz - search; z <= cz + search; z += 1) for (let x = cx - search; x <= cx + search; x += 1) {
    if (!isFree(cellOf(x), cellOf(z)) || heightAt(x, z) < waterLevelAt(x, z) + .3) continue;
    const s = score(x, z) + Math.hypot(x - cx, z - cz) * .01;
    if (s < as) { as = s; any = { x, z }; }
    if (keepOut.some(k => Math.hypot(x - k.x, z - k.z) < k.r)) continue;
    if (s < bs) { bs = s; best = { x, z }; }
  }
  return { at: best || any || { x: cx, z: cz }, unsafe: !best && !!any };
}

// ctx = { scene, camera, entities }
export function createSpawners({ scene, camera, entities }) {
  const points = CONFIG.spawners.map(S => {
    const T = enemyDef(S.type), dangerous = !!T?.animal && T.behavior !== 'defensive';
    const keepOut = dangerous ? getSettlements().map(s => ({ x: s.x, z: s.z, r: s.radius + CONFIG.spawning.safeDistance + (S.wander || 0) })) : [];
    const { at: c, unsafe } = habitatNear(VX + S.near[0], VZ + S.near[1], S.search, S.habitat, keepOut), slots = [];
    if (unsafe) console.warn(`spawners.json: "${S.id}" (${S.type}) has no place within its search square that keeps spawning.safeDistance from a settlement`);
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
