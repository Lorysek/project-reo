// Food effects: eating a food item (stats.food { category, hpBonus, duration, regenBonus? }, items/items.js) starts its
// effect on the hero. The hero has one slot per food category (CONFIG.food.categories: maso, ovoce/zelenina, ostatní), so at
// most one active food per category and three in all:
//   - the same food as the active one of its category refreshes its timer (no extra health);
//   - a different food of the same category replaces it (the rest of the old effect is lost);
//   - foods of different categories stack (their bonuses add up).
// Active effects live in gameState.player.food as [{ id, left }] (s of game time left), kept in category order, so they are
// saved; they count down only while the game runs (main loop, not while paused). While active, each adds hpBonus to the max
// health and regenBonus to the regeneration. When one expires the max health drops back and the health is clamped. Death
// removes every effect (entities/Player.js).
import { CONFIG } from '../config.js';
import { foodOf } from './items.js';

const effects = player => (player.state.food ||= []);

export const FOOD_CATEGORIES = CONFIG.food.categories;   // [{ id, name }] in display order
const catIndex = id => { const k = FOOD_CATEGORIES.findIndex(c => c.id === foodOf(id)?.category); return k < 0 ? FOOD_CATEGORIES.length - 1 : k; };
export const foodCategory = id => FOOD_CATEGORIES[catIndex(id)];
// the active effect per category, in display order: [{ category, effect | null }]
export const foodSlots = player => FOOD_CATEGORIES.map((category, k) => ({ category, effect: effects(player).find(f => catIndex(f.id) === k) || null }));

export const foodHpBonus = player => effects(player).reduce((s, f) => s + (foodOf(f.id)?.hpBonus || 0), 0);
export const foodRegenBonus = player => effects(player).reduce((s, f) => s + (foodOf(f.id)?.regenBonus || 0), 0);
export const baseMaxHealth = () => CONFIG.player.maxHealth;

// max health = base + the active food bonuses; the health never exceeds it
export function applyMaxHealth(player) {
  const st = player.state; st.maxHealth = baseMaxHealth() + foodHpBonus(player);
  st.health = Math.min(st.health, st.maxHealth);
}

// One effect per category, in category order (also tidies a loaded record: of two foods of one category the one with more
// time left stays).
export function normalizeFood(player) {
  const best = new Map();
  for (const f of effects(player)) { if (!foodOf(f.id) || !(f.left > 0)) continue; const k = catIndex(f.id); if (!best.has(k) || f.left > best.get(k).left) best.set(k, f); }
  player.state.food = [...best.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]);
}

// Eat a food: refresh, replace or add its effect; a new effect raises the health by its bonus at once.
// → { refreshed } | { replaced: old food id } | { added }, or null if the item is not food
export function eatFood(player, id) {
  const F = foodOf(id); if (!F) return null;
  const k = catIndex(id), list = effects(player), on = list.find(f => catIndex(f.id) === k);
  if (on && on.id === id) { on.left = F.duration; return { refreshed: true }; }
  if (on) list.splice(list.indexOf(on), 1);
  list.push({ id, left: F.duration }); normalizeFood(player);
  applyMaxHealth(player);   // drops the replaced bonus (clamping the health), adds the new one to the max …
  if (player.alive) player.state.health = Math.min(player.state.maxHealth, player.state.health + (F.hpBonus || 0));   // … and to the health
  return on ? { replaced: on.id } : { added: true };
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
