// The settlements of the planned sites (every village and town), pure: name, radius, the points data/settlements.json puts there (the respawn
// point and the fire pit, in units from the site's centre). The game (world/settlements.js) and the walk grid's marks (sites/marks.js) read them.
// → [{ id (the site's), name, type ('village' | 'town'), x, z, radius, respawnAt: { x, z }, firePit: { x, z } }] in world coordinates
export function resolveSettlements(S, data, warn = () => {}) {
  const byId = new Map(data.map(s => [s.site, s]));
  for (const s of data) if (!S.byId[s.site]) warn(`data/settlements.json: no site "${s.site}"`);
  return S.settlements.map(P => { const s = byId.get(P.id) || {}, own = P.net || P.banks, O = own ? P.at : P, spot = own ? P.firePit || P.net?.centre || P.banks.C : P;   // a town on streets: its fire pit on the market, a village on both banks: on its green, unless the data says where
    const at = v => { const p = { x: O.x + (v?.[0] ?? 0), z: O.z + (v?.[1] ?? 0) }; if (!own || (v && !(P.river?.clear(p.x, p.z) < 2) && !P.banks?.onWay(p.x, p.z))) return p;
      if (v) warn(`${P.id}: a point of data/settlements.json lies in the river${P.banks ? ', in the ford or on a lane' : ''}, the ${P.net ? 'market' : 'green'} is used`); return { x: spot.x, z: spot.z }; };
    return { id: P.id, name: s.name || P.name, type: P.prefab, x: P.x, z: P.z, radius: s.radius ?? P.settlement.radius, respawnAt: at(s.respawnPoint), firePit: at(s.firePit) }; });
}
