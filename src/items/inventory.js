// The hero's pack and equipment: weight and carry capacity, and every item move the UI can ask for
// (pack ↔ equipment slot ↔ loot bag ↔ a fire pit's cooking slot ↔ ground), eating food from the pack, buying from and selling to
// a merchant (money = zlaťáky).
// Hands: the 'shield' slot is the left hand. A two-handed weapon (hands 2) empties it (the shield goes to the pack); a shield
// put into it while a two-handed weapon is held sends that weapon to the pack; an off-hand weapon (dualWield) goes there only
// beside a dualWield weapon in the right hand (a shield and an off-hand weapon are mutually exclusive: one slot). Each such
// move shows a short message. The data lives in gameState (inventory, player.equipment) and in the
// loot bag records; this module only changes that data and announces it ('changed'), the views follow.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { createEmitter } from '../utils/events.js';
import { CURRENCY, SLOTS, canDualWield, countName, fitsSlot, foodOf, getItem, isTwoHanded, itemWeight } from './items.js';
import { eatFood } from './food.js';
import { addToBag } from '../entities/LootBag.js';
import { isCooking, pitState, refuseCooking, startCooking } from './cooking.js';

/* ---------- weight and carry capacity (pure, read every frame by the hero's movement) ---------- */
export function carriedWeight() {
  let w = 0;
  for (const it of gameState.inventory) w += itemWeight(it);
  for (const s of SLOTS) w += itemWeight(gameState.player.equipment?.[s]);
  return w;
}
export const loadRatio = () => carriedWeight() / CONFIG.inventory.capacity;
// up to slowAt × capacity: full speed; up to the capacity: slowFactor; over it: overFactor
export function loadSpeedFactor(r = loadRatio()) {
  const I = CONFIG.inventory;
  return r > 1 ? I.overFactor : r > I.slowAt ? I.slowFactor : 1;
}

/* =====================================================================
   ITEM REFERENCES: where an item is
   { kind: 'inv', i } pack cell · { kind: 'equip', slot } worn · { kind: 'loot', bag, i } in a loot bag (entity) · { kind: 'ground' }
   · { kind: 'fire', pit } the cooking slot of a fire pit (pit = its settlement id; items/cooking.js)
   ===================================================================== */
