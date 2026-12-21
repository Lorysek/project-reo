// tables.html: every file in /data as a table, and the CSV tables as an editor (DESIGN.md §28.4, data/README.md).
// - Viewer: a tab per file, the problem list, filter, sort, "only rows with problems", computed columns (ƒ), Download CSV;
//   tables with material / tier columns (weapons, armour) can be filtered by them and grouped by them.
// - Editor (the seven CSV tables): click a cell to edit it (Enter / Tab / Shift + Tab move on, Esc cancels); enum, reference,
//   category and yes / no columns get a list of the allowed values; add, duplicate and delete rows. Changed cells, new rows and
//   deleted rows stay highlighted until saved. After every change the table is written to CSV text and read with the game's own
//   loader (data/load.js readGameData, every file together): the cells it rejects are marked red with its message, the problem
//   list and the computed columns follow at once, exactly as the game would see the data.
// - Save: PUT /api/data/<file> to the local dev server (tools/devserver.js, started by spustit.bat / tabulky.bat), which keeps a
//   backup, writes atomically, always UTF-8 with BOM (the text is ";" and decimal comma from csv.js toCsv), and refuses with 409
//   when the file changed on disk since this page loaded it (Excel): then "Přepsat / Načíst znovu". After a save the file is
//   fetched again and the table rebuilt from it. Editing is enabled only when GET /api/ping answers (not with npx serve or on a
//   static host); Download CSV always works.
// The JSON files are shown read-only.
import { devServerStatus, showRestartBanner } from '../utils/devserverCheck.js';
import { readGameData, DATA_FILES } from './load.js';
import { TABLES, TABLE_ORDER } from './schema.js';
import { parseCsv, parseNumber, toCsv } from './csv.js';

const BASE = new URL('data/', location.href);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stripBom = t => t.replace(/^﻿/, '');

