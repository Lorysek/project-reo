// The site prefabs' debug page (tools/sites.html): one site planned by its prefab (src/sites/) on test ground, with the game's
// CONFIG.sites: the plan in 2D (a schematic drawing: the ground after the site's stamps and pads, water, the wall, the shapes the map
// draws), the site in 3D exactly as the game builds it (tools/siteView.js: the game's own passes and builders), and the plan's
// numbers and problems, with the check that every building's parts stay on its footprint (tools/siteParts.js). The ground is made here (no layer
// set): flat, a slope, a river bank, a lake shore, a hill top, with the site at (0, 0). The prefabs' own code runs unchanged, as
// in the game's boot (world/sites.js, world/heightmap.js): probe → planSites → applyStamps → flattenPads.
import { CONFIG } from '../src/config.js';
import { clamp, lerp } from '../src/utils/math.js';
import { REAL_TOWNS } from './realTowns.js';
import { HALFN, N, planOn, checkGround, checkCamp, checkMoat, checkTown, checkVillage, checkWall, waterOf } from './sitesGround.js';
import { fordDist } from '../src/worldgen/crossings.js';

const $ = id => document.getElementById(id);

function readParams() {
  const P = {};
  for (const k of ['size', 'moat', 'wall']) if ($(k).value) P[k] = $(k).value;
  if ($('prefab').value === 'lumbercamp' && $('shelter').value) P.shelter = $('shelter').value;
  if ($('prefab').value === 'charcoal' && $('kilns').value) P.kilns = +$('kilns').value;
  if ($('palisade').value) P.palisade = $('palisade').value === 'true';
  if ($('gates').value) P.gates = +$('gates').value;
  if ($('court').checked) P.court = true;
  if ($('urbanCore').checked) P.urbanCore = true;
  if ($('riverMode').value) P.riverMode = $('riverMode').value;
  if ($('style').value) P.style = $('style').value;
  if ($('buildingSet').value) P.buildingSet = $('buildingSet').value;
  if ($('landmark').value) P.landmarks = [{ kind: 'stoneTower', name: 'stone tower', at: $('landmark').value }];
  if ($('more').value.trim()) Object.assign(P, JSON.parse($('more').value));
  return P;
}

const plan = () => planOn({ prefab: $('prefab').value, ground: $('ground').value, seed: +$('seed').value | 0, params: readParams(), forest: $('forest').checked, country: $('country').checked, road: /,/.test($('road').value) || $('urbanCore').checked || $('riverMode').value ? $('road').value.split(',').filter(s => s.trim()).map(Number) : $('road').value });

