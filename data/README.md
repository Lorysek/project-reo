# Game data

All game balance lives in this folder. The game loads every file at startup and checks it
(`src/data/load.js`, `src/data/schema.js`). Every problem is listed with its file, row and column:

- in the browser console;
- in the F3 debug panel, at the top centre;
- in the **Data tables** page. Double-click `tabulky.bat` in the game folder (it starts the local server
  `node tools/devserver.js` on port 3000 if none is running), or open it from the Esc menu (`tables.html`). It shows every file as a sortable,
  filterable table with computed columns, and can download each table as CSV.

## Editing in the Data tables page

The CSV tables can be edited directly in `tables.html` (the JSON files only shown):

- Click a cell to edit it. Columns with fixed values (weapon class, slot, behaviour, gender, yes / no, items,
  weapons, armour of a slot, loot tables, food categories) give a list; numbers and ids turn red while invalid.
  Enter moves down, Tab right, Esc cancels.
- **+ Add row**, ⧉ duplicates a row (with a new id), ✕ deletes it (↺ restores it until you save).
- Changed cells stay yellow, new rows green, deleted rows struck through until saved. Problems are checked
  with the game's own rules after every change.
- **Save** (or Ctrl + S) writes the changed files back here. Editing works only when the page runs on the local
  server started by `spustit.bat` / `tabulky.bat` (it needs Node.js); with `npx serve` or on the web the tables
  are read-only, and **Download CSV** gives a table to copy into this folder by hand.
- Files are always written as UTF-8 with BOM, `;` and a decimal comma. Before each save the previous version is
  copied to `backup/` (`foods.csv.2026-12-12_22-27-28-299`; the last 10 per file are kept).
- If a file was changed in Excel meanwhile, you are asked whether to overwrite it (*Přepsat*) or load it again
  (*Načíst znovu*). If the file is open in Excel or LibreOffice, Windows does not let it be replaced: close it
  there and save again.

When a cell is invalid, the game skips its row. When a reference points to an unknown id, the game clears it,
or skips the row when the reference is required. If `config.json` is missing or is not valid JSON, the game
does not start and shows the error on the loading screen.

After editing a file, reload the game (or `tables.html`).

## Editing in Excel

- The CSV files are **UTF-8 with BOM**, separated by `;`, with a **decimal comma**: the Czech Excel opens them
  with a double-click.
- Save with *Soubor → Uložit jako → CSV UTF-8 (s oddělovači)*. Excel keeps the BOM and `;`.
- The game also reads `,` as the separator and the decimal point (`1.5` or `1,5`), so a file from an English
  Excel or a text editor works too. With `,` as the separator, a decimal comma must be inside quotes
  (`"1,5"`); Excel does that itself.
- The first row holds the column names. The order of the columns does not matter. Names are not case-sensitive.
- A column named **`note`** is for your own comments; the game ignores it. An unknown column gives a warning
  and is also ignored.
- Empty rows are skipped. An empty cell takes the column's default (listed below as *default*). Without a
  default, the cell is required.
- An **id** uses only `a–z`, `0–9` and `_` (no diacritics, no spaces). Saves and other files refer to items by
  id, so renaming an id breaks old saves: change the `name` instead.
- Yes/no columns take `1` / `0` (also `ano` / `ne`, `yes` / `no`, `true` / `false`). A chance may be written as
  `0,35` or `35 %`.

## The CSV tables

### weapons.csv: one row per weapon

