// Swing-timer combat (Ultima Online style), shared by the hero and the enemies.
// The timer recharges continuously, also while moving. A ready swing is HELD until the target is within reach and then
// starts at once: wind-up (the backswing) → the hit is decided → strike → follow-through. Nobody has to stop to fight.
import { CONFIG } from '../config.js';
import { angDiff, clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';

export const weaponIds = () => Object.keys(CONFIG.weapons);
export function getWeapon(id) { return CONFIG.weapons[id] || CONFIG.weapons[weaponIds()[0]]; }
export const windupTime = W => W.swingTime * W.windup;

// Per-fighter combat state (transient: never saved, a loaded fighter starts with a ready swing).
// phase: 'idle' (no swing playing) | 'windup' | 'strike' | 'follow'
export function createCombat(weapon, attack, defense) {
  return { weapon, attack, defense, cooldown: 0, phase: 'idle', phaseT: 0, target: null, swingTarget: null, swingAngle: null, freeReq: null };
}

export const isReady = c => c.cooldown <= 0 && c.phase === 'idle';
export const chargeProgress = c => { const T = getWeapon(c.weapon).swingTime; return clamp(1 - c.cooldown / T, 0, 1); };
export const isSwinging = c => c.phase === 'windup' || c.phase === 'strike';
export const moveFactor = c => isSwinging(c) ? CONFIG.combat.moveSlow : 1;   // slowed, never stopped

// Distance from the attacker's centre to the target's edge.
export const gap = (a, t) => Math.hypot(t.x - a.x, t.z - a.z) - (t.radius || 0);
export const inReach = (a, t, W) => gap(a, t) <= W.reach;

export function hitChance(attacker, target, W) {
  const C = CONFIG.combat, att = attacker.combat?.attack ?? 50, def = target.combat?.defense ?? target.defense ?? 0;
  return clamp(C.baseHit + (att - def) * C.skillFactor + (W.accuracy || 0), C.hitChance[0], C.hitChance[1]);
}

// The angle the upper body should face: the swing in progress, else the selected target, else nothing.
export function aimAngle(e) {
  const c = e.combat, t = c.phase !== 'idle' ? c.swingTarget : c.target;
  if (t) return Math.atan2(t.x - e.x, t.z - e.z);
  if (c.phase !== 'idle' && c.swingAngle !== null) return c.swingAngle;
  return null;
}

// Free swing toward a direction (hero clicks the ground with no target): starts now if ready, else waits a moment.
export function requestFreeSwing(e, angle) { e.combat.freeReq = { angle, t: CONFIG.combat.freeSwingBuffer }; }

export function setWeapon(c, id) { c.weapon = id; c.cooldown = Math.min(c.cooldown, getWeapon(id).swingTime); }

function startSwing(e, target, angle) {
  const c = e.combat, W = getWeapon(c.weapon);
  c.phase = 'windup'; c.phaseT = 0; c.cooldown = W.swingTime;
  c.swingTarget = target; c.swingAngle = target ? Math.atan2(target.x - e.x, target.z - e.z) : angle;
}

// Per frame, for a living fighter.
export function updateCombat(e, dt) {
  const c = e.combat, W = getWeapon(c.weapon), C = CONFIG.combat;
  c.cooldown = Math.max(0, c.cooldown - dt);
  if (c.target && (!c.target.alive || !c.target.manager)) c.target = null;
  if (c.freeReq && (c.freeReq.t -= dt) <= 0) c.freeReq = null;

  if (c.phase !== 'idle') {
    c.phaseT += dt;
    if (c.swingTarget) c.swingAngle = Math.atan2(c.swingTarget.x - e.x, c.swingTarget.z - e.z);   // the swing tracks its target
    if (c.phase === 'windup' && c.phaseT >= windupTime(W)) { c.phase = 'strike'; c.phaseT = 0; resolveSwing(e, W); }
    else if (c.phase === 'strike' && c.phaseT >= C.strikeTime) { c.phase = 'follow'; c.phaseT = 0; }
    else if (c.phase === 'follow' && c.phaseT >= C.followTime) { c.phase = 'idle'; c.phaseT = 0; c.swingTarget = null; c.swingAngle = null; }
  }

  if (isReady(c)) {
    if (c.target) { if (inReach(e, c.target, W)) startSwing(e, c.target, null); }   // held until in reach
    else if (c.freeReq) { startSwing(e, null, c.freeReq.angle); c.freeReq = null; }
  }
}

// End of the wind-up: did it connect?
function resolveSwing(e, W) {
  const c = e.combat;
  combatEvents.emit('swing', { attacker: e, angle: c.swingAngle, weapon: W });
  if (c.swingTarget) {
    const t = c.swingTarget;
    if (!t.alive || !t.manager || !inReach(e, t, W)) return combatEvents.emit('miss', { attacker: e, target: t, reason: 'whiff' });
    tryHit(e, t, W);
    return;
  }
  // free swing: everything hittable in reach and within the arc in front
  const list = e.manager.near(e.x, e.z, W.reach + 1, { exclude: e, filter: o => o.hittable && o !== e && o.team !== e.team })
    .filter(o => inReach(e, o, W) && Math.abs(angDiff(c.swingAngle, Math.atan2(o.x - e.x, o.z - e.z))) <= CONFIG.combat.freeSwingArc);
  if (!list.length) return combatEvents.emit('miss', { attacker: e, target: null, reason: 'whiff' });
  for (const o of list) tryHit(e, o, W);
}

function tryHit(e, t, W) {
  if (Math.random() > hitChance(e, t, W)) return combatEvents.emit('miss', { attacker: e, target: t, reason: 'miss' });
  const d = Math.hypot(t.x - e.x, t.z - e.z) || 1, scale = e.stats?.damageScale ?? 1;
  const damage = Math.max(1, Math.round((W.damage[0] + Math.random() * (W.damage[1] - W.damage[0])) * scale));
  const wasAlive = t.alive;
  t.onHit({ source: e, damage, dirX: (t.x - e.x) / d, dirZ: (t.z - e.z) / d, weapon: W, knockback: W.knockback });
  combatEvents.emit('hit', { attacker: e, target: t, damage, weapon: W });
  if (wasAlive && !t.alive) combatEvents.emit('death', { entity: t, killer: e });
}
