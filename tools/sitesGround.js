// Test ground for the site prefabs (src/sites/): one site at (0, 0) on synthetic ground, planned as the game's boot does
// (probe → planSites → applyStamps → flattenPads). Shared by the debug page (tools/sites.js) and the checks in Node
// (tools/bake/verify.js), so both see the same plans. No three.js, no DOM.
import { CONFIG } from '../src/config.js';
import { NOISE } from '../src/utils/noise.js';
import { clamp, lerp, smooth } from '../src/utils/math.js';
import { makeProbe } from '../src/sites/probe.js';
import { planSites } from '../src/sites/index.js';
import { applyStamps, flattenPads } from '../src/worldgen/elevation.js';

export const N = 220, HALFN = N / 2, VN = N + 1, WL = 2;   // the test ground: N × N units, 1-unit cells, the water level
export const GROUNDS = ['flat', 'slope', 'steep', 'river', 'lake', 'hill'];

// the test ground: heights, the river (distance to its centre line, half width) and the lake
export function makeGround(kind, seed) {
  const n = (x, z) => NOISE.fbm(x * .03 + seed * 1.7, z * .03 - seed) * 1.2;
  const river = kind === 'river' ? { hw: 6, line: x => 30 + Math.sin(x / 45) * 5 } : null;   // close enough that a ring meets the bank
  const lake = kind === 'lake' ? { x: 0, z: 52, r: 32 } : null;
  if (lake) lake.edgeDist = (x, z) => Math.hypot(x - lake.x, z - lake.z) - lake.r * (1 + .08 * Math.sin(Math.atan2(z - lake.z, x - lake.x) * 3));
  const rd = (x, z) => river ? Math.abs(z - river.line(x)) : 999;
  const h = (x, z) => {
    let g = 6 + n(x, z);
    if (kind === 'slope') g += 6 + (x + HALFN) * Math.tan(6 * Math.PI / 180);   // above the water level everywhere
    if (kind === 'steep') g += 6 + (x + HALFN) * Math.tan(14 * Math.PI / 180);
    if (kind === 'hill') { const r = Math.hypot(x / 1.25, z); g = lerp(3 + n(x, z), 13 + n(x, z) * .4, 1 - smooth(48, 78, r)); }
    if (river) g = lerp(WL - 1.6, g, smooth(river.hw - 1, river.hw + 7, rd(x, z)));
    if (lake) g = lerp(WL - 2.4, g, smooth(-6, 8, lake.edgeDist(x, z)));
    return Math.max(0, g);
  };
  return { kind, h, rd, river, lake };
}

export function makeWorld(G) {
  const TH = new Float32Array(VN * VN), WLV = new Float32Array(VN * VN).fill(WL), TRD = new Float32Array(VN * VN).fill(999), TRH = new Float32Array(VN * VN).fill(G.river?.hw || 0);
  const vx = i => -HALFN + i, vz = j => -HALFN + j;
  for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { const k = j * VN + i; TH[k] = G.h(vx(i), vz(j)); TRD[k] = G.rd(vx(i), vz(j)); }
  const Wd = { VNX: VN, VNZ: VN, NX: N, NZ: N, ox: -HALFN, oz: -HALFN, cell: 1, sx: N, sz: N, TH, WLV, TRD, TRH, vx, vz };
  Wd.coarseHeightAt = (x, z) => { const fx = clamp(x + HALFN, 0, N - 1e-4), fz = clamp(z + HALFN, 0, N - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VN + i;
    return lerp(lerp(TH[a], TH[a + 1], u), lerp(TH[a + VN], TH[a + VN + 1], u), v); };
  const lakes = G.lake ? [{ edgeDist: G.lake.edgeDist }] : [];
  const water = { lakes, crossings: [], lakeAt: (x, z, pad = 0) => !!G.lake && G.lake.edgeDist(x, z) < pad };
  return { Wd, water };
}

// plan one site: { prefab, ground, seed, params, road (deg the road comes from, null: none) } → { S, P, G, Wd, ra, ms }
export function planOn({ prefab, ground = 'flat', seed = 1, params = {}, road = 90 }) {
  const t0 = performance.now(), G = makeGround(ground, seed), { Wd, water } = makeWorld(G);
  const site = { id: 'test', prefab, name: 'Test', x: 0, z: 0, rot: 0, params };
  const ra = road == null || road === '' ? null : +road * Math.PI / 180;
  const L = { V: { sites: [site], roads: ra == null ? [] : [{ id: 'road', via: ['test', 'test/gate-a', { x: Math.cos(ra) * 100, z: Math.sin(ra) * 100 }] }], mainRoads: [] },
    site: id => id === 'test' ? site : null };
  const probe = makeProbe(Wd, water);
  const S = planSites({ L, probe, noise: NOISE, seed, K: { ...CONFIG.sites, rocktown: { r: 15 } }, water, reserve: {} });
  applyStamps(Wd, water, S.stamps, 60); flattenPads(Wd, S.pads);
  return { S, P: S.byId.test, G, Wd, ra, ms: performance.now() - t0 };
}
