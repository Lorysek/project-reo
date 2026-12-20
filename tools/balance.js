// Weapon / armour balance test: a Monte Carlo matrix of hero loadouts against every enemy, on the game's own combat code and
// the data from /data (tools/balance-sim.js), run in worker threads (tools/balance-worker.js). It never changes the data:
// it reports, and simulates proposed values next to the data as a second result set.
//
//   node tools/balance.js [--n 500] [--sensN 150] [--workers 19] [--seed 1] [--proposal [file]] [--quick] [--no-extra] [--name x]
//     --n         fights per cell at most (adaptive: a cell stops after 40 fights when every fight was won, or none)
//     --sensN     fights per cell of the sensitivity runs (skill 0 / 50 and the parameter variants)
//     --proposal  a proposal file (default tools/balance-proposal.json): { findings: [...], changes: [{ table, id, column, to, why }] };
//                 the whole matrix is simulated again with those values (set "proposal") and compared with the data
//     --quick     n 100, sensN 60 (a check of the pipeline)
//     --no-extra  only the main matrix (no skill or parameter sensitivity)
//     --reuse f   take the data set (and the sensitivity results) from an earlier result file made with the same --n, --sensN
//                 and --seed instead of simulating them again (the cells are deterministic: same numbers); for trying proposals
// Output: tools/results/balance_<date>.json (every cell and every analysis; tools/balance.html shows it), .csv (every cell,
// Czech Excel: UTF-8 BOM, ";" and decimal comma) and .md (the written summary).
//
// The matrix (skill 25 in every skill): armour sets starter (Prošívanice + Ovinky), leather, bronze, iron, steel, each with
// the weapons of its tier and one above (starter / leather: the club and bronze; steel: steel); every weapon type of a tier
// (sax, sword, axe, bearded axe, mace, greatsword, greataxe, warhammer, two saxes); one-handed weapons with the shield of
// the armour's tier and without; hungry (base health) and fed (the best food of every category); tactics stand and hitrun;
// the iron and steel sets also mounted on the war horse. Against: each bandit row, the armored bandit, two bandits, every
// animal, two and three wolves, two spiders, the Chřestinoh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const E = await import('./balance-sim.js');
const { CONFIG, DATA, getItem, ARMOR_SETS, ARMOR_ORDER, SHIELD_OF, TIERS_OF, TYPES, TYPE_NAMES, typesOf, oneHanded, isTwoHandedType, weaponId } = E;
const ROOT = fileURLToPath(new URL('..', import.meta.url)), OUT = path.join(ROOT, 'tools', 'results');

/* ---------- arguments ---------- */
const args = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (!a.startsWith('--')) continue; const n = process.argv[i + 1]; args[a.slice(2)] = n && !n.startsWith('--') ? (i++, n) : true; }
const QUICK = !!args.quick, N = +(args.n || (QUICK ? 100 : 500)), SENS_N = +(args.sensN || (QUICK ? 60 : 150)), SEED = +(args.seed || 1);
const WORKERS = +(args.workers || Math.max(1, os.cpus().length - 1)), EXTRA = !args['no-extra'];
const PROPOSAL_FILE = args.proposal ? path.resolve(ROOT, args.proposal === true ? 'tools/balance-proposal.json' : args.proposal) : null;
const REUSE = args.reuse ? JSON.parse(fs.readFileSync(path.resolve(ROOT, args.reuse), 'utf8')) : null;
if (REUSE && (REUSE.meta.n !== N || REUSE.meta.seed !== SEED)) throw new Error(`--reuse: ${args.reuse} was made with n ${REUSE.meta.n}, seed ${REUSE.meta.seed}`);
const PROPOSAL = PROPOSAL_FILE ? JSON.parse(fs.readFileSync(PROPOSAL_FILE, 'utf8')) : null;

/* ---------- loadouts and cells ---------- */
const SCEN = E.scenarios(), SCEN_IDS = SCEN.map(s => s.id), SCEN_BY = Object.fromEntries(SCEN.map(s => [s.id, s]));
const FOODS = ['hungry', 'fed'], TACTICS = ['stand', 'hitrun'], TIE = 5;
const variants = type => oneHanded(type) ? [true, false] : [false];
const rowKey = r => [r.arm, r.tier, r.type + (r.shield ? '+s' : ''), r.tactic + (r.mount ? '+m' : ''), r.food, r.skill].join('|');
const keyOf = o => rowKey({ skill: 25, food: 'hungry', mount: false, shield: false, ...o }) + '|' + o.scen;
function mainRows() {
  const rows = [];
  for (const arm of ARMOR_ORDER) for (const tier of TIERS_OF[arm]) for (const type of typesOf(tier)) for (const shield of variants(type))
    for (const food of FOODS) for (const mount of arm === 'iron' || arm === 'steel' ? [false, true] : [false]) for (const tactic of TACTICS)
      rows.push({ arm, tier, type, shield, food, tactic, mount, skill: 25 });
  return rows;
}
const SUB_ARMS = [['leather', 'bronze'], ['bronze', 'bronze'], ['iron', 'iron'], ['steel', 'steel']];
const subRows = (skill = 25) => SUB_ARMS.flatMap(([arm, tier]) => TYPES.flatMap(type => TACTICS.map(tactic => ({ arm, tier, type, shield: oneHanded(type), food: 'hungry', tactic, mount: false, skill }))));
const cellsOf = rows => rows.flatMap(r => SCEN_IDS.map(scen => ({ ...r, scen })));
const MAIN_ROWS = mainRows();
const GROUPS = [...new Map(MAIN_ROWS.map(r => [[r.arm, r.tier, r.food, r.tactic, r.mount].join('|'), { arm: r.arm, tier: r.tier, food: r.food, tactic: r.tactic, mount: r.mount }])).values()];

/* ---------- names ---------- */
const ARM_NAMES = { starter: 'Prošívanice + Ovinky', leather: 'kožená', bronze: 'bronzová', iron: 'železná', steel: 'ocelová' };
const TIER_NAMES = { wood: 'dřevo', bronze: 'bronz', iron: 'železo', steel: 'ocel' };
const TACTIC_NAMES = { stand: 'na místě', hitrun: 'hit&run', 'stand+m': 'na koni, na místě', 'hitrun+m': 'na koni, hit&run' };
const gLabel = g => `${ARM_NAMES[g.arm]} zbroj · ${TIER_NAMES[g.tier]} · ${TACTIC_NAMES[g.tactic + (g.mount ? '+m' : '')]} · ${g.food === 'fed' ? 'najedený' : 'hladový'}`;
const loadoutName = r => `${getItem(weaponId(r.tier, r.type)).name}${r.type === 'dual' ? ' ×2' : ''}${r.shield ? ' + ' + getItem(SHIELD_OF[r.arm]).name : ''}`;

/* ---------- worker pool ---------- */
async function makePool(n) {
  const ws = await Promise.all(Array.from({ length: n }, () => new Promise((res, rej) => {
    const w = new Worker(new URL('./balance-worker.js', import.meta.url));
    w.once('message', m => m.ready ? res(w) : rej(new Error('worker did not start'))); w.once('error', rej);
  })));
  return { ws, close: () => Promise.all(ws.map(w => w.terminate())) };
}
const round = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v == null ? null : k === 'n' ? v : +v.toFixed(4)]));
async function runSet(pool, label, cells, overrides, opts) {
  const size = Math.max(2, Math.min(24, Math.ceil(cells.length / (pool.ws.length * 16)))), jobs = [];
  for (let i = 0; i < cells.length; i += size) jobs.push(cells.slice(i, i + size));
  const out = {}, t0 = Date.now(); let next = 0, done = 0, last = 0;
  const progress = () => { const now = Date.now(); if (now - last < 500 && done < cells.length) return; last = now;
    const s = (now - t0) / 1000, eta = done ? s / done * (cells.length - done) : 0;
    process.stderr.write(`\r  ${label.padEnd(26)} ${String(done).padStart(6)} / ${cells.length} cells · ${s.toFixed(0)} s` + (done < cells.length ? ` · ~${eta.toFixed(0)} s left   ` : '              ')); };
  await Promise.all(pool.ws.map(w => new Promise((res, rej) => {
    const send = () => { if (next >= jobs.length) { w.off('message', on); return res(); } const j = next++; w.postMessage({ job: j, ovId: label, overrides, cells: jobs[j], opts }); };
    const on = m => { if (m.error) { w.off('message', on); return rej(new Error(`${label}: ${m.error}`)); } for (const [k, r] of m.results) out[k] = round(r); done += m.results.length; progress(); send(); };
    w.on('message', on); send();
  })));
  process.stderr.write('\n');
  return { cells: out, seconds: (Date.now() - t0) / 1000 };
}

