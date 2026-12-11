// Food effects: eating a food item (stats.food { hpBonus, duration, regenBonus? }, items/items.js) starts its effect on the
// hero. Different foods stack (their bonuses add up), at most CONFIG.food.maxActive of them. Active effects live in gameState.player.food as [{ id, left }] (s of game time left), so they are saved; they count
// down only while the game runs (main loop, not while paused). While active, each adds hpBonus to the max health and
// regenBonus to the regeneration. Eating a food whose effect is active only refreshes its timer (no stacking). When one
// expires the max health drops back and the health is clamped. Death removes every effect (entities/Player.js).
import { CONFIG } from '../config.js';
import { foodOf } from './items.js';

const effects = player => (player.state.food ||= []);

export const foodHpBonus = player => effects(player).reduce((s, f) => s + (foodOf(f.id)?.hpBonus || 0), 0);
export const foodRegenBonus = player => effects(player).reduce((s, f) => s + (foodOf(f.id)?.regenBonus || 0), 0);
export const baseMaxHealth = () => CONFIG.player.maxHealth;

// max health = base + the active food bonuses; the health never exceeds it
export function applyMaxHealth(player) {
  const st = player.state; st.maxHealth = baseMaxHealth() + foodHpBonus(player);
  st.health = Math.min(st.health, st.maxHealth);
}

// Start (or refresh) a food's effect; the health rises by the bonus at once (only when the effect is new).
// → { refreshed } or { refused } (CONFIG.food.maxActive different foods already active), or null if the item is not food
export function eatFood(player, id) {
  const F = foodOf(id); if (!F) return null;
  const list = effects(player), on = list.find(f => f.id === id);
  if (on) { on.left = F.duration; return { refreshed: true }; }
  if (list.length >= CONFIG.food.maxActive) return { refused: true };   // different foods stack, up to maxActive of them
  list.push({ id, left: F.duration });
  applyMaxHealth(player);
  if (player.alive) player.state.health = Math.min(player.state.maxHealth, player.state.health + (F.hpBonus || 0));
  return { refreshed: false };
}

// Per frame of game time: count down, drop the expired effects.
export function updateFood(player, dt) {
  const list = effects(player); if (!list.length) return;
  let gone = false;
  for (const f of list) if ((f.left -= dt) <= 0) gone = true;
  if (gone) { player.state.food = list.filter(f => f.left > 0); applyMaxHealth(player); }
}

export function clearFood(player) { player.state.food = []; applyMaxHealth(player); }

// "10m", "9m" … and under a minute "45s"
export const formatLeft = s => s > 60 ? `${Math.ceil(s / 60)}m` : `${Math.max(0, Math.ceil(s))}s`;
