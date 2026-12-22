// Test ground for the site prefabs (src/sites/): one site at (0, 0) on synthetic ground, planned as the game's boot does
// (probe → planSites → applyStamps → flattenPads). Shared by the debug page (tools/sites.js) and the checks in Node
// (tools/bake/verify.js), so both see the same plans. No three.js, no DOM.
import { CONFIG } from '../src/config.js';
import { NOISE } from '../src/utils/noise.js';
import { clamp, lerp, smooth } from '../src/utils/math.js';
import { makeProbe } from '../src/sites/probe.js';
import { SMALL_PREFABS, accessRoads, planSites } from '../src/sites/index.js';
import { applyStamps, flattenPads } from '../src/worldgen/elevation.js';
import { nearestOnLine } from '../src/worldgen/geom.js';
import { corners, inRect, rectSegGap, rectsOverlap } from '../src/sites/place.js';
import { stoneLine, runFace } from '../src/sites/stoneWall.js';
import { createWorldData } from '../src/worldgen/world.js';
import { planRoads, roadOpts } from '../src/worldgen/roads.js';
import { addCrossings, inCrossing, riversBetween, stampFord } from '../src/worldgen/crossings.js';
import { siteCrossings, snapCrossing } from '../src/worldgen/water.js';

export const N = 220, HALFN = N / 2, VN = N + 1, WL = 2;   // the test ground: N × N units, 1-unit cells, the water level
export const GROUNDS = ['flat', 'slope', 'steep', 'river', 'lake', 'hill'];
// two more, not among GROUNDS: 'falls', and 'stream': a brook 4 wide in the river's place (a minor river: a road crosses it by a ford)
export const FORD_BED = { widen: CONFIG.layout.ford.widen, depth: CONFIG.terrain.fordDepth, bankWiden: CONFIG.layout.ford.bankWiden };
export const FALL = .02;   // the ground 'falls': the river bank with a river (and its valley) that falls this much per unit toward +x

// the towns with streets (ARCHITECTURE-WORLD.md §9.2, their planned params): the test grounds nearest their places, the directions
// (deg) of the main roads that reach them (north: −90)
export const REAL_TOWNS = {
  'Kamenný Brod': { grounds: ['river', 'slope'], roads: [205, 330, 95], params: { size: 'large', gates: 3, moat: 'river', court: true, urbanCore: true, riverMode: 'bothBanks' } },
  Velenov: { grounds: ['river', 'flat'], roads: [180, 60, -60], params: { size: 'medium', gates: 3, moat: 'river', urbanCore: true } },
  'Dvojhradí': { grounds: ['river', 'flat'], roads: [180, 0, -90, -45], params: { size: 'large', gates: 4, moat: 'river', court: true, urbanCore: true } },
  'Králův Dvůr': { grounds: ['steep', 'slope'], roads: [180, 20], params: { size: 'large', gates: 2, moat: 'none', court: true, urbanCore: true } },
  Erkendela: { grounds: ['lake'], roads: [270], params: { size: 'medium', gates: 2, moat: 'lake' } },
};

// the test ground: heights, the river (distance to its centre line, half width) and the lake
// through (a town with riverMode "bothBanks"): the river runs through the middle instead, in a valley that rises on both sides on
// the slopes; every seed bends it another way
// ext: how far past the ground's edge that river's line runs on (tools/siteWorld.js draws the ground beyond it)
export function makeGround(kind, seed, through = false, ext = 10) {
  const n = (x, z) => NOISE.fbm(x * .03 + seed * 1.7, z * .03 - seed) * 1.2;
  const river = through ? { hw: 4 + seed % 3, line: x => Math.sin(x / (34 + seed % 5 * 6) + seed * 1.3) * (3 + seed % 4 * 2) } : ['river', 'falls', 'stream'].includes(kind) ? { hw: kind === 'stream' ? 2 : 6, line: x => 30 + Math.sin(x / 45) * 5 } : null;   // close enough that a ring meets the bank
  const lake = kind === 'lake' ? { x: 0, z: 52, r: 32 } : null;
  if (lake) lake.edgeDist = (x, z) => Math.hypot(x - lake.x, z - lake.z) - lake.r * (1 + .08 * Math.sin(Math.atan2(z - lake.z, x - lake.x) * 3));
  const wl = kind === 'falls' ? x => WL + .8 + (HALFN - clamp(x, -HALFN, HALFN)) * FALL : () => WL;   // the water level
  if (river) river.pts = Array.from({ length: N + 1 + 2 * ext }, (_, i) => { const x = -HALFN - ext + i; return { x, z: river.line(x), w: river.hw * 2, d: kind === 'stream' ? .9 : 1.6 }; });
  const rd = (x, z) => through ? nearestOnLine(river.pts, x, z).d : river ? Math.abs(z - river.line(x)) : 999;
  const h = (x, z) => {
    let g = 6 + n(x, z);
    if (through) { const t = Math.max(0, rd(x, z) - river.hw - 3); g = 4.5 + n(x, z) * .8 + t * Math.tan((kind === 'slope' ? 5 : kind === 'steep' ? 9 : .6) * Math.PI / 180); }
    else if (kind === 'slope') g += 6 + (x + HALFN) * Math.tan(6 * Math.PI / 180);   // above the water level everywhere
    else if (kind === 'steep') g += 6 + (x + HALFN) * Math.tan(14 * Math.PI / 180);
    else if (kind === 'hill') { const r = Math.hypot(x / 1.25, z); g = lerp(3 + n(x, z), 13 + n(x, z) * .4, 1 - smooth(48, 78, r)); }
    if (kind === 'falls') g += wl(x) - WL; else if (kind === 'stream') g = 4 + (g - 6) * .6;   // low banks: a ford can be made
    if (river) g = lerp(wl(x) - (kind === 'stream' ? .9 : 1.6), g, smooth(river.hw - 1, river.hw + 7, rd(x, z)));
    if (lake) g = lerp(WL - 2.4, g, smooth(-6, 8, lake.edgeDist(x, z)));
    return Math.max(0, g);
  };
  return { kind, seed, through, h, rd, wl, river, lake };
}

