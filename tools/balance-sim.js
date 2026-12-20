// The fight engine of the balance test (tools/balance.js): one hero against one scenario of enemies, on the game's own combat
// code (src/combat/swing.js, defense.js, skills.js, items/items.js) with the data from /data. No browser, no rendering.
// Imported by the worker threads (tools/balance-worker.js) and by tools/balance.js itself (the loadout / scenario lists).
//
// What it models (beyond tools/simulate.js):
//   - the hero's regeneration (data/config.json player.regen after player.regenDelay s without a hit or a block, as
//     entities/Fighter.js), the food bonuses (fed = the best food of every category active: + its hpBonus to the max and the
//     current health, + its regenBonus), animals' regeneration all the time (Enemy.js canRegen), bandits none in a fight;
//   - armour sets on the hero, shields, dual wield, skill levels (all weapon skills and Blocking alike);
//   - mounted (data/mounts.csv): the rider's speed × speedMult, reach + mount.reachBonus, damage × (1 − damageReduction) after
//     the armour (combat/swing.js), the larger body radius (CONFIG.riding.radius × scale: enemies reach him sooner), no knockback;
//   - overrides of any data value (weapons, armor, enemies, foods, mounts, config.json) for proposals and sensitivity runs.
// Simplified: open flat ground, enemies start 9 units away and all fight at once (defensive animals too: they fight back
// when hit), knockback is instant, the fight is a draw after MAX_T s (regeneration outpacing the damage).
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DT = 1 / 60, MAX_T = 240, REACT = [.2, 1.5];

/* ---------- load the game's modules: fetch() of file:// URLs reads the disk (the data loader fetches /data) ---------- */
const webFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = new URL(u); if (url.protocol !== 'file:') return webFetch(u, o);
  try { return new Response(fs.readFileSync(url), { status: 200 }); } catch { return new Response('', { status: 404 }); }
};
const src = p => import(pathToFileURL(ROOT + 'src/' + p).href);
export const { CONFIG } = await src('config.js');
const { createCombat, gap, getWeapon, isReady, moveFactor, reachOf, updateCombat } = await src('combat/swing.js');
const { getItem, makeEquipment, offhandWeaponOf, NATURAL_WEAPONS } = await src('items/items.js');
export const { DATA } = await src('data/gameData.js');
const { combatEvents } = await src('utils/events.js');
export { getItem, getWeapon };

/* ---------- seeded Math.random (the combat rolls use it); a cell's stream depends only on its key ---------- */
let seed = 1;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/* ---------- loadouts ---------- */
export const ARMOR_SETS = {
  starter: { head: null, chest: 'gambeson', legs: 'leg_wraps' },
  leather: { head: 'leather_cap', chest: 'leather_armor', legs: 'leather_greaves' },
  bronze: { head: 'bronze_helm', chest: 'bronze_scale', legs: 'bronze_greaves' },
  iron: { head: 'iron_helm', chest: 'iron_mail', legs: 'iron_greaves' },
  steel: { head: 'steel_helm', chest: 'steel_mail', legs: 'steel_greaves' },
};
export const ARMOR_ORDER = Object.keys(ARMOR_SETS);
export const SHIELD_OF = { starter: 'round_shield', leather: 'round_shield', bronze: 'round_shield', iron: 'iron_rim_shield', steel: 'steel_boss_shield' };
export const WEAPON_TIERS = ['wood', 'bronze', 'iron', 'steel'];
// the weapon tiers tested with each armour set: the same tier and one above (starter / leather: the club and bronze)
export const TIERS_OF = { starter: ['wood', 'bronze'], leather: ['wood', 'bronze'], bronze: ['bronze', 'iron'], iron: ['iron', 'steel'], steel: ['steel'] };
export const TYPES = ['sax', 'sword', 'axe', 'bearded', 'mace', 'greatsword', 'greataxe', 'warhammer', 'dual'];
export const TYPE_NAMES = { club: 'kyj', sax: 'sax', sword: 'meč', axe: 'sekera', bearded: 'bradatice', mace: 'palcát', greatsword: 'obouruční meč',
  greataxe: 'obouruční sekera', warhammer: 'válečné kladivo', dual: '2× sax' };
