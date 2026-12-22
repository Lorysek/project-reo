// What the data files in /data must hold: the columns of every CSV table and the shape of data/config.json.
// Pure data, used by data/load.js (validation), tables.html (column help) and documented in data/README.md.
//
// A column: { name, type, req?, def?, min?, max?, values?, ref?, percent?, desc }
//   type 'id' (letters a–z, digits, _; unique in the table) | 'text' | 'num' | 'int' | 'bool' (1/0, ano/ne, yes/no,
//   true/false) | 'enum' (one of `values`) | 'ref' (an id from another table, `ref`: 'item' | 'weapon' | 'head' | 'chest' |
//   'legs' | 'shield' | 'loot' | 'category')
//   req: an empty cell is an error (req may be a function of the row); def: the value of an empty cell
//   percent: "35 %" is accepted (= 0.35)
// A column named "note" is allowed in every table and ignored by the game.

export const WEAPON_CLASSES = ['dagger', 'sword', 'axe', 'mace'];
// materials of weapons, armour and shields (the colour of their metal or wooden parts on the models: src/config.js
// colors.materials); the usual tier: cloth 0, wood 0–1, leather 1, bronze 2, iron 3, steel 4 (the tier is its own column)
export const MATERIALS = ['cloth', 'wood', 'leather', 'bronze', 'iron', 'steel'];
export const ARMOR_SLOTS = ['head', 'chest', 'legs', 'shield'];
// enemy AI (enemies.csv behavior): aggressive = attacks the hero within aggroRange; defensive = never starts a fight, fights
// back when hit (until the hero is beyond loseRange); pack = aggressive, and its whole spawn group joins when one aggros
export const BEHAVIORS = ['aggressive', 'defensive', 'pack'];
// spawners.json habitat: where in the search square the spawn point goes (entities/spawners.js); default edge
export const HABITATS = ['edge', 'meadow', 'forest', 'deepForest', 'upland', 'rocks', 'ravine'];
export const GENDERS = ['m', 'f', 'n'];
export const MISC_TYPES = ['misc', 'trophy'];   // items.csv types (trophy: hunting trophies from dangerous animals)
export const NPC_ROLES = ['merchant', 'elder'];
export const DIALOGUE_ACTIONS = ['acceptQuest', 'turnInQuest', 'close'];
export const QUEST_STATES = ['available', 'active', 'readyToTurnIn', 'completed'];
// the test merchant's shop sections (data/config.json testShop.sections): item types and slots a section can match, sort keys
export const ITEM_TYPES = ['weapon', 'shield', 'armor', 'food', ...MISC_TYPES];
export const ITEM_SLOTS = ['weapon', 'shield', 'head', 'chest', 'legs'];
export const SHOP_SORTS = ['weaponClass', 'damage', 'ar', 'block', 'foodCategory', 'hpBonus', 'price', 'weight', 'name'];
// the generated riding-animal models (data/mounts.csv model; src/mount/model.js MOUNT_LOOKS)
export const MOUNT_MODELS = ['donkey', 'gelding', 'warhorse'];

const id = { name: 'id', type: 'id', req: true, desc: 'unique id used by the code, saves and other tables (a–z, 0–9, _)' };
const name = { name: 'name', type: 'text', req: true, desc: 'Czech display name' };
const weight = { name: 'weight', type: 'num', req: true, min: 0, desc: 'kg per piece' };
const price = { name: 'price', type: 'int', def: 0, min: 0, desc: 'base value in zlaťáky (a merchant row without a price sells for this)' };
const model = { name: 'model', type: 'text', req: true, desc: 'generated 3D model / icon key (src/items/models.js)' };
const material = { name: 'material', type: 'enum', values: MATERIALS, def: null, desc: 'what it is made of: the colour of its metal (or wooden) parts on the models; empty = the model’s own colours' };
const tier = { name: 'tier', type: 'int', def: 0, min: 0, max: 9, desc: 'material tier: cloth 0, leather 1, bronze 2, iron 3, steel 4 (the tables viewer groups and filters by it)' };

