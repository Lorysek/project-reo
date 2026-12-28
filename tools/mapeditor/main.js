// The map editor (ARCHITECTURE-WORLD.md §3.5): paints the raster layers and draws the vectors of layers/, over the novel's
// map as the background, and saves them through the dev server (tools/devserver.js, PUT /api/layers/<file>).
import {
  WORLD, LAYER_W, LAYER_H, PX_PER_UNIT, SCREEN, MIN_HEIGHT, MAX_HEIGHT, MILES_PER_UNIT, RASTERS, FOREST_CHANNELS, GROUND_CLASSES,
  VECTOR_KINDS, RIDGE_DEFAULTS, NAV_CHECKS, SITE_PREFABS, PREFAB_LABELS, SHELTERS, KILNS, CROSSING_TYPES, LABEL_KINDS, defaultProject, emptyVectors, normalizeVectors, round1,
} from './format.js';
import { RasterLayer, Stroke, applyRasterEntry, floodFill, RAMPS, RAMP_CHOICES } from './raster.js';
import { View, render, widthHandle } from './view.js';
import { byTokens, features, featurePoints, pointPos, setPointPos, setToken, geomOf, removeFeature, newFeature, prettyJson, tokensOf, DIMS, dimDefaults, drawnDims, pointDims, placedTown } from './model.js';
import { nearestSegment, pointInPolygon, polygonArea } from './geom.js';
import { computeField, paintHillshade, fieldHeightAt } from './preview.js';
import { runChecks } from './checks.js';
import { renderProps } from './props.js';
import { sliderFields } from './sliderField.js';
import { loadAll, saveFile, encodeLayer, ping } from './io.js';
import { emptyBaked, loadBaked, regionAt, renderBake, startBake } from './bakePanel.js';
import { REAL_TOWNS } from '../realTowns.js';
import { showRestartBanner } from '../../src/utils/devserverCheck.js';

const $ = s => document.querySelector(s);
const UI_KEY = 'mapeditor.ui';
const UNDO_MAX = 100;

/* ---------- state ---------- */
const st = {
  server: false,
  project: defaultProject(), vectors: emptyVectors(),
  rasters: Object.fromEntries(RASTERS.map(d => [d.id, new RasterLayer(d)])),
  order: ['elevation', 'relief', 'ground', 'forest', 'clear'],
  active: 'elevation',
  tool: 'select', drawKind: 'river',
  brush: { mode: 'add', size: 40, hardness: 0.5, strength: 0.35, value: 128, channel: 0, cls: 5, tolerance: 0 },
  drawOpts: { riverClass: 'stream', riverWidth: null, riverDepth: null, ridgeHeight: RIDGE_DEFAULTS.height, ridgeWidth: RIDGE_DEFAULTS.width,
    ridgeProfile: 'ridge', roadClass: 'road', mainRoadClass: 'road', navCheckType: 'mustConnect', sitePrefab: 'village', siteSize: 'medium', townWall: 'palisade', campSize: '', campShelter: '', campKilns: '', labelKind: 'region', crossingType: 'ford' },
  selection: null, drawing: null,
  realTown: '',              // the Site tool places this town of REAL_TOWNS ('': any site); not kept over a reload
  issues: [], focusIssue: null,
  field: null,
  preview: { canvas: Object.assign(document.createElement('canvas'), { width: LAYER_W, height: LAYER_H }), visible: false, opacity: 0.8, ready: false, auto: true },
  baked: emptyBaked(), pickRegion: null,   // the bake of layers/ shown over the map; the region under the cursor while one is chosen
  bg: { img: null, visible: true, opacity: 0.85, missing: false },
  showGrid: true, showRegion: true, showNames: true,
  kinds: Object.fromEntries(Object.keys(VECTOR_KINDS).map(k => [k, true])),
  files: {},                 // file → mtime on disk when loaded / saved
  vectorsModified: false, projectModified: false,
  undo: [], redo: [],
};
const view = new View($('#map'));

/* ---------- messages ---------- */
let msgTimer = 0;
function flash(text) { const m = $('#msg'); m.textContent = text; m.classList.add('show'); clearTimeout(msgTimer); msgTimer = setTimeout(() => m.classList.remove('show'), 2200); }
function status(text, cls = '') { const s = $('#status'); s.textContent = text; s.className = cls; }

/* ---------- redraw ---------- */
let frameQueued = false;
function redraw() { if (!frameQueued) { frameQueued = true; requestAnimationFrame(frame); } }
let brushCursor = null;
let pointWanted = null;     // the next click on the map gives a point to a form (a gate, the end of a nav check): fn([x, z])
function frame() {
  frameQueued = false;
  const d = st.drawing;
  render(view, {
    project: st.project, vectors: st.vectors, bg: st.bg, preview: st.preview,
    rasters: st.order.map(id => st.rasters[id]),
    showGrid: st.showGrid, showRegion: st.showRegion, showNames: st.showNames,
    kindVisible: k => st.kinds[k], selection: st.selection,
    drawing: d ? { ...d, pts: d.anchor ? [d.anchor, ...d.pts] : d.pts, cls: st.drawOpts.riverClass } : null,
    issues: st.issues, focusIssue: st.focusIssue, baked: st.baked, pickRegion: st.tool === 'bake' ? st.pickRegion : null,
    brush: (st.tool === 'brush') && brushCursor ? { ...brushCursor, r: st.brush.size / 2, hardness: st.brush.hardness } : null,
  });
  $('#zoom').textContent = `zoom ${view.s >= 1 ? view.s.toFixed(1) : view.s.toFixed(2)} px/u`;
}

/* ---------- undo ---------- */
function pushUndo(e) { st.undo.push(e); if (st.undo.length > UNDO_MAX) st.undo.shift(); st.redo.length = 0; updateButtons(); }
function undoRedo(from, to, which) {
  const e = from.pop(); if (!e) return;
  if (e.type === 'raster') { applyRasterEntry(e, which); rasterChanged(e.layer); }
  else { const key = selKey(st.selection); st.vectors = JSON.parse(which === 'before' ? e.before : e.after); st.vectorsModified = true; st.selection = restoreSel(key); vectorsChanged(); }
  to.push(e); updateButtons(); redraw();
}
const undo = () => undoRedo(st.undo, st.redo, 'before');
const redo = () => undoRedo(st.redo, st.undo, 'after');

// vectors: every edit goes through here (a JSON snapshot before and after = one undo step)
function editVectors(fn, { quiet = false } = {}) {
  const before = JSON.stringify(st.vectors);
  fn();
  const after = JSON.stringify(st.vectors);
  if (before === after) return false;
  pushUndo({ type: 'vector', before, after });
  st.vectorsModified = true;
  vectorsChanged(quiet);
  return true;
}
function vectorsChanged(quiet) { scheduleChecks(); schedulePreview(); updateButtons(); if (!quiet) refreshProps(); if (st.tool === 'draw' && st.drawKind === 'site' && !$('#toolOpts').contains(document.activeElement)) renderToolOpts(); redraw(); }
function rasterChanged(layer) {
  if (layer.id === 'elevation' || layer.id === 'relief') schedulePreview();
  updateButtons(); refreshLayers();
}

