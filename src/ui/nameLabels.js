// Name labels over enemies, animals and friendly NPCs (#names in index.html). When one comes onto the screen (from outside it,
// or already on it when the game starts or a save loads) its name shows above it for CONFIG.nameLabels.showTime s, then fades
// out over fadeTime s; it shows again only after the entity has left the screen and come back. The current combat target
// keeps its name, just above its health bar (combat/fx.js draws the bar at barHeight).
// Names: enemies.csv `name` (enemy.def.name), NPCs their npcs.json `name`. Colour by disposition: neutral (defensive
// animals), friendly (NPCs), hostile (aggressive and pack enemies). Bold, CONFIG.nameLabels.fontSize px at 1080 rows, scaled
// with the window height, with a dark outline. Labels close together are nudged up so they never overlap.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const _p = new THREE.Vector3(), _box = new THREE.Box3();
export const dispositionOf = e => e.type === 'npc' ? 'friendly' : e.def?.behavior === 'defensive' ? 'neutral' : 'hostile';

// ctx = { camera, entities }; isPaused(): no countdown and no labels while a menu or the creation dialog is up
export function createNameLabels({ camera, entities }, { isPaused } = {}, layer = document.getElementById('names')) {
  const L = CONFIG.nameLabels, labels = new Map();   // entity → { el, on, t, w, h, top }
  let scale = 1;
  const onResize = () => { scale = Math.min(L.scaleMax, Math.max(L.scaleMin, innerHeight / 1080)); layer.style.setProperty('--ui', scale.toFixed(3)); layer.style.setProperty('--fs', L.fontSize + 'px'); };
  addEventListener('resize', onResize); onResize();

  // the height of the label's anchor above the entity's feet: its model's top (measured once; skinned models in the bind pose)
  function topOf(e) {
    if (e.type !== 'enemy' || !e.def?.animal) return L.humanTop;
    _box.setFromObject(e.mesh); return Number.isFinite(_box.max.y) ? Math.max(.4, _box.max.y - e.y) + L.lift : L.humanTop;
  }
  function labelOf(e) {
    let l = labels.get(e);
    if (!l) {
      const el = document.createElement('div'); el.className = 'nl'; el.style.color = L.colors[dispositionOf(e)]; el.textContent = e.type === 'npc' ? e.name : e.def?.name ?? e.id;
      layer.appendChild(el); l = { el, on: false, t: 0, w: 0, h: 0, top: topOf(e) }; labels.set(e, l);
    }
    return l;
  }
  const project = (x, y, z) => { _p.set(x, y, z).project(camera); return [(_p.x + 1) / 2 * innerWidth, (1 - _p.y) / 2 * innerHeight, _p.z < 1 && _p.z > -1]; };

  // Per frame (real time), after the camera has been placed.
  function update(dt) {
    const paused = isPaused?.(); layer.hidden = !!paused;
    if (paused) return;
    const target = entities.player?.combat.target, seen = new Set(), shown = [];
    for (const e of [...entities.byType('enemy'), ...entities.byType('npc')]) {
      if (!e.alive || !e.mesh?.visible) continue;
      const l = labelOf(e); seen.add(e);
      const [sx, sy, front] = project(e.x, e.y + l.top, e.z);
      const on = front && sx >= 0 && sx <= innerWidth && sy >= 0 && sy <= innerHeight;
      if (on && !l.on) l.t = L.showTime + L.fadeTime;   // came onto the screen
      l.on = on; l.t = Math.max(0, l.t - dt);
      const isTarget = e === target, alpha = isTarget ? 1 : Math.min(1, l.t / L.fadeTime);
      if (!on || alpha <= 0) { l.el.style.display = 'none'; continue; }
      let x = sx, y = sy;
      if (isTarget) { const [bx, by] = project(e.x, e.y + L.barHeight, e.z); x = bx; y = by - L.barGap * scale; }
      if (l.el.style.display !== 'block') { l.el.style.display = 'block'; l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
      shown.push({ l, x, y, alpha });
    }
    for (const [e, l] of labels) if (!seen.has(e)) { l.el.remove(); labels.delete(e); }   // gone, or dead
    // no overlaps: from the lowest label up, a label that overlaps one already placed moves up above it
    shown.sort((a, b) => b.y - a.y);
    const placed = [];
    for (const s of shown) {
      for (let k = 0; k < 12; k++) {
        const hit = placed.find(p => Math.abs(p.x - s.x) < (p.l.w + s.l.w) / 2 + 2 && Math.abs(p.y - s.y) < (p.l.h + s.l.h) / 2);
        if (!hit) break;
        s.y = hit.y - (hit.l.h + s.l.h) / 2 - 1;
      }
      placed.push(s);
      s.l.el.style.opacity = s.alpha.toFixed(3);
      s.l.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  // after a load or a new game every entity on screen shows its name again
  function reset() { for (const l of labels.values()) l.el.remove(); labels.clear(); }
  return { update, reset };
}
