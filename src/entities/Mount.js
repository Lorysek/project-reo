// Riding animal (type 'mount'): Osel, Valach, Válečný oř (data/mounts.csv). A world entity built after the world (no rand),
// one per table row, id 'mount-' + its row id; it starts tied at its slot of the hitching post (sites/build/hitching.js; a village with params.hitching: Radim).
// Not hittable: it is never a combat target and cannot be hurt (enemies attack the rider). The model is one skinned mesh
// (mount/model.js) played by mount/animator.js.
// Saved record: { x, y, z, rot, tied: slot index | null, walkTo: slot index | null }; which animal is ridden is
// gameState.player.mount. While ridden the hero drives it (drive(), called by the Player after its movement), so the rider and
// the animal never part; riderless it stands idle (grazing now and then) where it was left, or walks to its slot at the post
// (walkTo) and is tied there with a rope from its halter to the rail.
// A riderless animal pushes a hero on foot gently out of its body (no walking through horses), without touching the walk grid.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { groundY } from '../world/worldData.js';
import { findPath } from '../nav/pathfinding.js';
import { angDiff, lerp } from '../utils/math.js';
import { buildMountModel } from '../mount/model.js';
import { createMountAnimator } from '../mount/animator.js';
import { MUZZLE } from '../mount/clips.js';
import { HITCH } from '../sites/build/hitching.js';

const ropeMat = () => new THREE.MeshLambertMaterial({ color: CONFIG.hitching.rope, flatShading: true });
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0);

