// Save / load: the versioned save format, migrations, localStorage, and .json export / import.
// The world is never saved: it is regenerated from the seed. A save holds `gameState`, with only the
// entities that changed since the world was generated.
import { CONFIG } from '../config.js';
import { defaultHero, gameState, starterInventory } from './gameState.js';
import { CURRENCY, makeEquipment, makeItem } from '../items/items.js';

/* =====================================================================
   SAVE FORMAT (version 10)
   { format: 'bohemian-diorama-save', version: 10, savedAt: ISO time,
     state: { seed, time, player: { x, y, z, rot, health, maxHealth, equipment: { head, chest, legs, weapon, shield },
                                    food: [{ id, left }] (active food effects, s of game time left),
                                    sex: 'male' | 'female', name, appearance: { hairColor, hairStyle, beard },
                                    mount: the id of the ridden animal ('mount-…') | null },
              inventory: [cols × rows cells: { id, n } | null], skills: { dagger, sword, axe, mace, blocking } (use counters),
              quests: { [quest id]: { state, progress: [count per objective] } } (quests/questSystem.js), entities: { id: record } (changed world entities and every dynamic one: enemies, loot bags),
              spawners: { id: { slots: [{ enemy, respawnAt }] } }, stats: { dummyHits, kills },
              map: { cell, size, explored: base64 bitset of the explored map cells } } }
   Version history: 1 = first format; 2 = the player's equipped weapon, enemy records with enemyType, stats.kills;
   3 = items: equipment records instead of a weapon id, the pack, skill counters, loot bags; enemies no longer flee;
   4 = the hero's sex, name and appearance (older saves: the male hero Radim with the original look);
   5 = enemies belong to spawn points: dynamic enemy records (spawner, slot, wander, diedAt), gameState.spawners, enemy loot
       bags with expiresAt (older saves: the old bandit records are dropped and every spawn point fills again);
   6 = the explored part of the maps, gameState.map (older saves: nothing explored; the hero's surroundings reveal at once);
   7 = base max health 50 and food effects (older saves: max health 50, health clamped to it, no food); the money item
       'coins' (Stříbrné mince) became 'zlatak' (Zlaťák): every stack in the pack and in loot bags keeps its count;
   8 = quests: gameState.quests holds quest records { state, progress } (older saves: the old, unused quest flags are
       dropped, so every quest starts available);
   9 = material tiers: renamed item ids (RENAMED_ITEMS: sax → bronze_sax, sword → bronze_sword, axe → bronze_axe,
       bearded_axe → bronze_bearded_axe, spangenhelm → iron_helm, mail_shirt → iron_mail) in the equipment, the pack, enemy
       equipment and loot bags; the mace skill (skills.mace = 0). The equipment's 'shield' slot is the left hand (a shield or an
       off-hand dualWield weapon).
   10 = riding animals: player.mount (the ridden animal's id or null); the animals' records (place, facing, tied at a slot of the
       hitching post, walking to one) are mount entity records { x, y, z, rot, tied, walkTo } in entities (older saves: on foot,
       every animal tied at the post).
   Older versions are upgraded step by step through MIGRATIONS[v] (v → v + 1); a newer version,
   a different seed or a broken file is rejected with a reason and the running game is left untouched.
   ===================================================================== */
