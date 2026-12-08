// Fighter: an entity with a character model, a weapon and a swing timer (the Player and every Enemy).
// Saved: position, rotation, health, dead, weapon. Transient: swing timer, walk cycle, knockback, hit flash.
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { animateCharacter, buildCharacterModel, setFlash, setSilhouette, setWeaponModel } from '../hero/model.js';
import { aimAngle, createCombat, setWeapon, updateCombat } from '../combat/swing.js';
import { groundY } from '../nav/ground.js';
import { cellOf, isFree } from '../nav/grid.js';

export class Fighter extends Entity {
  // stats = { maxHealth, weapon, attack, defense, regen, regenDelay, radius, look, team }
  constructor(scene, type, id, state, stats) {
    super(type, id, { health: stats.maxHealth, maxHealth: stats.maxHealth, weapon: stats.weapon, ...state });
    this.stats = stats; this.team = stats.team; this.hittable = true; this.radius = stats.radius ?? .4;
    this.parts = buildCharacterModel(scene, stats.look);
    this.mesh = this.parts.root; this.mesh.userData.entity = this;
    this.combat = createCombat(this.state.weapon, stats.attack, stats.defense);
    setWeaponModel(this.parts, this.state.weapon);
    this.resetFighter();
  }

  resetFighter() {
    Object.assign(this, { speed: 0, phase: 0, flash: 0, knock: null, sinceHurt: 99, deadT: this.state.dead ? 99 : 0, aimYaw: 0 });
    const c = this.combat; Object.assign(c, createCombat(this.state.weapon, c.attack, c.defense));
  }

  get weaponId() { return this.state.weapon; }
  equip(id) {
    if (!CONFIG.weapons[id]) return false;
    this.state.weapon = id; setWeapon(this.combat, id); setWeaponModel(this.parts, id);
    return true;
  }

  onHit(hit) {
    if (!this.alive) return false;
    this.state.health = Math.max(0, this.state.health - (hit.damage || 0));
    this.flash = CONFIG.combat.flashTime; this.sinceHurt = 0;
    const kb = hit.knockback || 0, T = CONFIG.combat.knockbackTime;
    if (kb > 0) this.knock = { vx: hit.dirX * kb / T, vz: hit.dirZ * kb / T, t: T };
    if (this.state.health <= 0) this.die();
    return true;
  }

  canRegen() { return true; }   // health regenerates after regenDelay s without being hurt (enemies: only out of a fight)

  die() { super.die(); this.deadT = 0; this.knock = null; this.combat.target = null; this.combat.phase = 'idle'; this.combat.freeReq = null; }

  // Shared per-frame fighter work, called by subclasses after they moved: combat, knockback, regen, flash, animation.
  updateFighter(dt, t) {
    if (!this.alive) { this.deadT += dt; this.speed = 0; }
    else {
      updateCombat(this, dt);
      this.applyKnockback(dt);
      this.separate();
      this.sinceHurt += dt;
      const S = this.stats;
      if (S.regen && this.sinceHurt > S.regenDelay && this.canRegen() && this.state.health < this.state.maxHealth) this.state.health = Math.min(this.state.maxHealth, this.state.health + S.regen * dt);
    }
    this.flash = Math.max(0, this.flash - dt); setFlash(this.parts, this.flash);
    this.state.y = groundY(this.x, this.z);
    animateCharacter(this, dt, t, this.alive ? aimAngle(this) : null);
  }

  // Move by (dx, dz) only onto walkable cells (axis by axis, so a push along a wall slides).
  tryMove(dx, dz) {
    const nx = this.x + dx, nz = this.z + dz;
    if (isFree(cellOf(nx), cellOf(nz))) { this.x = nx; this.z = nz; return true; }
    if (dx && isFree(cellOf(nx), cellOf(this.z))) { this.x = nx; return true; }
    if (dz && isFree(cellOf(this.x), cellOf(nz))) { this.z = nz; return true; }
    return false;
  }

  applyKnockback(dt) {
    const k = this.knock; if (!k) return;
    const s = Math.min(dt, k.t); this.tryMove(k.vx * s, k.vz * s);
    if ((k.t -= dt) <= 0) this.knock = null;
  }

  // Living fighters keep a small distance from each other (no stacking on one spot).
  separate() {
    const min = CONFIG.combat.separation;
    for (const o of this.manager.near(this.x, this.z, min, { exclude: this, filter: o => o instanceof Fighter })) {
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz) || .01, push = (min - d) * .5;
      if (push > 0) this.tryMove(dx / d * push, dz / d * push);
    }
  }

  syncMesh() {
    this.mesh.position.set(this.state.x, this.state.y, this.state.z);
    this.mesh.rotation.y = this.state.rot; this.mesh.visible = true;   // the dead stay as bodies
    setSilhouette(this.parts, this.alive);
  }

  onStateLoaded() {
    this.state.y = groundY(this.state.x, this.state.z);
    if (this.combat.weapon !== this.state.weapon) setWeaponModel(this.parts, this.state.weapon);
    this.resetFighter();
  }
}
