// The settlement name (#placename) shown briefly when the hero walks into a settlement's radius: the plain name ("Radim"),
// no type. It fades in, stays and fades out over CONFIG.placeName.time seconds. Leaving and entering again shows it again.
import { CONFIG } from '../config.js';
import { settlementAt } from '../world/settlements.js';

export function createPlaceName(el = document.getElementById('placename')) {
  let current, t = 0;
  function show(s) { el.textContent = s.name; t = CONFIG.placeName.time; }
  return {
    // per frame while the game runs: watch the hero's settlement
    update(player, dt) {
      const s = player.alive ? settlementAt(player.x, player.z) : current;
      if (s !== current) { current = s; if (s) show(s); }
      if (t > 0) t = Math.max(0, t - dt);
      const T = CONFIG.placeName.time, fade = .6;
      el.style.opacity = t > 0 ? String(Math.min(1, (T - t) / fade, t / fade)) : '0';
    },
    hide() { t = 0; el.style.opacity = '0'; },
  };
}
