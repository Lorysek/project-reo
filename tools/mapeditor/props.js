// The Selection panel of the map editor: a form for the selected feature (and its selected vertex).
// Every change goes through ctx.edit(fn), one undo step each.
import { VECTOR_KINDS, LABEL_KINDS, SITE_PREFABS, PREFAB_LABELS, SHELTERS, KILNS, isCamp, CROSSING_TYPES, NAV_CHECKS, MILES_PER_UNIT, siteRadius, round1 } from './format.js';
import { DIMS, pointDims, setDim, dimGradient, byTokens, featurePoints, pointPos, setPointPos, setToken, tokensOf, geomOf, idFollowsName, renameSite } from './model.js';
import { polylineLength, polygonArea } from './geom.js';

// the look presets (params.style, params.buildingSet: CONFIG.sites.styles / buildingSets; DESIGN.md §8.0.5), loaded once in the
// background (config.js loads the game's data); until then the lists hold only the site's own values
let LOOKS = { styles: [], sets: [], groups: [] };
import('../../src/config.js').then(({ CONFIG }) => { LOOKS = { styles: Object.keys(CONFIG.sites.styles || {}).filter(k => k !== 'default'), sets: Object.keys(CONFIG.sites.buildingSets || {}), groups: Object.keys(CONFIG.spawning.groups || {}) }; })
  .catch(e => console.warn('[mapeditor] the look presets could not be loaded:', e.message));
const lookRows = (p, setP, row) => {
  const opts = (list, cur) => [['', '(none)'], ...new Set([...list, ...(typeof cur === 'string' && cur && cur !== 'lake' ? [cur] : [])])];
  return [row('Style', sel(opts(LOOKS.styles, p.style), typeof p.style === 'string' && p.style !== 'lake' ? p.style : '', val => setP('style', val || undefined))),
    row('Buildings', sel(opts(LOOKS.sets, p.buildingSet), typeof p.buildingSet === 'string' ? p.buildingSet : '', val => setP('buildingSet', val || undefined)))];
};

function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
function row(label, input) { const r = el('div', { className: 'row' }); r.append(el('span', { className: 'lbl', textContent: label }), input); return r; }
function text(value, onChange, placeholder = '') { const i = el('input', { type: 'text', value: value ?? '', placeholder }); i.onchange = () => onChange(i.value.trim()); return i; }
function num(value, onChange, step = 1) {
  const i = el('input', { type: 'number', value: value ?? '', step });
  i.onchange = () => onChange(i.value === '' ? undefined : Number(i.value)); return i;
}
function sel(options, value, onChange) {
  const s = el('select');
  for (const o of options) { const [v, t] = Array.isArray(o) ? o : [o, o]; s.appendChild(el('option', { value: v, textContent: t })); }
  s.value = value ?? ''; s.onchange = () => onChange(s.value); return s;
}
function check(value, onChange) { const c = el('input', { type: 'checkbox', checked: !!value }); c.onchange = () => onChange(c.checked); return c; }
function jsonBox(value, onChange, rows = 4) {
  const t = el('textarea', { rows, spellcheck: false, value: JSON.stringify(value ?? {}, null, 1).replace(/\n\s*/g, ' ') });
  t.onchange = () => { try { const v = JSON.parse(t.value || '{}'); t.classList.remove('bad'); onChange(v); } catch { t.classList.add('bad'); } };
  return t;
}
function btn(label, onClick, title = '') { const b = el('button', { textContent: label, title }); b.onclick = onClick; return b; }
// a three-state select for optional booleans: (default) / yes / no
function tri(value, onChange) {
  return sel([['', '(by seed)'], ['true', 'yes'], ['false', 'no']], value === undefined ? '' : String(value), v => onChange(v === '' ? undefined : v === 'true'));
}

