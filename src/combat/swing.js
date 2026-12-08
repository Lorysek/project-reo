// Swing-timer combat (Ultima Online style), shared by the hero and the enemies.
// The timer recharges continuously, also while moving. A ready swing is HELD until the target is within reach and then
// starts at once: wind-up (the backswing) → the hit is decided → strike → follow-through. Nobody has to stop to fight.
// Resolving a hit: hit roll (skill, accuracy, target defense) → shield block roll → hit location → armour of that location.
import { CONFIG } from '../config.js';
import { angDiff, clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';
import { getItem } from '../items/items.js';
import { damageMultiplier, hitBonus, trainSkill } from './skills.js';
import { armorAt, blockChance, damageAfterArmor, rollLocation } from './defense.js';

// Weapon stats by item id (cached); no item / not a weapon → bare hands (CONFIG.combat.unarmed).
const weaponCache = {};
export function getWeapon(id) {
  if (weaponCache[id]) return weaponCache[id];
  const it = getItem(id);
  const W = it && it.type === 'weapon' ? { id, name: it.name, model: it.model, ...it.stats } : CONFIG.combat.unarmed;
  return (weaponCache[id] = W);
}
export const windupTime = W => W.swingTime * W.windup;

// Per-fighter combat state (transient: never saved, a loaded fighter starts with a ready swing).
// phase: 'idle' (no swing playing) | 'windup' | 'strike' | 'follow'
export function createCombat(weapon) {
  return { weapon, cooldown: 0, phase: 'idle', phaseT: 0, target: null, swingTarget: null, swingAngle: null, freeReq: null };
}

export const isReady = c => c.cooldown <= 0 && c.phase === 'idle';
export const chargeProgress = c => { const T = getWeapon(c.weapon).swingTime; return clamp(1 - c.cooldown / T, 0, 1); };
export const isSwinging = c => c.phase === 'windup' || c.phase === 'strike';
export const moveFactor = c => isSwinging(c) ? CONFIG.combat.moveSlow : 1;   // slowed, never stopped

// Distance from the attacker's centre to the target's edge.
export const gap = (a, t) => Math.hypot(t.x - a.x, t.z - a.z) - (t.radius || 0);
export const inReach = (a, t, W) => gap(a, t) <= W.reach;

// base + weapon skill × hitPerSkill + weapon accuracy − the target's defense modifier, clamped.
export function hitChance(attacker, target, W) {
  const C = CONFIG.combat, skill = attacker.skill?.(W.weaponClass) ?? 0, def = target.defense ?? 0;
  return clamp(C.baseHit + hitBonus(skill) + (W.accuracy || 0) - def, C.hitChance[0], C.hitChance[1]);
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
  const d = Math.hypot(t.x - e.x, t.z - e.z) || 1, dirX = (t.x - e.x) / d, dirZ = (t.z - e.z) / d;
  // the hit lands: a shield may still stop it completely
  if (Math.random() < blockChance(t)) {
    t.onBlock?.({ source: e, dirX, dirZ, weapon: W });
    combatEvents.emit('block', { attacker: e, target: t, weapon: W });
    if (t.type === 'player') trainSkill('blocking');
    return;
  }
  const skill = e.skill?.(W.weaponClass) ?? 0, scale = e.stats?.damageScale ?? 1;
  const raw = (W.damage[0] + Math.random() * (W.damage[1] - W.damage[0])) * scale * damageMultiplier(skill);
  const location = rollLocation(), armor = armorAt(t, location), damage = damageAfterArmor(raw, location, armor);
  const wasAlive = t.alive;
  t.onHit({ source: e, damage, dirX, dirZ, weapon: W, knockback: W.knockback, location });
  combatEvents.emit('hit', { attacker: e, target: t, damage, weapon: W, location, armor });
  if (e.type === 'player' && W.weaponClass) {   // a landed hit trains the weapon skill; dummies only up to dummyCap
    if (t.type === 'enemy') trainSkill(W.weaponClass);
    else if (t.type === 'dummy') trainSkill(W.weaponClass, CONFIG.skills.dummyCap);
  }
  if (wasAlive && !t.alive) combatEvents.emit('death', { entity: t, killer: e });
}
