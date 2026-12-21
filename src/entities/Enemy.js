// Enemy: a fighter driven by an enemy definition (CONFIG.enemies, from data/enemies.csv: stats, skills, gear, speeds, AI
// ranges, loot table, look). state.enemyType is its kind (enemies.csv kind); member i of a spawn point uses the i-th row of the kind.
// It follows the same swing-timer rules as the hero: it recharges only within rechargeRange × reach of its target, its
// held swing strikes the moment the target is in reach, and it strikes while moving. It fights until it dies or loses the target by distance (no fleeing).
// Behaviour (enemies.csv behavior): aggressive = attacks the hero within aggroRange; defensive = never starts a fight;
// pack = aggressive, and when one member of a spawn point starts a fight the rest of it joins in. Every enemy fights back when
// the hero hits it (provoked: it chases until the hero is farther than loseRange).
// Animals (an animal look, CONFIG.animalLooks): an animal model (animals/) instead of a character, a natural attack
// (weapons.csv natural, not an item: no gear to drop) as its weapon, and their regeneration runs also in a fight.
// State machine: idle / patrol / chase / attack / dead. Enemies are spawned by spawn points (entities/spawners.js) as dynamic
// entities. Saved: position, health, AI state, home, wander radius, spawner, slot and member, equipment, time of death (diedAt,
// game time). A body sinks into the ground and is removed CONFIG.loot.corpseTime s after death.
import { CONFIG, enemyDef } from '../config.js';
import { gameState } from '../state/gameState.js';
import { Fighter } from './Fighter.js';
import { groundY } from '../world/worldData.js';
import { cellCenter, cellOf, nearestFree } from '../nav/grid.js';
import { findPath } from '../nav/pathfinding.js';
import { angDiff, lerp } from '../utils/math.js';
import { gap, moveFactor } from '../combat/swing.js';
import { makeEquipment } from '../items/items.js';
import { animateCharacter } from '../hero/model.js';
import { buildAnimalModel } from '../animals/index.js';

export const ENEMY_STATES = ['idle', 'patrol', 'chase', 'attack', 'dead'];
const rnd = (a, b) => a + Math.random() * (b - a);   // AI choices are runtime randomness, never the world stream

export class Enemy extends Fighter {
  // member: index in its spawner, picks the row of its kind (rows[member % n]); wander: patrol radius round home (from the spawner)
  constructor(scene, id, { x = 0, z = 0, rot = 0, enemyType = 'bandit', member, wander = 6, spawner = null, slot = 0 } = {}) {
    member ??= slot;   // saves before member was stored: the spawner slot is the member index
    const T = enemyDef(enemyType, member);
    super(scene, 'enemy', id, { x, y: groundY(x, z), z, rot, enemyType, member, ai: 'idle', homeX: x, homeZ: z, wander, spawner, slot, diedAt: null, equipment: makeEquipment(T.loadout) }, { ...T, team: 'enemies' });
    this.def = T;
    this.resetAI();
  }

  buildModel(scene, stats, id) { return stats.animal ? buildAnimalModel(scene, stats.species, stats.size, id) : super.buildModel(scene, stats); }
  get weaponId() { return super.weaponId ?? this.stats?.natural ?? null; }   // an animal's natural attack

  resetAI() { this.provoked = false; this.stateTime = 0; this.idleFor = rnd(...this.def.idleTime); this.goal = null; this.path = null; this.repathT = 0; this.targetRot = this.rot; }

