// Writes the layer set of the 256 test world, layers-test/ (ARCHITECTURE-WORLD.md §3.1, migration step 3), from the hand-placed
// landforms the game used before step 3 (CONFIG.layout of step 2, frozen below in LEGACY): the guide elevation (plains, the wooded
// upland with its cliffs, the hill, the river valley; since step 4 also the ground the sites stood on: Radim's knoll and the hill
// of Lhota, which the game shaped by hand until the prefabs came), the relief, the forest by type, the ground classes (the rock town's
// sandstone, the grey rock areas), the river, the lake with its reed bed, the bridge and the ford, the roads, and the three sites.
// Run once; the game then generates the test world from layers-test/ (world/landform.js). Re-running overwrites layers-test/.
//   node tools/bake/fromLayout.js [--out layers-test]
// Never touches layers/ (the novel's map).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../../src/worldgen/png.js';
import { makeNoise } from '../../src/worldgen/noise.js';
import { nearestOnLine, smoothLine } from '../../src/worldgen/geom.js';
import { clamp, lerp, smooth } from '../../src/utils/math.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ') || true]; }));
const OUT = path.resolve(ROOT, args.out || 'layers-test');
if (path.relative(path.join(ROOT, 'layers'), OUT) === '' || !path.relative(path.join(ROOT, 'layers'), OUT).startsWith('..')) throw new Error('refusing to write into layers/ (the novel\'s map)');

/* ---------- the landforms of the 256 world before step 3 (src/config.js CONFIG.layout / terrain / counts, 2026-12-21) ---------- */
// Positions and radii are fractions of half the world size (as CONFIG.layout was); heights and widths in world units.
const LEGACY = {
  seed: 9031, size: 256,
  terrain: { plainBase: 4.6, plainAmp: 5, ridgeBase: 12, ridgeAmp: 6.5, valleyStart: 4.0, valleyEnd: 2.6, valleyWidth: 34, riverBed: .6, maxHeight: 18.5, waterLevel: 2 },
  ridge: { z: -.46, wave: .07, waveFreq: 3.2, gentleFreq: 2.6, gentlePhase: 1, cliffWidth: 5, slopeWidth: 24 },
  hills: [{ x: .72, z: .55, r: .16, h: 6.5, flat: .08 }],
  lake: { x: -.64, z: .406, r: .133, reedAngle: 215 },
  river: { halfWidth: 3.2, points: [[1.03, -.234], [.78, -.14], [.547, -.016], [.35, .06], [.156, .11], [-.04, .08], [-.234, .156], [-.43, .28], [-.64, .406]] },
  bridgeHint: [.297, .0625], fordHint: [-.117, .11],
  village: { x: .156, z: -.22, r: 30, terrace: 6.4, tilt: .02, blend: 16, grow: 1.23 },   // Radim's knoll: a terrace 6.4 high, tilted toward the river
  // the hill of Lhota (src/world/lhotaLayout.js of step 3): a plateau `top` high under the ring (an ellipse rx × rz turned by rot,
  // wobbled, scaled by k), the flat counterscarp `lip` beyond it, then flanks `slope` wide, wider round the gates. Since step 4
  // both knolls are grown to the prefabs' rings (a large village's ring has a mean radius of 30, today's Radim had 25: grow; a large
  // town's 46, today's Lhota 39.5: k × 1.144), so the ditches and the moat stay on the flat ground
  lhota: { x: .117, z: .625, top: 12, rx: 51, rz: 30.5, rot: -10, wobble: .055, k: 1.00138 * 1.144, lip: 14, slope: [17, 27], gentle: { width: 34, spread: 26 }, gates: [243, 50] },
  rockTown: { x: -.47, z: -.74, r: .12 },
  greyAreas: [{ x: .16, z: -.8, r: .09 }, { x: .66, z: -.7, r: .08 }, { x: .8, z: .2, r: .05 }],
  shares: { coniferLow: .3, coniferUp: .75, pineTown: .78, pineElsewhere: .03 },
  routes: [
    ['VILLAGE', 'GATE_A', 'BRIDGE', [.72, .55]],
    ['VILLAGE', 'GATE_B', [-.47, -.72]],
    ['VILLAGE', 'GATE_B', [-.55, .28]],
    ['VILLAGE', 'GATE_B', 'FORD', 'LHOTA_A', 'LHOTA_MARKET'],
    ['VILLAGE', 'GATE_A', [.98, -.31]],
    ['VILLAGE', 'GATE_A', [.16, -.78]],
    ['LHOTA_MARKET', 'LHOTA_B', [.72, .55]],
    ['LHOTA_MARKET', 'LHOTA_COURT'],
  ],
};
const HALF = LEGACY.size / 2, NX = v => v * HALF, T = LEGACY.terrain, { fbm } = makeNoise(LEGACY.seed);
const PROJECT = { version: 1, world: [LEGACY.size, LEGACY.size], origin: [-HALF, -HALF], pxPerUnit: .5, maxHeight: T.maxHeight, elevationBase: 0, elevationBlur: 0,
  snowLine: 30, bake: { precision: 'exact' }, note: 'The 256 test world, written by tools/bake/fromLayout.js from the landforms of the game before migration step 3.' };
