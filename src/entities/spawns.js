// Places the enemy groups from CONFIG.encounters when the world is built. Deterministic without drawing from `rand`:
// each group gathers around the most forest-edge-like free cell near its `near` point (relative to the village centre).
import { CONFIG } from '../config.js';
import { VX, VZ } from '../world/constants.js';
import { forestAt } from '../world/heightmap.js';
import { cellCenter, cellOf, isFree, nearestFree } from '../nav/grid.js';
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

export function spawnEncounters(scene, entities) {
  CONFIG.encounters.forEach((E, gi) => {
    const c = forestEdgeNear(VX + E.near[0], VZ + E.near[1], E.search);
    for (let i = 0; i < E.count; i++) {
      const a = i * 2.39996, r = E.spread * Math.sqrt(i + .5);   // golden-angle spiral
      const s = nearestFree(cellOf(c.x + Math.cos(a) * r), cellOf(c.z + Math.sin(a) * r), 6); if (!s) continue;
      const x = cellCenter(s[0]), z = cellCenter(s[1]);
      const e = new Enemy(scene, `${E.type}-${gi}-${i}`, { x, z, rot: a, enemyType: E.type, member: i });   // member i wears loadout i
      e.setSpawn(); entities.add(e);
    }
  });
}
