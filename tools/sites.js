// The site prefabs' debug page (tools/sites.html): one site planned by its prefab (src/sites/) on test ground, with the game's
// CONFIG.sites: the plan in 2D (the ground after the site's stamps and pads, water, the wall, the shapes the map draws), a 3D view of
// the same as plain blocks, and the plan's numbers and problems. The ground is made here (no layer set): flat, a slope, a river
// bank, a lake shore, a hill top, with the site at (0, 0). The prefabs' own code runs unchanged, as in the game's boot
// (world/sites.js, world/heightmap.js): probe → planSites → applyStamps → flattenPads.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG } from '../src/config.js';
import { NOISE } from '../src/utils/noise.js';
import { clamp, lerp, smooth } from '../src/utils/math.js';
import { makeProbe } from '../src/sites/probe.js';
import { planSites } from '../src/sites/index.js';
import { applyStamps, flattenPads } from '../src/worldgen/elevation.js';

const N = 220, HALFN = N / 2, VN = N + 1, WL = 2;   // the test ground: N × N units, 1-unit cells, the water level
const $ = id => document.getElementById(id);

// the test ground: heights, the river (distance to its centre line, half width) and the lake
function makeGround(kind, seed) {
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

function makeWorld(G) {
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

function readParams() {
  const P = {};
  for (const k of ['size', 'moat']) if ($(k).value) P[k] = $(k).value;
  if ($('palisade').value) P.palisade = $('palisade').value === 'true';
  if ($('gates').value) P.gates = +$('gates').value;
  if ($('court').checked) P.court = true;
  if ($('more').value.trim()) Object.assign(P, JSON.parse($('more').value));
  return P;
}

function plan() {
  const t0 = performance.now(), seed = +$('seed').value | 0, prefab = $('prefab').value, G = makeGround($('ground').value, seed), { Wd, water } = makeWorld(G);
  const site = { id: 'test', prefab, name: 'Test', x: 0, z: 0, rot: 0, params: readParams() };
  const ra = $('road').value === '' ? null : +$('road').value * Math.PI / 180;
  const L = { V: { sites: [site], roads: ra == null ? [] : [{ id: 'road', via: ['test', 'test/gate-a', { x: Math.cos(ra) * 100, z: Math.sin(ra) * 100 }] }], mainRoads: [] },
    site: id => id === 'test' ? site : null };
  const probe = makeProbe(Wd, water);
  const S = planSites({ L, probe, noise: NOISE, seed, K: { ...CONFIG.sites, rocktown: { r: 15 } }, water, reserve: {} });
  applyStamps(Wd, water, S.stamps, 60); flattenPads(Wd, S.pads);
  return { S, P: S.byId.test, G, Wd, ra, ms: performance.now() - t0 };
}

/* ---------- 2D plan ---------- */
function drawPlan(R) {
  // whole pixels: with a fractional devicePixelRatio (1.25, 1.5) the CSS size × ratio is fractional, the canvas and its ImageData
  // round it down, and a loop to the fractional size would write past the pixel buffer ("offset is out of bounds")
  const cv = $('plan'), g = cv.getContext('2d');
  cv.width = Math.max(1, Math.floor(cv.clientWidth * devicePixelRatio)); cv.height = Math.max(1, Math.floor(cv.clientHeight * devicePixelRatio));
  const W = cv.width, H = cv.height;
  const { S, P, Wd } = R, h = Wd.coarseHeightAt, span = Math.min(N, 2 * ((P.reach || P.R || 30) + 8));   // the plan fits the site's reach
  const sc = Math.min(W, H) / span, ox = W / 2, oz = H / 2, img = g.createImageData(W, H), d = img.data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = (px - ox) / sc, z = (py - oz) / sc, k = (py * W + px) * 4;
    if (Math.abs(x) > HALFN || Math.abs(z) > HALFN) { d.set([239, 228, 200, 255], k); continue; }
    const y = h(x, z), wl = S.water(x, z) ?? WL, sh = clamp(1 + ((h(x - .5, z) - h(x + .5, z)) * .9 + (h(x, z - .5) - h(x, z + .5)) * .6) * .35, .55, 1.4);
    let c = y < wl - .02 ? [60, 90, 122] : [lerp(112, 196, clamp(y / 16, 0, 1)) * sh, lerp(150, 190, clamp(y / 16, 0, 1)) * sh, lerp(78, 120, clamp(y / 16, 0, 1)) * sh];
    if (P.prefab === 'rocktown' && P.inside(x, z)) c = [c[0] * .35 + 214 * .65, c[1] * .35 + 188 * .65, c[2] * .35 + 138 * .65];   // its sandstone ground
    if (S.wallAt(x, z)) c = [43, 33, 24];
    d.set([c[0], c[1], c[2], 255], k);
  }
  g.putImageData(img, 0, 0);
  g.setTransform(sc, 0, 0, sc, ox, oz); g.lineWidth = 1 / sc * devicePixelRatio;
  const fill = { field: 'rgba(142,107,69,.55)', garden: 'rgba(110,84,52,.6)', yard: 'rgba(201,178,122,.85)', building: '#9B7A55', tower: '#2B2118', deck: '#8A6440', market: 'rgba(201,178,122,.6)' };
  for (const s of P.mapShapes?.() || []) {
    if (s.kind === 'fence') { g.strokeStyle = '#2B2118'; g.beginPath(); for (let i = 0; i <= 96; i++) { const p = s.court.fenceAt(i / 96 * Math.PI * 2); i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z); } g.stroke(); continue; }
    if (s.kind === 'market') { g.fillStyle = fill.market; g.beginPath(); g.arc(s.x, s.z, s.r, 0, Math.PI * 2); g.fill(); continue; }
    g.save(); g.translate(s.x, s.z); g.rotate(-(s.ry ?? s.rot ?? 0)); g.fillStyle = fill[s.kind] || '#999'; g.fillRect(-s.w / 2, -s.d / 2, s.w, s.d);
    if (s.kind === 'building') { g.strokeStyle = '#4A3520'; g.strokeRect(-s.w / 2, -s.d / 2, s.w, s.d); } g.restore();
  }
  if (P.ring) { g.strokeStyle = 'rgba(43,33,24,.35)'; g.setLineDash([.8, .8]); g.beginPath(); for (let i = 0; i <= 180; i++) { const p = P.ring.point(i / 180 * Math.PI * 2); i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z); } g.stroke(); g.setLineDash([]); }
  g.strokeStyle = 'rgba(154,46,30,.5)'; g.setLineDash([2, 2]); g.beginPath(); g.arc(P.x, P.z, P.reach || P.R || 10, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  for (const Gt of P.gates || []) { const p = Gt.crest || Gt.tower || Gt.P; g.fillStyle = '#B23A2A'; g.beginPath(); g.arc(p.x, p.z, 1.4, 0, Math.PI * 2); g.fill(); }
  if (R.ra != null) { g.strokeStyle = 'rgba(122,90,60,.8)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(Math.cos(R.ra) * 100, Math.sin(R.ra) * 100); g.lineTo(Math.cos(R.ra) * (P.R || 20), Math.sin(R.ra) * (P.R || 20)); g.stroke(); }
  for (const q of P.dummies || []) { g.fillStyle = '#6B4A2F'; g.fillRect(q[0] - .4, q[1] - .4, .8, .8); }
  if (P.hitch) { g.fillStyle = '#3E2C1E'; g.fillRect(P.hitch.x - .6, P.hitch.z - .6, 1.2, 1.2); }
  for (const q of P.pits || []) { g.fillStyle = '#7A5E40'; g.beginPath(); g.arc(q.x, q.z, 1.25, 0, Math.PI * 2); g.fill(); g.fillStyle = '#2A1D12'; g.beginPath(); g.arc(q.x, q.z, .8, 0, Math.PI * 2); g.fill(); }   // storage pits
  if (P.well) { g.fillStyle = '#5E7A8A'; g.beginPath(); g.arc(P.well.x, P.well.z, 1, 0, Math.PI * 2); g.fill(); }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---------- 3D view: the ground, the water, the site as blocks ---------- */
const view = { renderer: null, scene: null, camera: null, controls: null, group: null };
function initView() {
  const cv = $('view'); view.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); view.renderer.setPixelRatio(devicePixelRatio);
  view.scene = new THREE.Scene(); view.scene.background = new THREE.Color('#BFD3DA');
  view.camera = new THREE.PerspectiveCamera(40, 1, .5, 2000); view.camera.position.set(110, 120, 140);
  view.controls = new OrbitControls(view.camera, cv); view.controls.target.set(0, 6, 0);
  view.scene.add(new THREE.HemisphereLight('#FFF6E0', '#5A6A4A', 1.4));
  const sun = new THREE.DirectionalLight('#FFF1D6', 2.2); sun.position.set(-60, 120, -40); view.scene.add(sun);
  const loop = () => { const w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== Math.floor(w * devicePixelRatio) || cv.height !== Math.floor(h * devicePixelRatio)) { view.renderer.setSize(w, h, false); view.camera.aspect = w / h; view.camera.updateProjectionMatrix(); }
    view.controls.update(); view.renderer.render(view.scene, view.camera); requestAnimationFrame(loop); };
  loop();
}
function buildView(R) {
  if (view.group) { view.scene.remove(view.group); view.group.traverse(o => o.geometry?.dispose()); }
  const grp = view.group = new THREE.Group(), { S, P, Wd } = R, h = Wd.coarseHeightAt, flat = c => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
  const geo = new THREE.PlaneGeometry(N, N, N / 2, N / 2); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), cA = new THREE.Color('#7FA04E'), cB = new THREE.Color('#C4B47A'), cW = new THREE.Color('#2B2118'), cS = new THREE.Color('#D6BC8A'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i), y = h(x, z); pos.setY(i, y); c.copy(cA).lerp(cB, clamp((y - 4) / 14, 0, 1)); if (P.prefab === 'rocktown' && P.inside(x, z)) c.lerp(cS, .7); if (S.wallAt(x, z)) c.copy(cW); c.toArray(col, i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  grp.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  // water: the lakes' and river's level, and the site's own (a moat) where it has one
  const wg = new THREE.PlaneGeometry(N, N, N / 2, N / 2); wg.rotateX(-Math.PI / 2); const wp = wg.attributes.position; let wet = false;
  for (let i = 0; i < wp.count; i++) { const x = wp.getX(i), z = wp.getZ(i), m = S.water(x, z); if (m != null) wet = true; wp.setY(i, m ?? (R.G.river || R.G.lake ? WL : h(x, z) - 1)); }
  if (wet || R.G.river || R.G.lake) grp.add(new THREE.Mesh(wg, new THREE.MeshLambertMaterial({ color: '#3C6E86', transparent: true, opacity: .72 })));
  // the site's shapes as blocks
  const tall = { building: 3.2, tower: 6, deck: .4, yard: .12, garden: .2, field: .08, market: .05 }, cols = { building: '#9B7A55', tower: '#3E2C1E', deck: '#8A6440', yard: '#C9B27A', garden: '#6E5434', field: '#A88A55' };
  for (const s of P.mapShapes?.() || []) { if (!tall[s.kind] || s.kind === 'market') continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, tall[s.kind], s.d), flat(cols[s.kind])); const y = s.kind === 'deck' ? (S.deckAt?.(s.x, s.z) ?? h(s.x, s.z)) : h(s.x, s.z);
    m.position.set(s.x, y + tall[s.kind] / 2, s.z); m.rotation.y = s.ry ?? s.rot ?? 0; grp.add(m);
    if (s.kind === 'building') { const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(s.w, s.d) / 2 * .8, 2.4, 4), flat('#C8A15A')); roof.position.set(s.x, y + tall.building + 1.2, s.z); roof.rotation.y = (s.ry ?? 0) + Math.PI / 4; roof.scale.set(s.w / Math.hypot(s.w, s.d) * 1.6, 1, s.d / Math.hypot(s.w, s.d) * 1.6); grp.add(roof); } }
  for (const q of P.pits || []) { const y = h(q.x, q.z), rim = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, .3, 10), flat('#7A5E40')), hole = new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, .32, 10), flat('#2A1D12')),
    cover = new THREE.Mesh(new THREE.ConeGeometry(1.12, .62, 9), flat('#C8A15A')); rim.position.set(q.x, y + .12, q.z); hole.position.set(q.x, y + .13, q.z); cover.position.set(q.x, y + 1.24, q.z); grp.add(rim, hole, cover); }   // storage pits
  // the wall: a post on every half-unit cell it covers
  const posts = []; for (let z = -HALFN; z < HALFN; z += .75) for (let x = -HALFN; x < HALFN; x += .75) if (S.wallAt(x, z)) posts.push([x, z]);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.7, 3.4, .7), flat('#4A3A2A'), posts.length), M = new THREE.Matrix4();
  posts.forEach(([x, z], i) => { M.makeTranslation(x, h(x, z) + 1.7, z); im.setMatrixAt(i, M); }); grp.add(im);
  view.scene.add(grp);
}

