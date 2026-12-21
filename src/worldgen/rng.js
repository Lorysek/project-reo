// Seeded random streams with DERIVED seeds (ARCHITECTURE-WORLD.md §2.1, CLAUDE.md): every chunk, site and generation pass draws
// from its own stream, seedOf(worldSeed, pass, ...keys), e.g. seedOf(seed, 'trees', cx, cz) or seedOf(seed, 'site', 'radim').
// So a pass gives the same result whatever ran before it, in whatever order the chunks are generated, by however many workers,
// and a rebaked region equals the same region of a full bake. Pure: no imports, no state; the same numbers in Node and browsers.

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// FNV-1a over the world seed, the pass name and the keys (integers or strings), then an avalanche (murmur3 fmix32).
export function seedOf(worldSeed, pass, ...keys) {
  let h = 0x811c9dc5;
  const word = v => { for (let s = 0; s < 32; s += 8) h = Math.imul(h ^ ((v >>> s) & 255), 0x01000193); };
  const text = s => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h = Math.imul(h ^ (c & 255), 0x01000193); if (c > 255) h = Math.imul(h ^ (c >>> 8), 0x01000193); } h = Math.imul(h ^ 0xff, 0x01000193); };
  word(worldSeed | 0); text(String(pass));
  for (const k of keys) { if (typeof k === 'number' && Number.isInteger(k)) { h = Math.imul(h ^ 0x23, 0x01000193); word(k | 0); } else text(String(k)); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

// A stream with the usual helpers: rand() ∈ [0, 1), rr(a, b), pick(array), int(n) ∈ [0, n).
export function streamOf(worldSeed, pass, ...keys) {
  const rand = mulberry32(seedOf(worldSeed, pass, ...keys));
  return { rand, rr: (a = 0, b = 1) => a + (b - a) * rand(), pick: arr => arr[Math.floor(rand() * arr.length)], int: n => Math.floor(rand() * n) };
}