// a selection survives undo / JSON replacement as indices
function selKey(sel) {
  if (!sel) return null;
  if (sel.kind === 'island') { const li = st.vectors.lakes.indexOf(sel.lake); return { kind: 'island', li, i: sel.lake.islands.indexOf(sel.obj), vertex: sel.vertex }; }
  return { kind: sel.kind, i: st.vectors[VECTOR_KINDS[sel.kind].list].indexOf(sel.obj), vertex: sel.vertex };
}
function restoreSel(key) {
  if (!key || key.i < 0) return null;
  if (key.kind === 'island') { const lake = st.vectors.lakes[key.li], obj = lake?.islands[key.i]; return obj ? { kind: 'island', obj, lake, vertex: null } : null; }
  const obj = st.vectors[VECTOR_KINDS[key.kind].list]?.[key.i];
  if (!obj) return null;
  const pts = featurePoints(key.kind, obj, st.vectors);
  return { kind: key.kind, obj, vertex: pts && key.vertex != null && key.vertex < pts.length ? key.vertex : null };
}

/* ---------- preview and checks (debounced) ---------- */
let previewTimer = 0, checksTimer = 0;
function schedulePreview(now = false) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    st.field = computeField(st.rasters, st.vectors);
    paintHillshade(st.field, st.preview.canvas); st.preview.ready = true;
    scheduleChecks(true); redraw();
  }, now ? 0 : 500);
}
function scheduleChecks(now = false) {
  clearTimeout(checksTimer);
  checksTimer = setTimeout(() => { st.issues = runChecks(st.vectors, st.field); renderIssues(); redraw(); }, now ? 0 : 300);
}
function renderIssues() {
  const ul = $('#issues'); ul.innerHTML = '';
  if (!st.issues.length) { ul.innerHTML = '<li class="info">No problems found.</li>'; return; }
  for (const is of st.issues) {
    const li = document.createElement('li'); li.className = is.level; li.textContent = is.text;
    li.onclick = () => {
      st.focusIssue = is;
      if (is.at) view.centerOn(is.at[0], is.at[1], Math.max(view.s, 1.5));
      if (is.ref?.obj) st.selection = is.ref.kind === 'island' ? { kind: 'island', obj: is.ref.obj, lake: is.ref.lake, vertex: null } : { kind: is.ref.kind, obj: is.ref.obj, vertex: null };
      refreshProps(); redraw();
    };
    ul.appendChild(li);
  }
}

/* ---------- tools panel ---------- */
const DRAW_KINDS = [['river', 'River', 'R'], ['ridge', 'Ridge', 'K'], ['road', 'Road', 'C'], ['mainRoad', 'Main road', 'M'], ['lake', 'Lake', 'L'], ['island', 'Island', 'O'],
  ['site', 'Site', 'S'], ['peak', 'Peak', ''], ['label', 'Label', ''], ['crossing', 'Crossing', ''], ['spawnZone', 'Spawn zone', ''],
  ['barrier', 'Barrier', ''], ['navCheck', 'Nav check', ''], ['spawner', 'Spawner', '']];
function setTool(tool, kind) {
  if (st.drawing && (tool !== 'draw' || kind !== st.drawing.kind)) finishDrawing();
  st.tool = tool; if (kind) st.drawKind = kind;
  if (tool === 'brush' || tool === 'fill' || tool === 'pick') { /* raster tools keep the selection */ }
  if (tool !== 'bake') st.pickRegion = null; pointWanted = null;
  $('#stage').className = tool === 'bake' ? 'pick' : tool;
  refreshTools(); redraw();
}
function refreshTools() {
  for (const b of document.querySelectorAll('#tools button')) b.classList.toggle('on', b.dataset.tool === st.tool);
  for (const b of document.querySelectorAll('#kinds button')) b.classList.toggle('on', st.tool === 'draw' && b.dataset.kind === st.drawKind);
  renderToolOpts();
}
function buildKinds() {
  const box = $('#kinds');
  for (const [kind, label, key] of DRAW_KINDS) {
    const b = document.createElement('button'); b.dataset.kind = kind; b.textContent = label;
    b.title = `${label}${key ? ` (${key})` : ''}: ${VECTOR_KINDS[kind].geom === 'point' ? 'click to place' : 'click points, Enter / double-click to finish'}`;
    b.onclick = () => setTool('draw', kind);
    box.appendChild(b);
  }
  for (const b of document.querySelectorAll('#tools button')) b.onclick = () => setTool(b.dataset.tool);
}

// small DOM helpers for the option panels
function row(label, ...els) { const r = document.createElement('div'); r.className = 'row'; const l = document.createElement('span'); l.className = 'lbl'; l.textContent = label; r.append(l, ...els); return r; }
function slider(min, max, step, value, onInput, fmt = v => v) {
  const wrap = document.createDocumentFragment(), r = document.createElement('input'), out = document.createElement('span');
  Object.assign(r, { type: 'range', min, max, step, value }); out.className = 'val'; out.textContent = fmt(value);
  r.oninput = () => { onInput(Number(r.value)); out.textContent = fmt(Number(r.value)); };
  wrap.append(r, out); return wrap;
}
function select(options, value, onChange) {
  const s = document.createElement('select');
  for (const o of options) { const [v, t] = Array.isArray(o) ? o : [o, o]; const op = document.createElement('option'); op.value = v; op.textContent = t; s.appendChild(op); }
  s.value = value; s.onchange = () => onChange(s.value); return s;
}
function num(value, onChange, step = 1) { const i = document.createElement('input'); Object.assign(i, { type: 'number', value, step }); i.onchange = () => onChange(Number(i.value)); return i; }
// the width and depth (height) the next drawn points get; each point keeps what was set when it was placed
function dimRows(kind, keys, d) {
  const h = document.createElement('div'); h.className = 'help strong'; h.textContent = 'Výchozí pro nové body';
  const t = document.createElement('div'); t.className = 'help'; t.textContent = `Every point keeps the W / H set here when you place it; change them any time while drawing. The points already placed do not change.`;
  return [h, ...DIMS[kind].map(f => {
    const i = num(st.drawOpts[keys[f.key]] ?? d[f.key], v => {
      if (i.value === '' || !Number.isFinite(v)) { i.value = st.drawOpts[keys[f.key]] ?? d[f.key]; return; }
      i.value = st.drawOpts[keys[f.key]] = Math.max(f.min, v); saveUi();
    }, f.step);
    i.min = f.min; return row(`${f.short} (${f.key})`, i);
  }), t];
}
const heightOf = v => round1(MIN_HEIGHT + (v / 255) * (MAX_HEIGHT - MIN_HEIGHT));
const rawOfHeight = h => ((h - MIN_HEIGHT) / (MAX_HEIGHT - MIN_HEIGHT)) * 255;
// a brush setting: the slider and its number field
function brushRow(label, key, opts, after) {
  const { slider: s, inputs } = sliderFields({ ...opts, value: st.brush[key] }, v => { st.brush[key] = v; saveUi(); after?.(); });
  return row(label, s, ...inputs);
}

