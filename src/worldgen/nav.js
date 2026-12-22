// The walk grid (ARCHITECTURE-WORLD.md §2.2 pass 9), pure: the blocked and the occupied cells of a world, the marks objects and sites
// leave in them, the finished walk rules (water, slopes, the sites' walls and gates, fords, bridges), and the room a riding animal needs.
// The game (nav/grid.js) and the baker (worldgen/pipeline.js) use this one code. No three.js, no CONFIG.
import { toLocal } from './geom.js';
import { markStaticWalk } from './walk.js';
import { bridgeAtIn, fordAtIn } from './crossings.js';

// alloc(type, n): the memory (the baker shares it); cells of `cell` units in the world's frame
export function createNav(Wd, { cell = 1, alloc = (T, n) => new T(n) } = {}) {
  const { ox, oz, sx, sz } = Wd, nx = Math.round(sx / cell), nz = Math.round(sz / cell), blocked = alloc(Uint8Array, nx * nz), occupied = alloc(Uint8Array, nx * nz);
  const cellX = x => Math.floor((x - ox) / cell), cellZ = z => Math.floor((z - oz) / cell), atX = i => ox + (i + .5) * cell, atZ = j => oz + (j + .5) * cell;
  const inGrid = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz;
  const nav = { Wd, nx, nz, cell, blocked, occupied, dirty: true, cellX, cellZ, atX, atZ, inGrid, isFree: (i, j) => inGrid(i, j) && !blocked[j * nx + i] };
  // the cells whose centre lies within r of (x, z), and the one (x, z) is in
  nav.forCircle = (x, z, r, fn) => { const i0 = Math.max(0, cellX(x - r)), i1 = Math.min(nx - 1, cellX(x + r)), j0 = Math.max(0, cellZ(z - r)), j1 = Math.min(nz - 1, cellZ(z + r));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(atX(i) - x, atZ(j) - z) <= r) fn(j * nx + i);
    const ic = cellX(x), jc = cellZ(z); if (inGrid(ic, jc)) fn(jc * nx + ic); };
  nav.markBlocked = (x, z, r) => { nav.dirty = true; nav.forCircle(x, z, r, k => { blocked[k] = 1; }); };
  nav.markOccupied = (x, z, r) => nav.forCircle(x, z, r, k => { occupied[k] = 1; });
  nav.canPlace = (x, z, r) => { let ok = true; nav.forCircle(x, z, r, k => { if (occupied[k]) ok = false; }); return ok; };
  nav.isOccupied = (x, z) => !!occupied[cellZ(z) * nx + cellX(x)];
  nav.markRect = (cx, cz, hw, hd, rot, pad = .25) => { nav.dirty = true;
    nav.forCircle(cx, cz, Math.hypot(hw, hd) + pad, k => { const [lx, lz] = toLocal(atX(k % nx), atZ(Math.floor(k / nx)), cx, cz, rot);
      if (Math.abs(lx) <= hw + pad && Math.abs(lz) <= hd + pad) { blocked[k] = 1; occupied[k] = 1; } }); };
  return nav;
}

// The finished walk grid over the marks: the border, all water, slopes steeper than maxWalk; then the sites' own rules (ramparts, walls,
// ditches blocked, gates and moat bridges free), the fords waded across their full width, the bridges' decks, the big ford stones.
// sites: sites/index.js combine(); X: crossings.js crossingLists() (its fords with `stones`); rows [j0, j1): the part to do (the baker's workers)
export function finalizeNav(nav, { sites, X, maxWalk }, [j0, j1] = [0, nav.nz]) {
  const { Wd, nx, blocked } = nav; nav.dirty = true;
  markStaticWalk(Wd, nav, maxWalk, [j0, j1]);
  for (let j = j0; j < j1; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = nav.atX(i), z = nav.atZ(j), w = sites ? sites.walk(x, z) : -1;
    if (w >= 0) blocked[k] = w;
    if (fordAtIn(X.fords, x, z, X.zone) && Wd.heightAt(x, z) > Wd.waterLevelAt(x, z) - .6) blocked[k] = 0;
    if (bridgeAtIn(X.bridges, x, z)) blocked[k] = 0; }
}
// (after finalizeNav is done everywhere: a stone's circle may reach over a part's border)
export function markFordStones(nav, X, bigStone) {
  for (const F of X.fords) for (const s of F.stones || []) if (s.r > bigStone && s.top > nav.Wd.waterLevelAt(s.x, s.z) - .05) nav.markBlocked(s.x, s.z, s.r * .85); }