export const TABLES = {
  weapons: { file: 'weapons.csv', title: 'Weapons', desc: 'Weapons: one row per weapon item.', columns: [
    id, name,
    { name: 'weaponClass', type: 'enum', values: WEAPON_CLASSES, def: null, desc: 'the skill it trains and uses (a two-handed weapon uses the skill of its class); empty for natural attacks' },
    material, tier,
    { name: 'hands', type: 'int', def: 1, min: 1, max: 2, desc: '1 = one-handed; 2 = two-handed: no shield and no off-hand weapon with it' },
    { name: 'dualWield', type: 'bool', def: false, desc: '1 = it can also go into the left hand (the off-hand slot) while the right hand holds a dualWield weapon too' },
    { name: 'damageMin', type: 'num', req: true, min: 0, desc: 'lowest raw damage of a hit' },
    { name: 'damageMax', type: 'num', req: true, min: 0, desc: 'highest raw damage of a hit (≥ damageMin)' },
    { name: 'swingTime', type: 'num', req: true, min: .1, desc: 's between swings (the swing timer)' },
    { name: 'reach', type: 'num', req: true, min: .1, desc: 'units from the attacker’s centre to the target’s edge' },
    weight, price,
    { name: 'knockback', type: 'num', def: 0, min: 0, desc: 'units the target is pushed back by a hit' },
    { name: 'shake', type: 'num', def: 0, min: 0, max: 1, desc: 'camera shake (trauma) when the hero is involved' },
    { ...model, req: false, def: '', desc: 'generated 3D model / icon key (src/items/models.js); empty for natural attacks' },
    { name: 'heldMoveMult', type: 'num', def: 1, min: .1, max: 1, desc: 'movement speed × this while a charged swing is held in the fight stance (1 = no slowdown)' },
    { name: 'holdLimit', type: 'num', def: 0, min: 0, desc: 's a charged swing can be held (0 = unlimited); then the weapon is lowered and the charge drops (config.json combat.holdDropCharge)' },
    { name: 'recovery', type: 'num', def: 0, min: 0, desc: 's after a strike with slower movement (config.json combat.recoverySlow) and no blocking' },
    { name: 'armorPen', type: 'num', def: 0, min: 0, max: 1, percent: true, desc: 'share of the target’s AR ignored (0–1)' },
    { name: 'blockedDamage', type: 'num', def: 0, min: 0, max: 1, percent: true, desc: 'share of the damage that still goes through a blocked hit (0–1)' },
    { name: 'parryBonus', type: 'num', def: 0, min: 0, max: 1, percent: true, desc: 'block chance added while wielding it, also without a shield (0–1)' },
    { name: 'natural', type: 'bool', def: false, desc: '1 = an animal’s natural attack (bite, horns, claws …): only enemies.csv weapon may name it; never an item (no shop, loot or pack)' },
  ], check: (r, bad) => {
    if (!r.natural && !r.weaponClass) bad('weaponClass', 'is empty (only a natural attack has no class)');
    if (!r.natural && !r.model) bad('model', 'is empty (only a natural attack has no model)');
    if (r.natural && (r.hands === 2 || r.dualWield)) bad('natural', 'a natural attack is neither two-handed nor dual-wielded');
    if (r.damageMax < r.damageMin) bad('damageMax', 'is smaller than damageMin');
    if (r.dualWield && r.hands === 2) bad('dualWield', 'a two-handed weapon (hands 2) cannot be dual-wielded');
  } },

  armor: { file: 'armor.csv', title: 'Armour & shields', desc: 'Armour pieces and shields.', columns: [
    id, name,
    { name: 'slot', type: 'enum', values: ARMOR_SLOTS, req: true, desc: 'where it is worn' },
    material, tier,
    { name: 'AR', type: 'num', min: 0, req: r => r.slot !== 'shield', def: r => r.slot === 'shield' ? 0 : undefined,
      desc: 'armour rating of its body location (empty for shields)' },
    weight, price,
    { name: 'baseBlock', type: 'num', min: 0, max: 1, percent: true, req: r => r.slot === 'shield', def: r => r.slot === 'shield' ? undefined : 0,
      desc: 'shields only: block chance at Blocking 0 (0–1)' },
    { name: 'skillBonus', type: 'num', min: 0, max: 1, percent: true, req: r => r.slot === 'shield', def: r => r.slot === 'shield' ? undefined : 0,
      desc: 'shields only: block chance added at Blocking 100 (0–1)' },
    { name: 'breakResist', type: 'num', min: 0, max: 1, percent: true, def: 0,
      desc: 'shields only: share of the attacker’s blockedDamage the shield still stops (0–1): damage through a block = blockedDamage × (1 − breakResist)' },
    model,
  ], check: (r, bad) => { if (r.slot !== 'shield' && r.breakResist) bad('breakResist', 'only shields have a breakResist (leave it empty)'); } },

  foods: { file: 'foods.csv', title: 'Food', desc: 'Food: stackable, eaten with a double-click in the pack.', columns: [
    id, name,
    { name: 'category', type: 'ref', ref: 'category', req: true, desc: 'food category (config.json food.categories): one active food per category' },
    { name: 'hpBonus', type: 'num', req: true, min: 0, desc: 'max health while active' },
    { name: 'duration', type: 'num', req: true, min: 1, desc: 'effect length in s of game time (600 = 10 min)' },
    { name: 'regenBonus', type: 'num', def: 0, min: 0, desc: 'health / s added to the regeneration' },
    weight, price, model,
    { name: 'gender', type: 'enum', values: GENDERS, def: 'm', desc: 'Czech grammatical gender for messages' },
    { name: 'nameAcc', type: 'text', def: '', desc: 'Czech accusative of the name, when it differs (Klobásu)' },
  ] },

  items: { file: 'items.csv', title: 'Other items', desc: 'Every other item.', columns: [
    id, name,
    { name: 'type', type: 'enum', values: MISC_TYPES, def: 'misc', desc: 'item type' },
    weight,
    { name: 'stackable', type: 'bool', def: false, desc: 'pieces share one pack cell (1 / 0)' },
    price, model,
    { name: 'forms', type: 'text', def: '', desc: 'Czech count forms 1 | 2–4 | 5+, e.g. zlaťák|zlaťáky|zlaťáků' },
  ], check: (r, bad) => { if (r.forms && r.forms.split('|').length !== 3) bad('forms', 'needs three forms separated by |'); } },

  enemies: { file: 'enemies.csv', title: 'Enemies', desc: 'Enemies: one row per variant; rows of one kind form a group.', columns: [
    id,
    { name: 'kind', type: 'id', req: true, unique: false, desc: 'group: spawners.json type and quest kill targets name it' },
    name,
    { name: 'health', type: 'num', req: true, min: 1, desc: 'max health' },
    { name: 'weapon', type: 'ref', ref: 'weapon', def: '', desc: 'weapon id (empty = fists)' },
    { name: 'head', type: 'ref', ref: 'head', def: '', desc: 'head armour id' },
    { name: 'chest', type: 'ref', ref: 'chest', def: '', desc: 'chest armour id' },
    { name: 'legs', type: 'ref', ref: 'legs', def: '', desc: 'leg armour id' },
    { name: 'shield', type: 'ref', ref: 'shield', def: '', desc: 'shield id' },
    { name: 'skill', type: 'num', req: true, min: 0, max: 100, desc: 'weapon skill 0–100 (every weapon class)' },
    { name: 'blocking', type: 'num', def: 0, min: 0, max: 100, desc: 'Blocking skill 0–100 (with a shield)' },
    { name: 'damageScale', type: 'num', def: 1, min: 0, desc: 'its damage × this' },
    { name: 'walkSpeed', type: 'num', req: true, min: .1, desc: 'units / s on patrol' },
    { name: 'runSpeed', type: 'num', def: null, min: .1, desc: 'units / s in a chase (or give runSpeedMult instead)' },
    { name: 'aggroRange', type: 'num', req: true, min: 0, desc: 'units: it attacks the hero this close' },
    { name: 'loseRange', type: 'num', req: true, min: 0, desc: 'units: it gives up a chase beyond this' },
    { name: 'regen', type: 'num', def: 0, min: 0, desc: 'health / s out of combat' },
    { name: 'regenDelay', type: 'num', def: 0, min: 0, desc: 's after a hit before it regenerates' },
    { name: 'respawnTime', type: 'num', req: true, min: 0, desc: 's of game time after death before it comes back' },
    { name: 'behavior', type: 'enum', values: BEHAVIORS, def: 'aggressive', desc: 'AI: aggressive = attacks the hero within aggroRange; defensive = only fights back when hit; pack = aggressive, and its spawn group joins in' },
    { name: 'lootTable', type: 'ref', ref: 'loot', def: '', desc: 'loot.csv table it drops (empty = nothing but worn gear)' },
    { name: 'look', type: 'text', req: true, desc: 'appearance key: a person (CONFIG.enemyLooks) or an animal (CONFIG.animalLooks, src/config.js)' },
    { name: 'naturalAR', type: 'num', def: 0, min: 0, desc: 'natural armour (hide, fur, chitin): AR added at every hit location' },
    { name: 'toughness', type: 'num', def: 0, min: 0, desc: 'flat damage taken off every hit after the armour (a hit still does at least 1)' },
    { name: 'size', type: 'num', def: 1, min: .1, desc: 'model scale (1 = the animal’s usual size)' },
    { name: 'runSpeedMult', type: 'num', def: null, min: .1, desc: 'run speed × the hero’s on-foot run speed (config.json hero.speed); replaces runSpeed' },
  ], check: (r, bad) => {
    if (r.runSpeed == null && r.runSpeedMult == null) bad('runSpeed', 'is empty: give runSpeed or runSpeedMult');
  } },

  loot: { file: 'loot.csv', title: 'Loot', desc: 'Loot tables: every row is rolled on its own.', key: 'lootTableId', columns: [
    { name: 'lootTableId', type: 'id', req: true, unique: false, desc: 'loot table id (enemies.csv lootTable)' },
    { name: 'itemId', type: 'ref', ref: 'item', req: true, desc: 'item id' },
    { name: 'chance', type: 'num', req: true, min: 0, max: 1, percent: true, desc: 'drop chance 0–1 (or "35 %")' },
    { name: 'minCount', type: 'int', req: true, min: 0, desc: 'fewest pieces' },
    { name: 'maxCount', type: 'int', req: true, min: 0, desc: 'most pieces (≥ minCount)' },
  ], check: (r, bad) => { if (r.maxCount < r.minCount) bad('maxCount', 'is smaller than minCount'); } },

  merchants: { file: 'merchants.csv', title: 'Merchants', desc: 'Merchant goods, one row per item and merchant.', key: 'merchantId', columns: [
    { name: 'merchantId', type: 'id', req: true, unique: false, desc: 'shop id (npcs.json shop)' },
    { name: 'itemId', type: 'ref', ref: 'item', req: true, desc: 'item id' },
    { name: 'price', type: 'int', def: null, min: 0, desc: 'zlaťáky per piece (empty = the item’s price)' },
    { name: 'stock', type: 'int', def: null, min: 0, desc: 'pieces for sale per session (empty = unlimited)' },
  ] },

  mounts: { file: 'mounts.csv', title: 'Mounts', desc: 'Riding animals: one row per animal in the world (all stand tied at the hitching post in Radim at the start).', columns: [
    id, name,
    { name: 'speedMult', type: 'num', req: true, min: .1, max: 5, desc: 'riding speed × the hero’s on-foot running speed (config.json hero.speed); the load and wading slowdowns still apply' },
    { name: 'damageReduction', type: 'num', def: 0, min: 0, max: .9, percent: true, desc: 'share of the damage the rider takes that the mount stops, after armour: damage × (1 − damageReduction)' },
    { name: 'model', type: 'enum', values: MOUNT_MODELS, req: true, desc: 'generated animal model (src/mount/model.js): donkey, gelding, warhorse' },
    { name: 'scale', type: 'num', def: 1, min: .5, max: 1.6, desc: 'size of the model (1 = a riding horse, 1.55 at the withers); stride and speed of the animation scale with it' },
    { name: 'clearance', type: 'num', req: true, min: .5, max: 3, desc: 'units: the narrowest passage it fits through; its path finding inflates obstacles by half of it (gates, the bridge and the ford stay passable)' },
  ] },
};
export const TABLE_ORDER = ['weapons', 'armor', 'enemies', 'foods', 'items', 'loot', 'merchants', 'mounts'];
// npcs.json, spawners.json anchor: the named points of a work camp (site prefabs lumbercamp, charcoal; src/sites/camp.js ANCHORS)
export const SITE_ANCHORS = ['npc', 'npc2', 'questItem', 'campfire', 'entrance'];

