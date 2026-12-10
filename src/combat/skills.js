// Use-based skills with asymptotic growth: value = 100 × (1 − (1 − r)^n), where n counts successful uses.
// The hero's counters live in gameState.skills (saved); enemies have fixed values in their type data.
// Weapon skills (one per weapon class) count landed hits; Blocking counts successful blocks.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { combatEvents } from '../utils/events.js';

export const SKILL_KEYS = ['dagger', 'sword', 'axe', 'blocking'];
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

// The last value shown in a message, per skill (transient: reset to the current values after a load).
const round1 = v => Math.round(v * 10) / 10;
const shown = {};
export function resetSkillMessages() { for (const k of SKILL_KEYS) shown[k] = round1(heroSkill(k)); }

// One successful use for the hero. `cap`: no gain at or above this value (training dummies).
// Emits combatEvents 'skill' { key, name, value, gain } when the shown value rose by at least announceStep.
export function trainSkill(key, cap = Infinity) {
  if (!SKILL_KEYS.includes(key)) return false;
  if (heroSkill(key) >= cap) return false;
  gameState.skills[key] = (gameState.skills[key] || 0) + 1;
  const now = round1(heroSkill(key)); shown[key] ??= now;
  if (now - shown[key] >= CONFIG.skills.announceStep - 1e-6) {
    combatEvents.emit('skill', { key, name: skillName(key), value: now, gain: round1(now - shown[key]) });
    shown[key] = now;
  }
  return true;
}
