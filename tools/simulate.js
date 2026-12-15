// Combat balance simulation, run on the game's own combat code (src/combat/swing.js, defense.js, skills.js, items) with
// the data from /data. No browser, no rendering.
//
//   node tools/simulate.js [--runs 1000] [--skill 20] [--blocking 20] [--seed 1] [--detail] [--trace] [--json]
//   --detail adds a table per single enemy row (each bandit variant on its own); --trace adds per fight: hits the hero took,
//   hits he landed, his blows through a block, his swings lowered at the holdLimit.
//   --proposal '{"bronze_sword":{"swingTime":1.7}}' simulates other weapon values as a second column set (never written).
//   --animals runs the wildlife report instead (see "Animals" below); --enemyProposal '{"bear":{"toughness":5}}' simulates
//   other animal values (enemies.csv columns maxHealth, regen, naturalAR, toughness) as a second column set there, and
//   --proposal there may also change natural attacks ('{"bear_claws":{"damageMin":10}}'); --only bear,wolf limits the
//   scenarios to those whose name contains one of the words.
//
// The hero (config.json starting armour: gambeson + leg wraps, no helmet) with:
//   every weapon type at the bronze tier (sax, two saxes, sword, axe, bearded axe, mace, and the two-handed greatsword,
//   greataxe and warhammer), the wooden club (the starting weapon) and the sword at all three metal tiers; one-handed
//   weapons with the starting round shield, two-handed ones without a shield, the two saxes without one (dual wield)
// against:
//   bandit      one bandit (the rows of kind "bandit" in turn: axe, sax, sword + shield, bearded axe + bronze armour)
//   2 bandits   two bandits at once (pairs of those rows in turn)
//   armored     the test enemy of kind "armored" (iron helm and mail, leather greaves, bronze sword, round shield)
// and, as a second table, the hero with the bronze sword and each shield tier (wooden, iron-rimmed, steel-bossed) against
// the bandit with the bronze bearded axe. Each fought two ways:
//   stand       toe to toe: the hero walks up to his target and stays in reach
//   hit&run     the hero closes in only with a charged swing, then backs off to just outside the enemy's reach (but within
//               his own recharge range) until the swing is charged again; once charged he goes back in after a reaction
//               delay of 0.2–1.5 s (a player picking the moment), holding the swing meanwhile (holdLimit applies)
// The enemies follow the rules of src/entities/Enemy.js (chase at runSpeed, attack at walkSpeed × 1.4 within reach + 1.2).
// The fighters act in a random order every step (nobody wins a tie by being first in a list).
// Simplified: open flat ground (no obstacles, no pathfinding), no regeneration, no skill training, knockback is instant.
// A fight is lost when the hero dies, a draw after 90 s. A loadout is flagged when it wins (≥ 90 % of the fights) in every
// scenario and tactic (nothing then counters it); the report also lists the loadouts that win every scenario of one tactic.
//
// Animals (--animals; --runs defaults to 100 there): every weapon of each tier (wood = the club, bronze, iron, steel; one-handed
// with the starting shield, two-handed without) against each wild animal of enemies.csv (natural attack, natural armour,
// toughness, regeneration all the time). Livestock and forest game are fought in the starting armour; the boar, two and
// three wolves, the spider and the bear in each armour set (start, leather, bronze, iron: helmet, body and legs of that
// material). A fight is a draw after 240 s (regeneration outpacing the damage shows as dealt < 100 % with no win).
// The table per tier: win rate and mean kill time (of the won fights) averaged over the tier's weapons, the slowest and the
// fastest weapon's kill time. --detail adds every weapon.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SETS = { data: null, proposal: {} };   // data = data/weapons.csv as it is; proposal = --proposal values on top

/* ---------- arguments ---------- */
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ') || true]; }));
if (args.proposal) SETS.proposal = JSON.parse(args.proposal);
const RUNS = +(args.runs || 1000), SKILL = +(args.skill ?? 20), BLOCKING = +(args.blocking ?? 20), SEED = +(args.seed || 1);
const SET_NAMES = ['data', ...(Object.keys(SETS.proposal).length ? ['proposal'] : [])];
const DT = 1 / 60, MAX_T = 90, REACT = [.2, 1.5], DOMINANT = .9;