/* ---------- numbers and problems ---------- */
function report(R) {
  const { P, S } = R, deg = a => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360), T = P.terrace;
  const lines = [`prefab   ${P.prefab}${P.size ? ' · ' + P.size : ''}`, `ring R   ${(P.R || P.r || 0).toFixed(1)} (mean), reach ${(P.reach || 0).toFixed(1)}`];
  if (P.gates) lines.push(`gates    ${P.gates.map(g => deg(g.a) + '°').join(', ') || '—'}`);
  if (T) lines.push(`terrace  ${T.steps} step${T.steps > 1 ? 's' : ''}, ground slope ${(Math.atan(T.slope) * 180 / Math.PI).toFixed(1)}°`);
  if (P.houses) lines.push(`houses   ${P.houses.length}${P.workshops ? ` + ${P.workshops.length} workshops` : ''}${P.stalls ? `, ${P.stalls.length} stalls` : ''}`);
  if ('court' in P) lines.push(`court    ${P.court ? 'yes' : 'no'}`);
  if ('moat' in P) lines.push(`moat     ${P.moat}${P.wet === false ? ' (dry ditch)' : ''}`);
  if (P.fields) lines.push(`fields   ${P.fields.length}`);
  if (P.pits) lines.push(`pits     ${P.pits.length} storage pits`);
  if (P.jetties?.length) lines.push(`jetties  ${P.jetties.length}`);
  if (P.prefab === 'rocktown') lines.push(`ground   sandstone disk r ${P.r.toFixed(1)}, forest kept ${(P.reach - P.r).toFixed(0)} units off`, `pillars  not drawn here: the game's builder (sites/build/rocktown.js) places them from the world's ground`);
  lines.push(`planned  ${R.ms.toFixed(0)} ms (plan + stamps + pads)`);
  const probs = S.problems.length ? S.problems.map(p => `<div class="bad">• ${p.replace(/^site "test" /, '')}</div>`).join('') : '<div class="ok">no problems</div>';
  $('out').innerHTML = lines.join('\n') + '\n\n' + probs;
}

