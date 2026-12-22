// Walkable ground height: terrain, bridge decks (the river bridges, the sites' decks: a town's moat bridges, a village's jetties),
// the fords' zones.
import { clamp, lerp } from '../utils/math.js';
import { LAY } from '../world/constants.js';
import { BRIDGES, FORDS } from '../world/layout.js';
import { heightAt } from '../world/heightmap.js';
import { SITES } from '../world/sites.js';
import { waterLevelAt } from '../world/waterLevel.js';
import { stoneDeckY } from '../sites/crossings/stoneDeck.js';

// a point in a bridge's frame: [along the bridge (across the river), across the deck]
export function bridgeLocal(B, x, z) { const dx = x - B.cx, dz = z - B.cz; return [dx * B.ax + dz * B.az, -dx * B.az + dz * B.ax]; }
export const bridgeAt = (x, z) => { for (const B of BRIDGES) { const [lx, lz] = bridgeLocal(B, x, z); if (Math.abs(lx) <= B.hl + .3 && Math.abs(lz) <= B.hw) return B; } return null; };
export const onBridge = (x, z) => bridgeAt(x, z) !== null;
// the deck's height at lx along bridge B: at least 0.9 above the water under that point (hNear / hFar: set by its builder)
export function deckY(B, lx) { if (B.rise != null) return stoneDeckY(B, lx);   // a stone bridge's roadway
  const t = clamp(lx / (2 * B.hl) + .5, 0, 1);
  return Math.max(lerp(B.hFar, B.hNear, t) + .55 * Math.sin(Math.PI * t), waterLevelAt(B.cx + B.ax * lx, B.cz + B.az * lx) + .9); }
export function groundY(x, z) { const h = heightAt(x, z), B = bridgeAt(x, z); if (B) return Math.max(h, deckY(B, bridgeLocal(B, x, z)[0]));
  const d = SITES?.deckAt(x, z) ?? null; return d === null ? h : Math.max(h, d); }
export const fordAt = (x, z) => { for (const F of FORDS) { const dx = x - F.cx, dz = z - F.cz; if (Math.abs(dx * F.ax + dz * F.az) <= F.hl && Math.abs(dx * F.tx + dz * F.tz) <= LAY.ford.zone + 1) return F; } return null; };
export const inFordZone = (x, z) => fordAt(x, z) !== null;
