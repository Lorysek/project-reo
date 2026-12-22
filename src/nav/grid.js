// Walkability grid of the running game: the blocked / occupied cells of the world (WORLD.nav, worldgen/nav.js: the same code the baker runs), the
// lookups on them, and the room a riding animal needs. What stands in the way is marked by the plans, not by the meshes: sites/marks.js.
import { CONFIG } from '../config.js';
import { HALF, W } from '../world/constants.js';
import { BAKED, WORLD } from '../world/landform.js';
import { clearance } from '../worldgen/nav.js';
import { maxWalk } from '../worldgen/params.js';
import { mountRoom, walkMarks, walkRules } from '../worldgen/pipeline.js';

/* =====================================================================
   WALKABILITY GRID (water, slopes > 35°, objects) & hero pathfinding
   ===================================================================== */
export const NAV = WORLD.nav;
export const GN = Math.round(W.size / W.gridCell), GC = W.size / GN;
export const { blocked, occupied, inGrid, isFree, forCircle, markBlocked, markOccupied, markRect, canPlace } = NAV;
export const cellOf = v => Math.floor((v + HALF) / GC), cellCenter = i => -HALF + (i + .5) * GC;

export const MAX_WALK = maxWalk(CONFIG);
// the border, all water (the fords and a town's moat included), slopes > ~35°; the sites' own rules (ramparts, walls, ditches blocked, gates and moat
// bridges free), shallow fords, the bridges' decks; then the big ford stones, the hitching post, the layer set's barriers
export function finalizeGrid() { if (!BAKED) { walkRules(WORLD); walkMarks(WORLD); } }
export function nearestFree(i, j, maxR = 12, free = isFree) { if (free(i, j)) return [i, j];
  for (let r = 1; r <= maxR; r++) { let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(i + di, j + dj)) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; } }
    if (best) return best; }
  return null; }

/* ---------- room for a riding animal (worldgen/nav.js clearance) ----------
   The gate passages (and their approaches), the bridges, the fords and the footpaths always count as roomy, so the ways in and out of the
   settlements and the crossings stay open. Computed lazily: any change to the blocked cells marks it stale. */
let room = null;
// free for an animal of clearance clr (units)
export function mountFree(i, j, clr) {
  if (!isFree(i, j)) return false;
  if (NAV.dirty || !room) { NAV.dirty = false; if (!BAKED) mountRoom(WORLD); room = clearance(NAV, WORLD.roomy); }
  return room(i, j, clr);
}
