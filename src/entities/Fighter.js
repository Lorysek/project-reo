// Fighter: an entity with a character model, worn equipment and a swing timer (the Player and every Enemy).
// Saved: position, rotation, health, dead, equipment { head, chest, legs, weapon, shield (the left hand: a shield or an off-hand
// dualWield weapon) } (item instances).
// Transient: swing timer, stride phase, knockback, hit flash, shield raise, weapon raise (the visible wind-up), the fight-stance
// blend, and the sinking / fading of a body about to disappear (setVanish). The model is a skinned character animated by an
// AnimationMixer (hero/animator.js); hits and blocks trigger its reactions and a short animation hit-stop.
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { animateCharacter, buildCharacterModel, setEquipmentModel, setFlash, setSilhouette } from '../hero/model.js';
import { pBegin, pEnd } from '../debug/profiler.js';
import { aimAngle, createCombat, getWeapon, setWeapon, updateCombat } from '../combat/swing.js';
import { makeEquipment, offhandWeaponOf } from '../items/items.js';
import { groundY } from '../world/worldData.js';
import { cellOf, isFree } from '../nav/grid.js';

export class Fighter extends Entity {
  // stats = { maxHealth, regen, regenDelay, radius, look, team, damageScale? }; state.equipment = item instances by slot
  constructor(scene, type, id, state, stats) {
    super(type, id, { health: stats.maxHealth, maxHealth: stats.maxHealth, equipment: makeEquipment(), ...state });
    this.stats = stats; this.team = stats.team; this.hittable = true; this.radius = stats.radius ?? .4;
    this.parts = this.buildModel(scene, stats, id);
    this.mesh = this.parts.root; this.mesh.userData.entity = this;
    this.combat = createCombat(this.weaponId, offhandWeaponOf(this.equipment));
    setEquipmentModel(this.parts, this.equipment);
    this.resetFighter();
  }

  resetFighter() {
    Object.assign(this, { speed: 0, phase: 0, flash: 0, knock: null, sinceHurt: 99, deadT: this.state.dead ? 99 : 0, aimYaw: 0, blockT: 0, raise: 0, guard: 0, snapAnim: true });
    this.parts.anim.reset();
    this.setVanish(0);
    Object.assign(this.combat, createCombat(this.weaponId, offhandWeaponOf(this.equipment)));
  }

  buildModel(scene, stats) { return buildCharacterModel(scene, stats.look); }   // an Enemy may build an animal instead

  // Replace the character model with one built from another look (the hero's sex, hair …), dressed in the same equipment.
  rebuildModel(look) {
    const old = this.parts, parent = old.root.parent;
    parent?.remove(old.root); this.disposeModel(old);
    this.parts = buildCharacterModel(parent, look);
    this.mesh = this.parts.root; this.mesh.userData.entity = this;
    setEquipmentModel(this.parts, this.equipment);
    this.snapAnim = true;
  }

  get equipment() { return this.state.equipment; }
  get weaponId() { return this.state.equipment?.weapon?.id ?? null; }
  get weapon() { return getWeapon(this.weaponId); }
  get offhandId() { return offhandWeaponOf(this.equipment); }   // the left hand's weapon when dual-wielding, else null
  skill() { return 0; }                                // 0–100 by skill key (weapon class or 'blocking')

  // After the equipment record changed: weapon timer, weapon mesh and worn armour follow it.
  refreshEquipment() {
    if (this.combat.weapon !== this.weaponId || this.combat.offhand !== this.offhandId) setWeapon(this.combat, this.weaponId, this.offhandId);
    setEquipmentModel(this.parts, this.equipment);
  }

