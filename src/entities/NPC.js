// NPC placeholder: no model and none placed in the world yet. interact(player) is the hook for dialogue,
// trading or quests; the number of conversations is saved.
import { Entity } from './Entity.js';
import { groundY } from '../nav/ground.js';

export class NPC extends Entity {
  constructor(id, { x = 0, z = 0, rot = 0, name = 'Villager', dialogue = null } = {}) {
    super('npc', id, { x, y: groundY(x, z), z, rot, health: 1, maxHealth: 1, name, dialogue, talks: 0 });
    this.radius = .4;
    this.onInteract = null;   // optional (npc, player) => result; set by quest / dialogue code later
  }

  interact(player) {
    if (!this.alive) return null;
    this.state.talks++;
    if (player) this.rot = Math.atan2(player.x - this.x, player.z - this.z);
    return this.onInteract ? this.onInteract(this, player) : { name: this.state.name, dialogue: this.state.dialogue };
  }
}
