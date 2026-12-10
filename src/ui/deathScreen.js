// The hero's death on screen (#deathfade): after the fall the picture fades to black with "Padl jsi…", stays black while the
// hero is carried to the nearest settlement, then fades back in on waking up (CONFIG.death). Visual only: the timing of
// the wake-up itself is the Player's (entities/Player.js), this follows its deadT and the 'respawn' event.
import { CONFIG } from '../config.js';
import { clamp } from '../utils/math.js';
import { combatEvents } from '../utils/events.js';

export function createDeathScreen(player, el = document.getElementById('deathfade')) {
  const D = CONFIG.death; el.firstElementChild.textContent = D.message;
  let wake = Infinity;   // s since the hero woke up (Infinity: no fade-in running)
  combatEvents.on('respawn', ({ entity }) => { if (entity === player) wake = 0; });
  return {
    update(dt) {
      let k = 0;
      if (!player.alive) k = clamp(((player.deadT || 0) - D.fadeDelay) / D.fadeTime, 0, 1);
      else if (wake < D.wakeFade) { wake += dt; k = 1 - clamp(wake / D.wakeFade, 0, 1); }
      el.hidden = k <= 0; el.style.opacity = String(k);
      el.firstElementChild.style.opacity = String(player.alive ? 0 : k);   // the message only while fallen
    },
    reset() { wake = Infinity; el.hidden = true; },   // after a load / new game
  };
}
