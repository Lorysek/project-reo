// Character window (C / I or the on-screen button), titled with the hero's name: left the hero (the high-detail portrait,
// ui/portraitView.js, with labelled equipment slots around it, stats below), right the pack (a cols × rows grid, one item per cell, stack counts) with the carried weight.
// A loot panel opens beside it for a loot bag, the "Ohniště" panel for a fire pit (items/cooking.js: one slot for raw meat, the
// countdown with a progress bar in its header). Drag & drop between pack, slots, loot and the fire; dragging outside the windows
// drops the item on the ground; double-click equips / unequips / takes (raw meat in the pack goes onto an open fire); a tooltip
// shows the stats and a comparison.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { SLOTS, SLOT_NAMES, getItem } from '../items/items.js';
import { carriedWeight } from '../items/inventory.js';
import { SKILL_KEYS, damageMultiplier, heroSkill, hitChanceAt, skillName } from '../combat/skills.js';
import { armorAt, armorReduction, blockChance } from '../combat/defense.js';
import { getWeapon } from '../combat/swing.js';
import { clamp } from '../utils/math.js';
import { baseMaxHealth, foodHpBonus, foodSlots, formatLeft } from '../items/food.js';
import { esc, itemStatLines, itemTypeName } from './itemText.js';
import { cookingEvents, cookingLeft, cookingProgress, isCooking, pitState } from '../items/cooking.js';

const fmt = (v, d = 1) => v.toFixed(d);
const pct = v => `${Math.round(v * 100)} %`;