// site, given: the crossings in the layer set. A village on both banks gets its ford as the game's world does (worldgen/water.js), its bed cut at once
export function makeWorld(G, site = null, given = []) {
  const TH = new Float32Array(VN * VN), WLV = new Float32Array(VN * VN).fill(WL), TRD = new Float32Array(VN * VN).fill(999), TRH = new Float32Array(VN * VN).fill(G.river?.hw || 0);
  const vx = i => -HALFN + i, vz = j => -HALFN + j;
  for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { const k = j * VN + i; TH[k] = G.h(vx(i), vz(j)); WLV[k] = G.wl(vx(i)); TRD[k] = G.rd(vx(i), vz(j)); }
  const Wd = { VNX: VN, VNZ: VN, NX: N, NZ: N, ox: -HALFN, oz: -HALFN, cell: 1, sx: N, sz: N, TH, WLV, TRD, TRH, vx, vz };
  Wd.coarseHeightAt = (x, z) => { const fx = clamp(x + HALFN, 0, N - 1e-4), fz = clamp(z + HALFN, 0, N - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VN + i;
    return lerp(lerp(TH[a], TH[a + 1], u), lerp(TH[a + VN], TH[a + VN + 1], u), v); };
  const lakes = G.lake ? [{ edgeDist: G.lake.edgeDist }] : [];
  // the river through the middle and its stone bridge (as worldgen/water.js makes them)
  const rivers = [], crossings = []; if (G.river) rivers.push({ id: 'test-river', line: G.river.pts, cls: 'minor', level: G.river.pts.map(p => G.wl(p.x)) });
  let overruled = [];
  if (G.through && site?.prefab === 'village') { const Q = siteCrossings([site], given, rivers); overruled = Q.overruled;
    for (const c of Q.list) if (c.type !== 'none') crossings.push(snapCrossing(rivers, c, { ford: FORD_BED, stoneBridge: CONFIG.layout.stoneBridge })); for (const c of crossings) if (c.type === 'ford') stampFord(Wd, c, FORD_BED); }
  else if (G.through) { const R = rivers[0], q = nearestOnLine(R.line, 0, 0), B = CONFIG.layout.stoneBridge;
    crossings.push({ id: 'test-bridge', type: 'stoneBridge', river: R, cx: q.x, cz: q.z, ax: -q.tz, az: q.tx, tx: q.tx, tz: q.tz, hw: G.river.hw, hl: G.river.hw + B.reach, deckHalf: B.halfWidth, depth: 1.6, level: G.wl(q.x) }); }
  const water = { lakes, rivers, crossings, overruled, lakeAt: (x, z, pad = 0) => !!G.lake && G.lake.edgeDist(x, z) < pad };
  return { Wd, water };
}
export const COUNTRY = -62;   // z of the country road of a camp's test ground: on the camp's own bank

// plan one site: { prefab, ground, seed, params, country (a camp's ground has a road on the camp's own bank for its access road to join), crossings (as in vectors.json: [{ id, type, at: { x, z } }]), forest (the ground covered with forest: only the 3D view and the builders see it), road (deg the road comes from, null: none; a list: a road from each) } → { S, P, G, L, seed, Wd, water, ra, roads, ms }
export function planOn({ prefab, ground = 'flat', seed = 1, params = {}, road = 90, forest = false, country = true, crossings = [] }) {
  const t0 = performance.now(), G = makeGround(ground, seed, params.riverMode === 'bothBanks'), site = { id: 'test', prefab, name: 'Test', x: 0, z: 0, rot: 0, params }, { Wd, water } = makeWorld(G, site, crossings), fords = G.through && prefab === 'village';
  const list = (Array.isArray(road) ? road : road == null || road === '' ? [] : [road]).map(d => +d * Math.PI / 180), ra = list[0] ?? null, far = a => { const p = { x: Math.cos(a) * 100, z: Math.sin(a) * 100 }; if (fords) for (const R of water.rivers) { const q = nearestOnLine(R.line, p.x, p.z), w = R.line[q.seg].w / 2 + 12; if (q.d < w) p.z = q.z + (seed % 2 ? w : -w); } return p; };   // (a road from along the river of a village: on the bank, one or the other by the seed)
  const L = { V: { sites: [site], roads: Array.isArray(road) ? list.map((a, i) => ({ id: 'road-' + i, via: [far(a), 'test'] })) : ra == null ? [] : [...(country && SMALL_PREFABS.includes(prefab) ? [{ id: 'country', via: [{ x: -96, z: COUNTRY }, { x: 0, z: COUNTRY - 4 }, { x: 96, z: COUNTRY }] }] : []), { id: 'road', via: ['test', 'test/gate-a', far(ra)] }], mainRoads: [] },
    site: id => id === 'test' ? site : null };
  for (const c of crossings) if (c.type === 'none') (water.none ||= []).push(c.at); else if (water.rivers.length && !fords) water.crossings.push(snapCrossing(water.rivers, c, { ford: FORD_BED, stoneBridge: CONFIG.layout.stoneBridge }));
  const probe = makeProbe(Wd, water);
  const S = planSites({ L, probe, noise: NOISE, seed, K: { ...CONFIG.sites, rocktown: { r: 15 } }, water, reserve: {} });
  addCrossings(water, S.crossings);   // the bridges of gates that face the river
  applyStamps(Wd, water, S.stamps, 60); flattenPads(Wd, S.pads, CONFIG.sites.pads, S.ramps);
  return { S, P: S.byId.test, probe, G, L, seed, params, forest, Wd, water, ra, roads: list, ms: performance.now() - t0 };
}

// The ground check of a planned site on the finished terrain (after the stamps and pads): the lanes (each gate's inner end, or an
// open village's road end, to the centre; the court's gate to the centre) no steeper than laneMax over any 2 units; inside the
// footprint no slope steeper than stepMax (a step: the pads' banks are made for ≤ 35°); every building level on its pad (the
// ground under its footprint within levelTol). → { lane, step, unlevel, flags: [text] } (lane, step in degrees)
export function checkGround(P, Wd, { laneMax = 12, stepMax = 40, levelTol = .15 } = {}) {
  const H = (x, z) => Wd.coarseHeightAt(x, z), deg = t => Math.atan(t) * 180 / Math.PI, out = { lane: 0, step: 0, unlevel: 0, flags: [] };
  if (!P || !P.ring || !P.anchor || P.camp) return out;   // (a camp: checkCamp)
  const KR = P.K.ring, centre = P.anchor('', true)?.[0]?.p, lanes = [];
  const nWays = P.prefab === 'village' && !P.palisade ? 1 : P.gates.length;
  const end = p => P.streetEnd ? P.streetEnd(p) : centre;   // a town's streets end at the market's edge
  for (let i = 0; i < nWays; i++) { const a = P.anchor('gate-' + String.fromCharCode(97 + i), true); if (a) lanes.push([a[0].p, end(a[0].p), 'gate ' + String.fromCharCode(65 + i)]); }
  const cg = P.anchor('court', true); if (cg && P.prefab === 'town') lanes.push([cg[0].p, end(cg[0].p), 'court']);
  if (P.banks) { lanes.length = 0;   // a village on both banks: its lanes as they bend, from the water's edge at the ford on
    for (const l of P.banks.lanes) { let d = 0; const S = [0]; for (let i = 1; i < l.pts.length; i++) S.push(d += Math.hypot(l.pts[i].x - l.pts[i - 1].x, l.pts[i].z - l.pts[i - 1].z));
      const at = s => { let i = 0; while (i < l.pts.length - 2 && S[i + 1] < s) i++; const t = (s - S[i]) / (S[i + 1] - S[i] || 1), a = l.pts[i], b = l.pts[i + 1]; return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) }; };
      const end = l.kind === 'gate' && P.palisade ? S[1] : d; let g = 0, where = null; for (let s = 0; s + 2 <= end; s += .5) { const p = at(s), q = at(s + 2), v = Math.abs(H(q.x, q.z) - H(p.x, p.z)) / 2; if (v > g) { g = v; where = p; } }   // (through a gate: over the rampart, as every gate)
      if (deg(g) > out.lane) out.lane = deg(g); if (deg(g) > laneMax) out.flags.push(`${l.kind} lane at ${(where.x - P.x).toFixed(0)}, ${(where.z - P.z).toFixed(0)}: ${deg(g).toFixed(1)}°`); } }
  if (P.net) { lanes.length = 0;   // a town on streets: its streets as they bend (every one but the bridge), in 2-unit pieces
    for (const w of P.net.ways) { if (w.kind === 'bridge') continue; for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); if (l < 1.5) continue; const g = Math.abs(H(b.x, b.z) - H(a.x, a.z)) / l;
      if (w.kind === 'side') { out.side = Math.max(out.side || 0, deg(g)); continue; } if (deg(g) > out.lane) { out.lane = deg(g); out.laneAt = `${w.kind} street at ${(a.x - P.x).toFixed(0)}, ${(a.z - P.z).toFixed(0)}`; } } }
    if (out.lane > laneMax) out.flags.push(`${out.laneAt}: ${out.lane.toFixed(1)}°`); }
  for (const [a, b, name] of lanes) { const L = Math.hypot(b.x - a.x, b.z - a.z), ux = (b.x - a.x) / L, uz = (b.z - a.z) / L; let g = 0, at = 0;
    for (let t = 0; t + 2 <= L; t += .5) { const v = Math.abs(H(a.x + ux * (t + 2), a.z + uz * (t + 2)) - H(a.x + ux * t, a.z + uz * t)) / 2; if (v > g) { g = v; at = t; } }
    out.lane = Math.max(out.lane, deg(g)); if (deg(g) > laneMax) out.flags.push(`lane from ${name}: ${deg(g).toFixed(1)}° at ${at.toFixed(0)} from its end`); }
  { let n = 0, at = null; for (let k = 0; k < Wd.TH.length; k++) if (!Number.isFinite(Wd.TH[k])) { n++; at ||= { x: Wd.vx(k % Wd.VNX), z: Wd.vz(Math.floor(k / Wd.VNX)) }; }
    if (n) out.flags.push(`${n} hole${n > 1 ? 's' : ''} in the ground (no height) at ${(at.x - P.x).toFixed(0)}, ${(at.z - P.z).toFixed(0)}`); }
  // steps inside the footprint
  const sIn = P.prefab === 'town' ? KR.rampart[0] - .5 : P.palisade ? KR.innerReach : -1, c = Wd.cell || 1, reach = P.ring.reach;
  let worst = null;
  for (let z = P.z - reach; z <= P.z + reach; z += c) for (let x = P.x - reach; x <= P.x + reach; x += c) {
    if ((P.s || P.ring.s)(x, z) > sIn || (P.river && P.river.clear(x, z) < 8)) continue;   // the river's own banks
    const g = Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c);
    if (deg(g) > out.step) { out.step = deg(g); worst = { x, z }; } }
  if (out.step > stepMax) out.flags.push(`a step inside the footprint: ${out.step.toFixed(0)}° at ${(worst.x - P.x).toFixed(0)}, ${(worst.z - P.z).toFixed(0)}`);
  // buildings level on their pads
  const bs = [...(P.houses || []).filter(q => !q.soft).map(q => ['house', q, q.w, q.d]), ...(P.workshops || []).map(q => ['workshop', q, q.w, q.d]), ...(P.stalls || []).filter(q => !q.soft).map(q => ['stall', q, q.w, q.d]),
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

// the water surface of a planned site at (x, z): a moat's own level, else the world's
export const waterOf = (R, x, z) => { const w = R.S.water(x, z); if (w != null) return w; if (R.Wd.waterBodyLevelAt) return R.Wd.waterBodyLevelAt(x, z); const { WLV } = R.Wd, fx = clamp(x + HALFN, 0, N - 1e-4), fz = clamp(z + HALFN, 0, N - 1e-4), i = fx | 0, j = fz | 0, a = j * VN + i;
  return lerp(lerp(WLV[a], WLV[a + 1], fx - i), lerp(WLV[a + VN], WLV[a + VN + 1], fx - i), fz - j); };

// The checks of a town's water moat, on the finished ground and water surface (independent of the planner's own):
// - a moat that ends near a river or lake is connected to it: no dry gap in the ring of water round the town (walking round outside the
//   wall, every direction crosses the moat, the river or the lake; let off: a gate that faces the water, an open lake waterfront; a moat of its
//   own far from any water may have dry, silted stretches on a slope: counted, not flagged), and
//   no part of the moat within gapMax of open water that it does not flow into;
// - the water levels match at every join: nowhere on the connected water round the town do two places .5 apart differ by
//   levelTol (moat against river, and along the moat: no step, no fall);
// - the moat is water for walking: with the gates shut nobody gets out of the town; with them open every gate leads out.
// R: a plan of planOn, or { P, S, Wd, water } of the game's world
// → { joined, joins, gaps, step (the largest level difference), levels: [lowest, highest] of the moat, flags: [text] } or null (no water moat)
export function checkMoat(R, { gapMax = 3, levelTol = .05 } = {}) {
  const { P, S, Wd, water } = R; if (P?.prefab !== 'town' || !P.wet) return null;
  const out = { joined: false, joins: 0, gaps: 0, step: 0, levels: [Infinity, -Infinity], flags: [] }, flag = t => { if (out.flags.length < 10) out.flags.push(t); }, KR = P.K.ring, TAU = Math.PI * 2;
  const half = Math.ceil(P.ring.reach + KR.lip + 26), c = .5, n = Math.round(2 * half / c), x0 = P.x - half, z0 = P.z - half, X = k => x0 + (k % n + .5) * c, Z = k => z0 + (Math.floor(k / n) + .5) * c, idx = (x, z) => { const i = Math.floor((x - x0) / c), j = Math.floor((z - z0) / c); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const at = k => `${(X(k) - P.x).toFixed(0)}, ${(Z(k) - P.z).toFixed(0)}`, H = Wd.coarseHeightAt, reach = P.ring.reach + KR.lip + 24;
  // cells: 0 dry, 1 the moat's water, 2 the river's or a lake's
  const kind = new Uint8Array(n * n), lv = new Float32Array(n * n), s = new Float32Array(n * n).fill(99);
  const inWd = (x, z) => x > Wd.ox && z > Wd.oz && x < Wd.ox + Wd.sx && z < Wd.oz + Wd.sz, open = (x, z) => { const k = Math.round((z - Wd.oz) / Wd.cell) * Wd.VNX + Math.round((x - Wd.ox) / Wd.cell); return Wd.TRD[k] < 900 && Wd.TRD[k] < Wd.TRH[k] + .5 || water.lakes.some(l => l.edgeDist(x, z) < .5); };
  for (let k = 0; k < n * n; k++) { const x = X(k), z = Z(k); if (Math.hypot(x - P.x, z - P.z) > reach || !inWd(x - 1, z - 1) || !inWd(x + 1, z + 1)) continue; s[k] = P.ring.s(x, z); lv[k] = waterOf(R, x, z);
    if (H(x, z) < lv[k] - .03) { kind[k] = open(x, z) ? 2 : 1; if (kind[k] === 1 && s[k] > 0 && s[k] < KR.lip) { out.levels[0] = Math.min(out.levels[0], lv[k]); out.levels[1] = Math.max(out.levels[1], lv[k]); } } }
  // the water connected with the river or lake; the joins: where the moat leaves it (3 units off: a strip of shallows along a bank is no moat)
  const flow = new Uint8Array(n * n), q = []; for (let k = 0; k < n * n; k++) if (kind[k] === 2) { flow[k] = 1; q.push(k); }
  const nb = k => [k % n < n - 1 ? k + 1 : -1, k % n ? k - 1 : -1, k + n < n * n ? k + n : -1, k - n]; const touch = new Set();
  while (q.length) { const k = q.pop(); for (const m of nb(k)) { if (m < 0 || !kind[m]) continue; if (!flow[m]) { flow[m] = 1; q.push(m); } } }
  let ring = []; const off = new Uint8Array(n * n); for (let k = 0; k < n * n; k++) if (kind[k] === 2) { off[k] = 1; ring.push(k); }
  for (let d = 1; d <= 3 / c; d++) { const next = []; for (const k of ring) for (const m of nb(k)) if (m >= 0 && kind[m] && !off[m]) { off[m] = 1; next.push(m); } ring = next; } for (const k of ring) if (s[k] > 0) touch.add(k);
  const left = new Set(touch); while (left.size) { const st = [left.values().next().value]; left.delete(st[0]); out.joins++; while (st.length) { const k = st.pop(); for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const m = k + a + b * n; if (left.delete(m)) st.push(m); } } }
  const beside = kind.some((v, k) => v === 2 && s[k] > 0 && s[k] < KR.lip + gapMax);   // a river or lake runs by the moat
  out.joined = out.joins > 0;
  // the levels
  let worst = -1; for (let k = 0; k < n * n; k++) if (kind[k]) for (const m of [nb(k)[0], nb(k)[2]]) if (m >= 0 && kind[m]) { const d = Math.abs(lv[k] - lv[m]); if (d > out.step) { out.step = d; worst = k; } }
  if (out.step >= levelTol) flag(`moat: the water steps by ${out.step.toFixed(2)} at ${at(worst)}`);
  // moat water that does not flow into open water close by
  { let b = null; for (let k = 0; k < n * n; k++) if (kind[k] === 1 && !flow[k] && s[k] > 0 && s[k] < KR.lip) { const r = Math.ceil(gapMax / c); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const m = k + i + j * n; if (kind[m] !== 2) continue; const d = Math.hypot(i, j) * c; if (d <= gapMax && (!b || d < b.d)) b = { d, k }; } }
    if (b) flag(`moat: ${b.d.toFixed(1)} from open water at ${at(b.k)}, not connected`); }
  // round the town
  const M = 1440, dry = Array.from({ length: M }, (_, i) => { const a = i / M * TAU, F = P.ring.frame(a); for (let t = 0; t <= KR.lip + 1; t += .25) { const p = F.at(t), k = idx(p.x, p.z); if (k >= 0 && kind[k]) return 0; }
    if (P.gates.some(G => !G.ditch && Math.abs(-(F.P.x - G.P.x) * G.dz + (F.P.z - G.P.z) * G.dx) < 7 && Math.hypot(F.P.x - G.P.x, F.P.z - G.P.z) < 12)) return 0;
    return P.ring.side(a).lake > .4 ? 0 : 1; });
  for (let i = 0; i < M; i++) if (dry[i] && !dry[(i + M - 1) % M]) { let e = i; while (dry[e % M] && e < i + M) e++; out.gaps++; if (!beside) continue; const a = i / M * TAU, F = P.ring.frame(a); flag(`moat: a dry gap of ${((e - i) / M * TAU * P.ring.R(a)).toFixed(1)} at ${(F.P.x - P.x).toFixed(0)}, ${(F.P.z - P.z).toFixed(0)}`); }
  // walking
  const bridge = P.net?.bridge, onBridge = (x, z) => { if (!bridge) return false; const [a, b] = bridge.ends, l = Math.hypot(b.x - a.x, b.z - a.z), t = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l; return t > -.3 && t < l + .3 && Math.abs(-(x - a.x) * (b.z - a.z) + (z - a.z) * (b.x - a.x)) / l < bridge.hw; };
  const free = new Uint8Array(n * n); for (let k = 0; k < n * n; k++) { if (s[k] === 99) continue; const x = X(k), z = Z(k), w = S.walk(x, z); let b = H(x, z) < lv[k] + .1 || Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c) > Math.tan(35 * Math.PI / 180); if (w >= 0) b = !!w; free[k] = !b || onBridge(x, z) ? 1 : 0; }
  const from = P.market || P, flood = shut => { const seen = new Uint8Array(n * n), st = []; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const k = idx(from.x + a, from.z + b); if (free[k] && !seen[k]) { seen[k] = 1; st.push(k); } } while (st.length) { const k = st.pop(); for (const m of nb(k)) if (m >= 0 && free[m] && !seen[m] && !(shut && P.gates.some(G => Math.hypot(X(m) - G.tower.x, Z(m) - G.tower.z) < 3.4))) { seen[m] = 1; st.push(m); } } return seen; };
  const inside = flood(true), all = flood(false); let leak = -1; for (let k = 0; k < n * n && leak < 0; k++) if (inside[k] && s[k] > KR.lip + 4 && !(P.ring.side(Math.atan2(Z(k) - P.z, X(k) - P.x)).lake > .3)) leak = k;
  if (leak >= 0) flag(`moat: a way out of the town beside the gates, near ${at(leak)}`);
  P.gates.forEach((G, i) => { let ok = !G.ditch && [4, 6, 8, 10, 12, 14, 16, 18].some(t => { const k = idx(G.P.x + G.dx * t, G.P.z + G.dz * t); return k >= 0 && kind[k]; });   // a landing on the water
     for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) { const k = idx(G.outer.x + a * c, G.outer.z + b * c); if (k >= 0 && all[k] && Math.hypot(a, b) * c <= 4 && s[k] > P.K.ring.bridge.to - .3) ok = true; } if (!ok) flag(`moat: gate ${String.fromCharCode(65 + i)} does not lead out over it`); });
  return out;
}