const PPU = PROJECT.pxPerUnit, PW = Math.round(LEGACY.size * PPU), UPP = 1 / PPU;
const toLayer = (x, z) => [+(x + HALF).toFixed(2), +(z + HALF).toFixed(2)];   // world (centred) → layer (top-left origin)

/* ---------- the landforms ---------- */
function ridgeAt(x) { const R = LEGACY.ridge, u = x / HALF, zr = NX(R.z + R.wave * Math.sin(u * R.waveFreq + 1)), gentle = smooth(-.35, .35, Math.sin(u * R.gentleFreq + R.gentlePhase)); return { zr, w: lerp(R.cliffWidth, R.slopeWidth, gentle) }; }
const uplandAt = (x, z) => { const r = ridgeAt(x); return smooth(0, r.w, r.zr - z); };
const RIVER = smoothLine(LEGACY.river.points.map(p => ({ x: NX(p[0]), z: NX(p[1]) })), 1.0), RH = LEGACY.river.halfWidth;
const LAKE = { x: NX(LEGACY.lake.x), z: NX(LEGACY.lake.z), r: NX(LEGACY.lake.r) }, lakeShoreR = a => LAKE.r * (1 + .15 * Math.sin(3 * a + 1) + .08 * Math.sin(5 * a + 2));
const TOWN = { x: NX(LEGACY.rockTown.x), z: NX(LEGACY.rockTown.z), r: NX(LEGACY.rockTown.r) };
function riverAt(x, z) { const q = nearestOnLine(RIVER, x, z); return { d: q.d, s: (q.seg + q.t) / (RIVER.length - 1) }; }
const lakeEdge = (x, z) => { const a = Math.atan2(z - LAKE.z, x - LAKE.x); return Math.hypot(x - LAKE.x, z - LAKE.z) - lakeShoreR(a); };
const VIL = { ...LEGACY.village, x: NX(LEGACY.village.x), z: NX(LEGACY.village.z) }, LH = { ...LEGACY.lhota, x: NX(LEGACY.lhota.x), z: NX(LEGACY.lhota.z) };
const lhR = a => { const t = a - LH.rot * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); return LH.k / Math.hypot(c / LH.rx, s / LH.rz) * (1 + LH.wobble * (.55 * Math.sin(3 * t + .7) + .45 * Math.sin(5 * t + 2.1))); };
const lhS = (x, z) => { const px = x - LH.x, pz = z - LH.z, a = Math.atan2(pz, px), R = lhR(a), d = (lhR(a + 1e-3) - lhR(a - 1e-3)) / 2e-3; return (Math.hypot(px, pz) - R) / Math.sqrt(1 + (d / R) ** 2); };
const arc = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const { vnoise } = makeNoise(LEGACY.seed);
function flankW(a) { let w = lerp(LH.slope[0], LH.slope[1], vnoise(Math.cos(a) * 1.7 + 11, Math.sin(a) * 1.7 + 3));
  for (const g of LH.gates) { const ga = g * Math.PI / 180; w = lerp(w, LH.gentle.width, 1 - smooth(0, LH.gentle.spread / lhR(ga), arc(a, ga))); } return w; }
