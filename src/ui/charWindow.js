// Character window (C / I or the on-screen button), titled with the hero's name: left the hero (the high-detail portrait,
// ui/portraitView.js, with labelled equipment slots around it, stats below), right the pack (a cols × rows grid, one item per cell, stack counts) with the carried weight.
// A loot panel opens beside it for a loot bag. Drag & drop between pack, slots and loot; dragging outside the windows
// drops the item on the ground; double-click equips / unequips / takes; a tooltip shows the stats and a comparison.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { CLASS_NAMES, SLOTS, SLOT_NAMES, getItem } from '../items/items.js';
import { carriedWeight } from '../items/inventory.js';
import { SKILL_KEYS, damageMultiplier, heroSkill, hitBonus, skillName } from '../combat/skills.js';
import { armorAt, armorReduction, blockChance } from '../combat/defense.js';
import { clamp } from '../utils/math.js';

const fmt = (v, d = 1) => v.toFixed(d);
const pct = v => `${Math.round(v * 100)} %`;
const kg = v => `${v < 10 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(1)} kg`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ctx: { player, inventory (items/inventory.js API), icons (item id → data URL), preview (portrait view), onToggle(open) }
export function createCharWindow({ player, inventory, icons, preview, onToggle }, root = document.getElementById('windows')) {
  const I = CONFIG.inventory, N = I.cols * I.rows;
  const charwin = root.querySelector('#charwin'), lootwin = root.querySelector('#lootwin');
  const grid = charwin.querySelector('.grid'), statsEl = charwin.querySelector('.stats'), slotsEl = charwin.querySelector('.paperdoll');
  const wText = charwin.querySelector('.wtext'), wBar = charwin.querySelector('.wbar i'), lootGrid = lootwin.querySelector('.lootgrid');
  const tip = document.getElementById('tooltip'), ghost = document.getElementById('dragghost'), overIcon = document.getElementById('overweight');
  let open = false, bag = null, statsT = 0;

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
  function renderStats() {
    const W = player.weapon, sk = W.weaponClass ? heroSkill(W.weaponClass) : 0, bc = blockChance(player);
    const ar = loc => { const a = armorAt(player, loc); return `${a}${a ? ` <i>(−${pct(armorReduction(a))})</i>` : ''}`; };
    const hit = clamp(CONFIG.combat.baseHit + hitBonus(sk) + (W.accuracy || 0), ...CONFIG.combat.hitChance);
    statsEl.innerHTML = `
      <div class="row"><span>Zdraví</span><b>${Math.ceil(player.health)} / ${player.maxHealth}</b></div>
      <div class="row"><span>Zbroj (AR)</span><b>Hlava ${ar('head')} · Hruď ${ar('chest')} · Nohy ${ar('legs')}</b></div>
      <div class="row"><span>Zbraň</span><b>${esc(W.name)} ${W.damage[0]}–${W.damage[1]} ×${fmt(damageMultiplier(sk), 2)} · švih ${W.swingTime} s</b></div>
      <div class="row"><span>Šance zásahu</span><b>${pct(hit)}</b><span>Šance bloku</span><b>${bc ? `${fmt(bc * 100)} %` : '—'}</b></div>
      <div class="skills">${SKILL_KEYS.map(k => `<div><span>${skillName(k)}</span><b>${fmt(heroSkill(k))}</b></div>`).join('')}</div>`;
  }

  /* ---------- open / close ---------- */
  function setOpen(v) {
    if (open === v) return; open = v; root.hidden = !v;
    if (!v) { bag = null; hideTip(); endDrag(); }
    else {
      title.textContent = `Postava – ${player.name}`;
      preview.mount(previewEl); preview.setHero(player.hero, gameState.player.equipment); renderPack(); renderLoot();
    }
    onToggle?.(v);
  }
  function openLoot(b) { bag = b; setOpen(true); renderLoot(); }
  function closeLoot() { bag = null; renderLoot(); }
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
    return null;
  }

  /* ---------- tooltip ---------- */
  function statLines(it, n = 1) {
    const s = it.stats, L = [];
    if (it.type === 'weapon') L.push(`Poškození ${s.damage[0]}–${s.damage[1]} · švih ${s.swingTime} s · dosah ${s.reach}`, `Třída: ${CLASS_NAMES[s.weaponClass]} (${skillName(s.weaponClass)} ${fmt(heroSkill(s.weaponClass))})`);
    if (it.type === 'armor') L.push(`AR ${s.ar} · snížení zásahu ${pct(armorReduction(s.ar))} (${SLOT_NAMES[it.slot].toLowerCase()})`);
    if (it.type === 'shield') L.push(`Blok ${pct(s.baseBlock)} + ${pct(s.skillBonus)} × Blokování`, `Teď: ${fmt((s.baseBlock + heroSkill('blocking') / 100 * s.skillBonus) * 100)} %`);
    L.push(it.stackable ? `Počet ${n} · váha ${kg(it.weight * n)} (${kg(it.weight)} / ks)` : `Váha ${kg(it.weight)}`);
    return L;
  }
  const sign = (v, d = 1, good = v > 0) => `<em class="${v === 0 ? '' : good ? 'up' : 'down'}">${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt(Math.abs(v), d)}</em>`;
  function compare(it, ref) {
    if (!it.slot || ref.kind === 'equip') return '';
    const cur = getItem(gameState.player.equipment[it.slot]?.id);
    if (!cur) return `<div class="cmp">${SLOT_NAMES[it.slot]}: nic nenošeno</div>`;
    if (cur.id === it.id) return `<div class="cmp">Stejné jako nošené</div>`;
    const a = it.stats, b = cur.stats, parts = [];
    if (it.type === 'weapon') {
      const avg = s => (s.damage[0] + s.damage[1]) / 2, dps = s => avg(s) / s.swingTime;
      parts.push(`poškození ${sign(avg(a) - avg(b))}`, `za s ${sign(dps(a) - dps(b), 2)}`, `švih ${sign(a.swingTime - b.swingTime, 1, a.swingTime < b.swingTime)} s`, `dosah ${sign(a.reach - b.reach)}`);
    }
    if (it.type === 'armor') parts.push(`AR ${sign(a.ar - b.ar, 0)}`);
    if (it.type === 'shield') parts.push(`blok ${sign((a.baseBlock - b.baseBlock) * 100, 0)} %`);
    parts.push(`váha ${sign(it.weight - cur.weight, 1, it.weight < cur.weight)} kg`);
    return `<div class="cmp">Oproti <b>${esc(cur.name)}</b>: ${parts.join(' · ')}</div>`;
  }
  function showTip(ref, x, y) {
    const inst = ref && inventory.get(ref), it = getItem(inst?.id); if (!it) return hideTip();
    const type = { weapon: 'zbraň', shield: 'štít', armor: 'zbroj', misc: 'předmět' }[it.type];
    const hint = ref.kind === 'equip' ? 'Dvojklik: sundat' : ref.kind === 'loot' ? 'Dvojklik: vzít' : it.slot ? 'Dvojklik: nasadit' : '';
    tip.innerHTML = `<div class="name">${esc(it.name)}<span>${type}${it.type === 'armor' ? ' · ' + SLOT_NAMES[it.slot].toLowerCase() : ''}</span></div>` +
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
    const insideWin = over && (charwin.contains(over) || (!lootwin.hidden && lootwin.contains(over)));
    const to = refOf(over) || (insideWin ? null : { kind: 'ground' });
    endDrag();
    if (to) inventory.move(from, to);
  });
  root.addEventListener('dblclick', e => {
    const ref = refOf(e.target); if (!ref || !inventory.get(ref)) return;
    if (ref.kind === 'inv') inventory.equipFromPack(ref.i);
    else if (ref.kind === 'equip') inventory.unequip(ref.slot);
    else if (ref.kind === 'loot') { const i = gameState.inventory.findIndex(c => !c); inventory.move(ref, { kind: 'inv', i: i < 0 ? 0 : i }); }
    hideTip(); tip.dataset.key = '';
  });

  inventory.events.on('changed', () => { renderWeight(); if (open) { renderPack(); renderLoot(); tip.dataset.key = ''; hideTip(); } });
  inventory.events.on('lootChanged', b => { if (b === bag) renderLoot(); });

  // Per frame (real time): the preview and the stats while open; the loot panel closes when the bag is gone or out of reach.
  function update(dt, t) {
    if (!open) return;
    if (bag && (!bag.manager || bag.empty || Math.hypot(bag.x - player.x, bag.z - player.z) > I.lootRange + 1.5)) closeLoot();
    preview.render(dt, t);
    if ((statsT -= dt) <= 0) { statsT = .25; renderStats(); }
  }

  renderWeight();
  return { get isOpen() { return open; }, get lootBag() { return bag; }, toggle: () => setOpen(!open), open: () => setOpen(true), close: () => setOpen(false), openLoot, closeLoot, update };
}