| column | meaning |
|---|---|
| id, name | unique id, Czech name |
| weaponClass | `dagger` / `sword` / `axe` / `mace`: the skill it trains and uses (Dýky, Meče, Sekery, Palcáty; keys 1 / 2 / 3 / 4 equip the first one of the class). A two-handed weapon uses the skill of its class. Required except for natural attacks |
| material | what it is made of: `cloth`, `wood`, `leather`, `bronze`, `iron`, `steel` (empty = none). It colours the metal (or wooden) parts of the model, the icon and the portrait: wood #8B6A45, bronze #B08D57, iron #6E7276, steel #C9D1D9 with a stronger shine (config.js `materials`) |
| tier | material tier, a whole number: cloth 0, leather 1, bronze 2, iron 3, steel 4 (default 0). The tables viewer filters and groups by it |
| hands | `1` one-handed (default), `2` two-handed: equipping it moves the shield (or the second dagger) into the pack, and a shield equipped with it moves the weapon into the pack. Its parryBonus works without a shield |
| dualWield | `1` = it can also go into the left hand ("Štít / Levá ruka") while the right hand holds a dualWield weapon (default 0). Two such weapons strike alternately, right, left, right…, every config.json `combat.dualWield.interval` × the right weapon's swingTime, each strike dealing `combat.dualWield.damage` × its own weapon's damage. A two-handed weapon cannot have it |
| damageMin, damageMax | raw damage of a hit, uniformly between them (max ≥ min) |
| swingTime | seconds between swings |
| reach | units from the attacker's centre to the target's edge |
| weight | kg |
| price | base value in zlaťáky (default 0). The game uses it only for a merchant row without a price |
| knockback | units the target is pushed back (default 0) |
| shake | camera shake 0–1 when the hero is involved (default 0) |
| model | generated 3D model / icon: `dagger`, `sword`, `axe`, `beardedAxe`, `club`, `mace`, and two-handed `greatsword`, `greataxe`, `warhammer` (`src/items/models.js`, the portrait's in `src/hero/portraitGear.js`) |
| heldMoveMult | movement speed × this while a charged swing is held in the fight stance (default 1 = no slowdown; 0.85 = 15 % slower). Heavy weapons cost speed while you carry the hit around |
| holdLimit | seconds a charged swing can be held (default 0 = unlimited). Then the weapon is lowered and the charge drops to config.json `combat.holdDropCharge` (60 %), so it must recharge the rest |
| recovery | seconds after a strike with movement × config.json `combat.recoverySlow` (0.7 = −30 %) and no blocking (default 0) |
| armorPen | "průraz": share of the target's AR ignored, 0–1 or "30 %" (default 0). The hit is reduced by effAR / (effAR + armorK) with effAR = AR × (1 − armorPen) |
| blockedDamage | share of the damage that still goes through when the hit is blocked (shield or parry), 0–1 (default 0). A shield's breakResist stops part of it: through = blockedDamage × (1 − breakResist). Armour reduces it as usual |
| parryBonus | block chance added while wielding this weapon, 0–1 (default 0); it works also without a shield. The whole block chance is capped at config.json `combat.maxBlock` |
| natural | `1` = an animal's **natural attack** (bite, claws, horns…), not an item: it is never in a shop (the test merchant's included), a loot bag, the pack or an icon. Only the enemies.csv `weapon` cell names it. Leave weaponClass, material, tier and model empty (it trains no skill and has no model); it cannot be two-handed or dualWield. Default 0 |

### armor.csv: armour pieces and shields

| column | meaning |
|---|---|
| id, name | unique id, Czech name |
| slot | `head` / `chest` / `legs` / `shield` |
| material, tier | as in weapons.csv: the colour of its metal (or wooden) parts, the material tier 0–4 |
| AR | armour rating of its body location; a hit there is reduced by AR / (AR + armorK), and armorK is 10 in config.json. Leave empty for shields |
| weight, price | kg, base value |
| baseBlock | shields only: block chance at Blocking 0 (0–1) |
| skillBonus | shields only: block chance added at Blocking 100 (0–1). Block chance = baseBlock + Blocking / 100 × skillBonus + the weapon's parryBonus |
| breakResist | shields only, "odolnost": the share of the attacker's blockedDamage the shield stops, 0–1 or "20 %" (default 0) |
| model | `leatherCap`, `spangenhelm`, `bronzeHelm`, `steelHelm`, `gambeson`, `leatherArmor`, `mailShirt`, `bronzeScale`, `steelMail`, `legWraps`, `leatherGreaves`, `bronzeGreaves`, `ironGreaves`, `steelGreaves`, `roundShield`, `ironRimShield`, `steelBossShield` |

