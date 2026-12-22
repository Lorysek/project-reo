// Loading and validating the data files in /data (CSV tables and JSON). Pure: no game imports, so tables.html uses it too.
//
// loadGameData(baseUrl) fetches every file, then readGameData(texts) parses and checks them:
//   → { tables: { weapons: [row], … }, raw: { weapons: parsed CSV, … }, json: { config, quests, … }, errors, warnings, fatal }
// A row is a plain object keyed by the schema's column names (values typed: numbers, booleans, null for empty) plus `_line`
// (its row number as Excel shows it). An invalid cell skips its row; a reference to an unknown id is cleared (or skips the
// row when the reference is required). Every problem is { file, where, msg, text } with the row and column (letter too).
// fatal: data/config.json is missing or not valid JSON, so the game cannot start.
import { parseCsv, parseNumber, columnLetter } from './csv.js';
import { TABLES, TABLE_ORDER, JSON_FILES, CONFIG_SHAPE, NPC_ROLES, DIALOGUE_ACTIONS, QUEST_STATES, ITEM_TYPES, ITEM_SLOTS, SHOP_SORTS, HABITATS, SITE_ANCHORS } from './schema.js';

export const DATA_FILES = [...TABLE_ORDER.map(k => TABLES[k].file), ...JSON_FILES.map(k => `${k}.json`)];

