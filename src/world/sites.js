// The game's side of the sites (src/sites/, ARCHITECTURE-WORLD.md §9): the terrain probe taken right after the elevation pass, the
// plans of every vectors.json site (villages, towns, the rock town), and their hooks for the later passes (roads, forest,
// colours, placement, the walk grid, the map). Also what the data in /data puts at a site (settlements.json, npcs.json,
// spawners.json: positions in units from the site's centre) resolved into the world, and the crossings' near ends.
// SITES is null until planWorldSites() ran (world/heightmap.js buildHeightmap, at boot); read it at run time, never at import.
import { CONFIG } from '../config.js';
import { NOISE } from '../utils/noise.js';
import { LAYERS, WATER, Wd } from './landform.js';
import { makeProbe } from '../sites/probe.js';
import { planSites } from '../sites/index.js';

export let SITES = null, PROBE = null;
const K = () => ({ ...CONFIG.sites, rocktown: { r: 15 } });   // a rock town without params.r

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

// the points the data puts at each site (an anchor is kept clear by the plan itself): the buildings keep clear of them
function dataReserve() {
  const R = {}, add = (id, at, r) => { if (!id || !Array.isArray(at)) return; const s = LAYERS.site(id); if (!s) return; (R[id] ||= []).push({ x: s.x + at[0], z: s.z + at[1], r }); };
  for (const S of CONFIG.settlements) { add(S.site, S.firePit, 2.6); add(S.site, S.respawnPoint, 1.2); }
  for (const N of CONFIG.npcs) if (N.anchor == null) add(N.site, N.at, 1.4);
  if (CONFIG.world.start) add(CONFIG.world.start.site, CONFIG.world.start.at, 1.2);
  return R;
}

export function planWorldSites() {
  PROBE = makeProbe(Wd, WATER);
  SITES = planSites({ L: LAYERS, probe: PROBE, noise: NOISE, seed: CONFIG.seed, K: K(), water: WATER, reserve: dataReserve() });
  if (SITES.problems.length) console.warn('[sites]', SITES.problems.join('; '));
  if (SITES.notes.length) console.info('[sites]', SITES.notes.join('; '));
  return SITES;
}
// the tools' test ground (tools/siteWorld.js): the sites planned elsewhere stand in for the world's own; the game never calls it
export function useSites(S) { SITES = S; }
// the site water (a town's moat) for waterLevelAt
Wd.hooks.siteWater = (x, z) => SITES ? SITES.water(x, z) : null;

export const inRockTown = (x, z, pad = 0) => !!SITES?.inRockTown(x, z, pad);
export const sitesOf = prefab => SITES ? SITES.sites.filter(P => P.prefab === prefab) : [];