  skill(key) { return this.def.skills?.[key] ?? 0; }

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
      enter() { const a = rnd(0, Math.PI * 2), r = rnd(0, this.state.wander ?? 6); this.goal = this.freePoint(this.state.homeX + Math.cos(a) * r, this.state.homeZ + Math.sin(a) * r); },
      update(dt) { if (this.wantsFight()) return this.setAI('chase'); return this.moveToward(this.goal, this.def.walkSpeed, dt) ? (this.setAI('idle'), 0) : 0; },
    },
    chase: {   // run at the target; the held swing fires on its own as soon as it is in reach
      enter() { this.combat.target = this.player(); if (this.def.behavior === 'pack') this.rallyPack(); },
      update(dt) {
        const p = this.combat.target;
        if (!p || !p.alive || this.distTo(p) > this.def.loseRange) { this.provoked = false; return this.setAI('patrol'); }
        if (gap(this, p) <= this.reach()) return this.setAI('attack');
        this.moveToward(p, this.def.runSpeed, dt, .5);
        return 0;
      },
    },
    attack: {   // stay in reach and keep facing the target; keep stepping in if it backs off
      update(dt) {
        const p = this.combat.target;
        if (!p || !p.alive) { this.provoked = false; return this.setAI('patrol'); }
        const g = gap(this, p);
        if (g > this.reach() + 1.2) return this.setAI('chase');
        if (g > this.reach() * .75) this.moveToward(p, this.def.walkSpeed * 1.4, dt, .5); else this.targetRot = Math.atan2(p.x - this.x, p.z - this.z);
        return g <= this.reach() ? 0 : 1;   // 1 = moving
      },
    },
    dead: { enter() { this.combat.target = null; this.path = null; }, update() { return 0; } },
  };

  update(dt, t) {
    if (!this.alive && this.state.ai !== 'dead') this.setAI('dead');
    if (!this.alive && this.updateCorpse()) return;
    if (this.alive && this.manager?.aiPaused) {   // the character window is open: hold still, keep breathing
      this.speed = 0; animateCharacter(this, dt, t, null); return;
    }
    if (this.alive) {
      this.stateTime += dt; this.moved = false;
      this.states[this.state.ai].update.call(this, dt);
      this.speed = lerp(this.speed, this.moved ? this.moveSpeed : 0, 1 - Math.exp(-dt * 10));
      this.rot += angDiff(this.rot, this.targetRot) * Math.min(1, dt * 10);
    }
    this.updateFighter(dt, t);
  }

  die() { super.die(); this.state.diedAt = gameState.time; this.setAI('dead'); }

  // hit by the hero: every enemy fights back (a defensive animal too), until the hero gets beyond its loseRange
  onHit(hit) {
    const landed = super.onHit(hit);
    if (landed && this.alive && hit.source && hit.source.team !== this.team) this.provoke();
    return landed;
  }
  provoke() {
    this.provoked = true;
    if (this.state.ai !== 'chase' && this.state.ai !== 'attack' && this.state.ai !== 'dead') this.setAI('chase');
  }
  // a pack member starts a fight: the living rest of its spawn point joins in
  rallyPack() {
    for (const o of this.manager?.byType('enemy') || []) if (o !== this && o.alive && o.state.spawner && o.state.spawner === this.state.spawner) o.provoke();
  }

  // The body sinks and fades for the last sinkTime s, then the entity is removed (corpseTime s after death). → removed?
  updateCorpse() {
    const L = CONFIG.loot, age = gameState.time - (this.state.diedAt ?? gameState.time);
    if (age >= L.corpseTime) { this.manager?.remove(this); return true; }
    this.setVanish(Math.max(0, (age - (L.corpseTime - L.sinkTime)) / L.sinkTime));
    return false;
  }

  // The target died or is gone (the hero fell): forget it and walk back home.
  loseTarget() {
    this.combat.target = null; this.provoked = false;
    if (this.state.ai === 'chase' || this.state.ai === 'attack') this.setAI('patrol');
  }
  canRegen() { const a = this.state.ai; return !!this.def.animal || a === 'idle' || a === 'patrol'; }   // animals: also in a fight

  /* ---------- helpers for the states ---------- */
  player() { return this.manager?.player || null; }
  reach() { return this.weapon.reach; }
  distTo(p) { return p ? Math.hypot(p.x - this.x, p.z - this.z) : Infinity; }
  wantsFight() {
    const p = this.player(); if (!p || !p.alive) return false;
    if (this.provoked) return this.distTo(p) <= this.def.loseRange;
    return this.def.behavior !== 'defensive' && this.distTo(p) <= this.def.sightRange;
  }
  freePoint(x, z) { const s = nearestFree(cellOf(x), cellOf(z), 8); return s ? { x: cellCenter(s[0]), z: cellCenter(s[1]) } : { x: this.x, z: this.z }; }

  // Walk toward p along an A* path (re-planned every repathInterval s), slowed while swinging; true once within `stop` units.
  moveToward(p, speed, dt, stop = .3) {
    if (!p) return true;
    if (Math.hypot(p.x - this.x, p.z - this.z) <= stop) return true;
    if ((this.repathT -= dt) <= 0 || !this.path) { this.repathT = this.def.repathInterval; this.path = findPath(this.x, this.z, p.x, p.z); }
    if (!this.path || !this.path.length) return true;
    const v = speed * moveFactor(this.combat);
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
    if (!ENEMY_STATES.includes(this.state.ai)) this.state.ai = 'idle';   // e.g. 'flee' from an older save
    if (this.state.dead) this.state.ai = 'dead';
    else if (this.state.ai === 'chase' || this.state.ai === 'attack') this.state.ai = 'idle';   // targets are not saved
  }
}
