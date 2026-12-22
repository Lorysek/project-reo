// A site's footprint radius in world units before it is planned: the map editor's circle and overlap check, and which site a drawn road's end belongs
// to (worldgen/layers.js). The prefabs' own rings vary round it. Pure.
export const isCamp = site => site.prefab === 'lumbercamp' || site.prefab === 'charcoal';
export function siteRadius(site) {
  const size = site.params?.size;
  if (site.prefab === 'town') return Math.round((size === 'medium' ? 40 : 52) * (site.params?.riverMode === 'bothBanks' ? 1.24 : site.params?.urbanCore ? 1.1 : 1));   // CONFIG.sites.town: bothBanks.ring, urban.ring
  if (site.prefab === 'rocktown') return 40;
  if (isCamp(site)) return size === 'small' ? 15 : 18;   // CONFIG.sites.lumbercamp / charcoal sizes, with the clearing's uneven edge
  return (size === 'small' ? 14 : size === 'large' ? 32 : 22) + (site.params?.riverMode === 'bothBanks' ? 12 : 0);   // on both banks the river takes its room (sites/villageBanks.js)
}