const SUFFIX = { sax: 'sax', sword: 'sword', axe: 'axe', bearded: 'bearded_axe', mace: 'mace', greatsword: 'greatsword', greataxe: 'greataxe', warhammer: 'warhammer', dual: 'sax' };
export const weaponId = (tier, type) => tier === 'wood' ? 'wooden_club' : `${tier}_${SUFFIX[type]}`;
export const typesOf = tier => tier === 'wood' ? ['club'] : TYPES;
export const isTwoHandedType = type => ['greatsword', 'greataxe', 'warhammer'].includes(type);
export const oneHanded = type => !isTwoHandedType(type) && type !== 'dual';
export const CATEGORY = type => isTwoHandedType(type) ? '2H' : type === 'dual' ? 'dual' : '1H';

/* ---------- scenarios ---------- */
const kind = k => CONFIG.enemyKinds[k] || [];
export function scenarios() {
  const B = kind('bandit'), pairs = [[0, 1], [2, 3], [1, 2], [3, 0]].map(p => p.map(i => B[i % B.length]));
  const S = [
    ...B.map(id => ({ id, name: `${CONFIG.enemies[id].name} (${getItem(CONFIG.enemies[id].loadout.weapon)?.name})`, group: 'bandit', foes: () => [id] })),
    ...kind('armored').map(id => ({ id, name: CONFIG.enemies[id].name, group: 'bandit', foes: () => [id] })),
    { id: 'bandits2', name: '2 bandité', group: 'bandit', foes: i => pairs[i % pairs.length] },
  ];
  const animal = (id, n = 1) => ({ id: n > 1 ? `${id}${n}` : id, name: `${n > 1 ? n + '× ' : ''}${CONFIG.enemies[id].name}`, group: CONFIG.enemies[id].behavior === 'defensive' ? 'game' : 'predator', foes: () => Array(n).fill(id) });
  for (const k of ['sheep', 'goat', 'cow', 'doe', 'stag', 'moose', 'boar']) for (const id of kind(k)) S.push(animal(id));
  for (const id of kind('wolf')) S.push(animal(id), animal(id, 2), animal(id, 3));
  for (const id of kind('bear')) S.push(animal(id));
  for (const id of kind('spider')) S.push(animal(id), animal(id, 2));
  for (const id of kind('centipede')) S.push(animal(id));
  return S;
}

/* ---------- overrides: { weapons|armor|enemies|foods|mounts: { id | '*' | '@natural' | '@animal' | '@human': { column: value } },
   config: { 'combat.armorK': value } }; a value may be a number, or a string '*1.5' / '+1' / '=0.3' relative to the data ---------- */