### foods.csv: food (always stackable, eaten by double-clicking it in the pack)

| column | meaning |
|---|---|
| id, name | unique id, Czech name |
| category | one of the ids in `config.json` `food.categories`: `maso`, `ovoce_zelenina`, `ostatni`. The hero has one active food per category |
| hpBonus | max health while the effect lasts |
| duration | seconds of game time (600 = 10 min) |
| regenBonus | health / s added to the regeneration (default 0) |
| weight, price | kg, base value |
| model | `roastMeat`, `sausage`, `bread`, `cabbage` |
| gender | Czech gender for messages: `m` / `f` / `n` (default m), e.g. "Klobása nahradil**a** …" |
| nameAcc | Czech accusative when it differs from the name, e.g. `Klobásu` (… nahradilo Klobásu) |

### items.csv: every other item

| column | meaning |
|---|---|
| id, name | unique id, Czech name |
| type | `misc` (default) or `trophy` (a hunting trophy: only sold to merchants; the test merchant lists it under "Trofeje") |
| weight | kg |
| stackable | 1 = pieces share one pack cell (default 0) |
| price | base value |
| model | e.g. `coins` |
| forms | Czech count forms "1 \| 2–4 \| 5+", e.g. `zlaťák\|zlaťáky\|zlaťáků` (optional) |

`zlatak` is the currency: keep that id. `raw_meat` (Syrové maso, not edible: roast it at a fire pit) and `hide` (Kůže) are what animals drop (models `meat`, `hide`).
The trophies (type `trophy`) are `trophy_wolf_teeth` (Vlčí zuby), `trophy_stag_antler` (Jelení paroží), `trophy_moose_antler`
(Losí paroží), `trophy_spider_silk` (Pavoučí hedvábí), `trophy_bear_claws` (Medvědí drápy) and `trophy_carapace_plate` (Článek
krunýře, from the Chřestinoh), models `wolfTeeth`, `stagAntler`, `mooseAntler`, `silk`, `bearClaws`, `carapacePlate`; the animals drop them through `loot.csv` (rows marked `trophy` in the note).

### enemies.csv: one row per enemy variant

Rows with the same **kind** form a group. A spawn point (spawners.json `type`) and a quest kill objective
(quests.json `enemyType`) name the kind. Member *i* of a spawn point uses the *i*-th row of its kind, in file
order and repeating, so the 4 bandits of the camp wear 4 different sets of gear.

| column | meaning |
|---|---|
| id | unique variant id |
| kind | the group (e.g. `bandit`). The kind `armored` (Obrněný bandita: mail, helmet, shield) is a test enemy for `tools/simulate.js` and the tables viewer; no spawn point uses it |
| name | Czech name |
| health | max health |
| weapon | weapons.csv id (empty = fists, config.json `combat.unarmed`); for an animal its natural attack (weapons.csv `natural` 1) |
| head, chest, legs, shield | armor.csv ids for those slots (empty = none). Each worn piece drops with config.json `loot.equipmentChance` |
| skill | weapon skill 0–100, for every weapon class: hit chance and damage bonus as for the hero |
| blocking | Blocking skill 0–100, used with a shield (default 0) |
| damageScale | its damage × this (default 1) |
| walkSpeed, runSpeed | units / s on patrol / in a chase (the hero walks at config.json `hero.speed`). runSpeed may be empty when runSpeedMult is given |
| runSpeedMult | run speed as a multiple of the hero's speed on foot (e.g. 1,25 = faster than the hero); used when runSpeed is empty |
| naturalAR | natural armour (hide, chitin) added to the AR of **every** hit location (default 0) |
| toughness | flat reduction after the armour's percentage: damage = max(1, round(raw × (1 − reduction) − toughness)) (default 0). It hurts light weapons most |
| size | model scale × this (and the body radius), default 1 |
| aggroRange | it attacks the hero within this many units |
| loseRange | it gives up the chase beyond this many units |
| regen, regenDelay | health / s out of combat, starting this many seconds after a hit (default 0). Animals regenerate all the time, also in a fight |
| respawnTime | seconds of game time after death before it comes back (only while the hero is away and cannot see the spot) |
| behavior | `aggressive`: attacks the hero within aggroRange · `defensive`: never starts a fight, fights back when hit until the hero is farther than loseRange · `pack`: aggressive, and when one starts a chase every living member of its spawn point joins in. Every enemy fights back when hit; none flees |
| lootTable | loot.csv table it drops (empty = only worn gear) |
| look | appearance: `bandit` (`CONFIG.enemyLooks`) or an animal: `sheep`, `goat`, `cow`, `doe`, `stag`, `moose`, `boar`, `wolf`, `bear`, `spider`, `centipede` (`CONFIG.animalLooks` in `src/config.js`). An animal look makes the enemy an animal: a quadruped (or the spider's, or the centipede's) model, no gear |

