// Item data: every item the game knows, with Czech display names. Pure data plus small lookups; no three.js here.
// The 3D models (worn on the character and rendered into icons) live in items/models.js, keyed by `model`.

/* =====================================================================
   ITEM
   { id, name, type: 'weapon' | 'shield' | 'armor' | 'misc', slot: 'weapon' | 'shield' | 'head' | 'chest' | 'legs' | null,
     weight (kg, per piece), stackable, model, stats }
   - weapon stats: weaponClass ('dagger' | 'sword' | 'axe', the skill it trains and uses), damage [min, max], swingTime (s),
     reach (units, centre to the target's edge), windup (share of swingTime), accuracy (added to the hit chance),
     knockback (units), shake (camera trauma when the hero is involved)
   - shield stats: baseBlock (chance), skillBonus (chance added at Blocking 100); a shield has no AR
   - armour stats: ar (armour rating of its location)
   An item in the pack or worn is an instance { id, n } (n = count, 1 for non-stackables).
   ===================================================================== */
export const SLOTS = ['head', 'chest', 'legs', 'weapon', 'shield'];
export const SLOT_NAMES = { head: 'Hlava', chest: 'Hruď', legs: 'Nohy', weapon: 'Zbraň', shield: 'Štít' };
export const CLASS_NAMES = { dagger: 'dýka', sword: 'meč', axe: 'sekera' };

export const ITEMS = {
  // ---------- weapons (numbers continue the swing-timer balance: dagger fast and light, axes slow and heavy) ----------
  sax: { name: 'Sax', type: 'weapon', slot: 'weapon', weight: .8, model: 'dagger',
         stats: { weaponClass: 'dagger', damage: [3, 6], swingTime: 1.2, reach: 1.4, windup: .3, accuracy: .05, knockback: .2, shake: 0 } },
  sword: { name: 'Meč', type: 'weapon', slot: 'weapon', weight: 1.5, model: 'sword',
           stats: { weaponClass: 'sword', damage: [6, 11], swingTime: 1.8, reach: 1.8, windup: .3, accuracy: 0, knockback: .35, shake: .15 } },
  axe: { name: 'Sekera', type: 'weapon', slot: 'weapon', weight: 1.8, model: 'axe',
         stats: { weaponClass: 'axe', damage: [10, 18], swingTime: 2.6, reach: 2.0, windup: .3, accuracy: -.05, knockback: .6, shake: .45 } },
  bearded_axe: { name: 'Bradatice', type: 'weapon', slot: 'weapon', weight: 2.5, model: 'beardedAxe',
                 stats: { weaponClass: 'axe', damage: [13, 22], swingTime: 3.0, reach: 2.1, windup: .32, accuracy: -.08, knockback: .75, shake: .55 } },
  // ---------- shield ----------
  round_shield: { name: 'Kulatý štít', type: 'shield', slot: 'shield', weight: 4, model: 'roundShield', stats: { baseBlock: .10, skillBonus: .25 } },
  // ---------- armour ----------
  leather_cap: { name: 'Kožená čepice', type: 'armor', slot: 'head', weight: .5, model: 'leatherCap', stats: { ar: 2 } },
  spangenhelm: { name: 'Špangenhelm', type: 'armor', slot: 'head', weight: 2, model: 'spangenhelm', stats: { ar: 6 } },
  gambeson: { name: 'Prošívanice', type: 'armor', slot: 'chest', weight: 3, model: 'gambeson', stats: { ar: 5 } },
  leather_armor: { name: 'Kožená zbroj', type: 'armor', slot: 'chest', weight: 5, model: 'leatherArmor', stats: { ar: 7 } },
  mail_shirt: { name: 'Kroužková košile', type: 'armor', slot: 'chest', weight: 10, model: 'mailShirt', stats: { ar: 12 } },
  leg_wraps: { name: 'Ovinky', type: 'armor', slot: 'legs', weight: 1, model: 'legWraps', stats: { ar: 2 } },
  leather_greaves: { name: 'Kožené chrániče', type: 'armor', slot: 'legs', weight: 3, model: 'leatherGreaves', stats: { ar: 4 } },
  // ---------- misc (stackable) ----------
  coins: { name: 'Stříbrné mince', type: 'misc', slot: null, weight: .01, stackable: true, model: 'coins', stats: {} },
  bread: { name: 'Chléb', type: 'misc', slot: null, weight: .3, stackable: true, model: 'bread', stats: {} },
};
for (const [id, it] of Object.entries(ITEMS)) { it.id = id; it.stackable = !!it.stackable; }

export const getItem = id => (id && ITEMS[id]) || null;
export const makeItem = (id, n = 1) => ITEMS[id] ? { id, n: ITEMS[id].stackable ? n : 1 } : null;
export const itemWeight = inst => inst ? (ITEMS[inst.id]?.weight ?? 0) * (inst.n || 1) : 0;
export const isEquippable = inst => !!getItem(inst?.id)?.slot;
export const weaponClassOf = id => getItem(id)?.stats.weaponClass ?? null;
export const armorRating = inst => getItem(inst?.id)?.stats.ar ?? 0;

// Equipment record { head, chest, legs, weapon, shield } of item instances from a { slot: id } loadout.
export function makeEquipment(loadout = {}) {
  const eq = {}; for (const s of SLOTS) eq[s] = loadout[s] ? makeItem(loadout[s]) : null;
  return eq;
}
