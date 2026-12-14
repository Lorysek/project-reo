// Item data: every item the game knows, with Czech display names, built from the tables in /data. Small lookups; no three.js here.
import { DATA } from '../data/gameData.js';
// The 3D models (worn on the character and rendered into icons) live in items/models.js, keyed by `model`.

/* =====================================================================
   ITEM
   { id, name, type: 'weapon' | 'shield' | 'armor' | 'food' | 'misc', slot: 'weapon' | 'shield' | 'head' | 'chest' | 'legs' | null,
     weight (kg, per piece), price (base value in zlaťáky), stackable, model, stats, forms? (Czech count forms [1, 2–4, 5+], e.g. the currency) }
   - weapon stats: weaponClass ('dagger' | 'sword' | 'axe', the skill it trains and uses), damage [min, max], swingTime (s),
     reach (units, centre to the target's edge),
     knockback (units), shake (camera trauma when the hero is involved)
   - shield stats: baseBlock (chance), skillBonus (chance added at Blocking 100); a shield has no AR
   - armour stats: ar (armour rating of its location)
   - food stats: food { category (CONFIG.food.categories: one active food per category), hpBonus (max health while active),
     duration (s of game time), regenBonus? (health / s) }; gender 'm' | 'f' | 'n' and nameAcc (the accusative, when it differs) for Czech messages; eaten with a
     double-click in the pack (items/food.js)
   An item in the pack or worn is an instance { id, n } (n = count, 1 for non-stackables).
   ===================================================================== */
export const SLOTS = ['head', 'chest', 'legs', 'weapon', 'shield'];
export const SLOT_NAMES = { head: 'Hlava', chest: 'Hruď', legs: 'Nohy', weapon: 'Zbraň', shield: 'Štít' };
export const CLASS_NAMES = { dagger: 'dýka', sword: 'meč', axe: 'sekera' };

// Built from the data tables (data/weapons.csv, armor.csv, foods.csv, items.csv; read by data/load.js), in that order.
export const ITEMS = {};
for (const r of DATA.tables.weapons) ITEMS[r.id] = { name: r.name, type: 'weapon', slot: 'weapon', weight: r.weight, price: r.price, model: r.model,
  stats: { weaponClass: r.weaponClass, damage: [r.damageMin, r.damageMax], swingTime: r.swingTime, reach: r.reach, knockback: r.knockback, shake: r.shake,
    heldMoveMult: r.heldMoveMult, holdLimit: r.holdLimit, recovery: r.recovery, armorPen: r.armorPen, blockedDamage: r.blockedDamage, parryBonus: r.parryBonus } };
for (const r of DATA.tables.armor) ITEMS[r.id] = r.slot === 'shield'
  ? { name: r.name, type: 'shield', slot: 'shield', weight: r.weight, price: r.price, model: r.model, stats: { baseBlock: r.baseBlock, skillBonus: r.skillBonus } }
  : { name: r.name, type: 'armor', slot: r.slot, weight: r.weight, price: r.price, model: r.model, stats: { ar: r.AR } };
for (const r of DATA.tables.foods) ITEMS[r.id] = { name: r.name, type: 'food', slot: null, weight: r.weight, price: r.price, stackable: true, model: r.model,
  gender: r.gender, ...(r.nameAcc ? { nameAcc: r.nameAcc } : {}),
  stats: { food: { category: r.category, hpBonus: r.hpBonus, duration: r.duration, regenBonus: r.regenBonus } } };
for (const r of DATA.tables.items) ITEMS[r.id] = { name: r.name, ...(r.forms ? { forms: r.forms.split('|').map(f => f.trim()) } : {}), type: r.type, slot: null,
  weight: r.weight, price: r.price, stackable: r.stackable, model: r.model, stats: {} };
for (const [id, it] of Object.entries(ITEMS)) { it.id = id; it.stackable = !!it.stackable; }

export const CURRENCY = 'zlatak';   // the money item (prices, starting money, enemy loot)

export const getItem = id => (id && ITEMS[id]) || null;
export const makeItem = (id, n = 1) => ITEMS[id] ? { id, n: ITEMS[id].stackable ? n : 1 } : null;
export const itemWeight = inst => inst ? (ITEMS[inst.id]?.weight ?? 0) * (inst.n || 1) : 0;
export const isEquippable = inst => !!getItem(inst?.id)?.slot;
export const weaponClassOf = id => getItem(id)?.stats.weaponClass ?? null;
export const armorRating = inst => getItem(inst?.id)?.stats.ar ?? 0;
export const foodOf = id => getItem(id)?.stats.food ?? null;
// "5 zlaťáků": a count with the Czech form of the item's name (1 / 2–4 / 5+ and 0), the name itself without forms
export function countName(id, n) {
  const f = getItem(id)?.forms, k = Math.abs(n); if (!f) return `${n} × ${getItem(id)?.name ?? id}`;
  return `${n} ${k === 1 ? f[0] : k >= 2 && k <= 4 ? f[1] : f[2]}`;
}

// Equipment record { head, chest, legs, weapon, shield } of item instances from a { slot: id } loadout.
export function makeEquipment(loadout = {}) {
  const eq = {}; for (const s of SLOTS) eq[s] = loadout[s] ? makeItem(loadout[s]) : null;
  return eq;
}