/* ---------- load the game's modules: fetch() of file:// URLs reads the disk (the data loader fetches /data) ---------- */
const webFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const url = new URL(u); if (url.protocol !== 'file:') return webFetch(u, o);
  try { return new Response(fs.readFileSync(url), { status: 200 }); } catch { return new Response('', { status: 404 }); }
};
const src = p => import(pathToFileURL(ROOT + 'src/' + p).href);
const { CONFIG } = await src('config.js');
const { createCombat, gap, getWeapon, isReady, moveFactor, updateCombat } = await src('combat/swing.js');
const { getItem, makeEquipment, offhandWeaponOf } = await src('items/items.js');
const { DATA } = await src('data/gameData.js');
const { combatEvents } = await src('utils/events.js');
const ev = { taken: 0, landed: 0, through: 0, lowered: 0 };
combatEvents.on('hit', ({ attacker, blocked }) => { if (attacker.team === 'hero') { ev.landed++; if (blocked) ev.through++; } else ev.taken++; });
combatEvents.on('lower', ({ attacker }) => { if (attacker.team === 'hero') ev.lowered++; });

/* ---------- seeded Math.random (the combat rolls use it) ---------- */
let seed = 1;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- weapon sets: patch the item stats and the cached weapon records in place ---------- */
const WEAPON_IDS = DATA.tables.weapons.filter(r => !r.natural).map(r => r.id);   // natural attacks are no items
const original = Object.fromEntries(WEAPON_IDS.map(id => [id, { ...getItem(id).stats }]));
function applySet(name) {
  for (const id of WEAPON_IDS) {
    const v = { ...original[id], ...(SETS[name]?.[id] || {}) };
    Object.assign(getItem(id).stats, v); Object.assign(getWeapon(id), v);
  }
}

/* ---------- the hero's loadouts ---------- */
const { weapon: _w, shield: starterShield, ...armour } = CONFIG.player.equipment;
const has = id => !!getItem(id);
// a loadout: { key, label, weapon, shield } (shield = a shield id, a second dagger, or null)
const kit = (weapon, shield, label) => ({ key: weapon + (shield ? '+' + shield : ''), label: label || getItem(weapon).name, weapon, shield });
const oneOrTwo = id => (getItem(id).stats.hands || 1) > 1 ? kit(id, null, getItem(id).name + ' (2H)') : kit(id, starterShield);
const BRONZE = ['bronze_sax', 'bronze_sword', 'bronze_axe', 'bronze_bearded_axe', 'bronze_mace', 'bronze_greatsword', 'bronze_greataxe', 'bronze_warhammer'];
const LOADOUTS = [
  ...['wooden_club', ...BRONZE].filter(has).map(oneOrTwo),
  ...(has('bronze_sax') ? [kit('bronze_sax', 'bronze_sax', '2× Bronzový sax')] : []),
  ...['iron_sword', 'steel_sword'].filter(has).map(oneOrTwo),
];
const SHIELD_KITS = ['round_shield', 'iron_rim_shield', 'steel_boss_shield'].filter(has).map(s => kit('bronze_sword', s, `${getItem('bronze_sword').name} + ${getItem(s).name}`));

/* ---------- fighters ---------- */
function fighter({ team, x, z, radius, health, loadout, skill, blocking, damageScale = 1, def = null, natural = null }) {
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
  f.combat = createCombat(natural || loadout.weapon || null, offhandWeaponOf(f.equipment));
  return f;
}
const hero = (K, arm = armour) => fighter({ team: 'hero', x: 0, z: 0, radius: .35, health: CONFIG.player.maxHealth, loadout: { ...arm, weapon: K.weapon, shield: K.shield },
  skill: SKILL, blocking: BLOCKING });
const enemy = (id, x, z) => { const d = CONFIG.enemies[id];
  if (d.natural) {   // an animal: its natural attack, natural armour and toughness, regeneration all the time
    const f = fighter({ team: 'enemies', x, z, radius: d.radius, health: d.maxHealth, loadout: {}, natural: d.natural, skill: d.skills.natural ?? 20, blocking: 0, damageScale: d.damageScale, def: d });
    Object.assign(f.stats, { naturalAR: d.naturalAR || 0, toughness: d.toughness || 0 }); f.regen = d.regen || 0;
    return f;
  }
  return fighter({ team: 'enemies', x, z, radius: d.radius, health: d.maxHealth, loadout: d.loadout, skill: d.skills[getWeapon(d.loadout.weapon).weaponClass] ?? d.skills.sword, blocking: d.skills.blocking, damageScale: d.damageScale, def: d }); };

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

