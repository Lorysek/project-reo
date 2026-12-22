// Walkable ground height: terrain, bridge decks (the river bridges, the sites' decks: a town's moat bridges, a village's jetties),
// the fords' zones.
import { LAY } from '../world/constants.js';
import { BRIDGES, FORDS } from '../world/layout.js';
import { heightAt } from '../world/heightmap.js';
import { SITES } from '../world/sites.js';
import { waterLevelAt } from '../world/waterLevel.js';
import { bridgeDeckY } from '../sites/crossings/stoneDeck.js';
import { bridgeAtIn, bridgeLocal, fordAtIn } from '../worldgen/crossings.js';

export { bridgeLocal };   // a point in a bridge's frame: [along the bridge (across the river), across the deck]
export const bridgeAt = (x, z) => bridgeAtIn(BRIDGES, x, z);
export const onBridge = (x, z) => bridgeAt(x, z) !== null;
// the deck's height at lx along bridge B: at least 0.9 above the water under that point (hNear / hFar: set by its builder)
export const deckY = (B, lx) => bridgeDeckY(B, lx, waterLevelAt);
export function groundY(x, z) { const h = heightAt(x, z), B = bridgeAt(x, z); if (B) return Math.max(h, deckY(B, bridgeLocal(B, x, z)[0]));
  const d = SITES?.deckAt(x, z) ?? null; return d === null ? h : Math.max(h, d); }
export const fordAt = (x, z) => fordAtIn(FORDS, x, z, LAY.ford.zone);
export const inFordZone = (x, z) => fordAt(x, z) !== null;
