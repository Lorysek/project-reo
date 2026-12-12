// Trade window (a merchant NPC, right-click): styled like the character window. Left the merchant's goods
// (items/shops.js getShop: CONFIG.merchants[shop].stock from data/merchants.csv: item, price in zlaťáky, stock null = unlimited;
// or the generated test shop, split into sections with a header each) as an item grid with the price under each
// item; right the hero's pack with the money (zlaťáky) and the carried weight. Buying: double-click a ware (Shift +
// double-click: CONFIG.trade.buyMany pieces) or drag it into the pack (into the cell it is dropped on, if free). The money,
// the carry limit and the room in the pack are checked (items/inventory.js buy): a short message and nothing happens if one
// is short. In the pack, double-click eats food (or equips), and items can be dragged between cells. A limited stock is
// counted down for this session only (not saved; every current offer is unlimited).
// The window closes beyond CONFIG.npc.leaveRange from the merchant, on death, with Esc or the close button.
import { CONFIG } from '../config.js';
import { gameState } from '../state/gameState.js';
import { CURRENCY, countName, getItem } from '../items/items.js';
import { carriedWeight } from '../items/inventory.js';
import { getShop } from '../items/shops.js';
import { clamp } from '../utils/math.js';
import { esc, itemStatLines, itemTypeName, kg } from './itemText.js';

