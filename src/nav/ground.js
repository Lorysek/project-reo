// Walkable ground height: terrain, bridge deck, ford zone.
import { clamp, lerp } from '../utils/math.js';
import { LAY, WL } from '../world/constants.js';
import { BRIDGE, FORD } from '../world/layout.js';
import { heightAt } from '../world/heightmap.js';

export function bridgeLocal(x, z) { const dx = x - BRIDGE.cx, dz = z - BRIDGE.cz; return [dx * BRIDGE.ax + dz * BRIDGE.az, -dx * BRIDGE.az + dz * BRIDGE.ax]; }
export const onBridge = (x, z) => { const [lx, lz] = bridgeLocal(x, z); return Math.abs(lx) <= BRIDGE.hl + .3 && Math.abs(lz) <= BRIDGE.hw; };
export function deckY(lx) { const t = clamp(lx / (2 * BRIDGE.hl) + .5, 0, 1); return Math.max(lerp(BRIDGE.hFar, BRIDGE.hNear, t) + .55 * Math.sin(Math.PI * t), WL + .9); }
export function groundY(x, z) { const h = heightAt(x, z); return onBridge(x, z) ? Math.max(h, deckY(bridgeLocal(x, z)[0])) : h; }
export function inFordZone(x, z) { const dx = x - FORD.cx, dz = z - FORD.cz; return Math.abs(dx * FORD.ax + dz * FORD.az) <= FORD.hl && Math.abs(dx * FORD.tx + dz * FORD.tz) <= LAY.ford.zone + 1; }