const WEAPON_IDS = DATA.tables.weapons.map(r => r.id);
for (const id of WEAPON_IDS) getWeapon(id);   // fill the weapon cache, so both records are patched
const weaponRecs = id => [getItem(id)?.stats || NATURAL_WEAPONS[id], getWeapon(id)].filter(Boolean);
const snap = o => JSON.parse(JSON.stringify(o));
const ORIG = {
  weapons: Object.fromEntries(WEAPON_IDS.map(id => [id, snap(weaponRecs(id)[0])])),
  items: Object.fromEntries(Object.entries(DATA.tables.armor.concat(DATA.tables.foods).reduce((o, r) => (o[r.id] = snap(getItem(r.id).stats), o), {}))),
  enemies: snap(CONFIG.enemies), mounts: snap(CONFIG.mounts), config: snap({ combat: CONFIG.combat, player: CONFIG.player, mount: CONFIG.mount, skills: CONFIG.skills, hero: CONFIG.hero }),
};
const relative = (v, base) => typeof v !== 'string' ? v : v[0] === '*' ? base * +v.slice(1) : v[0] === '+' ? base + +v.slice(1) : v[0] === '-' ? base - +v.slice(1) : v[0] === '=' ? +v.slice(1) : +v;
const pick = (table, sel) => {
  if (table === 'weapons') return sel === '*' ? WEAPON_IDS.filter(id => getItem(id)) : sel === '@natural' ? WEAPON_IDS.filter(id => NATURAL_WEAPONS[id]) : [sel];
  if (table === 'enemies') { const all = Object.keys(CONFIG.enemies); return sel === '*' ? all : sel === '@animal' ? all.filter(id => CONFIG.enemies[id].natural) : sel === '@human' ? all.filter(id => !CONFIG.enemies[id].natural) : [sel]; }
  if (table === 'armor') return sel === '*' ? DATA.tables.armor.map(r => r.id) : [sel];
  return [sel];
};
// the data value of a column (as in the CSV) and how to set it
function column(table, id, col) {
  if (table === 'weapons') {
    const [st] = weaponRecs(id); if (!st) throw new Error(`weapons.csv: no row ${id}`);
    const get = () => col === 'damageMin' ? st.damage[0] : col === 'damageMax' ? st.damage[1] : st[col] ?? 0;
    const set = v => { for (const r of weaponRecs(id)) { if (col === 'damageMin') r.damage = [v, r.damage[1]]; else if (col === 'damageMax') r.damage = [r.damage[0], v]; else r[col] = v; } };
    return { get, set };
  }
  if (table === 'armor') { const st = getItem(id)?.stats; if (!st) throw new Error(`armor.csv: no row ${id}`); const k = col === 'AR' ? 'ar' : col; return { get: () => st[k] ?? 0, set: v => { st[k] = v; } }; }
  if (table === 'foods') { const st = getItem(id)?.stats.food; if (!st) throw new Error(`foods.csv: no row ${id}`); return { get: () => st[col] ?? 0, set: v => { st[col] = v; } }; }
  if (table === 'mounts') { const m = CONFIG.mounts.find(m => m.id === id); if (!m) throw new Error(`mounts.csv: no row ${id}`); return { get: () => m[col], set: v => { m[col] = v; } }; }
  if (table === 'enemies') {
    const d = CONFIG.enemies[id]; if (!d) throw new Error(`enemies.csv: no row ${id}`);
    if (col === 'health') return { get: () => d.maxHealth, set: v => { d.maxHealth = v; } };
    if (col === 'skill') return { get: () => d.skills.natural, set: v => { for (const k of ['dagger', 'sword', 'axe', 'mace', 'natural']) d.skills[k] = v; } };
    if (col === 'blocking') return { get: () => d.skills.blocking, set: v => { d.skills.blocking = v; } };
    if (col === 'runSpeedMult') return { get: () => d.runSpeed / CONFIG.hero.speed, set: v => { d.runSpeed = CONFIG.hero.speed * v; } };
    if (['head', 'chest', 'legs', 'shield'].includes(col)) return { get: () => d.loadout[col], set: v => { d.loadout[col] = v || null; } };
    if (col === 'weapon') return { get: () => d.natural || d.loadout.weapon, set: v => { if (d.natural) d.natural = v; else d.loadout.weapon = v; } };
    return { get: () => d[col] ?? 0, set: v => { d[col] = v; } };
  }
  if (table === 'config') {
    const path = id.split('.'), last = path.pop(); let o = CONFIG; for (const k of path) o = o[k];
    return { get: () => o[last], set: v => { o[last] = v; } };
  }
  throw new Error(`unknown table ${table}`);
}
export function resetData() {
  for (const id of WEAPON_IDS) for (const r of weaponRecs(id)) Object.assign(r, snap(ORIG.weapons[id]));
  for (const [id, st] of Object.entries(ORIG.items)) Object.assign(getItem(id).stats, snap(st));
  for (const [id, d] of Object.entries(ORIG.enemies)) Object.assign(CONFIG.enemies[id], snap(d));
  ORIG.mounts.forEach((m, i) => Object.assign(CONFIG.mounts[i], m));
  for (const [k, v] of Object.entries(ORIG.config)) Object.assign(CONFIG[k], snap(v));
}
// apply overrides on top of the data; returns the list of changes { table, id, column, from, to }
export function applyOverrides(ov = {}) {
  resetData(); const changes = [];
  for (const [table, rows] of Object.entries(ov || {})) {
    if (table === 'config') { for (const [path, v] of Object.entries(rows)) { const c = column('config', path); const from = c.get(); c.set(relative(v, from)); changes.push({ table, id: path, column: '', from, to: c.get() }); } continue; }
    for (const [sel, cols] of Object.entries(rows)) for (const id of pick(table, sel)) for (const [col, v] of Object.entries(cols)) {
      const c = column(table, id, col), from = c.get(); c.set(relative(v, from)); changes.push({ table, id, column: col, from, to: c.get() });
    }
  }
  return changes;
}