/* ---------- the files ---------- */
const texts = {}, failed = {}, fileMod = {};   // fileMod: the file's modification time (ms) for the version this page holds
// X-File-Mtime from tools/devserver.js (exact), else Last-Modified (whole seconds), else null
const mtimeOf = r => { const x = Number(r.headers.get('X-File-Mtime')); if (Number.isFinite(x) && x > 0) return x; const lm = Date.parse(r.headers.get('Last-Modified') || ''); return Number.isFinite(lm) ? lm : null; };
await Promise.all(DATA_FILES.map(async f => {
  try {
    const r = await fetch(new URL(f, BASE), { cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    texts[f] = new TextDecoder('utf-8').decode(await r.arrayBuffer());
    fileMod[f] = mtimeOf(r);
  } catch (e) { failed[f] = e.message; }
}));
// editing needs the local dev server (tools/devserver.js); with npx serve or a static host the tables are read-only
const API = new URL('api/', location.href);
let canEdit = false;
{ const srv = await devServerStatus(new URL('.', location.href).href); canEdit = srv.server;
  if (srv.server && !srv.current) showRestartBanner('spustit.bat or tabulky.bat'); }   // an old server answers "unknown API" to newer requests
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
  if (G) for (const r of L.tables.enemies) if (!G.CONFIG.enemyLooks[r.look] && !G.CONFIG.animalLooks[r.look])   // checked by config.js in the game
    problems.push({ level: 'error', file: 'enemies.csv', text: `data/enemies.csv – row ${r._line}, column look: unknown look "${r.look}" (CONFIG.enemyLooks / animalLooks in src/config.js: ${[...Object.keys(G.CONFIG.enemyLooks), ...Object.keys(G.CONFIG.animalLooks)].join(', ')}) – the first one is used` });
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
const weaponOf = (X, id) => { const w = X.W.get(id);
  return w ? { damage: [w.damageMin, w.damageMax], swingTime: w.swingTime, armorPen: w.armorPen, blockedDamage: w.blockedDamage, parryBonus: w.parryBonus } : G.CONFIG.combat.unarmed; };
// AR by location of a loadout, plus an animal's natural armour (nat) on every location
const armorOf = (X, lo, nat = 0) => Object.fromEntries(['head', 'chest', 'legs'].map(s => { const a = X.A.get(lo?.[s]); return [s, (a?.slot === s ? a.AR ?? 0 : 0) + nat]; }));
// block chance as in combat/defense.js: shield (at the Blocking skill) + the wielded weapon's parryBonus, capped at combat.maxBlock;
// resistOf = the shield's breakResist (a blocked hit deals the attacker's blockedDamage × (1 − breakResist))
const blockOf = (X, lo, blocking) => { const s = X.A.get(lo?.shield), w = X.W.get(lo?.weapon);
  return Math.min(G.CONFIG.combat.maxBlock, (s?.slot === 'shield' ? s.baseBlock + blocking / 100 * s.skillBonus : 0) + (w?.parryBonus || 0)); };
const resistOf = (X, lo) => { const s = X.A.get(lo?.shield); return s?.slot === 'shield' ? s.breakResist || 0 : 0; };
const loadoutOf = E => ({ weapon: E.weapon, head: E.head, chest: E.chest, legs: E.legs, shield: E.shield });
function hitDamage(W, scale, skill, arBy, tough = 0) {   // expected damage of one landed hit: raw uniform in [min, max], hit location, armour less armorPen, toughness, rounding
  const { CONFIG: C, damageMultiplier, damageAfterArmor } = G; let s = 0; const keep = 1 - (W.armorPen || 0);
  for (let i = 0; i < SAMPLES; i++) {
    const raw = (W.damage[0] + (W.damage[1] - W.damage[0]) * i / (SAMPLES - 1)) * scale * damageMultiplier(skill);
    for (const [loc, p] of C.combat.hitLocations) s += p * damageAfterArmor(raw, loc, (arBy[loc] || 0) * keep, tough);
  }
  return s / SAMPLES;
}
// expected damage of one swing that passed the hit roll, against a block chance `block`: a blocked one still deals
// blockedDamage × (1 − the shield's breakResist `resist`)
const swingDamage = (W, scale, skill, arBy, block, resist = 0) => (1 - block) * hitDamage(W, scale, skill, arBy)
  + (W.blockedDamage > 0 && resist < 1 ? block * hitDamage(W, scale * W.blockedDamage * (1 - resist), skill, arBy) : 0);
const dps = (W, skill) => (W.damage[0] + W.damage[1]) / 2 * G.damageMultiplier(skill) * G.hitChanceAt(skill) / W.swingTime;
const pct = v => Number.isFinite(v) ? Math.round(v * 1000) / 10 : null;
const r2 = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
const nf = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 4, useGrouping: false });

