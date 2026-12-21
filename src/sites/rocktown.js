// The `rocktown` prefab (ARCHITECTURE-WORLD.md §9.4): a sandstone rock town inside a forest. Its ground (sandstone, class 4) and
// its forest come from the layers; the prefab places the pillars (sites/build/rocktown.js draws them in the site's own stream)
// and keeps grey rocks out. params.r: its radius (default K.r). Pure.
export function planRocktown(S, K) {
  const r = S.params?.r ?? K.r, cx = S.x, cz = S.z;
  const inside = (x, z, pad = 0) => Math.hypot(x - cx, z - cz) < r + pad;
  return { prefab: 'rocktown', id: S.id, name: S.name, x: cx, z: cz, r, R: r, reach: r + 8, problems: [], inside,
    exclude: (x, z) => inside(x, z, 8) };
}
export default { id: 'rocktown', plan: planRocktown };
