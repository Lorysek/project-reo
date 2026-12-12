// tables.html: every file in /data as a table, and the CSV tables as an editor (DESIGN.md §28.4, data/README.md).
// - Viewer: a tab per file, the problem list, filter, sort, "only rows with problems", computed columns (ƒ), Download CSV.
// - Editor (the seven CSV tables): click a cell to edit it (Enter / Tab / Shift + Tab move on, Esc cancels); enum, reference,
//   category and yes / no columns get a list of the allowed values; add, duplicate and delete rows. Changed cells, new rows and
//   deleted rows stay highlighted until saved. After every change the table is written to CSV text and read with the game's own
//   loader (data/load.js readGameData, every file together): the cells it rejects are marked red with its message, the problem
//   list and the computed columns follow at once, exactly as the game would see the data.
// - Save (Chrome / Edge, File System Access API): writes every changed file into the data folder, chosen once per session
//   (the game folder works too: its data/ subfolder is used). Always UTF-8 with BOM, ";" and a decimal comma (csv.js toCsv).
//   A file changed on disk since it was loaded (e.g. in Excel) is only overwritten after a confirmation. Without the API:
//   Download CSV gives the edited table in the same form, to copy into /data.
// The JSON files are shown read-only.
import { readGameData, DATA_FILES } from './load.js';
import { TABLES, TABLE_ORDER } from './schema.js';
import { parseCsv, parseNumber, toCsv } from './csv.js';

const BASE = new URL('data/', location.href);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stripBom = t => t.replace(/^﻿/, '');

