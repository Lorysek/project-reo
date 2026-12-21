// The site prefabs' debug page (tools/sites.html): one site planned by its prefab (src/sites/) on test ground, with the game's
// CONFIG.sites: the plan in 2D (the ground after the site's stamps and pads, water, the wall, the shapes the map draws), a 3D view of
// the same as plain blocks, and the plan's numbers and problems. The ground is made here (no layer set): flat, a slope, a river
// bank, a lake shore, a hill top, with the site at (0, 0). The prefabs' own code runs unchanged, as in the game's boot
// (world/sites.js, world/heightmap.js): probe → planSites → applyStamps → flattenPads.
// The Look picker (params.style, buildingSet, landmarks; DESIGN.md §8.0.5): the 3D view "built" draws the houses, the palisade
// and the landmarks with the game's own geometry (sites/build/houseParts.js, look.js, sites/landmarks/) in the site's look; the
// rest stays blocks.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG } from '../src/config.js';
import { clamp, lerp } from '../src/utils/math.js';
import { pickR } from '../src/utils/random.js';
import { C } from '../src/world/constants.js';
import { houseGeometry } from '../src/sites/build/houseParts.js';
import { withLook, palisadePostGeo } from '../src/sites/build/look.js';
import { LANDMARK_GEO } from '../src/sites/landmarks/geo.js';
import { HALFN, N, WL, planOn, checkGround } from './sitesGround.js';

const $ = id => document.getElementById(id);

function readParams() {
  const P = {};
  for (const k of ['size', 'moat']) if ($(k).value) P[k] = $(k).value;
  if ($('palisade').value) P.palisade = $('palisade').value === 'true';
  if ($('gates').value) P.gates = +$('gates').value;
  if ($('court').checked) P.court = true;
  if ($('style').value) P.style = $('style').value;
  if ($('buildingSet').value) P.buildingSet = $('buildingSet').value;
  if ($('landmark').value) P.landmarks = [{ kind: 'stoneTower', name: 'stone tower', at: $('landmark').value }];
  if ($('more').value.trim()) Object.assign(P, JSON.parse($('more').value));
  return P;
}

const plan = () => planOn({ prefab: $('prefab').value, ground: $('ground').value, seed: +$('seed').value | 0, params: readParams(), road: $('road').value });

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
window.siteView = view;   // for checks and screenshots: a fixed camera (view.camera, view.controls)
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
  const built = $('view3d').value === 'built' && P.prefab !== 'rocktown';
  if (built) buildStyled(grp, R);
  const drawn = new Set(built ? (P.houses || []).filter(H => HOUSE_TYPES.has(H.type)).map(H => H.x + ',' + H.z) : []);
  // the site's shapes as blocks (built: what buildStyled did not draw)
  const tall = { building: 3.2, tower: 6, deck: .4, yard: .12, garden: .2, field: .08, market: .05 }, cols = { building: '#9B7A55', tower: '#3E2C1E', deck: '#8A6440', yard: '#C9B27A', garden: '#6E5434', field: '#A88A55' };
  for (const s of P.mapShapes?.() || []) { if (!tall[s.kind] || s.kind === 'market' || s.landmark && built || (s.kind === 'building' && drawn.has(s.x + ',' + s.z))) continue;
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, tall[s.kind], s.d), flat(cols[s.kind])); const y = s.kind === 'deck' ? (S.deckAt?.(s.x, s.z) ?? h(s.x, s.z)) : h(s.x, s.z);
    m.position.set(s.x, y + tall[s.kind] / 2, s.z); m.rotation.y = s.ry ?? s.rot ?? 0; grp.add(m);
    if (s.kind === 'building') { const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(s.w, s.d) / 2 * .8, 2.4, 4), flat(built ? P.look?.palette?.thatch ?? '#C8A15A' : '#C8A15A')); roof.position.set(s.x, y + tall.building + 1.2, s.z); roof.rotation.y = (s.ry ?? 0) + Math.PI / 4; roof.scale.set(s.w / Math.hypot(s.w, s.d) * 1.6, 1, s.d / Math.hypot(s.w, s.d) * 1.6); grp.add(roof); } }
  for (const q of P.pits || []) { const y = h(q.x, q.z), rim = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.25, .3, 10), flat('#7A5E40')), hole = new THREE.Mesh(new THREE.CylinderGeometry(.8, .8, .32, 10), flat('#2A1D12')),
    cover = new THREE.Mesh(new THREE.ConeGeometry(1.12, .62, 9), flat('#C8A15A')); rim.position.set(q.x, y + .12, q.z); hole.position.set(q.x, y + .13, q.z); cover.position.set(q.x, y + 1.24, q.z); grp.add(rim, hole, cover); }   // storage pits
  // the wall: a post on every half-unit cell it covers
  const posts = []; if (!built) for (let z = -HALFN; z < HALFN; z += .75) for (let x = -HALFN; x < HALFN; x += .75) if (S.wallAt(x, z)) posts.push([x, z]);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.7, 3.4, .7), flat('#4A3A2A'), posts.length), M = new THREE.Matrix4();
  posts.forEach(([x, z], i) => { M.makeTranslation(x, h(x, z) + 1.7, z); im.setMatrixAt(i, M); }); grp.add(im);
  view.scene.add(grp);
}