  onHit(hit) {
    if (!this.alive) return false;
    this.state.health = Math.max(0, this.state.health - (hit.damage || 0));
    this.flash = CONFIG.combat.flashTime; this.sinceHurt = 0;
    const kb = hit.knockback || 0, T = CONFIG.combat.knockbackTime;
    if (kb > 0) this.knock = { vx: hit.dirX * kb / T, vz: hit.dirZ * kb / T, t: T };
    if (this.state.health <= 0) this.die();
    // game feel: the target flinches (stronger for heavy blows) and both poses hold for a moment (animation only)
    const HS = CONFIG.animation.hitStop, stop = HS.hit + HS.heavy * (hit.weapon?.shake || 0);
    if (this.alive) this.parts.anim.hit(.7 + kb); this.parts.anim.hitStop(stop); hit.source?.parts?.anim.hitStop(stop);
    return true;
  }

  onBlock(b) {   // the shield (or a parry) took it: raise the shield; a shorter hold on both (damage that went through comes as onHit)
    this.blockT = CONFIG.combat.blockTime; this.sinceHurt = 0;
    this.parts.anim.block(); this.parts.anim.hitStop(CONFIG.animation.hitStop.block); b?.source?.parts?.anim.hitStop(CONFIG.animation.hitStop.block);
  }

  regenRate() { return this.stats.regen || 0; }   // health / s (the hero adds food bonuses)
  canRegen() { return true; }   // health regenerates after regenDelay s without being hurt (enemies: only out of a fight)

  die() { super.die(); this.deadT = 0; this.knock = null; this.blockT = 0; this.combat.target = null; this.combat.phase = 'idle'; }

  // Shared per-frame fighter work, called by subclasses after they moved: combat, knockback, regen, flash, animation.
  updateFighter(dt, t) {
    if (!this.alive) { this.deadT += dt; this.speed = 0; }
    else {
      pBegin('combat'); updateCombat(this, dt); pEnd();   // timed in debug mode
      this.applyKnockback(dt);
      this.separate();
      this.sinceHurt += dt; this.blockT = Math.max(0, this.blockT - dt);
      const S = this.stats;
      const rate = this.regenRate();
      if (rate && this.sinceHurt > S.regenDelay && this.canRegen() && this.state.health < this.state.maxHealth) this.state.health = Math.min(this.state.maxHealth, this.state.health + rate * dt);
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

  // Living fighters keep a small distance from each other (no stacking on one spot); off a rider by his animal's size.
  separate() {
    const sep = CONFIG.combat.separation;
    for (const o of this.manager.near(this.x, this.z, sep + CONFIG.riding.radius * 1.2, { exclude: this, filter: o => o instanceof Fighter })) {
      const min = o.riding ? Math.max(sep, o.radius + this.radius) : sep;
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz) || .01, push = (min - d) * (o.riding ? 1 : .5);   // a rider is not pushed back
      if (push > 0) this.tryMove(dx / d * push, dz / d * push);
    }
  }

  dispose() {   // removed for good (a despawned body): free this character's materials and its mixer (the geometry is shared)
    super.dispose(); this.disposeModel(this.parts);
  }
  disposeModel(P) {
    for (const m of Object.values(P.mats)) m.dispose(); P.sil?.dispose();
    P.anim.mixer.stopAllAction(); P.anim.mixer.uncacheRoot(P.root); P.skeleton.dispose();
  }

  // A body about to disappear: k = 0 (normal) … 1 (sunk sinkDepth into the ground and faded out).
  setVanish(k) {
    if (k === this.vanish) return; this.vanish = k;
    const m = this.parts.mats.merged; m.transparent = k > 0; m.opacity = 1 - k; m.depthWrite = k < .5; m.needsUpdate = true;
  }

  syncMesh() {
    this.mesh.position.set(this.state.x, this.state.y - (this.vanish || 0) * CONFIG.loot.sinkDepth, this.state.z);
    this.mesh.rotation.y = this.state.rot; this.mesh.visible = true;   // the dead stay as bodies
    setSilhouette(this.parts, this.alive);
  }

  onStateLoaded() {
    this.state.y = groundY(this.state.x, this.state.z);
    this.state.equipment = { ...makeEquipment(), ...this.state.equipment };
    this.refreshEquipment();
    this.resetFighter();
  }
}