/* ---------- fighters ---------- */
const ev = { landed: 0, blocks: 0 };
combatEvents.on('hit', ({ attacker }) => { if (attacker.team === 'hero') ev.landed++; });
combatEvents.on('block', ({ target }) => { if (target.team === 'hero') ev.blocks++; });
function fighter({ team, x, z, radius, health, loadout, skill, blocking, damageScale = 1, def = null, natural = null }) {
  const f = {
    type: 'sim', team, x, z, radius, alive: true, hittable: true, health, maxHealth: health, def, ai: 'chase', sinceHurt: 99, taken: 0,
    equipment: makeEquipment(loadout), stats: { damageScale }, raise: 1, manager: { near: () => [] },
    skill: k => k === 'blocking' ? blocking : skill,
    onHit(h) {
      if (!f.alive) return false;
      f.health -= h.damage || 0; f.taken += h.damage || 0; f.sinceHurt = 0;
      if (h.knockback && !f.riding) { f.x += h.dirX * h.knockback; f.z += h.dirZ * h.knockback; }
      if (f.health <= 0) { f.health = 0; f.alive = false; }
      return true;
    },
    onBlock() { f.sinceHurt = 0; },
  };
  f.combat = createCombat(natural || loadout.weapon || null, offhandWeaponOf(f.equipment));
  return f;
}
export const fedBonus = () => {   // the best food of every category: { hp, regen, foods }
  const best = {};
  for (const r of DATA.tables.foods) { const F = getItem(r.id).stats.food; if (!best[F.category] || F.hpBonus > best[F.category].hpBonus) best[F.category] = { ...F, id: r.id }; }
  const L = Object.values(best); return { hp: L.reduce((s, f) => s + f.hpBonus, 0), regen: L.reduce((s, f) => s + (f.regenBonus || 0), 0), foods: L.map(f => f.id) };
};
const warhorse = () => CONFIG.mounts.find(m => m.id === 'warhorse') || CONFIG.mounts[CONFIG.mounts.length - 1];
function makeHero(L) {
  const fed = L.food === 'fed' ? fedBonus() : { hp: 0, regen: 0 }, P = CONFIG.player, eq = { ...ARMOR_SETS[L.arm], weapon: L.weapon, shield: L.offhand };
  const h = fighter({ team: 'hero', x: 0, z: 0, radius: .35, health: P.maxHealth + fed.hp, loadout: eq, skill: L.skill, blocking: L.skill });
  h.regen = P.regen + fed.regen; h.regenDelay = P.regenDelay; h.speed = CONFIG.hero.speed;
  if (L.mount) { const M = warhorse(); h.riding = { def: M }; h.damageReduction = M.damageReduction || 0; h.speed *= M.speedMult; h.radius = CONFIG.riding.radius * (M.scale || 1); }
  return h;
}
function makeEnemy(id, x, z) {
  const d = CONFIG.enemies[id];
  if (d.natural) {
    const f = fighter({ team: 'enemies', x, z, radius: d.radius, health: d.maxHealth, loadout: {}, natural: d.natural, skill: d.skills.natural ?? 20, blocking: 0, damageScale: d.damageScale, def: d });
    Object.assign(f.stats, { naturalAR: d.naturalAR || 0, toughness: d.toughness || 0 }); f.regen = d.regen || 0; f.animal = true;
    return f;
  }
  return fighter({ team: 'enemies', x, z, radius: d.radius, health: d.maxHealth, loadout: d.loadout, skill: d.skills[getWeapon(d.loadout.weapon).weaponClass] ?? d.skills.sword, blocking: d.skills.blocking, damageScale: d.damageScale, def: d });
}

