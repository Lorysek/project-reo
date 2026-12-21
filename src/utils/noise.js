// Seeded hash and value noise / fBm for the world seed (the code lives in worldgen/noise.js, shared with the Node tools).
import { CONFIG } from '../config.js';
import { makeNoise } from '../worldgen/noise.js';

export const { hash2, vnoise, fbm } = makeNoise(CONFIG.seed);
export const NOISE = { hash2, vnoise, fbm };   // the same functions as one object (the worldgen passes take it as an argument)
