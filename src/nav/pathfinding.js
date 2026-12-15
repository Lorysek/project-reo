// Hero pathfinding: A* over the walk grid + string pulling.
import { pWrap } from '../debug/profiler.js';
import { CONFIG } from '../config.js';
import { gridAStar } from './astar.js';
import { GN, cellCenter, cellOf, isFree as isFreeCell, mountFree, nearestFree } from './grid.js';

export const WALK_DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
// free = the centre line's test (a mount's room: grid.js mountFree); the sides keep the walker's clearance clr
export function lineFree(ax, az, bx, bz, clr, free = isFreeCell) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), n = Math.ceil(len / .25), px = -dz / (len || 1) * clr, pz = dx / (len || 1) * clr;
  for (let s = 0; s <= n; s++) { const t = s / n, x = ax + dx * t, z = az + dz * t;
    if (!free(cellOf(x), cellOf(z)) || !isFreeCell(cellOf(x + px), cellOf(z + pz)) || !isFreeCell(cellOf(x - px), cellOf(z - pz))) return false; }
  return true;
}
export const findPath = pWrap('pathfinding', findPathImpl);   // timed in debug mode (debug/profiler.js)
// mountClr > 0: the path of a riding animal of that clearance (data/mounts.csv): only cells with room for it (grid.js mountFree)
function findPathImpl(sx, sz, tx, tz, mountClr = 0) {
  const isFree = mountClr > 0 ? (i, j) => mountFree(i, j, mountClr) : isFreeCell;
  const s = nearestFree(cellOf(sx), cellOf(sz), 4, isFree), t = nearestFree(cellOf(tx), cellOf(tz), 12, isFree); if (!s || !t) return null;
  const goal = t[1] * GN + t[0];
  const raw = gridAStar(GN, s[1] * GN + s[0], goal, (k, push) => { const ci = k % GN, cj = Math.floor(k / GN);
    for (const [di, dj, cost] of WALK_DIRS) { const ni = ci + di, nj = cj + dj; if (!isFree(ni, nj)) continue; if (di && dj && (!isFree(ci + di, cj) || !isFree(ci, cj + dj))) continue; push(nj * GN + ni, cost); } },
    k => { const dx = Math.abs(k % GN - t[0]), dz = Math.abs(Math.floor(k / GN) - t[1]); return Math.max(dx, dz) + .4142 * Math.min(dx, dz); }, 150000);
  if (!raw) return null;
  const pts = raw.map(k => ({ x: cellCenter(k % GN), z: cellCenter(Math.floor(k / GN)) }));
  pts[0] = { x: sx, z: sz }; if (t[0] === cellOf(tx) && t[1] === cellOf(tz)) pts[pts.length - 1] = { x: tx, z: tz };
  const out = [pts[0]]; let a = 0;   // string pulling
  while (a < pts.length - 1) { let b = pts.length - 1; while (b > a + 1 && !lineFree(pts[a].x, pts[a].z, pts[b].x, pts[b].z, CONFIG.hero.clearance, isFree)) b--; out.push(pts[b]); a = b; }
  return out.slice(1);
}
