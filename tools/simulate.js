// Combat balance simulation: the hero with every weapon against the enemies of data/enemies.csv, run on the game's own
// combat code (src/combat/swing.js, defense.js, skills.js, items) with the data from /data. No browser, no rendering.
//
//   node tools/simulate.js [--runs 1000] [--skill 20] [--blocking 20] [--seed 1] [--sets before,after,proposal] [--detail]
//   --detail adds a table per single enemy row (each bandit variant on its own); --trace adds per fight: hits the hero took,
//   hits he landed, his blows through a block, his swings lowered at the holdLimit.
//   --proposal '{"sword":{"swingTime":1.7}}' simulates other values as the "proposal" set (instead of the one below).
//
// Scenarios (every weapon of weapons.csv in the hero's hand, the hero's starting armour and shield from config.json):
//   bandit      one bandit (the rows of kind "bandit" in turn: axe, sax, sword + shield, bearded axe + mail)
//   2 bandits   two bandits at once (pairs of those rows in turn)
//   armored     the test enemy of kind "armored" (mail, helmet, greaves, sword, shield)
// each fought two ways:
//   stand       toe to toe: the hero walks up to his target and stays in reach
//   hit&run     the hero closes in only with a charged swing, then backs off to just outside the enemy's reach (but within
//               his own recharge range) until the swing is charged again; once charged he goes back in after a reaction
//               delay of 0.2–1.5 s (a player picking the moment), holding the swing meanwhile (holdLimit applies)
// The enemies follow the rules of src/entities/Enemy.js (chase at runSpeed, attack at walkSpeed × 1.4 within reach + 1.2).
// The fighters act in a random order every step (nobody wins a tie by being first in a list).
// Simplified: open flat ground (no obstacles, no pathfinding), no regeneration, no skill training, knockback is instant.
// A fight is lost when the hero dies, a draw after 90 s.
//
// Weapon sets: "after" = data/weapons.csv as it is; "before" = the values before the rebalance (swingTime and reach as below,
// every new column neutral: the old rules); "proposal" = the suggested values below (only simulated, never written to the data).
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NEUTRAL = { heldMoveMult: 1, holdLimit: 0, recovery: 0, armorPen: 0, blockedDamage: 0, parryBonus: 0 };
const SETS = {
  before: {
    sax: { swingTime: 1.2, reach: 1.4, ...NEUTRAL }, sword: { swingTime: 1.8, reach: 1.7, ...NEUTRAL },
    axe: { swingTime: 2.4, reach: 1.9, ...NEUTRAL }, bearded_axe: { swingTime: 3.2, reach: 2.2, ...NEUTRAL },
  },
  after: null,   // the data as loaded
  proposal: {   // suggested after the first runs (2026-12-14): a faster, better-parrying sword, a slower bearded axe with a longer recovery
    sword: { swingTime: 1.5, parryBonus: .12 }, bearded_axe: { swingTime: 3.4, recovery: .8 },
  },
};

/* ---------- arguments ---------- */
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ') || true]; }));
if (args.proposal) SETS.proposal = JSON.parse(args.proposal);
const RUNS = +(args.runs || 1000), SKILL = +(args.skill ?? 20), BLOCKING = +(args.blocking ?? 20), SEED = +(args.seed || 1);
const SET_NAMES = String(args.sets || 'before,after,proposal').split(',').filter(s => s in SETS && (s !== 'proposal' || Object.keys(SETS.proposal).length));
const DT = 1 / 60, MAX_T = 90, REACT = [.2, 1.5];

/* ---------- load the game's modules: fetch() of file:// URLs reads the disk (the data loader fetches /data) ---------- */
const webFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = new URL(u); if (url.protocol !== 'file:') return webFetch(u, o);
  try { return new Response(fs.readFileSync(url), { status: 200 }); } catch { return new Response('', { status: 404 }); }
};
const src = p => import(pathToFileURL(ROOT + 'src/' + p).href);
const { CONFIG } = await src('config.js');
const { createCombat, gap, getWeapon, isReady, moveFactor, updateCombat } = await src('combat/swing.js');
const { getItem, makeEquipment } = await src('items/items.js');
const { DATA } = await src('data/gameData.js');
const { combatEvents } = await src('utils/events.js');
const ev = { taken: 0, landed: 0, through: 0, lowered: 0 };
combatEvents.on('hit', ({ attacker, blocked }) => { if (attacker.team === 'hero') { ev.landed++; if (blocked) ev.through++; } else ev.taken++; });
combatEvents.on('lower', ({ attacker }) => { if (attacker.team === 'hero') ev.lowered++; });

/* ---------- seeded Math.random (the combat rolls use it) ---------- */
let seed = 1;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- weapon sets: patch the item stats and the cached weapon records in place ---------- */
const WEAPONS = DATA.tables.weapons.map(r => r.id);
const original = Object.fromEntries(WEAPONS.map(id => [id, { ...getItem(id).stats }]));
function applySet(name) {
  for (const id of WEAPONS) {
    const v = { ...original[id], ...(SETS[name]?.[id] || {}) };
    Object.assign(getItem(id).stats, v); Object.assign(getWeapon(id), v);
  }
}