// The check of a town's stone wall (params.wall "stone", src/sites/stoneWall.js) on the finished ground:
// - all along it the face's foot lies in the ground, at least minFace of it stands clear, the rampart's earth does not come through the
//   face above its foot, and the wall-walk behind it is neither under the earth nor, at its inner edge, more than walkGap above it (its posts reach that far);
// - it is closed: every direction meets the stone face, a gate's cheeks, a corner tower, the stakes in the river's shallows or a waterfront;
// - every gate's passage is level enough for a cart and as wide as the plan says, from its inner to its outer end.
// → { length, runs, face: [least, greatest visible height], flags: [text] } or null (no stone wall)
export function checkWall(R, { minFace = 1.1, walkGap = 2.2 } = {}) {
  const { P, S, Wd } = R; if (P?.wall !== 'stone') return null;
  const K = P.K.stone, KF = K.face, H = Wd.coarseHeightAt, line = stoneLine(P, H), out = { length: 0, runs: line.runs.length, face: [Infinity, -Infinity], flags: [] }, seen = {};
  const at = p => `${(p.x - P.x).toFixed(0)}, ${(p.z - P.z).toFixed(0)}`, worst = (k, v, text) => { if (!(k in seen) || v > seen[k].v) seen[k] = { v, text, n: (seen[k]?.n || 0) + 1 }; else seen[k].n++; };
  for (const run of line.runs) { const F = runFace(run, KF); out.length += F.L;
    for (let u = .3; u <= F.L - .3; u += .4) { const y0 = F.y0(u), y1 = F.y1(u), p = F.point(u, 0), h = s => { const q = F.point(u, s); return H(q.x, q.z); }, g = h(KF.foot + .1); let face = 0, clear = false;
      for (let t = 0; t < .96; t += .05) { const y = lerp(y0, y1, t), e = h(lerp(KF.foot, KF.top, t)) - y; if (!clear) { if (e < -.02) { clear = true; face = y1 - y; } } else if (e > .05) worst('earth', e, `the earth comes ${e.toFixed(2)} through its face at ${at(p)}`); }
      out.face[0] = Math.min(out.face[0], face); out.face[1] = Math.max(out.face[1], face);
      if (g < y0 - .02) worst('foot', y0 - g, `its foot hangs ${(y0 - g).toFixed(2)} above the ground at ${at(p)}`);
      if (face < minFace && P.sideAt(F.angle(u)).wall > .9) worst('low', -face, `only ${face.toFixed(2)} of it stands clear at ${at(p)}`);
      if (F.walk(u)) for (const s of [(K.walk.from + K.walk.to) / 2, K.walk.to]) { const e = h(s) - y1; if (e > .16) worst('walk', e, `the wall-walk lies ${e.toFixed(2)} under the earth at ${at(p)}`); else if (s === K.walk.to && -e > walkGap && u > 1.6 && u < F.L - 1.6) worst('gap', -e, `the wall-walk hangs ${(-e).toFixed(2)} over the rampart at ${at(p)}`); } } }
  for (const q of line.samples) { if (q.on || q.stakes || q.lat <= K.gate.outer + .1 || P.sideAt(q.a).wall <= .5) continue; const p = q.F.P;
    if (!(P.corners || []).some(c => Math.hypot(c.x - p.x, c.z - p.z) < P.K.bothBanks.corner.half + .3)) worst('open', 1, `a hole in the wall at ${at(p)}`); }
  for (const [i, G] of P.gates.entries()) { const PH = P.K.ring.passageHalf, from = K.gate.from, to = G.ditch ? .4 : -.5, x = (s, l) => [G.P.x + G.dx * s - G.dz * l, G.P.z + G.dz * s + G.dx * l], name = 'gate ' + String.fromCharCode(65 + i); let step = 0, shut = null;
    for (let s = from; s <= to - .5; s += .25) for (const l of [-PH + .3, 0, PH - .3]) { const a = x(s, l), b = x(s + .5, l); step = Math.max(step, Math.abs(H(...b) - H(...a)) / .5); if (S.walk(...a) === 1) shut = s; }
    if (step > Math.tan((P.terrace.natural ? 22 : 14) * Math.PI / 180)) out.flags.push(`wall: ${name}: ${(Math.atan(step) * 180 / Math.PI).toFixed(0)}° in its passage`); if (shut != null) out.flags.push(`wall: ${name}: its passage is blocked at ${shut.toFixed(1)}`); }
  for (const { text, n } of Object.values(seen)) out.flags.push(`wall: ${text}${n > 1 ? ` (${n} places)` : ''}`);
  return out;
}