function computed(key) {
  if (!G) return [];
  const C = G.CONFIG, X = lookups(), enemies = L.tables.enemies;
  const heroAr = armorOf(X, C.player.equipment), heroBlock = blockOf(X, C.player.equipment, 0), heroResist = resistOf(X, C.player.equipment), heroHp = C.player.maxHealth;
  const vsHero = E => { const W = weaponOf(X, E.weapon); return { W, hit: hitDamage(W, E.damageScale, E.skill, heroAr), swing: swingDamage(W, E.damageScale, E.skill, heroAr, heroBlock, heroResist) }; };
  const armored = enemies.find(E => E.kind === 'armored'), armoredAr = armored && armorOf(X, loadoutOf(armored)), armoredBlock = armored && blockOf(X, loadoutOf(armored), armored.blocking);
  const armoredResist = armored ? resistOf(X, loadoutOf(armored)) : 0;
  // the armour tiers: a full set of each tier (the first head / chest / legs piece of that tier), and the shields
  const body = L.tables.armor.filter(a => a.slot !== 'shield'), shields = L.tables.armor.filter(a => a.slot === 'shield');
  const tiers = [...new Set(body.map(a => a.tier ?? 0))].sort((a, b) => a - b).map(t => {
    const set = Object.fromEntries(['head', 'chest', 'legs'].map(s => [s, body.find(a => (a.tier ?? 0) === t && a.slot === s)?.id ?? null]));
    return { t, set, mat: [...new Set(body.filter(a => (a.tier ?? 0) === t).map(a => a.material).filter(Boolean))].join('/') || '—' };
  });
  switch (key) {
    case 'weapons': return [
      { name: 'avgDamage', desc: 'average raw damage of a hit: (damageMin + damageMax) / 2', f: r => r2((r.damageMin + r.damageMax) / 2) },
      { name: 'DPS', desc: 'expected damage per second at skill 0 against no armour: average × hit chance / swingTime', f: r => r2(dps(weaponOf(X, r.id), 0)) },
      { name: 'DPS skill 50', desc: 'as DPS, at skill 50 (damage bonus and hit chance)', f: r => r2(dps(weaponOf(X, r.id), 50)) },
      { name: 'DPS skill 100', desc: 'as DPS, at skill 100', f: r => r2(dps(weaponOf(X, r.id), 100)) },
      { name: 'průraz %', desc: 'armorPen: the share of the target\'s armour (AR) the weapon ignores; reduction = effAR / (effAR + armorK), effAR = AR × (1 − armorPen)', f: r => pct(r.armorPen || 0) },
      ...tiers.map(T => ({ name: `vs tier ${T.t} (${T.mat})`, desc: `expected damage of one landed hit (skill 0) against a full tier ${T.t} set (${Object.values(T.set).filter(Boolean).join(', ') || 'nothing'}), by hit location, armour less armorPen`,
        f: r => r2(hitDamage(weaponOf(X, r.id), 1, 0, armorOf(X, T.set))) })),
      ...shields.map(S => ({ name: `through ${S.id}`, desc: `expected damage of a hit blocked by ${S.name} (${S.id}, odolnost ${pct(S.breakResist || 0)} %), no armour, skill 0: average × blockedDamage × (1 − breakResist)`,
        f: r => { const W = weaponOf(X, r.id); return W.blockedDamage > 0 ? r2(hitDamage(W, W.blockedDamage * (1 - (S.breakResist || 0)), 0, {})) : 0; } })),
      ...enemies.filter((E, i) => enemies.findIndex(o => o.kind === E.kind) === i).map(E => ({ name: `hits: ${E.kind}`, desc: `landed hits (skill 0) to kill ${E.name} (${E.id}, the first row of kind ${E.kind}, ${E.health} health), with its armour (and natural armour, toughness) by hit location, head hits × ${C.combat.headDamage}; no regeneration`,
        f: r => Math.ceil(E.health / hitDamage(weaponOf(X, r.id), 1, 0, armorOf(X, loadoutOf(E), E.naturalAR || 0), E.toughness || 0)) })),
      ...(armored ? [
        { name: 'dmg vs armored', desc: `expected damage of a swing that hits (skill 0) against the armored test enemy ${armored.name} (${armored.id}: AR ${armoredAr.head} / ${armoredAr.chest} / ${armoredAr.legs}, block ${pct(armoredBlock)} %): armour less armorPen, a blocked hit deals blockedDamage`,
          f: r => r2(swingDamage(weaponOf(X, r.id), 1, 0, armoredAr, armoredBlock, armoredResist)) },
        { name: 'DPS vs armored', desc: `dmg vs armored × hit chance (skill 0) / swingTime`, f: r => { const W = weaponOf(X, r.id); return r2(swingDamage(W, 1, 0, armoredAr, armoredBlock, armoredResist) * G.hitChanceAt(0) / W.swingTime); } },
      ] : []),
    ];
    case 'armor': return [
      { name: 'reduction %', desc: `damage reduction of hits on its location: AR / (AR + ${C.combat.armorK})`, f: r => r.slot === 'shield' ? null : pct(G.armorReduction(r.AR)) },
      { name: 'block % (0/50/100)', desc: 'shields: block chance at Blocking 0 / 50 / 100', f: r => r.slot !== 'shield' ? null : [0, 50, 100].map(b => nf.format(pct(r.baseBlock + b / 100 * r.skillBonus))).join(' / ') },
      { name: 'odolnost %', desc: 'shields: breakResist, how much of the blockedDamage that goes through a block the shield stops (a blocked hit deals blockedDamage × (1 − breakResist))', f: r => r.slot !== 'shield' ? null : pct(r.breakResist || 0) },
    ];
    case 'enemies': return [
      { name: 'DPS vs hero', desc: `expected damage per second against the hero with the starting gear (${Object.values(C.player.equipment).filter(Boolean).join(', ')}; Blocking 0): hit chance × ((1 − block) × damage after armour + block × the weapon's blockedDamage share) / swingTime; block = shield + the hero's weapon parryBonus`,
        f: E => { const { W, swing } = vsHero(E); return r2(G.hitChanceAt(E.skill) * swing / W.swingTime); } },
      { name: 'damage per hit', desc: 'expected damage of one landed hit on the hero (starting gear)', f: E => r2(vsHero(E).hit) },
      { name: 'hits hero survives', desc: `landed hits the hero survives at base health ${heroHp}: ⌈${heroHp} / damage per hit⌉ − 1`, f: E => Math.ceil(heroHp / vsHero(E).hit) - 1 },
      { name: 'time to kill hero (s)', desc: `${heroHp} / DPS vs hero`, f: E => { const { W, swing } = vsHero(E); return r2(heroHp / (G.hitChanceAt(E.skill) * swing / W.swingTime)); } },
      { name: 'armour (H/C/L)', desc: 'its AR on head / chest / legs (worn armour + naturalAR)', f: E => { const a = armorOf(X, loadoutOf(E), E.naturalAR || 0); return `${a.head} / ${a.chest} / ${a.legs}`; } },
      { name: 'run speed', desc: `units / s in a chase: runSpeed, or runSpeedMult × the hero's run speed (${C.hero.speed})`, f: E => r2(E.runSpeedMult != null ? E.runSpeedMult * C.hero.speed : E.runSpeed) },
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
  return { columns: [...cols, ...calc.map(k => ({ ...k, calc: true }))], rows, editable: canEdit, csv: true };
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
  { key: 'spawners', title: 'Spawn points', file: 'spawners.json', desc: 'Enemy spawn points (at = units from the centre of the site named by site).', build: () => objectTable(L.json.spawners || []) },
  { key: 'settlements', title: 'Settlements', file: 'settlements.json', desc: 'Villages and towns: what the data adds to a village or town site (site = its id; positions in units from its centre).', build: () => objectTable(L.json.settlements || []) },
  { key: 'npcs', title: 'NPCs', file: 'npcs.json', desc: 'Friendly NPCs.', build: () => objectTable(L.json.npcs || []) },
];

/* ---------- page state ---------- */
const show = v => v == null || v === '' ? '' : typeof v === 'number' ? nf.format(v) : typeof v === 'boolean' ? (v ? '1' : '0') : String(v);
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const state = { view: VIEWS[0].key, sort: null, dir: 1, filter: '', onlyBad: false, withCalc: false, material: '', tier: '', group: '' };
const tabs = $('#tabs'), panel = $('#panel');
let current = null, editing = null, saving = false;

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
  b.hidden = !canEdit; b.disabled = !keys.length || saving;
  b.textContent = keys.length ? `Save ${keys.length === 1 ? TABLES[keys[0]].file : `${keys.length} files`}` : 'Saved';
  b.title = keys.length ? `Writes ${keys.map(k => TABLES[k].file).join(', ')} into data/ (the previous version goes to data/backup/)` : 'No unsaved changes';
  $('#folder').textContent = canEdit ? 'Saving into data/ through the local server (previous versions in data/backup/).' : 'Úpravy fungují jen při spuštění přes spustit.bat / tabulky.bat. Download CSV funguje vždy.';
  $('#folder').classList.toggle('off', !canEdit);
}
function refresh(full = true) {   // after an edit: validate everything again, redraw what depends on it
  revalidate(); drawProblems(); drawTabs(); drawBar();
  if (full) render(); else { current = { V: current.V, ...current.V.build() }; drawBody(); }
}

tabs.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; commitEdit(); Object.assign(state, { view: b.dataset.k, sort: null, dir: 1, filter: '', onlyBad: false, material: '', tier: '' }); location.hash = b.dataset.k; drawTabs(); render(); });
if (VIEWS.some(v => v.key === location.hash.slice(1))) state.view = location.hash.slice(1);
window.addEventListener('hashchange', () => { const k = location.hash.slice(1); if (k !== state.view && VIEWS.some(v => v.key === k)) { commitEdit(); Object.assign(state, { view: k, sort: null, dir: 1, filter: '', onlyBad: false, material: '', tier: '' }); drawTabs(); render(); } });

