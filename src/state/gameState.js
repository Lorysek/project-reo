// The single central game state: every piece of data that changes during play, as plain JSON-serializable data.
// three.js objects never live here; entities read their record from it and sync their meshes each frame.
import { CONFIG } from '../config.js';

/* =====================================================================
   GAME STATE
   - player:   the hero's record (position, rotation, health, max health, equipped weapon), bound to the Player entity
   - inventory: items (empty for now)
   - quests:   quest flags, keyed by quest id (empty for now)
   - entities: records of the world / spawned entities, keyed by entity id (dummies, later enemies and NPCs);
               a defeated entity keeps its record with `dead: true`
   - stats:    counters (dummy hits, kills)
   - time:     game time in seconds (advances only while the game is not paused)
   - seed:     the world seed; the world is regenerated from it, never saved
   ===================================================================== */
export function createGameState() {
  return {
    seed: CONFIG.seed,
    time: 0,
    player: { x: 0, y: 0, z: 0, rot: 0, health: CONFIG.player.maxHealth, maxHealth: CONFIG.player.maxHealth, weapon: CONFIG.player.weapon },
    inventory: [],
    quests: {},
    entities: {},
    stats: { dummyHits: 0, kills: 0 },
  };
}

export const gameState = createGameState();

// Replace the contents in place, so every module holding `gameState` sees the new data.
// Missing keys fall back to the defaults (also one level down, e.g. a player record without maxHealth).
export function replaceGameState(data = {}) {
  const def = createGameState(), src = structuredClone(data);
  for (const k of Object.keys(gameState)) delete gameState[k];
  for (const k of Object.keys(def)) {
    const d = def[k], v = src[k];
    gameState[k] = v === undefined ? d : isPlainObject(d) && isPlainObject(v) && k !== 'entities' && k !== 'quests' ? { ...d, ...v } : v;
  }
}
const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