// The checks of a work camp (the prefabs lumbercamp and charcoal, src/sites/camp.js) on the finished ground, independent of the planner's own tests:
// - everything it planned stands on dry ground in its clearing, no two things overlap (their footprints sampled every .2); what has a level
//   pad is level, what has none lies on even ground no steeper than tilt (a stump, a barrel, the block: they stand upright, 35°); the clearing itself nowhere steeper than stepMax;
// - all its anchors are there, dry, clear of every thing, and can be walked to from the way in, which leads on out of the clearing;
// - it is what the params asked for: the shelter, the number of kilns, of which one is being built and one opened;
// - the forest is kept out of the clearing and left alone beyond it.
// → { things, overlaps, tilt (the steepest a thing lies, deg), step, anchors, flags: [text] } or null (not a camp)
export function checkCamp(R, { tilt = 20, stepMax = 40, levelTol = .17 } = {}) {
  const { P, S, Wd } = R, par = R.params || {}; if (!P?.camp) return null;
  const H = Wd.coarseHeightAt, out = { things: 0, overlaps: 0, tilt: 0, step: 0, anchors: 0, flags: [] }, flag = t => { if (out.flags.length < 12) out.flags.push('camp: ' + t); }, at = q => `${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)}`, deg = t => Math.atan(t) * 180 / Math.PI;
  const T = [P.fire, ...P.items], half = q => q.r ? [q.r, q.r] : [q.w / 2, q.d / 2], toW = (q, lx, lz) => { const c = Math.cos(q.ry || 0), s = Math.sin(q.ry || 0); return [q.x + lx * c + lz * s, q.z - lx * s + lz * c]; };
  const inside = (q, x, z, pad = 0) => { if (q.r) return Math.hypot(x - q.x, z - q.z) < q.r + pad; const c = Math.cos(q.ry), s = Math.sin(q.ry), dx = x - q.x, dz = z - q.z; return Math.abs(dx * c - dz * s) < q.w / 2 + pad && Math.abs(dx * s + dz * c) < q.d / 2 + pad; };
  const cells = q => { const [a, b] = half(q), o = []; for (let x = -a; x <= a + 1e-6; x += Math.min(.2, a / 2)) for (let z = -b; z <= b + 1e-6; z += Math.min(.2, b / 2)) if (!q.r || Math.hypot(x, z) <= q.r) o.push(toW(q, x, z)); return o; };
  for (const q of T) { out.things++; const C = cells(q), name = `${q.state ? q.state + ' ' : ''}${q.kind} at ${at(q)}`; let lo = Infinity, hi = -Infinity;
    if (C.some(([x, z]) => H(x, z) < waterOf(R, x, z) + .2)) flag(`${name} stands in the water`);
    if (C.some(([x, z]) => P.ring.s(x, z) > 3.2)) flag(`${name} stands outside the clearing`);
    for (const o of T) if (o !== q && T.indexOf(o) > T.indexOf(q) && Math.hypot(o.x - q.x, o.z - q.z) < 12 && C.some(([x, z]) => inside(o, x, z))) { out.overlaps++; flag(`${name} overlaps the ${o.kind} at ${at(o)}`); }
    for (const [x, z] of C) { const h = H(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (q.pad) { if (hi - lo > levelTol) flag(`${name} not level: ${(hi - lo).toFixed(2)}`); continue; }
    const [a, b] = half(q), h = (x, z) => H(...toW(q, x, z)), sx = (h(a, 0) - h(-a, 0)) / (2 * a), sz = (h(0, b) - h(0, -b)) / (2 * b), g = deg(Math.hypot(sx, sz)), m = (h(a, 0) + h(-a, 0) + h(0, b) + h(0, -b)) / 4; if (!q.r) out.tilt = Math.max(out.tilt, g); if (g > (q.r ? 35 : tilt)) flag(`${name} lies on a ${g.toFixed(0)}° slope`);
    const off = Math.max(...C.map(([x, z]) => { const c = Math.cos(q.ry), s = Math.sin(q.ry), dx = x - q.x, dz = z - q.z; return Math.abs(H(x, z) - m - (dx * c - dz * s) * sx - (dx * s + dz * c) * sz); })); if (off > (q.kind === 'felled' ? .4 : .3)) flag(`${name}: uneven ground, ${off.toFixed(2)} off its bed`); }
  // the clearing's ground, and the forest
  const rch = P.ring.reach + 2; for (let z = P.z - rch; z <= P.z + rch; z += 1) for (let x = P.x - rch; x <= P.x + rch; x += 1) { if (P.ring.s(x, z) > 0) continue; const g = deg(Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2); if (g > out.step) out.step = g; }
  if (out.step > stepMax) flag(`${out.step.toFixed(0)}° steep inside the clearing`);
  for (let a = 0; a < 6.28; a += .35) { const F = P.ring.frame(a), i = F.at(-1.5), o = F.at(P.K.forest[1] + 3); if (S.forest(i.x, i.z) > .02 || !S.treeOut(i.x, i.z)) { flag('the forest grows into the clearing'); break; } if (P.forest(o.x, o.z) < .98 && Math.hypot(o.x - P.x, o.z - P.z) > P.ring.reach + P.K.forest[1]) { flag('the clearing reaches past its edge'); break; } }
  // the anchors
  const c = .5, n = Math.ceil(rch * 2 / c) + 24, x0 = P.x - n * c / 2, z0 = P.z - n * c / 2, idx = (x, z) => Math.floor((z - z0) / c) * n + Math.floor((x - x0) / c), st = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) { const x = x0 + (k % n + .5) * c, z = z0 + (Math.floor(k / n) + .5) * c; st[k] = T.some(q => inside(q, x, z, .35)) || S.walk(x, z) === 1 || H(x, z) < waterOf(R, x, z) + .1 || Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c) > Math.tan(35 * Math.PI / 180) || k % n === 0 || k % n === n - 1 || k < n || k >= n * n - n ? 1 : 0; }
  const E = P.anchors?.entrance, seen = new Uint8Array(n * n); if (E) { const q = [idx(E.x, E.z)]; seen[q[0]] = 1; while (q.length) { const k = q.pop(); for (const d of [1, -1, n, -n]) if (!st[k + d] && !seen[k + d]) { seen[k + d] = 1; q.push(k + d); } } }
  for (const name of ['npc', 'npc2', 'questItem', 'campfire', 'entrance']) { const A = P.anchors?.[name]; if (!A || ![A.x, A.z, A.ry].every(Number.isFinite)) { flag(`no anchor "${name}"`); continue; } out.anchors++;
    if (H(A.x, A.z) < waterOf(R, A.x, A.z) + .2) flag(`anchor "${name}" is in the water`);
    if (name === 'campfire') { if (!Array.from({ length: 16 }, (_, i) => i / 16 * 6.283).some(a => seen[idx(A.x + Math.cos(a) * (P.fire.r + .8), A.z + Math.sin(a) * (P.fire.r + .8))])) flag('the fire cannot be reached'); continue; }
    const hit = T.find(q => inside(q, A.x, A.z, .3)); if (hit) flag(`anchor "${name}" stands in the ${hit.kind}`); else if (!seen[idx(A.x, A.z)]) flag(`anchor "${name}" cannot be reached from the way in`); }
  if (E) { const F = P.ring.frame(Math.atan2(E.z - P.z, E.x - P.x)), o = F.at(5); if (!seen[idx(o.x, o.z)]) flag('the way in does not lead out of the clearing'); }
  // what the params asked for
  const K = P.items.filter(q => q.kind === 'kiln'), has = k => P.items.some(q => q.kind === k);
  if (P.prefab === 'charcoal') { const want = par.kilns ?? K.length, no = s => K.filter(q => q.state === s).length; if (K.length !== want || K.length < 3 || K.length > 5) flag(`${K.length} kilns, asked for ${want}`); if (no('built') !== 1 || no('opened') !== 1 || no('burning') !== K.length - 2) flag('the kilns are not one built, one opened and the rest burning'); if (!has('hut')) flag('no hut'); }
  else { const sh = has('hut') ? has('tent') ? 'both' : 'hut' : has('tent') ? 'tent' : 'none'; if (sh !== (par.shelter ?? P.shelter)) flag(`shelter: ${sh}, asked for ${par.shelter ?? P.shelter}`); for (const k of ['stack', 'felled', 'block', 'sawhorse', 'cart']) if (!has(k)) flag(`no ${k}`); }
  if (par.size && par.size !== P.size) flag(`size ${P.size}, asked for ${par.size}`);
  return out;
}