function fight(K, foeIds, tactic, { arm = armour, maxT = MAX_T, dt: DT = 1 / 60 } = {}) {
  const h = hero(K, arm), foes = foeIds.map((id, i) => enemy(id, 9, (i - (foeIds.length - 1) / 2) * 1.6)), all = [h, ...foes];
  for (let t = 0; t < maxT; t += DT) {
    heroAI(h, foes, tactic, DT);
    for (const e of foes) if (e.alive) enemyAI(e, h, DT);
    separate(all);
    if (Math.random() < .5) all.reverse();   // random order (fair ties)
    for (const f of all) if (f.alive) updateCombat(f, DT);
    for (const e of foes) if (e.alive && e.regen) e.health = Math.min(e.maxHealth, e.health + e.regen * DT);
    if (!h.alive) return { win: 0, loss: 1, t, hp: 0, dealt: dealt(foes) };
    if (foes.every(f => !f.alive)) return { win: 1, loss: 0, t, hp: h.health / h.maxHealth, dealt: 1 };
  }
  return { win: 0, loss: 0, t: maxT, hp: h.health / h.maxHealth, dealt: dealt(foes) };
}
if (args.animals) { await animalReport(); process.exit(0); }

/* ---------- scenarios ---------- */
const bandits = CONFIG.enemyKinds.bandit || [], armored = CONFIG.enemyKinds.armored || [];
const PAIRS = [[0, 1], [2, 3], [1, 2], [3, 0]].map(p => p.map(i => bandits[i % bandits.length]));
const bearded = bandits.find(id => CONFIG.enemies[id].loadout.weapon === 'bronze_bearded_axe');
const TACTICS = ['stand', 'hit&run'];
const SCENARIOS = [
  { key: 'bandit', name: 'vs bandit', foes: i => [bandits[i % bandits.length]] },
  { key: '2bandits', name: 'vs 2 bandits', foes: i => PAIRS[i % PAIRS.length] },
  { key: 'armored', name: 'vs armored', foes: i => [armored[i % armored.length]] },
  ...(args.detail ? [...bandits, ...armored].map(id => ({ key: 'one', name: `vs ${id}`, foes: () => [id] })) : []),
].filter(s => s.foes(0).every(Boolean)).flatMap(s => TACTICS.map(tactic => ({ ...s, tactic, label: `${s.name}, ${tactic}` })));
const SHIELD_SCENARIOS = bearded ? TACTICS.map(tactic => ({ key: 'shield', name: `vs ${bearded}`, foes: () => [bearded], tactic, label: `vs ${bearded}, ${tactic}` })) : [];

function run(set, scenarios, kits) {
  applySet(set);
  const res = {};
  scenarios.forEach((sc, si) => kits.forEach((K, ki) => {
    seed = SEED * 7919 + si * 104729 + ki * 1299709;   // the same rolls for every set
    let win = 0, loss = 0, t = 0, hp = 0, dl = 0; for (const k in ev) ev[k] = 0;
    for (let i = 0; i < RUNS; i++) { const r = fight(K, sc.foes(i), sc.tactic); win += r.win; loss += r.loss; t += r.t; hp += r.hp; dl += r.dealt; }
    res[sc.label + '|' + K.key] = { win: win / RUNS, loss: loss / RUNS, t: t / RUNS, hp: hp / RUNS, dealt: dl / RUNS, ...Object.fromEntries(Object.entries(ev).map(([k, v]) => [k, v / RUNS])) };
  }));
  return res;
}

/* ---------- report ---------- */
const pct = v => `${Math.round(v * 100)}%`.padStart(4), sec = v => `${v.toFixed(1)}s`.padStart(5), n1 = v => v.toFixed(1).padStart(4);
const results = Object.fromEntries(SET_NAMES.map(s => [s, run(s, SCENARIOS, LOADOUTS)]));
const shieldResults = Object.fromEntries(SET_NAMES.map(s => [s, run(s, SHIELD_SCENARIOS, SHIELD_KITS)]));
applySet('data');
const jsonOut = !!args.json, log = jsonOut ? () => {} : console.log;
const W = 42;
const cell = r => `${pct(r.win)} ${sec(r.t)} ${pct(r.hp)} ${pct(r.dealt)}` + (args.trace ? ` ${n1(r.taken)} ${n1(r.landed)} ${n1(r.through)} ${n1(r.lowered)}` : '');
function table(scenarios, kits, res) {
  for (const sc of scenarios) {
    log(`${sc.label}`.padEnd(W) + SET_NAMES.map(s => `| ${s.padEnd(args.trace ? 41 : 21)}`).join(' '));
    log(''.padEnd(W) + SET_NAMES.map(() => '|  win  time   HP dealt' + (args.trace ? ' took land thru lowr' : '')).join(' '));
    for (const K of kits) log(`  ${K.label}`.padEnd(W) + SET_NAMES.map(s => `| ${cell(res[s][sc.label + '|' + K.key])}`).join(' '));
    log('');
  }
}
log(`Combat simulation: ${RUNS} fights per cell, hero skill ${SKILL}, blocking ${BLOCKING}, ${CONFIG.player.maxHealth} HP, armour ${Object.values(armour).filter(Boolean).join(' + ')}`);
log(`one-handed weapons with ${starterShield}, two-handed without a shield, 2× sax = dual wield (every ${CONFIG.combat.dualWield.interval} × swingTime, ${CONFIG.combat.dualWield.damage * 100} % damage a strike)`);
log('win = hero won · time = mean fight length · HP = mean health left (0 when lost) · dealt = share of the enemies\' health taken\n');
table(SCENARIOS, LOADOUTS, results);
if (SHIELD_SCENARIOS.length) { log('Shield tiers (the hero with the bronze sword):\n'); table(SHIELD_SCENARIOS, SHIELD_KITS, shieldResults); }

