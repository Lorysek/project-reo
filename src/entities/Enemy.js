// Enemy: a fighter driven by an enemy type from CONFIG.enemyTypes (stats, weapon, speeds, AI ranges, look).
// It follows the same swing-timer rules as the hero: its swing is held until the target is in reach, and it strikes
// while moving. State machine: idle / patrol / chase / attack / flee / dead. Saved: position, health, AI state, home.
import { CONFIG } from '../config.js';
import { Fighter } from './Fighter.js';
import { groundY } from '../nav/ground.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';
import { findPath } from '../nav/pathfinding.js';
import { angDiff, lerp } from '../utils/math.js';
import { gap, getWeapon } from '../combat/swing.js';

export const ENEMY_STATES = ['idle', 'patrol', 'chase', 'attack', 'flee', 'dead'];
const rnd = (a, b) => a + Math.random() * (b - a);   // AI choices are runtime randomness, never the world stream

export class Enemy extends Fighter {
  constructor(scene, id, { x = 0, z = 0, rot = 0, enemyType = 'bandit' } = {}) {
    const T = CONFIG.enemyTypes[enemyType] || Object.values(CONFIG.enemyTypes)[0];
    super(scene, 'enemy', id, { x, y: groundY(x, z), z, rot, enemyType, ai: 'idle', homeX: x, homeZ: z }, { ...T, team: 'enemies' });
    this.def = T;
    this.resetAI();
  }

  resetAI() { this.stateTime = 0; this.idleFor = rnd(...this.def.idleTime); this.goal = null; this.path = null; this.repathT = 0; this.targetRot = this.rot; }

  get aiState() { return this.state.ai; }
  setAI(name) {
    if (name === this.state.ai) return;
    this.states[this.state.ai].exit?.call(this);
    this.state.ai = name; this.stateTime = 0; this.path = null; this.repathT = 0;
    this.states[name].enter?.call(this);
  }

  /* ---------- the state machine ---------- */
  states = {
    idle: {
      enter() { this.combat.target = null; this.idleFor = rnd(...this.def.idleTime); },
      update() { if (this.wantsFight()) return this.setAI('chase'); if (this.stateTime > this.idleFor) this.setAI('patrol'); return 0; },
    },
    patrol: {   // wander to a point near home (also the way back home after a chase)
      enter() { const a = rnd(0, Math.PI * 2), r = rnd(0, this.def.patrolRadius); this.goal = this.freePoint(this.state.homeX + Math.cos(a) * r, this.state.homeZ + Math.sin(a) * r); },
      update(dt) { if (this.wantsFight()) return this.setAI('chase'); return this.moveToward(this.goal, this.def.walkSpeed, dt) ? (this.setAI('idle'), 0) : 0; },
    },
    chase: {   // run at the target; the held swing fires on its own as soon as it is in reach
      enter() { this.combat.target = this.player(); },
      update(dt) {
        const p = this.combat.target;
        if (!p || !p.alive || this.distTo(p) > this.def.loseRange) return this.setAI('patrol');
        if (this.shouldFlee()) return this.setAI('flee');
        if (gap(this, p) <= this.reach()) return this.setAI('attack');
        this.moveToward(p, this.def.runSpeed, dt, .5);
        return 0;
      },
    },
    attack: {   // stay in reach and keep facing the target; keep stepping in if it backs off
      update(dt) {
        const p = this.combat.target;
        if (!p || !p.alive) return this.setAI('patrol');
        if (this.shouldFlee()) return this.setAI('flee');
        const g = gap(this, p);
        if (g > this.reach() + 1.2) return this.setAI('chase');
        if (g > this.reach() * .75) this.moveToward(p, this.def.walkSpeed * 1.4, dt, .5); else this.targetRot = Math.atan2(p.x - this.x, p.z - this.z);
        return g <= this.reach() ? 0 : 1;   // 1 = moving
      },
    },
    flee: {   // run away from the attacker until far enough, then rest (health regenerates after regenDelay)
      enter() { this.fleeFrom = this.combat.target || this.player(); this.combat.target = null; },
      update(dt) {
        const f = this.fleeFrom;
        if (!f || !f.alive || this.distTo(f) > this.def.loseRange) return this.setAI('idle');
        if (!this.goal || (this.repathT <= 0 && Math.random() < .2)) {
          const dx = this.x - f.x, dz = this.z - f.z, d = Math.hypot(dx, dz) || 1;
          this.goal = this.freePoint(this.x + dx / d * 10, this.z + dz / d * 10); this.path = null;
        }
        if (this.moveToward(this.goal, this.def.runSpeed, dt)) this.goal = null;
        return 0;
      },
    },
    dead: { enter() { this.combat.target = null; this.path = null; }, update() { return 0; } },
  };