// The checks of a village's layout and the water, on the finished ground (R: a plan of planOn, or { P, S, Wd, water, probe } of the game's world;
// the walk over the ford is checked on the walk grid: tools/roadChecks.js):
// - nothing that was dry before the site's stamps lies under water now, and the bed of the river is as it was;
// - no building, yard, garden, well, fire pit, field or lane lies lower than margin over the water there (a lane in the ford's own shallows may);
// - no two of them overlap, no lane runs through one;
// on both banks also: one ford and no other crossing inside; the houses on both banks, the smaller at least a third (two of four and more); the
// green, the well and the fire pit on one bank by the ford; on each bank a lane from the ford, houses along its lanes.
// → { things, low, flooded, bed, overlaps, banks: [n, n] | null, flags: [text] } or null (no village)
export function checkVillage(R, { margin = .4 } = {}) {
  const { P, Wd, water, probe } = R; if (P?.prefab !== 'village') return null;
  const out = { things: 0, low: 0, flooded: 0, bed: 0, overlaps: 0, banks: null, flags: [] }, H = Wd.coarseHeightAt, at = q => `${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)}`, n = {}, flag = (kind, t) => { n[kind] = (n[kind] || 0) + 1; if (n[kind] <= 3) out.flags.push('village: ' + t); };
  const wlAt = (x, z) => waterOf(R, x, z), fords = water.crossings.filter(c => c.river && c.type === 'ford');
  // the ground against the ground before the stamps
  if (probe) { const r = P.reach; let f0 = null, b0 = null;
    for (let z = Math.ceil(P.z - r); z <= P.z + r; z++) for (let x = Math.ceil(P.x - r); x <= P.x + r; x++) { if (probe.edge(x, z) < 2) continue; const h0 = probe.h(x, z), h = H(x, z), wl = wlAt(x, z);
      if (h0 >= wl && h < wl - .02) { out.flooded++; f0 ||= { x, z }; } else if (h0 < wl - .05 && Math.abs(h - h0) > .05) { out.bed++; b0 ||= { x, z, d: h - h0 }; } }
    if (out.flooded) flag('flood', `${out.flooded} places that were dry lie under water, at ${at(f0)}`); if (out.bed) flag('bed', `the bed of the water is changed at ${out.bed} places, by ${b0.d.toFixed(2)} at ${at(b0)}`); }
  const C = P.court?.rects, B = [...(P.houses || []).map(q => [`${q.type} house`, q]), ...(C ? ['court hall', 'court yard', 'court granary', 'court shed'].map((k, i) => [k, C[i]]) : []), ...(P.landmarks || []).map(q => ['landmark', q]), ...(P.gardens || []).map(q => ['garden', q]), ...(P.logStacks || []).map(q => ['log stack', q]),
    ...(P.well ? [['well', { ...P.well, w: 1.9, d: 1.9, ry: 0 }]] : []), ...(P.firePit ? [['fire pit', { ...P.firePit, w: 2, d: 2, ry: 0 }]] : []), ...(P.hitch ? [['hitching post', { x: P.hitch.x, z: P.hitch.z, w: P.K.hitching.w, d: 1, ry: Math.atan2(-Math.cos(P.hitch.th), -Math.sin(P.hitch.th)) }]] : []),
    ...(P.pits || []).map(q => ['storage pit', { ...q, w: 2.2, d: 2.2, ry: q.ry || 0 }]), ...(P.dummies || []).map(([x, z]) => ['dummy', { x, z, w: .8, d: .8, ry: 0 }]), ...(P.fields || []).map(q => ['field', q])];
  out.things = B.length; const wide = (x, z) => fords.some(c => inCrossing(c, x, z, 1));   // the ford and the foot of its ways up
  for (const [k, q] of B) { let lo = Infinity, p0; const c = Math.cos(q.ry), s = Math.sin(q.ry); for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const lx = (i / 4 - .5) * q.w, lz = (j / 4 - .5) * q.d, x = q.x + lx * c + lz * s, z = q.z - lx * s + lz * c, d = H(x, z) - wlAt(x, z); if (d < lo) { lo = d; p0 = { x, z }; } }
    if (lo < margin) { out.low++; flag('low', `${k} at ${at(q)}: ${lo < 0 ? `${(-lo).toFixed(2)} under` : `only ${lo.toFixed(2)} over`} the water`); } }
  for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const [a, p] = B[i], [b, q] = B[j]; if (a.startsWith('court') && b.startsWith('court')) continue; if (Math.hypot(p.x - q.x, p.z - q.z) < 34 && rectsOverlap(p, q, -.02)) { out.overlaps++; flag('over', `${a} at ${at(p)} overlaps ${b} at ${at(q)}`); } }
  if (!P.banks) { if (R.params?.riverMode === 'bothBanks') flag('plan', 'planned on one bank'); return out; }
  const K2 = P.banks, F = K2.ford, bank = q => riversBetween([F.river], K2.C, q).length ? 1 : 0;   // 0: the green's
  for (const l of K2.lanes) for (let i = 0; i + 1 < l.pts.length; i++) { const a = l.pts[i], b = l.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); for (let t = 0; t <= L; t += .5) { const x = lerp(a.x, b.x, t / L), z = lerp(a.z, b.z, t / L), d = H(x, z) - wlAt(x, z); if (d < margin && !wide(x, z)) { out.low++; flag('lane', `${l.kind} lane at ${at({ x, z })}: ${d.toFixed(2)} over the water`); break; } }
    for (const [k, q] of B) if (rectSegGap(q, a, b) < l.hw - .01) { out.overlaps++; flag('lanes', `${l.kind} lane through ${k} at ${at(q)}`); } }
  if (F.type !== 'ford') flag('ford', `its crossing is a ${F.type}`); for (const c of water.crossings) if (c !== F && c.id !== F.id && c.river && !c.gate && Math.hypot(c.cx - P.x, c.cz - P.z) < P.R + 4) flag('ford', `one more crossing inside it: ${c.id} (${c.type})`);
  out.banks = [0, 0]; for (const h of P.houses) out.banks[bank(h)]++; const all = P.houses.length, least = all < 2 ? 0 : all < 4 ? 1 : Math.max(2, Math.ceil(all / 3)); if (Math.min(...out.banks) < least) flag('banks', `houses on the banks ${out.banks.join(' + ')}: at least ${least} on each`);
  for (const [k, q] of [['well', P.well], ['fire pit', P.firePit]]) if (!q) flag('green', `no ${k}`); else if (bank(q) || Math.hypot(q.x - K2.C.x, q.z - K2.C.z) > P.K.green + 1) flag('green', `the ${k} at ${at(q)} is not on the green`);
  if (Math.hypot(K2.C.x - F.cx, K2.C.z - F.cz) > F.hl + 26) flag('green', 'the green is far from the ford');
  for (const s of [0, 1]) if (!K2.lanes.some(l => l.kind === 'ford' && bank(l.pts[1]) === s)) flag('banks', 'no lane from the ford on one of the banks');
  for (const h of P.houses) if (Math.min(...K2.lanes.flatMap(l => l.pts.slice(1).map((p, i) => rectSegGap(h, l.pts[i], p)))) > 20) flag('far', `${h.type} house at ${at(h)} is far from any lane`);
  return out;
}

