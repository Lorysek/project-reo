// Defenses against a landed hit: the block roll and armour by hit location.
// blockChance = shield.baseBlock + Blocking / 100 × shield.skillBonus (with a shield) + the wielded weapon's parryBonus (also
// without a shield, e.g. a two-handed sword), at most combat.maxBlock; none during the recovery after the defender's own strike;
// a blocked hit still lets the attacker's blockedDamage × (1 − shield.breakResist) through (a parry: breakResist 0);
// location: chest 50 %, legs 30 %, head 20 % (head hits × 1.25 before reduction); reduction = effAR / (effAR + armorK) of that
// location only, effAR = AR × (1 − the attacker weapon's armorPen). An animal's natural armour (enemies.csv naturalAR) adds to
// the AR of every location; its toughness is then taken off every hit (a hit still does at least 1).
import { CONFIG } from '../config.js';
import { armorRating, getItem } from '../items/items.js';

export const hasShield = fighter => getItem(fighter.equipment?.shield?.id)?.type === 'shield';
// the share of the damage a blocked hit still deals: the attacker weapon's blockedDamage, less what the shield stops
export const shieldBreakResist = fighter => { const s = getItem(fighter.equipment?.shield?.id); return s?.type === 'shield' ? s.stats.breakResist || 0 : 0; };
export const throughBlock = (W, fighter) => (W.blockedDamage || 0) * (1 - shieldBreakResist(fighter));
export const effectiveAR = (ar, armorPen = 0) => ar * (1 - armorPen);

export function blockChance(fighter, live = true) {   // live = false: the chance itself (the character window), ignoring the recovery
  if (live && fighter.combat?.recover > 0) return 0;   // still following through his own strike
  const sh = getItem(fighter.equipment?.shield?.id), w = getItem(fighter.equipment?.weapon?.id);
  const shield = sh?.type === 'shield' ? sh.stats.baseBlock + (fighter.skill?.('blocking') ?? 0) / 100 * sh.stats.skillBonus : 0;
  const parry = w?.type === 'weapon' ? w.stats.parryBonus || 0 : 0;
  return Math.min(CONFIG.combat.maxBlock, shield + parry);
}

export function rollLocation(r = Math.random()) {
  for (const [loc, p] of CONFIG.combat.hitLocations) { if (r < p) return loc; r -= p; }
  return 'chest';
}

export const armorAt = (fighter, location) => armorRating(fighter.equipment?.[location]) + (fighter.stats?.naturalAR || 0);
export const armorReduction = ar => ar / (ar + CONFIG.combat.armorK);

export function damageAfterArmor(raw, location, ar, toughness = 0) {
  const head = location === 'head' ? CONFIG.combat.headDamage : 1;
  return Math.max(1, Math.round(raw * head * (1 - armorReduction(ar)) - toughness));
}
