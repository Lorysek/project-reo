// The player entity: the hero. Saved record = gameState.player (position, rotation, health, max health (base + food, items/food.js),
// active food effects, equipment, sex, name,
// appearance: the low-poly model is rebuilt from them when they change, see applyAppearance);
// skills (gameState.skills) and the pack (gameState.inventory) belong to the hero too. The path, swing timer, combat
// target and animation are transient and reset on load.
// Riding (entities/Mount.js, mount/riding.js): gameState.player.mount = the ridden animal's id. startMount / startDismount
// play the short mount-up / step-down (rideK 0 … 1, CONFIG.riding mountTime / dismountTime; no walking meanwhile); while
// mounted the hero's position is the animal's (drive), the body radius grows (enemies keep off the animal), blows do not push
// him, and the animal's damageReduction cuts the damage after the armour (combat/swing.js). Death throws the rider off.
// Death (CONFIG.death): the hero falls, the screen fades to black (ui/deathScreen.js), and the hero wakes up at the
// respawn point of the settlement nearest to the place of death with `death.health` × the base max health (death removes food), keeping the equipment
// and the pack. Enemies drop the hero as their target (entities/Enemy.js).
import { CONFIG } from '../config.js';
import { Fighter } from './Fighter.js';
import { updateHeroMovement } from '../hero/movement.js';
import { groundY } from '../world/worldData.js';
import { combatEvents } from '../utils/events.js';
import { makeEquipment } from '../items/items.js';
import { defaultHero } from '../state/gameState.js';
import { heroSkill } from '../combat/skills.js';
import { nearestSettlement } from '../world/settlements.js';
import { applyMaxHealth, clearFood, foodRegenBonus, normalizeFood } from '../items/food.js';

const wakeAfter = () => { const D = CONFIG.death; return D.fadeDelay + D.fadeTime + D.holdTime; };

export class Player extends Fighter {
  constructor(scene) {
    const P = CONFIG.player;
    super(scene, 'player', 'player', { equipment: makeEquipment(P.equipment), ...defaultHero() }, { ...P, radius: .35, team: 'hero' });
    this.lookKey = '';
    this.persistent = false;   // saved through gameState.player, not gameState.entities
    this.resetTransient();
  }

  resetTransient() {
    this.path = []; this.lastStep = 0; this.targetRot = this.state.rot;
    this.resetFighter();
    // riding: the animal of a running mount-up / step-down (or the ridden one), its progress, where the hero stands on foot
    this.rideMount = this.riding; this.rideDir = 0; this.rideT = 1; this.rideK = this.rideMount ? 1 : 0; this.rideStand = null;
    this.radius = this.rideMount ? CONFIG.riding.radius * this.rideMount.def.scale : this.stats.radius;
  }

  // the ridden animal (a Mount entity) or null
  get riding() { const id = this.state.mount; return id && this.manager ? this.manager.get(id) || null : null; }
  get damageReduction() { return this.riding?.def.damageReduction || 0; }   // after armour: damage × (1 − dr)
  get mounting() { return this.rideDir !== 0; }   // a mount-up or step-down is playing

  // Climb onto an animal (within reach, checked by the caller): it is untied, the hero takes its place over mountTime.
  startMount(m) {
    if (!this.alive || this.mounting || this.riding || m.rider) return false;
    this.path.length = 0; this.rideStand = { x: this.x, y: this.y, z: this.z, rot: this.rot };
    m.state.tied = null; m.state.walkTo = null; m.path = null;
    this.state.mount = m.id; this.rideMount = m; this.rideDir = 1; this.rideT = 0;
    this.x = m.x; this.z = m.z; this.rot = this.targetRot = m.rot; this.radius = CONFIG.riding.radius * m.def.scale;
    return true;
  }
  // Step down to (x, z) beside the animal (the caller found free ground there): the hero is on foot there at once (logic),
  // the model climbs down over dismountTime.
  startDismount(x, z) {
    const m = this.riding; if (!m || this.mounting) return false;
    this.path.length = 0; this.state.mount = null; this.rideMount = m; this.rideDir = -1; this.rideT = 0;
    this.x = x; this.z = z; this.state.y = groundY(x, z); this.rideStand = { x, y: this.state.y, z, rot: m.rot }; this.radius = this.stats.radius;
    m.speed = 0;
    return true;
  }
  updateRide(dt) {
    if (!this.rideDir) return;
    const T = this.rideDir > 0 ? CONFIG.riding.mountTime : CONFIG.riding.dismountTime;
    this.rideT = Math.min(1, this.rideT + dt / T); const s = this.rideT * this.rideT * (3 - 2 * this.rideT);
    this.rideK = this.rideDir > 0 ? s : 1 - s;
    if (this.rideT >= 1) { if (this.rideDir < 0) this.rideMount = null; this.rideDir = 0; this.rideStand = null; }
  }

