// Seeded random numbers (mulberry32). `rand` is the single world stream: generation order matters.
import { CONFIG } from '../config.js';

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const rand = mulberry32(CONFIG.seed);
export const rr = (a = 0, b = 1) => a + (b - a) * rand();
export const pickR = arr => arr[Math.floor(rand() * arr.length)];
