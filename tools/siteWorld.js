// The game's world with a test-ground plan in it (tools/sitesGround.js planOn), so the game's own builders build that site: used by the
// 3D view of the debug page (tools/siteView.js) and by the parts check in Node (tools/bake/parts.js). The game's modules read the world
// from their shared objects (the layer set, Wd, WATER, SITES …); openTestWorld loads them on an empty meadow instead of the test
// world's painted layers, installPlan puts one plan's ground, water, roads and sites into them. No three.js and no DOM here.
import { HALFN, VN, WL, makeGround } from './sitesGround.js';

const ROOT = new URL('../', import.meta.url), LAYER_DIR = '@test-ground/';   // a layer set that exists only here: an empty 256 × 256 meadow
const PROJECT = { version: 1, world: [256, 256], origin: [-128, -128], pxPerUnit: .5, maxHeight: 18.5, elevationBase: 0, elevationBlur: 0, snowLine: 99 };

// Before any world module of the game is imported: → { CONFIG, LF (world/landform.js), sites (world/sites.js) }
export async function openTestWorld(seed = 1) {
  const { CONFIG } = await import('../src/config.js');
  CONFIG.world.layers = LAYER_DIR; CONFIG.seed = seed; CONFIG.settlements = [];   // the site's points come from its plan alone
  const real = globalThis.fetch, base = new URL(LAYER_DIR, ROOT).href;
  globalThis.fetch = async (u, o) => { const s = String(u?.url || u); if (!s.startsWith(base)) return real(u, o);
    return s.endsWith('project.json') ? new Response(JSON.stringify(PROJECT)) : new Response(null, { status: 404 }); };
  try { return { CONFIG, LF: await import('../src/world/landform.js'), sites: await import('../src/world/sites.js') }; } finally { globalThis.fetch = real; }
}

// The game's road pass on the installed plan, the ground before it kept for the checks (tools/roadChecks.js) → { bed }
export function layRoads({ LF }, { planPaths }) { const bed = LF.Wd.TH.slice(); planPaths(); return { bed }; }

// R: planOn's result. Fills the game's arrays (its world is 256 units, the test ground 220: the ground goes on past the edge).
export function installPlan({ CONFIG, LF, sites }, R) {
  const { Wd, WATER, LAYERS, CROSSINGS } = LF, src = R.Wd, G = R.G.river ? makeGround(R.G.kind, R.G.seed, R.G.through, 40) : R.G;
  CONFIG.seed = R.seed;
  for (const k of ['TPM', 'TFM', 'TCUT', 'VCOL', 'RW', 'WV', 'shoreCell', 'rockCell', 'FH', 'SDF', 'SREED']) Wd[k].fill(0);
  Wd.TRS.fill(.5);
  for (let j = 0; j < Wd.VNZ; j++) for (let i = 0; i < Wd.VNX; i++) { const x = Wd.vx(i), z = Wd.vz(j), k = j * Wd.VNX + i, in_ = Math.abs(x) <= HALFN && Math.abs(z) <= HALFN, q = (z + HALFN) * VN + (x + HALFN);
    Wd.TH[k] = in_ ? src.TH[q] : G.h(x, z); Wd.TRD[k] = in_ ? src.TRD[q] : G.rd(x, z); Wd.WLV[k] = in_ ? src.WLV[q] : G.wl(x); Wd.TRH[k] = G.river?.hw || 0; }
  // a forest over the whole ground, on request (the camps' clearings need one round them): spruce, broadleaves, some pine and birch, thinner in places
  const value = LAYERS.plainValue ||= LAYERS.value;
  LAYERS.value = !R.forest ? value : (name, x, z, c = 0) => name === 'forest' ? [.3, .5, .1, .1][c] * (.72 + .28 * Math.sin(x * .11 + 1) * Math.cos(z * .09)) : value.call(LAYERS, name, x, z, c);
  const put = (to, list) => { to.length = 0; to.push(...list); };
  // the river through the middle with its bridge, and the lake (as worldgen/water.js would make them)
  put(WATER.rivers, G.river?.pts ? [{ id: 'test-river', cls: 'minor', line: G.river.pts, level: G.river.pts.map(p => G.wl(p.x)) }] : []);
  put(WATER.crossings, R.water.crossings.map(c => ({ ...c, river: WATER.rivers[0] })));
  put(WATER.lakes, G.lake ? [{ id: 'test-lake', level: WL, poly: { cx: G.lake.x, cz: G.lake.z, length: 2 * Math.PI * G.lake.r }, islands: [], reeds: [], edgeDist: G.lake.edgeDist }] : []);
  WATER.none = R.water.none || []; put(CROSSINGS, WATER.crossings);
  Object.assign(LAYERS.V, { sites: R.L.V.sites, roads: R.L.V.roads, mainRoads: [], crossings: [] });
  sites.useSites(R.S);
}