// ctx: { player, inventory (items/inventory.js API), icons (item id → data URL), preview (portrait view), onToggle(open) }
export function createCharWindow({ player, inventory, icons, preview, onToggle }, root = document.getElementById('windows')) {
  const I = CONFIG.inventory, N = I.cols * I.rows;
  const charwin = root.querySelector('#charwin'), lootwin = root.querySelector('#lootwin'), firewin = root.querySelector('#firewin');
  const fireCell = firewin.querySelector('[data-kind=fire]'), fireStatus = firewin.querySelector('.cook'), fireBar = firewin.querySelector('.cookbar'), fireNote = firewin.querySelector('.spot span'), fireTake = firewin.querySelector('[data-action=takefire]');
  const grid = charwin.querySelector('.grid'), statsEl = charwin.querySelector('.stats'), slotsEl = charwin.querySelector('.paperdoll');
  const wText = charwin.querySelector('.wtext'), wBar = charwin.querySelector('.wbar i'), lootGrid = lootwin.querySelector('.lootgrid');
  const tip = document.getElementById('tooltip'), ghost = document.getElementById('dragghost'), overIcon = document.getElementById('overweight');
  let open = false, bag = null, pit = null, statsT = 0, fireT = 0;

  /* ---------- building the cells ---------- */
  grid.style.gridTemplateColumns = `repeat(${I.cols}, var(--cell))`;
  const cells = Array.from({ length: N }, (_, i) => { const c = document.createElement('div'); c.className = 'cell'; c.dataset.kind = 'inv'; c.dataset.i = i; grid.appendChild(c); return c; });
  const slotEls = {};
  for (const s of SLOTS) { const el = slotsEl.querySelector(`[data-slot=${s}]`); el.dataset.kind = 'equip'; el.innerHTML = `<div class="cell"></div><span>${SLOT_NAMES[s]}</span>`; slotEls[s] = el; }
  const previewEl = slotsEl.querySelector('.preview'), title = charwin.querySelector('.winhead h3');

  const fill = (el, inst) => {
    el.innerHTML = inst ? `<img src="${icons[inst.id] || ''}" alt="" draggable="false">${inst.n > 1 ? `<b>${inst.n}</b>` : ''}` : '';
    el.classList.toggle('full', !!inst);
  };
  function renderPack() {
    gameState.inventory.forEach((inst, i) => fill(cells[i], inst));
    for (const s of SLOTS) fill(slotEls[s].firstChild, gameState.player.equipment[s]);
    preview.setEquipment(gameState.player.equipment);
    renderWeight(); renderStats();
  }
  function renderWeight() {
    const w = carriedWeight(), r = w / I.capacity;
    wText.textContent = `${fmt(w)} / ${I.capacity} kg`;
    wBar.style.width = `${clamp(r / I.refuseAt, 0, 1) * 100}%`;
    wBar.parentElement.dataset.load = r > 1 ? 'over' : r > I.slowAt ? 'heavy' : 'ok';
    wBar.parentElement.title = r > 1 ? 'Přetížení: rychlost −50 %' : r > I.slowAt ? 'Těžký náklad: rychlost −10 %' : 'Normální rychlost';
    overIcon.hidden = r <= 1;
  }
  function renderLoot() {
    lootwin.hidden = !bag;
    if (!bag) return;
    const items = bag.state.items, n = Math.max(8, Math.ceil((items.length + 1) / 4) * 4);
    lootGrid.innerHTML = '';
    for (let i = 0; i < n; i++) { const c = document.createElement('div'); c.className = 'cell'; if (i < items.length) { c.dataset.kind = 'loot'; c.dataset.i = i; } else c.dataset.kind = 'lootfree'; fill(c, items[i]); lootGrid.appendChild(c); }
  }
  // the weapon's niche (data/weapons.csv): armour piercing, damage through a block, parry
  const weaponTraits = W => [W.id && `průraz ${pct(W.armorPen || 0)}`, W.blockedDamage && `přes blok ${pct(W.blockedDamage)}`, W.parryBonus && `kryt +${pct(W.parryBonus)}`,
    W.hands >= 2 && 'obouruční'].filter(Boolean).map(s => ` · ${s}`).join('');
  // the weapon line: one weapon, or both daggers of a dual wield (alternating strikes, each a share of its own damage)
  function weaponLine(W, sk) {
    const off = player.offhandId, D = CONFIG.combat.dualWield;
    if (!off) return `${esc(W.name)} ${W.damage[0]}–${W.damage[1]} ×${fmt(damageMultiplier(sk), 2)} · švih ${W.swingTime} s${weaponTraits(W)}`;
    const O = getWeapon(off);
    return `${esc(W.name)} ${W.damage[0]}–${W.damage[1]} + ${esc(O.name)} ${O.damage[0]}–${O.damage[1]} ×${fmt(damageMultiplier(sk), 2)} · střídavě po ${fmt(W.swingTime * D.interval, 2)} s, úder za ${pct(D.damage)}${weaponTraits(W)}`;
  }
  // mounted: the animal and what it gives (speed × its speedMult, the reach bonus, its protection after the armour)
  function rideLine() {
    const M = player.riding; if (!M) return '';
    const D = M.def, dr = D.damageReduction;
    return `<div class="row"><span>Jízda</span><b>${esc(D.name)} <i>· rychlost ×${fmt(D.speedMult)} · dosah +${fmt(CONFIG.mount.reachBonus)}${dr ? ` · ochrana −${pct(dr)}` : ''}</i></b></div>`;
  }
  function renderStats() {
    const W = player.weapon, sk = W.weaponClass ? heroSkill(W.weaponClass) : 0, bc = blockChance(player, false);
    const ar = loc => { const a = armorAt(player, loc); return `${a}${a ? ` <i>(−${pct(armorReduction(a))})</i>` : ''}`; };
    const hit = hitChanceAt(sk);   // the same for every target: only shields and armour defend
    statsEl.innerHTML = `
      <div class="row"><span>Zdraví</span><b>${Math.ceil(player.health)} / ${player.maxHealth} <i>(základ ${baseMaxHealth()} + jídlo ${foodHpBonus(player)})</i></b></div>
      <div class="foods">${foodSlots(player).map(({ category, effect: f }) => `<div class="${f ? '' : 'none'}"><span>${category.name}</span><b>${f ? `${esc(getItem(f.id).name)} <i>+${getItem(f.id).stats.food.hpBonus} · ${formatLeft(f.left)}</i>` : '—'}</b></div>`).join('')}</div>
      <div class="row"><span>Zbroj (AR)</span><b>Hlava ${ar('head')} · Hruď ${ar('chest')} · Nohy ${ar('legs')}</b></div>
      <div class="row"><span>Zbraň</span><b>${weaponLine(W, sk)}</b></div>
      ${rideLine()}
      <div class="row"><span>Šance zásahu</span><b>${pct(hit)}</b><span>Šance bloku</span><b>${bc ? `${fmt(bc * 100)} %` : '—'}</b></div>
      <div class="skills">${SKILL_KEYS.map(k => `<div><span>${skillName(k)}</span><b>${fmt(heroSkill(k))}</b></div>`).join('')}</div>`;
  }

  // the fire pit panel: status in the header ("Peče se… 0:12" / "Upečeno" / empty), the progress bar, the slot
  function renderFire() {
    firewin.hidden = !pit;
    if (!pit) return;
    const K = CONFIG.cooking, s = pitState(pit.id), cooking = isCooking(pit.id), done = s.item?.id === K.output, left = Math.ceil(cookingLeft(pit.id));
    fireStatus.textContent = cooking ? `Peče se… ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : done ? 'Upečeno' : s.item ? '' : 'Prázdné';
    fireStatus.className = 'cook' + (cooking ? '' : done ? ' done' : ' idle');
    fireBar.firstChild.style.width = `${cookingProgress(pit.id) * 100}%`; fireBar.classList.toggle('done', done);
    fill(fireCell, s.item); fireCell.classList.toggle('busy', cooking);
    fireNote.textContent = cooking ? 'Vytažením pečení přerušíš.' : done ? 'Vezmi si pečené maso.' : `Syrové maso, nejvýš ${K.maxStack} kusů. Přetáhni ho sem nebo na něj dvojklikni v batohu.`;
    fireTake.disabled = !s.item;
  }

  /* ---------- open / close ---------- */
  function setOpen(v) {
    if (open === v) return; open = v; root.hidden = !v;
    if (!v) { bag = null; pit = null; hideTip(); endDrag(); }
    else {
      title.textContent = `Postava – ${player.name}`;
      preview.mount(previewEl); preview.setHero(player.hero, gameState.player.equipment); renderPack(); renderLoot(); renderFire();
    }
    onToggle?.(v);
  }
  function openLoot(b) { bag = b; pit = null; setOpen(true); renderLoot(); renderFire(); }
  function closeLoot() { bag = null; renderLoot(); }
  function openFire(p) { pit = p; bag = null; setOpen(true); renderLoot(); renderFire(); }
  function closeFire() { pit = null; renderFire(); }
  firewin.querySelector('.close').addEventListener('click', closeFire);
  fireTake.addEventListener('click', () => { if (pit) inventory.takeFromFire(pit.id); });
  charwin.querySelector('.close').addEventListener('click', () => setOpen(false));
  lootwin.querySelector('.close').addEventListener('click', closeLoot);
  lootwin.querySelector('[data-action=takeall]').addEventListener('click', () => { if (bag) inventory.takeAll(bag); });
  document.getElementById('charbtn').addEventListener('click', () => setOpen(!open));

  /* ---------- references from DOM cells ---------- */
  function refOf(el) {
    const c = el?.closest?.('[data-kind]'); if (!c || !root.contains(c)) return null;
    const k = c.dataset.kind;
    if (k === 'inv') return { kind: 'inv', i: +c.dataset.i };
    if (k === 'equip') return { kind: 'equip', slot: c.dataset.slot };
    if (k === 'loot') return bag ? { kind: 'loot', bag, i: +c.dataset.i } : null;
    if (k === 'lootfree') return bag ? { kind: 'loot', bag, i: bag.state.items.length } : null;
    if (k === 'fire') return pit ? { kind: 'fire', pit: pit.id } : null;
    return null;
  }

  /* ---------- tooltip ---------- */
  const statLines = itemStatLines;
  const sign = (v, d = 1, good = v > 0) => `<em class="${v === 0 ? '' : good ? 'up' : 'down'}">${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), d)}</em>`;
  function compare(it, ref) {
    if (!it.slot || ref.kind === 'equip') return '';
    const cur = getItem(gameState.player.equipment[it.slot]?.id);
    if (cur && cur.type !== it.type) return `<div class="cmp">${SLOT_NAMES[it.slot]}: ${esc(cur.name)}</div>`;   // a shield vs. an off-hand dagger
    if (!cur) return `<div class="cmp">${SLOT_NAMES[it.slot]}: nic nenošeno</div>`;
    if (cur.id === it.id) return `<div class="cmp">Stejné jako nošené</div>`;
    const a = it.stats, b = cur.stats, parts = [];
    if (it.type === 'weapon') {
      const avg = s => (s.damage[0] + s.damage[1]) / 2, dps = s => avg(s) / s.swingTime;
      parts.push(`poškození ${sign(avg(a) - avg(b))}`, `za s ${sign(dps(a) - dps(b), 2)}`, `švih ${sign(a.swingTime - b.swingTime, 1, a.swingTime < b.swingTime)} s`, `dosah ${sign(a.reach - b.reach)}`,
        `průraz ${sign(((a.armorPen || 0) - (b.armorPen || 0)) * 100, 0)} %`);
    }
    if (it.type === 'armor') parts.push(`AR ${sign(a.ar - b.ar, 0)}`);
    if (it.type === 'shield') parts.push(`blok ${sign((a.baseBlock - b.baseBlock) * 100, 0)} %`, `odolnost ${sign(((a.breakResist || 0) - (b.breakResist || 0)) * 100, 0)} %`);
    parts.push(`váha ${sign(it.weight - cur.weight, 1, it.weight < cur.weight)} kg`);
    return `<div class="cmp">Oproti <b>${esc(cur.name)}</b>: ${parts.join(' · ')}</div>`;
  }
  function showTip(ref, x, y) {
    const inst = ref && inventory.get(ref), it = getItem(inst?.id); if (!it) return hideTip();
    const type = itemTypeName(it);
    const hint = ref.kind === 'equip' ? 'Dvojklik: sundat' : ref.kind === 'loot' || ref.kind === 'fire' ? 'Dvojklik: vzít' : pit && it.id === CONFIG.cooking.input ? 'Dvojklik: na ohniště'
      : it.slot ? 'Dvojklik: nasadit' : it.stats.food ? 'Dvojklik: sníst' : '';
    tip.innerHTML = `<div class="name">${esc(it.name)}<span>${type}</span></div>` +
      statLines(it, inst.n).map(l => `<div>${l}</div>`).join('') + compare(it, ref) + (hint ? `<div class="hint">${hint}</div>` : '');
    tip.hidden = false; moveTip(x, y);
  }
  function moveTip(x, y) { const r = tip.getBoundingClientRect(); tip.style.left = `${Math.min(x + 16, innerWidth - r.width - 8)}px`; tip.style.top = `${Math.min(y + 18, innerHeight - r.height - 8)}px`; }
  function hideTip() { tip.hidden = true; }

  /* ---------- drag & drop ---------- */
  let press = null, dragging = null;
  function endDrag() { press = null; dragging = null; ghost.hidden = true; document.body.classList.remove('dragging'); }
  root.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; const ref = refOf(e.target);
    if (!ref || !inventory.get(ref)) return;
    press = { ref, x: e.clientX, y: e.clientY }; e.preventDefault();
  });
  addEventListener('pointermove', e => {
    if (press && !dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
      dragging = press; hideTip(); ghost.src = icons[inventory.get(press.ref).id] || ''; ghost.hidden = false; document.body.classList.add('dragging');
    }
    if (dragging) { ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`; return; }
    if (!open) return;
    const ref = refOf(e.target);
    if (ref && inventory.get(ref)) { if (tip.hidden || tip.dataset.key !== JSON.stringify({ ...ref, bag: undefined })) { tip.dataset.key = JSON.stringify({ ...ref, bag: undefined }); showTip(ref, e.clientX, e.clientY); } else moveTip(e.clientX, e.clientY); }
    else if (!tip.hidden) { hideTip(); tip.dataset.key = ''; }
  });
  addEventListener('pointerup', e => {
    if (!dragging) { press = null; return; }
    const from = dragging.ref, over = document.elementFromPoint(e.clientX, e.clientY);
    const insideWin = over && (charwin.contains(over) || (!lootwin.hidden && lootwin.contains(over)) || (!firewin.hidden && firewin.contains(over)));
    const to = refOf(over) || (insideWin ? null : { kind: 'ground' });
    endDrag();
    if (to) inventory.move(from, to);
  });
  root.addEventListener('dblclick', e => {
    const ref = refOf(e.target); if (!ref || !inventory.get(ref)) return;
    if (ref.kind === 'inv' && pit && inventory.get(ref).id === CONFIG.cooking.input) inventory.move(ref, { kind: 'fire', pit: pit.id });   // onto the open fire
    else if (ref.kind === 'inv') inventory.useFromPack(ref.i);   // eat food, else equip
    else if (ref.kind === 'fire') inventory.takeFromFire(ref.pit);
    else if (ref.kind === 'equip') inventory.unequip(ref.slot);
    else if (ref.kind === 'loot') { const i = gameState.inventory.findIndex(c => !c); inventory.move(ref, { kind: 'inv', i: i < 0 ? 0 : i }); }
    hideTip(); tip.dataset.key = '';
  });

  inventory.events.on('changed', () => { renderWeight(); if (open) { renderPack(); renderLoot(); tip.dataset.key = ''; hideTip(); } });
  inventory.events.on('lootChanged', b => { if (b === bag) renderLoot(); });
  inventory.events.on('fireChanged', id => { if (id === pit?.id) renderFire(); });
  cookingEvents.on('cooked', ({ pit: id }) => { if (id === pit?.id) renderFire(); });

  // Per frame (real time): the preview and the stats while open; the loot panel closes when the bag is gone or out of reach.
  function update(dt, t) {
    if (!open) return;
    if (bag && (!bag.manager || bag.empty || Math.hypot(bag.x - player.x, bag.z - player.z) > I.lootRange + 1.5)) closeLoot();
    if (pit && (!player.alive || Math.hypot(pit.x - player.x, pit.z - player.z) > CONFIG.cooking.range + 1.5)) closeFire();
    if (pit && (fireT -= dt) <= 0) { fireT = .1; renderFire(); }   // the countdown
    preview.render(dt, t);
    if ((statsT -= dt) <= 0) { statsT = .25; renderStats(); }
  }

  renderWeight();
  return { get isOpen() { return open; }, get lootBag() { return bag; }, get firePit() { return pit; }, toggle: () => setOpen(!open), open: () => setOpen(true), close: () => setOpen(false), openLoot, closeLoot, openFire, closeFire, update };
}

