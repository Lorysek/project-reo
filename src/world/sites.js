// The game's side of the sites (src/sites/, ARCHITECTURE-WORLD.md §9): the plans of every vectors.json site (villages, towns, the rock town, work
// camps) and their hooks for the later passes (roads, forest, colours, placement, the walk grid, the map), planned on the terrain probe taken right
// after the elevation pass (worldgen/pipeline.js plan). Also what the data in /data puts at a site (settlements.json, npcs.json, spawners.json:
// positions in units from the site's centre) resolved into the world.
// SITES is null until planWorldSites() ran (world/heightmap.js buildHeightmap, at boot); read it at run time, never at import.
import { LAYERS, WORLD } from './landform.js';
import { plan } from '../worldgen/pipeline.js';

export let SITES = null;

// world position of [dx, dz] at a site (or at the world's origin when the site is unknown)
export function siteXZ(id, at = [0, 0]) {
  const s = SITES?.byId[id] || LAYERS.site(id);
  if (!s) { console.warn(`[sites] no site "${id}"`); return { x: at[0], z: at[1] }; }
  const o = s.at && (s.net || s.banks) ? s.at : s;   // a town or village on both banks is planned round its crossing: the data's points stay at the site's own place
  return { x: o.x + at[0], z: o.z + at[1] };
}

// the place an entry of the data names (npcs.json, spawners.json): { site, at } (units from the site's centre) or { site, anchor }, one of the named
// points a work camp's plan offers (sites/camp.js ANCHORS; `at` then: units from the anchor) → { x, z, ry: which way the anchor faces, else null }
export function sitePlace({ site, at, anchor }) {
  if (anchor == null) return { ...siteXZ(site, at), ry: null };
  const A = SITES?.byId[site]?.anchors?.[anchor]; if (!A) { console.warn(`[sites] site "${site}" has no anchor "${anchor}"`); return { ...siteXZ(site, at), ry: null }; }
  return { x: A.x + (at?.[0] || 0), z: A.z + (at?.[1] || 0), ry: A.ry };
}

export function planWorldSites() {
  useSites(plan(WORLD));
  if (SITES.problems.length) console.warn('[sites]', SITES.problems.join('; '));
  if (SITES.notes.length) console.info('[sites]', SITES.notes.join('; '));
  return SITES;
}
// the world's sites; the tools' test ground (tools/siteWorld.js) puts sites planned elsewhere here
export function useSites(S) { SITES = WORLD.sites = S; }

export const inRockTown = (x, z, pad = 0) => !!SITES?.inRockTown(x, z, pad);
export const sitesOf = prefab => SITES ? SITES.sites.filter(P => P.prefab === prefab) : [];
