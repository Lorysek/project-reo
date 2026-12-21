// Seeded random numbers for the game's builders (the pure streams are in worldgen/rng.js).
// `rand` / `rr` / `pickR` draw from the CURRENT stream. The boot sequence (main.js) runs every builder inside its own derived stream,
// inStream(['site', 'radim'], () => buildVillage(scene)), so what a builder makes does not depend on which builders ran before it
// (ARCHITECTURE-WORLD.md §2.1, derived seeds). Outside any builder the stream is 'runtime' (straw bursts and other effects).
// Module top-level code never draws (CLAUDE.md).
import { CONFIG } from '../config.js';
import { mulberry32, seedOf } from '../worldgen/rng.js';

export { mulberry32, seedOf };
let cur = mulberry32(seedOf(CONFIG.seed, 'runtime'));
export const rand = () => cur();
export const rr = (a = 0, b = 1) => a + (b - a) * cur();
export const pickR = arr => arr[Math.floor(cur() * arr.length)];
// Runs fn with rand drawing from the stream seedOf(CONFIG.seed, ...keys), then restores the previous stream.
export function inStream(keys, fn) {
  const prev = cur; cur = mulberry32(seedOf(CONFIG.seed, ...keys));
  try { return fn(); } finally { cur = prev; }
}
