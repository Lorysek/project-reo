// Hero movement along the path: slope-dependent speed, wading, turning. `hero` is the Player entity.
// Fighting never stops the hero: a swing's wind-up and strike only slow him (CONFIG.combat.moveSlow), and so does a heavy load.
// Standing still with a target, he turns to face it; while walking the legs follow the path and the torso aims.
import { CONFIG } from '../config.js';
import { angDiff, clamp, lerp } from '../utils/math.js';
import { LAY, WL } from '../world/constants.js';
import { groundY } from '../nav/ground.js';
import { spawnWadeSplash } from '../world/ford.js';
import { aimAngle, moveFactor } from '../combat/swing.js';
import { loadSpeedFactor } from '../items/inventory.js';

export function updateHeroMovement(hero, dt) {
  const H = CONFIG.hero;
  let spd = 0;
  const wading = groundY(hero.x, hero.z) < WL - .05;                                                 // in the shallow ford, water up to the calves
  if (hero.path.length) {
    const wp0 = hero.path[0], d0 = Math.hypot(wp0.x - hero.x, wp0.z - hero.z) || 1;
    const ahead = .6, grade = (groundY(hero.x + (wp0.x - hero.x) / d0 * ahead, hero.z + (wp0.z - hero.z) / d0 * ahead) - groundY(hero.x, hero.z)) / ahead;
    spd = H.speed * clamp(1 - (grade > 0 ? grade * H.uphillSlow : grade * H.downhillFast), H.minSpeedFactor, H.maxSpeedFactor);   // slower uphill, faster downhill
    if (wading) spd = H.speed * LAY.ford.wadeSpeed;
    spd *= moveFactor(hero.combat) * loadSpeedFactor();   // swinging and the carried load slow him down
    let step = spd * dt;
    while (step > 0 && hero.path.length) { const wp = hero.path[0], dx = wp.x - hero.x, dz = wp.z - hero.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) { hero.path.shift(); continue; } hero.targetRot = Math.atan2(dx, dz);
      if (d <= step) { hero.x = wp.x; hero.z = wp.z; step -= d; hero.path.shift(); } else { hero.x += dx / d * step; hero.z += dz / d * step; step = 0; } }
  } else { const aim = aimAngle(hero); if (aim !== null) hero.targetRot = aim; }
  hero.speed = lerp(hero.speed, spd, 1 - Math.exp(-dt * 12));
  hero.rot += angDiff(hero.rot, hero.targetRot) * Math.min(1, dt * H.turnSpeed);
  const stepN = Math.floor(hero.phase / Math.PI);                                                    // a splash + ripple ring with each step in the water
  if (wading && spd > 0 && stepN !== hero.lastStep) { const side = stepN % 2 ? .13 : -.13; spawnWadeSplash(hero.x + Math.cos(hero.rot) * side, hero.z - Math.sin(hero.rot) * side); }
  hero.lastStep = stepN;
}
