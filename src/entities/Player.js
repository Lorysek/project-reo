// The player entity: the hero. Saved record = gameState.player (position, rotation, health, max health, equipment, sex, name,
// appearance: the low-poly model is rebuilt from them when they change, see applyAppearance);
// skills (gameState.skills) and the pack (gameState.inventory) belong to the hero too. The path, swing timer, combat
// target and animation are transient and reset on load.
// Death: the hero falls, and after CONFIG.player.respawnTime stands up again at the start with full health.
import { CONFIG } from '../config.js';
import { Fighter } from './Fighter.js';
import { updateHeroMovement } from '../hero/movement.js';
import { groundY } from '../nav/ground.js';
import { combatEvents } from '../utils/events.js';
import { makeEquipment } from '../items/items.js';
import { defaultHero } from '../state/gameState.js';
import { heroSkill } from '../combat/skills.js';

export class Player extends Fighter {
  constructor(scene) {
    const P = CONFIG.player;
    super(scene, 'player', 'player', { equipment: makeEquipment(P.equipment), ...defaultHero() }, { ...P, radius: .35, team: 'hero' });
    this.lookKey = '';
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

  // The hero's identity from the record, completed with the defaults (sex, name, appearance { hairColor, hairStyle, beard }).
  get hero() {
    const st = this.state, d = defaultHero(st.sex === 'female' ? 'female' : 'male'), a = { ...d.appearance, ...st.appearance };
    const styles = CONFIG.character.sexes[d.sex].hairStyles.map(h => h[0]);
    if (!styles.includes(a.hairStyle)) a.hairStyle = styles[0];
    if (d.sex === 'female') a.beard = false;
    return { sex: d.sex, name: (st.name || d.name).slice(0, CONFIG.character.nameMax), appearance: a };
  }
  get name() { return this.hero.name; }
  get look() { const h = this.hero; return { ...CONFIG.player.look, sex: h.sex, hair: h.appearance.hairColor, hairStyle: h.appearance.hairStyle, beard: h.appearance.beard }; }

  // Rebuild the low-poly model when the sex or appearance changed (new game, load).
  applyAppearance() {
    const look = this.look, key = JSON.stringify(look);
    if (key === this.lookKey) return false;
    this.lookKey = key; this.rebuildModel(look); this.syncMesh(); return true;
  }

  onStateLoaded() { super.onStateLoaded(); this.applyAppearance(); this.resetTransient(); }
}
