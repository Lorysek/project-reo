// Friendly NPC (type 'npc'): a villager with the shared character model (hero/model.js) standing idle; the idle clips give
// the small idle motions (breathing, shifting the weight, turning the head). Not hittable, so it can never be targeted or
// attacked. When the hero comes within CONFIG.npc.faceRange it turns toward him (the upper body leads, as an aim twist).
// role 'merchant': sells from its shop (items/shops.js getShop, ui/tradeWindow.js) and a small leather coin pouch floats above
// its head, bobbing and turning, with a glint (look.pouch: another colour for it, as the purple one of the test merchant). dialogue: talks with DIALOGUES[dialogue] (data/dialogues.json) (ui/dialogueWindow.js). An NPC
// that gives quests (data/quests.json: giver = its CONFIG.npcs id) shows a "?" marker above its head (syncMarker).
// staff: a walking staff kept upright beside the right hand.
// World NPCs come from CONFIG.npcs (createNpcs, after world generation: no rand); interact(player) is the hook for
// dialogue, trading or quests; only the number of conversations is saved (place and facing come from the config).
// flag: the name of a true / false key of data/config.json (testMerchant): the NPC is only in the world while it is true,
// and is never saved (so switching it off leaves nothing behind in a save).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Entity } from './Entity.js';
import { groundY } from '../world/worldData.js';
import { cellCenter, cellOf, markBlocked, nearestFree } from '../nav/grid.js';
import { buildCharacterModel, setEquipmentModel } from '../hero/model.js';
import { createCombat } from '../combat/swing.js';
import { makeEquipment } from '../items/items.js';
import { makePartFn } from '../items/models.js';
import { angDiff } from '../utils/math.js';
import { sitePlace, siteXZ } from '../world/sites.js';
import { ISO_DIR } from '../camera/camera.js';
import { giverMarker } from '../quests/questSystem.js';

const pouchParts = makePartFn();   // one shared material set for every pouch and staff

// A walking staff: a knotted pole, thicker at the top, with a carved knob. Kept upright beside the NPC's right hand.
function buildStaff() {
  const { p } = pouchParts, g = new THREE.Group(), L = CONFIG.npc.staff.length;
  p(g, new THREE.CylinderGeometry(.026, .02, L, 6), 'wood', 0, L / 2, 0);
  p(g, new THREE.IcosahedronGeometry(.045, 0), '#6B4A2F', 0, L + .01, 0, 0, .3, 0, 1, 1.25, 1);
  for (const y of [.55, 1.05, 1.4]) p(g, new THREE.IcosahedronGeometry(.032, 0), '#6B4A2F', .004, y * L / 1.75, 0, 0, y, 0, 1, .7, 1);   // knots
  return g;
}

// The quest marker: a stylized "?" (a thick hook, a stem and a dot), golden or grey (CONFIG.npc.marker), facing the camera.
const markerMats = {};
const markerMat = c => markerMats[c] ||= new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c).multiplyScalar(.45), flatShading: true });
function buildMarker() {
  const g = new THREE.Group(), r = .13, tube = .045;
  const hook = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 5, 14, Math.PI * 1.62), markerMat(CONFIG.npc.marker.gold)); hook.rotation.z = -Math.PI / 2;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(tube, tube, .1, 6), hook.material); stem.position.y = -r - .04;
  const dot = new THREE.Mesh(new THREE.IcosahedronGeometry(tube * 1.25, 0), hook.material); dot.position.y = -r - .2;
  const knee = new THREE.Mesh(new THREE.IcosahedronGeometry(tube, 0), hook.material); knee.position.y = -r;
  g.add(hook, stem, knee, dot); g.userData.parts = [hook, stem, knee, dot];
  g.traverse(o => { o.castShadow = false; });
  return g;
}