/* ---------- fighters ---------- */
function fighter({ team, x, z, radius, health, loadout, skill, blocking, damageScale = 1, def = null }) {
  const f = {
    type: 'sim', team, x, z, radius, alive: true, hittable: true, health, maxHealth: health, def, ai: 'chase',
    equipment: makeEquipment(loadout), stats: { damageScale }, raise: 1, manager: { near: () => [] },
    skill: k => k === 'blocking' ? blocking : skill,
    onHit(h) {
      if (!f.alive) return false;
      f.health -= h.damage || 0;
      if (h.knockback) { f.x += h.dirX * h.knockback; f.z += h.dirZ * h.knockback; }
      if (f.health <= 0) { f.health = 0; f.alive = false; }
      return true;
    },
    onBlock() {},
  };
  f.combat = createCombat(loadout.weapon || null);
  return f;
}
const hero = weapon => fighter({ team: 'hero', x: 0, z: 0, radius: .35, health: CONFIG.player.maxHealth, loadout: { ...CONFIG.player.equipment, weapon },
  skill: SKILL, blocking: BLOCKING });
const enemy = (id, x, z) => { const d = CONFIG.enemies[id];
  return fighter({ team: 'enemies', x, z, radius: d.radius, health: d.maxHealth, loadout: d.loadout, skill: d.skills.sword, blocking: d.skills.blocking, damageScale: d.damageScale, def: d }); };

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

// Hero tactics. stand: walk up to the target and stay in reach. hit&run: in with a charged swing, then out of the
// enemy's reach (staying within the own recharge range) until it is charged again.
function heroAI(h, foes, tactic, dt) {
  const alive = foes.filter(f => f.alive); if (!alive.length) return;
  const t = alive.reduce((a, b) => gap(h, a) <= gap(h, b) ? a : b), W = getWeapon(h.combat.weapon), g = gap(h, t), speed = CONFIG.hero.speed;
  h.combat.target = t;
  if (tactic === 'stand') { if (g > W.reach * .9) step(h, t.x, t.z, speed, dt); return; }
  if (isReady(h.combat)) {   // charged: in again after the reaction delay
    h.wait ??= REACT[0] + Math.random() * (REACT[1] - REACT[0]);
    if ((h.wait -= dt) <= 0) { if (g > W.reach * .9) step(h, t.x, t.z, speed, dt); return; }
  } else h.wait = null;
  const danger = Math.max(...alive.map(f => getWeapon(f.combat.weapon).reach)) + .6, keep = W.reach * CONFIG.combat.rechargeRange - .25;
  const want = Math.min(danger, keep);
  const near = alive.filter(f => gap(h, f) < want);
  if (near.length) { const cx = near.reduce((s, f) => s + f.x, 0) / near.length, cz = near.reduce((s, f) => s + f.z, 0) / near.length; step(h, cx, cz, speed, dt, true); }
  else if (g > keep) step(h, t.x, t.z, speed, dt);
}

function separate(all) {
  const min = CONFIG.combat.separation;
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j]; if (!a.alive || !b.alive) continue;
    const dx = a.x - b.x, dz = a.z - b.z, d = Math.hypot(dx, dz) || .01, push = (min - d) * .5;
    if (push > 0) { a.x += dx / d * push; a.z += dz / d * push; b.x -= dx / d * push; b.z -= dz / d * push; }
  }
}

const dealt = foes => foes.reduce((s, f) => s + f.maxHealth - f.health, 0) / foes.reduce((s, f) => s + f.maxHealth, 0);   // share of the enemies' health taken

function fight(weapon, foeIds, tactic) {
  const h = hero(weapon), foes = foeIds.map((id, i) => enemy(id, 9, (i - (foeIds.length - 1) / 2) * 1.6)), all = [h, ...foes];
  for (let t = 0; t < MAX_T; t += DT) {
    heroAI(h, foes, tactic, DT);
    for (const e of foes) if (e.alive) enemyAI(e, h, DT);
    separate(all);
    if (Math.random() < .5) all.reverse();   // random order (fair ties)
    for (const f of all) if (f.alive) updateCombat(f, DT);
    if (!h.alive) return { win: 0, loss: 1, t, hp: 0, dealt: dealt(foes) };
    if (foes.every(f => !f.alive)) return { win: 1, loss: 0, t, hp: h.health / h.maxHealth, dealt: 1 };
  }
  return { win: 0, loss: 0, t: MAX_T, hp: h.health / h.maxHealth, dealt: dealt(foes) };
}

/* ---------- scenarios ---------- */
const bandits = CONFIG.enemyKinds.bandit || [], armored = CONFIG.enemyKinds.armored || [];
const PAIRS = [[0, 1], [2, 3], [1, 2], [3, 0]].map(p => p.map(i => bandits[i % bandits.length]));
const SCENARIOS = [
  { key: 'bandit', name: 'vs bandit', foes: i => [bandits[i % bandits.length]] },
  { key: '2bandits', name: 'vs 2 bandits', foes: i => PAIRS[i % PAIRS.length] },
  { key: 'armored', name: 'vs armored', foes: i => [armored[i % armored.length]] },
  ...(args.detail ? [...bandits, ...armored].map(id => ({ key: 'one', name: `vs ${id}`, foes: () => [id] })) : []),
].filter(s => s.foes(0).every(Boolean)).flatMap(s => ['stand', 'hit&run'].map(tactic => ({ ...s, tactic, label: `${s.name}, ${tactic}` })));