// the best loadout per scenario, and the loadouts that win in every scenario (nothing counters them)
const main = SCENARIOS.filter(sc => sc.key !== 'one'), FLAGS = {};
const score = (set, label, K) => { const r = results[set][label + '|' + K.key]; return r.win + r.hp * .5 + r.dealt * .25; };
const top = (set, label) => LOADOUTS.reduce((a, b) => score(set, label, b) > score(set, label, a) ? b : a);
log('Best loadout per scenario (win rate + ½ health left + ¼ dealt):');
for (const sc of main) log(`  ${sc.label.padEnd(24)}` + SET_NAMES.map(s => `| ${s}: ${top(s, sc.label).label}`).join(' '));
for (const s of SET_NAMES) {
  const dominant = LOADOUTS.filter(K => main.every(sc => results[s][sc.label + '|' + K.key].win >= DOMINANT));
  const bestEverywhere = new Set(main.map(sc => top(s, sc.label).key)).size === 1 ? top(s, main[0].label).label : null;
  const perTactic = Object.fromEntries(TACTICS.map(t => [t, LOADOUTS.filter(K => main.filter(sc => sc.tactic === t).every(sc => results[s][sc.label + '|' + K.key].win >= DOMINANT)).map(K => K.label)]));
  FLAGS[s] = { dominant: dominant.map(K => K.label), bestEverywhere, perTactic };
  log(`\nFlags (${s}): ${dominant.length ? `WINS EVERY SCENARIO (≥ ${DOMINANT * 100} %): ${dominant.map(K => K.label).join(', ')}` : `no loadout wins every scenario (≥ ${DOMINANT * 100} %)`}`
    + ` · ${bestEverywhere ? `BEST EVERYWHERE: ${bestEverywhere}` : 'no loadout is best everywhere'}`);
  for (const t of TACTICS) log(`  wins every ${t} scenario (≥ ${DOMINANT * 100} %): ${perTactic[t].join(', ') || 'none'}`);
}
if (jsonOut) console.log(JSON.stringify({ results, shieldResults, flags: FLAGS }));