// A low-poly leather coin pouch: a sagging bag with a worn bottom, a gathered, ruffled neck cinched by a
// drawstring with two knotted ends, gold coins peeking out, and a glint (a small unlit star) that sparkles now and then.
function buildPouch(color = null) {
  const { p: part } = pouchParts, tint = { pouch: color, pouchDark: color && '#' + new THREE.Color(color).multiplyScalar(.62).getHexString() };
  const p = (g, geo, c, ...r) => part(g, geo, tint[c] || c, ...r), g = new THREE.Group(), Ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
  p(g, Ico(.15, 1), 'pouch', 0, 0, 0, 0, 0, 0, 1.08, .86, 1.08);                     // the bag, sagging, wider than tall
  p(g, Ico(.1, 0), 'pouchDark', 0, -.07, 0, 0, .4, 0, 1.2, .5, 1.2);                 // its darker, worn bottom
  p(g, new THREE.CylinderGeometry(.05, .085, .07, 7), 'pouch', 0, .135, 0);            // the gathered neck
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2;                         // a ruffled opening above the drawstring
    p(g, new THREE.ConeGeometry(.032, .085, 4), 'pouch', Math.sin(a) * .045, .2, Math.cos(a) * .045, Math.cos(a) * .45, 0, -Math.sin(a) * .45); }
  p(g, new THREE.TorusGeometry(.056, .014, 5, 10), 'sackTie', 0, .16, 0, Math.PI / 2, 0, 0);   // the drawstring, cinched
  p(g, new THREE.CylinderGeometry(.009, .009, .13, 4), 'sackTie', .075, .105, .03, .1, 0, .45);  // its two hanging ends …
  p(g, new THREE.CylinderGeometry(.009, .009, .1, 4), 'sackTie', .06, .11, .065, -.35, 0, .3);
  p(g, Ico(.018), 'sackTie', .1, .05, .03); p(g, Ico(.016), 'sackTie', .075, .065, .085);      // … with knots
  for (const [x, y, z, rx, rz] of [[.015, .235, .01, .5, .3], [-.03, .225, -.015, -.4, -.2]]) {   // coins peeking out
    const c = p(g, new THREE.CylinderGeometry(.045, .045, .012, 10), 'coinEdge', x, y, z, rx, 0, rz);
    p(c, new THREE.CylinderGeometry(.036, .036, .014, 10), 'coin'); }
  const star = new THREE.Group(), sm = new THREE.MeshBasicMaterial({ color: CONFIG.colors.glint, transparent: true, depthWrite: false, fog: false });
  for (const r of [0, Math.PI / 2]) { const m = new THREE.Mesh(new THREE.OctahedronGeometry(.06, 0), sm); m.scale.set(.18, 1, .18); m.rotation.z = r; star.add(m); }
  star.position.set(.07, .27, .06); g.add(star);
  g.traverse(o => { o.castShadow = false; });
  g.userData.glint = star;
  return g;
}

const _v = new THREE.Vector3(), CAM_YAW = Math.atan2(ISO_DIR.x, ISO_DIR.z);   // the marker faces the camera

export class NPC extends Entity {
  // rec = { x, z, rot, name, role, shop, look, equipment }
  constructor(scene, id, { key = null, x = 0, z = 0, rot = 0, name = 'Vesničan', role = null, shop = null, dialogue = null, look = null, staff = false, flag = null, equipment = {} } = {}) {
    super('npc', id, { x, y: groundY(x, z), z, rot, health: 1, maxHealth: 1, name, role, shop, dialogue, talks: 0 });
    this.radius = .4; this.hittable = false;
    if (flag) this.persistent = false;   // a dev NPC behind a config flag (the test merchant) is never saved
    this.onInteract = null;   // optional (npc, player) => result; set by quest / dialogue code later
    this.look = { tunic: 'tunic', pants: 'pants', skin: 'skin', hair: 'hair', head: 'bare', silhouette: false, ...look };
    this.parts = buildCharacterModel(scene, this.look); this.mesh = this.parts.root; this.mesh.userData.entity = this;
    setEquipmentModel(this.parts, makeEquipment(equipment));
    // what the animator reads (hero/animator.js): no weapon, never in a fight stance
    Object.assign(this, { combat: createCombat(null), speed: 0, phase: 0, guard: 0, raise: 0, aimYaw: 0, deadT: 0, snapAnim: true, targetRot: rot });
    this.pouch = role === 'merchant' ? buildPouch(look?.pouch) : null;
    if (this.pouch) { this.pouch.scale.setScalar(CONFIG.npc.pouch.scale); this.pouch.userData.entity = this; scene.add(this.pouch); }
    this.key = key ?? id;   // its CONFIG.npcs id: quests name their giver by it
    this.staff = staff ? buildStaff() : null; if (this.staff) scene.add(this.staff);
    this.marker = buildMarker(); this.marker.visible = false; this.marker.userData.entity = this; scene.add(this.marker);
    this.t = 0;
  }

  get name() { return this.state.name; }
  get isMerchant() { return this.state.role === 'merchant'; }
  get dialogue() { return this.state.dialogue; }