/* ---------- the files ---------- */
const texts = {}, failed = {};
await Promise.all(DATA_FILES.map(async f => {
  try {
    const r = await fetch(new URL(f, BASE), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    texts[f] = new TextDecoder('utf-8').decode(await r.arrayBuffer());
  } catch (e) { failed[f] = e.message; }
}));
// the game's own modules for the computed columns (the same formulas as in play); they fail only when config.json is broken
let G = null;
try {
  const [{ CONFIG }, skills, defense] = await Promise.all([import('../config.js'), import('../combat/skills.js'), import('../combat/defense.js')]);
  G = { CONFIG, ...skills, ...defense };
} catch (e) { console.error(e); }

/* ---------- the editable tables: cells as text, in the file's own column order ---------- */
// M[key] = { cols: [{ name, sc: schema column | null, note }], rows: [{ uid, cells: [text], orig: [text] | null (new), del }], saved: file text }
const M = {};
let uidN = 0;
function buildModel(key, text) {
  const S = TABLES[key], P = parseCsv(text), cols = [];
  for (const h of P.header) {
    if (!h.name && P.rows.every(r => !(r.cells[h.col] ?? ''))) continue;   // an empty trailing column
    const low = h.name.toLowerCase();
    cols.push({ name: h.name, src: h.col, sc: S.columns.find(c => c.name.toLowerCase() === low && !cols.some(k => k.sc === c)) || null, note: low === 'note' });
  }
  for (const c of S.columns) if (!cols.some(k => k.sc === c)) cols.push({ name: c.name, src: -1, sc: c, note: false });   // missing in the file: empty = default
  const rows = P.rows.map(r => { const cells = cols.map(c => c.src >= 0 ? (r.cells[c.src] ?? '').replace(/[\r\n]+/g, ' ') : ''); return { uid: ++uidN, cells, orig: [...cells], del: false }; });
  return { key, cols, rows, saved: stripBom(text) };
}
for (const k of TABLE_ORDER) if (texts[TABLES[k].file] != null) M[k] = buildModel(k, texts[TABLES[k].file]);

const isNum = sc => sc && (sc.type === 'num' || sc.type === 'int');
const numText = v => String(+v.toFixed(6)).replace('.', ',');
// a cell as it is written: numbers of number columns as numbers (decimal comma), everything else as typed
const cellOut = (c, s) => { if (isNum(c.sc) && s !== '') { const v = parseNumber(s, { percent: c.sc.percent }); if (Number.isFinite(v)) return v; } return s; };
const liveRows = m => m.rows.filter(r => !r.del);
const modelText = m => toCsv(m.cols.map(c => c.name), liveRows(m).map(r => m.cols.map((c, i) => cellOut(c, r.cells[i]))));
const isDirty = m => !!m && (m.rows.some(r => r.del || !r.orig || r.cells.some((v, i) => v !== r.orig[i])));
const dirtyKeys = () => TABLE_ORDER.filter(k => isDirty(M[k]));

/* ---------- validation: the game's loader over the current text of every file ---------- */
let L = null, problems = [];
function revalidate() {
  const work = { ...texts };
  for (const k of TABLE_ORDER) if (M[k]) work[TABLES[k].file] = modelText(M[k]);
  L = readGameData(work, failed);
  problems = [...L.errors.map(e => ({ ...e, level: 'error' })), ...L.warnings.map(w => ({ ...w, level: 'warning' }))];
  if (G) for (const r of L.tables.enemies) if (!G.CONFIG.enemyLooks[r.look])   // checked by config.js in the game
    problems.push({ level: 'error', file: 'enemies.csv', text: `data/enemies.csv – row ${r._line}, column look: unknown look "${r.look}" (CONFIG.enemyLooks in src/config.js: ${Object.keys(G.CONFIG.enemyLooks).join(', ')}) – the first one is used` });
}
const problemsOf = file => problems.filter(p => p.file === file || p.text.startsWith(`data/${file}`));
function badCells(file) {   // Excel row → Map(column name → message); '' = the row as a whole
  const m = new Map();
  for (const p of problemsOf(file)) {
    const r = /row (\d+)(?:, column (\w+))?/.exec(p.text); if (!r) continue;
    if (!m.has(+r[1])) m.set(+r[1], new Map());
    const cell = m.get(+r[1]), k = r[2] || ''; cell.set(k, cell.has(k) ? `${cell.get(k)}\n${p.text}` : p.text);
  }
  return m;
}

/* ---------- computed columns (from the current, validated tables) ---------- */
const SAMPLES = 41;
function lookups() {
  const by = k => new Map(L.tables[k].map(o => [o.id, o]));
  return { W: by('weapons'), A: by('armor'), F: by('foods'), I: by('items') };
}
const weaponOf = (X, id) => { const w = X.W.get(id); return w ? { damage: [w.damageMin, w.damageMax], swingTime: w.swingTime } : G.CONFIG.combat.unarmed; };
const armorOf = (X, lo) => Object.fromEntries(['head', 'chest', 'legs'].map(s => { const a = X.A.get(lo?.[s]); return [s, a?.slot === s ? a.AR ?? 0 : 0]; }));
const blockOf = (X, id, blocking) => { const s = X.A.get(id); return s?.slot === 'shield' ? s.baseBlock + blocking / 100 * s.skillBonus : 0; };
const loadoutOf = E => ({ weapon: E.weapon, head: E.head, chest: E.chest, legs: E.legs, shield: E.shield });
function hitDamage(W, scale, skill, arBy) {   // expected damage of one landed hit: raw uniform in [min, max], hit location, armour, rounding
  const { CONFIG: C, damageMultiplier, damageAfterArmor } = G; let s = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const raw = (W.damage[0] + (W.damage[1] - W.damage[0]) * i / (SAMPLES - 1)) * scale * damageMultiplier(skill);
    for (const [loc, p] of C.combat.hitLocations) s += p * damageAfterArmor(raw, loc, arBy[loc] || 0);
  }
  return s / SAMPLES;
}
const dps = (W, skill) => (W.damage[0] + W.damage[1]) / 2 * G.damageMultiplier(skill) * G.hitChanceAt(skill) / W.swingTime;
const pct = v => Number.isFinite(v) ? Math.round(v * 1000) / 10 : null;
const r2 = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 4, useGrouping: false });

