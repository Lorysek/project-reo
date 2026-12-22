// Test ground for the site prefabs (src/sites/): one site at (0, 0) on synthetic ground, planned as the game's boot does
// (probe → planSites → applyStamps → flattenPads). Shared by the debug page (tools/sites.js) and the checks in Node
// (tools/bake/verify.js), so both see the same plans. No three.js, no DOM.
import { CONFIG } from '../src/config.js';
import { NOISE } from '../src/utils/noise.js';
import { clamp, lerp, smooth } from '../src/utils/math.js';
import { makeProbe } from '../src/sites/probe.js';
import { planSites } from '../src/sites/index.js';
import { applyStamps, flattenPads } from '../src/worldgen/elevation.js';
import { nearestOnLine } from '../src/worldgen/geom.js';
import { corners, inRect, rectsOverlap } from '../src/sites/place.js';
import { createWorldData } from '../src/worldgen/world.js';
import { planRoads } from '../src/worldgen/roads.js';

export const N = 220, HALFN = N / 2, VN = N + 1, WL = 2;   // the test ground: N × N units, 1-unit cells, the water level
export const GROUNDS = ['flat', 'slope', 'steep', 'river', 'lake', 'hill'];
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
  const river = through ? { hw: 4 + seed % 3, line: x => Math.sin(x / (34 + seed % 5 * 6) + seed * 1.3) * (3 + seed % 4 * 2) } : kind === 'river' || kind === 'falls' ? { hw: 6, line: x => 30 + Math.sin(x / 45) * 5 } : null;   // close enough that a ring meets the bank
  const lake = kind === 'lake' ? { x: 0, z: 52, r: 32 } : null;
  if (lake) lake.edgeDist = (x, z) => Math.hypot(x - lake.x, z - lake.z) - lake.r * (1 + .08 * Math.sin(Math.atan2(z - lake.z, x - lake.x) * 3));
  const wl = kind === 'falls' ? x => WL + .8 + (HALFN - clamp(x, -HALFN, HALFN)) * FALL : () => WL;   // the water level
  if (river) river.pts = Array.from({ length: N + 1 + 2 * ext }, (_, i) => { const x = -HALFN - ext + i; return { x, z: river.line(x), w: river.hw * 2, d: 1.6 }; });
  const rd = (x, z) => through ? nearestOnLine(river.pts, x, z).d : river ? Math.abs(z - river.line(x)) : 999;
  const h = (x, z) => {
    let g = 6 + n(x, z);
    if (through) { const t = Math.max(0, rd(x, z) - river.hw - 3); g = 4.5 + n(x, z) * .8 + t * Math.tan((kind === 'slope' ? 5 : kind === 'steep' ? 9 : .6) * Math.PI / 180); }
    else if (kind === 'slope') g += 6 + (x + HALFN) * Math.tan(6 * Math.PI / 180);   // above the water level everywhere
    else if (kind === 'steep') g += 6 + (x + HALFN) * Math.tan(14 * Math.PI / 180);
    else if (kind === 'hill') { const r = Math.hypot(x / 1.25, z); g = lerp(3 + n(x, z), 13 + n(x, z) * .4, 1 - smooth(48, 78, r)); }
    if (kind === 'falls') g += wl(x) - WL;
    if (river) g = lerp(wl(x) - 1.6, g, smooth(river.hw - 1, river.hw + 7, rd(x, z)));
    if (lake) g = lerp(WL - 2.4, g, smooth(-6, 8, lake.edgeDist(x, z)));
    return Math.max(0, g);
  };
  return { kind, seed, through, h, rd, wl, river, lake };
}