function sitesGround(g, x, z) {   // the sites' ground: Radim's knoll, Lhota's hill (both keep off the river's banks and the lake)
  const rd = riverAt(x, z).d, keep = smooth(RH + 1.5, RH + 8, rd) * smooth(2, 12, lakeEdge(x, z));
  const dv = Math.hypot(x - VIL.x, z - VIL.z); const vr = VIL.r * VIL.grow; if (dv < vr + VIL.blend) g = lerp(g, VIL.terrace - (z - VIL.z) * VIL.tilt, (1 - smooth(vr, vr + VIL.blend, dv)) * keep);
  if (Math.hypot(x - LH.x, z - LH.z) < 140) { const s = lhS(x, z), a = Math.atan2(z - LH.z, x - LH.x), u = smooth(LH.lip, LH.lip + flankW(a), s); g = lerp(g, LH.top, clamp(1 - u, 0, 1) * keep); }
  return g;
}
function guide(x, z) {   // the broad shape, without the detail noise (the generator adds it by relief)
  return sitesGround(landGuide(x, z), x, z);
}
function landGuide(x, z) {
  const up = uplandAt(x, z);
  let g = lerp(T.plainBase, T.ridgeBase + T.ridgeAmp * .5, up);
  for (const Hl of LEGACY.hills) { const d = Math.hypot(x - NX(Hl.x), z - NX(Hl.z)) / NX(Hl.r); if (d < 1) g += Hl.h * (.5 + .5 * Math.cos(Math.PI * Math.max(0, d - Hl.flat) / (1 - Hl.flat))); }
  const r = riverAt(x, z), vf = lerp(T.valleyStart, T.valleyEnd, r.s);   // the valley floor falls toward the lake
  return lerp(Math.min(g, vf + Math.max(0, g - vf) * .1), g, smooth(RH + 1, RH + T.valleyWidth, r.d));
}
const reliefAt = (x, z) => lerp(.5, .5 + (T.ridgeAmp - T.plainAmp) / 8 * .5, uplandAt(x, z));   // amplitude 5 on the plains, 6.5 on the upland (CONFIG.terrain.reliefAmp [1, 5, 13])
function forestAt(x, z) {   // → [deciduous, conifer, pine, birch]
  const up = uplandAt(x, z), dT = Math.hypot(x - TOWN.x, z - TOWN.z), S = LEGACY.shares;
  let f = smooth(.47, .6, fbm(x * .022 + 40, z * .022 - 17, 4));
  f = Math.max(f, up * .85 * smooth(.3, .5, fbm(x * .05 + 3, z * .05, 2) + .2));      // the wooded upland
  f = Math.max(f, .92 * (1 - smooth(TOWN.r, TOWN.r + 22, dT)));                      // the rock town sits inside one large forest
  const town = 1 - smooth(TOWN.r + 4, TOWN.r + 22, dT);
  if (town > .05) { const pine = town > .6 ? .88 : S.pineTown * .7, birch = town > .6 ? .05 : .16; return [0, f * (1 - pine - birch), f * pine, f * birch]; }
  const con = lerp(S.coniferLow, S.coniferUp, up), rest = f * (1 - S.pineElsewhere);
  return [rest * (1 - con), rest * con, f * S.pineElsewhere, 0];
}
function groundAt(x, z) {
  if (Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.r + 6) return 4;                       // sandstone: the rock town only
  for (const A of LEGACY.greyAreas) if (Math.hypot(x - NX(A.x), z - NX(A.z)) < NX(A.r) * 1.15) return 5;   // grey rock areas
  return 0;
}

/* ---------- rasters ---------- */
const raster = (ch, fn) => { const d = new Uint8Array(PW * PW * ch);
  for (let j = 0; j < PW; j++) for (let i = 0; i < PW; i++) { const x = (i + .5) * UPP - HALF, z = (j + .5) * UPP - HALF, v = fn(x, z);
    for (let c = 0; c < ch; c++) d[(j * PW + i) * ch + c] = Math.max(0, Math.min(255, Math.round((ch === 1 ? v : v[c]) * (ch === 1 && fn.raw ? 1 : 255)))); }
  return { width: PW, height: PW, channels: ch, data: d }; };
const elevation = raster(1, (x, z) => (guide(x, z) - PROJECT.elevationBase) / (PROJECT.maxHeight - PROJECT.elevationBase));
const relief = raster(1, reliefAt);
const forest = raster(4, forestAt);
const groundFn = (x, z) => groundAt(x, z); groundFn.raw = true;
const ground = raster(1, groundFn);
const clear = raster(1, () => 0);

