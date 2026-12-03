// Hero movement along the path: slope-dependent speed, wading, turning.
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { LAY, WL } from '../world/constants.js';
import { groundY } from '../nav/ground.js';
import { spawnWadeSplash } from '../world/ford.js';
import { hero } from './state.js';
import { animateHero } from './model.js';
import { resolveHit } from './combat.js';

export function updateHero(dt, t) {
  const H = CONFIG.hero; hero.cooldown -= dt;
  if (hero.attackT >= 0) { hero.attackT += dt / H.attackDuration; if (!hero.hitDone && hero.attackT > .45) { hero.hitDone = true; resolveHit(); } if (hero.attackT >= 1) hero.attackT = -1; }
  let spd = 0;
  const wading = groundY(hero.x, hero.z) < WL - .05;                                                 // in the shallow ford, water up to the calves
  if (hero.path.length && hero.attackT < 0) {
    const wp0 = hero.path[0], d0 = Math.hypot(wp0.x - hero.x, wp0.z - hero.z) || 1;
    const ahead = .6, grade = (groundY(hero.x + (wp0.x - hero.x) / d0 * ahead, hero.z + (wp0.z - hero.z) / d0 * ahead) - groundY(hero.x, hero.z)) / ahead;
    spd = H.speed * clamp(1 - (grade > 0 ? grade * H.uphillSlow : grade * H.downhillFast), H.minSpeedFactor, H.maxSpeedFactor);   // slower uphill, faster downhill
    if (wading) spd = H.speed * LAY.ford.wadeSpeed;
    let step = spd * dt;
    while (step > 0 && hero.path.length) { const wp = hero.path[0], dx = wp.x - hero.x, dz = wp.z - hero.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) { hero.path.shift(); continue; } hero.targetRot = Math.atan2(dx, dz);
      if (d <= step) { hero.x = wp.x; hero.z = wp.z; step -= d; hero.path.shift(); } else { hero.x += dx / d * step; hero.z += dz / d * step; step = 0; } }
  }
  hero.y = groundY(hero.x, hero.z);
  hero.speed = lerp(hero.speed, spd, 1 - Math.exp(-dt * 12));
  hero.rot += angDiff(hero.rot, hero.targetRot) * Math.min(1, dt * H.turnSpeed);
  animateHero(dt, t);
  const stepN = Math.floor(hero.phase / Math.PI);                                                    // a splash + ripple ring with each step in the water
  if (wading && spd > 0 && stepN !== hero.lastStep) { const side = stepN % 2 ? .13 : -.13; spawnWadeSplash(hero.x + Math.cos(hero.rot) * side, hero.z - Math.sin(hero.rot) * side); }
  hero.lastStep = stepN;
  hero.root.position.set(hero.x, hero.y, hero.z); hero.root.rotation.y = hero.rot;
}
