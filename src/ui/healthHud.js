// The hero's vitals at the bottom left: a vertical health bar and, above it, the active food effects.
// Bar: a red gradient fill on a dark translucent well, a thin tick every CONFIG.healthBar.tick HP, the current health as a
// large white number in the middle. Its height follows the max health (pxPerHp, clamped), so food makes it grow. The fill
// drains smoothly; a white "damage taken" trail waits a moment and then follows it down; a hit flashes the bar; below
// `low` × max health the frame pulses red.
// Food: one small icon per active effect, in category order (maso, ovoce/zelenina, ostatní; the item's generated icon) with the time left under it ("10m" … "45s"), blinking
// for the last CONFIG.food.blinkAt s; hovering it shows the food, its bonus and the time left.
import { CONFIG } from '../config.js';
import { getItem, foodOf } from '../items/items.js';
import { formatLeft } from '../items/food.js';
import { clamp } from '../utils/math.js';
import { esc } from './itemText.js';

const mmss = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// player: the Player entity; icons: item id → data URL
export function createHealthHud({ player, icons }, root = document.getElementById('vitals')) {
  const HB = CONFIG.healthBar;
  const bar = root.querySelector('.hpbar'), well = bar.querySelector('.well'), fill = well.querySelector('.fill'), trail = well.querySelector('.trail');
  const flashEl = well.querySelector('.flash'), ticks = well.querySelector('.ticks'), num = bar.querySelector('.num');
  const foodEl = root.querySelector('.food'), tip = document.getElementById('hudtip');
  let shown = player.health, trailV = player.health, trailWait = 0, flash = 0, last = player.health, lastMax = 0, tipFor = null;
  const foodNodes = new Map();   // food id → { el, time }

  function layout(max) {   // height from the max health, ticks every HB.tick HP (not at 0 or the top)
    bar.style.height = `${clamp(max * HB.pxPerHp, HB.minHeight, HB.maxHeight)}px`;
    ticks.innerHTML = '';
    for (let hp = HB.tick; hp < max; hp += HB.tick) { const t = document.createElement('i'); t.style.bottom = `${hp / max * 100}%`; ticks.appendChild(t); }
  }

  function updateFood() {
    const list = player.state.food || [], seen = new Set();
    for (const f of list) {
      seen.add(f.id);
      let n = foodNodes.get(f.id);
      if (!n) {
        const el = document.createElement('div'); el.className = 'fx'; el.dataset.id = f.id;
        el.innerHTML = `<img src="${icons[f.id] || ''}" alt="" draggable="false"><span></span>`;
        foodEl.appendChild(el); n = { el, time: el.querySelector('span') }; foodNodes.set(f.id, n);
        el.addEventListener('pointerenter', e => { tipFor = f.id; showTip(e.clientX, e.clientY); });
        el.addEventListener('pointermove', e => { if (tipFor === f.id) showTip(e.clientX, e.clientY); });
        el.addEventListener('pointerleave', () => { tipFor = null; tip.hidden = true; });
      }
      n.time.textContent = formatLeft(f.left);
      n.el.classList.toggle('ending', f.left <= CONFIG.food.blinkAt);
    }
    // always in category order (maso, ovoce/zelenina, ostatní; the state list is kept in that order), empty slots not shown
    const order = list.map(f => foodNodes.get(f.id).el);
    if (order.some((el, k) => foodEl.children[k] !== el)) order.forEach(el => foodEl.appendChild(el));
    for (const [id, n] of foodNodes) if (!seen.has(id)) { n.el.remove(); foodNodes.delete(id); if (tipFor === id) { tipFor = null; tip.hidden = true; } }
    if (tipFor) showTip();
  }
  let tipX = 0, tipY = 0;
  function showTip(x = tipX, y = tipY) {
    tipX = x; tipY = y;
    const f = (player.state.food || []).find(e => e.id === tipFor), it = getItem(tipFor), F = foodOf(tipFor);
    if (!f || !it || !F) { tip.hidden = true; return; }
    tip.innerHTML = `<div class="name">${esc(it.name)}</div><div>+${F.hpBonus} max. zdraví${F.regenBonus ? ` · regenerace +${F.regenBonus}/s` : ''}</div><div>Zbývá ${mmss(f.left)}</div>`;
    tip.hidden = false;
    const r = tip.getBoundingClientRect();
    tip.style.left = `${Math.min(x + 16, innerWidth - r.width - 8)}px`; tip.style.top = `${Math.max(8, y - r.height - 12)}px`;
  }

  // Per frame (real time): follow the health with the fill, the trail and the flash.
  function update(dt) {
    const h = Math.max(0, player.health), max = Math.max(1, player.maxHealth);
    if (max !== lastMax) { layout(max); lastMax = max; }
    if (h < last - 1e-6) { flash = HB.flashTime; trailV = Math.max(trailV, shown); trailWait = HB.trailDelay; }   // hit: the trail stays where the fill was
    last = h;
    shown += (h - shown) * (1 - Math.exp(-dt * HB.drain));
    if ((trailWait -= dt) <= 0) trailV += (h - trailV) * (1 - Math.exp(-dt * HB.trailSpeed));
    if (trailV < shown) trailV = shown;
    flash = Math.max(0, flash - dt);
    fill.style.height = `${clamp(shown / max, 0, 1) * 100}%`;
    trail.style.height = `${clamp(trailV / max, 0, 1) * 100}%`;
    flashEl.style.opacity = (flash / HB.flashTime * .75).toFixed(3);
    num.textContent = Math.ceil(h);
    bar.classList.toggle('low', player.alive && h < max * HB.low);
    updateFood();
  }
  // after a load / new game: no drain animation from the old values
  function reset() { shown = trailV = last = player.health; trailWait = 0; flash = 0; lastMax = 0; }

  return { update, reset };
}
