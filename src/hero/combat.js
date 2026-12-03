// Axe swing and hit resolution through the entity system: every hittable entity in range and in the arc gets onHit().
import { CONFIG } from '../config.js';
import { angDiff } from '../utils/math.js';

export function startAttack(hero, point) {
  if (hero.cooldown > 0 || hero.attackT >= 0) return;
  if (point) { hero.targetRot = Math.atan2(point.x - hero.x, point.z - hero.z); hero.rot += angDiff(hero.rot, hero.targetRot) * .6; }
  hero.attackT = 0; hero.hitDone = false; hero.cooldown = CONFIG.hero.attackCooldown + CONFIG.hero.attackDuration;
}

// Entities the swing reaches: in range (centre within attackRange + 0.4, as before) and within the ±attackArc of the facing.
export function entitiesInSwing(hero) {
  const H = CONFIG.hero;
  return hero.manager.near(hero.x, hero.z, H.attackRange + .4, { exclude: hero, filter: e => e.hittable }).filter(e => {
    const dx = e.x - hero.x, dz = e.z - hero.z;
    return Math.hypot(dx, dz) <= H.attackRange + .4 && Math.abs(angDiff(hero.rot, Math.atan2(dx, dz))) <= H.attackArc;
  });
}

export function resolveHit(hero) {
  for (const e of entitiesInSwing(hero)) {
    const dx = e.x - hero.x, dz = e.z - hero.z, dist = Math.hypot(dx, dz) || 1;
    e.onHit({ source: hero, damage: CONFIG.hero.attackDamage, dirX: dx / dist, dirZ: dz / dist });
  }
}
