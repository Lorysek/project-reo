// Axe swing and hit resolution against the dummies.
import { CONFIG } from '../config.js';
import { angDiff } from '../utils/math.js';
import { groundY } from '../nav/ground.js';
import { dummies } from '../world/village.js';
import { hero } from './state.js';
import { spawnStraw } from './effects.js';

export function startAttack(point) {
  if (hero.cooldown > 0 || hero.attackT >= 0) return;
  if (point) { hero.targetRot = Math.atan2(point.x - hero.x, point.z - hero.z); hero.rot += angDiff(hero.rot, hero.targetRot) * .6; }
  hero.attackT = 0; hero.hitDone = false; hero.cooldown = CONFIG.hero.attackCooldown + CONFIG.hero.attackDuration;
}
export function resolveHit() {
  for (const d of dummies) { const dx = d.x - hero.x, dz = d.z - hero.z, dist = Math.hypot(dx, dz);
    if (dist > CONFIG.hero.attackRange + .4 || Math.abs(angDiff(hero.rot, Math.atan2(dx, dz))) > CONFIG.hero.attackArc) continue;
    d.flash = .18; d.wobT = 0; d.axis.set(dz, 0, -dx).normalize(); hero.hits++;
    spawnStraw(d.x - dx / dist * .3, groundY(d.x, d.z) + 1.3, d.z - dz / dist * .3, dx / dist, dz / dist); }
}