function renderToolOpts() {
  const box = $('#toolOpts'); box.innerHTML = '';
  const b = st.brush, L = st.rasters[st.active];
  if (st.tool === 'brush' || st.tool === 'fill' || st.tool === 'pick') {
    const h = document.createElement('h3'); h.textContent = `${st.tool === 'brush' ? 'Brush' : st.tool === 'fill' ? 'Fill' : 'Pick'} · ${L.def.label}`; box.appendChild(h);
    const help = document.createElement('div'); help.className = 'help'; help.textContent = L.def.help; box.appendChild(help);
    if (st.tool === 'brush') {
      const modes = document.createElement('div'); modes.className = 'modes';
      const list = L.isClass ? [['set', 'Paint'], ['subtract', 'Erase'], ['smooth', 'Smooth']] : [['add', 'Add'], ['subtract', 'Subtract'], ['set', 'Set'], ['smooth', 'Smooth']];
      if (L.isClass && b.mode === 'add') b.mode = 'set';
      for (const [m, t] of list) { const bt = document.createElement('button'); bt.textContent = t; bt.classList.toggle('on', b.mode === m); bt.onclick = () => { b.mode = m; saveUi(); renderToolOpts(); }; modes.appendChild(bt); }
      box.appendChild(row('Mode', modes));
      const show = v => v.toFixed(2);
      box.appendChild(brushRow('Size (u)', 'size', { min: 2, max: 200, step: 1, decimals: 1 }, redraw));
      box.appendChild(brushRow('Hardness', 'hardness', { min: 0, max: 1, step: 0.05, decimals: 2, fields: [{ show }] }, redraw));
      box.appendChild(brushRow('Strength', 'strength', { min: 0.02, max: 1, step: 0.02, decimals: 2, fields: [{ show }] }));
    }
    if (st.tool === 'fill') box.appendChild(brushRow('Tolerance', 'tolerance', { min: 0, max: 64, step: 1 }));
    if (L.id === 'forest') {
      const opts = FOREST_CHANNELS.map((n, i) => [String(i), `${'RGBA'[i]} · ${n}`]);
      if (st.tool === 'brush') opts.push(['-1', 'All types']);
      box.appendChild(row('Forest type', select(opts, String(b.channel), v => { b.channel = Number(v); saveUi(); })));
    }
    if (L.isClass) {
      const pal = document.createElement('div'); pal.className = 'palette';
      for (const g of GROUND_CLASSES) {
        const bt = document.createElement('button'); bt.innerHTML = `<i style="background:${g.color}"></i>${g.id} ${g.name}`;
        bt.classList.toggle('on', b.cls === g.id); bt.onclick = () => { b.cls = g.id; saveUi(); renderToolOpts(); };
        pal.appendChild(bt);
      }
      box.appendChild(pal);
    } else if ((st.tool === 'brush' && b.mode === 'set') || st.tool === 'fill' || st.tool === 'pick') {
      // elevation: the same value also as the height in the game (a raw step is 0.15 u, so 16 u shows as the nearest one, 16.1)
      const fields = [{ title: 'Raw value in the layer, 0 to 255' }];
      if (L.id === 'elevation') fields.push({ title: `Height in the game, ${MIN_HEIGHT} to ${MAX_HEIGHT} u`, show: v => String(heightOf(v)), read: rawOfHeight });
      const { slider: s, inputs } = sliderFields({ min: 0, max: 255, step: 1, value: b.value, fields }, v => { b.value = v; saveUi(); });
      box.appendChild(row('Value', s, inputs[0]));
      if (inputs[1]) { const r = row('Height (u)', inputs[1]); r.classList.add('linked'); box.appendChild(r); }
    }
    if (st.tool === 'brush') { const t = document.createElement('div'); t.className = 'help'; t.textContent = 'Shift = the opposite mode. [ ] = size.'; box.appendChild(t); }
    return;
  }
  if (st.tool !== 'draw') {
    const t = document.createElement('div'); t.className = 'help';
    t.innerHTML = st.tool === 'bake' ? 'Click the region to bake (256 × 256 units). Esc cancels.' : st.tool === 'select' ? 'Click a feature to select it; drag vertices and points. Ctrl+click on a line inserts a vertex. Drag on empty ground pans.' : 'Drag to move the view.';
    box.appendChild(t); return;
  }
  const k = st.drawKind, o = st.drawOpts, h = document.createElement('h3'); h.textContent = `New ${VECTOR_KINDS[k].label.toLowerCase()}`; box.appendChild(h);
  const hint = document.createElement('div'); hint.className = 'help';
  hint.textContent = geomOf(k) === 'point' ? 'Click on the map to place it, then type the name in the Selection panel and press Enter.'
    : `Click points along it (or hold the button and trace). Enter / double-click / right-click finishes, Backspace removes the last point.${k === 'river' ? ' Draw in the flow direction: from the source to the mouth.' : ''}${k === 'island' ? ' Start inside its lake.' : ''}`;
  if (k === 'navCheck') hint.textContent = 'Click its two ends.'; else if (k === 'mainRoad') hint.textContent = 'Enter / double-click / right-click finishes, Backspace removes the last point.';
  box.appendChild(hint);
  if (k === 'river') {
    box.appendChild(row('Class', select([['major', 'major (double line)'], ['stream', 'stream']], o.riverClass, v => { o.riverClass = v; o.riverWidth = o.riverDepth = null; saveUi(); renderToolOpts(); })));
    box.append(...dimRows('river', { width: 'riverWidth', depth: 'riverDepth' }, dimDefaults('river', o.riverClass)));
  } else if (k === 'ridge') {
    box.appendChild(row('Profile', select(['ridge', 'plateau'], o.ridgeProfile, v => { o.ridgeProfile = v; saveUi(); })));
    box.append(...dimRows('ridge', { height: 'ridgeHeight', width: 'ridgeWidth' }, dimDefaults('ridge')));
  } else if (k === 'road') {
    box.appendChild(row('Class', select([['road', 'road (4 u)'], ['path', 'path (2.5 u)'], ['track', 'track (1.8 u)']], o.roadClass, v => { o.roadClass = v; saveUi(); })));
    const t = document.createElement('div'); t.className = 'help'; t.textContent = 'Road points snap to a site centre. Village links are generated by the baker: draw only the main roads.'; box.appendChild(t);
  } else if (k === 'mainRoad') {
    box.appendChild(row('Class', select([['road', 'road (4 u)'], ['path', 'path (2.5 u)'], ['track', 'track (1.8 u)']], o.mainRoadClass, v => { o.mainRoadClass = v; saveUi(); })));
    const t = document.createElement('div'); t.className = 'help'; t.textContent = 'Click the settlements in order: a click by a site goes through it (by its id, in at one gate and out at another), elsewhere it is a point on the way. The baker finds the way between them.'; box.appendChild(t);
  } else if (k === 'navCheck') {
    box.appendChild(row('Type', select(NAV_CHECKS, o.navCheckType, v => { o.navCheckType = v; saveUi(); })));
    const t = document.createElement('div'); t.className = 'help'; t.textContent = 'Click the two ends: sites, or points in the open. verify.js checks it on the baked world, on foot and mounted; for “separate” name the only ways allowed in the Selection panel.'; box.appendChild(t);
  } else if (k === 'site') {
    const town = townOptions(), T = REAL_TOWNS[st.realTown];
    box.appendChild(row('Real town', town));
    if (T) {   // everything is planned: only the place is missing
      hint.textContent = `Click on the map to place ${st.realTown}.`;
      const t = document.createElement('div'); t.className = 'help'; t.id = 'townPlan';
      t.textContent = `${PREFAB_LABELS[T.prefab]} · id ${T.id} · ${Object.entries(T.params).map(([p, v]) => v === true ? p : `${p} ${v}`).join(', ')}`;
      box.appendChild(t);
      if (T.params.riverMode === 'bothBanks') { const r = document.createElement('div'); r.className = 'help'; r.textContent = 'It stands on both banks: click on the river (within 45 u of it).'; box.appendChild(r); }
      return;
    }
    box.appendChild(row('Prefab', select(SITE_PREFABS.map(p => [p, PREFAB_LABELS[p]]), o.sitePrefab, v => { o.sitePrefab = v; saveUi(); renderToolOpts(); })));
    if (o.sitePrefab === 'village') box.appendChild(row('Size', select(['small', 'medium', 'large'], o.siteSize, v => { o.siteSize = v; saveUi(); })));
    if (o.sitePrefab === 'town') box.appendChild(row('Wall', select(['palisade', 'stone'], o.townWall, v => { o.townWall = v; saveUi(); })));
    if (o.sitePrefab === 'lumbercamp' || o.sitePrefab === 'charcoal') box.appendChild(row('Size', select([['', '(by seed)'], 'small', 'medium'], o.campSize, v => { o.campSize = v; saveUi(); })));
    if (o.sitePrefab === 'lumbercamp') box.appendChild(row('Shelter', select([['', '(by seed)'], ...SHELTERS], o.campShelter, v => { o.campShelter = v; saveUi(); })));
    if (o.sitePrefab === 'charcoal') box.appendChild(row('Kilns', select([['', '(by seed)'], ...KILNS.map(n => [String(n), String(n)])], o.campKilns, v => { o.campKilns = v; saveUi(); })));
  } else if (k === 'label') {
    box.appendChild(row('Kind', select(LABEL_KINDS, o.labelKind, v => { o.labelKind = v; saveUi(); })));
  } else if (k === 'crossing') {
    box.appendChild(row('Type', select(CROSSING_TYPES, o.crossingType, v => { o.crossingType = v; saveUi(); })));
  }
}

