// Loot bag: a small sack on the ground holding item instances (dropped by dead enemies, or items the hero threw away).
// A dynamic entity: spawned at runtime, saved with its items, recreated from its record on load. Removed when empty.
// An enemy's bag has `expiresAt` (game time, its body's corpseTime after death): it sinks into the ground for the last
// sinkTime s and disappears with whatever is still in it. Bags the hero drops have none and stay.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { groundY } from '../world/worldData.js';
import { ITEM_MODELS, makePartFn } from '../items/models.js';
import { getItem, makeItem } from '../items/items.js';
import { gameState } from '../state/gameState.js';

const bagParts = makePartFn();   // one shared material set for every bag

export class LootBag extends Entity {
  constructor(scene, id, { x = 0, z = 0, rot = 0, items = [], expiresAt = null } = {}) {
    super('loot', id, { x, y: groundY(x, z), z, rot, items: items.map(i => ({ ...i })), expiresAt });
    this.dynamic = true; this.radius = .35; this.sink = 0;
    const g = new THREE.Group(); ITEM_MODELS.sack.build(bagParts.p, g); g.traverse(o => { o.castShadow = false; });   // small props cast no shadow
    g.userData.entity = this; scene.add(g); this.mesh = g;
  }
  get items() { return this.state.items; }
  get empty() { return !this.state.items.length; }
  get expires() { return this.state.expiresAt != null; }

  update() {
    const at = this.state.expiresAt; if (at == null) return;
    const left = at - gameState.time, L = CONFIG.loot;
    if (left <= 0) { this.manager?.remove(this); return; }
    this.sink = Math.max(0, 1 - left / L.sinkTime);
  }
  syncMesh() { super.syncMesh(); if (this.sink) this.mesh.position.y -= this.sink * CONFIG.loot.sinkDepth; }

  onStateLoaded() { this.state.y = groundY(this.state.x, this.state.z); this.state.items ||= []; this.state.expiresAt ??= null; this.sink = 0; }
  dispose() { super.dispose(); this.mesh?.traverse(o => o.geometry?.dispose()); }
}

// One item into a bag: stackables join a stack of the same kind.
export function addToBag(bag, inst) {
  const same = getItem(inst.id)?.stackable && bag.state.items.find(i => i.id === inst.id);
  if (same) same.n += inst.n; else bag.state.items.push({ ...inst });
}

// Put items into a bag at (x, z): an existing bag within CONFIG.inventory.bagMerge takes them, else a new one is spawned.
// expiresAt: game time when the bag disappears (an enemy's loot), or null (the hero's drops, kept). A bag only takes
// drops of its own kind, so the hero's items never land in a bag that will vanish.
export function dropIntoBag(scene, entities, x, z, items, { expiresAt = null } = {}) {
  items = items.filter(Boolean); if (!items.length) return null;
  const near = entities.near(x, z, CONFIG.inventory.bagMerge, { type: 'loot', filter: b => b.expires === (expiresAt != null) })[0];
  if (near) { for (const i of items) addToBag(near, i); return near; }
  const bag = new LootBag(scene, entities.newId('loot'), { x, z, rot: Math.random() * Math.PI * 2, expiresAt });
  for (const i of items) addToBag(bag, i);
  entities.add(bag); return bag;
}

// What a dead enemy leaves behind (runtime randomness): each worn equipment piece (armour, weapon, shield) only with
// CONFIG.loot.equipmentChance, otherwise it is destroyed; then every row of its loot table (data/loot.csv) on its own: it drops
// with `chance` (a chance of 1 is not rolled) and min … max pieces (rolled only when they differ); 0 pieces = nothing.
export function rollEnemyLoot(enemy) {
  const L = CONFIG.lootTables[enemy.def?.lootTable], out = [];
  if (!enemy.def) return out;
  for (const inst of Object.values(enemy.equipment || {})) if (inst && Math.random() < CONFIG.loot.equipmentChance) out.push({ ...inst });
  for (const r of L || []) {
    if (r.chance < 1 && !(Math.random() < r.chance)) continue;
    const n = r.max > r.min ? r.min + Math.floor(Math.random() * (r.max - r.min + 1)) : r.min;
    if (n > 0) out.push(makeItem(r.id, n));
  }
  return out.filter(Boolean);
}
