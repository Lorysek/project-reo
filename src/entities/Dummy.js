// Straw training dummy as an entity. Its mesh is built with the world (world/village.js, it draws from the
// seeded `rand`), the entity adopts it. Hits make it flash, wobble and throw straw; it never breaks.
import * as THREE from 'three';
import { Entity } from './Entity.js';
import { groundY } from '../nav/ground.js';
import { spawnStraw } from '../hero/effects.js';
import { gameState } from '../state/gameState.js';

const _ax = new THREE.Quaternion(), _base = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

export class Dummy extends Entity {
  constructor(id, { x, z, g, mat }) {
    super('dummy', id, { x, y: g.position.y, z, rot: g.rotation.y, health: 1, maxHealth: 1, hits: 0 });
    this.hittable = true; this.radius = .45; this.defense = 0;   // a training dummy never dodges
    this.mesh = g; this.mat = mat; g.userData.entity = this;
    this.flash = 0; this.wobT = 9; this.axis = new THREE.Vector3(1, 0, 0);   // transient hit feedback
  }

  onHit({ dirX, dirZ }) {   // indestructible: counts the hit instead of losing health
    this.flash = .18; this.wobT = 0; this.axis.set(dirZ, 0, -dirX).normalize();
    this.state.hits++; gameState.stats.dummyHits++;
    spawnStraw(this.x - dirX * .3, groundY(this.x, this.z) + 1.3, this.z - dirZ * .3, dirX, dirZ);
    return true;
  }

  update(dt) {
    this.flash = Math.max(0, this.flash - dt); this.wobT += dt;
    this.mat.emissive.setRGB(this.flash * 4, this.flash * 3.2, this.flash * 2.2);
  }

  syncMesh() {   // a damped spring tilt away from the hero on top of the base rotation
    const g = this.mesh; g.position.set(this.x, this.y, this.z); g.visible = this.alive;
    g.quaternion.copy(_base.setFromAxisAngle(_up, this.rot)).premultiply(_ax.setFromAxisAngle(this.axis, .32 * Math.exp(-this.wobT * 4) * Math.sin(this.wobT * 14)));
  }

  onStateLoaded() { this.flash = 0; this.wobT = 9; }
}