// the real towns of the novel's map (tools/realTowns.js, shared with tools/sites.html); one that is on the map already is marked and cannot be placed twice
function townOptions() {
  if (REAL_TOWNS[st.realTown] && placedTown(st.vectors, st.realTown, REAL_TOWNS[st.realTown])) st.realTown = '';
  const s = select([['', '(none: any site)'], ...Object.entries(REAL_TOWNS).map(([name, T]) => [name, placedTown(st.vectors, name, T) ? `✓ ${name} (placed)` : name])], st.realTown, v => { st.realTown = v; renderToolOpts(); });
  for (const o of s.options) o.disabled = o.textContent.startsWith('✓');
  s.title = 'Sets the prefab, the name, the id and the planned params (ARCHITECTURE-WORLD.md §9.2)';
  return s;
}

/* ---------- layers panel ---------- */
function refreshLayers() {
  const box = $('#layers'); box.innerHTML = '';
  // background
  const bg = document.createElement('div'); bg.className = 'layer';
  bg.innerHTML = `<div class="top"><input type="checkbox" ${st.bg.visible ? 'checked' : ''}><span class="name">Background: mapa.jpg</span></div>`;
  bg.querySelector('input').onchange = e => { st.bg.visible = e.target.checked; saveUi(); redraw(); };
  const bs = document.createElement('div'); bs.className = 'sub'; bs.append(slider(0, 1, 0.05, st.bg.opacity, v => { st.bg.opacity = v; saveUi(); redraw(); }, v => `${Math.round(v * 100)} %`));
  bg.appendChild(bs);
  if (st.bg.missing) {
    const m = document.createElement('div'); m.className = 'help';
    m.innerHTML = `<b>${st.project.background}</b> was not found (reference/ is local only). `;
    const pick = document.createElement('button'); pick.textContent = 'Choose the image…'; pick.onclick = () => $('#filepick').click();
    m.appendChild(pick); bg.appendChild(m);
  }
  box.appendChild(bg);
  // rasters, top of the list = drawn last
  for (const id of [...st.order].reverse()) {
    const L = st.rasters[id], d = document.createElement('div'); d.className = 'layer' + (st.active === id ? ' active' : '');
    d.innerHTML = `<div class="top"><input type="checkbox" ${L.visible ? 'checked' : ''}><span class="name" title="${L.def.help}">${L.def.label}</span>` +
      `<span class="mod">${L.modified ? '●' : ''}</span><small>${L.def.file}</small></div>`;
    d.querySelector('input').onchange = e => { L.visible = e.target.checked; saveUi(); redraw(); };
    d.querySelector('.name').onclick = () => { st.active = id; L.visible = true; if (!['brush', 'fill', 'pick'].includes(st.tool)) setTool('brush'); saveUi(); refreshLayers(); refreshTools(); redraw(); };
    const sub = document.createElement('div'); sub.className = 'sub';
    sub.append(slider(0, 1, 0.05, L.opacity, v => { L.opacity = v; saveUi(); redraw(); }, v => `${Math.round(v * 100)} %`));
    const ramps = RAMP_CHOICES[id];
    if (ramps.length > 1) sub.append(select(ramps.map(r => [r, RAMPS[r].label]), L.ramp, v => { L.ramp = v; L.redraw(); saveUi(); redraw(); }));
    d.appendChild(sub); box.appendChild(d);
  }
  // preview
  const pv = document.createElement('div'); pv.className = 'layer';
  pv.innerHTML = `<div class="top"><input type="checkbox" ${st.preview.visible ? 'checked' : ''}><span class="name" title="Elevation + relief + ridges + peaks + lakes, as the baker will roughly shape them">Preview: hillshade</span></div>`;
  pv.querySelector('input').onchange = e => { st.preview.visible = e.target.checked; if (st.preview.visible && !st.preview.ready) schedulePreview(true); saveUi(); redraw(); };
  const ps = document.createElement('div'); ps.className = 'sub';
  ps.append(slider(0, 1, 0.05, st.preview.opacity, v => { st.preview.opacity = v; saveUi(); redraw(); }, v => `${Math.round(v * 100)} %`));
  pv.appendChild(ps); box.appendChild(pv);
  // vectors and overlays
  const h = document.createElement('h3'); h.textContent = 'Vectors'; box.appendChild(h);
  const grid = document.createElement('div'); grid.className = 'checks';
  const toggles = [...Object.keys(VECTOR_KINDS).map(k => [k, VECTOR_KINDS[k].label + 's', () => st.kinds[k], v => { st.kinds[k] = v; }]),
    ['names', 'Names', () => st.showNames, v => { st.showNames = v; }], ['grid', 'Screen grid', () => st.showGrid, v => { st.showGrid = v; }],
    ['region', 'Region frame', () => st.showRegion, v => { st.showRegion = v; }]];
  for (const [, label, get, set] of toggles) {
    const l = document.createElement('label'); l.innerHTML = `<input type="checkbox" ${get() ? 'checked' : ''}>${label}`;
    l.querySelector('input').onchange = e => { set(e.target.checked); saveUi(); redraw(); };
    grid.appendChild(l);
  }
  box.appendChild(grid);
}
$('#filepick').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); img.onload = () => { st.bg.img = img; st.bg.missing = false; refreshLayers(); redraw(); }; img.src = URL.createObjectURL(f);
};

/* ---------- properties panel ---------- */
function refreshProps() {
  renderProps($('#props'), st.selection, {
    vectors: st.vectors, edit: editVectors, field: st.field,
    focusName: pendingNameFocus, onDelete: deleteSelection,
    onZoom: () => zoomToSelection(),
    onContinue: atStart => startContinue(atStart),
    pickPoint: fn => { st.tool = 'select'; refreshTools(); pointWanted = fn; $('#stage').className = 'pick'; flash('Click the point on the map (Esc cancels)'); },
    onSelectVertex: i => { st.selection.vertex = i; refreshProps(); redraw(); },
  });
  pendingNameFocus = false;
  refreshExtra(); refreshAuto();
}
let pendingNameFocus = false;

