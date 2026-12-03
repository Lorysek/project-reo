// Base entity: an id, a type, a plain state record (position, rotation, health …) and an optional mesh.
// The record is JSON data that lives in `gameState`; the mesh is only a view of it, synced every frame.

/* =====================================================================
   ENTITY
   state = { type, x, y, z, rot, health, maxHealth, dead, ...subclass fields }
   - update(dt, t)   per-frame logic, writes into `state`
   - syncMesh()      copies `state` onto the mesh (position, rotation, visibility)
   - onHit(hit)      hit = { source, damage, dirX, dirZ }; returns true if the hit landed
   - serialize()     → a copy of the record (plain JSON)
   - deserialize(d)  replaces the record (missing fields fall back to the spawn record)
   ===================================================================== */
export class Entity {
  constructor(type, id, state = {}) {
    this.id = id;
    this.type = type;
    this.mesh = null;
    this.manager = null;            // set by EntityManager.add
    this.hittable = false;          // can the hero's attack hit it?
    this.radius = .4;               // body radius for hit and proximity queries
    this.persistent = true;         // does its record go into the save?
    this.dynamic = false;           // spawned at runtime (recreated from its record on load) rather than built with the world
    this.state = { type, x: 0, y: 0, z: 0, rot: 0, health: 1, maxHealth: 1, dead: false, ...state };
    this.spawn = structuredClone(this.state);   // the record as generated with the world: a save stores only differences from it
  }

  setSpawn() { this.spawn = structuredClone(this.state); }   // call after placing a world entity

  get x() { return this.state.x; } set x(v) { this.state.x = v; }
  get y() { return this.state.y; } set y(v) { this.state.y = v; }
  get z() { return this.state.z; } set z(v) { this.state.z = v; }
  get rot() { return this.state.rot; } set rot(v) { this.state.rot = v; }
  get health() { return this.state.health; } set health(v) { this.state.health = v; }
  get maxHealth() { return this.state.maxHealth; }
  get position() { return { x: this.state.x, y: this.state.y, z: this.state.z }; }
  get rotation() { return this.state.rot; }
  get alive() { return !this.state.dead; }

  update(dt, t) {}   // eslint-disable-line no-unused-vars

  syncMesh() {
    if (!this.mesh) return;
    this.mesh.position.set(this.state.x, this.state.y, this.state.z);
    this.mesh.rotation.y = this.state.rot;
    this.mesh.visible = !this.state.dead;
  }

  onHit(hit) {
    if (!this.alive) return false;
    this.state.health = Math.max(0, this.state.health - (hit.damage || 0));
    if (this.state.health <= 0) this.die();
    return true;
  }

  die() { this.state.dead = true; }

  serialize() { return structuredClone(this.state); }

  deserialize(data) {
    this.state = { ...structuredClone(this.spawn), ...structuredClone(data || {}), type: this.type };
    this.onStateLoaded();
  }

  onStateLoaded() {}   // reset transient (non-saved) fields after a load

  // Has the record changed since the world was generated? (only changed world entities are saved)
  isChanged() { return this.dynamic || JSON.stringify(this.state) !== JSON.stringify(this.spawn); }

  dispose() {   // remove the mesh from the scene (used for dynamic entities)
    if (this.mesh?.parent) this.mesh.parent.remove(this.mesh);
  }
}

// Walk up the parent chain of a raycast hit to the entity that owns the mesh.
export function entityOfObject(o) {
  for (; o; o = o.parent) if (o.userData.entity) return o.userData.entity;
  return null;
}
