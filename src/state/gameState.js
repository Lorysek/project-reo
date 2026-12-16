// The single central game state: every piece of data that changes during play, as plain JSON-serializable data.
// three.js objects never live here; entities read their record from it and sync their meshes each frame.
import { CONFIG } from '../config.js';
import { CURRENCY, makeEquipment, makeItem } from '../items/items.js';

/* =====================================================================
   GAME STATE
   - player:    the hero's record (position, rotation, health, max health (= base + active food bonuses), equipment
                { head, chest, legs, weapon, shield (the left hand: a shield or an off-hand dualWield weapon) }, active food effects food: [{ id, left (s of game time) }],
                sex 'male' | 'female', name, appearance { hairColor, hairStyle, beard }, mount = the ridden animal's id or null),
                bound to the Player entity
   - inventory: the pack, cols × rows cells (CONFIG.inventory), each an item instance { id, n } or null (money = the
                zlaťák item, CURRENCY)
   - skills:    the hero's skill counters n (successful uses) by key: dagger, sword, axe, mace, blocking
   - quests:    quest records by quest id: { state: 'active' | 'readyToTurnIn' | 'completed', progress: [count per
                objective] }; no record = available (quests/questSystem.js)
   - entities:  records of the world / spawned entities, keyed by entity id (dummies, enemies, loot bags);
                a dead enemy keeps its record with `dead: true` and `diedAt` until its body disappears
   - spawners:  spawn point state by spawner id: { slots: [{ enemy: entity id | null, respawnAt: game time | null }] }
   - stats:     counters (dummy hits, kills)
   - map:       the explored part of the maps (map/exploration.js): { cell, size, explored: base64 bitset, one bit per cell,
                row by row from the world's −x −z corner; '' = nothing explored }
   - time:      game time in seconds (advances only while the game is not paused)
   - seed:      the world seed; the world is regenerated from it, never saved
   ===================================================================== */
export const packSize = () => CONFIG.inventory.cols * CONFIG.inventory.rows;

export function starterInventory() {
  const inv = new Array(packSize()).fill(null), P = CONFIG.player;
  [[CURRENCY, P.startCoins], ...P.inventory].filter(([, n]) => n > 0).forEach(([id, n], i) => { inv[i] = makeItem(id, n); });
  return inv;
}

// The hero's identity: a fresh game and saves without one get the male hero with the original look.
export function defaultHero(sex = 'male') {
  const S = CONFIG.character.sexes[sex] || CONFIG.character.sexes.male;
  return { sex: S === CONFIG.character.sexes.female ? 'female' : 'male', name: S.name, appearance: { hairColor: CONFIG.character.hairColors[0][0], hairStyle: S.hairStyles[0][0], beard: S.beard } };
}

export function createGameState() {
  return {
    seed: CONFIG.seed,
    time: 0,
    player: { x: 0, y: 0, z: 0, rot: 0, health: CONFIG.player.maxHealth, maxHealth: CONFIG.player.maxHealth, equipment: makeEquipment(CONFIG.player.equipment), food: [], mount: null, ...defaultHero() },
    inventory: starterInventory(),
    skills: { dagger: 0, sword: 0, axe: 0, mace: 0, blocking: 0 },
    quests: {},
    entities: {},
    spawners: {},
    firePits: {},
    stats: { dummyHits: 0, kills: 0 },
    map: { cell: CONFIG.map.explore.cell, size: CONFIG.world.size / CONFIG.map.explore.cell, explored: '' },
  };
}

export const gameState = createGameState();

// Replace the contents in place, so every module holding `gameState` sees the new data.
// Missing keys fall back to the defaults (also one level down, e.g. a player record without maxHealth).
// The pack is always padded / cut to the grid size.
export function replaceGameState(data = {}) {
  const def = createGameState(), src = structuredClone(data);
  for (const k of Object.keys(gameState)) delete gameState[k];
  for (const k of Object.keys(def)) {
    const d = def[k], v = src[k];
    gameState[k] = v === undefined ? d : isPlainObject(d) && isPlainObject(v) && k !== 'entities' && k !== 'quests' && k !== 'spawners' ? { ...d, ...v } : v;
  }
  const inv = Array.isArray(gameState.inventory) ? gameState.inventory : [];
  gameState.inventory = Array.from({ length: packSize() }, (_, i) => inv[i] || null);
}
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