// the generated village links
function refreshAuto() {
  const box = $('#autoRoads'), A = st.vectors.autoRoads || {}, set = (k, val) => editVectors(() => { st.vectors.autoRoads = { ...st.vectors.autoRoads, [k]: val }; }); if (box.contains(document.activeElement)) return; box.innerHTML = '';
  box.append(row('Links', num(A.linksPerVillage ?? 0, v => set('linksPerVillage', Math.max(0, Math.round(v))))), row('Longest', num(A.maxLength ?? 260, v => set('maxLength', Math.max(0, v)), 10)), row('Class', select([['path', 'path (2.5 u)'], ['road', 'road (4 u)'], ['track', 'track (1.8 u)']], A.class || 'path', v => set('class', v))));
}

// the JSON box: autoRoads, mainRoads and the nav rules that are not barrier polygons
let extraShown = '';
function refreshExtra() {
  const ta = $('#extraJson');
  const obj = { autoRoads: st.vectors.autoRoads, mainRoads: st.vectors.mainRoads, navRules: st.vectors.navRules.filter(r => r.type !== 'barrier') };
  const text = prettyJson(obj, '', 70);
  if (document.activeElement !== ta && text !== extraShown) { ta.value = text; extraShown = text; ta.classList.remove('bad'); $('#extraErr').textContent = ''; }
}
$('#extraJson').onchange = e => {
  let obj;
  try { obj = JSON.parse(e.target.value); } catch (err) { e.target.classList.add('bad'); $('#extraErr').textContent = err.message; return; }
  e.target.classList.remove('bad'); $('#extraErr').textContent = '';
  editVectors(() => {
    if (obj.autoRoads) st.vectors.autoRoads = obj.autoRoads;
    if (Array.isArray(obj.mainRoads)) st.vectors.mainRoads = obj.mainRoads;
    if (Array.isArray(obj.navRules)) st.vectors.navRules = [...st.vectors.navRules.filter(r => r.type === 'barrier'), ...obj.navRules.filter(r => r.type !== 'barrier')];
  });
  extraShown = '';
};

/* ---------- selection and hit testing ---------- */
const HIT = 8;   // px
function hitTest(sx, sy, { linesOnly = false } = {}) {
  const [wx, wz] = view.toWorld(sx, sy), tol = HIT / view.s, sel = st.selection;
  // the width handle and the vertices of the selected feature
  const h = widthHandle(sel, 16 / view.s);
  if (h) { const [hx, hy] = view.toScreen(h.x, h.z); if (Math.hypot(hx - sx, hy - sy) <= HIT) return { ...sel, handle: h }; }
  if (sel && geomOf(sel.kind) !== 'point') {
    const pts = featurePoints(sel.kind, sel.obj, st.vectors);
    for (let i = pts.length - 1; i >= 0; i--) { const [x, y] = view.toScreen(pts[i][0], pts[i][1]); if (Math.hypot(x - sx, y - sy) <= HIT) return { ...sel, vertex: i }; }
  }
  const all = [...features(st.vectors, k => st.kinds[k])].reverse();
  if (!linesOnly) for (const f of all) {
    if (geomOf(f.kind) !== 'point') continue;
    const [px, pz] = pointPos(f.kind, f.obj, st.vectors), [x, y] = view.toScreen(px, pz);
    if (Math.hypot(x - sx, y - sy) <= HIT + 2) return { ...f, vertex: null };
  }
  for (const f of all) {
    if (geomOf(f.kind) === 'point') continue;
    const pts = featurePoints(f.kind, f.obj, st.vectors);
    for (let i = pts.length - 1; i >= 0; i--) { const [x, y] = view.toScreen(pts[i][0], pts[i][1]); if (Math.hypot(x - sx, y - sy) <= HIT - 1) return { ...f, vertex: i }; }
  }
  for (const f of all) {
    const g = geomOf(f.kind); if (g === 'point') continue;
    const pts = featurePoints(f.kind, f.obj, st.vectors); if (pts.length < 2) continue;
    const n = nearestSegment(wx, wz, pts, g === 'polygon');
    const half = f.kind === 'river' ? (pts[n.seg]?.[2] ?? 0) / 2 : 0;
    if (n.d <= tol + half) return { ...f, vertex: null, seg: n.seg, t: n.t };
  }
  if (linesOnly) return null;
  // polygon interiors, the smallest first (islands over lakes)
  const inside = all.filter(f => geomOf(f.kind) === 'polygon' && featurePoints(f.kind, f.obj).length > 2 && pointInPolygon(wx, wz, featurePoints(f.kind, f.obj)));
  inside.sort((a, b) => polygonArea(featurePoints(a.kind, a.obj)) - polygonArea(featurePoints(b.kind, b.obj)));
  return inside[0] ? { ...inside[0], vertex: null } : null;
}
function selectHit(hit) {
  st.selection = hit ? { kind: hit.kind, obj: hit.obj, lake: hit.lake, vertex: hit.vertex ?? null } : null;
  refreshProps(); redraw();
}
function deleteSelection() {
  const sel = st.selection; if (!sel) return;
  const g = geomOf(sel.kind);
  if (g !== 'point' && sel.vertex != null) {
    const pts = sel.kind === 'mainRoad' ? tokensOf(sel.kind, sel.obj) : featurePoints(sel.kind, sel.obj, st.vectors), min = g === 'polygon' ? 3 : 2;
    if (pts.length > min) {
      editVectors(() => pts.splice(sel.vertex, 1));
      sel.vertex = Math.min(sel.vertex, pts.length - 1); refreshProps(); redraw(); return;
    }
  }
  editVectors(() => removeFeature(st.vectors, sel));
  st.selection = null; refreshProps(); redraw();
}
function zoomToSelection() {
  const sel = st.selection; if (!sel) return;
  if (geomOf(sel.kind) === 'point') { const [x, z] = pointPos(sel.kind, sel.obj, st.vectors); view.centerOn(x, z, Math.max(view.s, 2)); }
  else {
    const pts = featurePoints(sel.kind, sel.obj, st.vectors).filter(p => Number.isFinite(p[0])); if (!pts.length) return;
    const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
    view.fit(Math.min(...xs) - 40, Math.min(...zs) - 40, Math.max(...xs) + 40, Math.max(...zs) + 40);
  }
  saveUi(); redraw();
}