/* ---------- vectors ---------- */
const lakePoly = []; for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, r = lakeShoreR(a); lakePoly.push(toLayer(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r)); }
const ra = LEGACY.lake.reedAngle * Math.PI / 180, reedAt = toLayer(LAKE.x + Math.cos(ra) * lakeShoreR(ra), LAKE.z + Math.sin(ra) * lakeShoreR(ra));
const TOK = { VILLAGE: 'radim', GATE_A: 'radim/gate-a', GATE_B: 'radim/gate-b', BRIDGE: 'crossing:bridge', FORD: 'crossing:ford', LHOTA_A: 'lhota/gate-a', LHOTA_B: 'lhota/gate-b', LHOTA_MARKET: 'lhota/market', LHOTA_COURT: 'lhota/court' };
const vectors = {
  version: 1, world: PROJECT.world,
  rivers: [{ id: 'reka', name: 'Řeka', class: 'major', points: LEGACY.river.points.map(p => [...toLayer(NX(p[0]), NX(p[1])), RH * 2, +(T.waterLevel - T.riverBed).toFixed(2)]) }],
  lakes: [{ id: 'jezero', name: 'Jezero', polygon: lakePoly, level: T.waterLevel, islands: [], reeds: [[...reedAt, LEGACY.lake.reedAngle]] }],
  ridges: [], peaks: [],
  roads: LEGACY.routes.map((r, i) => ({ id: `cesta-${i + 1}`, class: 'path', via: r.map(t => typeof t === 'string' ? TOK[t] : toLayer(NX(t[0]), NX(t[1]))) })),
  autoRoads: { linksPerVillage: 0, maxLength: 0, class: 'path' },
  crossings: [{ id: 'bridge', at: toLayer(NX(LEGACY.bridgeHint[0]), NX(LEGACY.bridgeHint[1])), type: 'bridge' }, { id: 'ford', at: toLayer(NX(LEGACY.fordHint[0]), NX(LEGACY.fordHint[1])), type: 'ford' }],
  mainRoads: [], navRules: [],
  sites: [
    { id: 'radim', prefab: 'village', name: 'Radim', ...xz(LEGACY.village), rot: 0, params: { size: 'large', court: true, palisade: true, gateAt: [30, 210], courtAt: 300, dummies: true, hitching: true } },
    { id: 'lhota', prefab: 'town', name: 'Lhota', ...xz(LEGACY.lhota), rot: -10, params: { size: 'large', moat: 'dug', gateAt: [243, 50], court: true, courtAt: 354, market: true } },
    { id: 'rocktown', prefab: 'rocktown', name: 'Skalní město', ...xz(LEGACY.rockTown), rot: 0, params: { r: +NX(LEGACY.rockTown.r).toFixed(2) } },
  ],
  spawnZones: [], spawners: [],
  labels: [{ text: 'Jezero', x: toLayer(LAKE.x, 0)[0], z: toLayer(0, LAKE.z)[1], kind: 'lake' }],
};
function xz(p) { const [x, z] = toLayer(NX(p.x), NX(p.z)); return { x, z }; }

/* ---------- write ---------- */
fs.mkdirSync(OUT, { recursive: true });
const deflate = async b => new Uint8Array(zlib.deflateSync(b, { level: 9 }));
const files = { 'elevation.png': elevation, 'relief.png': relief, 'forest.png': forest, 'ground.png': ground, 'clear.png': clear };
for (const [name, img] of Object.entries(files)) fs.writeFileSync(path.join(OUT, name), await encodePng(img, deflate));
fs.writeFileSync(path.join(OUT, 'project.json'), JSON.stringify(PROJECT, null, 2) + '\n');
// one line per point / vertex, like the editor writes it
fs.writeFileSync(path.join(OUT, 'vectors.json'), JSON.stringify(vectors, null, 2).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)(?:,\s+(-?[\d.]+))?(?:,\s+(-?[\d.]+))?\s+\]/g, (m, a, b, c, d) => `[${[a, b, c, d].filter(v => v !== undefined).join(', ')}]`) + '\n');
console.log(`wrote ${path.relative(ROOT, OUT)}/: ${Object.keys(files).join(', ')}, project.json, vectors.json (${PW} × ${PW} px, 1 px = ${UPP} units)`);