export function makeWorld(G) {
  const TH = new Float32Array(VN * VN), WLV = new Float32Array(VN * VN).fill(WL), TRD = new Float32Array(VN * VN).fill(999), TRH = new Float32Array(VN * VN).fill(G.river?.hw || 0);
  const vx = i => -HALFN + i, vz = j => -HALFN + j;
  for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { const k = j * VN + i; TH[k] = G.h(vx(i), vz(j)); WLV[k] = G.wl(vx(i)); TRD[k] = G.rd(vx(i), vz(j)); }
  const Wd = { VNX: VN, VNZ: VN, NX: N, NZ: N, ox: -HALFN, oz: -HALFN, cell: 1, sx: N, sz: N, TH, WLV, TRD, TRH, vx, vz };
  Wd.coarseHeightAt = (x, z) => { const fx = clamp(x + HALFN, 0, N - 1e-4), fz = clamp(z + HALFN, 0, N - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VN + i;
    return lerp(lerp(TH[a], TH[a + 1], u), lerp(TH[a + VN], TH[a + VN + 1], u), v); };
  const lakes = G.lake ? [{ edgeDist: G.lake.edgeDist }] : [];
  // the river through the middle and its stone bridge (as worldgen/water.js makes them)
  const rivers = [], crossings = []; if (G.river) rivers.push({ id: 'test-river', line: G.river.pts, cls: 'minor' });
  if (G.through) { const R = rivers[0], q = nearestOnLine(R.line, 0, 0), B = CONFIG.layout.stoneBridge;
    crossings.push({ id: 'test-bridge', type: 'stoneBridge', river: R, cx: q.x, cz: q.z, ax: -q.tz, az: q.tx, tx: q.tx, tz: q.tz, hw: G.river.hw, hl: G.river.hw + B.reach, deckHalf: B.halfWidth, depth: 1.6, level: G.wl(q.x) }); }
  const water = { lakes, rivers, crossings, lakeAt: (x, z, pad = 0) => !!G.lake && G.lake.edgeDist(x, z) < pad };
  return { Wd, water };
}

// plan one site: { prefab, ground, seed, params, road (deg the road comes from, null: none; a list: a road from each) } → { S, P, G, L, seed, Wd, water, ra, roads, ms }
export function planOn({ prefab, ground = 'flat', seed = 1, params = {}, road = 90 }) {
  const t0 = performance.now(), G = makeGround(ground, seed, params.riverMode === 'bothBanks'), { Wd, water } = makeWorld(G);
  const site = { id: 'test', prefab, name: 'Test', x: 0, z: 0, rot: 0, params };
  const list = (Array.isArray(road) ? road : road == null || road === '' ? [] : [road]).map(d => +d * Math.PI / 180), ra = list[0] ?? null, far = a => ({ x: Math.cos(a) * 100, z: Math.sin(a) * 100 });
  const L = { V: { sites: [site], roads: Array.isArray(road) ? list.map((a, i) => ({ id: 'road-' + i, via: [far(a), 'test'] })) : ra == null ? [] : [{ id: 'road', via: ['test', 'test/gate-a', { x: Math.cos(ra) * 100, z: Math.sin(ra) * 100 }] }], mainRoads: [] },
    site: id => id === 'test' ? site : null };
  const probe = makeProbe(Wd, water);
  const S = planSites({ L, probe, noise: NOISE, seed, K: { ...CONFIG.sites, rocktown: { r: 15 } }, water, reserve: {} });
  applyStamps(Wd, water, S.stamps, 60); flattenPads(Wd, S.pads, CONFIG.sites.pads, S.ramps);
  return { S, P: S.byId.test, G, L, seed, Wd, water, ra, roads: list, ms: performance.now() - t0 };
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
    if (P.ring.s(x, z) > sIn || (P.river && P.river.clear(x, z) < 8)) continue;   // the river's own banks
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
  // walking
  const c = .5, n = Math.round(N / c), grid = new Uint8Array(n * n), idx = (x, z) => { const i = Math.floor((x + HALFN) / c), j = Math.floor((z + HALFN) / c); return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i; };
  const solid = [...B.map(([, q]) => ({ ...q, w: q.w + .7, d: q.d + .7 })), ...P.closers.map(q => ({ ...q, w: q.w + .3, d: .6 })), ...P.stalls.map(q => ({ ...q, w: q.w + .6, d: q.d + .6 }))], fence = P.court && Array.from({ length: 240 }, (_, i) => P.court.fenceAt(i / 240 * Math.PI * 2)).filter(p => Math.hypot(p.x - P.court.gateIn.x, p.z - P.court.gateIn.z) > 1.6);
  const bridge = net.bridge, onBridge = (x, z) => { if (!bridge) return false; const [a, b] = bridge.ends, l = Math.hypot(b.x - a.x, b.z - a.z), t = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / l; return t > -.3 && t < l + .3 && Math.abs(-(x - a.x) * (b.z - a.z) + (z - a.z) * (b.x - a.x)) / l < bridge.hw; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = -HALFN + (i + .5) * c, z = -HALFN + (j + .5) * c, k = j * n + i, w = S.walk(x, z); let b = H(x, z) < waterOf(R, x, z) + .05 || Math.hypot(H(x + c, z) - H(x - c, z), H(x, z + c) - H(x, z - c)) / (2 * c) > Math.tan(35 * Math.PI / 180); if (w >= 0) b = !!w; grid[k] = b ? 1 : onBridge(x, z) ? 0 : 0; if (b && onBridge(x, z)) grid[k] = 2; else if (onBridge(x, z)) grid[k] = 3; }
  for (const q of solid) { const r = Math.hypot(q.w, q.d) / 2; for (let z = q.z - r; z <= q.z + r; z += c / 2) for (let x = q.x - r; x <= q.x + r; x += c / 2) { const k = idx(x, z); if (k >= 0 && inRect(-HALFN + (k % n + .5) * c, -HALFN + (Math.floor(k / n) + .5) * c, q)) grid[k] = 1; } }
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
  const shut = m => { const x = -HALFN + (m % n + .5) * c, z = -HALFN + (Math.floor(m / n) + .5) * c; return P.gates.some(G => Math.hypot(x - G.tower.x, z - G.tower.z) < 3.4); }, inside = flood(start, v => v !== 1, shut);
  { let leak = null; for (let a = 0; a < 360 && !leak; a++) { const F = P.ring.frame(a * Math.PI / 180), p = F.at(P.K.ring.lip + 1), k = idx(p.x, p.z); if (k >= 0 && inside[k]) leak = a; } if (leak != null) flag(`the wall leaks: a way out beside the gates near ${leak}°`); }
  // the roads
  if (R.roads?.length) { const W2 = createWorldData({ size: [N, N], origin: [-HALFN, -HALFN], cell: 1, refine: 1 }), L = CONFIG.layout; W2.TH.set(Wd.TH.subarray(0, W2.TH.length)); W2.WLV.set(Wd.WLV.subarray(0, W2.WLV.length)); W2.TRD.set(Wd.TRD.subarray(0, W2.TRD.length)); W2.hooks && (W2.hooks.siteWater = (x, z) => S.water(x, z));
    const Rd = planRoads(W2, R.roads.map((a, i) => ({ id: 'r' + i, via: [{ x: Math.cos(a) * 100, z: Math.sin(a) * 100 }, 'test'] })), { cell: 2, halfWidth: L.pathHalfWidth, maxGrade: L.pathMaxGrade, gradeCost: L.pathGradeCost, reuse: L.pathReuse, water, resolve: (t, p, pt, nt) => S.anchor(t, pt, p, nt), bad: S.roadBad, keep: S.roadKeep });
    out.roadPaths = Rd.paths; for (const m of Rd.problems) flag('road: ' + m); for (const f of R.G.through ? Rd.found : []) flag(`road ${f.road} wades the river at ${at(f)}`);
    R.roads.forEach((_, i) => { const mine = Rd.paths.filter(p => p.road === 'r' + i), pts = mine.flatMap(p => p.pts); if (!pts.length) { flag(`road ${i}: not planned`); return; } const end = pts.at(-1); if (Math.hypot(end.x - net.centre.x, end.z - net.centre.z) > .5) flag(`road ${i} does not end on the market`);
      if (!P.gates.some(G => pts.some(p => Math.hypot(p.x - G.inner.x, p.z - G.inner.z) < .1))) flag(`road ${i} does not come in through a gate`);
      for (const p of mine) for (let q = 0; q + 1 < p.pts.length; q++) for (let t = 0; t <= 1; t += .25) { const x = lerp(p.pts[q].x, p.pts[q + 1].x, t), z = lerp(p.pts[q].z, p.pts[q + 1].z, t), k = idx(x, z); if (k >= 0 && P.houses.some(h => inRect(x, z, h))) { flag(`road ${i} runs through a house at ${at({ x, z })}`); return; } } }); }
  return out;
}
