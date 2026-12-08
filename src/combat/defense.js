// Defenses against a landed hit: the shield block roll and armour by hit location.
// blockChance = shield.baseBlock + Blocking / 100 × shield.skillBonus (only with a shield equipped);
// location: chest 50 %, legs 30 %, head 20 % (head hits × 1.25 before reduction); reduction = AR / (AR + 10) of that location only.
import { CONFIG } from '../config.js';
import { armorRating, getItem } from '../items/items.js';

export function blockChance(fighter) {
  const sh = getItem(fighter.equipment?.shield?.id);
  if (!sh || sh.type !== 'shield') return 0;
  return sh.stats.baseBlock + (fighter.skill?.('blocking') ?? 0) / 100 * sh.stats.skillBonus;
}

export function rollLocation(r = Math.random()) {
  for (const [loc, p] of CONFIG.combat.hitLocations) { if (r < p) return loc; r -= p; }
  return 'chest';
}

export const armorAt = (fighter, location) => armorRating(fighter.equipment?.[location]);
export const armorReduction = ar => ar / (ar + CONFIG.combat.armorK);

export function damageAfterArmor(raw, location, ar) {
  const head = location === 'head' ? CONFIG.combat.headDamage : 1;
  return Math.max(1, Math.round(raw * head * (1 - armorReduction(ar))));
}