/* ---------- helpers ---------- */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const finite = a => a.filter(v => v != null && Number.isFinite(v));
const med = a => { const b = finite(a).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const mean = a => { const b = finite(a); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : null; };
const cls = r => !r ? null : r.win >= .8 && r.kill != null && r.kill < 60 ? 'green' : r.win < .4 || r.kill == null || r.kill > 120 ? 'red' : 'orange';
// one number per cell for comparisons: win rate (100), health left when won (25), kill speed (25: 0 s … 120 s)
const score = r => !r ? 0 : 100 * r.win + 25 * r.win * (r.hpLeft ?? 0) + 25 * r.win * clamp(1 - (r.kill ?? 999) / 120, 0, 1);
const surv = r => r ? r.win * (r.hpLeft ?? 0) : 0;
const P = v => v == null ? '–' : `${Math.round(v * 100)} %`, S = v => v == null ? '–' : `${v.toFixed(v < 10 ? 1 : 0)} s`, F = (v, d = 1) => v == null ? '–' : v.toFixed(d);
const SIGNED = v => v == null ? '–' : `${v >= 0 ? '+' : '−'}${Math.abs(Math.round(v * 100))} %`;

/* ---------- analytic damage (exact expectation of the combat formulas, no simulation) ---------- */
const hitChanceAt = s => Math.min(1, CONFIG.combat.baseHit + (1 - CONFIG.combat.baseHit) * Math.max(0, s) / CONFIG.combat.fullHitSkill);
const dmgMult = s => 1 + s * CONFIG.combat.damagePerSkill;
function expDamage(W, mult, T) {   // mean damage of a landed, unblocked hit on target T { head, chest, legs, nat, tough }
  let s = 0; const K = 48, C = CONFIG.combat;
  for (const [loc, p] of C.hitLocations) {
    const ar = ((T[loc] || 0) + (T.nat || 0)) * (1 - (W.armorPen || 0)); let a = 0;
    for (let i = 0; i < K; i++) { const raw = (W.damage[0] + (i + .5) / K * (W.damage[1] - W.damage[0])) * mult;
      a += Math.max(1, Math.round(raw * (loc === 'head' ? C.headDamage : 1) * (1 - ar / (ar + C.armorK)) - (T.tough || 0))); }
    s += p * a / K;
  }
  return s;
}
const arOf = id => getItem(id)?.stats.ar || 0;
function targetOf(id) {   // an enemy row as a target profile (its armour by location, its shield's block)
  const d = CONFIG.enemies[id], L = d.loadout, sh = getItem(L.shield);
  return { id, name: d.name, hp: d.maxHealth, regen: d.natural ? d.regen : 0, head: arOf(L.head), chest: arOf(L.chest), legs: arOf(L.legs), nat: d.naturalAR || 0, tough: d.toughness || 0,
    block: sh?.type === 'shield' ? Math.min(CONFIG.combat.maxBlock, sh.stats.baseBlock + d.skills.blocking / 100 * sh.stats.skillBonus) : 0, breakResist: sh?.stats.breakResist || 0 };
}
function heroDps(tier, type, T, skill = 25) {
  const W = getItem(weaponId(tier, type)).stats, dual = type === 'dual', C = CONFIG.combat, m = dmgMult(skill) * (dual ? C.dualWield.damage : 1);
  const through = (W.blockedDamage || 0) * (1 - T.breakResist);
  const per = (1 - T.block) * expDamage(W, m, T) + T.block * (through > 0 ? expDamage(W, m * through, T) : 0);
  return hitChanceAt(skill) * per / (W.swingTime * (dual ? C.dualWield.interval : 1));
}
const ttk = (tier, type, T, skill = 25) => { const d = heroDps(tier, type, T, skill) - T.regen; return d > 0 ? T.hp / d : null; };
const ANALYTIC_TARGETS = ['bandit_axe', 'bandit_sax', 'bandit_sword', 'bandit_bearded', 'armored_bandit', 'doe', 'stag', 'moose', 'boar', 'wolf', 'bear', 'spider', 'centipede'].filter(id => CONFIG.enemies[id]);
function enemyHit(id, setName) {   // mean damage of one landed, unblocked enemy hit on an armour set
  const d = CONFIG.enemies[id], wid = d.natural || d.loadout.weapon, W = E.getWeapon(wid);
  const set = ARMOR_SETS[setName], skill = d.natural ? d.skills.natural : d.skills[W.weaponClass] ?? 20;
  return expDamage(W, d.damageScale * dmgMult(skill), { head: arOf(set.head), chest: arOf(set.chest), legs: arOf(set.legs) });
}
function analytic() {
  const T = ANALYTIC_TARGETS.map(targetOf), out = { targets: T.map(t => ({ id: t.id, name: t.name, hp: t.hp, regen: t.regen, ar: [t.head, t.chest, t.legs], nat: t.nat, tough: t.tough, block: t.block })), dps: [], armor: [] };
  for (const tier of ['wood', 'bronze', 'iron', 'steel']) for (const type of typesOf(tier))
    out.dps.push({ tier, type, weapon: weaponId(tier, type), dps: Object.fromEntries(T.map(t => [t.id, +heroDps(tier, type, t).toFixed(2)])), ttk: Object.fromEntries(T.map(t => [t.id, ttk(tier, type, t) == null ? null : +ttk(tier, type, t).toFixed(1)])) });
  const attackers = ANALYTIC_TARGETS.filter(id => id !== 'bandit_sax' && id !== 'bandit_sword');
  for (const set of ARMOR_ORDER) out.armor.push({ set, ar: ['head', 'chest', 'legs'].map(l => arOf(ARMOR_SETS[set][l])), price: ['head', 'chest', 'legs'].reduce((s, l) => s + (getItem(ARMOR_SETS[set][l])?.price || 0), 0),
    hit: Object.fromEntries(attackers.map(id => [id, +enemyHit(id, set).toFixed(2)])) });
  return out;
}

/* ---------- analyses of one result set ---------- */
function analyse(cells) {
  const R = o => cells[keyOf(o)];
  const bestR = (g, type, scen) => variants(type).map(shield => R({ ...g, type, shield, scen })).filter(Boolean).reduce((a, b) => !a || score(b) > score(a) ? b : a, null);
  const out = {};

  // class counts per armour set and per scenario
  const counts = {}, perScen = {};
  for (const r of MAIN_ROWS) for (const scen of SCEN_IDS) { const c = cls(R({ ...r, scen })); if (!c) continue;
    const k = r.arm; (counts[k] ||= { green: 0, orange: 0, red: 0 })[c]++; (perScen[scen] ||= { green: 0, orange: 0, red: 0 })[c]++; }
  out.counts = { byArmor: counts, byScenario: perScen };

  // 1) dominance within a weapon tier
  out.dominance = {};
  for (const tier of ['bronze', 'iron', 'steel']) {
    const best = Object.fromEntries(TYPES.map(t => [t, 0])), top = { ...best }, dominant = []; let contested = 0;
    for (const g of GROUPS.filter(g => g.tier === tier)) {
      const gb = Object.fromEntries(TYPES.map(t => [t, 0])); let gc = 0;
      for (const scen of SCEN_IDS) {
        const s = TYPES.map(t => score(bestR(g, t, scen))), mx = Math.max(...s), mn = Math.min(...s);
        if (mx - mn <= TIE) continue; contested++; gc++;
        TYPES.forEach((t, i) => { if (s[i] >= mx - TIE) { best[t]++; gb[t]++; } if (s[i] === mx) top[t]++; });
      }
      for (const t of TYPES) if (gc >= 3 && gb[t] === gc) dominant.push({ group: gLabel(g), type: t, scenarios: gc });
    }
    out.dominance[tier] = { contested, best: Object.fromEntries(TYPES.map(t => [t, contested ? best[t] / contested : 0])), top: Object.fromEntries(TYPES.map(t => [t, contested ? top[t] / contested : 0])),
      dominant, never: TYPES.filter(t => best[t] === 0), nearlyAlways: TYPES.filter(t => best[t] >= .9 * contested) };
  }

  // 2) progression: one tier step at a time (weapon, armour, both)
  const STEPS = [
    { kind: 'weapon', label: 'Prošívanice: kyj → bronz', from: { arm: 'starter', tier: 'wood' }, to: { arm: 'starter', tier: 'bronze' } },
    { kind: 'weapon', label: 'Kožená: kyj → bronz', from: { arm: 'leather', tier: 'wood' }, to: { arm: 'leather', tier: 'bronze' } },
    { kind: 'weapon', label: 'Bronzová: bronz → železo', from: { arm: 'bronze', tier: 'bronze' }, to: { arm: 'bronze', tier: 'iron' } },
    { kind: 'weapon', label: 'Železná: železo → ocel', from: { arm: 'iron', tier: 'iron' }, to: { arm: 'iron', tier: 'steel' } },
    { kind: 'armor', label: 'Kyj: prošívanice → kožená', from: { arm: 'starter', tier: 'wood' }, to: { arm: 'leather', tier: 'wood' } },
    { kind: 'armor', label: 'Bronz: prošívanice → kožená', from: { arm: 'starter', tier: 'bronze' }, to: { arm: 'leather', tier: 'bronze' } },
    { kind: 'armor', label: 'Bronz: kožená → bronzová', from: { arm: 'leather', tier: 'bronze' }, to: { arm: 'bronze', tier: 'bronze' } },
    { kind: 'armor', label: 'Železo: bronzová → železná', from: { arm: 'bronze', tier: 'iron' }, to: { arm: 'iron', tier: 'iron' } },
    { kind: 'armor', label: 'Ocel: železná → ocelová', from: { arm: 'iron', tier: 'steel' }, to: { arm: 'steel', tier: 'steel' } },
    { kind: 'both', label: 'kožená + kyj → bronzová + bronz', from: { arm: 'leather', tier: 'wood' }, to: { arm: 'bronze', tier: 'bronze' } },
    { kind: 'both', label: 'bronzová + bronz → železná + železo', from: { arm: 'bronze', tier: 'bronze' }, to: { arm: 'iron', tier: 'iron' } },
    { kind: 'both', label: 'železná + železo → ocelová + ocel', from: { arm: 'iron', tier: 'iron' }, to: { arm: 'steel', tier: 'steel' } },
  ];
  out.progression = STEPS.map(st => {
    const kill = [], dmg = [], dwin = []; let improved = 0, worse = 0, pairs = 0; const byTactic = {};
    for (const tactic of TACTICS) {
      const tk = [], td = [];
      for (const scen of SCEN_IDS) for (const type of typesOf(st.to.tier)) {
        const ftype = st.from.tier === 'wood' ? 'club' : type;
        const a = bestR({ ...st.from, tactic, food: 'hungry' }, ftype, scen), b = bestR({ ...st.to, tactic, food: 'hungry' }, type, scen); if (!a || !b) continue;
        pairs++; dwin.push(b.win - a.win);
        if (a.win >= .5 && b.win >= .5 && a.kill && b.kill) { kill.push(a.kill / b.kill - 1); tk.push(a.kill / b.kill - 1); }
        if (a.dmgMin > 0 && b.dmgMin > 0) { dmg.push(a.dmgMin / b.dmgMin - 1); td.push(a.dmgMin / b.dmgMin - 1); }
        const o = ['red', 'orange', 'green'], ca = o.indexOf(cls(a)), cb = o.indexOf(cls(b)); if (cb > ca) improved++; else if (cb < ca) worse++;
      }
      byTactic[tactic] = { kill: med(tk), dmg: med(td) };
    }
    const k = med(kill), d = med(dmg), main = st.kind === 'weapon' ? [k] : st.kind === 'armor' ? [d] : [k, d];
    const flag = main.some(v => v != null && v > .6) ? 'excessive' : main.every(v => v != null && v < .15) ? 'flat' : null;
    return { ...st, killGain: k, dmgGain: d, winDelta: mean(dwin), improved, worse, pairs, byTactic, flag };
  });

  // 3) shield vs two-handed vs two saxes
  const CATS = ['1H+štít', '1H bez štítu', '2H', '2× sax'];
  const cat = { best: {}, surv: {}, fast: {}, n: {} }, catMean = Object.fromEntries(CATS.map(c => [c, { surv: [], kill: [], win: [] }]));
  for (const g of GROUPS.filter(g => g.tier !== 'wood')) for (const scen of SCEN_IDS) {
    const pickMax = list => list.filter(Boolean).reduce((a, b) => !a || score(b) > score(a) ? b : a, null);
    const one = TYPES.filter(oneHanded);
    const rs = { '1H+štít': pickMax(one.map(t => R({ ...g, type: t, shield: true, scen }))), '1H bez štítu': pickMax(one.map(t => R({ ...g, type: t, shield: false, scen }))),
      '2H': pickMax(TYPES.filter(isTwoHandedType).map(t => R({ ...g, type: t, scen }))), '2× sax': R({ ...g, type: 'dual', scen }) };
    const grp = SCEN_BY[scen].group, keys = ['all', grp, g.tactic + (g.mount ? '+m' : '')];
    const sc = CATS.map(c => score(rs[c])), mx = Math.max(...sc), sv = CATS.map(c => surv(rs[c])), svx = Math.max(...sv);
    const kl = CATS.map(c => rs[c] && rs[c].win >= .5 ? rs[c].kill : Infinity), klx = Math.min(...kl);
    for (const k of keys) { cat.n[k] = (cat.n[k] || 0) + 1; for (const [i, c] of CATS.entries()) {
      ((cat.best[k] ||= {})[c] ||= 0); ((cat.surv[k] ||= {})[c] ||= 0); ((cat.fast[k] ||= {})[c] ||= 0);
      if (sc[i] >= mx - TIE && mx - Math.min(...sc) > TIE) cat.best[k][c]++;
      if (sv[i] >= svx - .03 && svx - Math.min(...sv) > .03) cat.surv[k][c]++;
      if (Number.isFinite(klx) && kl[i] <= klx * 1.05 && kl.some(v => v > klx * 1.05)) cat.fast[k][c]++;
    } }
    for (const c of CATS) if (rs[c]) { catMean[c].surv.push(surv(rs[c])); catMean[c].win.push(rs[c].win); if (rs[c].win >= .5) catMean[c].kill.push(rs[c].kill); }
  }
  out.categories = { cats: CATS, ...cat, mean: Object.fromEntries(CATS.map(c => [c, { surv: mean(catMean[c].surv), win: mean(catMean[c].win), kill: med(catMean[c].kill) }])) };

  // 4) armour penetration: the mace and the warhammer against armoured and unarmoured targets
  const HIGH = ['armored_bandit', 'spider', 'centipede'], LOW = ['bandit_axe', 'wolf', 'doe'];
  out.armorPen = [];
  for (const [hand, types, focus] of [['1H', TYPES.filter(t => oneHanded(t)), 'mace'], ['2H', TYPES.filter(isTwoHandedType), 'warhammer']])
    for (const scen of [...HIGH, ...LOW]) {
      const ratios = []; let fastest = 0, n = 0;
      for (const g of GROUPS.filter(g => g.tier !== 'wood' && g.food === 'hungry' && !g.mount)) {
        const kills = types.map(t => { const r = R({ ...g, type: t, shield: oneHanded(t), scen }); return r && r.win >= .5 ? r.kill : Infinity; });
        if (kills.every(k => !Number.isFinite(k))) continue; n++;
        const fk = kills[types.indexOf(focus)], others = kills.filter((k, i) => types[i] !== focus && Number.isFinite(k));
        if (Number.isFinite(fk) && others.length) ratios.push(med(others) / fk - 1);
        if (fk <= Math.min(...kills) * 1.02) fastest++;
      }
      out.armorPen.push({ hand, focus, scen, armored: HIGH.includes(scen), n, speedup: med(ratios), fastestShare: n ? fastest / n : null });
    }

  // 5) hit&run against standing, per weapon type
  out.hitrun = [];
  for (const tier of ['wood', 'bronze', 'iron', 'steel']) for (const type of typesOf(tier)) {
    const dWin = [], dSurv = [], kr = []; let better = 0, worse = 0, n = 0, untouch = 0;
    for (const arm of ARMOR_ORDER.filter(a => TIERS_OF[a].includes(tier))) for (const scen of SCEN_IDS) {
      const base = { arm, tier, type, shield: oneHanded(type), food: 'hungry', scen }, s = R({ ...base, tactic: 'stand' }), h = R({ ...base, tactic: 'hitrun' }); if (!s || !h) continue;
      n++; dWin.push(h.win - s.win); dSurv.push(surv(h) - surv(s)); if (s.win >= .5 && h.win >= .5) kr.push(h.kill / s.kill);
      const d = score(h) - score(s); if (d > TIE) better++; else if (d < -TIE) worse++;
      if (h.win >= .99 && (h.hpLeft ?? 0) >= .98) untouch++;
    }
    const heavy = ['bearded', 'greataxe', 'warhammer', 'greatsword'].includes(type), r = { tier, type, n, dWin: mean(dWin), dSurv: mean(dSurv), killRatio: med(kr), better: better / n, worse: worse / n, untouchable: untouch / n };
    r.flag = heavy && r.better > .5 && r.dSurv > .25 ? 'strong' : r.better < .1 && r.worse > .2 ? 'useless' : r.worse > r.better ? 'worse' : null;
    out.hitrun.push(r);
  }

  // 6) wildlife gating: the intended gear for each animal
  const GATES = [
    { label: 'Kyj stačí na hospodářská zvířata', scens: ['sheep', 'goat', 'cow'], arm: 'starter', tier: 'wood', expect: true },
    { label: 'Kyj nestačí na lesní zvěř a divočáka', scens: ['doe', 'stag', 'moose', 'boar'], arm: 'starter', tier: 'wood', expect: false },
    { label: 'Bronz (prošívanice) stačí na lesní zvěř a divočáka', scens: ['doe', 'stag', 'moose', 'boar'], arm: 'starter', tier: 'bronze', expect: true },
    { label: 'Bronz (kožená) stačí na lesní zvěř a divočáka', scens: ['doe', 'stag', 'moose', 'boar'], arm: 'leather', tier: 'bronze', expect: true },
    { label: 'Pavouk: bronz v kožené nestačí', scens: ['spider'], arm: 'leather', tier: 'bronze', expect: false },
    { label: 'Pavouk: bronz v plné bronzové stačí', scens: ['spider'], arm: 'bronze', tier: 'bronze', expect: true },
    { label: 'Pavouk: železo stačí', scens: ['spider'], arm: 'bronze', tier: 'iron', expect: true },
    { label: 'Medvěd: bronz v kožené nestačí', scens: ['bear'], arm: 'leather', tier: 'bronze', expect: false },
    { label: 'Medvěd: bronz ani v bronzové nestačí', scens: ['bear'], arm: 'bronze', tier: 'bronze', expect: false },
    { label: 'Medvěd: železo v bronzové stačí', scens: ['bear'], arm: 'bronze', tier: 'iron', expect: true },
    { label: 'Medvěd: železo v železné stačí', scens: ['bear'], arm: 'iron', tier: 'iron', expect: true },
    { label: 'Chřestinoh: bronz v bronzové nestačí', scens: ['centipede'], arm: 'bronze', tier: 'bronze', expect: false },
    { label: 'Chřestinoh: železo v bronzové nestačí', scens: ['centipede'], arm: 'bronze', tier: 'iron', expect: false },
    { label: 'Chřestinoh: železo v plné železné stačí', scens: ['centipede'], arm: 'iron', tier: 'iron', expect: true },
    { label: 'Chřestinoh: ocel stačí', scens: ['centipede'], arm: 'iron', tier: 'steel', expect: true },
  ];
  out.gating = GATES.flatMap(G => G.scens.filter(s => SCEN_BY[s]).map(scen => {
    const m = {};
    for (const tactic of TACTICS) for (const food of FOODS) {
      const rs = typesOf(G.tier).map(type => ({ type, r: bestR({ arm: G.arm, tier: G.tier, tactic, food }, type, scen) })).filter(x => x.r);
      const top = rs.reduce((a, b) => !a || score(b.r) > score(a.r) ? b : a, null);
      m[tactic + '|' + food] = { green: rs.filter(x => cls(x.r) === 'green').length / rs.length, ok: rs.filter(x => x.r.win >= .8).length / rs.length, best: top && { type: top.type, win: top.r.win, kill: top.r.kill } };
    }
    // the player picks the tactic: 'can' = the better tactic wins with most weapon types, 'cannot' = neither tactic does with many
    // verdict on the standing fight: hit&run keeps reach weapons out of every animal's reach (Enemy.js steps in only at walkSpeed × 1.4),
    // so it passes almost any gate; it is reported as a bypass instead
    const g = m['stand|hungry'].green, pass = G.expect ? g >= .5 : g <= .25, bypass = !G.expect && m['hitrun|hungry'].green > .25;
    return { label: G.label, scen, arm: G.arm, tier: G.tier, expect: G.expect, pass, bypass, m };
  }));
  // wolves and the pack: no rule given, shown per matched gear
  out.wolves = [['starter', 'wood'], ['starter', 'bronze'], ['leather', 'bronze'], ['bronze', 'bronze'], ['iron', 'iron'], ['steel', 'steel']].map(([arm, tier]) => ({ arm, tier,
    m: Object.fromEntries(['wolf', 'wolf2', 'wolf3'].map(scen => [scen, Object.fromEntries(TACTICS.map(tactic => { const rs = typesOf(tier).map(type => bestR({ arm, tier, tactic, food: 'hungry' }, type, scen)); return [tactic, rs.filter(r => cls(r) === 'green').length / rs.length]; }))])) }));

  // mounted on the war horse against on foot (iron and steel sets)
  out.mounted = [];
  for (const arm of ['iron', 'steel']) for (const tier of TIERS_OF[arm]) for (const tactic of TACTICS) {
    const dWin = [], dSurv = []; let better = 0, n = 0, uf = 0, uh = 0, gf = 0, gh = 0; const flipped = [];
    for (const scen of SCEN_IDS) for (const type of TYPES) { const g = { arm, tier, tactic, food: 'hungry' }, f = bestR({ ...g, mount: false }, type, scen), h = bestR({ ...g, mount: true }, type, scen); if (!f || !h) continue;
      n++; dWin.push(h.win - f.win); dSurv.push(surv(h) - surv(f)); if (score(h) - score(f) > TIE) better++;
      if (f.win >= .99 && (f.hpLeft ?? 0) >= .98) uf++; if (h.win >= .99 && (h.hpLeft ?? 0) >= .98) uh++; if (cls(f) === 'green') gf++; if (cls(h) === 'green') gh++;
      if (cls(f) !== 'green' && cls(h) === 'green') flipped.push(scen); }
    out.mounted.push({ arm, tier, tactic, n, dWin: mean(dWin), dSurv: mean(dSurv), better: better / n, untouchedFoot: uf / n, untouchedHorse: uh / n, greenFoot: gf / n, greenHorse: gh / n,
      flipped: Object.entries(flipped.reduce((o, s) => (o[s] = (o[s] || 0) + 1, o), {})).sort((a, b) => b[1] - a[1]).map(([s, c]) => ({ scen: s, types: c })) });
  }

  // 7) food: fed against hungry, and fed against the next gear tier
  out.food = [];
  for (const g of GROUPS.filter(g => g.food === 'hungry' && !g.mount)) {
    const dWin = [], dSurv = []; let improved = 0, n = 0;
    for (const scen of SCEN_IDS) for (const type of typesOf(g.tier)) { const h = bestR(g, type, scen), f = bestR({ ...g, food: 'fed' }, type, scen); if (!h || !f) continue;
      n++; dWin.push(f.win - h.win); dSurv.push(surv(f) - surv(h)); const o = ['red', 'orange', 'green']; if (o.indexOf(cls(f)) > o.indexOf(cls(h))) improved++; }
    out.food.push({ arm: g.arm, tier: g.tier, tactic: g.tactic, dWin: mean(dWin), dSurv: mean(dSurv), improved: improved / n });
  }
  out.foodVsGear = [];
  for (const st of STEPS.filter(s => s.kind !== 'both')) for (const tactic of TACTICS) {
    let matters = 0, replaced = 0;
    for (const scen of SCEN_IDS) for (const type of typesOf(st.to.tier)) {
      const ftype = st.from.tier === 'wood' ? 'club' : type;
      const lowH = bestR({ ...st.from, tactic, food: 'hungry' }, ftype, scen), lowF = bestR({ ...st.from, tactic, food: 'fed' }, ftype, scen), high = bestR({ ...st.to, tactic, food: 'hungry' }, type, scen);
      if (!lowH || !high || score(high) - score(lowH) <= TIE) continue; matters++;
      if (score(lowF) >= score(high) - TIE) replaced++;
    }
    out.foodVsGear.push({ step: st.label, kind: st.kind, tactic, matters, replaced: matters ? replaced / matters : null });
  }

  // 8) economy: loot value per minute of farming, and the time to afford the next gear
  out.economy = economy(bestR);

  // 9) skill progression: fights to skill 25 and 50 by weapon class
  out.skills = skillProgress(bestR, R);
  return out;
}

/* ---------- economy ---------- */
const sellPrice = id => id === 'zlatak' ? 1 : Math.max(1, Math.round((getItem(id)?.price || 0) * CONFIG.trade.sellRatio));
function lootOf(enemyId) {
  const d = CONFIG.enemies[enemyId], rows = CONFIG.lootTables[d.lootTable] || []; let value = 0, weight = 0; const parts = [];
  for (const r of rows) { const n = r.chance * (r.min + r.max) / 2, v = n * sellPrice(r.id); value += v; weight += n * (getItem(r.id)?.weight || 0); parts.push({ id: r.id, n, v }); }
  for (const slot of ['weapon', 'head', 'chest', 'legs', 'shield']) { const id = d.loadout?.[slot]; if (!id || d.natural) continue;
    const n = CONFIG.loot.equipmentChance, v = n * sellPrice(id); value += v; weight += n * (getItem(id)?.weight || 0); parts.push({ id, n, v, equipment: true }); }
  return { value, weight, parts };
}
const worldCount = type => CONFIG.spawners.filter(s => s.type === type).reduce((s, sp) => s + (sp.count || 1), 0);
const LEVELS = [
  { id: 'L0', label: 'Prošívanice + kyj', arm: 'starter', tier: 'wood' },
  { id: 'L1', label: 'Kožená + bronz', arm: 'leather', tier: 'bronze' },
  { id: 'L2', label: 'Bronzová + bronz', arm: 'bronze', tier: 'bronze' },
  { id: 'L3', label: 'Železná + železo', arm: 'iron', tier: 'iron' },
  { id: 'L4', label: 'Ocelová + ocel', arm: 'steel', tier: 'steel' },
];
const setPrice = arm => ['head', 'chest', 'legs'].reduce((s, l) => s + (getItem(ARMOR_SETS[arm][l])?.price || 0), 0);
function levelCost(i) {   // buying level i from level i − 1: the armour set if it changed, a sword of the new tier, the shield if it changed
  const a = LEVELS[i - 1], b = LEVELS[i]; let c = 0; const items = [];
  if (a.arm !== b.arm) { c += setPrice(b.arm); items.push(`${ARM_NAMES[b.arm]} zbroj ${setPrice(b.arm)}`); }
  if (a.tier !== b.tier) { const w = weaponId(b.tier, 'sword'); c += getItem(w).price; items.push(`${getItem(w).name} ${getItem(w).price}`); }
  if (SHIELD_OF[a.arm] !== SHIELD_OF[b.arm]) { const s = SHIELD_OF[b.arm]; c += getItem(s).price; items.push(`${getItem(s).name} ${getItem(s).price}`); }
  return { cost: c, items };
}
const FARM = [
  { kind: 'bandit', scens: ['bandit_axe', 'bandit_sax', 'bandit_sword', 'bandit_bearded'], per: 1 },
  ...['sheep', 'goat', 'cow', 'doe', 'stag', 'moose', 'boar'].map(k => ({ kind: k, scens: [k], per: 1 })),
  { kind: 'wolf', scens: ['wolf2'], per: 2 }, { kind: 'bear', scens: ['bear'], per: 1 }, { kind: 'spider', scens: ['spider'], per: 1 }, { kind: 'centipede', scens: ['centipede'], per: 1 },
].filter(f => f.scens.every(s => SCEN_BY[s]));
const OVERHEAD = 20;   // s per kill: walking to the next one, looting
function economy(bestR) {
  const loot = Object.fromEntries(FARM.map(f => { const ids = f.kind === 'bandit' ? f.scens : [CONFIG.enemyKinds[f.kind][0]], L = ids.map(lootOf);
    return [f.kind, { value: mean(L.map(l => l.value)), weight: mean(L.map(l => l.weight)), parts: L[0].parts, count: worldCount(f.kind), respawn: CONFIG.enemies[ids[0]].respawnTime }]; }));
  const levels = LEVELS.map((lv, i) => {
    const farms = FARM.map(f => {
      const rs = f.scens.map(scen => typesOf(lv.tier).flatMap(type => TACTICS.map(tactic => ({ type, tactic, r: bestR({ arm: lv.arm, tier: lv.tier, tactic, food: 'hungry' }, type, scen) }))).reduce((a, b) => !a || score(b.r) > score(a.r) ? b : a, null));
      const win = mean(rs.map(x => x.r.win)), kill = mean(rs.map(x => x.r.kill)), taken = mean(rs.map(x => x.r.dmgMin * x.r.dur / 60));
      const L = loot[f.kind]; if (!(win >= .9) || kill == null) return { kind: f.kind, win, kill, ok: false };
      const heal = taken > 0 ? taken / CONFIG.player.regen + CONFIG.player.regenDelay : 0, cycle = kill + heal + OVERHEAD * f.per;
      const perMin = Math.min(60 / cycle * f.per, L.count * 60 / L.respawn);   // kills a minute: by the fight, by the respawn of every one in the world
      return { kind: f.kind, win, kill, taken, heal, cycle, perMin, value: perMin * L.value, ok: true, type: rs[0].type, tactic: rs[0].tactic, respawnLimited: L.count * 60 / L.respawn < 60 / cycle * f.per };
    });
    const ok = farms.filter(f => f.ok).sort((a, b) => b.value - a.value), best = ok[0];
    const next = i + 1 < LEVELS.length ? levelCost(i + 1) : null;
    return { ...lv, farms, best: best && { kind: best.kind, value: best.value }, next: next && { ...next, minutes: best ? next.cost / best.value : null } };
  });
  // exploits: an enemy that pays far more than the next best at the first level that farms it
  const exploits = [];
  for (const f of FARM) { const i = levels.findIndex(l => l.farms.find(x => x.kind === f.kind)?.ok); if (i < 0) continue;
    const here = levels[i].farms.filter(x => x.ok).sort((a, b) => b.value - a.value), me = here.find(x => x.kind === f.kind), other = here.find(x => x.kind !== f.kind);
    if (other && me.value > 2 * other.value) exploits.push({ kind: f.kind, level: levels[i].label, value: me.value, next: other.kind, nextValue: other.value }); }
  return { loot, levels, exploits, overhead: OVERHEAD, note: 'merchants.csv: Borek prodává jen jídlo; zbraně a zbroj dnes prodává jen testovací obchodník (testMerchant).' };
}

/* ---------- skills ---------- */
const hitsFor = (skill, rate) => Math.log(1 - skill / 100) / Math.log(1 - rate);
function skillProgress(bestR, R) {
  const rate = CONFIG.skills.weaponRate, brate = CONFIG.skills.blockingRate, h25 = hitsFor(25, rate), h50 = hitsFor(50, rate) - h25;
  const CLASS_TYPES = { dagger: ['sax', 'dual'], sword: ['sword', 'greatsword'], axe: ['axe', 'bearded', 'greataxe'], mace: ['club', 'mace', 'warhammer'] };
  const vs = [['bandit', ['bandit_axe', 'bandit_sax', 'bandit_sword', 'bandit_bearded']], ['wolf', ['wolf']], ['doe', ['doe']]];
  const rows = [];
  for (const [cl, types] of Object.entries(CLASS_TYPES)) for (const type of types) {
    const early = type === 'club' ? { arm: 'starter', tier: 'wood' } : { arm: 'leather', tier: 'bronze' }, late = type === 'club' ? { arm: 'leather', tier: 'wood' } : { arm: 'bronze', tier: 'iron' };
    const row = { cl, type };
    for (const [name, scens] of vs) {
      const hits = g => mean(scens.map(scen => { const r = R({ ...g, type, shield: oneHanded(type), tactic: 'stand', food: 'hungry', scen }); return r && r.win >= .5 ? r.hitsWin : null; }));
      const a = hits(early), b = hits(late);
      row[name] = { hits25: a, fights25: a ? h25 / a : null, hits50: b, fights50: b ? h50 / b : null };
    }
    rows.push(row);
  }
  const blocks = mean(['bandit_axe', 'bandit_sax', 'bandit_sword', 'bandit_bearded'].map(scen => R({ arm: 'leather', tier: 'bronze', type: 'sword', shield: true, tactic: 'stand', food: 'hungry', scen })?.blocks));
  return { hits25: h25, hits50: h50, rows, blocking: { perFight: blocks, fights25: blocks ? hitsFor(25, brate) / blocks : null, fights50: blocks ? (hitsFor(50, brate) - hitsFor(25, brate)) / blocks : null } };
}

/* ---------- sensitivity ---------- */
const SENS = [
  ['heldMoveMult', 'heldMoveMult = 1 (no slowing)', { weapons: { '*': { heldMoveMult: '=1' } } }, 'heldMoveMult × 0,85', { weapons: { '*': { heldMoveMult: '*0.85' } } }],
  ['holdLimit', 'holdLimit × 0,5', { weapons: { '*': { holdLimit: '*0.5' } } }, 'holdLimit × 2', { weapons: { '*': { holdLimit: '*2' } } }],
  ['armorPen', 'armorPen × 0,5', { weapons: { '*': { armorPen: '*0.5' } } }, 'armorPen × 1,5', { weapons: { '*': { armorPen: '*1.5' } } }],
  ['toughness', 'zvířata toughness − 1', { enemies: { '@animal': { toughness: '-1' } } }, 'zvířata toughness + 1', { enemies: { '@animal': { toughness: '+1' } } }],
  ['regen', 'zvířata regen × 0,5', { enemies: { '@animal': { regen: '*0.5' } } }, 'zvířata regen × 1,5', { enemies: { '@animal': { regen: '*1.5' } } }],
  ['naturalAR', 'zvířata naturalAR − 2', { enemies: { '@animal': { naturalAR: '-2' } } }, 'zvířata naturalAR + 2', { enemies: { '@animal': { naturalAR: '+2' } } }],
  ['armorK', 'armorK 8', { config: { 'combat.armorK': 8 } }, 'armorK 12', { config: { 'combat.armorK': 12 } }],
  ['player.regen', 'hrdina regen 0,75', { config: { 'player.regen': .75 } }, 'hrdina regen 3', { config: { 'player.regen': 3 } }],
  ['player.maxHealth', 'hrdina 40 HP', { config: { 'player.maxHealth': 40 } }, 'hrdina 60 HP', { config: { 'player.maxHealth': 60 } }],
  ['damageScale', 'bandité damageScale × 0,8', { enemies: { '@human': { damageScale: '*0.8' } } }, 'bandité damageScale × 1,2', { enemies: { '@human': { damageScale: '*1.2' } } }],
  ['baseHit', 'baseHit 0,8', { config: { 'combat.baseHit': .8 } }, 'baseHit 1', { config: { 'combat.baseHit': 1 } }],
  ['recovery', 'recovery × 0,5', { weapons: { '*': { recovery: '*0.5' } } }, 'recovery × 1,5', { weapons: { '*': { recovery: '*1.5' } } }],
  ['blockedDamage', 'blockedDamage × 0,5', { weapons: { '*': { blockedDamage: '*0.5' } } }, 'blockedDamage × 1,5', { weapons: { '*': { blockedDamage: '*1.5' } } }],
  ['natural damage', 'útoky zvířat × 0,8', { weapons: { '@natural': { damageMin: '*0.8', damageMax: '*0.8' } } }, 'útoky zvířat × 1,2', { weapons: { '@natural': { damageMin: '*1.2', damageMax: '*1.2' } } }],
  ['reach', 'dosah zbraní hrdiny × 0,9', { weapons: { '*': { reach: '*0.9' } } }, 'dosah zbraní hrdiny × 1,1', { weapons: { '*': { reach: '*1.1' } } }],
  ['dualWield.damage', 'dual wield 0,65', { config: { 'combat.dualWield.damage': .65 } }, 'dual wield 0,85', { config: { 'combat.dualWield.damage': .85 } }],
];
function compare(base, other) {   // two result maps over the same keys
  let n = 0, changed = 0, up = 0, down = 0; const dWin = [], adWin = [], dKill = [];
  const o = ['red', 'orange', 'green'];
  for (const [k, a] of Object.entries(base)) { const b = other[k]; if (!b) continue; n++;
    dWin.push(b.win - a.win); adWin.push(Math.abs(b.win - a.win)); if (a.win >= .5 && b.win >= .5 && a.kill && b.kill) dKill.push(b.kill / a.kill - 1);
    const ca = o.indexOf(cls(a)), cb = o.indexOf(cls(b)); if (ca !== cb) { changed++; if (cb > ca) up++; else down++; } }
  return { n, changed, changedShare: n ? changed / n : 0, up, down, dWin: mean(dWin), adWin: mean(adWin), dKill: med(dKill) };
}

/* ---------- output: CSV, Markdown ---------- */
const csvNum = v => v == null || v === '' ? '' : typeof v === 'number' ? String(+v.toFixed(4)).replace('.', ',') : String(v);
function toCsv(sets) {
  const head = ['set', 'armor', 'weaponTier', 'weaponType', 'weapon', 'shield', 'tactic', 'mounted', 'food', 'skill', 'scenario', 'n', 'winRate', 'drawRate', 'lossRate', 'duration_s', 'killTime_s', 'killTimeSd_s', 'hpLeftWon', 'hpLeftWonAbs', 'damageTakenPerMin', 'hitsPerFight', 'blocksPerFight', 'dealt', 'class'];
  const lines = [head.join(';')];
  for (const [set, cells] of Object.entries(sets)) for (const [k, r] of Object.entries(cells)) {
    const [arm, tier, t, tac, food, skill, scen] = k.split('|'), type = t.replace('+s', ''), shield = t.endsWith('+s'), tactic = tac.replace('+m', ''), mount = tac.endsWith('+m');
    lines.push([set, arm, tier, type, weaponId(tier, type), shield ? SHIELD_OF[arm] : type === 'dual' ? weaponId(tier, type) : '', tactic, mount ? 1 : 0, food, skill, scen, r.n, r.win, r.draw, r.loss, r.dur, r.kill, r.killSd, r.hpLeft, r.hpLeftAbs, r.dmgMin, r.hits, r.blocks, r.dealt, { green: 'zvládne', orange: 'riskantní', red: 'nezvládne' }[cls(r)]].map(csvNum).join(';'));
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
function markdown(J) {
  const A = J.analyses.data, B = J.analyses.proposal, L = [];
  const tn = t => TYPE_NAMES[t] || t;
  L.push(`# Weapon / armour balance test · ${J.meta.localDate}`, '');
  L.push(`Generated by \`node tools/balance.js\` (results: \`${J.meta.name}.json\`, \`.csv\`; open \`tools/balance.html\` for the interactive matrix). ` +
    `The game's own combat code and the data in \`/data\` as of this run; nothing in \`/data\` was changed.`, '');
  L.push(`**Method.** ${J.meta.cells.data} cells (loadout × enemy scenario), up to **${J.meta.n} fights per cell** (adaptive: a cell stops after 40 fights when it won every fight or none; ${J.meta.fights.data.toLocaleString('en')} fights in total), seed ${J.meta.seed}, ` +
    `time step 1/60 s, a fight is a draw after ${E.MAX_T} s. Hero skill 25 in every skill (weapon classes and Blocking), ${CONFIG.player.maxHealth} HP, regeneration ${CONFIG.player.regen}/s after ${CONFIG.player.regenDelay} s unhurt; fed = ${J.meta.fed.foods.join(' + ')} (+${J.meta.fed.hp} HP). ` +
    `Animals regenerate also in the fight; bandits do not. Mounted = Válečný oř (speed ×${J.meta.mount.speedMult}, reach +${CONFIG.mount.reachBonus}, damage −${J.meta.mount.damageReduction * 100} %). ` +
    `Classes: **zvládne** = win ≥ 80 % and kill < 60 s; **nezvládne** = win < 40 % or kill > 120 s (or never won); **riskantní** otherwise. Runtime ${(J.meta.seconds / 60).toFixed(1)} min on ${J.meta.workers} worker threads.`, '');
  L.push(`Simplified (same as tools/simulate.js): open flat ground, the enemies start 9 units away and all attack at once (livestock and forest game too: they fight back when hit), knockback is instant. ` +
    `"hit&run" = the hero goes in only with a charged (held) swing after a 0.2–1.5 s reaction delay and backs off out of reach until the swing is charged again.`, '');
  if (J.proposal) {
    L.push('## Main imbalances (ranked by severity)', '');
    J.proposal.findings.forEach((f, i) => L.push(`${i + 1}. **${f.title}** (${f.severity}). ${f.text}`));
    L.push('', '## Proposed data changes', '', 'Not applied: these are the values the "proposal" set below was simulated with.', '');
    L.push(table(['File', 'Row', 'Column', 'From', 'To', 'Why'], J.proposal.changes.map(c => [c.file, c.id, c.column, csvNum(c.from), csvNum(c.to), c.why])));
    L.push('', '### Before / after (the whole matrix simulated again with the proposed values)', '');
    const cc = s => { const t = Object.values(s.counts.byArmor).reduce((a, c) => ({ green: a.green + c.green, orange: a.orange + c.orange, red: a.red + c.red }), { green: 0, orange: 0, red: 0 }); return t; };
    const a = cc(A), b = cc(B);
    L.push(table(['', 'zvládne', 'riskantní', 'nezvládne', 'cells that changed class'], [['data', a.green, a.orange, a.red, ''], ['proposal', b.green, b.orange, b.red, `${J.compare.proposal.changed} (${J.compare.proposal.up} better, ${J.compare.proposal.down} worse)`]]));
    L.push('', 'Wildlife gating (share of the weapon types that "zvládne", standing, hungry):', '');
    L.push(table(['Gate', 'Animal', 'Expected', 'Data', 'Proposal', 'Proposal hit&run'], A.gating.map((g, i) => [g.label, SCEN_BY[g.scen].name, g.expect ? 'yes' : 'no', `${P(g.m['stand|hungry'].green)} ${g.pass ? '✓' : '✗'}`, `${P(B.gating[i].m['stand|hungry'].green)} ${B.gating[i].pass ? '✓' : '✗'}`, `${P(B.gating[i].m['hitrun|hungry'].green)}${B.gating[i].bypass ? ' bypass' : ''}`])));
    L.push('', 'Tier steps (median over scenarios and weapon types; kill = faster kill, dmg = less damage taken per minute):', '');
    L.push(table(['Step', 'Data kill', 'Data dmg', 'Proposal kill', 'Proposal dmg'], A.progression.map((s, i) => [s.label, SIGNED(s.killGain), SIGNED(s.dmgGain), SIGNED(B.progression[i].killGain), SIGNED(B.progression[i].dmgGain)])));
    L.push('', 'Food (fed against hungry, standing: Δ win; and the share of the scenarios where a tier step matters in which being fed in the lower tier is as good as the next tier hungry):', '');
    L.push(table(['Armour + tier', 'Data Δ win', 'Proposal Δ win'], A.food.filter(f => f.tactic === 'stand').map(f => { const b2 = B.food.find(x => x.arm === f.arm && x.tier === f.tier && x.tactic === f.tactic); return [`${ARM_NAMES[f.arm]} + ${TIER_NAMES[f.tier]}`, SIGNED(f.dWin), SIGNED(b2.dWin)]; })));
    L.push('', table(['Gear step', 'tactic', 'Data: fed replaces it', 'Proposal: fed replaces it'], A.foodVsGear.map((f, i) => [f.step, f.tactic === 'stand' ? 'na místě' : 'hit&run', `${P(f.replaced)} of ${f.matters}`, `${P(B.foodVsGear[i].replaced)} of ${B.foodVsGear[i].matters}`])));
    L.push('', 'Mounted on Válečný oř against on foot (Δ win):', '');
    L.push(table(['Gear', 'tactic', 'Data', 'Proposal'], A.mounted.map((m, i) => [`${ARM_NAMES[m.arm]} + ${TIER_NAMES[m.tier]}`, m.tactic === 'stand' ? 'na místě' : 'hit&run', SIGNED(m.dWin), SIGNED(B.mounted[i].dWin)])));
    L.push('', 'Weapon types best (or tied) in the contested scenarios of their tier:', '');
    L.push(table(['Tier', ...TYPES.map(tn)], ['bronze', 'iron', 'steel'].flatMap(t => [[`${TIER_NAMES[t]} · data`, ...TYPES.map(x => P(A.dominance[t].best[x]))], [`${TIER_NAMES[t]} · proposal`, ...TYPES.map(x => P(B.dominance[t].best[x]))]])));
    L.push('', 'Hit&run against standing (share of the scenarios where hit&run is clearly better):', '');
    L.push(table(['Weapon', 'Data', 'Proposal'], A.hitrun.filter(h => h.tier === 'iron' || h.tier === 'wood').map((h, i) => { const b2 = B.hitrun.find(x => x.tier === h.tier && x.type === h.type); return [`${TIER_NAMES[h.tier]} ${tn(h.type)}`, `${P(h.better)} better · ${P(h.untouchable)} untouched`, `${P(b2.better)} better · ${P(b2.untouchable)} untouched`]; })));
    L.push('', 'Economy (best farm per gear level, zlaťáky / min, and the minutes to afford the next level):', '');
    L.push(table(['Level', 'Data best farm', 'Data min to next', 'Proposal best farm', 'Proposal min to next'], A.economy.levels.map((l, i) => { const p = B.economy.levels[i];
      return [l.label, l.best ? `${l.best.kind} ${F(l.best.value)}` : '–', l.next ? F(l.next.minutes, 0) : '–', p.best ? `${p.best.kind} ${F(p.best.value)}` : '–', p.next ? F(p.next.minutes, 0) : '–']; })));
    L.push('');
  }
  L.push('## Results by armour set (all loadouts, skill 25)', '');
  L.push(table(['Armour', 'zvládne', 'riskantní', 'nezvládne'], ARMOR_ORDER.map(a => [ARM_NAMES[a], A.counts.byArmor[a].green, A.counts.byArmor[a].orange, A.counts.byArmor[a].red])));
  L.push('', '## 1. Dominance within a tier', '', `A type counts as best in a scenario when its score (win rate, health left, kill speed) is within ${TIE} points of the best; scenarios where every type scores alike are left out ("contested" only).`, '');
  L.push(table(['Tier', 'contested', ...TYPES.map(tn), 'never best', 'best in ≥ 90 %'], ['bronze', 'iron', 'steel'].map(t => { const d = A.dominance[t]; return [TIER_NAMES[t], d.contested, ...TYPES.map(x => P(d.best[x])), d.never.map(tn).join(', ') || '–', d.nearlyAlways.map(tn).join(', ') || '–']; })));
  const dom = Object.values(A.dominance).flatMap(d => d.dominant);
  L.push('', dom.length ? `Best-or-tied in every contested scenario of a group: ${dom.slice(0, 12).map(d => `${tn(d.type)} (${d.group}, ${d.scenarios} sc.)`).join('; ')}${dom.length > 12 ? ` … ${dom.length} groups` : ''}.` : 'No type is best-or-tied in every contested scenario of any group.', '');
  L.push('## 2. Progression (one tier step)', '', 'Median over the scenarios and weapon types (both tactics, hungry). kill = how much faster the kill gets (won ≥ 50 % before and after); dmg = how much less damage per minute is taken. Target: +20–40 %; flagged below 15 % (flat) or above 60 % (excessive).', '');
  L.push(table(['Step', 'kill', 'dmg', 'Δ win', 'cells better / worse', 'flag'], A.progression.map(s => [s.label, SIGNED(s.killGain), SIGNED(s.dmgGain), SIGNED(s.winDelta), `${s.improved} / ${s.worse} of ${s.pairs}`, s.flag || ''])));
  L.push('', 'Analytic damage per second at skill 25 (exact expectation of the formulas: hit chance, block, hit location, armour, armorPen, toughness; no regeneration):', '');
  const AN = J.analytic, show = ['bandit_axe', 'armored_bandit', 'wolf', 'boar', 'bear', 'spider', 'centipede'].filter(id => AN.targets.find(t => t.id === id));
  L.push(table(['Weapon', ...show.map(id => AN.targets.find(t => t.id === id).name)], AN.dps.map(d => [`${getItem(d.weapon).name}${d.type === 'dual' ? ' ×2' : ''}`, ...show.map(id => F(d.dps[id], 2))])));
  L.push('', 'Analytic damage of one enemy hit on each armour set (no shield):', '');
  const atk = Object.keys(AN.armor[0].hit);
  L.push(table(['Armour (AR head/chest/legs)', 'price', ...atk.map(id => CONFIG.enemies[id].name + (CONFIG.enemies[id].natural ? '' : ` (${getItem(CONFIG.enemies[id].loadout.weapon).name})`))], AN.armor.map(a => [`${ARM_NAMES[a.set]} (${a.ar.join('/')})`, a.price, ...atk.map(id => F(a.hit[id], 1))])));
  L.push('', '## 3. Shield, two-handed or two saxes', '', 'Per group (armour, tier, tactic, food) and scenario the best loadout of each category; the share of the scenarios where the category is best (score), keeps the most health, or kills fastest (only where the categories differ).', '');
  const C = A.categories;
  L.push(table(['Category', 'best: all', 'bandits', 'game', 'predators', 'most health left', 'fastest kill', 'mean win', 'median kill'], C.cats.map(c => [c, ...['all', 'bandit', 'game', 'predator'].map(k => P(C.best[k][c] / C.n[k])), P(C.surv.all[c] / C.n.all), P(C.fast.all[c] / C.n.all), P(C.mean[c].win), S(C.mean[c].kill)])));
  L.push('', '## 4. Armour penetration', '', 'How much faster the mace (among one-handed weapons, with the shield) and the warhammer (among two-handed) kill than the median of the others, and how often they are the fastest.', '');
  L.push(table(['Weapon', 'Target', 'armoured', 'faster than the others', 'fastest in'], A.armorPen.map(a => [a.focus === 'mace' ? 'palcát' : 'válečné kladivo', SCEN_BY[a.scen].name, a.armored ? 'yes' : 'no', SIGNED(a.speedup), P(a.fastestShare)])));
  L.push('', '## 5. Hit&run against standing', '', 'Per weapon over every armour set and scenario (hungry): Δ win, Δ expected health left, kill time ratio (hit&run / standing), the share of scenarios where hit&run is clearly better / worse, and where it takes no damage at all.', '');
  L.push(table(['Weapon', 'Δ win', 'Δ health', 'kill ×', 'better', 'worse', 'untouched', 'flag'], A.hitrun.map(h => [`${TIER_NAMES[h.tier]} ${tn(h.type)}`, SIGNED(h.dWin), SIGNED(h.dSurv), F(h.killRatio, 2), P(h.better), P(h.worse), P(h.untouchable), h.flag || ''])));
  L.push('', '## 6. Wildlife gating', '', 'The share of the weapon types of that tier that "zvládne" the animal (best of with / without shield), hungry. The verdict is on the standing fight: expected yes = ≥ 50 % of the types, expected no = ≤ 25 %. Hit&run is shown apart: it keeps reach weapons out of the animal’s reach (in Enemy.js an attacking animal steps in only at walkSpeed × 1.4), so it beats nearly every gate; "bypass" marks a gate that hit&run gets round.', '');
  L.push(table(['Gate', 'Animal', 'Expected', 'stand', 'stand fed', 'hit&run', 'best weapon', 'verdict'], A.gating.map(g => [g.label, SCEN_BY[g.scen].name, g.expect ? 'yes' : 'no', P(g.m['stand|hungry'].green), P(g.m['stand|fed'].green), P(g.m['hitrun|hungry'].green),
    [g.m['stand|hungry'].best, g.m['hitrun|hungry'].best].filter(b => b && b.win > 0).sort((a, b) => b.win - a.win || (a.kill ?? 999) - (b.kill ?? 999)).map(b => `${tn(b.type)} ${P(b.win)} ${S(b.kill)}`)[0] || '–', (g.pass ? '✓' : '✗ MISMATCH') + (g.bypass ? ' · h&r bypass' : '')])));
  L.push('', 'Wolves (share of the weapon types that "zvládne"; stand / hit&run):', '');
  L.push(table(['Gear', '1 wolf', '2 wolves', '3 wolves'], A.wolves.map(w => [`${ARM_NAMES[w.arm]} + ${TIER_NAMES[w.tier]}`, ...['wolf', 'wolf2', 'wolf3'].map(s => `${P(w.m[s].stand)} / ${P(w.m[s].hitrun)}`)])));
  L.push('', '## Mounted (Válečný oř) against on foot', '', 'Iron and steel sets, hungry, every weapon type (best of with / without shield) and scenario.', '');
  L.push(table(['Gear', 'tactic', 'Δ win', 'Δ health', 'better', 'zvládne on foot → mounted', 'untouched on foot → mounted', 'newly zvládne'], A.mounted.map(m => [`${ARM_NAMES[m.arm]} + ${TIER_NAMES[m.tier]}`, TACTIC_NAMES[m.tactic], SIGNED(m.dWin), SIGNED(m.dSurv), P(m.better), `${P(m.greenFoot)} → ${P(m.greenHorse)}`, `${P(m.untouchedFoot)} → ${P(m.untouchedHorse)}`, m.flipped.slice(0, 5).map(f => `${SCEN_BY[f.scen].name} (${f.types})`).join(', ') || '–'])));
  L.push('', '## 7. Food', '', 'Fed against hungry (mean over the scenarios and weapon types), and whether being fed in the lower gear is as good as the next tier hungry (only the scenarios where that tier step matters).', '');
  L.push(table(['Armour + tier', 'tactic', 'Δ win', 'Δ health', 'cells better'], A.food.map(f => [`${ARM_NAMES[f.arm]} + ${TIER_NAMES[f.tier]}`, TACTIC_NAMES[f.tactic], SIGNED(f.dWin), SIGNED(f.dSurv), P(f.improved)])));
  L.push('', table(['Gear step', 'tactic', 'scenarios where the step matters', 'fed lower tier ≥ next tier'], A.foodVsGear.map(f => [f.step, TACTIC_NAMES[f.tactic], f.matters, P(f.replaced)])));
  L.push('', '## 8. Economy', '', `Loot sold at ${CONFIG.trade.sellRatio * 100} % of the price (coins at 1), equipment of bandits at ${CONFIG.loot.equipmentChance * 100} % a piece. A farm cycle = kill time + healing the damage taken (regeneration ${CONFIG.player.regen}/s after ${CONFIG.player.regenDelay} s) + ${OVERHEAD} s walking and looting; limited by the respawn of every one of that kind in the world. The best weapon type and tactic of the level; only enemies it wins ≥ 90 %. ${A.economy.note}`, '');
  L.push(table(['Enemy', 'loot value', 'weight kg', 'in the world', 'respawn s'], Object.entries(A.economy.loot).map(([k, l]) => [k, F(l.value, 1), F(l.weight, 1), l.count, l.respawn])));
  L.push('', table(['Level', ...FARM.map(f => f.kind), 'next level', 'minutes'], A.economy.levels.map(l => [l.label, ...l.farms.map(f => f.ok ? F(f.value, 1) + (f.respawnLimited ? '*' : '') : '–'), l.next ? `${l.next.cost} (${l.next.items.join(', ')})` : '–', l.next ? F(l.next.minutes, 0) : '–'])));
  L.push('', '`*` = limited by the respawn (all of that kind in the world killed faster than they come back).', '');
  if (A.economy.exploits.length) L.push(`Flags: ${A.economy.exploits.map(e => `**${e.kind}** pays ${F(e.value, 1)} / min at "${e.level}", over twice the next best (${e.next} ${F(e.nextValue, 1)})`).join('; ')}.`, '');
  L.push('## 9. Skill progression', '', `Skill = 100 × (1 − (1 − ${CONFIG.skills.weaponRate})^hits): ${F(J.analyses.data.skills.hits25, 0)} landed hits to 25, ${F(J.analyses.data.skills.hits50, 0)} more to 50. Hits per won fight standing, hungry (0 → 25 in kožená + bronz, the club in prošívanice; 25 → 50 in bronzová + železo).`, '');
  L.push(table(['Weapon', 'bandit: fights to 25', 'to 50', 'wolf: to 25', 'to 50', 'doe: to 25', 'to 50'], A.skills.rows.map(r => [tn(r.type), F(r.bandit.fights25, 0), F(r.bandit.fights50, 0), F(r.wolf.fights25, 0), F(r.wolf.fights50, 0), F(r.doe.fights25, 0), F(r.doe.fights50, 0)])));
  L.push('', `Blocking (sword + Dřevěný štít against a bandit): ${F(A.skills.blocking.perFight, 1)} blocks a fight → ${F(A.skills.blocking.fights25, 0)} fights to 25, ${F(A.skills.blocking.fights50, 0)} more to 50.`, '');
  if (J.sens) {
    L.push('## 10. Sensitivity', '', `Each parameter changed alone on a subset (${J.meta.cells.sensBase} cells: kožená + bronz, bronzová + bronz, železná + železo, ocelová + ocel; every type, one-handed with the shield; both tactics; hungry; ${SENS_N} fights per cell), compared with the same subset on the data. Sorted by the cells that changed class.`, '');
    L.push(table(['Change', 'cells changed class', 'better / worse', 'mean |Δ win|', 'median Δ kill'], J.sens.map(s => [s.label, `${s.changed} (${P(s.changedShare)})`, `${s.up} / ${s.down}`, P(s.adWin), SIGNED(s.dKill)])));
    L.push('', 'Skill level (same subset):', '');
    L.push(table(['Skill', 'cells changed class vs 25', 'better / worse', 'mean Δ win', 'median Δ kill'], J.skillCompare.map(s => [s.skill, `${s.changed} (${P(s.changedShare)})`, `${s.up} / ${s.down}`, SIGNED(s.dWin), SIGNED(s.dKill)])));
    L.push('');
  }
  return L.join('\n') + '\n';
}

/* ---------- main ---------- */
async function main() {
  const t0 = Date.now(), date = new Date(), stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const name = `balance_${stamp}${args.name ? '_' + args.name : QUICK ? '_quick' : ''}`;
  const mainCells = cellsOf(MAIN_ROWS), opts = { maxN: N, baseSeed: SEED }, sopts = { maxN: SENS_N, baseSeed: SEED };
  console.error(`Balance test: ${mainCells.length} cells × up to ${N} fights, ${WORKERS} workers${PROPOSAL ? ', with the proposal' : ''}${EXTRA ? ', with the sensitivity runs' : ''}`);
  // the proposal's values: resolve and check them (from = the data now)
  let proposalOv = null, proposalChanges = null;
  if (PROPOSAL) {
    proposalOv = {}; proposalChanges = [];
    const FILE = { weapons: 'weapons.csv', armor: 'armor.csv', enemies: 'enemies.csv', foods: 'foods.csv', mounts: 'mounts.csv', config: 'config.json' };
    for (const c of PROPOSAL.changes) { if (c.table === 'config') (proposalOv.config ||= {})[c.id] = c.to; else ((proposalOv[c.table] ||= {})[c.id] ||= {})[c.column] = c.to; }
    const applied = E.applyOverrides(proposalOv); E.resetData();
    for (const c of PROPOSAL.changes) { const a = applied.find(x => x.table === c.table && x.id === c.id && (c.table === 'config' || x.column === c.column));
      proposalChanges.push({ ...c, file: FILE[c.table], from: a.from, to: a.to }); }
  }
  const pool = await makePool(WORKERS), sets = {}, seconds = {};
  try {
    const run = async (label, cells, ov, o) => { const r = await runSet(pool, label, cells, ov, o); seconds[label] = r.seconds; return r.cells; };
    if (REUSE) { sets.data = REUSE.sets.data; console.error(`  data: reused from ${args.reuse}`); } else sets.data = await run('data', mainCells, {}, opts);
    if (PROPOSAL) sets.proposal = await run('proposal', mainCells, proposalOv, opts);
    const reuseExtra = EXTRA && REUSE?.sens && REUSE.meta.sensN === SENS_N;
    if (reuseExtra) { for (const k of ['skill0', 'skill50', 'sensBase']) sets[k] = REUSE.sets[k]; console.error('  sensitivity: reused'); }
    if (EXTRA && !reuseExtra) {
      sets.skill0 = await run('skill 0', cellsOf(subRows(0)), {}, sopts);
      sets.skill50 = await run('skill 50', cellsOf(subRows(50)), {}, sopts);
      sets.sensBase = await run('sensitivity: data', cellsOf(subRows(25)), {}, sopts);
      for (const [id, la, oa, lb, ob] of SENS) { sets['sens:' + la] = await run(la, cellsOf(subRows(25)), oa, sopts); sets['sens:' + lb] = await run(lb, cellsOf(subRows(25)), ob, sopts); }
    }
  } finally { await pool.close(); }
  E.resetData();
  if (REUSE) { seconds.data = REUSE.meta.setSeconds?.data; }
  const fights = Object.fromEntries(Object.entries(sets).map(([k, c]) => [k, Object.values(c).reduce((s, r) => s + r.n, 0)]));
  const J = {
    meta: { name, date: date.toISOString(), localDate: date.toLocaleString('cs-CZ'), n: N, sensN: SENS_N, seed: SEED, dt: E.DT, maxT: E.MAX_T, workers: WORKERS, seconds: (Date.now() - t0) / 1000, setSeconds: seconds,
      cells: Object.fromEntries(Object.entries(sets).map(([k, c]) => [k, Object.keys(c).length])), fights, fed: E.fedBonus(), mount: CONFIG.mounts.find(m => m.id === 'warhorse'), node: process.version, quick: QUICK },
    scenarios: SCEN.map(s => ({ id: s.id, name: s.name, group: s.group })),
    names: { armor: ARM_NAMES, tier: TIER_NAMES, type: TYPE_NAMES, tactic: TACTIC_NAMES, weapons: Object.fromEntries(DATA.tables.weapons.filter(w => !w.natural).map(w => [w.id, w.name])), shield: Object.fromEntries(Object.entries(SHIELD_OF).map(([a, s]) => [a, getItem(s).name])) },
    rows: MAIN_ROWS.map(r => ({ key: rowKey(r), ...r, name: loadoutName(r) })),
    analytic: analytic(),
    analyses: { data: analyse(sets.data) },
    sets: { data: sets.data },
  };
  if (PROPOSAL) {
    E.applyOverrides(proposalOv); J.analyticProposal = analytic(); J.analyses.proposal = analyse(sets.proposal); E.resetData();
    J.sets.proposal = sets.proposal; J.proposal = { findings: PROPOSAL.findings || [], changes: proposalChanges }; J.compare = { proposal: compare(sets.data, sets.proposal) };
  }
  if (EXTRA && REUSE?.sens && REUSE.meta.sensN === SENS_N) { J.sens = REUSE.sens; J.skillCompare = REUSE.skillCompare; for (const k of ['skill0', 'skill50', 'sensBase']) J.sets[k] = sets[k]; J.meta.cells = { ...REUSE.meta.cells, ...J.meta.cells }; }
  else if (EXTRA) {
    J.sens = SENS.flatMap(([id, la, , lb]) => [{ param: id, label: la, ...compare(sets.sensBase, sets['sens:' + la]) }, { param: id, label: lb, ...compare(sets.sensBase, sets['sens:' + lb]) }]).sort((a, b) => b.changed - a.changed);
    const sub25 = Object.fromEntries(Object.entries(sets.sensBase));
    J.skillCompare = [0, 50].map(s => { const other = Object.fromEntries(Object.entries(sets['skill' + s]).map(([k, r]) => [k.replace(`|${s}|`, '|25|'), r])); return { skill: s, ...compare(sub25, other) }; });
    J.sets.skill0 = sets.skill0; J.sets.skill50 = sets.skill50; J.sets.sensBase = sets.sensBase;
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(J));
  fs.writeFileSync(path.join(OUT, name + '.csv'), toCsv(Object.fromEntries(['data', 'proposal', 'skill0', 'skill50'].filter(k => J.sets[k]).map(k => [k, J.sets[k]]))));
  fs.writeFileSync(path.join(OUT, name + '.md'), markdown(J));
  console.error(`Done in ${(J.meta.seconds / 60).toFixed(1)} min: tools/results/${name}.json, .csv, .md`);
}
await main();