function step(f, tx, tz, speed, dt, away = false) {   // move toward (or away from) a point
  let dx = tx - f.x, dz = tz - f.z; const d = Math.hypot(dx, dz); if (d < 1e-6) return;
  if (away) { dx = -dx; dz = -dz; }
  const s = Math.min(speed * moveFactor(f.combat) * dt, away ? Infinity : d); f.x += dx / d * s; f.z += dz / d * s;
}
// Enemy AI (entities/Enemy.js): chase at runSpeed until in reach, attack: hold position, step in at walkSpeed × 1.4.
function enemyAI(e, h, dt) {
  const reach = getWeapon(e.combat.weapon).reach, g = gap(e, h), D = e.def;
  e.combat.target = h;
  if (e.ai === 'chase') { if (g <= reach) e.ai = 'attack'; else return step(e, h.x, h.z, D.runSpeed, dt); }
  if (g > reach + 1.2) { e.ai = 'chase'; return step(e, h.x, h.z, D.runSpeed, dt); }
  if (g > reach * .75) step(e, h.x, h.z, D.walkSpeed * 1.4, dt);
}
// Hero tactics. stand: walk up to the nearest enemy and stay in reach. hitrun: in only with a charged (held) swing, after a
// reaction delay; then back out of every enemy's reach (or to the edge of the own recharge range, whichever is nearer)
// until the swing is charged again.
function heroAI(h, foes, tactic, dt) {
  const alive = foes.filter(f => f.alive); if (!alive.length) return;
  const t = alive.reduce((a, b) => gap(h, a) <= gap(h, b) ? a : b), W = getWeapon(h.combat.weapon), R = reachOf(h, W), g = gap(h, t);
  h.combat.target = t;
  if (tactic === 'stand') { if (g > R * .9) step(h, t.x, t.z, h.speed, dt); return; }
  if (isReady(h.combat)) {
    h.wait ??= REACT[0] + Math.random() * (REACT[1] - REACT[0]);
    if ((h.wait -= dt) <= 0) { if (g > R * .9) step(h, t.x, t.z, h.speed, dt); return; }
  } else h.wait = null;
  const keep = R * CONFIG.combat.rechargeRange - .25;
  // an enemy reaches the hero when centre distance − hero radius ≤ its reach, i.e. at gap(h, f) ≤ reach + h.radius − f.radius
  const near = alive.filter(f => gap(h, f) < Math.min(getWeapon(f.combat.weapon).reach + h.radius - f.radius + .6, keep));
  if (near.length) { const cx = near.reduce((s, f) => s + f.x, 0) / near.length, cz = near.reduce((s, f) => s + f.z, 0) / near.length; step(h, cx, cz, h.speed, dt, true); }
  else if (g > keep) step(h, t.x, t.z, h.speed, dt);
}
function separate(all) {
  const min = CONFIG.combat.separation;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j]; if (!a.alive || !b.alive) continue;
    const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || .01, push = (min - d) * .5;
    if (push > 0) { a.x += dx / d * push; a.z += dz / d * push; b.x -= dx / d * push; b.z -= dz / d * push; }
  }
}