/* ---------- animals (--animals) ---------- */
async function animalReport() {
  const runs = +(args.runs || 100), A_DT = 1 / 30, A_MAX = 240, TACTICS = ['stand', 'hit&run'];
  const EP = args.enemyProposal ? JSON.parse(args.enemyProposal) : null, sets = ['data', ...(EP || Object.keys(SETS.proposal).length ? ['proposal'] : [])];
  const origDefs = Object.fromEntries(Object.entries(CONFIG.enemies).map(([id, d]) => [id, { ...d }]));
  const naturalIds = DATA.tables.weapons.filter(r => r.natural).map(r => r.id), origNat = Object.fromEntries(naturalIds.map(id => [id, { ...getWeapon(id) }]));
  const applyEnemies = s => {
    for (const [id, d] of Object.entries(CONFIG.enemies)) Object.assign(d, origDefs[id], s === 'proposal' ? EP?.[id] || {} : {});
    for (const id of naturalIds) Object.assign(getWeapon(id), origNat[id], s === 'proposal' ? SETS.proposal[id] || {} : {});
  };
  const tierOf = id => getItem(id).material || 'wood', TIERS = ['wood', 'bronze', 'iron', 'steel'];
  const KITS = WEAPON_IDS.filter(id => getItem(id).stats.weaponClass).map(oneOrTwo).sort((a, b) => TIERS.indexOf(tierOf(a.weapon)) - TIERS.indexOf(tierOf(b.weapon)));
  const set = m => ({ head: m === 'start' ? armour.head : { leather: 'leather_cap', bronze: 'bronze_helm', iron: 'iron_helm' }[m],
    chest: m === 'start' ? armour.chest : { leather: 'leather_armor', bronze: 'bronze_scale', iron: 'iron_mail' }[m],
    legs: m === 'start' ? armour.legs : { leather: 'leather_greaves', bronze: 'bronze_greaves', iron: 'iron_greaves' }[m] });
  const ARMS = ['start', 'leather', 'bronze', 'iron'], animalIds = Object.keys(CONFIG.enemies).filter(id => CONFIG.enemies[id].natural);
  const dangerous = id => CONFIG.enemies[id].behavior !== 'defensive';
  const SC = [];
  for (const id of animalIds) {
    if (!dangerous(id)) { SC.push({ label: `${id}`, foes: [id], arm: 'start' }); continue; }
    const groups = id === 'wolf' ? [[id, id], [id, id, id]] : [[id]];
    for (const g of groups) for (const m of ARMS) SC.push({ label: `${g.length > 1 ? g.length + ' ' : ''}${id}${g.length > 1 ? 's' : ''}, ${m}`, foes: g, arm: m });
  }
  const only = typeof args.only === 'string' ? args.only.split(',') : null;
  if (only) SC.splice(0, SC.length, ...SC.filter(sc => only.some(w => sc.label.includes(w))));
  const res = {};
  for (const s of sets) {
    applyEnemies(s); applySet('data');
    for (const [si, sc] of SC.entries()) for (const tactic of TACTICS) for (const [ki, K] of KITS.entries()) {
      seed = SEED * 7919 + si * 104729 + ki * 1299709 + (tactic === 'stand' ? 0 : 15485863);
      let win = 0, tw = 0, hp = 0, dl = 0;
      for (let i = 0; i < runs; i++) { const r = fight(K, sc.foes, tactic, { arm: { ...armour, ...set(sc.arm) }, maxT: A_MAX, dt: A_DT }); win += r.win; if (r.win) tw += r.t; hp += r.hp; dl += r.dealt; }
      res[[s, sc.label, tactic, K.key].join('|')] = { win: win / runs, t: win ? tw / win : null, hp: hp / runs, dealt: dl / runs };
    }
  }
  applyEnemies('data');
  const pct = v => `${Math.round(v * 100)}%`.padStart(4), tm = v => v == null ? '   – ' : `${v.toFixed(0)}s`.padStart(5);
  console.log(`Wildlife simulation: ${runs} fights per cell, hero skill ${SKILL}, blocking ${BLOCKING}, ${CONFIG.player.maxHealth} HP; draw after ${A_MAX} s`);
  console.log('per tier: win = mean win rate of its weapons · kill = mean time of the won fights · range = fastest–slowest weapon · dealt = share of the health taken (draws: regeneration)\n');
  for (const tactic of TACTICS) {
    console.log(`== ${tactic} ==`);
    console.log('scenario'.padEnd(22) + sets.map(s => TIERS.map(t => `| ${(s === 'data' ? '' : 'P ') + t}`.padEnd(24)).join('')).join(''));
    for (const sc of SC) {
      let line = sc.label.padEnd(22);
      for (const s of sets) for (const t of TIERS) {
        const R = KITS.filter(K => tierOf(K.weapon) === t).map(K => res[[s, sc.label, tactic, K.key].join('|')]);
        const win = R.reduce((a, r) => a + r.win, 0) / R.length, ts = R.map(r => r.t).filter(v => v != null), dealtM = R.reduce((a, r) => a + r.dealt, 0) / R.length;
        const kill = ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : null;
        line += `| ${pct(win)} ${tm(kill)} ${ts.length ? `${Math.min(...ts).toFixed(0)}–${Math.max(...ts).toFixed(0)}` : `d${pct(dealtM).trim()}`}`.padEnd(24);
      }
      console.log(line);
    }
    console.log('');
  }
  if (args.detail) for (const tactic of TACTICS) {
    console.log(`== ${tactic}, every weapon (win kill HP-left) ==`);
    for (const sc of SC) {
      console.log(sc.label);
      for (const K of KITS) console.log('  ' + K.label.padEnd(34) + sets.map(s => { const r = res[[s, sc.label, tactic, K.key].join('|')]; return `| ${pct(r.win)} ${tm(r.t)} ${pct(r.hp)} d${pct(r.dealt)} `; }).join(''));
    }
  }
}