export const JSON_FILES = ['config', 'quests', 'dialogues', 'spawners', 'settlements', 'npcs'];

/* ---------- data/config.json ----------
   Type strings: 'num' | 'num>0' | 'num>=0' | 'int>0' | 'int>=0' | '0..1' | 'text' | 'bool' | 'item?' (an item id or null)
   | 'range' ([min, max]) | 'any'; an object is checked key by key, keys starting with "_" are comments. */
const N = 'num>=0', P = 'num>0';
export const CONFIG_SHAPE = {
  player: { maxHealth: P, regen: N, regenDelay: N, startCoins: 'int>=0', inventory: 'startItems',
            equipment: { head: 'item?', chest: 'item?', legs: 'item?', weapon: 'item?', shield: 'item?' } },
  hero: { speed: P },
  combat: { baseHit: '0..1', fullHitSkill: P, damagePerSkill: N, hitLocations: 'hitLocations', headDamage: P, armorK: P,
            rechargeRange: P, stanceTime: N, moveSlow: '0..1', freeSwingArc: P, knockbackTime: P, separation: N,
            holdDropCharge: '0..1', recoverySlow: '0..1', maxBlock: '0..1', dualWield: { interval: P, damage: N },
            unarmed: { id: 'any', name: 'text', model: 'text', weaponClass: 'any', swingTime: P, reach: P, damage: 'range', knockback: N, shake: N } },
  enemy: { radius: P, idleTime: 'range', repathInterval: P },
  animal: { idleTime: 'range' },
  skills: { weaponRate: '0..1', blockingRate: '0..1', dummyCap: N, messageTime: N, names: { dagger: 'text', sword: 'text', axe: 'text', mace: 'text', blocking: 'text' } },
  inventory: { cols: 'int>0', rows: 'int>0', capacity: P, slowAt: N, slowFactor: '0..1', overFactor: '0..1', refuseAt: P, lootRange: P, bagMerge: N },
  loot: { equipmentChance: '0..1', corpseTime: N, sinkTime: N },
  food: { blinkAt: N, categories: 'categories' },
  trade: { buyMany: 'int>0', sellRatio: '0..1', confirmValue: N, buyback: 'int>0' },
  cooking: { time: P, maxStack: 'int>0', range: P, input: 'text', output: 'text' },
  death: { fadeDelay: N, fadeTime: N, holdTime: N, wakeFade: N, health: '0..1', message: 'text' },
  spawning: { minHeroDistance: N, screenMargin: N, safeDistance: N, groups: 'spawnGroups' },
  npc: { talkRange: P, leaveRange: P },
  mount: { range: P, reachBonus: N, hitchRange: N, walkSpeed: P },
  testMerchant: 'bool',
  testShop: { id: 'text', price: 'int>=0', sections: 'shopSections' },
};