// ctx = { entities, notify(text, kind) }; dropToGround(inst) spawns or fills a loot bag at the hero's feet
export function createInventory({ entities, notify, dropToGround }) {
  const events = createEmitter();
  const inv = () => gameState.inventory, eq = () => gameState.player.equipment;
  const changed = () => { entities.player.refreshEquipment(); events.emit('changed'); };
  const fail = msg => { if (msg) notify(msg, 'error'); return false; };

  function get(ref) {
    if (ref.kind === 'inv') return inv()[ref.i] || null;
    if (ref.kind === 'equip') return eq()[ref.slot] || null;
    if (ref.kind === 'loot') return ref.bag.state.items[ref.i] || null;
    if (ref.kind === 'fire') return pitState(ref.pit).item || null;
    return null;
  }
  function set(ref, inst) {
    if (ref.kind === 'inv') inv()[ref.i] = inst || null;
    else if (ref.kind === 'equip') eq()[ref.slot] = inst || null;
    else if (ref.kind === 'loot') { if (inst) ref.bag.state.items[ref.i] = inst; else ref.bag.state.items.splice(ref.i, 1); }
    else if (ref.kind === 'fire') { const s = pitState(ref.pit); s.item = inst || null; if (!inst) s.endsAt = null; }   // taken out: cooking stops
  }
  const fits = (inst, slot) => !inst || fitsSlot(inst.id, slot, eq());
  const slotRefusal = (inst, slot) => slot === 'shield' && getItem(inst.id)?.type === 'weapon'
    ? (getItem(inst.id).stats.dualWield ? `${getItem(inst.id).name} do levé ruky jen s dýkou v pravé ruce` : `Do levé ruky patří štít nebo druhá dýka`)
    : `${getItem(inst.id).name} nepatří do slotu`;
  const nm = inst => getItem(inst.id)?.name ?? inst.id;
  // After an item went into (or left) a hand: keep the hands consistent, moving what no longer fits into the pack (or onto the
  // ground when the pack is full). placed = the slot that changed. Returns the message explaining the move, or null.
  function settleHands(placed) {
    const e = eq(), w = e.weapon, l = e.shield, offWeapon = l && getItem(l.id)?.type === 'weapon';
    if (placed === 'weapon' && w && l && isTwoHanded(w.id)) { e.shield = null; stow(l); return `${nm(w)} je obouruční: ${nm(l)} jde do batohu`; }
    if (placed === 'weapon' && w && offWeapon && !canDualWield(w.id)) { e.shield = null; stow(l); return `${nm(l)} jde do batohu: druhou dýku lze nosit jen s dýkou v pravé ruce`; }
    if (placed === 'shield' && l && !offWeapon && w && isTwoHanded(w.id)) { e.weapon = null; stow(w); return `${nm(w)} jde do batohu: obouruční zbraň potřebuje obě ruce, levou teď drží ${nm(l)}`; }
    if (!w && offWeapon) { e.weapon = l; e.shield = null; }   // the right hand emptied: the off-hand weapon moves into it
    return null;
  }
  const settle = slot => { const m = settleHands(slot); if (m) notify(m); };
  const firstFree = () => inv().findIndex(c => !c);
  const heavy = kg => carriedWeight() + kg > CONFIG.inventory.refuseAt * CONFIG.inventory.capacity + 1e-9;
  const refuseHeavy = () => fail(`Příliš těžké: víc než ${Math.round(CONFIG.inventory.refuseAt * CONFIG.inventory.capacity)} kg neuneseš`);

  // Put an item into the pack: onto a stack of the same kind, else the first free cell (or `prefer` if it is free).
  function addToPack(inst, prefer = -1) {
    const it = getItem(inst.id); if (!it) return false;
    if (it.stackable) { const s = inv().find(c => c && c.id === inst.id); if (s) { s.n += inst.n; return true; } }
    const i = prefer >= 0 && !inv()[prefer] ? prefer : firstFree(); if (i < 0) return false;
    inv()[i] = { ...inst }; return true;
  }

  // Drop / unequip helper: an item leaving a slot goes to the pack, or to the ground if the pack is full.
  const stow = inst => { if (inst && !addToPack(inst)) dropToGround(inst); };

  // Move an item from one place to another; returns true if anything changed.
  function move(from, to) {
    const a = get(from); if (!a) return false;
    if (from.kind === to.kind && (from.i === to.i && from.bag === to.bag) && from.slot === to.slot && from.pit === to.pit) return false;
    if (to.kind === 'fire') {   // onto the fire: only raw meat into an empty slot, up to cooking.maxStack pieces (the rest stays)
      if (from.kind === 'fire') return false;
      const r = refuseCooking(to.pit, a); if (r) return fail(r);
      const n = startCooking(to.pit, a);
      if (n >= a.n) set(from, null); else a.n -= n;
      return done(from, to);
    }
    if (from.kind === 'fire' && isCooking(from.pit)) notify('Pečení přerušeno: maso je zpět syrové');
    const fromBag = from.kind === 'loot' || from.kind === 'fire';
    if (fromBag && to.kind !== 'loot' && to.kind !== 'ground' && heavy(itemWeight(a))) return refuseHeavy();
    if (to.kind === 'ground') { set(from, null); dropToGround(a); if (from.kind === 'equip') settle(from.slot); return done(from, to); }
    if (to.kind === 'loot') {   // into a bag (from the pack or a slot)
      if (from.kind === 'loot' && from.bag === to.bag) return false;
      set(from, null); addToBag(to.bag, a); if (from.kind === 'equip') settle(from.slot); return done(from, to);
    }
    if (to.kind === 'equip') {   // equip, swapping with what is worn
      if (from.kind === 'equip') {   // between the two hands: only two dualWield weapons trade places
        const b = get(to); if (!b || !canDualWield(a.id) || !canDualWield(b.id)) return fail(slotRefusal(a, to.slot));
        set(from, b); set(to, a); return done(from, to);
      }
      if (!fits(a, to.slot)) return fail(slotRefusal(a, to.slot));
      const old = get(to);
      set(from, null); set(to, a);
      if (old) { if (from.kind === 'inv' && !inv()[from.i]) inv()[from.i] = old; else stow(old); }
      settle(to.slot);
      return done(from, to);
    }
    // to the pack
    const b = get(to), ia = getItem(a.id);
    if (b && b.id === a.id && ia.stackable) { b.n += a.n; set(from, null); return done(from, to); }   // merge stacks
    if (!b) { set(to, a); set(from, null); if (from.kind === 'equip') settle(from.slot); return done(from, to); }
    if (from.kind === 'inv') { inv()[from.i] = b; inv()[to.i] = a; return done(from, to); }         // swap two pack cells
    if (from.kind === 'equip' && fits(b, from.slot)) { set(from, b); set(to, a); settle(from.slot); return done(from, to); }   // swap with a fitting item
    if (!addToPack(a)) return fail('Batoh je plný');                                             // occupied: first free cell instead
    set(from, null); if (from.kind === 'equip') settle(from.slot); return done(from, to);
  }
  function done(...refs) { for (const r of refs) { if (r.kind === 'loot') events.emit('lootChanged', r.bag); if (r.kind === 'fire') events.emit('fireChanged', r.pit); } changed(); return true; }

  // "Vzít vše" / double-click on the fire pit's slot: into the pack (onto a stack of the same item, else the first free cell).
  function takeFromFire(pit) {
    const a = pitState(pit).item; if (!a) return false;
    const s = inv().findIndex(c => c && c.id === a.id && getItem(a.id)?.stackable), i = s >= 0 ? s : firstFree();
    if (i < 0) return fail('Batoh je plný');
    return move({ kind: 'fire', pit }, { kind: 'inv', i });
  }

  // Double-click: equip from the pack (swap) or unequip to the pack. A dualWield weapon goes into the left hand when the right
  // hand already holds a dualWield weapon and the left hand is free (or holds another off-hand weapon); else into the right hand.
  function equipFromPack(i) {
    const a = inv()[i], it = getItem(a?.id); let slot = it?.slot; if (!slot) return false;
    const l = eq().shield;
    if (slot === 'weapon' && it.stats.dualWield && canDualWield(eq().weapon?.id) && (!l || getItem(l.id)?.type === 'weapon')) slot = 'shield';
    return move({ kind: 'inv', i }, { kind: 'equip', slot });
  }
  function unequip(slot) {
    const a = eq()[slot]; if (!a) return false;
    const i = firstFree(); if (i < 0) return fail('Batoh je plný');
    return move({ kind: 'equip', slot }, { kind: 'inv', i });
  }

  // Take everything from a bag that fits under the weight limit; returns true if the bag is now empty.
  function takeAll(bag) {
    let refused = false, full = false;
    for (let i = 0; i < bag.state.items.length;) {
      const a = bag.state.items[i];
      if (heavy(itemWeight(a))) { refused = true; i++; continue; }
      if (!addToPack(a)) { full = true; i++; continue; }
      bag.state.items.splice(i, 1);
    }
    if (refused) refuseHeavy(); else if (full) fail('Batoh je plný');
    events.emit('lootChanged', bag); changed();
    return !bag.state.items.length;
  }

  // Double-click in the pack: eat food, else equip.
  function useFromPack(i) {
    const a = inv()[i]; if (!a) return false;
    if (foodOf(a.id)) return eat(i);
    return equipFromPack(i);
  }
  // Eat one piece of a food stack: it starts (or refreshes) its effect (items/food.js).
  function eat(i) {
    const a = inv()[i], F = foodOf(a?.id), hero = entities.player; if (!F || !hero?.alive) return false;
    const r = eatFood(hero, a.id); if (!r) return false;
    if (--a.n <= 0) inv()[i] = null;
    notify(r.replaced ? `${getItem(a.id).name} nahradil${getItem(a.id).gender === 'f' ? 'a' : getItem(a.id).gender === 'n' ? 'o' : ''} ${getItem(r.replaced)?.nameAcc ?? getItem(r.replaced)?.name ?? r.replaced}` : r.refreshed ? `${getItem(a.id).name}: účinek obnoven na ${Math.round(F.duration / 60)} min` : `${getItem(a.id).name}: +${F.hpBonus} max. zdraví na ${Math.round(F.duration / 60)} min`);
    changed(); return true;
  }

  // How many pieces of an item the pack holds (all stacks), and taking n of them out (→ false if there are not enough).
  const count = id => inv().reduce((s, c) => s + (c && c.id === id ? c.n : 0), 0);
  function take(id, n) {
    if (count(id) < n) return false;
    for (let i = 0; i < inv().length && n > 0; i++) { const c = inv()[i]; if (!c || c.id !== id) continue;
      const k = Math.min(c.n, n); c.n -= k; n -= k; if (c.n <= 0) inv()[i] = null; }
    return true;
  }
  // Buy n pieces of a merchant's offer { id, price } into the pack (into cell `prefer` if it is free): checks the money, the
  // carry limit (the same as for pickups) and the room in the pack; on any shortage a short message and nothing happens.
  function buy(offer, n = 1, prefer = -1) {
    const it = getItem(offer.id); if (!it || n < 1) return false;
    if (!it.stackable) n = 1;
    const cost = offer.price * n;
    if (count(CURRENCY) < cost) return fail('Nemáš dost zlaťáků');
    const dw = it.weight * n - getItem(CURRENCY).weight * cost;
    if (dw > 0 && heavy(dw)) return fail('Neuneseš víc');
    const stack = it.stackable && inv().some(c => c && c.id === it.id), coinsGone = count(CURRENCY) === cost;
    if (!stack && firstFree() < 0 && !coinsGone) return fail('Batoh je plný');
    take(CURRENCY, cost); addToPack({ id: it.id, n }, prefer);
    notify(`Koupeno: ${it.name}${n > 1 ? ' × ' + n : ''} za ${countName(CURRENCY, cost)}`);
    changed(); return true;
  }

  // Sell n pieces from pack cell i for unitPrice zlaťáků each (the trade window checks what the merchant buys): the coins go
  // onto the pack's coin stack (or into the freed cell). The currency itself is never sold; worn items are not in the pack.
  // Returns the sold instance { id, n } or null.
  function sell(i, n, unitPrice) {
    const a = inv()[i], it = a && getItem(a.id); if (!it || n < 1) return null;
    if (a.id === CURRENCY) { fail('Peníze se neprodávají'); return null; }
    n = Math.min(n, a.n);
    const pay = unitPrice * n, dw = getItem(CURRENCY).weight * pay - it.weight * n;
    if (dw > 0 && heavy(dw)) { fail('Neuneseš víc'); return null; }
    if (!count(CURRENCY) && n < a.n && firstFree() < 0) { fail('Batoh je plný'); return null; }
    if (n >= a.n) inv()[i] = null; else a.n -= n;
    addToPack({ id: CURRENCY, n: pay });
    notify(`Prodáno: ${it.name}${n > 1 ? ' × ' + n : ''} za ${countName(CURRENCY, pay)}`);
    changed(); return { id: a.id, n };
  }

  // A gift (quest reward): into the pack whatever the weight (the overweight rules then apply); with no room, in a bag at
  // the hero's feet.
  function give(inst) {
    if (!addToPack(inst)) dropToGround?.(inst);
    changed(); return true;
  }

  // Keys 1 / 2 / 3: equip the first weapon of a class from the pack.
  function quickEquip(weaponClass) {
    const i = inv().findIndex(c => c && getItem(c.id)?.stats.weaponClass === weaponClass);
    if (i < 0) return fail('V batohu není žádná zbraň této třídy');
    return equipFromPack(i);
  }

  return { events, get, move, takeFromFire, sell, equipFromPack, useFromPack, eat, count, buy, give, unequip, takeAll, quickEquip, addToPack: inst => { const ok = addToPack(inst); if (ok) changed(); return ok; }, stow };
}
