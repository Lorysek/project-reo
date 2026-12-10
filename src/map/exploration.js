// Exploration (fog of war on the maps only; the 3D view is never affected). A low-res grid over the world (CONFIG.map.explore
// .cell world units per cell): a cell is revealed for good once its centre has been within revealRadius of the hero. The
// grid lives here as a bitset and is mirrored into gameState.map.explored as base64 (saved with the game); a new game starts
// with nothing explored, so only the area round the starting point gets revealed at once.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { W, HALF } from '../world/constants.js';

const E = CONFIG.map.explore;
export const EN = Math.round(W.size / E.cell);   // cells per side
let bits = new Uint8Array(Math.ceil(EN * EN / 8)), dirty = false, syncT = 0, lastX = Infinity, lastZ = Infinity;
let version = 0;   // bumped on every change (the maps rebuild their fog layer)
export const explorationVersion = () => version;

const has = k => (bits[k >> 3] >> (k & 7)) & 1;
export const cellExplored = (i, j) => i >= 0 && j >= 0 && i < EN && j < EN && has(j * EN + i) === 1;
export const isExplored = (x, z) => cellExplored(Math.floor((x + HALF) / E.cell), Math.floor((z + HALF) / E.cell));

function encode() { let s = ''; for (let i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]); return btoa(s); }
function decode(b64) {
  const out = new Uint8Array(bits.length); if (!b64) return out;
  try { const s = atob(b64); for (let i = 0; i < Math.min(s.length, out.length); i++) out[i] = s.charCodeAt(i); } catch { /* a broken mask: start unexplored */ }
  return out;
}

// After a load or a new game: take the mask from gameState (a different grid size starts unexplored).
export function loadExploration() {
  const m = gameState.map || {};
  bits = m.cell === E.cell && m.size === EN ? decode(m.explored) : new Uint8Array(bits.length);
  lastX = lastZ = Infinity; dirty = false; version++;
  gameState.map = { cell: E.cell, size: EN, explored: m.cell === E.cell && m.size === EN ? m.explored || '' : '' };
}

// Reveal every cell whose centre lies within r of (x, z) (only re-checked after the hero moved half a cell).
export function revealAround(x, z, r = E.revealRadius) {
  if (Math.hypot(x - lastX, z - lastZ) < E.cell * .5) return;
  lastX = x; lastZ = z;
  const i0 = Math.max(0, Math.floor((x - r + HALF) / E.cell)), i1 = Math.min(EN - 1, Math.floor((x + r + HALF) / E.cell));
  const j0 = Math.max(0, Math.floor((z - r + HALF) / E.cell)), j1 = Math.min(EN - 1, Math.floor((z + r + HALF) / E.cell)), r2 = r * r;
  let changed = false;
  for (let j = j0; j <= j1; j++) { const cz = -HALF + (j + .5) * E.cell - z;
    for (let i = i0; i <= i1; i++) { const cx = -HALF + (i + .5) * E.cell - x, k = j * EN + i;
      if (cx * cx + cz * cz <= r2 && !has(k)) { bits[k >> 3] |= 1 << (k & 7); changed = true; } } }
  if (changed) { dirty = true; version++; }
}

export function revealAll() { bits.fill(255); dirty = true; version++; syncExploration(0, true); }   // debug (F3 mode)

// Mirror the mask into gameState (at most every syncInterval s; always when forced, e.g. right before a save).
export function syncExploration(dt, force = false) {
  syncT -= dt;
  if (!dirty || (!force && syncT > 0)) return;
  gameState.map = { cell: E.cell, size: EN, explored: encode() }; dirty = false; syncT = E.syncInterval;
}

// One canvas pixel per cell: opaque where explored (the maps scale it up with smoothing and a blur: the soft edge).
export function drawMask(canvas) {
  canvas.width = canvas.height = EN;
  const g = canvas.getContext('2d'), img = g.createImageData(EN, EN), d = img.data;
  for (let k = 0; k < EN * EN; k++) d[k * 4 + 3] = has(k) ? 255 : 0;
  g.putImageData(img, 0, 0);
}