/* ---------- drawing vectors ---------- */
// the site a point of a main road or a nav check stands for
function siteNear(x, z) { const [c, d] = view.toScreen(x, z); return st.vectors.sites.find(s => { const [a, b] = view.toScreen(s.x, s.z); return Math.hypot(a - c, b - d) <= 14; }) || null; }
function snapRoad([x, z]) {
  for (const s of st.vectors.sites) { const [a, b] = view.toScreen(s.x, s.z), [c, d] = view.toScreen(x, z); if (Math.hypot(a - c, b - d) <= 14) return [s.x, s.z]; }
  return [x, z];
}
function addDrawPoint(x, z) {
  const d = st.drawing; if (d.kind === 'road') [x, z] = snapRoad([x, z]);
  const last = d.pts[d.pts.length - 1] || d.anchor;
  if (last && Math.hypot(last[0] - x, last[1] - z) < 2 / view.s) return;
  const s = byTokens(d.kind) ? siteNear(x, z) : null, p = s ? [s.x, s.z] : [round1(x), round1(z), ...drawnDims(d.kind, st.drawOpts)]; if (s) p.site = s.id;
  d.pts.push(p); if (d.kind === 'navCheck' && d.pts.length === 2) finishDrawing();
}
function startContinue(atStart) {
  const sel = st.selection; if (!sel || geomOf(sel.kind) !== 'line' || sel.kind === 'navCheck') return;
  const pts = featurePoints(sel.kind, sel.obj, st.vectors); if (!pts.length) return;
  st.tool = 'draw'; st.drawKind = sel.kind;
  const a = atStart ? pts[0] : pts[pts.length - 1];
  if (DIMS[sel.kind]) {   // the new points go on with the values of the end they continue (shown in the tool panel, to be changed there)
    const o = st.drawOpts, v = pointDims(sel.kind, a, sel.obj.class);
    if (sel.kind === 'river') { o.riverClass = sel.obj.class || 'stream'; [o.riverWidth, o.riverDepth] = v; } else [o.ridgeHeight, o.ridgeWidth] = v;
    saveUi();
  }
  st.drawing = { kind: sel.kind, pts: [], anchor: a.slice(), continueOf: { kind: sel.kind, obj: sel.obj, lake: sel.lake, atStart } };
  $('#stage').className = 'draw'; refreshTools(); flash(`Continue the ${VECTOR_KINDS[sel.kind].label.toLowerCase()}: click points, Enter finishes`); redraw();
}
function finishDrawing() {
  const d = st.drawing; if (!d) return;
  st.drawing = null;
  const g = geomOf(d.kind), min = d.continueOf ? 1 : g === 'polygon' ? 3 : 2;
  if (d.pts.length < min) { if (d.pts.length) flash(`A ${VECTOR_KINDS[d.kind].label.toLowerCase()} needs at least ${min} points`); redraw(); return; }
  let created = null;
  editVectors(() => {
    if (d.continueOf) {
      const c = d.continueOf, pts = byTokens(c.kind) ? tokensOf(c.kind, c.obj) : featurePoints(c.kind, c.obj), ref = c.atStart ? pts[0] : pts[pts.length - 1];
      const add = d.pts.map(p => byTokens(c.kind) ? p.site ?? [p[0], p[1]] : DIMS[c.kind] ? [p[0], p[1], ...pointDims(c.kind, p, c.obj.class)] : [p[0], p[1], ...ref.slice(2)]);
      if (c.atStart) pts.unshift(...add.reverse()); else pts.push(...add);
      created = { kind: c.kind, obj: c.obj, lake: c.lake, vertex: c.atStart ? 0 : pts.length - 1 };
      return;
    }
    const f = newFeature(st.vectors, d.kind, d.pts, st.drawOpts);
    if (d.kind === 'island') {
      const lake = st.vectors.lakes.find(l => l.polygon?.length > 2 && pointInPolygon(d.pts[0][0], d.pts[0][1], l.polygon));
      if (!lake) { flash('An island must start inside a lake'); return; }
      lake.islands.push(f); created = { kind: 'island', obj: f, lake, vertex: null };
    } else { st.vectors[VECTOR_KINDS[d.kind].list].push(f); created = { kind: d.kind, obj: f, vertex: null }; }
  });
  if (created) { st.selection = created; pendingNameFocus = !d.continueOf && 'name' in created.obj; refreshProps(); }
  if (d.continueOf) setTool('select');
  redraw();
}
function placePoint(x, z) {
  let created = null; const T = st.drawKind === 'site' && REAL_TOWNS[st.realTown], preset = T ? { ...T, name: st.realTown } : null;
  if (T) st.realTown = '';   // each town is there once
  editVectors(() => { const f = newFeature(st.vectors, st.drawKind, [[x, z]], { ...st.drawOpts, preset }); st.vectors[VECTOR_KINDS[st.drawKind].list].push(f); created = f; });
  st.selection = { kind: st.drawKind, obj: created, vertex: null };
  pendingNameFocus = !preset; if (preset) { setTool('select'); flash(`${preset.name} placed`); }
  refreshProps(); redraw();
}

