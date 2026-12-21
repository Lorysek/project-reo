// Cooking at the fire pits (sites/build/firePits.js; rules in data/config.json `cooking`). Each pit has one slot, saved in
// gameState.firePits[settlement id] = { item: { id, n } | null, endsAt: game time | null }:
// - putting up to cooking.maxStack pieces of cooking.input (Syrové maso) into an empty slot starts the countdown
//   (endsAt = now + cooking.time); while it runs nothing can be added;
// - taking the meat out before the end cancels it (it comes back raw);
// - at the end every piece becomes cooking.output (Pečené maso), which stays in the slot until taken.
// The countdown is game time, so it runs with the window closed or the hero away (not while the game is paused).
// The slot is moved like any other item place through items/inventory.js (refs { kind: 'fire', pit }).
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { createEmitter } from '../utils/events.js';

export const cookingEvents = createEmitter();   // 'cooked' { pit, item }

export function pitState(id) {
  const all = gameState.firePits ||= {};
  return all[id] ||= { item: null, endsAt: null };
}
export const isCooking = id => { const s = gameState.firePits?.[id]; return !!(s?.item && s.endsAt != null); };
// seconds left (0 when nothing cooks) and the progress 0…1 (1 = cooked)
export function cookingLeft(id) { const s = gameState.firePits?.[id]; return s?.endsAt != null ? Math.max(0, s.endsAt - gameState.time) : 0; }
export function cookingProgress(id) {
  const s = gameState.firePits?.[id]; if (!s?.item) return 0;
  if (s.endsAt == null) return s.item.id === CONFIG.cooking.output ? 1 : 0;
  return Math.min(1, Math.max(0, 1 - (s.endsAt - gameState.time) / CONFIG.cooking.time));
}
// Can these items go into the pit now? → null, or the reason (a short message)
export function refuseCooking(id, inst) {
  const K = CONFIG.cooking, s = pitState(id);
  if (inst?.id !== K.input) return 'Na ohniště patří jen syrové maso';
  if (s.item && s.endsAt != null) return 'Maso se už peče';
  if (s.item) return 'Nejdřív vezmi to, co je na ohništi';
  return null;
}
// Put up to maxStack pieces in and start the countdown; returns how many pieces went in.
export function startCooking(id, inst) {
  const K = CONFIG.cooking, s = pitState(id), n = Math.min(inst.n, K.maxStack);
  s.item = { id: inst.id, n }; s.endsAt = gameState.time + K.time;
  return n;
}
// Per frame (game time): finished countdowns turn the meat into the output item.
export function updateCooking() {
  for (const [pit, s] of Object.entries(gameState.firePits || {})) {
    if (!s?.item || s.endsAt == null || gameState.time < s.endsAt) continue;
    s.item = { id: CONFIG.cooking.output, n: s.item.n }; s.endsAt = null;
    cookingEvents.emit('cooked', { pit, item: s.item });
  }
}