export const SAVE_FORMAT = 'bohemian-diorama-save';
export const SAVE_VERSION = 11;
// item ids renamed by version 9 (data/weapons.csv, armor.csv material tiers); round_shield kept its id (now "Dřevěný štít")
export const RENAMED_ITEMS = { sax: 'bronze_sax', sword: 'bronze_sword', axe: 'bronze_axe', bearded_axe: 'bronze_bearded_axe', spangenhelm: 'iron_helm', mail_shirt: 'iron_mail' };
const OLD_WEAPONS = { dagger: 'bronze_sax', sword: 'bronze_sword', axe: 'bronze_axe' };   // version 2 weapon ids → item ids (already the version 9 ids: makeItem knows only those)
const MIGRATIONS = {   // MIGRATIONS[v] turns a version v save into version v + 1
  1: save => {
    const s = save.state || {};
    if (s.player && !s.player.weapon) s.player.weapon = 'axe';   // the hero carried the axe before weapons existed
    for (const r of Object.values(s.entities || {})) if (r && r.type === 'enemy') { r.enemyType ??= 'bandit'; delete r.kind; }   // placeholder enemies had a `kind`
    s.stats = { kills: 0, ...s.stats };
    save.version = 2; return save;
  },
  2: save => {   // weapons became items: starter equipment with the weapon the hero carried, the starter pack, zero skills
    const s = save.state || {};
    if (s.player) {
      s.player.equipment = makeEquipment(CONFIG.player.equipment);
      s.player.equipment.weapon = makeItem(OLD_WEAPONS[s.player.weapon] || CONFIG.player.equipment.weapon);
      delete s.player.weapon;
    }
    s.inventory = starterInventory();
    s.skills = { dagger: 0, sword: 0, axe: 0, mace: 0, blocking: 0 };
    for (const r of Object.values(s.entities || {})) if (r && r.type === 'enemy') {   // enemies wear their loadout (from the spawn record)
      delete r.weapon; if (r.ai === 'flee') r.ai = 'idle';
    }
    save.version = 3; return save;
  },
  3: save => {   // the hero got a sex, a name and an appearance: older heroes are the male hero with the original look
    const s = save.state || {};
    if (s.player) s.player = { ...defaultHero('male'), ...s.player };
    save.version = 4; return save;
  },
  4: save => {   // enemies became members of spawn points: the old world bandits are dropped, the spawners fill again
    const s = save.state || {};
    for (const [id, r] of Object.entries(s.entities || {})) if (r && r.type === 'enemy') delete s.entities[id];
    delete s.spawners;
    save.version = 5; return save;
  },
  5: save => {   // the maps' exploration: nothing explored yet
    const s = save.state || {};
    s.map = { cell: CONFIG.map.explore.cell, size: CONFIG.world.size / CONFIG.map.explore.cell, explored: '' };
    save.version = 6; return save;
  },
  6: save => {   // base max health 50 + food; the coins became zlaťáky
    const s = save.state || {}, coin = it => { if (it && it.id === 'coins') it.id = CURRENCY; };
    if (s.player) {
      s.player.maxHealth = CONFIG.player.maxHealth; s.player.food = [];
      if (Number.isFinite(s.player.health)) s.player.health = Math.min(s.player.health, s.player.maxHealth);
      Object.values(s.player.equipment || {}).forEach(coin);
    }
    (s.inventory || []).forEach(coin);
    for (const r of Object.values(s.entities || {})) if (r && Array.isArray(r.items)) r.items.forEach(coin);
    save.version = 7; return save;
  },
  7: save => {   // quest records replace the old (always empty) quest flags
    if (save.state) save.state.quests = {};
    save.version = 8; return save;
  },
  8: save => {   // material tiers: the renamed item ids everywhere an item instance can be, and the new mace skill
    const s = save.state || {}, rename = it => { if (it && RENAMED_ITEMS[it.id]) it.id = RENAMED_ITEMS[it.id]; };
    Object.values(s.player?.equipment || {}).forEach(rename);
    (s.inventory || []).forEach(rename);
    for (const r of Object.values(s.entities || {})) {
      if (!r) continue;
      if (Array.isArray(r.items)) r.items.forEach(rename);                 // loot bags
      if (r.equipment) Object.values(r.equipment).forEach(rename);         // enemies (and their bodies)
    }
    s.skills = { mace: 0, ...s.skills };
    save.version = 9; return save;
  },
  9: save => {   // riding animals: the hero is on foot, the animals stand at the hitching post (their spawn records)
    if (save.state?.player) save.state.player.mount = null;
    save.version = 10; return save;
  },
  10: save => {   // fire pits: nothing cooking yet
    if (save.state) save.state.firePits = {};
    save.version = 11; return save;
  },
};

export class SaveError extends Error {}

// The save object for the current game.
export function buildSave(entities) {
  const state = structuredClone(gameState);
  state.entities = entities.serializeEntities();
  return { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: new Date().toISOString(), state };
}

// Validate and migrate a parsed save; returns its state or throws SaveError.
export function readSave(save) {
  if (!save || typeof save !== 'object' || save.format !== SAVE_FORMAT) throw new SaveError('not a save file');
  let v = save.version;
  if (!Number.isInteger(v) || v < 1) throw new SaveError('unknown save version');
  if (v > SAVE_VERSION) throw new SaveError(`save is from a newer version (${v})`);
  save = structuredClone(save);
  while (v < SAVE_VERSION) {
    const migrate = MIGRATIONS[v]; if (!migrate) throw new SaveError(`cannot upgrade a version ${v} save`);
    save = migrate(save); v = save.version;
  }
  const s = save.state;
  if (!s || typeof s !== 'object') throw new SaveError('save has no state');
  if (s.seed !== CONFIG.seed) throw new SaveError(`save belongs to another world (seed ${s.seed})`);
  const p = s.player;
  if (!p || ![p.x, p.z].every(Number.isFinite)) throw new SaveError('save has no valid player position');
  if (s.entities != null && (typeof s.entities !== 'object' || Array.isArray(s.entities))) throw new SaveError('save has invalid entities');
  if (s.inventory != null && !Array.isArray(s.inventory)) throw new SaveError('save has an invalid inventory');
  return s;
}

export function parseSaveText(text) {
  let obj; try { obj = JSON.parse(text); } catch { throw new SaveError('file is not valid JSON'); }
  return readSave(obj);
}

/* ---------- localStorage ---------- */
const KEY = CONFIG.save.storageKey;
export function hasSave() { try { return localStorage.getItem(KEY) !== null; } catch { return false; } }
export function writeSave(save) {   // → true on success
  try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch (e) { console.warn('Save failed:', e); return false; }
}
export function readStoredSave() {   // → state, or null if there is none; throws SaveError if it is unusable
  let text; try { text = localStorage.getItem(KEY); } catch { throw new SaveError('storage is not available'); }
  return text === null ? null : parseSaveText(text);
}
export function clearSave() { try { localStorage.removeItem(KEY); } catch { /* storage blocked: nothing to clear */ } }

/* ---------- file export / import ---------- */
export function downloadSave(save) {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const name = `${CONFIG.save.exportName}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
export async function readSaveFile(file) { return parseSaveText(await file.text()); }
