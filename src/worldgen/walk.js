// The static walk flags (ARCHITECTURE-WORLD.md §2.2 pass 9): a 1-unit cell is blocked on the world's border, under water (against
// the local water level, site water included) and on slopes steeper than maxWalk (rise per unit). The sites then open and close
// their own cells (gates, walls, bridge decks, a ford's wading zone); objects block theirs when they are placed.
// grid: { nx, nz, cell, blocked: Uint8Array(nx · nz) } in the world's frame (origin Wd.ox, Wd.oz).
export function markStaticWalk(Wd, grid, maxWalk, [j0, j1] = [0, grid.nz]) {   // rows j0 … j1: the part to do (the baker's workers)
  const { nx, nz, cell, blocked } = grid;
  for (let j = j0; j < j1; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = Wd.ox + (i + .5) * cell, z = Wd.oz + (j + .5) * cell;
    if (i < 1 || j < 1 || i >= nx - 1 || j >= nz - 1) blocked[k] = 1;
    if (Wd.heightAt(x, z) < Wd.waterLevelAt(x, z) + .1) blocked[k] = 1;   // all water: lakes, rivers, the ford, a moat
    if (Wd.slopeAt(x, z) > maxWalk) blocked[k] = 1; }                     // cliffs and slopes steeper than ~35°
}