function render() {
  const V = VIEWS.find(v => v.key === state.view); current = { V, ...V.build() };
  const ed = current.editable;
  panel.innerHTML = `<div class="head"><h2>${esc(V.title)}</h2><code>data/${V.file}</code><span class="desc">${esc(V.desc)}</span></div>
    <div class="tools"><input type="search" placeholder="Filter…" value="${esc(state.filter)}">
      ${matTools()}
      ${current.csv ? `<label><input type="checkbox" data-o="onlyBad" ${state.onlyBad ? 'checked' : ''}> only rows with problems</label>` : ''}
      ${ed ? '<button data-act="add" title="A new empty row at the end">+ Add row</button><button data-act="discard" title="Back to the file as last loaded or saved">Discard changes</button>' : ''}
      <button data-act="csv">Download CSV</button>
      ${current.columns.some(c => c.calc) ? `<label><input type="checkbox" data-o="withCalc" ${state.withCalc ? 'checked' : ''}> with computed columns</label>` : ''}
      <span class="count"></span></div>
    ${current.missing ? '<p>The file could not be loaded.</p>' : '<div class="scroll"><table><thead></thead><tbody></tbody></table></div>'}
    <div class="legend">${ed ? 'Click a cell to edit it (Enter / Tab: next, Esc: cancel). <span class="sw changed"></span> changed <span class="sw new"></span> new row <span class="sw del"></span> deleted (saved without it) <span class="sw badc"></span> rejected by the game (hover). Hover a column name for its meaning; columns marked ƒ are computed.' : current.csv ? 'Úpravy fungují jen při spuštění přes spustit.bat / tabulky.bat (lokální server, který umí ukládat). Download CSV funguje vždy.' : 'Read-only: edit this file in a text editor.'}</div>`;
  const input = panel.querySelector('input[type=search]');
  input.addEventListener('input', () => { state.filter = input.value; drawBody(); });
  panel.querySelectorAll('input[data-o]').forEach(c => c.addEventListener('change', () => { state[c.dataset.o] = c.checked; drawBody(); }));
  panel.querySelectorAll('select[data-s]').forEach(c => c.addEventListener('change', () => { state[c.dataset.s] = c.value; drawBody(); }));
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
// material / tier filter and grouping (tables with those columns): selects for the tools bar
const hasCol = n => current?.columns.some(c => c.name === n);
const valuesOf = n => [...new Set(current.rows.map(r => r.cells[n]).filter(v => v != null && v !== ''))].sort((a, b) => (+a - +b) || String(a).localeCompare(String(b), 'cs'));
function matTools() {
  if (!hasCol('material') && !hasCol('tier')) return '';
  const sel = (key, label, vals) => `<label>${label} <select data-s="${key}"><option value="">all</option>${vals.map(v => `<option${String(state[key]) === String(v) ? ' selected' : ''}>${esc(show(v))}</option>`).join('')}</select></label>`;
  return (hasCol('material') ? sel('material', 'material', valuesOf('material')) : '') + (hasCol('tier') ? sel('tier', 'tier', valuesOf('tier')) : '')
    + `<label>group by <select data-s="group"><option value="">—</option>${['material', 'tier'].filter(hasCol).map(n => `<option${state.group === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
}
const groupOf = row => state.group && hasCol(state.group) ? show(row.cells[state.group] ?? '') : null;
function visibleRows() {
  const terms = norm(state.filter).split(/\s+/).filter(Boolean), cols = current.columns;
  const byMat = r => (!state.material || !hasCol('material') || show(r.cells.material) === state.material) && (state.tier === '' || !hasCol('tier') || show(r.cells.tier) === state.tier);
  let rows = current.rows.filter(r => (r.r && !r.r.orig) || ((!state.onlyBad || r.bad) && byMat(r) && terms.every(t => cols.some(c => norm(show(r.cells[c.name])).includes(t)))));   // new rows always show
  if (state.sort != null) {
    const c = cols[state.sort];
    rows = [...rows].sort((a, b) => { const x = sortKey(c, a.cells[c.name]), y = sortKey(c, b.cells[c.name]);
      if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'cs')) * state.dir; });
  }
  if (groupOf(rows[0] || { cells: {} }) !== null) {   // grouped: stable by the group value (tiers numerically), the sort kept inside a group
    const key = r => groupOf(r), num = state.group === 'tier';
    rows = rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => { const x = key(a), y = key(b); return (num ? (+x || 0) - (+y || 0) : x.localeCompare(y, 'cs')) || i - j; }).map(([r]) => r);
  }
  return rows;
}
function drawBody() {
  const rows = visibleRows(), cols = current.columns, ed = current.editable;
  panel.querySelector('.count').textContent = `${rows.length} of ${current.rows.length} rows`;
  const tb = panel.querySelector('tbody'); if (!tb) return;
  let lastGroup;
  const width = cols.length + (ed ? 1 : 0);
  tb.innerHTML = rows.map(row => {
    const gv = groupOf(row), head = gv !== null && gv !== lastGroup ? `<tr class="group"><td colspan="${width}">${esc(state.group)}: ${esc(gv || '—')} · ${rows.filter(r => groupOf(r) === gv).length}</td></tr>` : '';
    lastGroup = gv;
    const R = row.r, cls = [row.bad ? 'bad' : '', R && !R.orig ? 'new' : '', R?.del ? 'del' : ''].filter(Boolean).join(' ');
    const act = ed ? `<td class="act">${R.del ? `<button data-act="restore" title="Keep this row">↺</button>` : `<button data-act="dup" title="Duplicate this row below">⧉</button><button data-act="del" title="Delete this row (on save)">✕</button>`}</td>` : '';
    return head + `<tr class="${cls}" data-uid="${R ? R.uid : ''}"${row.line ? ` title="row ${row.line}"` : ''}>${act}` + cols.map(c => {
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

/* ---------- saving: through the local dev server (tools/devserver.js) ---------- */
// PUT /api/data/<file> { text, mtime, force }. The server compares `mtime` (the modification time of the version this page
// holds: from the load, or from its last save / reload) with the file on disk and answers 409 when it differs, so a change made
// outside the editor (Excel) asks "Přepsat / Načíst znovu". It keeps a backup (data/backup/), writes atomically and always
// writes CSV as UTF-8 with BOM. After a save the file is fetched again and the table rebuilt from it.
async function fetchFile(file) {
  const r = await fetch(new URL(file, BASE), { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { text: new TextDecoder('utf-8').decode(await r.arrayBuffer()), mtime: mtimeOf(r) };
}
async function takeFile(k) {   // the file as it is on disk now becomes the table (unsaved changes in it are dropped)
  const file = TABLES[k].file, { text, mtime } = await fetchFile(file);
  texts[file] = text; fileMod[file] = mtime; delete failed[file];
  M[k] = buildModel(k, text);
}
async function putFile(file, text, force) {
  let r;
  try {
    r = await fetch(new URL('data/' + encodeURIComponent(file), API), { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mtime: fileMod[file] ?? null, force: !!force }) });
  } catch (e) { return { ok: false, code: 'OFFLINE', error: e.message }; }
  let j; try { j = await r.json(); } catch { j = { ok: false, error: `HTTP ${r.status} ${r.statusText}` }; }
  return { status: r.status, ...j };
}
async function saveFile(k) {   // 'saved' | 'reloaded' | 'skipped' | 'stop'
  const m = M[k], file = TABLES[k].file, text = modelText(m);
  let res = await putFile(file, text, false);
  if (res.status === 409) {
    const choice = await ask('Soubor byl mezitím změněn', `<code>data/${esc(file)}</code> byl od načtení změněn mimo editor (v Excelu nebo jiném programu).<br>
      <b>Přepsat</b> ho uloží tak, jak je v tabulce; <b>Načíst znovu</b> načte verzi z disku a neuložené změny v této tabulce zahodí.`,
      [{ key: 'overwrite', label: 'Přepsat', primary: true }, { key: 'reload', label: 'Načíst znovu' }, { key: 'cancel', label: 'Zrušit' }]);
    if (choice === 'cancel') return 'skipped';
    if (choice === 'reload') {
      try { await takeFile(k); return 'reloaded'; }
      catch (e) { res = { ok: false, code: 'OFFLINE', error: e.message }; }
    } else res = await putFile(file, text, true);
  }
  if (!res.ok) {
    console.error(`tables: saving data/${file} failed`, res);
    const err = res.error || 'unknown error', detail = `<br><small>${esc(res.code && !err.startsWith(res.code) ? `${res.code}: ${err}` : err)}</small>`;
    const html = res.code === 'OFFLINE'
      ? `Server pro ukládání neodpovídá (zavřené okno spustit.bat / tabulky.bat?). Spusť ho znovu a ulož; tabulka zůstává neuložená.${detail}`
      : ['EBUSY', 'EPERM'].includes(res.code)
        ? `<code>data/${esc(file)}</code>: Soubor je otevřený v jiném programu (Excel, LibreOffice), zavři ho a ulož znovu.${detail}`
        : `<code>data/${esc(file)}</code> se nepodařilo uložit; tabulka zůstává neuložená.${detail}`;
    const choice = await ask('Soubor nelze uložit', html, [{ key: 'ok', label: 'OK', primary: true }, { key: 'csv', label: 'Stáhnout CSV' }]);
    if (choice === 'csv') saveAs(file, text);
    return res.code === 'OFFLINE' ? 'stop' : 'skipped';
  }
  try { await takeFile(k); }   // read back: the table shows exactly the file on disk
  catch (e) { console.warn('tables: reading back failed', e); texts[file] = text; fileMod[file] = res.mtime; M[k] = buildModel(k, text); }
  return 'saved';
}
async function save() {
  commitEdit();
  const keys = dirtyKeys(); if (!keys.length || !canEdit || saving) return;
  const errs = keys.flatMap(k => problemsOf(TABLES[k].file).filter(p => p.level === 'error'));
  if (errs.length && !confirm(`${errs.length} error${errs.length > 1 ? 's' : ''} in ${keys.map(k => TABLES[k].file).join(', ')} (the game skips or clears those cells).\nSave anyway?`)) return;
  saving = true; drawBar();
  try {
    const done = [], reloaded = [];
    for (const k of keys) {
      const r = await saveFile(k);
      if (r === 'saved') done.push(TABLES[k].file); else if (r === 'reloaded') reloaded.push(TABLES[k].file); else if (r === 'stop') break;
    }
    if (done.length || reloaded.length) status([done.length && `Saved ${done.join(', ')} into data/ (UTF-8 with BOM, ";" and decimal comma; the previous version in data/backup/). Reload the game to use them.`,
      reloaded.length && `Reloaded from disk: ${reloaded.join(', ')}.`].filter(Boolean).join(' '));
  } finally { saving = false; editing = null; refresh(); }
}
// a small modal with buttons; resolves with the key of the button (or what its run() returned), 'cancel' on Esc
function ask(title, html, buttons) {
  return new Promise(resolve => {
    const d = document.createElement('dialog'); d.className = 'ask win';
    d.innerHTML = `<h2>${esc(title)}</h2><p>${html}</p><div class="btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b.primary ? 'primary' : ''}">${esc(b.label)}</button>`).join('')}</div>`;
    const finish = v => { d.close(); d.remove(); resolve(v); };
    d.addEventListener('cancel', e => { e.preventDefault(); finish('cancel'); });
    d.querySelector('.btns').addEventListener('click', async e => { const b = buttons[e.target.closest('button')?.dataset.i]; if (!b) return; finish(b.run ? await b.run() : b.key); });
    document.body.appendChild(d); d.showModal(); d.querySelector('button.primary, button')?.focus();
  });
}
let statusT = 0;
function status(msg, ms = 6000) { const s = $('#status'); s.textContent = msg; s.hidden = false; clearTimeout(statusT); statusT = setTimeout(() => { s.hidden = true; }, ms); }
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
  saveAs(name, text);
}
function saveAs(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

refresh();
