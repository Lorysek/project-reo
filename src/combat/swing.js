// Swing-timer combat (Ultima Online style held swing), shared by the hero and the enemies.
// The timer recharges over the weapon's swingTime, also while moving. With a target it recharges only while the target is
// within rechargeRange × reach; farther away it PAUSES (it never resets). The recharge is the wind-up: the weapon rises with
// it (upper body only). A full timer is a HELD swing that stays ready at any distance; the moment the target is within reach
// the strike happens at once: the hit is decided at its start, then a short strike animation plays. Only a swing that
// happened (hit, miss by the hit roll, block, or a free swing) resets the timer; moving away or switching targets does not.
// The visible wind-up shows only within that recharge range: farther away the weapon stays lowered in the combat stance,
// and when the fighter comes into range the raise catches up with the charge (hero/model.js).
// Resolving a hit: hit roll (weapon skill only) → shield block roll → hit location → armour of that location.
import { CONFIG } from '../config.js';
import { angDiff, clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';
import { getItem } from '../items/items.js';
import { damageMultiplier, hitChanceAt, trainSkill } from './skills.js';
import { armorAt, blockChance, damageAfterArmor, rollLocation } from './defense.js';

// Weapon stats by item id (cached); no item / not a weapon → bare hands (CONFIG.combat.unarmed).
const weaponCache = {};
export function getWeapon(id) {
  if (weaponCache[id]) return weaponCache[id];
  const it = getItem(id);
  const W = it && it.type === 'weapon' ? { id, name: it.name, model: it.model, ...it.stats } : CONFIG.combat.unarmed;
  return (weaponCache[id] = W);
}

// Per-fighter combat state (transient: never saved, a loaded fighter starts with a ready swing).
// cooldown: seconds of recharge left (0 = a held swing is ready); paused: recharging stopped (target out of range);
// phase: 'idle' | 'strike' | 'follow' (animation only: the hit is already decided); sinceSwing: s since the last swing.
export function createCombat(weapon) {
  return { weapon, cooldown: 0, paused: false, phase: 'idle', phaseT: 0, target: null, swingTarget: null, swingAngle: null, sinceSwing: 99, strikeFrom: 1 };
}

export const isReady = c => c.cooldown <= 0;
export const chargeProgress = c => { const T = getWeapon(c.weapon).swingTime; return clamp(1 - (c.cooldown || 0) / T, 0, 1); };
export const isSwinging = c => c.phase === 'strike';
export const moveFactor = c => isSwinging(c) ? CONFIG.combat.moveSlow : 1;   // slowed, never stopped
// In a fight stance (weapon raised with the recharge, held when ready): a target selected, or a recent swing.
export const inStance = c => !!c.target || c.sinceSwing < CONFIG.combat.stanceTime;

// Distance from the attacker's centre to the target's edge.
export const gap = (a, t) => Math.hypot(t.x - a.x, t.z - a.z) - (t.radius || 0);
export const inReach = (a, t, W) => gap(a, t) <= W.reach;
// Within rechargeRange × reach of the target (or no target): the timer recharges and the wind-up may show.
export const inRechargeRange = (e, W = getWeapon(e.combat.weapon)) => !e.combat.target || gap(e, e.combat.target) <= W.reach * CONFIG.combat.rechargeRange;

// The hit chance depends only on the attacker's skill in the weapon's class (baseHit … 100 % at fullHitSkill); the target's
// shield block and armour are the only defences.
export function hitChance(attacker, target, W) {
  return hitChanceAt(W.weaponClass ? attacker.skill?.(W.weaponClass) ?? 0 : 0);
}

// The angle the upper body should face: the swing in progress, else the selected target, else nothing.
export function aimAngle(e) {
  const c = e.combat, t = c.phase !== 'idle' ? c.swingTarget : c.target;
  if (t) return Math.atan2(t.x - e.x, t.z - e.z);
  if (c.phase !== 'idle' && c.swingAngle !== null) return c.swingAngle;
  return null;
}

// Free swing toward a direction (hero clicks the ground with no target): strikes at once if a swing is ready, otherwise the
// click is ignored. Returns whether it swung.
export function requestFreeSwing(e, angle) {
  const c = e.combat;
  if (!isReady(c) || c.phase === 'strike') return false;
  strike(e, null, angle); return true;
}

export function setWeapon(c, id) { c.weapon = id; c.cooldown = Math.min(c.cooldown, getWeapon(id).swingTime); }

// The strike: decide the hit now, reset the timer, then play the short strike animation (leaving reach no longer matters).
function strike(e, target, angle) {
  const c = e.combat, W = getWeapon(c.weapon);
  c.strikeFrom = Math.max(e.raise ?? 1, .75);   // the pose the strike starts from (a lowered weapon snaps up first)
  c.phase = 'strike'; c.phaseT = 0; c.cooldown = W.swingTime; c.paused = false; c.sinceSwing = 0;
  c.swingTarget = target; c.swingAngle = target ? Math.atan2(target.x - e.x, target.z - e.z) : angle;
  resolveSwing(e, W);
}

// Per frame, for a living fighter.
export function updateCombat(e, dt) {
  const c = e.combat, W = getWeapon(c.weapon), C = CONFIG.combat;
  if (c.target && (!c.target.alive || !c.target.manager)) c.target = null;
  c.sinceSwing += dt;
  // recharge: always without a target; with one only within rechargeRange × reach (else paused where it is)
  c.paused = c.cooldown > 0 && !inRechargeRange(e, W);
  if (!c.paused) c.cooldown = Math.max(0, c.cooldown - dt);

  if (c.phase !== 'idle') {
    c.phaseT += dt;
    if (c.swingTarget) c.swingAngle = Math.atan2(c.swingTarget.x - e.x, c.swingTarget.z - e.z);   // the body keeps facing it
    if (c.phase === 'strike' && c.phaseT >= C.strikeTime) { c.phase = 'follow'; c.phaseT = 0; }
    else if (c.phase === 'follow' && c.phaseT >= C.followTime) { c.phase = 'idle'; c.phaseT = 0; c.swingTarget = null; c.swingAngle = null; }
  }

  // a held swing fires the moment the target is in reach (a new strike may cut the previous follow-through short)
  if (isReady(c) && c.phase !== 'strike' && c.target && inReach(e, c.target, W)) strike(e, c.target, null);
}

// At the start of the strike: did it connect? (the target is in reach by construction; only the hit roll can miss)
function resolveSwing(e, W) {
  const c = e.combat;
  combatEvents.emit('swing', { attacker: e, angle: c.swingAngle, weapon: W });
  if (c.swingTarget) return tryHit(e, c.swingTarget, W);
  // free swing: everything hittable in reach and within the arc in front (none: a swing at the air)
  const list = e.manager.near(e.x, e.z, W.reach + 1, { exclude: e, filter: o => o.hittable && o !== e && o.team !== e.team && o.alive })
    .filter(o => inReach(e, o, W) && Math.abs(angDiff(c.swingAngle, Math.atan2(o.x - e.x, o.z - e.z))) <= CONFIG.combat.freeSwingArc);
  if (!list.length) return combatEvents.emit('miss', { attacker: e, target: null, reason: 'air' });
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