function run(set) {
  applySet(set);
  const res = {};
  for (const sc of SCENARIOS) for (const w of WEAPONS) {
    seed = SEED * 7919 + SCENARIOS.indexOf(sc) * 104729 + WEAPONS.indexOf(w) * 1299709;   // the same rolls for every set
    let win = 0, loss = 0, t = 0, hp = 0, dl = 0; for (const k in ev) ev[k] = 0;
    for (let i = 0; i < RUNS; i++) { const r = fight(w, sc.foes(i), sc.tactic); win += r.win; loss += r.loss; t += r.t; hp += r.hp; dl += r.dealt; }
    res[sc.label + '|' + w] = { win: win / RUNS, loss: loss / RUNS, t: t / RUNS, hp: hp / RUNS, dealt: dl / RUNS, ...Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, v / RUNS])) };
  }
  return res;
}

/* ---------- report ---------- */
const pct = v => `${Math.round(v * 100)}%`.padStart(4), sec = v => `${v.toFixed(1)}s`.padStart(5);
const name = id => getItem(id).name;
const results = Object.fromEntries(SET_NAMES.map(s => [s, run(s)]));
applySet('after');
const TARGETS = {};   // filled by the report below
const jsonOut = !!args.json, log = jsonOut ? () => {} : console.log;

const { weapon: _w, ...gear } = CONFIG.player.equipment;
log(`Combat simulation: ${RUNS} fights per cell, hero skill ${SKILL}, blocking ${BLOCKING}, ${CONFIG.player.maxHealth} HP, ${Object.values(gear).filter(Boolean).join(' + ')}`);
log('win = hero won · time = mean fight length · HP = mean health left (0 when lost) · dealt = share of the enemies\' health taken\n');
const n1 = v => v.toFixed(1).padStart(4);
const cell = r => `${pct(r.win)} ${sec(r.t)} ${pct(r.hp)} ${pct(r.dealt)}` + (args.trace ? ` ${n1(r.taken)} ${n1(r.landed)} ${n1(r.through)} ${n1(r.lowered)}` : '');
for (const sc of SCENARIOS) {
  log(`${sc.label}`.padEnd(26) + SET_NAMES.map(s => `| ${s.padEnd(args.trace ? 41 : 21)}`).join(' '));
  log(''.padEnd(26) + SET_NAMES.map(() => '|  win  time   HP dealt' + (args.trace ? ' took land thru lowr' : '')).join(' '));
  for (const w of WEAPONS) log(`  ${name(w)}`.padEnd(26) + SET_NAMES.map(s => `| ${cell(results[s][sc.label + '|' + w])}`).join(' '));
  log('');
}
// the best weapon per scenario (win rate, then health left) and the targets
const score = (set, label, w) => { const r = results[set][label + '|' + w]; return r.win + r.hp * .5 + r.dealt * .25; };   // win rate, then health left, then damage dealt
const top = (set, label) => WEAPONS.reduce((a, b) => score(set, label, b) > score(set, label, a) ? b : a);
log('Best weapon per scenario (win rate + ½ health left + ¼ dealt):');
for (const sc of SCENARIOS.filter(sc => sc.key !== 'one')) log(`  ${sc.label.padEnd(24)}` + SET_NAMES.map(s => `| ${s}: ${name(top(s, sc.label)).padEnd(10)}`).join(' '));
for (const s of SET_NAMES) {
  const tops = SCENARIOS.filter(sc => sc.key !== 'one').map(sc => top(s, sc.label)), L = l => SCENARIOS.filter(sc => sc.key === l).map(sc => sc.label);
  const isAxe = w => getItem(w).stats.weaponClass === 'axe';
  const t1 = [...L('bandit'), ...L('2bandits')].filter(l => l.endsWith('stand')).every(l => top(s, l) === 'sword');
  const t2 = SCENARIOS.filter(sc => sc.tactic === 'hit&run' && sc.key !== 'armored').every(sc => top(s, sc.label) === 'sword');
  const t3 = L('armored').every(l => isAxe(top(s, l)));
  const t4 = new Set(tops).size > 1;
  TARGETS[s] = { swordBandits: t1, swordHitRun: t2, axeArmored: t3, noneEverywhere: t4, tops: Object.fromEntries(SCENARIOS.filter(sc => sc.key !== 'one').map(sc => [sc.label, top(s, sc.label)])) };
  log(`\nTargets (${s}): sword best vs unarmored bandits ${t1 ? 'YES' : 'no'} · sword best in hit&run ${t2 ? 'YES' : 'no'} · an axe best vs armored ${t3 ? 'YES' : 'no'} · no weapon best everywhere ${t4 ? 'YES' : 'no'}`);
}
if (jsonOut) console.log(JSON.stringify({ results, targets: TARGETS }));
