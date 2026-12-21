// Walkability grid (water, slopes, objects): blocked / occupied cells.
import { CONFIG } from '../config.js';
import { HALF, LAY, W } from '../world/constants.js';
import { FORD, RING, ringInfo, toLocal } from '../world/layout.js';
import { heightAt, slopeAt } from '../world/heightmap.js';
import { inFordZone, onBridge } from './ground.js';
import { LR, lhotaDeckAt, lhotaInfo } from '../world/lhotaLayout.js';
import { waterLevelAt } from '../world/waterLevel.js';
import { PATHS } from '../world/paths.js';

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
export const markBlocked = (x, z, r) => { edgeDirty = true; forCircle(x, z, r, k => blocked[k] = 1); };
export const markOccupied = (x, z, r) => forCircle(x, z, r, k => occupied[k] = 1);
export function canPlace(x, z, r) { let ok = true; forCircle(x, z, r, k => { if (occupied[k]) ok = false; }); return ok; }
export function markRect(cx, cz, hw, hd, rot, pad = .25) {
  edgeDirty = true;
  forCircle(cx, cz, Math.hypot(hw, hd) + pad, k => { const [lx, lz] = toLocal(cellCenter(k % GN), cellCenter(Math.floor(k / GN)), cx, cz, rot);
    if (Math.abs(lx) <= hw + pad && Math.abs(lz) <= hd + pad) { blocked[k] = 1; occupied[k] = 1; } });
}

export const MAX_WALK = Math.tan(CONFIG.terrain.maxWalkSlopeDeg * Math.PI / 180);
export function finalizeGrid() {
  edgeDirty = true;
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const k = j * GN + i, x = cellCenter(i), z = cellCenter(j), h = heightAt(x, z);
    if (i < 1 || j < 1 || i >= GN - 1 || j >= GN - 1) blocked[k] = 1;
    if (h < waterLevelAt(x, z) + .1) blocked[k] = 1;                   // all water, the ford and Lhota's moat included
    if (slopeAt(x, z) > MAX_WALK) blocked[k] = 1;                     // cliffs and slopes steeper than ~35°
    const ri = ringInfo(x, z);
    if (ri.s > -3.2 && ri.s < 4.4) blocked[k] = 1;                    // rampart slopes, palisade, towers, ditch
    if (ri.lat < RING.passageHalf + .1 && ri.s > -4 && ri.s < 4.6) blocked[k] = 0;   // …except the two gate passages + causeways
    if (inFordZone(x, z) && h > waterLevelAt(x, z) - .6) blocked[k] = 0;               // the shallow ford: wade across its full width
    const li = lhotaInfo(x, z);                                        // Lhota: rampart, palisade and tower walls; the moat is water
    if (li.s > LR.rampart[0] + .3 && li.s < LR.moat.inner[0] + .3) blocked[k] = li.lat < LR.passageHalf - .1 ? 0 : 1;   // …except the gate passages
    if (onBridge(x, z) || lhotaDeckAt(x, z) !== null) blocked[k] = 0; }   // bridge decks (the river bridge, Lhota's moat bridges)
  for (const s of FORD.stones || []) if (s.r > LAY.ford.bigStone && s.top > waterLevelAt(s.x, s.z) - .05) markBlocked(s.x, s.z, s.r * .85);   // big ford stones are walked around
}
export function nearestFree(i, j, maxR = 12, free = isFree) { if (free(i, j)) return [i, j];
  for (let r = 1; r <= maxR; r++) { let best = null, bd = 1e9;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !free(i + di, j + dj)) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; } }
    if (best) return best; }
  return null; }

/* ---------- room for a riding animal ----------
   A mount needs more room than a walker: a cell is free for an animal of clearance c (data/mounts.csv) when it is free and
   the gap across it is at least c wide: the run of free cells through it along x and along z (the width of the passage the
   animal crosses it by) both ≥ c, or the nearest blocked cell's edge at least c / 2 away. So a lone tree or a wall beside
   the way does not stop it, but narrow gaps do (the chasms between the sandstone towers, a squeeze between two trees). The gate passages (and their approaches), the
   bridge, the ford and the footpaths always count as roomy, so the ways in and out of Radim and the crossings stay open.
   Computed lazily: any change to the blocked cells marks it stale. */
let edgeDirty = true;
const edge = new Float32Array(GN * GN), roomy = new Uint8Array(GN * GN), runX = new Uint8Array(GN * GN), runZ = new Uint8Array(GN * GN), EDGE_MAX = 2, RUN_MAX = 8;
function computeClearance() {
  edgeDirty = false; const R = Math.ceil(EDGE_MAX / GC);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const k = j * GN + i; if (blocked[k]) { edge[k] = 0; continue; }
    let d2 = EDGE_MAX * EDGE_MAX;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const a = i + di, b = j + dj; if (inGrid(a, b) && !blocked[b * GN + a]) continue;
      const ex = Math.max(Math.abs(di) - .5, 0) * GC, ez = Math.max(Math.abs(dj) - .5, 0) * GC, q = ex * ex + ez * ez; if (q < d2) d2 = q;
    }
    edge[k] = Math.sqrt(d2);
  }
  // free runs along x and z (capped at RUN_MAX cells): every cell of a run gets its length
  const runs = (out, at) => { for (let a = 0; a < GN; a++) { let b = 0;
    while (b < GN) { if (blocked[at(a, b)]) { out[at(a, b)] = 0; b++; continue; }
      let e = b; while (e < GN && !blocked[at(a, e)]) e++;
      const n = Math.min(RUN_MAX, e - b); for (let q = b; q < e; q++) out[at(a, q)] = n; b = e; } } };
  runs(runX, (j, i) => j * GN + i); runs(runZ, (i, j) => j * GN + i);
  roomy.fill(0);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = cellCenter(i), z = cellCenter(j), ri = ringInfo(x, z);
    if ((ri.lat < RING.passageHalf + .6 && ri.s > -6.5 && ri.s < 7) || onBridge(x, z) || inFordZone(x, z)) roomy[j * GN + i] = 1; }
  const hw = LAY.pathHalfWidth * .8;
  for (const P of PATHS) for (let q = 0; q < P.pts.length - 1; q++) { const A = P.pts[q], B = P.pts[q + 1], n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / (GC * .5)));
    for (let t = 0; t <= n; t++) forCircle(A.x + (B.x - A.x) * t / n, A.z + (B.z - A.z) * t / n, hw, k => { roomy[k] = 1; }); }
}
// free for an animal of clearance clr (units)
export function mountFree(i, j, clr) {
  if (!isFree(i, j)) return false;
  if (edgeDirty) computeClearance();
  const k = j * GN + i; return !!roomy[k] || edge[k] >= clr / 2 - 1e-4 || Math.min(runX[k], runZ[k]) * GC >= clr - 1e-4;
}
