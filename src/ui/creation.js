// Character creation (#creation): shown before a new game starts (the first start without a save, or New game in the
// Esc menu). Muž / Žena with a live rotating preview of the high-detail portrait, a name (default per sex until edited),
// hair colour, hairstyle and, for men, a beard. "Začít hru" starts the game with that hero; "Zpět" (only from the menu)
// returns without changing anything. The game is paused while it is open.
import { CONFIG } from '../config.js';
import { defaultHero } from '../state/gameState.js';
import { makeEquipment } from '../items/items.js';

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// view: the portrait view; onStart(hero) starts the new game
export function createCreation({ view, onStart }, el = document.getElementById('creation')) {
  const H = CONFIG.character, preview = el.querySelector('.cpreview'), nameIn = el.querySelector('input[name=name]');
  const sexEl = el.querySelector('.sex'), colorEl = el.querySelector('.swatches'), styleEl = el.querySelector('.styles'), beardRow = el.querySelector('.beardrow');
  const back = el.querySelector('[data-action=back]'), starter = makeEquipment(CONFIG.player.equipment);
  let open = false, hero = null, nameEdited = false;

  sexEl.innerHTML = Object.entries(H.sexes).map(([k, s]) => `<button type="button" data-sex="${k}">${esc(s.label)}</button>`).join('');
  colorEl.innerHTML = H.hairColors.map(([c, label]) => `<button type="button" class="sw" data-color="${c}" title="${esc(label)}" style="--c:${c}"></button>`).join('');
  nameIn.maxLength = H.nameMax;

  function render() {
    const S = H.sexes[hero.sex], a = hero.appearance;
    for (const b of sexEl.children) b.classList.toggle('on', b.dataset.sex === hero.sex);
    for (const b of colorEl.children) b.classList.toggle('on', b.dataset.color === a.hairColor);
    styleEl.innerHTML = S.hairStyles.map(([id, label]) => `<button type="button" data-style="${id}" class="${id === a.hairStyle ? 'on' : ''}">${esc(label)}</button>`).join('');
    beardRow.hidden = hero.sex !== 'male';
    for (const b of beardRow.querySelectorAll('button')) b.classList.toggle('on', (b.dataset.beard === '1') === !!a.beard);
    if (!nameEdited) nameIn.value = S.name;
    view.setHero(hero, starter);
  }
  function setSex(sex) {
    const color = hero?.appearance.hairColor; hero = defaultHero(sex);
    if (color) hero.appearance.hairColor = color;   // keep the chosen hair colour across the switch
    render();
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !open) return;
    if (b.dataset.sex) setSex(b.dataset.sex);
    else if (b.dataset.color) { hero.appearance.hairColor = b.dataset.color; render(); }
    else if (b.dataset.style) { hero.appearance.hairStyle = b.dataset.style; render(); }
    else if (b.dataset.beard) { hero.appearance.beard = b.dataset.beard === '1'; render(); }
    else if (b.dataset.action === 'start') start();
    else if (b.dataset.action === 'back') close();
  });
  nameIn.addEventListener('input', () => { nameEdited = nameIn.value.trim() !== ''; });
  nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') start(); });   // the hotkeys ignore typing in form fields

  function start() {
    const name = nameIn.value.trim().slice(0, H.nameMax) || H.sexes[hero.sex].name;
    close(); onStart({ ...hero, name, appearance: { ...hero.appearance } });
  }
  function close() { open = false; el.hidden = true; }

  return {
    get isOpen() { return open; },
    get cancellable() { return !back.hidden; },
    // cancellable: from the menu (a running game to return to); the first start has no way back
    open({ cancellable = false } = {}) {
      open = true; el.hidden = false; back.hidden = !cancellable; nameEdited = false; hero = null;
      setSex('male'); view.mount(preview, { spin: true });
      nameIn.focus({ preventScroll: true });
    },
    close,
    update(dt, t) { if (open) view.render(dt, t); },
  };
}