/* ---------- pointer input ---------- */
let drag = null;            // { type: 'pan' | 'vertex' | 'point' | 'handle' | 'stroke' | 'trace', ... }
let spaceDown = false;
const canvas = $('#map');
const localXY = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) document.activeElement.blur();   // what is still being typed counts for this stroke or point
  const [sx, sy] = localXY(e), [wx, wz] = view.toWorld(sx, sy);
  if (e.button === 2 && st.drawing) { finishDrawing(); return; }
  if (e.button === 1 || e.button === 2 || spaceDown || st.tool === 'pan') { drag = { type: 'pan', sx, sy, ox: view.ox, oz: view.oz }; $('#stage').classList.add('panning'); return; }
  if (e.button !== 0) return;
  st.focusIssue = null;
  if (pointWanted) { const fn = pointWanted; setTool('select'); fn([round1(wx), round1(wz)]); return; }
  if (st.tool === 'bake') { const r = regionAt(wx, wz, WORLD); if (r) { setTool('select'); startBake($('#bake'), bakeCtx, [r]); } return; }
  if (st.tool === 'brush') {
    const L = st.rasters[st.active];
    if (!L.visible) { L.visible = true; refreshLayers(); }
    drag = { type: 'stroke', stroke: new Stroke(L), last: [wx, wz], invert: e.shiftKey };
    stampAt(wx, wz); return;
  }
  if (st.tool === 'fill') {
    const L = st.rasters[st.active], b = st.brush;
    const entry = floodFill(L, wx * PX_PER_UNIT, wz * PX_PER_UNIT, { channel: b.channel, value: L.isClass ? b.cls : b.value, tolerance: b.tolerance });
    if (entry) { pushUndo(entry); rasterChanged(L); }
    redraw(); return;
  }
  if (st.tool === 'pick') { pickAt(wx, wz); return; }
  if (st.tool === 'draw') {
    if (geomOf(st.drawKind) === 'point') { placePoint(wx, wz); return; }
    if (!st.drawing) st.drawing = { kind: st.drawKind, pts: [] };
    addDrawPoint(wx, wz); drag = { type: 'trace' }; redraw(); return;
  }
  // select
  const hit = hitTest(sx, sy);
  if (!hit) { selectHit(null); drag = { type: 'pan', sx, sy, ox: view.ox, oz: view.oz }; $('#stage').classList.add('panning'); return; }
  const before = JSON.stringify(st.vectors);
  if (hit.handle) { st.selection = { kind: hit.kind, obj: hit.obj, lake: hit.lake, vertex: hit.vertex }; drag = { type: 'handle', h: hit.handle, before, proj: (wx - hit.handle.vx) * hit.handle.nx + (wz - hit.handle.vz) * hit.handle.nz }; return; }
  if (hit.seg != null && e.ctrlKey && hit.kind === 'mainRoad') {
    tokensOf(hit.kind, hit.obj).splice(hit.seg + 1, 0, [round1(wx), round1(wz)]); selectHit({ ...hit, vertex: hit.seg + 1 }); drag = { type: 'vertex', before, moved: true }; return;
  }
  if (hit.seg != null && e.ctrlKey && hit.kind !== 'navCheck') {
    // insert a vertex on the segment (width / height interpolated) and drag it
    const pts = featurePoints(hit.kind, hit.obj), a = pts[hit.seg], b = pts[(hit.seg + 1) % pts.length];
    const p = a.map((v, i) => (i < 2 ? round1([wx, wz][i]) : round1(v + ((b[i] ?? v) - v) * hit.t)));
    pts.splice(hit.seg + 1, 0, p);
    selectHit({ ...hit, vertex: hit.seg + 1 });
    drag = { type: 'vertex', before, moved: true }; return;
  }
  selectHit(hit);
  if (geomOf(hit.kind) === 'point') { const [px, pz] = pointPos(hit.kind, hit.obj, st.vectors); drag = { type: 'point', before, dx: px - wx, dz: pz - wz }; }
  else if (hit.vertex != null) drag = { type: 'vertex', before };
});
canvas.addEventListener('pointermove', e => {
  const [sx, sy] = localXY(e), [wx, wz] = view.toWorld(sx, sy);
  showCursor(wx, wz);
  if (st.tool === 'brush') { brushCursor = { x: wx, z: wz }; redraw(); }
  if (st.tool === 'bake') { st.pickRegion = regionAt(wx, wz, WORLD); redraw(); }
  if (st.drawing) { st.drawing.cursor = [wx, wz]; redraw(); }
  if (!drag) return;
  if (drag.type === 'pan') { view.ox = drag.ox - (sx - drag.sx) / view.s; view.oz = drag.oz - (sy - drag.sy) / view.s; redraw(); return; }
  if (drag.type === 'stroke') {
    const [lx, lz] = drag.last, dist = Math.hypot(wx - lx, wz - lz), step = Math.max(0.5, st.brush.size * 0.15);
    for (let t = step; t <= dist; t += step) stampAt(lx + (wx - lx) * t / dist, lz + (wz - lz) * t / dist);
    if (dist >= step) drag.last = [wx, wz];
    redraw(); return;
  }
  if (drag.type === 'trace' && st.drawing && (e.buttons & 1)) {
    if (byTokens(st.drawing.kind)) return;   // (each of its points is one click)
    const d = st.drawing, last = d.pts[d.pts.length - 1];
    if (last && Math.hypot(last[0] - wx, last[1] - wz) >= Math.max(6, 18 / view.s)) { addDrawPoint(wx, wz); redraw(); }
    return;
  }
  const sel = st.selection; if (!sel) return;
  if (drag.type === 'vertex' && byTokens(sel.kind)) { const s = siteNear(wx, wz); setToken(sel.kind, sel.obj, sel.vertex, s ? s.id : [round1(wx), round1(wz)]); drag.moved = true; redraw(); }
  else if (drag.type === 'vertex') { const p = featurePoints(sel.kind, sel.obj)[sel.vertex]; p[0] = round1(wx); p[1] = round1(wz); drag.moved = true; redraw(); }
  else if (drag.type === 'point') { setPointPos(sel.kind, sel.obj, st.vectors, wx + drag.dx, wz + drag.dz); drag.moved = true; redraw(); }
  else if (drag.type === 'handle') {
    const h = drag.h, p = featurePoints(sel.kind, sel.obj)[sel.vertex];
    const w = Math.max(0.5, h.width + 2 * ((wx - h.vx) * h.nx + (wz - h.vz) * h.nz - drag.proj));
    p[h.index] = Math.round(w * 2) / 2; drag.moved = true; redraw();
  }
});
canvas.addEventListener('pointerup', () => {
  $('#stage').classList.remove('panning');
  const d = drag; drag = null;
  if (!d) return;
  if (d.type === 'pan') { saveUi(); return; }
  if (d.type === 'stroke') { const entry = d.stroke.end(); if (entry) { pushUndo(entry); rasterChanged(d.stroke.layer); } return; }
  if (d.moved && d.before) {
    const after = JSON.stringify(st.vectors);
    if (after !== d.before) { pushUndo({ type: 'vector', before: d.before, after }); st.vectorsModified = true; vectorsChanged(); }
  }
});
canvas.addEventListener('pointerleave', () => { brushCursor = null; redraw(); });
canvas.addEventListener('dblclick', () => { if (st.drawing) finishDrawing(); });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const [sx, sy] = localXY(e);
  view.zoomAt(sx, sy, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)));
  saveUi(); redraw();
}, { passive: false });

function stampAt(wx, wz) {
  const b = st.brush, mode = drag?.invert ? ({ add: 'subtract', subtract: 'add', set: 'subtract' }[b.mode] || b.mode) : b.mode;
  drag.stroke.stamp(wx * PX_PER_UNIT, wz * PX_PER_UNIT, {
    mode, radius: (b.size / 2) * PX_PER_UNIT, hardness: b.hardness, strength: b.strength, value: b.value, channel: b.channel, cls: b.cls,
  });
}
function pickAt(wx, wz) {
  const L = st.rasters[st.active], v = L.sample(wx * PX_PER_UNIT, wz * PX_PER_UNIT);
  if (v == null) return;
  if (L.isClass) st.brush.cls = v;
  else st.brush.value = Array.isArray(v) ? v[Math.max(0, st.brush.channel)] : v;
  if (!L.isClass) st.brush.mode = 'set';
  flash(`Picked ${L.isClass ? GROUND_CLASSES[v]?.name : st.brush.value}`);
  saveUi(); setTool('brush');
}

function showCursor(wx, wz) {
  const inside = wx >= 0 && wz >= 0 && wx < WORLD[0] && wz < WORLD[1];
  $('#cursor').textContent = `x ${wx.toFixed(0)}  z ${wz.toFixed(0)}  · screen ${Math.floor(wx / SCREEN)}, ${Math.floor(wz / SCREEN)}  · ${(wx * MILES_PER_UNIT).toFixed(0)} / ${(wz * MILES_PER_UNIT).toFixed(0)} mi`;
  if (!inside) { $('#values').textContent = ''; return; }
  const px = wx * PX_PER_UNIT, pz = wz * PX_PER_UNIT, r = st.rasters;
  const e = r.elevation.sample(px, pz), f = r.forest.sample(px, pz), g = r.ground.sample(px, pz);
  const parts = [`elev ${e} (${heightOf(e)} u)`, `relief ${r.relief.sample(px, pz)}`, `ground ${g} ${GROUND_CLASSES[g]?.name ?? '?'}`,
    `forest ${f.join('/')}`, `clear ${r.clear.sample(px, pz)}`];
  if (st.field) parts.push(`preview h ${round1(fieldHeightAt(st.field, wx, wz))}`);
  $('#values').textContent = parts.join('  · ');
}

/* ---------- keyboard ---------- */
window.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox';
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); if (typing) { const a = document.activeElement; a.blur(); a.focus(); } save(); return; }   // (blur: what is being typed is saved too)
  if (typing) { if (e.key === 'Enter' && document.activeElement.tagName === 'INPUT') document.activeElement.blur(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') { spaceDown = true; $('#stage').classList.add('pan'); e.preventDefault(); return; }
  if (e.key === 'Escape' && (pointWanted || st.tool === 'bake')) { setTool('select'); return; }
  if (e.key === 'Escape') { if (st.drawing) { st.drawing = null; if (st.tool === 'draw' && st.selection) { /* keep */ } } else selectHit(null); redraw(); return; }
  if (e.key === 'Enter') { finishDrawing(); return; }
  if (e.key === 'Backspace') { e.preventDefault(); if (st.drawing) { st.drawing.pts.pop(); redraw(); } else deleteSelection(); return; }
  if (e.key === 'Delete') { deleteSelection(); return; }
  if (e.key === '[' || e.key === ']') { st.brush.size = Math.max(2, Math.min(200, Math.round(st.brush.size * (e.key === ']' ? 1.2 : 1 / 1.2)))); saveUi(); renderToolOpts(); redraw(); return; }
  if (e.key === '0') { view.fit(); saveUi(); redraw(); return; }
  if (e.key === '1') { view.fit(...st.project.region); saveUi(); redraw(); return; }
  if (e.key === '?') { $('#help').showModal(); return; }
  const tools = { v: 'select', h: 'pan', b: 'brush', g: 'fill', i: 'pick' }, kinds = { r: 'river', k: 'ridge', c: 'road', m: 'mainRoad', l: 'lake', o: 'island', s: 'site' };
  if (tools[k]) setTool(tools[k]); else if (kinds[k]) setTool('draw', kinds[k]);
});
window.addEventListener('keyup', e => { if (e.key === ' ') { spaceDown = false; $('#stage').classList.remove('pan'); } });

