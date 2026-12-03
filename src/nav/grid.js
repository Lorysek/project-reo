// Walkability grid (water, slopes, objects): blocked / occupied cells.
import { CONFIG } from '../config.js';
import { HALF, LAY, W, WL } from '../world/constants.js';
import { FORD, RING, ringInfo, toLocal } from '../world/layout.js';
import { heightAt, slopeAt } from '../world/heightmap.js';
import { inFordZone, onBridge } from './ground.js';

/* =====================================================================
   WALKABILITY GRID (water, slopes > 35°, objects) & hero pathfinding
   ===================================================================== */
export const GN = Math.round(W.size / W.gridCell), GC = W.size / GN;
export const blocked = new Uint8Array(GN * GN), occupied = new Uint8Array(GN * GN);
export const cellOf = v => Math.floor((v + HALF) / GC), cellCenter = i => -HALF + (i + .5) * GC;
export const inGrid = (i, j) => i >= 0 && j >= 0 && i < GN && j < GN;
export const isFree = (i, j) => inGrid(i, j) && !blocked[j * GN + i];
export function forCircle(x, z, r, fn) { const i0 = cellOf(x - r), i1 = cellOf(x + r), j0 = cellOf(z - r), j1 = cellOf(z + r);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inGrid(i, j) && Math.hypot(cellCenter(i) - x, cellCenter(j) - z) <= r) fn(j * GN + i);
  const ic = cellOf(x), jc = cellOf(z); if (inGrid(ic, jc)) fn(jc * GN + ic); }
export const markBlocked = (x, z, r) => forCircle(x, z, r, k => blocked[k] = 1);
export const markOccupied = (x, z, r) => forCircle(x, z, r, k => occupied[k] = 1);
export function canPlace(x, z, r) { let ok = true; forCircle(x, z, r, k => { if (occupied[k]) ok = false; }); return ok; }
export function markRect(cx, cz, hw, hd, rot, pad = .25) {
  forCircle(cx, cz, Math.hypot(hw, hd) + pad, k => { const [lx, lz] = toLocal(cellCenter(k % GN), cellCenter(Math.floor(k / GN)), cx, cz, rot);
    if (Math.abs(lx) <= hw + pad && Math.abs(lz) <= hd + pad) { blocked[k] = 1; occupied[k] = 1; } });
}

export const MAX_WALK = Math.tan(CONFIG.terrain.maxWalkSlopeDeg * Math.PI / 180);
export function finalizeGrid() {
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const k = j * GN + i, x = cellCenter(i), z = cellCenter(j), h = heightAt(x, z);
    if (i < 1 || j < 1 || i >= GN - 1 || j >= GN - 1) blocked[k] = 1;
    if (h < WL + .1) blocked[k] = 1;                                   // all water, the ford included
    if (slopeAt(x, z) > MAX_WALK) blocked[k] = 1;                     // cliffs and slopes steeper than ~35°
    const ri = ringInfo(x, z);
    if (ri.s > -3.2 && ri.s < 4.4) blocked[k] = 1;                    // rampart slopes, palisade, towers, ditch
    if (ri.lat < RING.passageHalf + .1 && ri.s > -4 && ri.s < 4.6) blocked[k] = 0;   // …except the two gate passages + causeways
    if (inFordZone(x, z) && h > WL - .6) blocked[k] = 0;               // the shallow ford: wade across its full width
    if (onBridge(x, z)) blocked[k] = 0; }                              // bridge deck
  for (const s of FORD.stones || []) if (s.r > LAY.ford.bigStone && s.top > WL - .05) markBlocked(s.x, s.z, s.r * .85);   // big ford stones are walked around
}
export function nearestFree(i, j, maxR = 12) { if (isFree(i, j)) return [i, j];
  for (let r = 1; r <= maxR; r++) { let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !isFree(i + di, j + dj)) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; } }
    if (best) return best; }
  return null; }
