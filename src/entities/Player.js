// The player entity: the hero. Saved record = gameState.player (position, rotation, health, max health);
// path, attack timers and animation phase are transient and reset on load.
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { buildHeroModel } from '../hero/model.js';
import { updateHeroMovement } from '../hero/movement.js';
import { groundY } from '../nav/ground.js';

export class Player extends Entity {
  constructor(scene) {
    super('player', 'player', { health: CONFIG.player.maxHealth, maxHealth: CONFIG.player.maxHealth });
    this.radius = .35;
    this.persistent = false;   // saved through gameState.player, not gameState.entities
    this.resetTransient();
    this.parts = buildHeroModel(scene);   // { root, body, torso, legs, arms, head }
    this.mesh = this.parts.root; this.mesh.userData.entity = this;
  }

  resetTransient() {
    Object.assign(this, { path: [], speed: 0, attackT: -1, cooldown: 0, hitDone: false, phase: 0, lastStep: 0, targetRot: this.state.rot });
  }

  update(dt, t) { updateHeroMovement(this, dt, t); }   // walking, wading, attack timing; animates the model too

  syncMesh() { super.syncMesh(); this.mesh.visible = true; }

  onHit(hit) {   // no damage sources exist yet; health stops at 0 (death is not handled yet)
    this.state.health = Math.max(0, this.state.health - (hit.damage || 0));
    return true;
  }

  // Jump straight to a point (debug teleport, load): no path, standing on the ground.
  teleport(x, z, rot = this.state.rot) {
    this.state.x = x; this.state.z = z; this.state.y = groundY(x, z); this.state.rot = rot;
    this.resetTransient();
  }

  onStateLoaded() {
    this.state.y = groundY(this.state.x, this.state.z);
    this.resetTransient();
  }
}
