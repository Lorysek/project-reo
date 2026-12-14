// Use-based skills with asymptotic growth: value = 100 × (1 − (1 − r)^n), where n counts successful uses.
// The hero's counters live in gameState.skills (saved); enemies have fixed values in their type data.
// Weapon skills (one per weapon class: Dýky, Meče, Sekery, Palcáty; two-handed weapons use their class's skill, both daggers of
// a dual-wield train Dýky) count landed hits; Blocking counts successful blocks.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { combatEvents } from '../utils/events.js';

export const SKILL_KEYS = ['dagger', 'sword', 'axe', 'mace', 'blocking'];
export const skillName = key => CONFIG.skills.names[key] || key;
export const skillRate = key => key === 'blocking' ? CONFIG.skills.blockingRate : CONFIG.skills.weaponRate;
export const skillValue = (n, r) => 100 * (1 - Math.pow(1 - r, Math.max(0, n || 0)));
export const heroSkill = key => key && SKILL_KEYS.includes(key) ? skillValue(gameState.skills[key], skillRate(key)) : 0;

// Effects of a weapon skill (linear in the skill value).
export const damageMultiplier = skill => 1 + skill * CONFIG.combat.damagePerSkill;
// Hit chance: baseHit at skill 0, rising linearly to 100 % at fullHitSkill and staying there (the same for every weapon class).
export const hitChanceAt = skill => {
  const C = CONFIG.combat; return Math.min(1, C.baseHit + (1 - C.baseHit) * Math.max(0, skill || 0) / C.fullHitSkill);
};

// The last whole number announced, per skill (transient: reset to the current values after a load).
const shown = {};
export function resetSkillMessages() { for (const k of SKILL_KEYS) shown[k] = Math.floor(heroSkill(k) + 1e-9); }

// One successful use for the hero. `cap`: no gain at or above this value (training dummies).
// Emits combatEvents 'skill' { key, name, value } only when the skill crosses a whole number (value = that whole number).
export function trainSkill(key, cap = Infinity) {
  if (!SKILL_KEYS.includes(key)) return false;
  if (heroSkill(key) >= cap) return false;
  gameState.skills[key] = (gameState.skills[key] || 0) + 1;
  const now = Math.floor(heroSkill(key) + 1e-9); shown[key] ??= now;
  if (now > shown[key]) { combatEvents.emit('skill', { key, name: skillName(key), value: now }); shown[key] = now; }
  return true;
}
