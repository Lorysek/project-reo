// Combat feedback (visual only, it never changes the simulation): target ring, whoosh arcs (the weapon trail), floating
// damage numbers, the shield-block thunk (a heavy crack with an orange ring when a blow breaks through the block, a metallic
// ring for a parry without a shield; a pierced-armour hit has its own number colour and sound), the target's health bar, and trauma-based camera shake. A missed swing shows no
// text: only its trail. There is no swing-timer indicator: the raised weapon (hero/model.js) is the only cue.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';
import { anchorHeight } from '../ui/labelAnchor.js';
import { spawnSplinters } from '../hero/effects.js';
import { playClang, playCrunch, playPierce, playThunk } from '../audio/sfx.js';

const FX = () => CONFIG.combat.fx;

function flatRing(r0, r1, segs, color, opacity, theta = Math.PI * 2) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, segs, 1, 0, theta).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  m.renderOrder = 5; m.visible = false; m.frustumCulled = false;
  return m;
}

// ctx = { scene, camera, renderer, entities }; layer = the #fx DOM element for numbers and the health bar
export function createCombatFx({ scene, camera, entities }, layer = document.getElementById('fx')) {
  const F = FX();

  /* ---------- target ring ---------- */
  const ring = flatRing(.55, .72, 32, F.targetColor, F.ringOpacity); scene.add(ring);

  /* ---------- whoosh arcs: a short-lived slash band in front of the attacker ---------- */
  const whooshes = Array.from({ length: 8 }, () => {
    const m = flatRing(.9, 1.0, 16, F.whooshColor, 0, 2.2); m.geometry.rotateY(-1.1 - Math.PI / 2); scene.add(m);
    return { m, t: 0 };
  });
  let wi = 0;
  function whoosh(e, angle, peak) {
    const w = whooshes[wi = (wi + 1) % whooshes.length], reach = e.weapon?.reach ?? 1.5;
    w.m.position.set(e.x, e.y + 1.05, e.z); w.m.rotation.set(0, angle, 0); w.m.scale.setScalar(reach * .9);
    w.t = .28; w.peak = peak; w.m.visible = true;
  }

  /* ---------- shield thunk: a short wooden-coloured ring that pops at the shield, facing the camera ---------- */
  const thunks = Array.from({ length: 4 }, () => {
    const m = new THREE.Mesh(new THREE.RingGeometry(.16, .26, 10), new THREE.MeshBasicMaterial({ color: F.thunkColor, transparent: true, opacity: 0, depthWrite: false, depthTest: false, side: THREE.DoubleSide, fog: false }));
    m.renderOrder = 6; m.visible = false; m.frustumCulled = false; scene.add(m); return { m, t: 0 };
  });
  let ti = 0; const _sp = new THREE.Vector3();
  // kind: 'shield' (a wooden thunk), 'through' (the blow broke through: a crack, more splinters), 'parry' (no shield: a clang)
  function thunk(target, attacker, kind = 'shield') {
    if (kind === 'parry') { target.mesh.getWorldPosition(_sp); _sp.y += 1.25; }
    else (target.parts?.gear.shield || target.mesh).getWorldPosition(_sp);
    const k = thunks[ti = (ti + 1) % thunks.length]; k.m.position.copy(_sp); k.t = .24; k.m.visible = true;
    k.m.material.color.set(kind === 'through' ? F.throughColor : kind === 'parry' ? F.parryColor : F.thunkColor); k.big = kind === 'through' ? 1.5 : 1;
    const d = Math.hypot(target.x - attacker.x, target.z - attacker.z) || 1, dx = (target.x - attacker.x) / d, dz = (target.z - attacker.z) / d;
    if (kind !== 'parry') spawnSplinters(_sp.x, _sp.y, _sp.z, dx, dz);
    if (kind === 'through') spawnSplinters(_sp.x, _sp.y, _sp.z, dx * 1.6, dz * 1.6);
    const g = target === entities.player || attacker === entities.player ? 1 : .5;
    (kind === 'through' ? playCrunch : kind === 'parry' ? playClang : playThunk)(g);
  }

  /* ---------- floating numbers (DOM) ---------- */
  const pool = Array.from({ length: 24 }, () => { const el = document.createElement('div'); el.className = 'fxnum'; layer.appendChild(el); return { el, t: 0, x: 0, y: 0, z: 0 }; });
  let ni = 0;
  function number(e, text, kind) {
    const n = pool[ni = (ni + 1) % pool.length];
    n.x = e.x + (Math.random() - .5) * .4; n.y = e.y + 2.15; n.z = e.z + (Math.random() - .5) * .4; n.t = F.numberTime;
    n.el.textContent = text; n.el.className = 'fxnum ' + kind; n.el.style.display = 'block';
  }

  /* ---------- target health bar (DOM) ---------- */
  const bar = document.createElement('div'); bar.className = 'fxbar'; bar.innerHTML = '<i></i>'; layer.appendChild(bar);
  const barFill = bar.firstChild;

  /* ---------- camera shake: trauma² × summed sines, decaying in real time ---------- */
  let trauma = 0, shakeT = 0;
  const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();

  /* ---------- events ---------- */
  combatEvents.on('swing', ({ attacker, angle }) => { if (angle !== null) whoosh(attacker, angle, F.missTrail); });   // every strike leaves a faint trail; a miss shows nothing more
  combatEvents.on('block', ({ attacker, target, parry, damage }) => {
    thunk(target, attacker, damage > 0 ? 'through' : parry ? 'parry' : 'shield');
    if (attacker === entities.player || target === entities.player) trauma = clamp(trauma + .12 + (damage > 0 ? F.throughShake : 0), 0, 1);
  });
  // a blow through a block: an orange number; armour pierced (armorPen against worn armour): a steel-blue one and its sound
  combatEvents.on('hit', ({ attacker, target, damage, weapon, blocked, pierced }) => {
    const p = entities.player, mine = attacker === p || target === p;
    number(target, String(damage), (target === p ? 'hurt' : 'dmg') + (blocked ? ' thru' : pierced ? ' pen' : ''));
    if (pierced && !blocked) playPierce(mine ? .8 : .4);
    if (mine && weapon.shake) trauma = clamp(trauma + weapon.shake, 0, 1);
  });

  const project = (x, y, z) => { _p.set(x, y, z).project(camera); return [(_p.x + 1) / 2 * innerWidth, (1 - _p.y) / 2 * innerHeight, _p.z < 1]; };

  // Per frame, after the camera has been placed.
  function update(dt) {
    const p = entities.player, t = p?.combat.target;
    // target ring under the selected target, gently pulsing
    ring.visible = !!t;
    if (t) { ring.position.set(t.x, t.y + .06, t.z); ring.scale.setScalar((t.radius + .45) / .72 * (1 + Math.sin(performance.now() / 180) * .04)); }
    // whooshes fade
    for (const k of thunks) if (k.t > 0) { k.t -= dt; const a = 1 - Math.max(0, k.t) / .24; k.m.quaternion.copy(camera.quaternion); k.m.scale.setScalar((1 + a * 1.6) * (k.big || 1)); k.m.material.opacity = (1 - a) * .9; if (k.t <= 0) k.m.visible = false; }
    for (const w of whooshes) if (w.t > 0) { w.t -= dt; w.m.material.opacity = Math.max(0, w.t / .28) * w.peak; w.m.scale.multiplyScalar(1 + dt * .8); if (w.t <= 0) w.m.visible = false; }
    // numbers rise, pop and fade
    for (const n of pool) {
      if (n.t <= 0) continue;
      n.t -= dt; if (n.t <= 0) { n.el.style.display = 'none'; continue; }
      const a = 1 - n.t / F.numberTime, [sx, sy, on] = project(n.x, n.y + a * F.numberRise, n.z);
      const pop = a < .15 ? 1 + Math.sin(a / .15 * Math.PI) * .35 : 1;   // quick overshoot, then rest
      n.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${pop})`;
      n.el.style.opacity = on ? String(clamp(n.t / (F.numberTime * .4), 0, 1)) : '0';
    }
    // health bar above the target
    if (t) {
      const [sx, sy, on] = project(t.x, t.y + anchorHeight(t), t.z);   // just above the head (ui/labelAnchor.js)
      bar.style.display = on ? 'block' : 'none'; bar.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      barFill.style.width = (100 * clamp(t.health / t.maxHealth, 0, 1)).toFixed(1) + '%';
    } else bar.style.display = 'none';
    // camera shake: an offset in the camera's screen plane only (never moves bodies, so aim and collision are untouched)
    if (trauma > 0) {
      trauma = Math.max(0, trauma - F.shakeDecay * dt); shakeT += dt * 30;
      const s = trauma * trauma * F.shakeStrength * F.shakeOffset;
      _r.set(1, 0, 0).applyQuaternion(camera.quaternion); _u.set(0, 1, 0).applyQuaternion(camera.quaternion);
      camera.position.addScaledVector(_r, s * Math.sin(shakeT * 1.7)).addScaledVector(_u, s * Math.sin(shakeT * 2.3));
      camera.updateMatrixWorld();
    }
  }

  return { update, get trauma() { return trauma; } };
}