  // the hero nearby: turn to face him (the body slowly, the chest a little ahead of it); afterwards back to his own facing
  update(dt, t) {
    const N = CONFIG.npc, hero = this.manager?.player, near = hero && hero.alive && Math.hypot(hero.x - this.x, hero.z - this.z) <= N.faceRange;
    const aim = near ? Math.atan2(hero.x - this.x, hero.z - this.z) : null;
    const want = aim ?? this.spawn.rot;   // back to his own facing when the hero has gone
    this.state.rot += angDiff(this.state.rot, want) * Math.min(1, dt * N.turnSpeed * .5);
    if (aim === null && Math.abs(angDiff(this.state.rot, want)) < 1e-3) this.state.rot = want;
    this.state.y = groundY(this.x, this.z); this.t = t;
    this.parts.anim.update(this, dt, t, aim);
  }

  syncMesh() {
    super.syncMesh();
    if (this.staff) {   // upright in the right hand, its foot on the ground, leaning a little outward
      this.mesh.updateMatrixWorld(true); const h = this.parts.bones.handR.getWorldPosition(_v), S = CONFIG.npc.staff;
      const c = Math.cos(this.rot), s = Math.sin(this.rot);
      this.staff.position.set(h.x - c * S.out + s * S.ahead, this.y, h.z + s * S.out + c * S.ahead);
      this.staff.rotation.set(0, this.rot, -S.lean);
    }
    this.syncMarker();
    if (!this.pouch) return;
    const P = CONFIG.npc.pouch, t = this.t;
    this.pouch.position.set(this.x, this.y + P.height + Math.sin(t * P.bobSpeed) * P.bob, this.z);
    this.pouch.rotation.set(Math.sin(t * P.bobSpeed * .5) * .12, t * P.spin, 0);
    const gl = this.pouch.userData.glint, k = Math.max(0, Math.sin(t * 2.3)) ** 6;   // a short sparkle now and then
    gl.scale.setScalar(.3 + k * 1.2); gl.rotation.z = t * 1.5; gl.children.forEach(m => { m.material.opacity = .25 + k * .75; });
  }

  // the quest marker from the quest state of this NPC's quests: golden (available), grey (in progress), golden and pulsing
  // (ready to turn in), none (nothing more to offer)
  syncMarker() {
    const m = giverMarker(this.key), M = CONFIG.npc.marker, g = this.marker, t = this.t;
    g.visible = !!m && this.alive; if (!g.visible) return;
    const col = m === 'active' ? M.grey : M.gold, mat = markerMat(col);
    for (const o of g.userData.parts) o.material = mat;
    const pulse = m === 'ready' ? 1 + Math.sin(t * M.pulseSpeed) * M.pulse : 1;
    g.scale.setScalar(M.scale * pulse);
    g.position.set(this.x, this.y + M.height + Math.sin(t * M.bobSpeed) * M.bob, this.z);
    g.rotation.set(0, CAM_YAW + Math.sin(t * .8) * M.sway, 0);
  }

  interact(player) {
    if (!this.alive) return null;
    this.state.talks++;
    if (player) this.rot = Math.atan2(player.x - this.x, player.z - this.z);
    return this.onInteract ? this.onInteract(this, player) : { name: this.state.name, role: this.state.role, shop: this.state.shop, dialogue: this.state.dialogue };
  }

  // Only the number of conversations is saved: the place, facing, name and role always come from CONFIG.npcs.
  serialize() { return { type: this.type, talks: this.state.talks }; }
  isChanged() { return this.state.talks !== this.spawn.talks; }
  onStateLoaded() { const { x, y, z, rot, name, role, shop, dialogue } = this.spawn; Object.assign(this.state, { x, y, z, rot, name, role, shop, dialogue }); this.snapAnim = true; }

  dispose() { super.dispose(); for (const o of [this.pouch, this.staff, this.marker]) if (o?.parent) o.parent.remove(o); }
}

// The world's NPCs from CONFIG.npcs: each on the free cell nearest its place (`at`, units from its `site`'s centre, or a work camp's `anchor`), facing its
// `face` point (also from the site's centre; at an anchor by default the way the anchor faces); its cell is blocked so the hero walks round it. An NPC whose `flag` is false in data/config.json is left out. Called once after the world is generated (no rand).
export function createNpcs(scene, entities) {
  return CONFIG.npcs.filter(D => !D.flag || CONFIG[D.flag] !== false).map(D => {
    const p = sitePlace(D), f = D.face || p.ry == null ? siteXZ(D.site, D.face || [0, 0]) : null, c = nearestFree(cellOf(p.x), cellOf(p.z), 8) || [cellOf(p.x), cellOf(p.z)];
    const x = cellCenter(c[0]), z = cellCenter(c[1]);
    const npc = new NPC(scene, 'npc-' + D.id, { ...D, key: D.id, x, z, rot: f ? Math.atan2(f.x - x, f.z - z) : p.ry });
    markBlocked(x, z, .3);
    npc.setSpawn(); entities.add(npc);
    return npc;
  });
}