function computed(key) {
  if (!G) return [];
  const C = G.CONFIG, X = lookups(), enemies = L.tables.enemies;
  const heroAr = armorOf(X, C.player.equipment), heroBlock = blockOf(X, C.player.equipment.shield, 0), heroHp = C.player.maxHealth;
  const vsHero = E => { const W = weaponOf(X, E.weapon); return { W, hit: hitDamage(W, E.damageScale, E.skill, heroAr) }; };
  switch (key) {
    case 'weapons': return [
      { name: 'avgDamage', desc: 'average raw damage of a hit: (damageMin + damageMax) / 2', f: r => r2((r.damageMin + r.damageMax) / 2) },
      { name: 'DPS', desc: 'expected damage per second at skill 0 against no armour: average × hit chance / swingTime', f: r => r2(dps(weaponOf(X, r.id), 0)) },
      { name: 'DPS skill 50', desc: 'as DPS, at skill 50 (damage bonus and hit chance)', f: r => r2(dps(weaponOf(X, r.id), 50)) },
      { name: 'DPS skill 100', desc: 'as DPS, at skill 100', f: r => r2(dps(weaponOf(X, r.id), 100)) },
      ...enemies.map(E => ({ name: `hits: ${E.id}`, desc: `landed hits (skill 0) to kill ${E.name} (${E.id}, ${E.health} health), with its armour by hit location, head hits × ${C.combat.headDamage}`,
        f: r => Math.ceil(E.health / hitDamage(weaponOf(X, r.id), 1, 0, armorOf(X, loadoutOf(E)))) })),
    ];
    case 'armor': return [
      { name: 'reduction %', desc: `damage reduction of hits on its location: AR / (AR + ${C.combat.armorK})`, f: r => r.slot === 'shield' ? null : pct(G.armorReduction(r.AR)) },
      { name: 'block % (0/50/100)', desc: 'shields: block chance at Blocking 0 / 50 / 100', f: r => r.slot !== 'shield' ? null : [0, 50, 100].map(b => nf.format(pct(r.baseBlock + b / 100 * r.skillBonus))).join(' / ') },
    ];
    case 'enemies': return [
      { name: 'DPS vs hero', desc: `expected damage per second against the hero with the starting gear (${Object.values(C.player.equipment).filter(Boolean).join(', ')}; Blocking 0): hit chance × (1 − block) × damage after armour / swingTime`,
        f: E => { const { W, hit } = vsHero(E); return r2(G.hitChanceAt(E.skill) * (1 - heroBlock) * hit / W.swingTime); } },
      { name: 'damage per hit', desc: 'expected damage of one landed hit on the hero (starting gear)', f: E => r2(vsHero(E).hit) },
      { name: 'hits hero survives', desc: `landed hits the hero survives at base health ${heroHp}: ⌈${heroHp} / damage per hit⌉ − 1`, f: E => Math.ceil(heroHp / vsHero(E).hit) - 1 },
      { name: 'time to kill hero (s)', desc: `${heroHp} / DPS vs hero`, f: E => { const { W, hit } = vsHero(E); return r2(heroHp / (G.hitChanceAt(E.skill) * (1 - heroBlock) * hit / W.swingTime)); } },
      { name: 'armour (H/C/L)', desc: 'its AR on head / chest / legs', f: E => { const a = armorOf(X, loadoutOf(E)); return `${a.head} / ${a.chest} / ${a.legs}`; } },
    ];
    case 'foods': {
      const own = id => (X.W.get(id) || X.A.get(id) || X.F.get(id) || X.I.get(id))?.price;
      const cost = id => { const p = L.tables.merchants.filter(o => o.itemId === id).map(o => o.price ?? own(id)); return p.length ? Math.min(...p) : own(id); };
      return [
        { name: 'cost', desc: 'zlaťáky: the lowest merchant price (merchants.csv), else its own price', f: r => cost(r.id) ?? null },
        { name: 'HP per zlaťák', desc: 'hpBonus / cost', f: r => cost(r.id) > 0 ? r2(r.hpBonus / cost(r.id)) : null },
        { name: 'HP-min per zlaťák', desc: 'hpBonus × duration in minutes / cost', f: r => cost(r.id) > 0 ? r2(r.hpBonus * r.duration / 60 / cost(r.id)) : null },
        { name: 'minutes', desc: 'duration / 60', f: r => r2(r.duration / 60) },
      ];
    }
  }
  return [];
}

