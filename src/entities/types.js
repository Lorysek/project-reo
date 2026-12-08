// Entity type registry: how a dynamic entity (spawned at runtime, not built with the world) is recreated from its saved record.
import { Enemy } from './Enemy.js';
import { NPC } from './NPC.js';

export function registerEntityTypes(manager) {
  manager.registerType('enemy', (scene, id, rec) => new Enemy(scene, id, rec));
  manager.registerType('npc', (scene, id, rec) => new NPC(id, rec));
}
