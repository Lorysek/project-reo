// The real towns of the novel's map with their planned params (ARCHITECTURE-WORLD.md §9.2). The one list of them for the site debug page
// (tools/sites.html, "Real town"), the map editor's Site tool and the checks (tools/bake/verify.js --real, --moats). Data only, no imports.
//   id, prefab, params: what the site gets in vectors.json (its name is the key)
//   grounds, roads: only for the test ground (sitesGround.js): the grounds nearest its place, the directions (deg) of the main roads
//   that reach it (north: −90; none: no road)
export const REAL_TOWNS = {
  'Kamenný Brod': { id: 'kamenny-brod', prefab: 'town', grounds: ['river', 'slope'], roads: [205, 330, 95], params: { size: 'large', gates: 3, moat: 'river', court: true, urbanCore: true, riverMode: 'bothBanks' } },
  Velenov: { id: 'velenov', prefab: 'town', grounds: ['river', 'flat'], roads: [180, 60, -60], params: { size: 'medium', gates: 3, moat: 'river', urbanCore: true } },
  'Dvojhradí': { id: 'dvojhradi', prefab: 'town', grounds: ['river', 'flat'], roads: [180, 0, -90, -45], params: { size: 'large', gates: 4, moat: 'river', court: true, urbanCore: true } },
  'Králův Dvůr': { id: 'kraluv-dvur', prefab: 'town', grounds: ['steep', 'slope'], roads: [180, 20], params: { size: 'large', gates: 2, moat: 'none', court: true, urbanCore: true } },
  Erkendela: { id: 'erkendela', prefab: 'town', grounds: ['lake'], roads: [270], params: { size: 'medium', gates: 2, moat: 'lake' } },
  // the town on the islands: no road reaches it, its gates are not planned (2 or 3 by the seed); style "lake" has no look of its own yet
  Vyrmasey: { id: 'vyrmasey', prefab: 'town', grounds: ['lake'], roads: [], params: { size: 'medium', moat: 'lake', style: 'lake' } },
};
