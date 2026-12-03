// Enemy placeholder: no model and none placed in the world yet. It has a state-machine skeleton
// (idle / patrol / chase / attack / dead) with basic transitions and A* movement, to be filled in later. The current AI state is saved.
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { groundY } from '../nav/ground.js';
import { findPath } from '../nav/pathfinding.js';

export const ENEMY_STATES = ['idle', 'patrol', 'chase', 'attack', 'dead'];

export class Enemy extends Entity {
  constructor(id, { x = 0, z = 0, rot = 0, kind = 'raider' } = {}) {
    const E = CONFIG.enemy;
    super('enemy', id, { x, y: groundY(x, z), z, rot, health: E.maxHealth, maxHealth: E.maxHealth, kind, ai: 'idle', homeX: x, homeZ: z });
    this.hittable = true; this.radius = .4;
    this.stateTime = 0; this.target = null; this.goal = null; this.path = null; this.repathT = 0; this.attackCooldown = 0;   // transient
  }

  get aiState() { return this.state.ai; }
  setAI(name) {
    if (name === this.state.ai) return;
    this.states[this.state.ai].exit?.call(this);
    this.state.ai = name; this.stateTime = 0;
    this.states[name].enter?.call(this);
  }

  // Each state: optional enter / exit, and update(dt) that may switch state. Movement and attacks are stubs.
  states = {
    idle: {
      update() { if (this.seesPlayer()) return this.setAI('chase'); if (this.stateTime > CONFIG.enemy.idleTime) this.setAI('patrol'); },
    },
    patrol: {
      enter() { const a = Math.random() * Math.PI * 2, r = Math.random() * CONFIG.enemy.patrolRadius; this.goal = { x: this.state.homeX + Math.cos(a) * r, z: this.state.homeZ + Math.sin(a) * r }; },
      update(dt) { if (this.seesPlayer()) return this.setAI('chase'); if (this.moveToward(this.goal, CONFIG.enemy.walkSpeed, dt)) this.setAI('idle'); },
    },
    chase: {
      update(dt) {
        const p = this.manager?.player, d = this.distTo(p);
        if (!p || d > CONFIG.enemy.loseRange) return this.setAI('idle');
        if (d <= CONFIG.enemy.attackRange) return this.setAI('attack');
        this.moveToward(p, CONFIG.enemy.runSpeed, dt);
      },
    },
    attack: {
      update(dt) {
        const p = this.manager?.player;
        if (!p || this.distTo(p) > CONFIG.enemy.attackRange * 1.2) return this.setAI('chase');
        this.faceToward(p); this.attackCooldown -= dt;
        if (this.attackCooldown <= 0) { this.attackCooldown = CONFIG.enemy.attackCooldown; p.onHit({ source: this, damage: CONFIG.enemy.damage, dirX: Math.sin(this.rot), dirZ: Math.cos(this.rot) }); }
      },
    },
    dead: { enter() { this.state.dead = true; this.path = null; }, update() {} },
  };

  update(dt) {
    if (!this.alive && this.state.ai !== 'dead') this.setAI('dead');
    this.stateTime += dt;
    this.states[this.state.ai].update.call(this, dt);
  }

  die() { super.die(); this.setAI('dead'); }

  /* ---------- helpers for the states ---------- */
  distTo(p) { return p ? Math.hypot(p.x - this.x, p.z - this.z) : Infinity; }
  seesPlayer() { const p = this.manager?.player; return !!p && p.alive && this.distTo(p) <= CONFIG.enemy.sightRange; }
  faceToward(p) { this.rot = Math.atan2(p.x - this.x, p.z - this.z); }
  // Walk toward p along an A* path over the walk grid (re-planned every repathInterval s); true once arrived or unreachable.
  moveToward(p, speed, dt) {
    if (!p) return true;
    if (Math.hypot(p.x - this.x, p.z - this.z) < .3) return true;
    if ((this.repathT -= dt) <= 0 || !this.path) { this.repathT = CONFIG.enemy.repathInterval; this.path = findPath(this.x, this.z, p.x, p.z); }
    if (!this.path || !this.path.length) return true;
    let step = speed * dt;
    while (step > 0 && this.path.length) {
      const wp = this.path[0], dx = wp.x - this.x, dz = wp.z - this.z, d = Math.hypot(dx, dz);
      if (d < 1e-3) { this.path.shift(); continue; }
      this.rot = Math.atan2(dx, dz);
      if (d <= step) { this.x = wp.x; this.z = wp.z; step -= d; this.path.shift(); } else { this.x += dx / d * step; this.z += dz / d * step; step = 0; }
    }
    this.y = groundY(this.x, this.z);
    return !this.path.length;
  }

  onStateLoaded() { this.stateTime = 0; this.target = null; this.goal = null; this.path = null; this.repathT = 0; this.attackCooldown = 0; if (!ENEMY_STATES.includes(this.state.ai)) this.state.ai = 'idle'; }
}