// the houses, the palisade and the landmarks with the game's geometry, in the site's look (withLook: its colours and shapes)
const HOUSE_TYPES = new Set(['log', 'wattle', 'pit', 'long', 'barn']);
function buildStyled(grp, R) {
  const { P, Wd } = R, h = Wd.coarseHeightAt, mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  withLook(P.look, () => {
    for (const H of P.houses || []) { if (!HOUSE_TYPES.has(H.type)) continue;
      const { geo } = houseGeometry(H.type === 'barn' ? { ...H, type: 'wattle' } : H), m = new THREE.Mesh(geo, mat);
      m.position.set(H.x, h(H.x, H.z) - .05, H.z); m.rotation.y = H.ry; grp.add(m); }
    for (const L of P.landmarks || []) { const make = LANDMARK_GEO[L.kind]; if (!make) continue;
      const m = new THREE.Mesh(make(L), mat); m.position.set(L.x, h(L.x, L.z) - .05, L.z); m.rotation.y = L.ry; grp.add(m); }
    // the palisade: its posts round the ring (not at the gates, not on a lake side), tinted as the game tints them
    if (P.ring && (P.prefab === 'town' || P.palisade)) {
      const KR = P.K.ring, spacing = KR.posts?.spacing ?? KR.postSpacing, hk = KR.posts?.height ?? 1, pts = [];
      for (let a = 0; a < Math.PI * 2; a += spacing / P.ring.R(a)) { const p = P.ring.point(a); if (P.sideAt(a).wall < .5 || P.ring.info(p.x, p.z).lat < KR.towerHalf + .12) continue; pts.push(p); }
      const im = new THREE.InstancedMesh(palisadePostGeo(), new THREE.MeshLambertMaterial({ flatShading: true }), pts.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      pts.forEach((p, i) => { q.setFromAxisAngle(up, i * 2.3); s.set(1, hk * (.92 + (i * 37 % 17) / 85), 1); M.compose(new THREE.Vector3(p.x, h(p.x, p.z) - .25, p.z), q, s); im.setMatrixAt(i, M); im.setColorAt(i, pickR(C.palisade).clone()); });
      grp.add(im); }
  });
}

/* ---------- numbers and problems ---------- */
function report(R) {
  const { P, S } = R, deg = a => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360), T = P.terrace;
  const lines = [`prefab   ${P.prefab}${P.size ? ' · ' + P.size : ''}${P.sizeAsked && P.sizeAsked !== P.size ? ` (asked ${P.sizeAsked})` : ''}`,
    `ring R   ${(P.R || P.r || 0).toFixed(1)} (mean), reach ${(P.reach || 0).toFixed(1)}${P.grow > 1 ? `, grown ×${P.grow.toFixed(2)}` : ''}`];
  if (P.gates) lines.push(`gates    ${P.gates.map(g => deg(g.a) + '°').join(', ') || '—'}`);
  const dg = t => (Math.atan(t) * 180 / Math.PI).toFixed(1) + '°';
  if (T) lines.push(`ground   ${dg(T.slope)} slope: ${T.natural ? `natural slope (eased to ${dg(T.grade)}), a pad under every building` : `one terrace (tilt ${dg(T.grade)})`}`);
  if (P.houses) lines.push(`houses   ${P.houses.length}${P.workshops ? ` + ${P.workshops.length} workshops` : ''}${P.stalls ? `, ${P.stalls.length} stalls` : ''}${P.dropped?.length ? ` (${P.dropped.length} left out)` : ''}`);
  if ('court' in P) lines.push(`court    ${P.court ? 'yes' : 'no'}`);
  if (P.look) { const Lk = P.look; lines.push(`look     ${Lk.name}${Lk.isDefault ? '' : `: ${Lk.roof.kind} roofs, palisade ×${Lk.palisade.height} ${Lk.palisade.post}, houses ×${Lk.house.w}/${Lk.house.d}, walls ×${Lk.house.wall}, pitch ${Lk.house.pitch >= 0 ? '+' : ''}${Lk.house.pitch}°${Lk.shields ? ', shields' : ''}`}`); }
  if (P.houses?.length) { const n = {}; for (const H of P.houses) n[H.type] = (n[H.type] || 0) + 1; lines.push(`types    ${Object.entries(n).map(([k, v]) => `${k} ${v}`).join(', ')}`); }
  for (const L of P.landmarks || []) lines.push(`landmark ${L.name} (${L.kind}) by ${L.rule} at ${(L.x - P.x).toFixed(0)}, ${(L.z - P.z).toFixed(0)}`);
  if ('moat' in P) lines.push(`moat     ${P.moat}${P.wet === false ? ' (dry ditch)' : ''}`);
  if (P.fields) lines.push(`fields   ${P.fields.length}`);
  if (P.pits) lines.push(`pits     ${P.pits.length} storage pits`);
  if (P.jetties?.length) lines.push(`jetties  ${P.jetties.length}`);
  if (P.prefab === 'rocktown') lines.push(`ground   sandstone disk r ${P.r.toFixed(1)}, forest kept ${(P.reach - P.r).toFixed(0)} units off`, `pillars  not drawn here: the game's builder (sites/build/rocktown.js) places them from the world's ground`);
  // the ground check (tools/sitesGround.js): lanes ≤ 12°, nothing steeper than 40° inside, every building level on its pad
  const C = P.prefab === 'rocktown' ? null : checkGround(P, R.Wd);
  if (C) lines.push(`check    lanes ≤ ${C.lane.toFixed(1)}°, steepest inside ${C.step.toFixed(0)}°, ${C.unlevel} building${C.unlevel === 1 ? '' : 's'} not level`);
  lines.push(`planned  ${R.ms.toFixed(0)} ms (plan + stamps + pads)`);
  const probs = (C?.flags.length ? C.flags.map(p => `<div class="bad">• ground: ${p}</div>`).join('') : '')
    + (S.problems.length ? S.problems.map(p => `<div class="bad">• ${p.replace(/^site "test" \(\w+\): /, '')}</div>`).join('') : C?.flags.length ? '' : '<div class="ok">no problems</div>')
    + S.notes.map(p => `<div class="note">· ${p.replace(/^site "test" \(\w+\): /, '')}</div>`).join('');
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
for (const [id, keys] of [['style', Object.keys(CONFIG.sites.styles).filter(k => k !== 'default')], ['buildingSet', Object.keys(CONFIG.sites.buildingSets)]])
  for (const k of keys) $(id).append(new Option(k, k));
for (const id of ['prefab', 'seed', 'ground', 'road', 'size', 'palisade', 'gates', 'court', 'moat', 'style', 'buildingSet', 'landmark', 'view3d']) $(id).addEventListener('change', run);
$('go').onclick = run; $('next').onclick = () => { $('seed').value = +$('seed').value + 1; run(); };
addEventListener('resize', () => { if (window.siteResult) try { drawPlan(window.siteResult); } catch (e) { console.error(e); } });
run();