// The checks of a town built along streets (params.urbanCore, riverMode "bothBanks"), independent of the planner's own tests:
// - no building (houses, sheds, workshops, landmarks, the court's, the corner towers) reaches onto a street or square: its footprint
//   sampled every .25 against the streets' centre lines and widths; no two buildings overlap;
// - every row house faces its street: straight out of its door there is a street or square within 5 units with no building between,
//   and its front stands square to the street (within 30° of the nearest one's direction, or at a square);
// - on a grid of .5 (buildings, walls, water, the court's fence blocked) one can walk from the market to every gate's inner and outer
//   end; without the bridge the other bank's gates cannot be reached at all; with the gates shut nothing inside can be reached from
//   outside; the roads (planRoads, one from each direction in R.roads) come in through a gate and reach the market along the streets.
// → { rows, facing, overlaps, streetHits, coverage, unreached, flags: [text] }
export function checkTown(R) {
  const { P, S, Wd, water } = R, out = { rows: 0, facing: 0, overlaps: 0, streetHits: 0, coverage: 0, unreached: 0, flags: [] }; if (!P?.net) return out;
  const net = P.net, H = Wd.coarseHeightAt, at = q => `${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)}`, flag = t => { if (out.flags.length < 12) out.flags.push(t); };
  const toStreet = (x, z) => { let d = 99, seg = null; for (const w of net.ways) for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], sx = b.x - a.x, sz = b.z - a.z, t = clamp(((x - a.x) * sx + (z - a.z) * sz) / (sx * sx + sz * sz || 1e-9), 0, 1), e = Math.hypot(x - a.x - sx * t, z - a.z - sz * t) - lerp(w.hw[i], w.hw[i + 1], t); if (e < d) { d = e; seg = [a, b]; } } return { d, seg }; };
  // where streets meet, a front may stand square to any of those before it: the least |cos| of the angle between the front's
  // direction and a street within .6 of the point
  const squareTo = (x, z, fx, fz) => { let m = 1; for (const w of net.ways) for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], sx = b.x - a.x, sz = b.z - a.z, l = Math.hypot(sx, sz) || 1, t = clamp(((x - a.x) * sx + (z - a.z) * sz) / (l * l), 0, 1); if (Math.hypot(x - a.x - sx * t, z - a.z - sz * t) - lerp(w.hw[i], w.hw[i + 1], t) < .6) m = Math.min(m, Math.abs(sx * fx + sz * fz) / l); } return m; };
  const inPoly = (x, z, V) => { let c = false; for (let i = 0, j = V.length - 1; i < V.length; j = i++) if ((V[i].z > z) !== (V[j].z > z) && x < (V[j].x - V[i].x) * (z - V[i].z) / (V[j].z - V[i].z) + V[i].x) c = !c; return c; };
  const onSquare = (x, z) => inPoly(x, z, net.market.poly) || net.squares.some(q => Math.hypot(x - q.x, z - q.z) < q.r);
  const B = [...P.houses.map(q => ['house', q]), ...P.sheds.map(q => ['shed', q]), ...P.workshops.map(q => ['workshop', q]), ...P.landmarks.map(q => ['landmark', q]), ...P.corners.map(q => ['corner tower', { ...q, w: 2.7, d: 2.7 }]),
    ...(P.court ? P.court.rects.filter((_, i) => i !== 1).map(q => ['court building', q]) : [])];
  for (const [k, q] of B) { let hit = false; const c = Math.cos(q.ry), s = Math.sin(q.ry);
    for (let lx = -q.w / 2; lx <= q.w / 2 + 1e-6 && !hit; lx += Math.min(.25, q.w / 8)) for (let lz = -q.d / 2; lz <= q.d / 2 + 1e-6; lz += Math.min(.25, q.d / 8)) { const x = q.x + lx * c + lz * s, z = q.z - lx * s + lz * c; if (toStreet(x, z).d < -.01 || onSquare(x, z)) { hit = true; break; } }
    if (hit) { out.streetHits++; flag(`${k} at ${at(q)} stands on a street`); } }
  for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const p = B[i][1], q = B[j][1]; if (Math.hypot(p.x - q.x, p.z - q.z) > 24 || (B[i][0] === 'court building' && B[j][0] === 'court building')) continue; if (rectsOverlap(p, q, -.02)) { out.overlaps++; flag(`${B[i][0]} at ${at(p)} overlaps ${B[j][0]} at ${at(q)}`); } }
  for (const h of P.houses) { if (!h.row) continue; out.rows++; const fx = Math.sin(h.ry), fz = Math.cos(h.ry); let got = null, why = 'no street before its door';
    for (let t = .05; t <= 5; t += .1) { const x = h.x + fx * (h.d / 2 + t), z = h.z + fz * (h.d / 2 + t); if (B.some(([, q]) => q !== h && inRect(x, z, q))) { if (!got) why = 'a building before its door'; break; } if (onSquare(x, z)) { got = 'square'; break; } const N = toStreet(x, z); if (N.d <= 0 && !got) got = { ...N, x, z }; }
    if (got && got !== 'square') { const [a, b] = got.seg, l = Math.hypot(b.x - a.x, b.z - a.z), dot = Math.min(Math.abs((b.x - a.x) / l * fx + (b.z - a.z) / l * fz), squareTo(got.x, got.z, fx, fz)); if (dot > Math.sin(30 * Math.PI / 180) && toStreet(h.x + fx * (h.d / 2 + .3), h.z + fz * (h.d / 2 + .3)).d > .8) { why = `turned ${(Math.asin(Math.min(1, dot)) * 180 / Math.PI).toFixed(0)}° from its street`; got = null; } }
    if (got) out.facing++; else flag(`row house at ${at(h)}: ${why}`); }
  // how closed the core's rows are: the share of the street sides with a house front within 2 units of the street's edge
  { let n = 0, k = 0; for (const w of net.ways) { if (w.kind === 'bridge') continue; for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, x = (a.x + b.x) / 2, z = (a.z + b.z) / 2; if (Math.hypot(x - P.x, z - P.z) > .55 * P.ring.R(Math.atan2(z - P.z, x - P.x)) || onSquare(x, z) || (P.river && P.river.clear(x, z) < 12)) continue;
      for (const s of [1, -1]) { const nx = -(b.z - a.z) / l * s, nz = (b.x - a.x) / l * s, r = w.hw[i] + 1, px = x + nx * r, pz = z + nz * r; if (net.ways.some(o => o !== w && o.pts.some(p => Math.hypot(p.x - px, p.z - pz) < 2.4)) || (P.court && P.court.fenceIn(px, pz, 3))) continue; n++; if ([0, .8, 1.6, 2.4].some(e => [...P.houses, ...P.closers].some(h => inRect(x + nx * (w.hw[i] + e), z + nz * (w.hw[i] + e), h, .3)))) k++; } } }
    out.coverage = n ? k / n : 1; }
  // walking, on a square of the test ground's size round the town (on the test ground: the ground itself)
  const X0 = P.x - HALFN, Z0 = P.z - HALFN;
  const c = .5, n = Math.round(N / c), grid = new Uint8Array(n * n), idx = (x, z) => { const i = Math.floor((x - X0) / c), j = Math.floor((z - Z0) / c); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const solid = [...B.map(([, q]) => ({ ...q, w: q.w + .7, d: q.d + .7 })), ...P.closers.map(q => ({ ...q, w: q.w + .3, d: .6 })), ...P.stalls.map(q => ({ ...q, w: q.w + .6, d: q.d + .6 }))], fence = P.court && Array.from({ length: 240 }, (_, i) => P.court.fenceAt(i / 240 * Math.PI * 2)).filter(p => Math.hypot(p.x - P.court.gateIn.x, p.z - P.court.gateIn.z) > 1.6);
  const bridge = net.bridge, onBridge = (x, z) => { if ((P.crossings || []).some(q => inCrossing(q, x, z, .3))) return true; if (!bridge) return false; const [a, b] = bridge.ends, l = Math.hypot(b.x - a.x, b.z - a.z), t = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l; return t > -.3 && t < l + .3 && Math.abs(-(x - a.x) * (b.z - a.z) + (z - a.z) * (b.x - a.x)) / l < bridge.hw; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = X0 + (i + .5) * c, z = Z0 + (j + .5) * c, k = j * n + i, w = S.walk(x, z); let b = H(x, z) < waterOf(R, x, z) + .05 || Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c) > Math.tan(35 * Math.PI / 180); if (w >= 0) b = !!w; grid[k] = b ? 1 : onBridge(x, z) ? 0 : 0; if (b && onBridge(x, z)) grid[k] = 2; else if (onBridge(x, z)) grid[k] = 3; }
  for (const q of solid) { const r = Math.hypot(q.w, q.d) / 2; for (let z = q.z - r; z <= q.z + r; z += c / 2) for (let x = q.x - r; x <= q.x + r; x += c / 2) { const k = idx(x, z); if (k >= 0 && inRect(X0 + (k % n + .5) * c, Z0 + (Math.floor(k / n) + .5) * c, q)) grid[k] = 1; } }
  for (const p of fence || []) { const k = idx(p.x, p.z); if (k >= 0) grid[k] = 1; }
  // grid: 0 free, 1 blocked, 2 the bridge over water, 3 the bridge over land
  const flood = (from, open, shut = null) => { const seen = new Uint8Array(n * n), q = [idx(from.x, from.z)]; seen[q[0]] = 1; while (q.length) { const k = q.pop(); for (const d of [1, -1, n, -n]) { const m = k + d; if (m < 0 || m >= n * n || seen[m] || (Math.abs(d) === 1 && Math.floor(m / n) !== Math.floor(k / n)) || !open(grid[m]) || (shut && shut(m))) continue; seen[m] = 1; q.push(m); } } return seen; };
  const free = [0, 1, 2].flatMap(r => [[r, 0], [0, r], [-r, 0], [0, -r]]), hits = (seen, p) => free.some(([a, b]) => { const k = idx(p.x + a, p.z + b); return k >= 0 && seen[k]; });
  const start = (() => { const M = net.centre; for (let r = 0; r < 6; r += .5) for (let a = 0; a < 6.28; a += .5) { const p = { x: M.x + Math.cos(a) * r, z: M.z + Math.sin(a) * r }; if (grid[idx(p.x, p.z)] === 0) return p; } return M; })();
  const all = flood(start, v => v !== 1), letter = i => String.fromCharCode(65 + i);
  P.gates.forEach((G, i) => { if (!hits(all, G.inner)) { out.unreached++; flag(`gate ${letter(i)} cannot be reached from the market`); } else if (!hits(all, G.outer)) { out.unreached++; flag(`gate ${letter(i)}: no way out through it`); } });
  if (P.court && !hits(all, P.court.gate)) { out.unreached++; flag('the court cannot be reached from the market'); }
  if (bridge) { const dry = flood(start, v => v === 0 || v === 3), banks = new Set(P.gates.map(G => G.bank)); if (banks.size < 2) flag('no gate on one of the banks');
    if (!hits(all, bridge.ends[1])) flag('the bridge does not reach the other bank'); P.gates.forEach((G, i) => { if (G.bank !== bridge.bank && hits(dry, G.inner)) flag(`gate ${letter(i)} on the other bank is reached without the bridge`); }); }
  const shut = m => { const x = X0 + (m % n + .5) * c, z = Z0 + (Math.floor(m / n) + .5) * c; return P.gates.some(G => Math.hypot(x - G.tower.x, z - G.tower.z) < 3.4); }, inside = flood(start, v => v !== 1, shut);
  { let leak = null; for (let a = 0; a < 360 && !leak; a++) { const F = P.ring.frame(a * Math.PI / 180), p = F.at(P.K.ring.lip + 1), k = idx(p.x, p.z); if (k >= 0 && inside[k]) leak = a; } if (leak != null) flag(`the wall leaks: a way out beside the gates near ${leak}°`); }
  // the roads
  if (R.roads?.length) { const W2 = createWorldData({ size: [N, N], origin: [-HALFN, -HALFN], cell: 1, refine: 1 }), mid = net.centre; W2.TH.set(Wd.TH.subarray(0, W2.TH.length)); W2.WLV.set(Wd.WLV.subarray(0, W2.WLV.length)); W2.TRD.set(Wd.TRD.subarray(0, W2.TRD.length)); W2.hooks && (W2.hooks.siteWater = (x, z) => S.water(x, z));
    const Rd = planRoads(W2, R.roads.map((a, i) => ({ id: 'r' + i, via: [{ x: Math.cos(a) * 100, z: Math.sin(a) * 100 }, 'test'] })), { ...roadOpts(CONFIG), water: { ...water, crossings: water.crossings.slice() }, ford: FORD_BED, resolve: (t, p, pt, nt) => S.anchor(t, pt, p, nt), bad: S.roadBad, keep: S.roadKeep });
    out.roadPaths = Rd.paths; for (const m of Rd.problems) flag('road: ' + m); if (R.G.through) for (const c of Rd.placed) flag(`a road needs one more crossing of the river at ${at({ x: c.cx, z: c.cz })}`);
    R.roads.forEach((_, i) => { const mine = Rd.paths.filter(p => p.road === 'r' + i), pts = mine.flatMap(p => p.pts); if (!pts.length) { flag(`road ${i}: not planned`); return; } const end = pts.at(-1); if (Math.hypot(end.x - mid.x, end.z - mid.z) > .5) flag(`road ${i} does not end on the market`);
      if (!P.gates.some(G => pts.some(p => Math.hypot(p.x - G.inner.x, p.z - G.inner.z) < .1))) flag(`road ${i} does not come in through a gate`);
      for (const p of mine) for (let q = 0; q + 1 < p.pts.length; q++) for (let t = 0; t <= 1; t += .25) { const x = lerp(p.pts[q].x, p.pts[q + 1].x, t), z = lerp(p.pts[q].z, p.pts[q + 1].z, t), k = idx(x, z); if (k >= 0 && P.houses.some(h => inRect(x, z, h))) { flag(`road ${i} runs through a house at ${at({ x, z })}`); return; } } }); }
  return out;
}
