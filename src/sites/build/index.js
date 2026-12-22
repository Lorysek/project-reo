// Builds the planned sites (world/sites.js SITES), each village, town and work camp in its own random stream ['site', id] (CLAUDE.md:
// derived seeds), so what one builds never depends on another, and in its own look (params.style: look.js withLook). The rock towns are built with the rocks (world/rocks.js), the
// crossings by sites/crossings/. The hitching post comes after the walk grid is final (it has no rand; it blocks its cells).
import { inStream } from '../../utils/random.js';
import { SITES } from '../../world/sites.js';
import { buildVillage } from './village.js';
import { buildTown } from './town.js';
import { buildHitching } from './hitching.js';
import { buildCamp } from './camps.js';
import { withLook } from './look.js';

export function buildSites(scene) {
  for (const P of SITES.sites) {
    if (P.prefab === 'village') inStream(['site', P.id], () => withLook(P.look, () => buildVillage(scene, P)));
    else if (P.prefab === 'town') inStream(['site', P.id], () => withLook(P.look, () => buildTown(scene, P)));
    else if (P.camp) inStream(['site', P.id], () => withLook(P.look, () => buildCamp(scene, P)));
  }
}
// the hitching post of the first village with params.hitching (the mounts are tied there: entities/Mount.js)
export function buildHitchingPost(scene) {
  const V = SITES.sites.find(P => P.prefab === 'village' && P.hitch);
  return V ? buildHitching(scene, V) : null;
}