/* ---------- saving ---------- */
function modifiedFiles() {
  const out = [];
  for (const L of Object.values(st.rasters)) if (L.modified) out.push(L.def.file);
  if (st.vectorsModified) out.push('vectors.json');
  if (st.projectModified) out.push('project.json');
  return out;
}
function updateButtons() {
  const m = modifiedFiles(), b = $('#save');
  b.disabled = !m.length || !st.server;
  b.textContent = m.length ? `Save (${m.length})` : 'Saved';
  b.title = m.length ? `Ctrl+S: ${m.join(', ')}` : 'Everything is saved';
  $('#undo').disabled = !st.undo.length; $('#redo').disabled = !st.redo.length;
}
let saving = false;
async function save() {
  if (saving) return;
  if (!st.server) { status('Saving needs the dev server: start editor.bat', 'bad'); return; }
  if (st.drawing) finishDrawing();
  const files = modifiedFiles(); if (!files.length) return;
  saving = true; status(`Saving ${files.join(', ')}…`, 'warn');
  try {
    for (const file of files) {
      const L = Object.values(st.rasters).find(r => r.def.file === file);
      const body = L ? { base64: await encodeLayer(L) } : { text: file === 'vectors.json' ? prettyJson(st.vectors) + '\n' : prettyJson(st.project) + '\n' };
      const res = await saveFile(file, body, st.files[file]);
      st.files[file] = res.mtime;
      if (L) L.modified = false; else if (file === 'vectors.json') st.vectorsModified = false; else st.projectModified = false;
    }
    status(`Saved ${files.join(', ')} into layers/`);
  } catch (e) { status(e.message, 'bad'); }
  saving = false; updateButtons(); refreshLayers();
}
window.addEventListener('beforeunload', e => { if (modifiedFiles().length) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- baking (bakePanel.js) ---------- */
const bakeCtx = {
  B: st.baked, get server() { return st.server; }, redraw, saveUi: () => saveUi(), pick: () => setTool('bake'),
  centerOn: (x, z) => { view.centerOn(x, z, Math.max(view.s, 1.5)); saveUi(); redraw(); }, siteAt: id => { const s = st.vectors.sites.find(q => q.id === id); return s && [s.x, s.z]; },
  saveFirst: async () => { const m = modifiedFiles(); if (!m.length) return true; if (!confirm(`The baker reads the saved files. Save ${m.join(', ')} into layers/ and bake?`)) return false; await save(); return !modifiedFiles().length; },
};
const refreshBake = () => renderBake($('#bake'), bakeCtx);

/* ---------- UI state in localStorage (view, layer looks, brush) ---------- */
let uiTimer = 0;
function saveUi() {
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => {
    const layers = Object.fromEntries(Object.values(st.rasters).map(L => [L.id, { visible: L.visible, opacity: L.opacity, ramp: L.ramp }]));
    localStorage.setItem(UI_KEY, JSON.stringify({
      view: { ox: view.ox, oz: view.oz, s: view.s }, layers, active: st.active, brush: st.brush, drawOpts: st.drawOpts,
      baked: { visible: st.baked.visible, opacity: st.baked.opacity, roads: st.baked.roads, crossings: st.baked.crossings },
      bg: { visible: st.bg.visible, opacity: st.bg.opacity }, preview: { visible: st.preview.visible, opacity: st.preview.opacity },
      kinds: st.kinds, showGrid: st.showGrid, showRegion: st.showRegion, showNames: st.showNames,
    }));
  }, 200);
}
function loadUi() {
  let u; try { u = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch { u = null; }
  if (!u) return false;
  for (const [id, l] of Object.entries(u.layers || {})) { const L = st.rasters[id]; if (L) { L.visible = !!l.visible; L.opacity = l.opacity ?? L.opacity; if (RAMP_CHOICES[id].includes(l.ramp)) L.ramp = l.ramp; } }
  if (st.rasters[u.active]) st.active = u.active;
  Object.assign(st.brush, u.brush || {}); Object.assign(st.drawOpts, u.drawOpts || {});
  Object.assign(st.baked, u.baked || {});
  Object.assign(st.bg, u.bg || {}); Object.assign(st.preview, u.preview || {}); Object.assign(st.kinds, u.kinds || {});
  for (const k of ['showGrid', 'showRegion', 'showNames']) if (k in u) st[k] = u[k];
  if (u.view?.s) { view.ox = u.view.ox; view.oz = u.view.oz; view.s = u.view.s; return true; }
  return false;
}

/* ---------- boot ---------- */
async function boot() {
  buildKinds();
  view.resize();
  const hadView = loadUi();
  if (!hadView) view.fit(...st.project.region);
  new ResizeObserver(() => { view.resize(); redraw(); }).observe($('#stage'));
  $('#save').onclick = save; $('#undo').onclick = undo; $('#redo').onclick = redo;
  $('#fit').onclick = () => { view.fit(); saveUi(); redraw(); };
  $('#toRegion').onclick = () => { view.fit(...st.project.region); saveUi(); redraw(); };
  $('#helpBtn').onclick = () => $('#help').showModal();
  $('#runChecks').onclick = () => schedulePreview(true);
  setTool('select'); refreshLayers(); refreshProps(); updateButtons(); redraw();

  const srv = await ping(); st.server = srv.server;
  if (srv.server && !srv.current) showRestartBanner('editor.bat');   // an old server answers "unknown API" to newer requests
  status(st.server ? 'Loading layers/…' : 'Read-only: no dev server answers, so nothing can be saved (start editor.bat)', st.server ? 'warn' : 'bad');
  try {
    const r = await loadAll(st.rasters);
    st.files = r.mtimes;
    if (r.project) st.project = { ...defaultProject(), ...r.project }; else st.projectModified = true;
    st.vectors = normalizeVectors(r.vectors);
    if (!r.vectors) st.vectorsModified = true;
    if (!hadView) view.fit(...st.project.region);
    const problems = r.problems;
    if (st.server) status(problems.length ? problems.join(' · ') : `Loaded layers/ (${r.found.length} files${r.missing.length ? `; new: ${r.missing.join(', ')}` : ''})`, problems.length ? 'warn' : '');
  } catch (e) { status(`Loading failed: ${e.message}`, 'bad'); }
  const img = new Image();
  img.onload = () => { st.bg.img = img; st.bg.missing = false; refreshLayers(); redraw(); };
  img.onerror = () => { st.bg.missing = true; refreshLayers(); };
  img.src = st.project.background;
  refreshLayers(); refreshProps(); updateButtons(); schedulePreview(true); redraw();
  if (st.server) try { await loadBaked(st.baked, redraw); } catch (e) { st.baked.error = e.message; }
  refreshBake();
}
boot();

// debug handle for the console (like window.game in the game)
window.mapEditor = { st, view, redraw, save };
