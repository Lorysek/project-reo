// The parts check in Node (tools/siteParts.js): builds the planned sites with the game's own builders (src/sites/build/, the crossings, the
// hitching post), with no renderer, and measures what they made against the plans' footprints.
import { loadThree } from './three.js';
import { installPlan, openTestWorld } from '../siteWorld.js';
import { checkParts, recordBuild } from '../siteParts.js';

// → { world(S): the sites of the world as it stands → { id: checkParts' result }, plan(R): a test-ground plan (planOn) → its result }
export async function openPartsCheck({ test = true } = {}) {
  const THREE = await loadThree(), game = test ? await openTestWorld() : null, mod = p => import(new URL('../../src/' + p, import.meta.url).href), { CONFIG } = await mod('config.js');
  const { ChunkedMerge } = await mod('world/chunks.js'), layout = await mod('world/layout.js'), grid = await mod('nav/grid.js'), { buildSites, buildHitchingPost } = await mod('sites/build/index.js'), { buildCrossings } = await mod('sites/crossings/index.js');
  const V = await mod('sites/build/village.js'), { banners } = await mod('sites/build/court.js'), { firePits } = await mod('sites/build/firePits.js');
  const build = inspect => {   // inspect(pieces): sees the pieces before they are measured (for tests of the check itself)
    const rec = recordBuild(new THREE.Group(), ChunkedMerge);
    try { buildSites(rec.scene); buildCrossings(rec.scene); buildHitchingPost(rec.scene); } finally { rec.stop(); }
    for (const a of [V.smokeSources, V.smokePuffs, V.vanes, V.dummySpawns, banners, firePits]) a.length = 0;
    inspect?.(rec.pieces); return rec.pieces; };
  return {
    world(S) { const pieces = build(); return Object.fromEntries(S.sites.map(P => [P.id, checkParts(P, pieces, CONFIG)])); },
    plan(R, inspect) {
      installPlan(game, R); grid.blocked.fill(0); grid.occupied.fill(0);
      const list = game.LF.CROSSINGS.map(layout.makeCrossing), put = (to, from) => { to.length = 0; to.push(...from); };
      put(layout.CROSSING_LIST, list); put(layout.BRIDGES, list.filter(layout.isBridge)); put(layout.FORDS, list.filter(c => !layout.isBridge(c)));
      for (const B of layout.BRIDGES) B.hw = CONFIG.layout[B.type].halfWidth;
      return checkParts(R.P, build(inspect), CONFIG); },
  };
}
