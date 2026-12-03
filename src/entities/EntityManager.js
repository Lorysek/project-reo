// Entity manager: owns every entity, updates them each frame, answers spatial / type queries and
// binds their records into `gameState.entities` (the player's record is `gameState.player`).
import { gameState } from '../state/gameState.js';

export class EntityManager {
  constructor() {
    this.entities = new Map();   // id → entity, in insertion order
    this.player = null;
    this.factories = {};         // type → (id, record) => entity, for dynamic entities recreated from a save
    this._nextId = 1;
  }

  registerType(type, factory) { this.factories[type] = factory; }
  newId(type) { let id; do id = `${type}-${this._nextId++}`; while (this.entities.has(id)); return id; }

  add(e) {
    if (this.entities.has(e.id)) throw new Error(`Duplicate entity id ${e.id}`);
    this.entities.set(e.id, e); e.manager = this;
    if (e.type === 'player') { this.player = e; e.state = gameState.player = Object.assign(gameState.player, e.state); }
    else if (e.persistent) gameState.entities[e.id] = e.state;
    return e;
  }

  remove(eOrId) {
    const e = typeof eOrId === 'string' ? this.entities.get(eOrId) : eOrId; if (!e) return;
    this.entities.delete(e.id); e.dispose(); e.manager = null;
    if (gameState.entities[e.id] === e.state) delete gameState.entities[e.id];
    if (this.player === e) this.player = null;
  }

  get(id) { return this.entities.get(id); }
  all() { return [...this.entities.values()]; }
  get count() { return this.entities.size; }
  byType(type) { return this.all().filter(e => e.type === type); }

  // entities whose body is within `r` of (x, z): optional { type, alive, exclude, filter }; sorted by distance
  near(x, z, r, { type, alive = true, exclude, filter } = {}) {
    const out = [];
    for (const e of this.entities.values()) {
      if (e === exclude || (type && e.type !== type) || (alive && !e.alive) || (filter && !filter(e))) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d <= r + e.radius) out.push({ e, d });
    }
    return out.sort((a, b) => a.d - b.d).map(o => o.e);
  }

  update(dt, t) {
    for (const e of this.entities.values()) e.update(dt, t);
  }

  syncMeshes() {
    for (const e of this.entities.values()) e.syncMesh();
  }

  /* ---------- state binding (save / load) ---------- */
  // After `gameState` was replaced (load, new game): every entity takes its record from it.
  // World entities without a record go back to their spawn record; dynamic entities are rebuilt from their records.
  applyState(scene) {
    for (const e of this.all()) if (e.dynamic) this.remove(e);
    const records = gameState.entities; gameState.entities = {};
    for (const e of this.entities.values()) {
      if (e.type === 'player') { e.deserialize(gameState.player); gameState.player = e.state; continue; }
      e.deserialize(records[e.id]);
      if (e.persistent) gameState.entities[e.id] = e.state;
    }
    for (const [id, rec] of Object.entries(records)) {
      if (this.entities.has(id)) continue;
      const make = this.factories[rec.type];
      if (!make) { console.warn(`Save: no factory for entity type "${rec.type}" (${id}), skipped`); continue; }
      const e = make(scene, id, rec); e.dynamic = true; this.add(e); e.deserialize(rec); gameState.entities[id] = e.state;
    }
  }

  // Records for the save: the player always, other entities only if changed since the world was generated.
  serializeEntities() {
    const out = {};
    for (const e of this.entities.values()) if (e.type !== 'player' && e.persistent && e.isChanged()) out[e.id] = e.serialize();
    return out;
  }
}