  update(dt, t) {
    if (!this.alive && this.state.ai !== 'dead') this.setAI('dead');
    if (this.alive) {
      this.stateTime += dt; this.moved = false;
      this.states[this.state.ai].update.call(this, dt);
      this.speed = lerp(this.speed, this.moved ? this.moveSpeed : 0, 1 - Math.exp(-dt * 10));
      this.rot += angDiff(this.rot, this.targetRot) * Math.min(1, dt * 10);
    }
    this.updateFighter(dt, t);
  }

  die() { super.die(); this.setAI('dead'); }
  canRegen() { const a = this.state.ai; return a === 'idle' || a === 'patrol' || a === 'flee'; }

  /* ---------- helpers for the states ---------- */
  player() { return this.manager?.player || null; }
  reach() { return getWeapon(this.state.weapon).reach; }
  distTo(p) { return p ? Math.hypot(p.x - this.x, p.z - this.z) : Infinity; }
  healthRatio() { return this.state.health / this.state.maxHealth; }
  shouldFlee() { return this.healthRatio() < this.def.fleeHealth; }
  wantsFight() { const p = this.player(); return !!p && p.alive && this.distTo(p) <= this.def.sightRange && this.healthRatio() >= this.def.recoverHealth; }
  freePoint(x, z) { const s = nearestFree(cellOf(x), cellOf(z), 8); return s ? { x: cellCenter(s[0]), z: cellCenter(s[1]) } : { x: this.x, z: this.z }; }

  // Walk toward p along an A* path (re-planned every repathInterval s), slowed while swinging; true once within `stop` units.
  moveToward(p, speed, dt, stop = .3) {
    if (!p) return true;
    if (Math.hypot(p.x - this.x, p.z - this.z) <= stop) return true;
    if ((this.repathT -= dt) <= 0 || !this.path) { this.repathT = this.def.repathInterval; this.path = findPath(this.x, this.z, p.x, p.z); }
    if (!this.path || !this.path.length) return true;
    const v = speed * (this.combat.phase === 'windup' || this.combat.phase === 'strike' ? CONFIG.combat.moveSlow : 1);
    let step = v * dt;
    while (step > 0 && this.path.length) {
      const wp = this.path[0], dx = wp.x - this.x, dz = wp.z - this.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) { this.path.shift(); continue; }
      this.targetRot = Math.atan2(dx, dz);
      if (d <= step) { this.x = wp.x; this.z = wp.z; step -= d; this.path.shift(); } else { this.x += dx / d * step; this.z += dz / d * step; step = 0; }
    }
    this.moved = true; this.moveSpeed = v;
    return !this.path.length;
  }

  onStateLoaded() {
    super.onStateLoaded(); this.resetAI();
    if (!ENEMY_STATES.includes(this.state.ai)) this.state.ai = 'idle';
    if (this.state.dead) this.state.ai = 'dead';
    else if (this.state.ai === 'chase' || this.state.ai === 'attack' || this.state.ai === 'flee') this.state.ai = 'idle';   // targets are not saved
  }
}
