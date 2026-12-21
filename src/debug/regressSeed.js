// Imported first by main.js. With ?regress (debug/regress.js), before any other module runs:
// - Math.random becomes a seeded stream, so the runtime randomness (AI choices, animation phases, three.js ids) repeats;
// - the game uses its own save slot, emptied first, so every run starts as a new game and the player's save is never read
//   or written.
// Off otherwise.
import { CONFIG } from '../config.js';
import { mulberry32 } from '../utils/random.js';

export let randomCalls = 0;   // how many numbers were drawn (a differing count between two runs points at async interleaving)
if (new URLSearchParams(location.search).has('regress')) {
  const r = mulberry32(0x5eed); Math.random = () => { randomCalls++; return r(); };
  CONFIG.save.storageKey += '.regress'; try { localStorage.removeItem(CONFIG.save.storageKey); } catch { /* no storage: no save either */ }
}