/* ---------- views: every file as { columns, rows } ---------- */
const flat = (o, pre = '', out = {}) => {
  for (const [k, v] of Object.entries(o || {})) {
    if (k.startsWith('_')) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, pre + k + '.', out); else out[pre + k] = Array.isArray(v) ? JSON.stringify(v) : v;
  }
  return out;
};
function objectTable(list) {
  const rows = list.map(o => flat(o)), cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  return { columns: cols.map(name => ({ name, long: /description|text/.test(name) })), rows: rows.map(r => ({ cells: r })) };
}
// a CSV table: the editable cells (text) plus the computed ones from the validated row of the same Excel line
function csvView(key) {
  const m = M[key]; if (!m) return { columns: [], rows: [], missing: true };
  const S = TABLES[key], bad = badCells(S.file), calc = computed(key), typed = new Map(L.tables[key].map(o => [o._line, o]));
  const cols = m.cols.map((c, i) => ({ name: c.name, i, sc: c.sc, data: true, note: c.note, num: isNum(c.sc),
    desc: c.sc ? `${c.sc.desc}${c.sc.values ? ` (${c.sc.values.join(' / ')})` : ''}` : c.note ? 'your note (ignored by the game)' : 'unknown column (ignored by the game)' }));
  let line = 1;
  const rows = m.rows.map(r => {
    const ln = r.del ? null : ++line, o = ln && typed.get(ln), cells = {};
    cols.forEach(c => { cells[c.name] = r.cells[c.i]; });
    for (const k of calc) { let v = null; try { v = o ? k.f(o) : null; } catch { } cells[k.name] = Number.isFinite(v) || typeof v === 'string' ? v : null; }
    return { cells, line: ln, bad: ln && bad.get(ln), r };
  });
  return { columns: [...cols, ...calc.map(k => ({ ...k, calc: true }))], rows, editable: true };
}
const VIEWS = [
  ...TABLE_ORDER.map(k => ({ key: k, title: TABLES[k].title, file: TABLES[k].file, desc: TABLES[k].desc, build: () => csvView(k) })),
  { key: 'config', title: 'Rules', file: 'config.json', desc: 'General constants (health, combat formulas, skills, carrying, timers): one row per key.', build: () => ({
      columns: [{ name: 'key' }, { name: 'value' }], rows: Object.entries(flat(L.json.config)).map(([k, v]) => ({ cells: { key: k, value: v } })) }) },
  { key: 'quests', title: 'Quests', file: 'quests.json', desc: 'Quests, one row per quest.', build: () => ({
      columns: ['id', 'title', 'giver', 'location', 'objectives', 'reward', 'requires', 'description'].map(name => ({ name, long: name === 'description' })),
      rows: Object.entries(L.json.quests || {}).map(([id, Q]) => ({ cells: { id, title: Q.title, giver: Q.giver, location: Q.location,
        objectives: (Q.objectives || []).map(o => `${o.type} ${o.count} × ${o.enemyType}`).join(', '), reward: (Q.reward?.items || []).map(([i, n]) => `${n} × ${i}`).join(', '),
        requires: (Q.requires || []).join(', ') || null, description: Q.description } })) }) },
  { key: 'dialogues', title: 'Dialogues', file: 'dialogues.json', desc: 'Dialogue nodes, one row per node; "opens when" lists the entry rules that pick it.', build: () => ({
      columns: ['dialogue', 'node', 'opens when', 'text', 'choices'].map(name => ({ name, long: name === 'text' || name === 'choices' })),
      rows: Object.entries(L.json.dialogues || {}).flatMap(([d, D]) => Object.entries(D.nodes || {}).map(([n, N]) => ({ cells: { dialogue: d, node: n,
        'opens when': (D.entry || []).filter(e => e.node === n).map(e => e.quest ? `${e.quest} ${e.state}` : 'always').join(' · ') || null, text: N.text,
        choices: (N.choices || []).map(c => `${c.label}${(c.actions || []).map(a => ` [${a.type}${a.quest ? ' ' + a.quest : ''}]`).join('')}${c.next ? ` → ${c.next}` : ''}`).join(' · ') } }))) }) },
  { key: 'spawners', title: 'Spawn points', file: 'spawners.json', desc: 'Enemy spawn points (near = units from the village centre).', build: () => objectTable(L.json.spawners || []) },
  { key: 'settlements', title: 'Settlements', file: 'settlements.json', desc: 'Villages and towns.', build: () => objectTable(L.json.settlements || []) },
  { key: 'npcs', title: 'NPCs', file: 'npcs.json', desc: 'Friendly NPCs.', build: () => objectTable(L.json.npcs || []) },
];

/* ---------- page state ---------- */
const show = v => v == null || v === '' ? '' : typeof v === 'number' ? nf.format(v) : typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const state = { view: VIEWS[0].key, sort: null, dir: 1, filter: '', onlyBad: false, withCalc: false };
const tabs = $('#tabs'), panel = $('#panel');
const canSave = 'showDirectoryPicker' in window;
let current = null, dir = null, editing = null;

function drawProblems() {
  const P = $('#problems'), nErr = problems.filter(p => p.level === 'error').length, nWarn = problems.length - nErr;
  P.className = 'win' + (problems.length ? '' : ' ok');
  P.innerHTML = problems.length
    ? `<h2>${nErr} errors, ${nWarn} warnings</h2><ul>${problems.map(p => `<li class="${p.level}">${esc(p.text)}</li>`).join('')}</ul>`
    : `<h2>All data files are valid</h2>`;
}
function drawTabs() {
  tabs.innerHTML = VIEWS.map(v => { const n = problemsOf(v.file).length, d = isDirty(M[v.key]);
    return `<button data-k="${v.key}" class="${v.key === state.view ? 'on' : ''}">${d ? '<span class="dot" title="unsaved changes">●</span>' : ''}${esc(v.title)}<span class="file">${v.file}</span>${n ? `<span class="bad">${n}</span>` : ''}</button>`; }).join('');
}
function drawBar() {
  const keys = dirtyKeys(), b = $('#save');
  b.disabled = !keys.length || !canSave;
  b.textContent = keys.length ? `Save ${keys.length === 1 ? TABLES[keys[0]].file : `${keys.length} files`}` : 'Saved';
  b.title = canSave ? (keys.length ? `Writes ${keys.map(k => TABLES[k].file).join(', ')} into the data folder` : 'No unsaved changes') : 'Saving needs Chrome or Edge (File System Access API); use Download CSV and copy the file into /data';
  $('#folder').textContent = !canSave ? 'This browser cannot save files: use Download CSV and copy it into /data.' : dir ? `Data folder: ${dir.name}` : 'The data folder is chosen on the first save.';
}
function refresh(full = true) {   // after an edit: validate everything again, redraw what depends on it
  revalidate(); drawProblems(); drawTabs(); drawBar();
  if (full) render(); else { current = { V: current.V, ...current.V.build() }; drawBody(); }
}

tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; commitEdit(); Object.assign(state, { view: b.dataset.k, sort: null, dir: 1, filter: '', onlyBad: false }); location.hash = b.dataset.k; drawTabs(); render(); });
if (VIEWS.some(v => v.key === location.hash.slice(1))) state.view = location.hash.slice(1);
window.addEventListener('hashchange', () => { const k = location.hash.slice(1); if (k !== state.view && VIEWS.some(v => v.key === k)) { commitEdit(); Object.assign(state, { view: k, sort: null, dir: 1, filter: '', onlyBad: false }); drawTabs(); render(); } });

function render() {
  const V = VIEWS.find(v => v.key === state.view); current = { V, ...V.build() };
  const ed = current.editable;
  panel.innerHTML = `<div class="head"><h2>${esc(V.title)}</h2><code>data/${V.file}</code><span class="desc">${esc(V.desc)}</span></div>
    <div class="tools"><input type="search" placeholder="Filter…" value="${esc(state.filter)}">
      ${ed ? `<label><input type="checkbox" data-o="onlyBad" ${state.onlyBad ? 'checked' : ''}> only rows with problems</label>` : ''}
      ${ed ? '<button data-act="add" title="A new empty row at the end">+ Add row</button><button data-act="discard" title="Back to the file as last loaded or saved">Discard changes</button>' : ''}
      <button data-act="csv">Download CSV</button>
      ${current.columns.some(c => c.calc) ? `<label><input type="checkbox" data-o="withCalc" ${state.withCalc ? 'checked' : ''}> with computed columns</label>` : ''}
      <span class="count"></span></div>
    ${current.missing ? '<p>The file could not be loaded.</p>' : '<div class="scroll"><table><thead></thead><tbody></tbody></table></div>'}
    <div class="legend">${ed ? 'Click a cell to edit it (Enter / Tab: next, Esc: cancel). <span class="sw changed"></span> changed <span class="sw new"></span> new row <span class="sw del"></span> deleted (saved without it) <span class="sw badc"></span> rejected by the game (hover). Hover a column name for its meaning; columns marked ƒ are computed.' : 'Read-only: edit this file in a text editor.'}</div>`;
  const input = panel.querySelector('input[type=search]');
  input.addEventListener('input', () => { state.filter = input.value; drawBody(); });
  panel.querySelectorAll('input[data-o]').forEach(c => c.addEventListener('change', () => { state[c.dataset.o] = c.checked; drawBody(); }));
  panel.querySelector('[data-act=csv]').addEventListener('click', download);
  panel.querySelector('[data-act=add]')?.addEventListener('click', () => addRow());
  panel.querySelector('[data-act=discard]')?.addEventListener('click', discard);
  if (!current.missing) { drawHead(); drawBody(); }
}
function drawHead() {
  const ed = current.editable;
  panel.querySelector('thead').innerHTML = '<tr>' + (ed ? '<th class="act"></th>' : '') + current.columns.map((c, i) => `<th data-i="${i}" class="${c.calc ? 'calc' : ''}" title="${esc(c.desc || '')}">${esc(c.name)}${state.sort === i ? `<span class="arrow">${state.dir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('') + '</tr>';
  panel.querySelector('thead').onclick = e => { const th = e.target.closest('th[data-i]'); if (!th) return; commitEdit(); const i = +th.dataset.i;
    if (state.sort !== i) { state.sort = i; state.dir = 1; } else if (state.dir > 0) state.dir = -1; else state.sort = null;
    drawHead(); drawBody(); };
}
const sortKey = (c, v) => v == null || v === '' ? null : c.num ? (Number.isFinite(parseNumber(v, { percent: c.sc?.percent })) ? parseNumber(v, { percent: c.sc?.percent }) : String(v)) : v;
function visibleRows() {
  const terms = norm(state.filter).split(/\s+/).filter(Boolean), cols = current.columns;
  let rows = current.rows.filter(r => (r.r && !r.r.orig) || ((!state.onlyBad || r.bad) && terms.every(t => cols.some(c => norm(show(r.cells[c.name])).includes(t)))));   // new rows always show
  if (state.sort != null) {
    const c = cols[state.sort];
    rows = [...rows].sort((a, b) => { const x = sortKey(c, a.cells[c.name]), y = sortKey(c, b.cells[c.name]);
      if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'cs')) * state.dir; });
  }
  return rows;
}
function drawBody() {
  const rows = visibleRows(), cols = current.columns, ed = current.editable;
  panel.querySelector('.count').textContent = `${rows.length} of ${current.rows.length} rows`;
  const tb = panel.querySelector('tbody'); if (!tb) return;
  tb.innerHTML = rows.map(row => {
    const R = row.r, cls = [row.bad ? 'bad' : '', R && !R.orig ? 'new' : '', R?.del ? 'del' : ''].filter(Boolean).join(' ');
    const act = ed ? `<td class="act">${R.del ? `<button data-act="restore" title="Keep this row">↺</button>` : `<button data-act="dup" title="Duplicate this row below">⧉</button><button data-act="del" title="Delete this row (on save)">✕</button>`}</td>` : '';
    return `<tr class="${cls}" data-uid="${R ? R.uid : ''}"${row.line ? ` title="row ${row.line}"` : ''}>${act}` + cols.map(c => {
      const v = row.cells[c.name], prob = row.bad && (row.bad.get(c.name) || (cols[0] === c && row.bad.get('')));
      const changed = c.data && R && R.orig && R.cells[c.i] !== R.orig[c.i];
      const num = typeof v === 'number' || (c.num && v !== '' && v != null);
      const k = [num ? 'num' : '', c.calc ? 'calc' : '', c.note ? 'note' : '', c.long ? 'long' : '', v == null || v === '' ? 'empty' : '', prob ? 'badcell' : '',
        changed ? 'changed' : '', c.data && ed && !R.del ? 'ed' : ''].filter(Boolean).join(' ');
      const tip = [prob, changed ? `was: ${R.orig[c.i] === '' ? '(empty)' : R.orig[c.i]}` : ''].filter(Boolean).join('\n');
      return `<td class="${k}"${c.data ? ` data-c="${c.i}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}>${v == null || v === '' ? (c.calc ? '—' : '') : esc(show(v))}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

/* ---------- editing ---------- */
const model = () => M[current?.V.key];
const rowByUid = uid => model()?.rows.find(r => r.uid === +uid);
// the allowed values of a column, as [value, label]: enum values, yes / no, ids of the referenced table, food categories
function choices(sc) {
  if (!sc) return null;
  const ids = (key, pick = () => true) => { const m = M[key]; if (!m) return []; const ci = m.cols.findIndex(c => c.sc?.name === 'id'), ni = m.cols.findIndex(c => c.sc?.name === 'name');
    return liveRows(m).filter(r => r.cells[ci] && pick(r, m)).map(r => [r.cells[ci], `${r.cells[ci]}${ni >= 0 && r.cells[ni] ? ` – ${r.cells[ni]}` : ''}`]); };
  const slotIs = s => (r, m) => r.cells[m.cols.findIndex(c => c.sc?.name === 'slot')] === s;
  if (sc.type === 'enum') return sc.values.map(v => [v, v]);
  if (sc.type === 'bool') return [['1', '1 (yes)'], ['0', '0 (no)']];
  if (sc.type !== 'ref') return null;
  switch (sc.ref) {
    case 'item': return ['weapons', 'armor', 'foods', 'items'].flatMap(k => ids(k));
    case 'weapon': return ids('weapons');
    case 'head': case 'chest': case 'legs': case 'shield': return ids('armor', slotIs(sc.ref));
    case 'loot': { const m = M.loot; if (!m) return []; const ci = m.cols.findIndex(c => c.sc?.name === 'lootTableId'); return [...new Set(liveRows(m).map(r => r.cells[ci]).filter(Boolean))].map(v => [v, v]); }
    case 'category': return (L.json.config?.food?.categories || []).map(c => [c.id, `${c.id} – ${c.name}`]);
  }
  return null;
}
// a quick check while typing (the loader gives the final word after the change)
function quickCheck(sc, s) {
  if (!sc || s === '') return '';
  if (isNum(sc)) {
    const v = parseNumber(s, { percent: sc.percent });
    if (!Number.isFinite(v)) return 'not a number (use a decimal comma or point)';
    if (sc.type === 'int' && !Number.isInteger(v)) return 'must be a whole number';
    if (sc.min != null && v < sc.min) return `at least ${String(sc.min).replace('.', ',')}`;
    if (sc.max != null && v > sc.max) return `at most ${String(sc.max).replace('.', ',')}`;
  }
  if (sc.type === 'id' && !/^[a-z0-9_]+$/.test(s)) return 'use a–z, 0–9 and _ only';
  return '';
}
function startEdit(td) {
  commitEdit();
  const tr = td.closest('tr'), R = rowByUid(tr.dataset.uid), ci = +td.dataset.c, m = model(); if (!R || R.del) return;
  const col = m.cols[ci], sc = col.sc, val = R.cells[ci], opts = choices(sc);
  let el;
  if (opts) {
    const req = sc.req === true && sc.def === undefined;
    const list = [...(req && val !== '' ? [] : [['', sc.def !== undefined && sc.def !== null && sc.def !== '' ? `(empty = ${sc.def})` : '(empty)']]), ...opts];
    if (val !== '' && !opts.some(o => o[0] === val)) list.push([val, `${val} (unknown)`]);
    el = document.createElement('select');
    el.innerHTML = list.map(([v, l]) => `<option value="${esc(v)}"${v === val ? ' selected' : ''}>${esc(l)}</option>`).join('');
    el.addEventListener('change', () => commitEdit());
  } else {
    el = document.createElement('input'); el.type = 'text'; el.value = val; el.spellcheck = false;
    if (col.note || sc?.type === 'text') el.classList.add('wide');
    const hint = () => { const m = quickCheck(sc, el.value.trim()); el.classList.toggle('invalid', !!m); el.title = m; };
    el.addEventListener('input', hint); hint();
  }
  el.className += ' cellinput';
  td.classList.add('editing'); td.textContent = ''; td.appendChild(el);
  editing = { td, el, R, ci, uid: R.uid };
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const ed = editing; commitEdit(); moveFrom(ed.uid, ed.ci, e.key === 'Enter' ? 'down' : e.shiftKey ? 'left' : 'right'); }
  });
  el.addEventListener('blur', () => setTimeout(() => { if (editing?.el === el) commitEdit(); }, 0));
  el.focus(); if (el.select) el.select();
}
function cancelEdit() { if (!editing) return; editing = null; drawBody(); }
function commitEdit() {
  if (!editing) return;
  const { el, R, ci } = editing; editing = null;
  const col = model().cols[ci];
  let s = el.value.replace(/[\r\n]+/g, ' ').trim();
  if (isNum(col.sc) && s !== '') { const v = parseNumber(s, { percent: col.sc.percent }); if (Number.isFinite(v)) s = numText(v); }   // 1.5 / 35 % → 1,5 / 0,35
  if (s === R.cells[ci]) { drawBody(); return; }
  R.cells[ci] = s; refresh(false);
}
function moveFrom(uid, ci, how) {   // the next editable cell after Enter (below) or Tab (right / left)
  const trs = [...panel.querySelectorAll('tbody tr')].filter(tr => !tr.classList.contains('del'));
  let r = trs.findIndex(tr => tr.dataset.uid === String(uid)); if (r < 0) return;
  const tds = tr => [...tr.querySelectorAll('td[data-c]')];
  let c = tds(trs[r]).findIndex(td => +td.dataset.c === ci);
  if (how === 'down') r++; else if (how === 'right') { c++; if (c >= tds(trs[r]).length) { c = 0; r++; } } else { c--; if (c < 0) { r--; c = r >= 0 ? tds(trs[r]).length - 1 : 0; } }
  if (r < 0 || r >= trs.length) return;
  const td = tds(trs[r])[c]; if (td) { td.scrollIntoView({ block: 'nearest', inline: 'nearest' }); startEdit(td); }
}
panel.addEventListener('click', e => {
  const b = e.target.closest('td.act button');
  if (b) { const R = rowByUid(b.closest('tr').dataset.uid); if (!R) return; commitEdit();
    if (b.dataset.act === 'del') { if (!R.orig) model().rows.splice(model().rows.indexOf(R), 1); else R.del = true; }   // a new row just goes
    else if (b.dataset.act === 'restore') R.del = false;
    else if (b.dataset.act === 'dup') return addRow(R);
    refresh(false); return; }
});
// a cell is opened on mousedown: committing the open editor redraws the table, so the clicked cell is found again by row and column
panel.addEventListener('mousedown', e => {
  const td = e.target.closest('td.ed'); if (!td || td.classList.contains('editing') || e.button !== 0) return;
  e.preventDefault();   // keeps the focus on the editor that is about to open
  const uid = td.closest('tr').dataset.uid, ci = td.dataset.c;
  commitEdit();
  const again = panel.querySelector(`tr[data-uid="${uid}"] td.ed[data-c="${ci}"]`); if (again) startEdit(again);
});
// a new row: empty (every default applies), or a copy of `from` below it with a free id
function addRow(from = null) {
  const m = model(); if (!m) return;
  const cells = from ? [...from.cells] : m.cols.map(() => '');
  const ci = m.cols.findIndex(c => c.sc?.name === 'id' && c.sc.unique !== false);
  if (from && ci >= 0 && cells[ci]) { const used = new Set(m.rows.map(r => r.cells[ci])); let n = 2; while (used.has(`${from.cells[ci]}_${n}`)) n++; cells[ci] = `${from.cells[ci]}_${n}`; }
  const R = { uid: ++uidN, cells, orig: null, del: false };
  if (from) m.rows.splice(m.rows.indexOf(from) + 1, 0, R); else m.rows.push(R);
  refresh(false);
  const td = panel.querySelector(`tr[data-uid="${R.uid}"] td.ed`); if (td) { td.scrollIntoView({ block: 'nearest' }); startEdit(td); }
}
function discard() {
  const m = model(); if (!m || !isDirty(m)) return;
  if (!confirm(`Discard every unsaved change in ${TABLES[m.key].file}?`)) return;
  editing = null; M[m.key] = buildModel(m.key, m.saved); refresh();
}

/* ---------- saving: File System Access API (Chrome / Edge), the folder chosen once per session ---------- */
async function hasFile(d, name) { try { await d.getFileHandle(name); return true; } catch { return false; } }
async function dataFolder() {
  if (dir) return dir;
  let d = await showDirectoryPicker({ id: 'diorama-data', mode: 'readwrite' });
  if (!(await hasFile(d, 'config.json'))) {   // the game folder: use its data/
    let sub = null; try { sub = await d.getDirectoryHandle('data'); } catch { }
    if (sub && await hasFile(sub, 'config.json')) d = sub;
    else { alert(`"${d.name}" is not the data folder (it has no config.json). Choose the game's data folder.`); return null; }
  }
  if ((await d.queryPermission?.({ mode: 'readwrite' })) !== 'granted' && (await d.requestPermission?.({ mode: 'readwrite' })) !== 'granted') return null;
  dir = d; drawBar(); return dir;
}
async function save() {
  commitEdit();
  const keys = dirtyKeys(); if (!keys.length || !canSave) return;
  const errs = keys.flatMap(k => problemsOf(TABLES[k].file).filter(p => p.level === 'error'));
  if (errs.length && !confirm(`${errs.length} error${errs.length > 1 ? 's' : ''} in ${keys.map(k => TABLES[k].file).join(', ')} (the game skips or clears those cells).\nSave anyway?`)) return;
  let d; try { d = await dataFolder(); } catch (e) { if (e.name !== 'AbortError') alert(`Could not open the folder: ${e.message}`); return; }
  if (!d) return;
  const done = [];
  for (const k of keys) {
    const m = M[k], file = TABLES[k].file;
    try {
      const fh = await d.getFileHandle(file, { create: true });
      const onDisk = stripBom(await (await fh.getFile()).text());
      if (onDisk.replace(/\r\n/g, '\n') !== m.saved.replace(/\r\n/g, '\n') && !confirm(`data/${file} was changed on disk since this page loaded it (in Excel or another editor?).\nOverwrite it with the table shown here?`)) continue;
      const text = modelText(m), w = await fh.createWritable();
      await w.write(new Blob([text], { type: 'text/csv;charset=utf-8' })); await w.close();
      m.saved = stripBom(text); texts[file] = text;
      m.rows = m.rows.filter(r => !r.del); for (const r of m.rows) r.orig = [...r.cells];
      done.push(file);
    } catch (e) { alert(`Saving data/${file} failed: ${e.message}`); }
  }
  refresh();
  if (done.length) status(`Saved ${done.join(', ')} into ${d.name} (UTF-8 with BOM, ";" and decimal comma). Reload the game to use them.`);
}
let statusT = 0;
function status(msg) { const s = $('#status'); s.textContent = msg; s.hidden = false; clearTimeout(statusT); statusT = setTimeout(() => { s.hidden = true; }, 6000); }
$('#save').addEventListener('click', save);
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } });
addEventListener('beforeunload', e => { if (dirtyKeys().length) { e.preventDefault(); e.returnValue = ''; } });

// CSV in the Czech Excel form (BOM, ";", decimal comma). A CSV table: the edited table as it would be saved (computed columns
// added when ticked); a JSON file: its table view.
function download() {
  commitEdit();
  const m = model(), name = current.V.file.endsWith('.csv') ? current.V.file : current.V.file.replace(/\.json$/, '.csv');
  let text;
  if (m && !state.withCalc) text = modelText(m);
  else {
    const cols = current.columns.filter(c => !c.calc || state.withCalc), rows = current.rows.filter(r => !r.r?.del);
    text = toCsv(cols.map(c => c.name), rows.map(r => cols.map(c => c.data && m ? cellOut(m.cols[c.i], r.cells[c.name]) : r.cells[c.name])));
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

refresh();