// ctx: { player, inventory (items/inventory.js API), icons (item id → data URL), onToggle(open) }
export function createTradeWindow({ player, inventory, icons, onToggle }, root = document.getElementById('trade')) {
  const I = CONFIG.inventory, N = I.cols * I.rows;
  const win = root.querySelector('#tradewin'), title = win.querySelector('.winhead h3'), wares = win.querySelector('.wares'), grid = win.querySelector('.grid');
  const purse = win.querySelector('.purse span'), wText = win.querySelector('.wtext'), wBar = win.querySelector('.wbar i');
  const tip = document.getElementById('tooltip'), ghost = document.getElementById('dragghost');
  win.querySelector('.purse img').src = icons[CURRENCY] || '';
  let npc = null, offers = [], sections = null;

  grid.style.gridTemplateColumns = `repeat(${I.cols}, var(--cell))`;
  const cells = Array.from({ length: N }, (_, i) => { const c = document.createElement('div'); c.className = 'cell'; c.dataset.kind = 'inv'; c.dataset.i = i; grid.appendChild(c); return c; });
  const fill = (el, inst) => { el.innerHTML = inst ? `<img src="${icons[inst.id] || ''}" alt="" draggable="false">${inst.n > 1 ? `<b>${inst.n}</b>` : ''}` : ''; el.classList.toggle('full', !!inst); };

  /* ---------- rendering ---------- */
  // a sectioned shop (the test shop): a small header before the first ware of each section, which starts a new row
  function renderWares() {
    const money = inventory.count(CURRENCY);
    wares.classList.toggle('grouped', !!sections);
    wares.innerHTML = offers.map((o, k) => (sections && o.section !== offers[k - 1]?.section ? `<div class="wsec">${esc(sections[o.section]?.title ?? '')}</div>` : '') +
      `<div class="ware"><div class="cell full" data-kind="ware" data-k="${k}"><img src="${icons[o.id] || ''}" alt="" draggable="false">${o.stock != null ? `<b>${o.stock}</b>` : ''}</div>` +
      `<div class="price${o.price > money ? ' short' : ''}">${o.price}<img src="${icons[CURRENCY] || ''}" alt=""></div></div>`).join('');
  }
  function renderPack() {
    gameState.inventory.forEach((inst, i) => fill(cells[i], inst));
    purse.textContent = countName(CURRENCY, inventory.count(CURRENCY));
    const w = carriedWeight(), r = w / I.capacity;
    wText.textContent = `${w.toFixed(1)} / ${I.capacity} kg`;
    wBar.style.width = `${clamp(r / I.refuseAt, 0, 1) * 100}%`;
    wBar.parentElement.dataset.load = r > 1 ? 'over' : r > I.slowAt ? 'heavy' : 'ok';
    renderWares();
  }

  /* ---------- open / close ---------- */
  function open(n) {
    const shop = getShop(n?.state.shop); if (!shop) return false;
    if (npc !== n) { offers = shop.stock.filter(o => getItem(o.id)).map(o => ({ ...o })); sections = shop.sections || null; wares.scrollTop = 0; }
    npc = n; n.interact(player);
    title.textContent = `Obchod – ${n.name}`; root.hidden = false; renderPack(); onToggle?.(true);
    return true;
  }
  function close() { if (!npc) return; npc = null; root.hidden = true; hideTip(); endDrag(); onToggle?.(false); }
  win.querySelector('.close').addEventListener('click', close);

  function buy(k, n, prefer = -1) {
    const o = offers[k]; if (!o) return;
    if (o.stock != null) { n = Math.min(n, o.stock); if (n <= 0) return; }
    if (inventory.buy(o, n, prefer) && o.stock != null) { o.stock -= n; renderWares(); }
  }

  /* ---------- references, tooltip ---------- */
  function refOf(el) {
    const c = el?.closest?.('[data-kind]'); if (!c || !win.contains(c)) return null;
    return c.dataset.kind === 'ware' ? { kind: 'ware', k: +c.dataset.k } : c.dataset.kind === 'inv' ? { kind: 'inv', i: +c.dataset.i } : null;
  }
  const instOf = ref => ref?.kind === 'ware' ? (offers[ref.k] ? { id: offers[ref.k].id, n: 1 } : null) : ref?.kind === 'inv' ? gameState.inventory[ref.i] : null;
  function showTip(ref, x, y) {
    const inst = instOf(ref), it = getItem(inst?.id); if (!it) return hideTip();
    let extra = '';
    if (ref.kind === 'ware') {
      const o = offers[ref.k], money = inventory.count(CURRENCY);
      extra = `<div class="cmp">Cena: <em class="${o.price > money ? 'down' : 'up'}">${countName(CURRENCY, o.price)}</em> / ks · máš ${countName(CURRENCY, money)}${o.stock != null ? ` · zásoba ${o.stock}` : ''}</div>` +
        `<div class="hint">Dvojklik: koupit · Shift + dvojklik: ${CONFIG.trade.buyMany} ks · nebo přetáhni do batohu</div>`;
    } else extra = it.stats.food ? '<div class="hint">Dvojklik: sníst</div>' : it.slot ? '<div class="hint">Dvojklik: nasadit</div>' : '';
    tip.innerHTML = `<div class="name">${esc(it.name)}<span>${itemTypeName(it)}</span></div>` +
      itemStatLines(it, ref.kind === 'ware' ? 1 : inst.n).filter(l => ref.kind === 'inv' || !l.startsWith('Počet')).map(l => `<div>${l}</div>`).join('') +
      (ref.kind === 'ware' && it.stackable ? `<div>Váha ${kg(it.weight)} / ks</div>` : '') + extra;
    tip.hidden = false; moveTip(x, y);
  }
  function moveTip(x, y) { const r = tip.getBoundingClientRect(); tip.style.left = `${Math.min(x + 16, innerWidth - r.width - 8)}px`; tip.style.top = `${Math.min(y + 18, innerHeight - r.height - 8)}px`; }
  function hideTip() { tip.hidden = true; tip.dataset.key = ''; }

  /* ---------- drag & drop: a ware into the pack buys it; pack cells move ---------- */
  let press = null, dragging = null;
  function endDrag() { press = null; dragging = null; ghost.hidden = true; document.body.classList.remove('dragging'); }
  win.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; const ref = refOf(e.target);
    if (!ref || !instOf(ref)) return;
    press = { ref, x: e.clientX, y: e.clientY }; e.preventDefault();
  });
  addEventListener('pointermove', e => {
    if (!npc) return;
    if (press && !dragging && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) {
      dragging = press; hideTip(); ghost.src = icons[instOf(press.ref).id] || ''; ghost.hidden = false; document.body.classList.add('dragging');
    }
    if (dragging) { ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`; return; }
    const ref = refOf(e.target), key = ref ? JSON.stringify(ref) : '';
    if (ref && instOf(ref)) { if (tip.hidden || tip.dataset.key !== key) { tip.dataset.key = key; showTip(ref, e.clientX, e.clientY); } else moveTip(e.clientX, e.clientY); }
    else if (!tip.hidden && tip.dataset.key) hideTip();
  });
  addEventListener('pointerup', e => {
    if (!dragging) { press = null; return; }
    const from = dragging.ref, over = document.elementFromPoint(e.clientX, e.clientY), to = refOf(over), inPack = over && win.querySelector('.mine').contains(over);
    endDrag();
    if (from.kind === 'ware' && (to?.kind === 'inv' || inPack)) buy(from.k, 1, to?.kind === 'inv' ? to.i : -1);
    else if (from.kind === 'inv' && to?.kind === 'inv') inventory.move({ kind: 'inv', i: from.i }, { kind: 'inv', i: to.i });
  });
  win.addEventListener('dblclick', e => {
    const ref = refOf(e.target); if (!ref) return;
    if (ref.kind === 'ware') buy(ref.k, e.shiftKey ? CONFIG.trade.buyMany : 1);
    else if (gameState.inventory[ref.i]) inventory.useFromPack(ref.i);
    hideTip();
  });
  inventory.events.on('changed', () => { if (npc) { renderPack(); hideTip(); } });

  // Per frame: the merchant out of reach (or the hero dead) closes the window.
  function update() {
    if (npc && (!player.alive || !npc.manager || Math.hypot(npc.x - player.x, npc.z - player.z) > CONFIG.npc.leaveRange)) close();
  }

  return { get isOpen() { return !!npc; }, get merchant() { return npc; }, open, close, update };
}