// tokens: a site's, road's or crossing's id, or a point [x, z] (main roads, gates, nav checks)
const tokenText = t => Array.isArray(t) ? `point ${t[0]}, ${t[1]}` : t;
function idOptions(v, all) {
  const name = (f, k) => [f.id, `${f.name || f.id}${k ? ` (${k})` : ''}`];
  return [...(v.sites || []).map(s => name(s, all ? 'site' : '')), ...(all ? [...(v.mainRoads || []).map(r => name(r, 'main road')), ...(v.roads || []).map(r => name(r, 'road')), ...(v.crossings || []).filter(c => c.id).map(c => name(c, c.type))] : [])].filter(o => o[0]);
}
// one end of a nav check: a site, or a point picked on the map
function tokenSelect(v, t, onChange, pick) {
  const opts = idOptions(v, false), here = Array.isArray(t) ? [['@', tokenText(t)]] : opts.some(o => o[0] === t) ? [] : [[t ?? '', t ? `${t} (missing)` : '(choose)']];
  return sel([...here, ...opts, ['+', 'a point on the map…']], Array.isArray(t) ? '@' : t ?? '', val => { if (val === '+') pick(onChange); else if (val !== '@') onChange(val); });
}
// a list of them: each with ×, and an Add select
function tokenList(v, list, onChange, pick, { all = true, order = false } = {}) {
  const box = el('div', { className: 'tokens' });
  list.forEach((t, i) => { const r = el('div', { className: 'row' }, el('span', { textContent: `${order ? `${i + 1}. ` : ''}${tokenText(t)}`, style: 'flex: 1' }));
    if (order && i) r.append(btn('↑', () => { const l = list.slice(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; onChange(l); }, 'Earlier'));
    r.append(btn('×', () => onChange(list.filter((_, q) => q !== i)), 'Remove')); box.append(r); });
  box.append(sel([['', 'Add…'], ...idOptions(v, all), ['+', 'a point on the map…']], '', val => { if (val === '+') pick(p => onChange([...list, p])); else if (val) onChange([...list, val]); }));
  return box;
}

export function renderProps(box, s, ctx) {
  box.innerHTML = '';
  if (!s) {
    box.append(el('div', { className: 'none', innerHTML: 'Nothing selected. Use <b>Select</b> (V) and click a river, lake, site …, or pick a kind under <b>Draw</b>.' }));
    return;
  }
  const v = ctx.vectors, o = s.obj, kind = s.kind, edit = ctx.edit, g = geomOf(kind);
  const set = (key, val) => edit(() => { if (val === undefined || val === '') delete o[key]; else o[key] = val; });
  const head = el('div', { className: 'row' });
  head.append(el('span', { className: 'kindtag', textContent: VECTOR_KINDS[kind].label }), el('span', { className: 'meta', textContent: o.id ? ` ${o.id}` : '' }));
  box.append(head);
  let nameInput = null;
  const nameRow = (key = 'name', label = 'Name') => {
    nameInput = text(o[key], val => edit(() => { const old = o[key]; o[key] = val; if (key === 'name') idFollowsName(v, o, old, val); }), label);
    box.append(row(label, nameInput));
  };
  const idRow = () => box.append(row('Id', text(o.id, val => { if (val) edit(() => { const was = o.id; o.id = val; if (kind === 'site') renameSite(v, was, val); }); })));

  if (kind === 'river') {
    nameRow(); idRow();
    box.append(row('Class', sel([['major', 'major (double line)'], ['stream', 'stream']], o.class, val => set('class', val))));
    const gf = num(o.gorge?.from, val => edit(() => { if (val == null) delete o.gorge; else o.gorge = { from: val, to: o.gorge?.to ?? Math.min(val + 5, o.points.length - 1) }; }));
    const gt = num(o.gorge?.to, val => edit(() => { if (val == null) delete o.gorge; else o.gorge = { from: o.gorge?.from ?? 0, to: val }; }));
    gf.placeholder = 'from'; gt.placeholder = 'to'; gf.title = gt.title = 'Point range of an impassable gorge (cliffs, rapids, waterfalls); empty = none';
    box.append(row('Gorge pts', el('span', { className: 'row' }, gf, gt)));
    lineInfo(box, o.points, true);
    box.append(el('div', { className: 'btns' },
      btn('Reverse flow', () => edit(() => o.points.reverse()), 'Points are listed from the source to the mouth'),
      btn('Continue at mouth', () => ctx.onContinue(false)), btn('Continue at source', () => ctx.onContinue(true))));
    if (s.vertex == null) { wholeLine(box, s, ctx, 'Nastavit celé řece'); gradient(box, s, ctx); }
    vertexBox(box, s, ctx);
  } else if (kind === 'ridge') {
    nameRow(); idRow();
    box.append(row('Profile', sel(['ridge', 'plateau'], o.profile || 'ridge', val => set('profile', val))));
    box.append(row('Cliffs', num(o.cliffs, val => set('cliffs', val), 0.1)));
    lineInfo(box, o.points);
    box.append(el('div', { className: 'btns' }, btn('Reverse', () => edit(() => o.points.reverse())), btn('Continue at end', () => ctx.onContinue(false)), btn('Continue at start', () => ctx.onContinue(true))));
    if (s.vertex == null) wholeLine(box, s, ctx, 'Nastavit celému hřebeni');
    vertexBox(box, s, ctx);
  } else if (kind === 'road') {
    idRow();
    box.append(row('Class', sel([['road', 'road (4 u)'], ['path', 'path (2.5 u)'], ['track', 'track (1.8 u)']], o.class, val => set('class', val))));
    lineInfo(box, o.via);
    box.append(el('div', { className: 'btns' }, btn('Continue at end', () => ctx.onContinue(false)), btn('Continue at start', () => ctx.onContinue(true))));
    vertexBox(box, s, ctx);
  } else if (kind === 'mainRoad') {
    idRow();
    box.append(row('Class', sel([['road', 'road (4 u)'], ['path', 'path (2.5 u)'], ['track', 'track (1.8 u)']], o.class || 'road', val => set('class', val))));
    box.append(el('div', { className: 'meta', textContent: 'Goes through:' }), tokenList(v, o.via || [], val => set('via', val), ctx.pickPoint, { all: false, order: true }));
    lineInfo(box, featurePoints(kind, o, v).filter(p => Number.isFinite(p[0])));
    box.append(el('div', { className: 'btns' }, btn('Continue at end', () => ctx.onContinue(false)), btn('Continue at start', () => ctx.onContinue(true))));
    vertexBox(box, s, ctx);
  } else if (kind === 'navCheck') {
    idRow();
    box.append(row('Type', sel(NAV_CHECKS, o.type, val => edit(() => { o.type = val; if (val === 'separate') o.unless ||= []; else delete o.unless; }))));
    for (const k of ['a', 'b']) box.append(row(k === 'a' ? 'From' : 'To', tokenSelect(v, o[k], val => set(k, val), ctx.pickPoint)));
    if (o.type === 'separate') box.append(el('div', { className: 'meta', textContent: 'The only ways allowed between them:' }), tokenList(v, o.unless || [], val => set('unless', val), ctx.pickPoint));
    box.append(el('div', { className: 'help', textContent: o.type === 'separate' ? 'With these ways closed one cannot get from one to the other, on foot or mounted. Checked on the baked world by tools/bake/verify.js.' : 'One can get from one to the other, on foot and mounted. Checked on the baked world by tools/bake/verify.js.' }));
  } else if (kind === 'lake') {
    nameRow(); idRow();
    box.append(row('Water level', num(o.level, val => set('level', val), 0.1)));
    box.append(el('div', { className: 'meta', textContent: `${o.polygon.length} points · ${Math.round(polygonArea(o.polygon))} u² · ${o.islands?.length || 0} islands · ${o.reeds?.length || 0} reed spots` }));
    vertexBox(box, s, ctx);
  } else if (kind === 'island') {
    nameRow(); idRow();
    box.append(row('Height', num(o.height, val => set('height', val), 0.5)));
    box.append(el('div', { className: 'meta', textContent: `in lake ${s.lake?.name || s.lake?.id} · ${o.polygon.length} points` }));
    vertexBox(box, s, ctx);
  } else if (kind === 'spawnZone') {
    idRow();
    const F = o.fauna || {}, put = (k, val) => edit(() => { const f = { ...o.fauna }; if (val == null) delete f[k]; else f[k] = val; o.fauna = f; });
    for (const k of Object.keys(F)) box.append(row(k, el('span', { className: 'row' }, num(F[k], val => put(k, val), 0.25), btn('×', () => put(k, null), 'Remove'))));
    box.append(row('Add', sel([['', 'an animal…'], ...LOOKS.groups.filter(k => !(k in F))], '', val => { if (val) put(val, 1); })));
    box.append(el('div', { className: 'help', textContent: `Groups per 64 × 64 units; the zone is ${(polygonArea(o.polygon) / 4096).toFixed(1)} times that. The groups are in data/config.json (spawning.groups). Dangerous ones keep away from settlements; the centipede lives only in a Hvozd (a forest label in the zone) or at a rock town.` }));
    vertexBox(box, s, ctx);
  } else if (kind === 'barrier') {
    idRow();
    box.append(row('Min height', num(o.minHeight, val => set('minHeight', val), 1)));
    box.append(row('To water', check(o.toWater, val => set('toWater', val || undefined))));
    box.append(el('div', { className: 'meta', textContent: 'Gates (the ways left open):' }), tokenList(v, o.gates || [], val => set('gates', val), ctx.pickPoint));
    box.append(el('div', { className: 'help', textContent: 'Closed on foot and mounted where steeper than ~27° or above the min height; gates stay open.' }));
    vertexBox(box, s, ctx);
  } else if (kind === 'site') {
    nameRow(); idRow();
    box.append(row('Prefab', sel(SITE_PREFABS.map(q => [q, PREFAB_LABELS[q]]), o.prefab, val => edit(() => { o.prefab = val; }))));
    position(box, kind, o, v, edit);
    box.append(row('Rotation °', num(o.rot, val => set('rot', val ?? 0), 5)));
    const p = o.params || (o.params = {});
    const setP = (k, val) => edit(() => { if (val === undefined || val === '') delete p[k]; else p[k] = val; });
    if (o.prefab === 'village') {
      box.append(row('Size', sel([['', '(by seed)'], 'small', 'medium', 'large'], p.size, val => setP('size', val || undefined))));
      box.append(row('Palisade', tri(p.palisade, val => setP('palisade', val))));
      box.append(row('Gates', num(p.gates, val => setP('gates', val))));
      box.append(row('Court', check(p.court, val => setP('court', val || undefined))));
      box.append(row('River', sel([['', 'one bank'], ['bothBanks', 'both banks (a ford)']], p.riverMode === 'bothBanks' ? 'bothBanks' : '', val => setP('riverMode', val))));
      box.append(row('Waterfront', check(p.waterfront || p.style === 'lake', val => edit(() => { if (p.style === 'lake') delete p.style; if (val) p.waterfront = true; else delete p.waterfront; }))));
      box.append(...lookRows(p, setP, row));
    } else if (o.prefab === 'town') {
      box.append(row('Size', sel(['medium', 'large'], p.size || 'large', val => setP('size', val))));
      box.append(row('Gates', num(p.gates, val => setP('gates', val))));
      box.append(row('Wall', sel([['', 'palisade'], ['stone', 'stone (dry stone on a rampart)']], p.wall === 'stone' ? 'stone' : '', val => setP('wall', val))));
      box.append(row('Moat', sel(['none', 'dug', 'river', 'lake'], p.moat || 'none', val => setP('moat', val))));
      box.append(row('River', sel([['', 'one bank'], ['bothBanks', 'both banks']], p.riverMode === 'bothBanks' ? 'bothBanks' : '', val => setP('riverMode', val))));
      box.append(row('Urban core', check(p.urbanCore, val => setP('urbanCore', val || undefined))));
      box.append(row('Court', check(p.court, val => setP('court', val || undefined))));
      box.append(row('Market', tri(p.market, val => setP('market', val))));
      box.append(row('Twin', check(p.twin, val => setP('twin', val || undefined))));
      box.append(...lookRows(p, setP, row));
    }
    if (isCamp(o)) {
      box.append(row('Size', sel([['', '(by seed)'], 'small', 'medium'], p.size || '', val => setP('size', val))));
      if (o.prefab === 'lumbercamp') box.append(row('Shelter', sel([['', '(by seed)'], ...SHELTERS], p.shelter || '', val => setP('shelter', val))));
      else box.append(row('Kilns', sel([['', '(by seed)'], ...KILNS.map(n => [String(n), String(n)])], String(p.kilns ?? ''), val => setP('kilns', val ? +val : undefined))));
      box.append(el('div', { className: 'help', textContent: `Clears its own place in the forest. Quest anchors for npcs.json and spawners.json: { "site": "${o.id}", "anchor": "npc" } (npc, npc2, questItem, campfire, entrance).` }));
    }
    if (o.prefab === 'village' || o.prefab === 'town') box.append(el('div', { className: 'help', textContent: 'Landmarks: in Params, e.g. "landmarks": [{ "kind": "stoneTower", "name": "Hláska", "at": "hilltop" }] (at: hilltop, riverbank, centre, gate).' }));
    box.append(row('Params', jsonBox(p, val => edit(() => { o.params = val; }), 3)));
    box.append(el('div', { className: 'meta', textContent: `footprint radius ${siteRadius(o)} u (checks)` }));
  } else if (kind === 'spawner') {
    idRow();
    box.append(row('Type', text(o.type, val => set('type', val))));
    box.append(row('Count', num(o.count, val => set('count', val))));
    const siteIds = (v.sites || []).map(x => x.id);
    box.append(row('Site', sel([['', '(none: absolute)'], ...siteIds], o.site || '', val => edit(() => {
      const [x, z] = pointPos(kind, o, v);
      if (val) { o.site = val; delete o.x; delete o.z; o.at = [0, 0]; } else { delete o.site; delete o.at; }
      setPointPos(kind, o, v, x, z);
    }))));
    position(box, kind, o, v, edit);
  } else if (kind === 'label') {
    nameRow('text', 'Text');
    box.append(row('Kind', sel(LABEL_KINDS, o.kind, val => set('kind', val))));
    position(box, kind, o, v, edit);
  } else if (kind === 'peak') {
    nameRow();
    box.append(row('Height', num(o.height, val => set('height', val), 1)));
    position(box, kind, o, v, edit);
  } else if (kind === 'crossing') {
    box.append(row('Type', sel(CROSSING_TYPES, o.type, val => set('type', val))));
    box.append(row('Id', text(o.id, val => set('id', val || undefined), 'to name it in a gate or a nav check')));
    position(box, kind, o, v, edit);
    box.append(el('div', { className: 'help', textContent: 'Overrides the automatic crossing where a road meets a river (within 16 units). A stoneBridge stands in the middle of a town on both banks (its River param); without one here the baker puts it there itself.' }));
  }

  box.append(el('div', { className: 'btns' }, btn('Zoom to', ctx.onZoom), btn(g !== 'point' && s.vertex != null ? 'Delete vertex' : 'Delete', ctx.onDelete, 'Delete key')));
  if (ctx.focusName && nameInput) setTimeout(() => { nameInput.focus(); nameInput.select(); }, 0);
}

function position(box, kind, o, v, edit) {
  const [x, z] = pointPos(kind, o, v);
  const xi = num(round1(x), val => edit(() => setPointPos(kind, o, v, val ?? x, z)), 1), zi = num(round1(z), val => edit(() => setPointPos(kind, o, v, x, val ?? z)), 1);
  box.append(row('x, z', el('span', { className: 'row' }, xi, zi)));
}
function lineInfo(box, pts, flow = false) {
  const len = polylineLength(pts);
  box.append(el('div', { className: 'meta', textContent: `${pts.length} points · ${Math.round(len)} u · ${(len * MILES_PER_UNIT).toFixed(1)} mi${flow ? ' · drawn from the source to the mouth' : ''}` }));
}

/* the width and depth (height) of the points of a river or a ridge: of the selected point (vertexBox), or, with the whole line selected, of all of them.
   Those fields only fill in a form; nothing changes before Apply. */
function dimInput(f, value, placeholder = '') { const i = el('input', { type: 'number', value: value ?? '', step: f.step, min: f.min, placeholder }); return i; }
const readDim = (f, i) => (i.value === '' || !Number.isFinite(+i.value) ? null : Math.max(f.min, +i.value));
const dimLabel = f => `${f.short} (${f.key})`;

// one value for every point; an empty field leaves that value as it is
function wholeLine(box, s, ctx, title) {
  const o = s.obj, b = el('div', { className: 'vertex' }, el('b', { textContent: title }));
  const fields = DIMS[s.kind].map(f => { const i = dimInput(f, null, '–'); b.append(row(dimLabel(f), i)); return [f, i]; });
  b.append(el('div', { className: 'btns' }, btn('Apply', () => {
    const vals = fields.map(([f, i]) => [f, readDim(f, i)]).filter(([, v]) => v != null); if (!vals.length) return;
    ctx.edit(() => { for (const [f, v] of vals) setDim(s.kind, o.class, o.points, f.i, () => v); });
  }, `Overwrites the value of all ${o.points.length} points (Ctrl+Z takes it back)`)));
  box.append(b);
}
// a river that grows on its way: from the values at the source to those at the mouth, evenly along its length
function gradient(box, s, ctx) {
  const o = s.obj, pts = o.points; if (pts.length < 2) return;
  const first = pointDims(s.kind, pts[0], o.class), last = pointDims(s.kind, pts[pts.length - 1], o.class);
  const b = el('div', { className: 'vertex' }, el('b', { textContent: 'Plynule od pramene k ústí' }));
  b.append(row('', el('span', { className: 'row two' }, el('span', { textContent: 'pramen' }), el('span', { textContent: 'ústí' }))));
  const fields = DIMS[s.kind].map((f, n) => { const i = dimInput(f, first[n]), j = dimInput(f, last[n]); b.append(row(dimLabel(f), el('span', { className: 'row two' }, i, j))); return [f, i, j]; });
  b.append(el('div', { className: 'btns' }, btn('Apply', () => ctx.edit(() => {
    for (const [f, i, j] of fields) { const from = readDim(f, i), to = readDim(f, j); if (from != null && to != null) setDim(s.kind, o.class, pts, f.i, dimGradient(pts, from, to)); }
  }), `Overwrites the values of all ${pts.length} points (Ctrl+Z takes it back)`)));
  box.append(b);
}
function vertexBox(box, s, ctx) {
  const pts = featurePoints(s.kind, s.obj, ctx.vectors), dims = DIMS[s.kind];
  const vb = el('div', { className: 'vertex' });
  if (s.vertex == null || !pts[s.vertex]) {
    vb.append(el('div', { className: 'meta', textContent: `Click a vertex to edit it${dims ? ` and its ${dims[0].short} / ${dims[1].short} alone` : ''} (drag to move, Delete removes it, Ctrl+click on the line adds one).` }));
    box.append(vb); return;
  }
  const p = pts[s.vertex];
  const nav = el('span', { className: 'row' },
    btn('◀', () => ctx.onSelectVertex(Math.max(0, s.vertex - 1))), el('span', { textContent: `point ${s.vertex + 1} / ${pts.length}` }),
    btn('▶', () => ctx.onSelectVertex(Math.min(pts.length - 1, s.vertex + 1))));
  if (dims) nav.append(btn(s.kind === 'river' ? 'Whole river' : 'Whole ridge', () => ctx.onSelectVertex(null), 'Selects all of it: values for every point'));
  vb.append(nav);
  const put = (i, val) => { if (val == null) return; ctx.edit(() => { if (byTokens(s.kind)) { const q = [round1(p[0]), round1(p[1])]; q[i] = val; setToken(s.kind, s.obj, s.vertex, q); } else p[i] = val; }); };
  if (byTokens(s.kind) && !Array.isArray(tokensOf(s.kind, s.obj)[s.vertex])) vb.append(el('div', { className: 'meta', textContent: `site ${tokensOf(s.kind, s.obj)[s.vertex]} (drag it away for a point in the open)` }));
  else vb.append(row('x, z', el('span', { className: 'row' }, num(p[0], val => put(0, val)), num(p[1], val => put(1, val)))));
  // (quiet: the panel is not built again, so Tab or a click goes on to the next field instead of losing it)
  if (dims) for (const [n, f] of dims.entries()) {
    const i = dimInput(f, pointDims(s.kind, p, s.obj.class)[n]);
    i.onchange = () => { const v = readDim(f, i); if (v != null) ctx.edit(() => setDim(s.kind, s.obj.class, [p], f.i, () => v), { quiet: true }); i.value = p[f.i] ?? ''; };
    vb.append(row(dimLabel(f), i));
  }
  if (dims) vb.append(el('div', { className: 'help', textContent: 'Only this point. The round handle on the map changes its width too.' }));
  box.append(vb);
}