// Where a riding animal always has room: the gate passages, the bridges, the fords and the footpaths → bytes, one per cell
export function roomyCells(nav, { sites, X, paths, pathHalf }, out = new Uint8Array(nav.nx * nav.nz), [j0, j1] = [0, nav.nz]) {
  const { nx, atX, atZ, cell } = nav; out.fill(0, j0 * nx, j1 * nx);
  for (let j = j0; j < j1; j++) for (let i = 0; i < nx; i++) { const x = atX(i), z = atZ(j); if (sites?.roomy(x, z) || bridgeAtIn(X.bridges, x, z) || fordAtIn(X.fords, x, z, X.zone)) out[j * nx + i] = 1; }
  const hw = pathHalf * .8, a = j0 * nx, b = j1 * nx;
  for (const P of paths) for (let q = 0; q < P.pts.length - 1; q++) { const A = P.pts[q], B = P.pts[q + 1], n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / (cell * .5)));
    for (let t = 0; t <= n; t++) nav.forCircle(A.x + (B.x - A.x) * t / n, A.z + (B.z - A.z) * t / n, hw, k => { if (k >= a && k < b) out[k] = 1; }); }
  return out;
}

/* ---------- room for a riding animal ----------
   A mount needs more room than a walker: a cell is free for an animal of clearance c (data/mounts.csv) when it is free and the gap across it
   is at least c wide: the run of free cells through it along x and along z (the width of the passage the animal crosses it by) both ≥ c, or
   the nearest blocked cell's edge at least c / 2 away. So a lone tree or a wall beside the way does not stop it, but narrow gaps do. The
   roomy cells always count, so the ways in and out of the settlements and the crossings stay open. */
export function clearance(nav, roomy) {
  const { nx, nz, cell, blocked, inGrid } = nav, EDGE_MAX = 2, RUN_MAX = 8, edge = new Float32Array(nx * nz), runX = new Uint8Array(nx * nz), runZ = new Uint8Array(nx * nz), R = Math.ceil(EDGE_MAX / cell);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i; if (blocked[k]) { edge[k] = 0; continue; }
    let d2 = EDGE_MAX * EDGE_MAX;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const a = i + di, b = j + dj; if (inGrid(a, b) && !blocked[b * nx + a]) continue;
      const ex = Math.max(Math.abs(di) - .5, 0) * cell, ez = Math.max(Math.abs(dj) - .5, 0) * cell, q = ex * ex + ez * ez; if (q < d2) d2 = q; }
    edge[k] = Math.sqrt(d2);
  }
  // free runs along x and z (capped at RUN_MAX cells): every cell of a run gets its length
  const runs = (out, A, B, at) => { for (let a = 0; a < A; a++) { let b = 0;
    while (b < B) { if (blocked[at(a, b)]) { out[at(a, b)] = 0; b++; continue; }
      let e = b; while (e < B && !blocked[at(a, e)]) e++;
      const n = Math.min(RUN_MAX, e - b); for (let q = b; q < e; q++) out[at(a, q)] = n; b = e; } } };
  runs(runX, nz, nx, (j, i) => j * nx + i); runs(runZ, nx, nz, (i, j) => j * nx + i);
  // free for an animal of clearance clr (units)
  return (i, j, clr) => { if (!inGrid(i, j)) return false; const k = j * nx + i; return !blocked[k] && (!!roomy[k] || edge[k] >= clr / 2 - 1e-4 || Math.min(runX[k], runZ[k]) * cell >= clr - 1e-4); };
}