// a failure in one stage does not blank the others; each is shown in Result with its full message and stack
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const errorText = (stage, e) => `${stage} failed: ${e?.stack && String(e.stack).includes(e.message) ? e.stack : `${e?.name || 'Error'}: ${e?.message ?? e}\n${e?.stack || ''}`}`;
function run() {
  $('out').innerHTML = '';
  const errors = [], stage = (name, fn) => { try { return fn(); } catch (e) { errors.push(errorText(name, e)); console.error(e); } };
  const R = stage('plan', plan);
  window.siteResult = R || null; window.siteErrors = errors;
  if (R) { stage('report', () => report(R)); stage('2D plan', () => drawPlan(R)); stage('3D view', () => buildView(R)); }
  else { const cv = $('plan'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); if (view.group) { view.scene.remove(view.group); view.group = null; } $('out').innerHTML = ''; }
  if (errors.length) $('out').innerHTML += errors.map(t => `<div class="bad err">${esc(t)}</div>`).join('');
}
initView();
for (const id of ['prefab', 'seed', 'ground', 'road', 'size', 'palisade', 'gates', 'court', 'moat']) $(id).addEventListener('change', run);
$('go').onclick = run; $('next').onclick = () => { $('seed').value = +$('seed').value + 1; run(); };
addEventListener('resize', () => { if (window.siteResult) try { drawPlan(window.siteResult); } catch (e) { console.error(e); } });
run();
