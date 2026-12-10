// The full map (#fullmap, M): a large overlay (CONFIG.map.full.screen of the window) with the same map image, fog and
// markers as the minimap, settlement names in a book hand, and a small legend. Drag with the left button to pan, the wheel
// zooms about the cursor, clamped between the whole world and a close detail (detailUnits across). Opens centred on the hero.
// M or Esc closes it; the enemy AI pauses while it is open (onToggle).
import { CONFIG } from '../config.js';
import { W } from '../world/constants.js';
import { clamp } from '../utils/math.js';
import { toWorld } from '../map/mapView.js';

const MEDIEVAL_FONT = '"Old English Text MT", "Blackadder ITC", "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';   // installed faces only

export function createFullMap(renderer, { player, entities, onToggle }, el = document.getElementById('fullmap')) {
  const F = CONFIG.map.full, K = CONFIG.map.colors;
  const frame = el.querySelector('.mapframe'), canvas = el.querySelector('canvas'), legend = el.querySelector('.legend');
  const swatch = (c, round) => `<i style="background:${c};${round ? 'border-radius:50%;width:9px;height:9px;margin:0 3px' : ''}"></i>`;
  legend.innerHTML = [
    [swatch(K.hero, true), 'Ty'], [swatch(K.enemy, true), 'Nepřítel'], [swatch(K.loot, true), 'Kořist'],
    [swatch(K.building), 'Stavení'], [swatch(K.palisade), 'Palisáda'], [swatch(K.path), 'Cesta'], [swatch(K.forest), 'Les'],
    [swatch(K.sandstone), 'Pískovcové skály'], [swatch(K.rock), 'Skála'], [swatch(K.water), 'Voda'], [swatch(K.ford), 'Brod'],
    [`<i class="fog" style="background-image:url(${renderer.parchment.toDataURL()})"></i>`, 'Neprozkoumáno'],
  ].map(([s, t]) => `<div>${s}<span>${t}</span></div>`).join('');
  let open = false, w = 0, h = 0, dpr = 1, view = null, drag = null;

  const scaleRange = () => [Math.min(w, h) / (W.size * Math.SQRT2), Math.min(w, h) / F.detailUnits];   // whole (turned) world … detail
  function clampView() {
    const [lo, hi] = scaleRange(); view.scale = clamp(view.scale, lo, hi);
    const half = W.size / 2; view.cx = clamp(view.cx, -half, half); view.cz = clamp(view.cz, -half, half);
  }
  function layout() {
    const s = F.screen; w = Math.round(innerWidth * s); h = Math.round(innerHeight * s); dpr = Math.min(devicePixelRatio || 1, 2);
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (view) { view.w = w; view.h = h; clampView(); }
  }
  function show() {
    if (open) return; open = true; el.hidden = false; layout();
    view = { w, h, cx: player.x, cz: player.z, scale: Math.min(w, h) / (CONFIG.map.minimap.worldW * 1.6) }; clampView();
    onToggle?.(true);
  }
  function close() { if (!open) return; open = false; el.hidden = true; drag = null; frame.classList.remove('dragging'); onToggle?.(false); }

  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    const [X, Y] = local(e); drag = { X, Y, cx: view.cx, cz: view.cz }; frame.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return; const [X, Y] = local(e), u = (X - drag.X) / view.scale, v = (Y - drag.Y) / view.scale;
    view.cx = drag.cx - (u + v) * Math.SQRT1_2; view.cz = drag.cz - (v - u) * Math.SQRT1_2; clampView();
  });
  const endDrag = () => { drag = null; frame.classList.remove('dragging'); };
  canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', e => {   // zoom about the cursor: the world point under it stays put
    e.preventDefault(); const [X, Y] = local(e), [wx, wz] = toWorld(view, X, Y);
    view.scale *= Math.exp(-e.deltaY * F.zoomSpeed); clampView();
    const [nx, nz] = toWorld(view, X, Y); view.cx += wx - nx; view.cz += wz - nz; clampView();
  }, { passive: false });
  el.addEventListener('pointerdown', e => { if (e.target === el) close(); });   // a click beside the map closes it
  el.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('resize', () => { if (open) layout(); });

  return {
    get isOpen() { return open; },
    open: show, close, toggle() { open ? close() : show(); },
    update(dt) {
      if (!open) return;
      renderer.update(dt);
      renderer.draw(canvas.getContext('2d'), view, dpr, { hero: player, enemies: entities.byType('enemy'), bags: entities.byType('loot'),
        enemyRange: CONFIG.map.minimap.enemyRange, labelSize: clamp(view.scale * 7, 18, 40), labelFont: MEDIEVAL_FONT });
    },
  };
}