export async function loadGameData(base) {
  const texts = {}, failed = {};
  await Promise.all(DATA_FILES.map(async f => {
    try {
      const r = await fetch(new URL(f, base), { cache: 'no-cache' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      texts[f] = new TextDecoder('utf-8').decode(await r.arrayBuffer());
    } catch (e) { failed[f] = e.message; }
  }));
  return readGameData(texts, failed);
}

const ID_RE = /^[a-z0-9_]+$/;
const BOOL = { '1': true, '0': false, ano: true, ne: false, yes: true, no: false, true: true, false: false, pravda: true, nepravda: false };

export function readGameData(texts, failed = {}) {
  const errors = [], warnings = [];
  const add = (list, file, where, msg) => list.push({ file, where, msg, text: `data/${file}${where ? ` – ${where}` : ''}: ${msg}` });
  const err = (file, where, msg) => add(errors, file, where, msg);
  const warn = (file, where, msg) => add(warnings, file, where, msg);
  for (const [f, m] of Object.entries(failed)) err(f, '', `the file could not be loaded (${m})`);

  /* ---------- JSON ---------- */
  const json = {};
  for (const k of JSON_FILES) {
    const f = `${k}.json`, t = texts[f]; if (t == null) continue;
    try { json[k] = JSON.parse(t.replace(/^﻿/, '')); }
    catch (e) {
      const pos = +(/position (\d+)/.exec(e.message)?.[1] ?? NaN), before = Number.isFinite(pos) ? t.slice(0, pos).split('\n') : null;
      err(f, before ? `line ${before.length}, column ${before.at(-1).length + 1}` : '', `invalid JSON (${e.message})`);
    }
  }
  const fatal = !json.config;
  const cfg = json.config || {};
  if (!fatal) checkShape(cfg, CONFIG_SHAPE, '', (path, msg) => err('config.json', path, msg), (path, msg) => warn('config.json', path, msg));
  const categories = Array.isArray(cfg.food?.categories) ? new Set(cfg.food.categories.map(c => c?.id)) : null;   // unknown: not checked

  /* ---------- CSV tables: types per cell ---------- */
  const tables = {}, raw = {}, colAt = {};
  for (const key of TABLE_ORDER) {
    const S = TABLES[key], f = S.file, t = texts[f];
    tables[key] = [];
    if (t == null) continue;
    const P = raw[key] = parseCsv(t), at = colAt[key] = {};
    for (const h of P.header) {
      const low = h.name.toLowerCase(); if (!low || low === 'note') continue;
      const c = S.columns.find(c => c.name.toLowerCase() === low);
      if (!c) warn(f, `column ${columnLetter(h.col)} "${h.name}"`, 'unknown column, ignored');
      else if (c.name in at) err(f, `column ${columnLetter(h.col)} "${h.name}"`, 'the column is there twice; the first one is used');
      else at[c.name] = h.col;
    }
    for (const c of S.columns) if (!(c.name in at) && (c.req === true)) err(f, `column ${c.name}`, 'missing column');
    const seen = new Map();
    for (const r of P.rows) {
      const o = { _line: r.line }, bad = [];
      const where = c => `row ${r.line}, column ${c.name}${at[c.name] != null ? ` (${columnLetter(at[c.name])})` : ''}`;
      for (const c of S.columns) {
        const s = at[c.name] != null ? r.cells[at[c.name]] ?? '' : '';
        const v = readCell(c, s, o, key === 'foods' && c.ref === 'category' ? categories : null);
        if (v.error) bad.push([c, v.error]); else o[c.name] = v.value;
      }
      if (!bad.length) S.check?.(o, (col, msg) => bad.push([S.columns.find(c => c.name === col), msg]));
      if (!bad.length && S.columns[0].type === 'id' && S.columns[0].unique !== false) {
        const prev = seen.get(o.id);
        if (prev) bad.push([S.columns[0], `id "${o.id}" is already used in row ${prev}`]); else seen.set(o.id, r.line);
      }
      if (bad.length) { for (const [c, m] of bad) err(f, where(c), `${m} – the row is skipped`); continue; }
      tables[key].push(o);
    }
  }

  /* ---------- references between tables ---------- */
  const items = new Map();
  for (const key of ['weapons', 'armor', 'foods', 'items']) {
    tables[key] = tables[key].filter(o => {
      if (!items.has(o.id)) { items.set(o.id, { key, row: o }); return true; }
      const p = items.get(o.id); err(TABLES[key].file, `row ${o._line}, column id`, `item id "${o.id}" is already used in ${TABLES[p.key].file} row ${p.row._line} – the row is skipped`);
      return false;
    });
  }
  const lootIds = new Set(tables.loot.map(o => o.lootTableId));
  // a natural attack (weapons.csv natural = 1) is a weapon only for enemies.csv weapon: never an item anywhere else
  const isItem = v => items.has(v) && !items.get(v).row.natural;
  const refOk = (ref, v) => ref === 'item' ? isItem(v) : ref === 'loot' ? lootIds.has(v)
    : ref === 'weapon' ? items.get(v)?.key === 'weapons' : ['head', 'chest', 'legs', 'shield'].includes(ref) ? items.get(v)?.key === 'armor' && items.get(v).row.slot === ref : true;
  for (const key of TABLE_ORDER) {
    const S = TABLES[key];
    tables[key] = tables[key].filter(o => {
      for (const c of S.columns) {
        if (c.type !== 'ref' || c.ref === 'category' || !o[c.name] || refOk(c.ref, o[c.name])) continue;
        const what = c.ref === 'item' ? (items.has(o[c.name]) ? 'item (a natural attack is not an item)' : 'item') : c.ref === 'loot' ? 'loot table' : c.ref === 'weapon' ? 'weapon' : `${c.ref} item (armor.csv slot ${c.ref})`;
        const req = typeof c.req === 'function' ? c.req(o) : c.req;
        const L = colAt[key]?.[c.name];
        err(S.file, `row ${o._line}, column ${c.name}${L != null ? ` (${columnLetter(L)})` : ''}`, `unknown ${what} "${o[c.name]}"${req ? ' – the row is skipped' : ' – left empty'}`);
        if (req) return false;
        o[c.name] = null;
      }
      return true;
    });
  }

  /* ---------- JSON references ---------- */
  const J = (file, path, msg) => err(file, path, msg);
  const kinds = new Set(tables.enemies.map(o => o.kind));
  const isPair = v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  // the left hand: a shield, or a dualWield weapon while the right hand holds one too; nothing beside a two-handed weapon
  const weaponRow = v => items.get(v)?.key === 'weapons' && !items.get(v).row.natural ? items.get(v).row : null;
  const offhandOk = (main, v) => { const w = weaponRow(v); return w ? !!(w.dualWield && weaponRow(main)?.dualWield) : items.get(v)?.key === 'armor' && items.get(v).row.slot === 'shield'; };
  for (const E of tables.enemies) {
    const where = c => `row ${E._line}, column ${c}${colAt.enemies?.[c] != null ? ` (${columnLetter(colAt.enemies[c])})` : ''}`;
    if (E.shield && weaponRow(E.weapon)?.hands === 2) { err('enemies.csv', where('shield'), `a two-handed weapon "${E.weapon}" leaves no hand for the shield "${E.shield}" – left empty`); E.shield = null; }
  }
  const eq = cfg.player?.equipment;
  if (eq && typeof eq === 'object') for (const [slot, v] of Object.entries(eq)) {
    if (v == null) continue;
    const it = items.get(v), ok = it && (slot === 'weapon' ? !!weaponRow(v) : slot === 'shield' ? offhandOk(eq.weapon, v) : it.key === 'armor' && it.row.slot === slot);
    if (!ok) { J('config.json', `player.equipment.${slot}`, `"${v}" is not a ${slot === 'shield' ? 'shield (or a dualWield weapon beside a dualWield weapon)' : `${slot} item`} – left empty`); eq[slot] = null; }
  }
  if (eq?.shield && weaponRow(eq.weapon)?.hands === 2) { J('config.json', 'player.equipment.shield', `the two-handed weapon "${eq.weapon}" leaves no hand for "${eq.shield}" – left empty`); eq.shield = null; }
  if (Array.isArray(cfg.player?.inventory)) cfg.player.inventory = cfg.player.inventory.filter(([v], k) => isItem(v) || (J('config.json', `player.inventory[${k}]`, `unknown item "${v}" – skipped`), false));

  const npcs = Array.isArray(json.npcs) ? json.npcs : (json.npcs && J('npcs.json', '', 'must be a list [ … ]'), json.npcs = []);
  const shops = new Set(tables.merchants.map(o => o.merchantId));
  const npcIds = new Set();
  json.npcs = npcs.filter((n, k) => {
    const p = `[${k}]${n?.id ? ` (${n.id})` : ''}`;
    if (!n || typeof n.id !== 'string' || !n.id) return J('npcs.json', p, 'needs an "id" – skipped'), false;
    if (npcIds.has(n.id)) return J('npcs.json', p, `id "${n.id}" is used twice – skipped`), false;
    npcIds.add(n.id);
    if (typeof n.name !== 'string' || !n.name) J('npcs.json', `${p}.name`, 'needs a name');
    if (!NPC_ROLES.includes(n.role)) J('npcs.json', `${p}.role`, `"${n.role}" is not one of ${NPC_ROLES.join(', ')}`);
    const testShop = typeof cfg.testShop?.id === 'string' ? cfg.testShop.id : null;   // generated from every item (src/items/shops.js)
    if (n.role === 'merchant' && !shops.has(n.shop) && n.shop !== testShop) J('npcs.json', `${p}.shop`, `no goods for shop "${n.shop}" in merchants.csv${testShop ? ` (nor is it the test shop "${testShop}" of config.json)` : ''}`);
    if (n.flag != null && typeof cfg[n.flag] !== 'boolean') J('npcs.json', `${p}.flag`, `"${n.flag}" is not a true / false key of config.json – the NPC always appears`);
    if (n.dialogue != null && !json.dialogues?.[n.dialogue]) J('npcs.json', `${p}.dialogue`, `unknown dialogue "${n.dialogue}"`);
    if (n.buys != null && n.buys !== 'all' && !(Array.isArray(n.buys) && n.buys.every(t => ITEM_TYPES.includes(t)))) { J('npcs.json', `${p}.buys`, `must be "all" or a list of item types (${ITEM_TYPES.join(', ')}) – the NPC buys nothing`); delete n.buys; }
    if (typeof n.site !== 'string' || !n.site) J('npcs.json', `${p}.site`, 'needs the id of the site it stands at (vectors.json sites)');
    if (n.anchor != null && !SITE_ANCHORS.includes(n.anchor)) J('npcs.json', `${p}.anchor`, `"${n.anchor}" is not one of ${SITE_ANCHORS.join(', ')}`);
    if (!isPair(n.at) && (n.anchor == null || n.at != null)) J('npcs.json', `${p}.at`, 'must be [x, z] (units from the site\'s centre; with an "anchor", from the anchor, and optional)');
    if (!isPair(n.face) && (n.anchor == null || n.face != null)) J('npcs.json', `${p}.face`, 'must be [x, z]');
    return true;
  });
  const npcShops = new Set(json.npcs.map(n => n.shop).filter(Boolean));
  for (const m of shops) if (!npcShops.has(m)) warn('merchants.csv', `merchantId ${m}`, 'no NPC in npcs.json sells from this shop');

  const quests = json.quests && typeof json.quests === 'object' && !Array.isArray(json.quests) ? json.quests : (json.quests && J('quests.json', '', 'must be an object { "questId": { … } }'), json.quests = {});
  for (const [qid, Q] of Object.entries(quests)) {
    const p = qid, bad = (k, m) => J('quests.json', `${p}${k}`, m);
    if (!Q || typeof Q !== 'object') { bad('', 'must be an object – skipped'); delete quests[qid]; continue; }
    if (typeof Q.title !== 'string' || !Q.title) bad('.title', 'needs a title');
    if (!npcIds.has(Q.giver)) bad('.giver', `unknown NPC "${Q.giver}" (npcs.json id)`);
    if (!Array.isArray(Q.objectives) || !Q.objectives.length) { bad('.objectives', 'needs a list of objectives – skipped'); delete quests[qid]; continue; }
    Q.objectives.forEach((o, k) => {
      if (o?.type !== 'kill') bad(`.objectives[${k}].type`, `"${o?.type}" is not a known objective type (kill)`);
      else if (!kinds.has(o.enemyType)) bad(`.objectives[${k}].enemyType`, `no enemy of kind "${o.enemyType}" in enemies.csv`);
      if (!Number.isInteger(o?.count) || o.count < 1) bad(`.objectives[${k}].count`, 'must be a whole number ≥ 1');
    });
    if (Q.reward?.items != null && !Array.isArray(Q.reward.items)) bad('.reward.items', 'must be a list of [item id, count]');
    else Q.reward = { ...Q.reward, items: (Q.reward?.items || []).filter(([v, n], k) => {
      if (!isItem(v)) return bad(`.reward.items[${k}]`, `unknown item "${v}" – skipped`), false;
      if (!Number.isInteger(n) || n < 1) return bad(`.reward.items[${k}]`, 'the count must be a whole number ≥ 1 – skipped'), false;
      return true;
    }) };
    for (const r of Q.requires || []) if (!quests[r]) bad('.requires', `unknown quest "${r}"`);
  }

  const dialogues = json.dialogues && typeof json.dialogues === 'object' && !Array.isArray(json.dialogues) ? json.dialogues : (json.dialogues && J('dialogues.json', '', 'must be an object { "dialogueId": { … } }'), json.dialogues = {});
  for (const [did, D] of Object.entries(dialogues)) {
    const bad = (k, m) => J('dialogues.json', `${did}${k}`, m), nodes = D?.nodes && typeof D.nodes === 'object' ? D.nodes : null;
    if (!nodes) { bad('.nodes', 'needs an object of nodes – skipped'); delete dialogues[did]; continue; }
    if (!Array.isArray(D.entry) || !D.entry.length) bad('.entry', 'needs a list of entry rules');
    (D.entry || []).forEach((e, k) => {
      if (!nodes[e?.node]) bad(`.entry[${k}].node`, `unknown node "${e?.node}"`);
      if (e?.quest != null && !quests[e.quest]) bad(`.entry[${k}].quest`, `unknown quest "${e.quest}"`);
      if (e?.state != null && !QUEST_STATES.includes(e.state)) bad(`.entry[${k}].state`, `"${e.state}" is not one of ${QUEST_STATES.join(', ')}`);
    });
    for (const [nid, n] of Object.entries(nodes)) {
      if (typeof n?.text !== 'string') bad(`.nodes.${nid}.text`, 'needs a text');
      (n?.choices || []).forEach((c, k) => {
        const p = `.nodes.${nid}.choices[${k}]`;
        if (typeof c?.label !== 'string' || !c.label) bad(`${p}.label`, 'needs a label');
        if (c?.next != null && !nodes[c.next]) bad(`${p}.next`, `unknown node "${c.next}"`);
        (c?.actions || []).forEach((a, j) => {
          if (!DIALOGUE_ACTIONS.includes(a?.type)) bad(`${p}.actions[${j}].type`, `"${a?.type}" is not one of ${DIALOGUE_ACTIONS.join(', ')}`);
          else if (a.type !== 'close' && !quests[a.quest]) bad(`${p}.actions[${j}].quest`, `unknown quest "${a.quest}"`);
        });
      });
    }
  }

  const list = (k, file) => Array.isArray(json[k]) ? json[k] : (json[k] != null && J(file, '', 'must be a list [ … ]'), json[k] = []);
  json.spawners = list('spawners', 'spawners.json').filter((S, k) => {
    const p = `[${k}]${S?.id ? ` (${S.id})` : ''}`, bad = (key, m) => J('spawners.json', `${p}.${key}`, m);
    if (typeof S?.id !== 'string' || !S.id) return J('spawners.json', p, 'needs an "id" – skipped'), false;
    if (!kinds.has(S.type)) return bad('type', `no enemy of kind "${S.type}" in enemies.csv – skipped`), false;
    if (!Number.isInteger(S.count) || S.count < 1) return bad('count', 'must be a whole number ≥ 1 – skipped'), false;
    if (typeof S.site !== 'string' || !S.site) return bad('site', 'needs the id of a site (vectors.json sites) – skipped'), false;
    if (S.anchor != null && !SITE_ANCHORS.includes(S.anchor)) return bad('anchor', `"${S.anchor}" is not one of ${SITE_ANCHORS.join(', ')} – skipped`), false;
    if (!isPair(S.at) && (S.anchor == null || S.at != null)) return bad('at', 'must be [x, z] (units from the site\'s centre; with an "anchor", from the anchor, and optional) – skipped'), false;
    for (const key of ['search', 'spread', 'wander']) if (!(S[key] >= 0) && !(key === 'search' && S.anchor != null && S.search == null)) bad(key, 'must be a number ≥ 0');
    if (S.habitat != null && !HABITATS.includes(S.habitat)) { bad('habitat', `"${S.habitat}" is not one of ${HABITATS.join(', ')} – edge used`); delete S.habitat; }
    return true;
  });
  json.settlements = list('settlements', 'settlements.json').filter((S, k) => {
    const p = `[${k}]${S?.site ? ` (${S.site})` : ''}`, bad = (key, m) => J('settlements.json', `${p}.${key}`, m);
    if (typeof S?.site !== 'string' || !S.site) return J('settlements.json', p, 'needs a "site" (the id of a village or town site in vectors.json) – skipped'), false;
    if (S.name != null && (typeof S.name !== 'string' || !S.name)) { bad('name', 'must be a text – the site\'s name used'); delete S.name; }
    if (S.radius != null && !(S.radius > 0)) { bad('radius', 'must be a number > 0 – the plan\'s radius used'); delete S.radius; }
    for (const key of ['respawnPoint', 'firePit']) if (S[key] != null && !isPair(S[key])) { bad(key, 'must be [x, z] (units from the site\'s centre) – the centre used'); delete S[key]; }
    return true;
  });

  return { tables, raw, json, errors, warnings, fatal };
}

// One cell → { value } or { error }. An empty cell takes the column's default (def may depend on the row read so far).
function readCell(c, s, row, categories) {
  if (s === '') {
    const def = typeof c.def === 'function' ? c.def(row) : c.def;
    const req = typeof c.req === 'function' ? c.req(row) : c.req;
    if (def !== undefined) return { value: def === '' && c.type === 'ref' ? null : def };
    return req ? { error: 'is empty' } : { value: null };
  }
  const range = v => c.min != null && v < c.min ? `must be at least ${c.min}` : c.max != null && v > c.max ? `must be at most ${c.max}` : null;
  switch (c.type) {
    case 'id': return ID_RE.test(s) ? { value: s } : { error: `"${s}" is not a valid id (use a–z, 0–9 and _)` };
    case 'text': return { value: s };
    case 'num': case 'int': {
      const v = parseNumber(s, { percent: c.percent });
      if (!Number.isFinite(v)) return { error: `"${s}" is not a number` };
      if (c.type === 'int' && !Number.isInteger(v)) return { error: `"${s}" is not a whole number` };
      const r = range(v); return r ? { error: `${s} ${r}` } : { value: v };
    }
    case 'bool': { const v = BOOL[s.toLowerCase()]; return v == null ? { error: `"${s}" is not 1 or 0` } : { value: v }; }
    case 'enum': return c.values.includes(s) ? { value: s } : { error: `"${s}" is not one of: ${c.values.join(', ')}` };
    case 'ref':
      if (c.ref === 'category' && categories && !categories.has(s)) return { error: `"${s}" is not a food category (config.json food.categories: ${[...categories].join(', ')})` };
      return { value: s };
  }
  return { value: s };
}

// data/config.json against CONFIG_SHAPE: missing keys and wrong types are errors, unknown keys warnings ("_…" = comments).
function checkShape(obj, shape, path, err, warn) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return err(path || '(top)', 'must be an object { … }');
  for (const [k, t] of Object.entries(shape)) {
    const p = path ? `${path}.${k}` : k, v = obj[k];
    if (v === undefined) { err(p, 'is missing'); continue; }
    if (typeof t === 'object') { checkShape(v, t, p, err, warn); continue; }
    const m = checkType(t, v); if (m) err(p, m.startsWith('– ') ? m.replace(/^– /, '') : `${JSON.stringify(v)} ${m}`);   // a long list: not repeated
  }
  for (const k of Object.keys(obj)) if (!(k in shape) && !k.startsWith('_')) warn(path ? `${path}.${k}` : k, 'unknown key (not used by the game)');
}
function checkType(t, v) {
  const num = Number.isFinite(v);
  switch (t) {
    case 'num': return num ? null : 'is not a number';
    case 'num>0': return num && v > 0 ? null : 'must be a number > 0';
    case 'num>=0': return num && v >= 0 ? null : 'must be a number ≥ 0';
    case 'int>0': return Number.isInteger(v) && v > 0 ? null : 'must be a whole number > 0';
    case 'int>=0': return Number.isInteger(v) && v >= 0 ? null : 'must be a whole number ≥ 0';
    case '0..1': return num && v >= 0 && v <= 1 ? null : 'must be a number from 0 to 1';
    case 'text': return typeof v === 'string' ? null : 'must be a text in quotes';
    case 'bool': return typeof v === 'boolean' ? null : 'must be true or false';
    case 'item?': return v === null || typeof v === 'string' ? null : 'must be an item id or null';
    case 'range': return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0] <= v[1] ? null : 'must be [min, max]';
    case 'startItems': return Array.isArray(v) && v.every(e => Array.isArray(e) && typeof e[0] === 'string' && Number.isInteger(e[1])) ? null : 'must be a list of [item id, count]';
    case 'hitLocations': {
      if (!Array.isArray(v) || !v.every(e => Array.isArray(e) && ['head', 'chest', 'legs'].includes(e[0]) && Number.isFinite(e[1]))) return 'must be a list of [location, share] (head / chest / legs)';
      const s = v.reduce((a, e) => a + e[1], 0); return Math.abs(s - 1) < 1e-6 ? null : `– the shares add up to ${+s.toFixed(4)}, not 1`;
    }
    case 'shopSections': {
      if (!Array.isArray(v) || !v.length) return 'must be a list of { "title", "type"?, "slot"?, "sort"? }';
      for (const [k, S] of v.entries()) {
        const at = `– section ${k + 1}${typeof S?.title === 'string' ? ` (${S.title})` : ''}`;
        if (!S || typeof S.title !== 'string' || !S.title) return `${at} needs a "title"`;
        if (S.type != null && !ITEM_TYPES.includes(S.type)) return `${at}: type "${S.type}" is not one of ${ITEM_TYPES.join(', ')}`;
        if (S.slot != null && !ITEM_SLOTS.includes(S.slot)) return `${at}: slot "${S.slot}" is not one of ${ITEM_SLOTS.join(', ')}`;
        if (S.sort != null && !(Array.isArray(S.sort) && S.sort.every(o => typeof o === 'string' && SHOP_SORTS.includes(o.replace(/^-/, '')))))
          return `${at}: sort must be a list of ${SHOP_SORTS.join(', ')} (a leading - sorts high to low)`;
      }
      return null;
    }
    case 'spawnGroups': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return 'must be an object { kind: { count, habitat, spread, wander } }';
      for (const [k, G] of Object.entries(v)) { if (k.startsWith('_')) continue;
        if (!Array.isArray(G?.count) || G.count.length !== 2 || !G.count.every(n => Number.isInteger(n) && n > 0) || G.count[0] > G.count[1]) return `– "${k}": count must be [min, max], whole numbers > 0`;
        if (!HABITATS.includes(G.habitat)) return `– "${k}": habitat must be one of ${HABITATS.join(', ')}`;
        if (!(G.spread >= 0) || !(G.wander >= 0)) return `– "${k}": spread and wander must be numbers ≥ 0`; }
      return null;
    }
    case 'categories': return Array.isArray(v) && v.length && v.every(c => c && ID_RE.test(c.id) && typeof c.name === 'string') ? null : 'must be a list of { "id", "name" }';
  }
  return null;
}
