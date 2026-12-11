// Entity type registry: how a dynamic entity (spawned at runtime, not built with the world) is recreated from its saved record.
import { Enemy } from './Enemy.js';
import { NPC } from './NPC.js';
import { LootBag } from './LootBag.js';

export function registerEntityTypes(manager) {
  manager.registerType('enemy', (scene, id, rec) => new Enemy(scene, id, rec));
  manager.registerType('npc', (scene, id, rec) => new NPC(scene, id, rec));
  manager.registerType('loot', (scene, id, rec) => new LootBag(scene, id, rec));
}
