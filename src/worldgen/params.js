// What the world generator takes from the game's configuration (ARCHITECTURE-WORLD.md §2.1), as plain data: the baker (tools/bake/) and the game
// make it with genConfig(CONFIG) and hand it to the passes, so nothing in worldgen/ imports CONFIG. configHash(cfg) says whether a baked world
// was made with the same configuration (index.json `config`). Pure.
import { hashText } from './hash.js';

const KEYS = ['seed', 'world', 'terrain', 'layout', 'sites', 'colors', 'worldgen', 'hitching', 'settlements', 'spawning'];
export function genConfig(CONFIG) {
  const c = JSON.parse(JSON.stringify(Object.fromEntries(KEYS.map(k => [k, CONFIG[k]]))));
  delete c.world.layers; delete c.world.size; delete c.world.baked; delete c.world.fromBaked;   // where the world comes from and its extent: the layer set's own
  c.npcs = CONFIG.npcs.map(({ site, at, anchor }) => ({ site, at, anchor }));   // the places the sites keep clear for them
  return c;
}
export const configHash = cfg => hashText(JSON.stringify(cfg));

// the palette as linear colours { r, g, b } (the numbers three.js Colors have: ColorManagement's sRGB → linear)
const lin = c => c < .04045 ? c * .0773993808 : Math.pow(c * .9478672986 + .0521327014, 2.4);
const rgb = hex => { const n = parseInt(hex.slice(1), 16); return { r: lin((n >> 16 & 255) / 255), g: lin((n >> 8 & 255) / 255), b: lin((n & 255) / 255) }; };
export const palette = colors => Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, Array.isArray(v) ? v.map(rgb) : rgb(v)]));

// The generator's parameters: CONFIG.terrain and the layer set's own heights (project.json)
export function genParams(cfg, project) {
  const TER = cfg.terrain, LAY = cfg.layout;
  return {
    // (without them the map editor's scale, layers/README.md: 0 … 255 → 3 … maxHeight, blurred by 12 units)
    elevationBase: project.elevationBase ?? 3, maxHeight: project.maxHeight ?? TER.maxHeight, elevationBlur: project.elevationBlur ?? 12, snowLine: project.snowLine ?? 99,
    upland: TER.upland, noiseScale: TER.noiseScale, octaves: TER.octaves, reliefAmp: TER.reliefAmp, fineAmp: TER.fineAmp,
    valleyWidth: TER.valleyWidth, waterBase: cfg.world.waterLevel, riverDrop: TER.riverDrop, lakeShoreRise: TER.lakeShoreRise, lakeDepth: TER.lakeDepth,
    basinWidth: TER.basinWidth, ford: { widen: LAY.ford.widen, depth: TER.fordDepth, bankWiden: LAY.ford.bankWiden }, stoneBridge: LAY.stoneBridge, reeds: LAY.lake.reeds,
    dryHeight: TER.dryHeight, rockyHeight: TER.rockyHeight,
  };
}
// the prefabs' constants
export const siteParams = cfg => ({ ...cfg.sites, rocktown: { r: 15 } });   // a rock town without params.r
export const maxWalk = cfg => Math.tan(cfg.terrain.maxWalkSlopeDeg * Math.PI / 180);

// The points the data puts at each site (an anchor is kept clear by the plan itself): the buildings keep clear of them → { siteId: [{ x, z, r }] }
export function dataReserve(cfg, L) {
  const R = {}, add = (id, at, r) => { if (!id || !Array.isArray(at)) return; const s = L.site(id); if (!s) return; (R[id] ||= []).push({ x: s.x + at[0], z: s.z + at[1], r }); };
  for (const S of cfg.settlements) { add(S.site, S.firePit, 2.6); add(S.site, S.respawnPoint, 1.2); }
  for (const N of cfg.npcs) if (N.anchor == null) add(N.site, N.at, 1.4);
  if (cfg.world.start) add(cfg.world.start.site, cfg.world.start.at, 1.2);
  return R;
}
