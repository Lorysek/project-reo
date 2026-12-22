// The parts check in Node (tools/siteParts.js): builds the planned sites with the game's own builders (src/sites/build/, the crossings, the
// hitching post), with no renderer, and measures what they made against the plans' footprints.
import { loadThree } from './three.js';
import { installPlan, layRoads, openTestWorld } from '../siteWorld.js';
import { checkRoads } from '../roadChecks.js';
import { checkParts, recordBuild } from '../siteParts.js';

// a work camp on the walk grid as the builders marked it: every anchor's cell is free and can be walked to from the way in
function campWalk(P, { GN, blocked, cellOf }) {
  const at = p => cellOf(p.z) * GN + cellOf(p.x), seen = new Uint8Array(GN * GN), q = [at(P.anchors.entrance)], flags = []; seen[q[0]] = 1;
  while (q.length) { const k = q.pop(); for (const d of [1, -1, GN, -GN]) { const m = k + d; if (m >= 0 && m < GN * GN && !seen[m] && !blocked[m]) { seen[m] = 1; q.push(m); } } }
  for (const [name, A] of Object.entries(P.anchors)) { const k = at(A); if (name === 'campfire') { if (![-3, -2, 2, 3].some(d => seen[k + d] || seen[k + d * GN])) flags.push('walk grid: the fire cannot be reached'); } else if (blocked[k]) flags.push(`walk grid: anchor "${name}" is blocked`); else if (!seen[k]) flags.push(`walk grid: anchor "${name}" cannot be reached`); }
  return flags;
}

// → { world(S): the sites of the world as it stands → { id: checkParts' result }, plan(R): a test-ground plan (planOn) → its result }
export async function openPartsCheck({ test = true } = {}) {
  const THREE = await loadThree(), game = test ? await openTestWorld() : null, mod = p => import(new URL('../../src/' + p, import.meta.url).href), { CONFIG } = await mod('config.js');
  const { ChunkedMerge } = await mod('world/chunks.js'), layout = await mod('world/layout.js'), grid = await mod('nav/grid.js'), { buildSites, buildHitchingPost } = await mod('sites/build/index.js'), { buildCrossings } = await mod('sites/crossings/index.js');
  const V = await mod('sites/build/village.js'), { banners } = await mod('sites/build/court.js'), { firePits, campFires } = await mod('sites/build/firePits.js');
  const pathsMod = await mod('world/paths.js'), LF = game?.LF || await mod('world/landform.js'), sitesMod = await mod('world/sites.js'), { groundY } = await mod('nav/ground.js'), { computeShore } = await mod('world/shoreline.js'), { SMALL_PREFABS } = await mod('sites/index.js');
  // the roads as the game lays them, the shore cells and the walk grid, and the check of roads, water and gates
  const roads = () => { const S = sitesMod.SITES; if (test) { LF.Wd.shoreCell.fill(0); } const { bed } = layRoads({ LF }, pathsMod); computeShore();
    return () => { grid.finalizeGrid(); return checkRoads({ Wd: LF.Wd, water: LF.WATER, S, paths: pathsMod.PATHS, report: pathsMod.ROAD_REPORT, small: S.sites.filter(P => SMALL_PREFABS.includes(P.prefab)).map(P => P.id), bed, grid: { ...grid.NAV, mountFree: grid.mountFree }, groundY }); }; };
  const build = inspect => {   // inspect(pieces): sees the pieces before they are measured (for tests of the check itself)
    const rec = recordBuild(new THREE.Group(), ChunkedMerge);
    try { buildSites(rec.scene); buildCrossings(rec.scene); buildHitchingPost(rec.scene); } finally { rec.stop(); }
    for (const a of [V.smokeSources, V.smokePuffs, V.vanes, V.dummySpawns, banners, firePits, campFires]) a.length = 0;
    inspect?.(rec.pieces); return rec.pieces; };
  return {
    world(S) { const check = roads(), pieces = build(), out = Object.fromEntries(S.sites.map(P => [P.id, checkParts(P, pieces, CONFIG)])); return { sites: out, roads: check() }; },
    plan(R, inspect) {
      installPlan(game, R); grid.blocked.fill(0); grid.occupied.fill(0);
      layout.refreshCrossings(); const check = roads();
      const out = checkParts(R.P, build(inspect), CONFIG); out.roads = check(); if (R.P?.camp) out.flags.push(...campWalk(R.P, grid)); return out; },
  };
}
