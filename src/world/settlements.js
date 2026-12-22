// Settlements: every village and town site (src/sites/, world/sites.js) is one. data/settlements.json may add to a site by its id
// (`site`): a name or radius of its own, the respawn point and the fire pit, in units from the site's centre; without an
// entry a settlement takes the site's name, the radius its plan gives, and both points at its centre.
// Used for the place name shown on entering one (ui/placeName.js), the map's labels, the fire pits and the hero's wake-up point
// after death. getSettlements() resolves on first use, after the walk grid exists (the respawn point snaps to the nearest free
// cell); settlementDefs() only needs the planned sites. No `rand`.
import { CONFIG } from '../config.js';
import { SITES } from './sites.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';

let defs = null, list = null, of = null;   // of: the sites they were made from (tools/siteWorld.js plans others)

// → [{ id (the site's), name, type ('village' | 'town'), x, z, radius, respawnAt: { x, z }, firePit: { x, z } }] in world coordinates
export function settlementDefs() {
  if (defs && of === SITES) return defs;
  of = SITES; list = null;
  const data = new Map(CONFIG.settlements.map(S => [S.site, S]));
  for (const S of CONFIG.settlements) if (!SITES.byId[S.site]) console.warn(`[settlements] data/settlements.json: no site "${S.site}"`);
  defs = SITES.settlements.map(P => { const S = data.get(P.id) || {}, own = P.net || P.banks, O = own ? P.at : P, spot = own ? P.firePit || P.net?.centre || P.banks.C : P;   // a town on streets: its fire pit on the market, a village on both banks: on its green, unless the data says where
    const at = v => { const p = { x: O.x + (v?.[0] ?? 0), z: O.z + (v?.[1] ?? 0) }; if (!own || (v && !(P.river?.clear(p.x, p.z) < 2) && !P.banks?.onWay(p.x, p.z))) return p;
      if (v) console.warn(`[settlements] ${P.id}: a point of data/settlements.json lies in the river${P.banks ? ', in the ford or on a lane' : ''}, the ${P.net ? 'market' : 'green'} is used`); return { x: spot.x, z: spot.z }; };
    return { id: P.id, name: S.name || P.name, type: P.prefab, x: P.x, z: P.z, radius: S.radius ?? P.settlement.radius, respawnAt: at(S.respawnPoint), firePit: at(S.firePit) }; });
  return defs;
}

// → [{ id, name, type, x, z, radius, respawn: { x, z }, firePit }]
export function getSettlements() {
  if (list && of === SITES) return list;
  list = settlementDefs().map(S => { const r = S.respawnAt, c = nearestFree(cellOf(r.x), cellOf(r.z), 12);
    return { ...S, respawn: c ? { x: cellCenter(c[0]), z: cellCenter(c[1]) } : { ...r } }; });
  return list;
}

const dist = (s, x, z) => Math.hypot(s.x - x, s.z - z);

// The settlement whose centre is nearest to (x, z) (the hero wakes there after death).
export function nearestSettlement(x, z) {
  let best = null, bd = Infinity;
  for (const s of getSettlements()) { const d = dist(s, x, z); if (d < bd) { bd = d; best = s; } }
  return best;
}

// The settlement whose radius contains (x, z) (the nearest one if several overlap), or null.
export function settlementAt(x, z) {
  let best = null, bd = Infinity;
  for (const s of getSettlements()) { const d = dist(s, x, z); if (d <= s.radius && d < bd) { bd = d; best = s; } }
  return best;
}