  skill(key) { return heroSkill(key); }
  regenRate() { return super.regenRate() + foodRegenBonus(this); }
  die() {   // death removes every food effect (max health back to the base) and throws the rider off
    super.die(); clearFood(this);
    if (this.riding) { const m = this.riding; this.state.mount = null; this.rideMount = null; this.rideDir = 0; this.rideK = 0; this.radius = this.stats.radius; m.speed = 0;
      const a = m.rot + Math.PI / 2; this.tryMove(Math.sin(a) * CONFIG.riding.side * m.def.scale, Math.cos(a) * CONFIG.riding.side * m.def.scale); }
  }
  applyKnockback(dt) { if (this.riding) this.knock = null; else super.applyKnockback(dt); }   // a rider is not pushed by blows
  separate() { if (!this.riding) super.separate(); }

  get target() { return this.combat.target; }
  setTarget(e) { this.combat.target = e && e !== this && e.alive && e.hittable ? e : null; }   // the swing timer keeps its charge

  update(dt, t) {
    this.updateRide(dt);
    if (this.alive && !this.mounting) updateHeroMovement(this, dt);   // walking, wading, turning (slowed while swinging and by the load)
    else this.speed = 0;
    this.riding?.drive(dt, this);   // the animal under the hero goes where he goes (its gait follows his speed)
    this.updateFighter(dt, t);
    if (!this.alive && this.deadT >= wakeAfter()) this.respawn();
  }

  // Wake up at the settlement nearest to where the hero fell (the start point if there is none), wounded.
  respawn() {
    const s = nearestSettlement(this.x, this.z), p = s ? s.respawn : this.spawn;
    this.state.dead = false; this.state.health = Math.max(1, Math.round(this.state.maxHealth * CONFIG.death.health));
    this.teleport(p.x, p.z, this.spawn.rot);
    combatEvents.emit('respawn', { entity: this, settlement: s });
  }

  // Jump straight to a point (debug teleport, respawn): no path, standing on the ground.
  teleport(x, z, rot = this.state.rot) {
    const m = this.riding; if (m) Object.assign(m.state, { x, z, y: groundY(x, z), rot });   // the ridden animal comes along
    this.state.x = x; this.state.z = z; this.state.y = groundY(x, z); this.state.rot = rot;
    this.resetTransient();
  }

  // The hero's identity from the record, completed with the defaults (sex, name, appearance { hairColor, hairStyle, beard }).
  get hero() {
    const st = this.state, d = defaultHero(st.sex === 'female' ? 'female' : 'male'), a = { ...d.appearance, ...st.appearance };
    const styles = CONFIG.character.sexes[d.sex].hairStyles.map(h => h[0]);
    if (!styles.includes(a.hairStyle)) a.hairStyle = styles[0];
    if (d.sex === 'female') a.beard = false;
    return { sex: d.sex, name: (st.name || d.name).slice(0, CONFIG.character.nameMax), appearance: a };
  }
  get name() { return this.hero.name; }
  get look() { const h = this.hero; return { ...CONFIG.player.look, sex: h.sex, hair: h.appearance.hairColor, hairStyle: h.appearance.hairStyle, beard: h.appearance.beard }; }

  // Rebuild the low-poly model when the sex or appearance changed (new game, load).
  applyAppearance() {
    const look = this.look, key = JSON.stringify(look);
    if (key === this.lookKey) return false;
    this.lookKey = key; this.rebuildModel(look); this.syncMesh(); return true;
  }

  // the rider's model sits in the saddle (hero/animator.js placed it: rideRoot); on foot as every fighter
  syncMesh() {
    super.syncMesh();
    const R = this.parts.anim.rideRoot; if (this.rideK > 0 && R && this.alive) { this.mesh.position.copy(R.position); this.mesh.quaternion.copy(R.quaternion); }
  }

  onStateLoaded() { this.state.mount ??= null; if (this.state.mount && !(this.manager?.get(this.state.mount)?.type === 'mount')) this.state.mount = null; super.onStateLoaded(); this.state.food ||= []; normalizeFood(this); applyMaxHealth(this); this.applyAppearance(); this.resetTransient(); }
}
