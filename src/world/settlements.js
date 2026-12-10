// Settlement markers: villages and towns from CONFIG.settlements (plain data: id, name, type 'village' | 'town', center,
// radius, respawnPoint, positions relative to the village centre). A new settlement needs only a new data entry.
// Used for the place name shown on entering one (ui/placeName.js) and for the hero's wake-up point after death.
// Resolved on first use, after the walk grid exists (the respawn point snaps to the nearest free cell); no `rand`.
import { CONFIG } from '../config.js';
import { VX, VZ } from './constants.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';

let list = null;

// → [{ id, name, type, x, z, radius, respawn: { x, z } }] in world coordinates
export function getSettlements() {
  if (list) return list;
  list = CONFIG.settlements.map(S => {
    const rx = VX + S.respawnPoint[0], rz = VZ + S.respawnPoint[1], c = nearestFree(cellOf(rx), cellOf(rz), 12);
    return { id: S.id, name: S.name, type: S.type, x: VX + S.center[0], z: VZ + S.center[1], radius: S.radius,
             respawn: c ? { x: cellCenter(c[0]), z: cellCenter(c[1]) } : { x: rx, z: rz } };
  });
  return list;
}

const dist = (s, x, z) => Math.hypot(s.x - x, s.z - z);

// The settlement whose centre is nearest to (x, z) (the hero wakes there after death).
export function nearestSettlement(x, z) {
  let best = null, bd = Infinity;
  for (const s of getSettlements()) { const d = dist(s, x, z); if (d < bd) { bd = d; best = s; } }
  return best;
}

// The settlement whose radius contains (x, z) (the nearest one if several overlap), or null.
export function settlementAt(x, z) {
  let best = null, bd = Infinity;
  for (const s of getSettlements()) { const d = dist(s, x, z); if (d <= s.radius && d < bd) { bd = d; best = s; } }
  return best;
}
