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
  applyStamps(Wd, water, S.stamps, 60); flattenPads(Wd, S.pads, CONFIG.sites.pads, S.ramps);
  return { S, P: S.byId.test, G, Wd, ra, ms: performance.now() - t0 };
}

// The ground check of a planned site on the finished terrain (after the stamps and pads): the lanes (each gate's inner end, or an
// open village's road end, to the centre; the court's gate to the centre) no steeper than laneMax over any 2 units; inside the
// footprint no slope steeper than stepMax (a step: the pads' banks are made for ≤ 35°); every building level on its pad (the
// ground under its footprint within levelTol). → { lane, step, unlevel, flags: [text] } (lane, step in degrees)
export function checkGround(P, Wd, { laneMax = 12, stepMax = 40, levelTol = .15 } = {}) {
  const H = (x, z) => Wd.coarseHeightAt(x, z), deg = t => Math.atan(t) * 180 / Math.PI, out = { lane: 0, step: 0, unlevel: 0, flags: [] };
  if (!P || !P.ring || !P.anchor) return out;
  const KR = P.K.ring, centre = P.anchor('', true)?.[0]?.p, lanes = [];
  const nWays = P.prefab === 'village' && !P.palisade ? 1 : P.gates.length;
  const end = p => P.streetEnd ? P.streetEnd(p) : centre;   // a town's streets end at the market's edge
  for (let i = 0; i < nWays; i++) { const a = P.anchor('gate-' + String.fromCharCode(97 + i), true); if (a) lanes.push([a[0].p, end(a[0].p), 'gate ' + String.fromCharCode(65 + i)]); }
  const cg = P.anchor('court', true); if (cg && P.prefab === 'town') lanes.push([cg[0].p, end(cg[0].p), 'court']);
  for (const [a, b, name] of lanes) { const L = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L; let g = 0, at = 0;
    for (let t = 0; t + 2 <= L; t += .5) { const v = Math.abs(H(a.x + ux * (t + 2), a.z + uz * (t + 2)) - H(a.x + ux * t, a.z + uz * t)) / 2; if (v > g) { g = v; at = t; } }
    out.lane = Math.max(out.lane, deg(g)); if (deg(g) > laneMax) out.flags.push(`lane from ${name}: ${deg(g).toFixed(1)}° at ${at.toFixed(0)} from its end`); }
  // steps inside the footprint
  const sIn = P.prefab === 'town' ? KR.rampart[0] - .5 : P.palisade ? KR.innerReach : -1, c = Wd.cell || 1, reach = P.ring.reach;
  let worst = null;
  for (let z = P.z - reach; z <= P.z + reach; z += c) for (let x = P.x - reach; x <= P.x + reach; x += c) {
    if (P.ring.s(x, z) > sIn) continue;
    const g = Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c);
    if (deg(g) > out.step) { out.step = deg(g); worst = { x, z }; } }
  if (out.step > stepMax) out.flags.push(`a step inside the footprint: ${out.step.toFixed(0)}° at ${(worst.x - P.x).toFixed(0)}, ${(worst.z - P.z).toFixed(0)}`);
  // buildings level on their pads
  const bs = [...(P.houses || []).map(q => ['house', q, q.w, q.d]), ...(P.workshops || []).map(q => ['workshop', q, q.w, q.d]), ...(P.stalls || []).map(q => ['stall', q, q.w, q.d]),
    ...(P.landmarks || []).map(q => [q.name, q, q.w, q.d])];
  if (P.court) { const r = P.court.rects; bs.push(['court hall', r[0], r[0].w - 1.2, r[0].d - .8], ['court granary', r[2], r[2].w - .8, r[2].d - .8], ['court shed', r[3], r[3].w - .8, r[3].d - .8]); }
  // a gate tower stands on a footing sunk into the rampart: no ground above its floor, none below the footing (a gap under it)
  for (const G of P.gates || []) { const p = G.tower || G.crest; bs.push(['gate tower', { x: p.x, z: p.z, ry: Math.atan2(G.dx, G.dz) }, KR.towerHalf * 2, KR.towerHalf * 2, KR.footing ?? 1.5]); }
  out.towerDrop = 0;
  for (const [kind, q, w, d, foot] of bs) { const c2 = Math.cos(q.ry), s2 = Math.sin(q.ry), f0 = H(q.x, q.z); let lo = Infinity, hi = -Infinity;
    // a grid cell inside the footprint (within a cell of its edge the terrain is interpolated with the ground beside it)
    const iw = Math.max(0, w / 2 - c), id = Math.max(0, d / 2 - c);
    for (const fx of [-1, 0, 1]) for (const fz of [-1, 0, 1]) { const lx = fx * iw, lz = fz * id, h = H(q.x + lx * c2 + lz * s2, q.z - lx * s2 + lz * c2); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (foot != null) out.towerDrop = Math.max(out.towerDrop, f0 - lo);
    const bad = foot == null ? hi - lo > levelTol : f0 - lo > foot - .05;   // its sides meet the rampart: ground above the floor there is the bank
    if (bad) { out.unlevel++; if (out.unlevel <= 4) out.flags.push(foot == null ? `${kind} at ${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)} not level: ${(hi - lo).toFixed(2)} across its footprint`
      : `${kind} at ${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)}: a gap under it, the ground ${(f0 - lo).toFixed(2)} below its floor (footing ${foot})`); } }
  if (out.unlevel > 4) out.flags.push(`… ${out.unlevel} buildings not level in all`);
  return out;
}