### loot.csv: loot tables, one row per possible drop

| column | meaning |
|---|---|
| lootTableId | the table (enemies.csv `lootTable`); a table is all its rows |
| itemId | any item id |
| chance | 0–1 or "35 %": each row is rolled on its own (1 = always) |
| minCount, maxCount | pieces, uniformly between them (0 = nothing) |

### merchants.csv: goods, one row per merchant and item

| column | meaning |
|---|---|
| merchantId | shop id, named by `shop` of an NPC in npcs.json |
| itemId | any item id |
| price | zlaťáky per piece (empty = the item's price) |
| stock | pieces for sale per session (empty = unlimited) |

### mounts.csv: riding animals, one row each

Every row is one animal in the world: a new game starts with all of them tied at the hitching post in Radim
(the post has three places, so at most three animals stand there).

| column | meaning |
|---|---|
| id | unique id (the animal's entity is `mount-<id>`) |
| name | Czech display name (the character window's Jízda row) |
| speedMult | mounted speed = the hero's on-foot run speed × this (load and wading slow it as on foot) |
| damageReduction | share of every blow that reaches the rider taken off after armour: damage × (1 − this); 0,1 = 10 % |
| model | the look: donkey / gelding / warhorse (colours and tack in `src/config.js` `mountLooks`) |
| scale | size of the model (1 = a horse); also scales its stride and its room |
| clearance | the gap the animal needs, in units: mounted paths avoid gaps narrower than this (the gates, paths, bridge and ford always pass) |
| note | designer comment (ignored) |

## The JSON files

You can edit them in any text editor. In JSON, text goes in double quotes, there is no comma after the last
entry, and decimals use a point. Keys starting with `_` are comments.

- **config.json**: general rules. Keys:
  - `player`: base max health, regeneration, starting equipment, coins and pack items.
  - `hero.speed`: the hero's walking speed.
  - `combat`: hit chance, skill damage bonus, hit locations, armorK, fists, recharge range and so on;
    `holdDropCharge` (charge left after a weapon's holdLimit, 0.6), `recoverySlow` (movement × this during a weapon's
    recovery, 0.7), `maxBlock` (cap of the block chance, shield + parry, 0.9), `dualWield` (`interval`: the time between the
    alternating strikes of two daggers as a share of the right one's swingTime, 0.6; `damage`: each strike's share of
    its weapon's damage, 0.75).
  - `enemy`: shared AI values. `animal.idleTime`: [min, max] seconds an animal stands (grazing) before it wanders on.
  - `skills`: rates and names (dagger Dýky, sword Meče, axe Sekery, mace Palcáty, blocking Blokování).
  - `inventory`: pack size, carry capacity and load factors.
  - `trade`: `buyMany` (pieces bought with Shift, 5), `sellRatio` (a merchant pays this share of an item's price, rounded,
    at least 1 zlaťák, 0.4), `confirmValue` (selling an item whose price is at least this asks first, 50), `buyback` (how
    many of the last sales to a merchant can be bought back, this session only, 5).
  - `cooking`: the fire pits. `time` (seconds the meat roasts, 15), `maxStack` (pieces at once, 5), `range` (units
    from the pit within which a right click opens it; farther the hero walks there first, 2.5), `input` (the item that
    can be roasted, `raw_meat`), `output` (what it becomes, the same count, `roast_meat`).
  - `loot`, `food` (categories), `death`, `spawning`, `npc` (talk ranges). `spawning.safeDistance` (30): an
    aggressive or pack animal's spawn point stays at least this many units (plus its wander radius) outside every
    settlement's radius. `spawning.groups`: what a spawn zone of the map editor puts on the map, by enemy kind:
    `count` ([min, max] in a group), `habitat`, `spread` and `wander` as in spawners.json, `safe`: false lets the kind
    stand near a settlement. How many groups there are is the zone's own `fauna` (groups per 64 × 64 chunk).
  - `mount`: riding. `range` (units from an animal within which E mounts it, 2), `reachBonus` (added to the weapon's
    reach while mounted, 0.3), `hitchRange` (an animal left within this many units of the hitching post's tie line
    walks to a free place there and is tied, 3), `walkSpeed` (units / s of a riderless animal walking to the post, 1.5).
  - `testMerchant`: `true` / `false`, the development test merchant "Zkušební kupec" in Radim. With `false` he
    is not in the world at all.
  - `testShop`: his shop. `id` (the `shop` of his entry in npcs.json), `price` (zlaťáky per item) and `sections`.
    He sells **every item of every table except the currency**, unlimited, so a new item appears there by itself.
    `sections` is the list of groups in the shop window, in order: `{ "title": "Zbroj – hlava", "type": "armor",
    "slot": "head", "sort": ["ar"] }`. `type` is weapon / shield / armor / food / misc / trophy and `slot` head / chest /
    legs / weapon / shield (both optional; the first matching section wins). A section with neither takes
    everything no other section took ("Ostatní"); if there is none, such items get an "Ostatní" section at the end.
    `sort` keys: weaponClass, damage, ar, block, foodCategory, hpBonus, price, weight, name, with `-` in front
    for high to low (e.g. `"-damage"`); ties go by name. To add a section, add an entry where it should appear.

  Every key must stay. The game reports missing keys and wrong types.
- **quests.json**: quests (giver = an NPC id, kill objectives by enemy kind, reward items). The format is
  described in `src/quests/quests.js`.
- **dialogues.json**: dialogue trees (entry rules, nodes, choices with actions `acceptQuest` / `turnInQuest` /
  `close`). The format is described in `src/quests/dialogues.js`.
- **spawners.json**: enemy spawn points. Each has `id`, `type` (the enemy kind), `count`, `site` (the id of a site in the
  layer set, `vectors.json` sites) and `at` (units from that site's centre), `search` (the point is picked within this many
  units of `at`), `spread` (members' spacing),
  `wander` (patrol radius) and optionally `habitat`: where in the search square the point goes. `edge` (default: the
  forest edge), `meadow` (open flat lowland), `forest`, `deepForest` (forest all round), `upland` (on the ridge), `ravine`
  (a dark, damp hollow in deep forest, far from any path: the Chřestinoh's),
  `rocks` (in the sandstone rock town). At a work camp `"anchor"` can stand in place of `at` (see **Put a quest at a work camp**
  below); `search` may then be left out (0: exactly there).
- **settlements.json**: every village and town site of the layer set (`vectors.json` sites with prefab `village` / `town`)
  is a settlement; an entry here adds to one, by its `site` id: `name` (default: the site's name), `radius` (default: the
  ring's radius + 7, from the plan), `respawnPoint` and `firePit` ([x, z], units from the site's centre; default: the
  centre). `firePit` is the settlement's one fire pit for cooking: put it in an open central spot the camera sees whole
  (no house, palisade, tree or NPC in front of it; debug mode F3 warns when it is hidden). The prefab keeps its buildings
  clear of the fire pit, the respawn point and the NPCs. Two entries: **Radim** (a large village with a court, the hero's
  start) and **Lhota** (a large town with a dug moat; respawn point and fire pit on the market square). `radius` is a
  circle round the centre: the place name shows inside it, and dangerous spawners keep `spawning.safeDistance` beyond it.
  The buildings, walls and moat are not data: the prefabs generate them (`src/sites/`, `CONFIG.sites` in `src/config.js`)
  from the site's params and seed.
- **npcs.json**: friendly NPCs (role `merchant` / `elder`, `shop`, `dialogue`, `site` and `at` (units from that site's
  centre) or, at a work camp, `anchor`, `face` (the point it faces, also from the site's centre; optional with an `anchor`), look; `look.pouch`
  colours a merchant's coin pouch). `buys`: what a merchant buys from the hero, `"all"` or a list of item types (e.g.
  `["food", "trophy"]`); without it the NPC buys nothing. Both merchants buy everything. `"flag": "testMerchant"` shows the NPC only while that config.json key is `true`.

## How to…

**Add a weapon**
1. Add a row to `weapons.csv` with a new id and an existing `model`.
2. To sell it, add a row to `merchants.csv`. To make an enemy carry it, put its id in that enemy's `weapon` cell.
   The test merchant sells every new item by itself, for 1 zlaťák.

A new look needs a new model in `src/items/models.js`. Two-handed weapons need `hands` 2; daggers that may go into the left hand `dualWield` 1.

**Rename an item id**: change it everywhere in /data, then add `old: new` to `RENAMED_ITEMS` in
`src/state/save.js` and bump `SAVE_VERSION` with a migration, so older saves keep the item. Save version 9 renamed
sax → bronze_sax, sword → bronze_sword, axe → bronze_axe, bearded_axe → bronze_bearded_axe, spangenhelm → iron_helm
and mail_shirt → iron_mail.

**Add an enemy**
1. Add a row to `enemies.csv`: a new id and kind, its gear, its stats, and an existing `lootTable` and `look`.
2. To make it appear, add a spawn point to `spawners.json`:

   ```json
   { "id": "wolf-den", "type": "wolf", "count": 3, "site": "radim", "at": [-40, 30], "habitat": "deepForest", "search": 8, "spread": 2.2, "wander": 6 }
   ```

To give the kind more gear variants, add more rows with the same kind.

**Put a quest at a work camp**: a lumber camp (site prefab `lumbercamp`) and a charcoal burners' camp (`charcoal`) are placed in the
map editor. Their plans offer named points, always free and reachable, so nothing has to be measured:

| anchor | where |
| --- | --- |
| `npc` | by the fire, facing it |
| `npc2` | at the workplace (the chopping block; a kiln), facing it |
| `questItem` | beside the shelter |
| `campfire` | the fire itself (people and enemies stand as near as they can) |
| `entrance` | where the path comes into the clearing |

In `npcs.json` and `spawners.json` name the site's id and the anchor in place of `at`:

```json
{ "site": "<id>", "anchor": "npc" }
```

`at` may be added to an anchor: then it is an offset from it. A quest itself holds no place: it reaches a camp through its giver (an NPC at
an anchor) and its targets (a spawner at an anchor). An anchor the site does not have gives a warning in the browser's console.

**Add an animal**: a row in `enemies.csv` whose `look` is an animal look and whose `weapon` is a natural attack (a
`weapons.csv` row with `natural` 1), with `naturalAR`, `toughness`, `runSpeedMult` and a loot table of meat and hides;
then a spawn point with a `habitat`. A new species needs an `animalLooks` entry in `src/config.js` (proportions,
colours, features).

**Add a food**
1. Add a row to `foods.csv` with a category from `config.json` `food.categories`, its effect and an existing
   `model`.
2. To sell it, add a row to `merchants.csv`. To make enemies drop it, add a row to `loot.csv`.

**Change a riding animal**: edit its row in `mounts.csv`. A new row adds an animal (a fourth one would stand beside
the post, since it has three places); a new look needs a `mountLooks` entry in `src/config.js` and the model in
`src/data/schema.js` `MOUNT_MODELS`.

**Add a loot table**: add rows with a new `lootTableId` to `loot.csv` and put that id in the enemy's
`lootTable` cell.
