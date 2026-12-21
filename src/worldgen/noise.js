// Hash-based value noise and fBm for a world seed (pure; src/utils/noise.js is this with CONFIG.seed). Noise is a function of the
// position only, so it needs no derived streams: every chunk, worker and region sees the same values.
import { lerp } from '../utils/math.js';

export function makeNoise(seed) {
  const S = Math.imul(seed | 0, 1442695041);
  function hash2(x, y) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ S; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
  function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v); }
  function fbm(x, y, oct = 4) { let s = 0, a = .5, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 31.7, y * f - i * 17.3); n += a; a *= .5; f *= 2.02; } return s / n; }
  return { hash2, vnoise, fbm };
}
