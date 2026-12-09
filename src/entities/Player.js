// The player entity: the hero. Saved record = gameState.player (position, rotation, health, max health, equipment);
// skills (gameState.skills) and the pack (gameState.inventory) belong to the hero too. The path, swing timer, combat
// target and animation are transient and reset on load.
// Death: the hero falls, and after CONFIG.player.respawnTime stands up again at the start with full health.
import { CONFIG } from '../config.js';
import { Fighter } from './Fighter.js';
import { updateHeroMovement } from '../hero/movement.js';
import { groundY } from '../nav/ground.js';
import { combatEvents } from '../utils/events.js';
import { makeEquipment } from '../items/items.js';
import { heroSkill } from '../combat/skills.js';

export class Player extends Fighter {
  constructor(scene) {
    const P = CONFIG.player;
    super(scene, 'player', 'player', { equipment: makeEquipment(P.equipment) }, { ...P, radius: .35, team: 'hero' });
    this.persistent = false;   // saved through gameState.player, not gameState.entities
    this.resetTransient();
  }

  resetTransient() {
    this.path = []; this.lastStep = 0; this.targetRot = this.state.rot;
    this.resetFighter();
  }

  skill(key) { return heroSkill(key); }

  get target() { return this.combat.target; }
  setTarget(e) { this.combat.target = e && e !== this && e.alive && e.hittable ? e : null; }   // the swing timer keeps its charge

  update(dt, t) {
    if (this.alive) updateHeroMovement(this, dt);   // walking, wading, turning (slowed while swinging and by the load)
    this.updateFighter(dt, t);
    if (!this.alive && this.deadT >= CONFIG.player.respawnTime) this.respawn();
  }

  respawn() {
    const s = this.spawn;
    this.state.dead = false; this.state.health = this.state.maxHealth;
    this.teleport(s.x, s.z, s.rot);
    combatEvents.emit('respawn', { entity: this });
  }

  // Jump straight to a point (debug teleport, respawn): no path, standing on the ground.
  teleport(x, z, rot = this.state.rot) {
    this.state.x = x; this.state.z = z; this.state.y = groundY(x, z); this.state.rot = rot;
    this.resetTransient();
  }

  onStateLoaded() { super.onStateLoaded(); this.resetTransient(); }
}