// One fight. L = { arm, weapon, offhand, food, skill, mount }, foeIds, tactic → { win, draw, t, hp, hpAbs, taken, landed, dealt }
export function fight(L, foeIds, tactic) {
  const h = makeHero(L), foes = foeIds.map((id, i) => makeEnemy(id, 9, (i - (foeIds.length - 1) / 2) * 1.6)), all = [h, ...foes];
  ev.landed = 0; ev.blocks = 0;
  for (let t = 0; t < MAX_T; t += DT) {
    heroAI(h, foes, tactic, DT);
    for (const e of foes) if (e.alive) enemyAI(e, h, DT);
    separate(all);
    if (Math.random() < .5) all.reverse();   // random order (fair ties)
    for (const f of all) if (f.alive) updateCombat(f, DT);
    for (const f of all) {
      if (!f.alive) continue; f.sinceHurt += DT;
      if (f.animal) f.health = Math.min(f.maxHealth, f.health + f.regen * DT);   // animals: also in a fight
      else if (f === h && f.sinceHurt > h.regenDelay) f.health = Math.min(f.maxHealth, f.health + h.regen * DT);
    }
    const dealt = () => foes.reduce((s, f) => s + f.maxHealth - f.health, 0) / foes.reduce((s, f) => s + f.maxHealth, 0);
    if (!h.alive) return { win: 0, draw: 0, t, hp: 0, hpAbs: 0, taken: h.taken, landed: ev.landed, blocks: ev.blocks, dealt: dealt() };
    if (foes.every(f => !f.alive)) return { win: 1, draw: 0, t, hp: h.health / h.maxHealth, hpAbs: h.health, taken: h.taken, landed: ev.landed, blocks: ev.blocks, dealt: 1 };
  }
  return { win: 0, draw: 1, t: MAX_T, hp: h.health / h.maxHealth, hpAbs: h.health, taken: h.taken, landed: ev.landed, blocks: ev.blocks,
    dealt: foes.reduce((s, f) => s + f.maxHealth - f.health, 0) / foes.reduce((s, f) => s + f.maxHealth, 0) };
}

/* ---------- a cell: { key, arm, tier, type, shield, food, tactic, mount, skill, scen } → aggregated result ---------- */
const SCEN = () => (SCEN.c ||= Object.fromEntries(scenarios().map(s => [s.id, s])));
export const cellKey = c => [c.arm, c.tier, c.type + (c.shield ? '+s' : ''), c.tactic + (c.mount ? '+m' : ''), c.food, c.skill, c.scen].join('|');
export function loadoutOf(c) {
  const weapon = weaponId(c.tier, c.type);
  return { arm: c.arm, weapon, offhand: c.type === 'dual' ? weapon : c.shield ? SHIELD_OF[c.arm] : null, food: c.food, skill: c.skill, mount: !!c.mount };
}
// adaptive: batches of `batch` fights up to maxN; stops after minN when every fight was won, or none was
export function runCell(c, { maxN = 500, minN = 40, batch = 20, baseSeed = 1 } = {}) {
  const L = loadoutOf(c), S = SCEN()[c.scen]; seed = hash(cellKey(c)) ^ baseSeed;
  const A = { n: 0, win: 0, draw: 0, t: 0, tWin: 0, tWin2: 0, hpWin: 0, hpAbsWin: 0, taken: 0, landed: 0, landedWin: 0, blocks: 0, dealt: 0 };
  while (A.n < maxN) {
    for (let i = 0; i < batch && A.n < maxN; i++) {
      const r = fight(L, S.foes(A.n), c.tactic); A.n++;
      A.win += r.win; A.draw += r.draw; A.t += r.t; A.taken += r.taken; A.landed += r.landed; A.blocks += r.blocks; A.dealt += r.dealt;
      if (r.win) { A.tWin += r.t; A.tWin2 += r.t * r.t; A.hpWin += r.hp; A.hpAbsWin += r.hpAbs; A.landedWin += r.landed; }
    }
    if (A.n >= minN && (A.win === 0 || A.win === A.n)) break;
  }
  const w = A.win || 1;
  return {
    n: A.n, win: A.win / A.n, draw: A.draw / A.n, loss: (A.n - A.win - A.draw) / A.n,
    dur: A.t / A.n, kill: A.win ? A.tWin / w : null, killSd: A.win > 1 ? Math.sqrt(Math.max(0, A.tWin2 / w - (A.tWin / w) ** 2)) : null,
    hpLeft: A.win ? A.hpWin / w : null, hpLeftAbs: A.win ? A.hpAbsWin / w : null,
    dmgMin: A.t ? A.taken / (A.t / 60) : 0, hits: A.landed / A.n, blocks: A.blocks / A.n, hitsWin: A.win ? A.landedWin / w : null, dealt: A.dealt / A.n,
  };
}
