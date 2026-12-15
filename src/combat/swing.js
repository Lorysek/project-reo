// Swing-timer combat (Ultima Online style held swing), shared by the hero and the enemies.
// The timer recharges over the weapon's swingTime, also while moving. With a target it recharges only while the target is
// within rechargeRange × reach; farther away it PAUSES (it never resets). The recharge is the wind-up: the weapon rises with
// it (upper body only). A full timer is a HELD swing that stays ready at any distance; the moment the target is within reach
// the strike happens at once: the hit is decided at its start, then a short strike animation plays. Only a swing that
// happened (hit, miss by the hit roll, block, or a free swing) resets the timer; moving away or switching targets does not.
// The visible wind-up shows only within that recharge range: farther away the weapon stays lowered in the combat stance,
// and when the fighter comes into range the raise catches up with the charge (hero/model.js).
// Resolving a hit: hit roll (weapon skill only) → block roll (shield + the defender's weapon parryBonus) → hit location → armour
// of that location, less the weapon's armorPen. A blocked hit still deals blockedDamage × its damage (after armour).
// Heavy weapons pay for their burst (data/weapons.csv): heldMoveMult slows the fighter while a charged swing is held in the
// stance, holdLimit lowers a swing held too long (the charge drops to combat.holdDropCharge), and recovery after every
// strike slows the fighter (combat.recoverySlow) and leaves him unable to block.
// Dual wield (a dualWield weapon in each hand, the left one in the equipment's 'shield' slot): the strikes ALTERNATE right,
// left, right …; the timer after each strike is combat.dualWield.interval × the main (right-hand) weapon's swingTime, and each
// strike deals combat.dualWield.damage × the damage of the hand that strikes (its own weapon's damage, armorPen …). The held
// swing works the same (the first strike instant on contact, the next after the interval). Reach, the recharge range, the
// hold rules and heldMoveMult come from the main weapon; the recovery from the weapon that struck.
import { CONFIG } from '../config.js';
import { angDiff, clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';
import { NATURAL_WEAPONS, getItem } from '../items/items.js';
import { damageMultiplier, hitChanceAt, trainSkill } from './skills.js';
import { armorAt, blockChance, damageAfterArmor, effectiveAR, hasShield, rollLocation, throughBlock } from './defense.js';

// Weapon stats by item id (cached); an animal's natural attack (items.js NATURAL_WEAPONS); no item / not a weapon → bare
// hands (CONFIG.combat.unarmed).
const weaponCache = {};
export function getWeapon(id) {
  if (weaponCache[id]) return weaponCache[id];
  const it = getItem(id);
  const W = it && it.type === 'weapon' ? { id, name: it.name, model: it.model, ...it.stats } : NATURAL_WEAPONS[id] || CONFIG.combat.unarmed;
  return (weaponCache[id] = W);
}

// Per-fighter combat state (transient: never saved, a loaded fighter starts with a ready swing).
// cooldown: seconds of recharge left (0 = a held swing is ready); paused: recharging stopped (target out of range);
// phase: 'idle' | 'strike' | 'follow' (animation only: the hit is already decided); sinceSwing: s since the last swing.
// held: s the charged swing has been held in the stance; recover: s of recovery left after a strike; lowered: s since the
// weapon was lowered at its holdLimit (99 = not recently; animation only).
// offhand: the left hand's weapon id when dual-wielding (else null); hand: 'R' | 'L', the hand of the NEXT strike;
// lastHand: the hand of the last strike (animation).
export function createCombat(weapon, offhand = null) {
  return { weapon, offhand, hand: 'R', lastHand: 'R', cooldown: 0, paused: false, phase: 'idle', phaseT: 0, target: null, swingTarget: null, swingAngle: null, sinceSwing: 99, strikeFrom: 1,
    held: 0, recover: 0, lowered: 99 };
}

// dual wield: a dualWield weapon in both hands; the weapon of the next strike; the timer length after a strike
export const isDual = c => !!c.offhand && !!getWeapon(c.weapon).dualWield && !!getWeapon(c.offhand).dualWield;
export const strikeWeapon = c => getWeapon(isDual(c) && c.hand === 'L' ? c.offhand : c.weapon);
export const cycleTime = c => getWeapon(c.weapon).swingTime * (isDual(c) ? CONFIG.combat.dualWield.interval : 1);

export const isReady = c => c.cooldown <= 0;
export const chargeProgress = c => clamp(1 - (c.cooldown || 0) / cycleTime(c), 0, 1);
export const isSwinging = c => c.phase === 'strike';
// In a fight stance (weapon raised with the recharge, held when ready): a target selected, or a recent swing.
export const inStance = c => !!c.target || c.sinceSwing < CONFIG.combat.stanceTime;
export const isHolding = c => isReady(c) && c.phase !== 'strike' && inStance(c);   // a charged swing held up, ready to fall
export const isRecovering = c => c.recover > 0;
// Movement speed factor (slowed, never stopped): the strike (moveSlow), the recovery after it (recoverySlow), a held heavy
// swing (the weapon's heldMoveMult); the strongest one counts.
export function moveFactor(c) {
  const C = CONFIG.combat; let f = 1;
  if (isSwinging(c)) f = C.moveSlow;
  if (isRecovering(c)) f = Math.min(f, C.recoverySlow);
  if (isHolding(c)) f = Math.min(f, getWeapon(c.weapon).heldMoveMult ?? 1);
  return f;
}
// 0 … 1: how close a held swing is to its holdLimit (0 without a limit); the strain shows near 1.
export const holdStrain = c => { const L = getWeapon(c.weapon).holdLimit || 0; return L > 0 && isHolding(c) ? clamp(c.held / L, 0, 1) : 0; };

// Distance from the attacker's centre to the target's edge.
export const gap = (a, t) => Math.hypot(t.x - a.x, t.z - a.z) - (t.radius || 0);
// the weapon's reach of a fighter: + data/config.json mount.reachBonus for a rider (he strikes from above)
export const reachOf = (a, W) => W.reach + (a.riding ? CONFIG.mount.reachBonus : 0);
export const inReach = (a, t, W) => gap(a, t) <= reachOf(a, W);
// Within rechargeRange × reach of the target (or no target): the timer recharges and the wind-up may show.
export const inRechargeRange = (e, W = getWeapon(e.combat.weapon)) => !e.combat.target || gap(e, e.combat.target) <= reachOf(e, W) * CONFIG.combat.rechargeRange;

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

export function setWeapon(c, id, offhand = null) {
  c.weapon = id; c.offhand = offhand; c.cooldown = Math.min(c.cooldown, cycleTime(c)); c.held = 0;
  if (!isDual(c)) c.hand = 'R';
}

// The strike: decide the hit now, reset the timer, then play the short strike animation (leaving reach no longer matters).
function strike(e, target, angle) {
  const c = e.combat, dual = isDual(c), W = strikeWeapon(c);
  c.strikeFrom = Math.max(e.raise ?? 1, .75);   // the pose the strike starts from (a lowered weapon snaps up first)
  c.phase = 'strike'; c.phaseT = 0; c.cooldown = cycleTime(c); c.paused = false; c.sinceSwing = 0; c.held = 0; c.recover = W.recovery || 0;
  c.swingTarget = target; c.swingAngle = target ? Math.atan2(target.x - e.x, target.z - e.z) : angle;
  c.lastHand = dual ? c.hand : 'R';
  resolveSwing(e, W, dual ? CONFIG.combat.dualWield.damage : 1);
  if (dual) c.hand = c.hand === 'R' ? 'L' : 'R';   // the strikes alternate between the hands
}

// Per frame, for a living fighter.
export function updateCombat(e, dt) {
  const c = e.combat, W = getWeapon(c.weapon), C = CONFIG.combat;
  if (c.target && (!c.target.alive || !c.target.manager)) c.target = null;
  c.sinceSwing += dt;
  // recharge: always without a target; with one only within rechargeRange × reach (else paused where it is)
  c.paused = c.cooldown > 0 && !inRechargeRange(e, W);
  if (!c.paused) c.cooldown = Math.max(0, c.cooldown - dt);
  c.recover = Math.max(0, c.recover - dt); c.lowered += dt;
  // a held swing tires the arm: after the weapon's holdLimit it is lowered and keeps only holdDropCharge of its charge
  if (isHolding(c) && W.holdLimit > 0) {
    if ((c.held += dt) >= W.holdLimit) { c.held = 0; c.cooldown = cycleTime(c) * (1 - C.holdDropCharge); c.lowered = 0; combatEvents.emit('lower', { attacker: e, weapon: W }); }
  } else if (!isReady(c) || !inStance(c)) c.held = 0;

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
// mult: the damage share of this strike (a dual-wield strike: combat.dualWield.damage)
function resolveSwing(e, W, mult = 1) {
  const c = e.combat;
  combatEvents.emit('swing', { attacker: e, angle: c.swingAngle, weapon: W, hand: c.lastHand });
  if (c.swingTarget) return tryHit(e, c.swingTarget, W, mult);
  // free swing: everything hittable in reach and within the arc in front (none: a swing at the air)
  const list = e.manager.near(e.x, e.z, reachOf(e, W) + 1, { exclude: e, filter: o => o.hittable && o !== e && o.team !== e.team && o.alive })
    .filter(o => inReach(e, o, W) && Math.abs(angDiff(c.swingAngle, Math.atan2(o.x - e.x, o.z - e.z))) <= CONFIG.combat.freeSwingArc);
  if (!list.length) return combatEvents.emit('miss', { attacker: e, target: null, reason: 'air' });
  for (const o of list) tryHit(e, o, W, mult);
}

function tryHit(e, t, W, mult = 1) {
  if (Math.random() > hitChance(e, t, W)) return combatEvents.emit('miss', { attacker: e, target: t, reason: 'miss' });
  const d = Math.hypot(t.x - e.x, t.z - e.z) || 1, dirX = (t.x - e.x) / d, dirZ = (t.z - e.z) / d;
  // the hit lands: a shield (or a parry) may still stop it, all of it or all but the weapon's blockedDamage share, less what
  // the shield's breakResist stops (a parry has none)
  const blocked = Math.random() < blockChance(t), through = blocked ? throughBlock(W, t) : 1;
  const parry = blocked && !hasShield(t);
  if (blocked) {
    t.onBlock?.({ source: e, dirX, dirZ, weapon: W, parry });
    if (t.type === 'player') trainSkill('blocking');
  }
  const skill = e.skill?.(W.weaponClass) ?? 0, scale = e.stats?.damageScale ?? 1;
  const raw = (W.damage[0] + Math.random() * (W.damage[1] - W.damage[0])) * scale * damageMultiplier(skill) * through * mult;
  const location = rollLocation(), worn = armorAt(t, location), armor = effectiveAR(worn, W.armorPen || 0);
  const dr = t.damageReduction || 0;   // a riding animal's protection (data/mounts.csv), after the armour
  let damage = through > 0 ? damageAfterArmor(raw, location, armor, t.stats?.toughness || 0) : 0; const pierced = worn > 0 && armor < worn;
  if (damage && dr) damage = Math.max(1, Math.round(damage * (1 - dr)));
  if (blocked) combatEvents.emit('block', { attacker: e, target: t, weapon: W, parry, damage });   // damage > 0: it went through
  if (!damage) return;
  const wasAlive = t.alive;
  t.onHit({ source: e, damage, dirX, dirZ, weapon: W, knockback: W.knockback * (blocked ? .5 : 1), location, blocked });
  combatEvents.emit('hit', { attacker: e, target: t, damage, weapon: W, location, armor, worn, pierced, blocked });
  if (e.type === 'player' && W.weaponClass) {   // a landed hit trains the weapon skill; dummies only up to dummyCap
    if (t.type === 'enemy') trainSkill(W.weaponClass);
    else if (t.type === 'dummy') trainSkill(W.weaponClass, CONFIG.skills.dummyCap);
  }
  if (wasAlive && !t.alive) combatEvents.emit('death', { entity: t, killer: e });
}