export class Mount extends Entity {
  // def = a row of CONFIG.mounts; rec = { x, z, rot, tied, walkTo }
  constructor(scene, id, def, rec = {}) {
    const x = rec.x ?? 0, z = rec.z ?? 0;
    super('mount', id, { x, y: groundY(x, z), z, rot: rec.rot ?? 0, health: 1, maxHealth: 1, tied: rec.tied ?? null, walkTo: rec.walkTo ?? null });
    this.def = def; this.hittable = false; this.radius = .5 * def.scale;
    this.parts = buildMountModel(scene, def.model, def.scale); this.mesh = this.parts.root; this.mesh.userData.entity = this;
    this.anim = createMountAnimator(this.parts, id);
    this.speed = 0; this.path = null;
    // the rope to the rail: two thin segments sagging between the halter and the ring
    const mat = ropeMat(); this.rope = new THREE.Group();
    for (let i = 0; i < 2; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(.014, .014, 1, 4), mat); s.castShadow = true; this.rope.add(s); }
    this.rope.visible = false; scene.add(this.rope);
    this.place(0);
  }

  get name() { return this.def.name; }
  get rider() { const p = this.manager?.player; return p && p.state.mount === this.id ? p : null; }
  get tied() { return this.state.tied !== null && this.state.tied !== undefined; }

  // the animal under the hero: same place and facing, the hero's speed (the gait follows it)
  drive(dt, hero) {
    Object.assign(this.state, { x: hero.x, z: hero.z, y: groundY(hero.x, hero.z), rot: hero.rot, tied: null, walkTo: null });
    this.speed = hero.speed; this.path = null;
    this.anim.update({ x: this.x, z: this.z, rot: this.rot, speed: this.speed, ridden: true }, dt);
  }

  update(dt) {
    if (this.rider) return;   // driven by the Player (drive)
    let spd = 0; const W = this.state.walkTo;
    if (W !== null && W !== undefined) {   // walking to its slot at the post, then tied there
      const S = HITCH.slots[W];
      if (!S) this.state.walkTo = null;
      else {
        if (!this.path) this.path = findPath(this.x, this.z, S.x, S.z) || [{ x: S.x, z: S.z }];
        const v = CONFIG.mount.walkSpeed * this.def.scale; let step = v * dt;
        while (step > 0 && this.path.length) { const p = this.path[0], dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz);
          if (d < 1e-3) { this.path.shift(); continue; }
          this.state.rot += angDiff(this.state.rot, Math.atan2(dx, dz)) * Math.min(1, dt * CONFIG.riding.turnSpeed);
          if (d <= step) { this.x = p.x; this.z = p.z; step -= d; this.path.shift(); } else { this.x += dx / d * step; this.z += dz / d * step; step = 0; } }
        spd = v;
        if (!this.path.length) {   // arrived: turn to the rail and get tied
          this.state.rot += angDiff(this.state.rot, S.rot) * Math.min(1, dt * CONFIG.riding.turnSpeed); spd = 0;
          if (Math.abs(angDiff(this.state.rot, S.rot)) < .03) { this.state.rot = S.rot; this.state.tied = W; this.state.walkTo = null; this.path = null; }
        }
      }
    }
    this.speed = lerp(this.speed, spd, 1 - Math.exp(-dt * 8));
    this.state.y = groundY(this.x, this.z);
    this.anim.update({ x: this.x, z: this.z, rot: this.rot, speed: this.speed, ridden: false }, dt);
    this.pushHero(dt);
  }

  // a hero on foot inside the animal's body (a capsule along its length) is pushed out sideways
  pushHero(dt) {
    const h = this.manager?.player; if (!h || !h.alive || h.riding || h.rideMount) return;
    const fx = Math.sin(this.rot), fz = Math.cos(this.rot), half = .75 * this.def.scale, r = this.radius + h.radius * .6;
    const dx = h.x - this.x, dz = h.z - this.z, along = Math.max(-half, Math.min(half, dx * fx + dz * fz));
    const px = dx - fx * along, pz = dz - fz * along, d = Math.hypot(px, pz);
    if (d >= r) return;
    const k = Math.min(r - d, CONFIG.riding.push * dt), nx = d > 1e-3 ? px / d : fz, nz = d > 1e-3 ? pz / d : -fx;
    h.tryMove(nx * k, nz * k);
  }

  // place the model at the record without advancing the animation (after a load)
  place(dt = 0) { this.anim.update({ x: this.x, z: this.z, rot: this.rot, speed: this.speed, ridden: !!this.rider }, dt); }

  syncMesh() {   // the animator placed the model; here only the rope
    const S = this.tied ? HITCH.slots[this.state.tied] : null; this.rope.visible = !!S && !this.rider;
    if (!this.rope.visible) return;
    const hd = CONFIG.mountLooks[this.def.model].head || 1;
    this.parts.bones.head.localToWorld(_a.set(0, MUZZLE[1] * .53 * hd, MUZZLE[2] * .53 * hd - .02));   // the halter's noseband
    _b.set(S.ring.x, S.ring.y, S.ring.z);
    _m.copy(_a).lerp(_b, .5); _m.y -= CONFIG.hitching.ropeSag * Math.min(1, _a.distanceTo(_b));
    const [s1, s2] = this.rope.children;
    for (const [seg, p, q] of [[s1, _a, _m], [s2, _m, _b]]) {
      const d = q.clone().sub(p), L = d.length() || 1e-3; seg.position.copy(p).add(q).multiplyScalar(.5);
      seg.quaternion.setFromUnitVectors(_y, d.divideScalar(L)); seg.scale.set(1, L, 1);
    }
  }

  onStateLoaded() { this.speed = 0; this.path = null; this.state.y = groundY(this.x, this.z); this.place(0); }

  dispose() { super.dispose(); this.rope.parent?.remove(this.rope); }
}

// The riding animals of data/mounts.csv, each tied at its slot of the hitching post (the slots in table order; any more stand
// beside the post). Called once after the world and the hitching post are built (no rand).
export function createMounts(scene, entities) {
  return CONFIG.mounts.map((def, i) => {
    const S = HITCH.slots[i];
    const rec = S ? { x: S.x, z: S.z, rot: S.rot, tied: i } : { x: HITCH.x + 2 + i, z: HITCH.z + 2, rot: 0, tied: null };
    const m = new Mount(scene, 'mount-' + def.id, def, rec);
    m.setSpawn(); entities.add(m);
    return m;
  });
}