/* ---------- 2D plan ---------- */
function drawPlan(R) {
  // whole pixels: with a fractional devicePixelRatio (1.25, 1.5) the CSS size × ratio is fractional, the canvas and its ImageData
  // round it down, and a loop to the fractional size would write past the pixel buffer ("offset is out of bounds")
  const cv = $('plan'), g = cv.getContext('2d');
  cv.width = Math.max(1, Math.floor(cv.clientWidth * devicePixelRatio)); cv.height = Math.max(1, Math.floor(cv.clientHeight * devicePixelRatio));
  const W = cv.width, H = cv.height;
  const { S, P, Wd } = R, h = Wd.coarseHeightAt, span = Math.min(N, 2 * ((P.reach || P.R || 30) + 8));   // the plan fits the site's reach
  const fords = (R.crossings || R.water.crossings).filter(c => c.river && c.type === 'ford');
  const sc = Math.min(W, H) / span, ox = W / 2, oz = H / 2, img = g.createImageData(W, H), d = img.data;
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = (px - ox) / sc, z = (py - oz) / sc, k = (py * W + px) * 4;
    if (Math.abs(x) > HALFN || Math.abs(z) > HALFN) { d.set([239, 228, 200, 255], k); continue; }
    const y = h(x, z), wl = waterOf(R, x, z), sh = clamp(1 + ((h(x - .5, z) - h(x + .5, z)) * .9 + (h(x, z - .5) - h(x, z + .5)) * .6) * .35, .55, 1.4);
    let c = y < wl - .02 ? (fords.some(c => fordDist(c, x, z) < 4.5) ? [127, 196, 187] : [60, 90, 122]) : [lerp(112, 196, clamp(y / 16, 0, 1)) * sh, lerp(150, 190, clamp(y / 16, 0, 1)) * sh, lerp(78, 120, clamp(y / 16, 0, 1)) * sh];
    if (P.prefab === 'rocktown' && P.inside(x, z)) c = [c[0] * .35 + 214 * .65, c[1] * .35 + 188 * .65, c[2] * .35 + 138 * .65];   // its sandstone ground
    if (S.wallAt(x, z)) c = [43, 33, 24];
    d.set([c[0], c[1], c[2], 255], k);
  }
  g.putImageData(img, 0, 0);
  g.setTransform(sc, 0, 0, sc, ox, oz); g.lineWidth = 1 / sc * devicePixelRatio;
  const fill = { field: 'rgba(142,107,69,.55)', garden: 'rgba(110,84,52,.6)', yard: 'rgba(201,178,122,.85)', building: '#9B7A55', tower: '#2B2118', deck: '#8A6440', market: 'rgba(201,178,122,.6)', tent: '#B99C74', wood: '#8A6440', plot: 'rgba(150,122,82,.45)' };
  if (P.net) for (const w of P.net.ways) { g.strokeStyle = w.kind === 'bridge' ? '#9AA0A6' : '#D9C79A'; g.lineCap = w.kind === 'bridge' ? 'butt' : 'round'; for (let i = 0; i + 1 < w.pts.length; i++) { g.lineWidth = w.hw[i] + w.hw[i + 1]; g.beginPath(); g.moveTo(w.pts[i].x, w.pts[i].z); g.lineTo(w.pts[i + 1].x, w.pts[i + 1].z); g.stroke(); } }
  if (P.banks) { g.strokeStyle = '#D9C79A'; g.lineCap = g.lineJoin = 'round'; for (const l of P.banks.lanes) { g.lineWidth = 2 * l.hw; g.beginPath(); l.pts.forEach((p, i) => i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)); g.stroke(); } g.lineCap = 'butt'; g.lineJoin = 'miter'; }   // a village on both banks: its lanes
  g.lineWidth = 1 / sc * devicePixelRatio;
  for (const s of P.mapShapes?.() || []) {
    if (s.kind === 'fence') { g.strokeStyle = '#2B2118'; g.beginPath(); for (let i = 0; i <= 96; i++) { const p = s.court.fenceAt(i / 96 * Math.PI * 2); i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z); } g.stroke(); continue; }
    if (s.kind === 'street') continue;
    if (s.kind === 'kiln' || s.kind === 'fire') { g.fillStyle = s.kind === 'fire' ? '#D9622A' : '#3A322C'; g.beginPath(); g.arc(s.x, s.z, s.r, 0, Math.PI * 2); g.fill(); continue; }
    if (s.kind === 'market') { g.fillStyle = fill.market; g.beginPath(); if (s.poly) { s.poly.forEach((p, i) => i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)); g.closePath(); } else g.arc(s.x, s.z, s.r, 0, Math.PI * 2); g.fill(); continue; }
    g.save(); g.translate(s.x, s.z); g.rotate(-(s.ry ?? s.rot ?? 0)); g.fillStyle = fill[s.kind] || '#999'; g.fillRect(-s.w / 2, -s.d / 2, s.w, s.d);
    if (s.kind === 'building') { g.strokeStyle = '#4A3520'; g.strokeRect(-s.w / 2, -s.d / 2, s.w, s.d); if (P.net) { g.beginPath(); g.moveTo(-.5, s.d / 2); g.lineTo(.5, s.d / 2); g.lineWidth *= 3; g.stroke(); g.lineWidth /= 3; } } g.restore();
  }
  if (P.ring) { g.strokeStyle = 'rgba(43,33,24,.35)'; g.setLineDash([.8, .8]); g.beginPath(); for (let i = 0; i <= 180; i++) { const p = P.ring.point(i / 180 * Math.PI * 2); i ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z); } g.stroke(); g.setLineDash([]); }
  g.strokeStyle = 'rgba(154,46,30,.5)'; g.setLineDash([2, 2]); g.beginPath(); g.arc(P.x, P.z, P.reach || P.R || 10, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  for (const Gt of P.gates || []) { const p = Gt.crest || Gt.tower || Gt.P; g.fillStyle = '#B23A2A'; g.beginPath(); g.arc(p.x, p.z, 1.4, 0, Math.PI * 2); g.fill(); }
  g.strokeStyle = '#5A4028'; g.lineWidth = .35; for (const Q of P.closers || []) { g.beginPath(); g.moveTo(Q.a.x, Q.a.z); g.lineTo(Q.b.x, Q.b.z); g.stroke(); }
  if (P.firePit) { g.fillStyle = '#D9622A'; g.beginPath(); g.arc(P.firePit.x, P.firePit.z, .9, 0, Math.PI * 2); g.fill(); }
  // the crossings and the roads as the game lays them (from the 3D view's world, when it is ready)
  for (const c of R.crossings || R.water.crossings) { if (!c.river || c.type === 'ford') continue; g.save(); g.translate(c.cx, c.cz); g.rotate(Math.atan2(c.az, c.ax)); const w = c.deckHalf ?? 1.25; g.fillStyle = c.type === 'stoneBridge' ? '#9AA0A6' : '#8A6440'; g.fillRect(-c.hl, -w, 2 * c.hl, 2 * w); g.restore(); }
  const RP = R.paths || R.town?.roadPaths; if (RP) { g.strokeStyle = 'rgba(178,58,42,.75)'; g.lineWidth = .7; for (const p of RP) { g.beginPath(); p.pts.forEach((q, i) => i ? g.lineTo(q.x, q.z) : g.moveTo(q.x, q.z)); g.stroke(); } }
  else if (P.banks) { const f = R.L.V.roads.at(-1)?.via.at(-1), e = P.banks.exits[0]; if (f && e) { g.strokeStyle = 'rgba(122,90,60,.8)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(f.x, f.z); g.lineTo(e.outer.x, e.outer.z); g.stroke(); } }
  else if (R.ra != null) { g.strokeStyle = 'rgba(122,90,60,.8)'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(Math.cos(R.ra) * 100, Math.sin(R.ra) * 100); g.lineTo(Math.cos(R.ra) * (P.R || 20), Math.sin(R.ra) * (P.R || 20)); g.stroke(); }
  for (const q of P.dummies || []) { g.fillStyle = '#6B4A2F'; g.fillRect(q[0] - .4, q[1] - .4, .8, .8); }
  if (P.hitch) { g.fillStyle = '#3E2C1E'; g.fillRect(P.hitch.x - .6, P.hitch.z - .6, 1.2, 1.2); }
  for (const q of P.pits || []) { g.fillStyle = '#7A5E40'; g.beginPath(); g.arc(q.x, q.z, 1.25, 0, Math.PI * 2); g.fill(); g.fillStyle = '#2A1D12'; g.beginPath(); g.arc(q.x, q.z, .8, 0, Math.PI * 2); g.fill(); }   // storage pits
  if (P.well) { g.fillStyle = '#5E7A8A'; g.beginPath(); g.arc(P.well.x, P.well.z, 1, 0, Math.PI * 2); g.fill(); }
  if (P.camp) { g.font = '1.3px system-ui'; g.fillStyle = '#6B5A45'; for (const q of P.items) if (!P.K.map[q.kind]) { if (q.r) { g.beginPath(); g.arc(q.x, q.z, q.r, 0, Math.PI * 2); g.fill(); } else { g.save(); g.translate(q.x, q.z); g.rotate(-q.ry); g.fillRect(-q.w / 2, -q.d / 2, q.w, q.d); g.restore(); } }
    for (const [name, A] of Object.entries(P.anchors)) { g.strokeStyle = g.fillStyle = '#1F6FB2'; g.lineWidth = .2; g.beginPath(); g.arc(A.x, A.z, .45, 0, Math.PI * 2); g.moveTo(A.x, A.z); g.lineTo(A.x + Math.sin(A.ry) * 1.1, A.z + Math.cos(A.ry) * 1.1); g.stroke(); g.fillText(name, A.x + .7, A.z - .5); } }   // the anchors: where they are and where they face
  g.setTransform(1, 0, 0, 1, 0, 0);
}

/* ---------- 3D view: the game's own world with this site in it (tools/siteView.js), a fresh document for every plan ---------- */
let current = null, frameOf = null, pending = 0;   // the view shown, its iframe
function buildView(R) {
  const me = ++pending, box = $('view3d'), f = document.createElement('iframe'), kind = [R.P?.prefab, R.P?.size, $('ground').value, $('real').value].join(), wait = $('viewstate');
  const drop = () => { f.remove(); };
  wait.textContent = 'building …'; for (const old of box.querySelectorAll('iframe')) if (old !== frameOf) old.remove();
  window.siteView = null; f.title = '3D view'; f.style.visibility = 'hidden';
  window.siteHost = { R, pose: current?.kind === kind ? current.pose() : null,   // the same site again (another seed): the camera stays
    ready(v) { if (me !== pending) { v.close(); drop(); return; }
      const old = current, oldF = frameOf; v.kind = kind; current = window.siteView = v; frameOf = f; f.style.visibility = ''; v.plants.visible = $('plants').checked; old?.close(); oldF?.remove(); wait.textContent = ''; R.paths = v.paths; R.crossings = v.crossings; drawPlan(R); reportParts(v); },
    failed(e) { if (me !== pending) return drop(); wait.textContent = 'failed'; window.siteErrors.push(errorText('3D view', e)); $('parts').innerHTML = `<div class="bad err">${esc(errorText('3D view', e))}</div>`; } };
  f.src = 'siteView.html'; box.append(f);
}
// what the builders made, against the plan
function reportParts(v) {
  const C = v.parts; if (!C) return; const Q = v.roads;
  $('built').textContent = `built    by the game's builders, no stand-ins (${v.ms.toFixed(0)} ms)\n         not shown: people, animals, and the painted layers round the site (forest, sandstone)\n` + (C.n ? `parts    ${C.built} of ${C.n} buildings and props built, ${C.out.length ? C.out.length + ' with a part' : 'every part'} ${C.out.length ? 'outside' : 'inside'} its footprint\n` : '')
    + `roads    ${Q.roads}; ${Q.reached} of ${Q.gates} gates and camps with a road reached by it on the walk grid\n         ${v.crossings.filter(c => c.river).map(c => `${c.gate ? `gate ${String.fromCharCode(65 + c.gate.i)}'s ` : ''}${{ ford: 'ford', bridge: 'wooden bridge', stoneBridge: 'stone bridge' }[c.type]}${c.type === 'ford' ? '' : ` ${(2 * c.hl).toFixed(0)} long`}`).join(', ') || 'no crossing'}; road on water: ${Q.wetRoad ? Q.wetRoad + ' places' : 'none'}, rivers ${Q.dammed ? 'INTERRUPTED' : 'not interrupted'}\n`;
  $('parts').innerHTML = [...C.flags.map(t => 'parts: ' + t), ...Q.flags].map(t => `<div class="bad">• ${esc(t)}</div>`).join('');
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
  if (P.prefab === 'town') lines.push(`wall     ${P.wall}`);
  if ('moat' in P) lines.push(`moat     ${P.moat}${P.wet === false ? ' (dry ditch)' : ''}`);
  if (P.fields) lines.push(`fields   ${P.fields.length}`);
  if (P.pits) lines.push(`pits     ${P.pits.length} storage pits`);
  if (P.jetties?.length) lines.push(`jetties  ${P.jetties.length}`);
  if (P.prefab === 'rocktown') lines.push(`ground   sandstone disk r ${P.r.toFixed(1)}, forest kept ${(P.reach - P.r).toFixed(0)} units off`, `pillars  in the 3D view only: the builder (sites/build/rocktown.js) places them from the world's ground`);
  // the ground check (tools/sitesGround.js): lanes ≤ 12°, nothing steeper than 40° inside, every building level on its pad
  if (P.camp) { const n = k => P.items.filter(q => q.kind === k).length; lines.push(P.prefab === 'charcoal' ? `kilns    ${P.items.filter(q => q.kind === 'kiln').map(q => q.state).join(', ')}; hut: ${P.items.find(q => q.kind === 'hut')?.hut}` : `shelter  ${P.shelter}`,
    `things   ${[...new Set(P.items.map(q => q.kind))].map(k => `${k} ${n(k)}`).join(', ')}`, `anchors  ${Object.entries(P.anchors).map(([k, A]) => `${k} ${(A.x - P.x).toFixed(1)}, ${(A.z - P.z).toFixed(1)}`).join(' · ')}`); }
  const C = P.prefab === 'rocktown' ? null : checkGround(P, R.Wd);
  const Q2 = R.camp; if (Q2) { lines.push(`check    ${Q2.things} things, ${Q2.overlaps} overlaps, lying on ≤ ${Q2.tilt.toFixed(0)}°, ≤ ${Q2.step.toFixed(0)}° inside, ${Q2.anchors} of 5 anchors`); C.flags.push(...Q2.flags); }
  const W2 = R.wall; if (W2) { lines.push(`stone    ${W2.length.toFixed(0)} units of wall, ${W2.face.map(v => v.toFixed(1)).join(' … ')} above the ground`); C.flags.push(...W2.flags); }
  if (C && !P.camp) lines.push(`check    lanes ≤ ${C.lane.toFixed(1)}°, steepest inside ${C.step.toFixed(0)}°, ${C.unlevel} building${C.unlevel === 1 ? '' : 's'} not level`);
  // a town on streets: its own checks (tools/sitesGround.js checkTown)
  const V2 = R.village; if (V2) { lines.push(`layout   ${V2.things} things, ${V2.overlaps} overlap${V2.overlaps === 1 ? '' : 's'}, ${V2.low} too low over the water, ${V2.flooded} places flooded${V2.banks ? `\nbanks    ${V2.banks.join(' + ')} houses, joined by a ford` : ''}`); C.flags.push(...V2.flags.filter(f => V2.banks || !/ overlaps |the bed of the water/.test(f))); }   // (checkVillage; as verify.js judges it)
  const T2 = R.town; if (T2) { lines.push(`streets  ${P.net.ways.filter(w => w.kind !== 'bridge').length}, ${P.net.squares.length + 1} squares${P.river ? ', stone bridge' : ''}; yards ${P.yards.length}`, `rows     ${T2.facing}/${T2.rows} face their street; ${Math.round(T2.coverage * 100)} % of the core's fronts built`, `reached  ${T2.unreached ? T2.unreached + ' gates or courts NOT' : 'every gate, and the court,'} from the market`); if (C) C.flags.push(...T2.flags.map(f => 'streets: ' + f)); }
  // the water moat and the river or lake it joins (checkMoat)
  const M2 = R.moat; if (M2) { const lv = M2.levels.map(v => v.toFixed(2)); lines.push(`water    ${M2.joined ? `the moat joins the ${R.G.lake ? 'lake' : 'river'} in ${M2.joins} place${M2.joins === 1 ? '' : 's'}, no level step over ${M2.step.toFixed(2)}` : 'a moat of its own'}; level ${lv[0] === lv[1] ? lv[0] : lv.join(' … ')}`); if (C) C.flags.push(...M2.flags); }
  lines.push(`planned  ${R.ms.toFixed(0)} ms (plan + stamps + pads)`);
  const probs = (C?.flags.length ? C.flags.map(p => `<div class="bad">• ground: ${p}</div>`).join('') : '')
    + (S.problems.length ? S.problems.map(p => `<div class="bad">• ${p.replace(/^site "test" \(\w+\): /, '')}</div>`).join('') : C?.flags.length ? '' : '<div class="ok">no problems</div>')
    + S.notes.map(p => `<div class="note">· ${p.replace(/^site "test" \(\w+\): /, '')}</div>`).join('');
  $('out').innerHTML = lines.join('\n') + '\n<span id="built">built    …\n</span>\n' + probs + '<div id="parts"></div>';
}

// a failure in one stage does not blank the others; each is shown in Result with its full message and stack
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const errorText = (stage, e) => `${stage} failed: ${e?.stack && String(e.stack).includes(e.message) ? e.stack : `${e?.name || 'Error'}: ${e?.message ?? e}\n${e?.stack || ''}`}`;
function run() {
  $('out').innerHTML = '';
  const errors = [], stage = (name, fn) => { try { return fn(); } catch (e) { errors.push(errorText(name, e)); console.error(e); } };
  const R = stage('plan', plan);
  window.siteResult = R || null; window.siteErrors = errors;
  if (R) { if (R.P?.net) R.town = stage('checks', () => checkTown(R)); R.moat = stage('moat check', () => checkMoat(R)); R.wall = stage('wall check', () => checkWall(R)); R.camp = stage('camp check', () => checkCamp(R)); R.village = stage('village check', () => checkVillage(R)); stage('report', () => report(R)); stage('2D plan', () => drawPlan(R)); stage('3D view', () => buildView(R)); }
  else { const cv = $('plan'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); pending++; current?.close(); frameOf?.remove(); current = frameOf = window.siteView = null; $('viewstate').textContent = ''; $('out').innerHTML = ''; }
  if (errors.length) $('out').innerHTML += errors.map(t => `<div class="bad err">${esc(t)}</div>`).join('');
}
for (const [id, keys] of [['style', Object.keys(CONFIG.sites.styles).filter(k => k !== 'default')], ['buildingSet', Object.keys(CONFIG.sites.buildingSets)]])
  for (const k of keys) $(id).append(new Option(k, k));
for (const name of Object.keys(REAL_TOWNS)) $('real').append(new Option(name, name));
$('real').onchange = () => { const T = REAL_TOWNS[$('real').value]; if (!T) return; const P = T.params, own = ['size', 'gates', 'moat', 'riverMode', 'court', 'urbanCore'], rest = Object.entries(P).filter(([k]) => !own.includes(k)); $('prefab').value = T.prefab; $('ground').value = T.grounds[0]; $('road').value = T.roads.join(', ');
  for (const k of ['size', 'gates', 'moat', 'riverMode']) $(k).value = P[k] ?? ''; for (const k of ['court', 'urbanCore']) $(k).checked = !!P[k]; $('palisade').value = $('shelter').value = $('kilns').value = $('style').value = $('buildingSet').value = $('landmark').value = $('wall').value = ''; $('more').value = rest.length ? JSON.stringify(Object.fromEntries(rest)) : ''; run(); };
$('prefab').addEventListener('change', () => { $('forest').checked = ['lumbercamp', 'charcoal'].includes($('prefab').value); });   // before run: a camp stands in a forest
for (const id of ['shelter', 'kilns', 'forest', 'country', 'urbanCore', 'riverMode', 'prefab', 'seed', 'ground', 'road', 'size', 'palisade', 'gates', 'court', 'moat', 'wall', 'style', 'buildingSet', 'landmark']) $(id).addEventListener('change', run);
$('go').onclick = run; $('next').onclick = () => { $('seed').value = +$('seed').value + 1; run(); };
$('plants').onchange = () => { if (current) current.plants.visible = $('plants').checked; }; $('home').onclick = () => current?.home();
addEventListener('resize', () => { if (window.siteResult) try { drawPlan(window.siteResult); } catch (e) { console.error(e); } });
run();
