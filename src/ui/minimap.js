// The minimap (#minimap, top right): a fixed world area (CONFIG.map.minimap.worldW × worldH, the ground visible at the
// maximum zoom-out on the reference viewport) centred on the hero and scrolling with them, turned like the camera.
// Markers: the hero's arrow, settlement names, enemies within enemyRange, loot bags (map/mapView.js). A click opens the full map.
import { CONFIG } from '../config.js';

export function createMinimap(renderer, { player, entities, onClick }, el = document.getElementById('minimap')) {
  const MM = CONFIG.map.minimap, w = MM.size, h = Math.round(MM.size * MM.worldH / MM.worldW);
  const canvas = document.createElement('canvas'); el.appendChild(canvas);
  el.style.width = w + 'px'; el.style.height = h + 'px';
  let dpr = 0;
  el.addEventListener('click', () => onClick?.());
  return {
    update(dt) {
      const d = Math.min(devicePixelRatio || 1, 2);
      if (d !== dpr) { dpr = d; canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
      renderer.update(dt);
      renderer.draw(canvas.getContext('2d'), { w, h, cx: player.x, cz: player.z, scale: w / MM.worldW }, dpr,
        { hero: player, enemies: entities.byType('enemy'), bags: entities.byType('loot'), enemyRange: MM.enemyRange, labelSize: 13, small: true });
    },
  };
}
