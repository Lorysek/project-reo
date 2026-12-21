// Riding: the E key and the "E – nasednout" prompt. A hero on foot within data/config.json mount.range of a riding animal sees
// the prompt over its back (the nearest one); E climbs on (Player.startMount: the animal is untied). Mounted, E steps down on
// the animal's left side, or its right one when the left is blocked; with no free ground on either side the hero stays up and
// a message says why. An animal left within mount.hitchRange of the hitching post (sites/build/hitching.js) walks to the
// nearest free slot there and is tied (Mount.update); elsewhere it stays idle where it was left.
// The hero's right-click walking is unchanged; mounted, input/input.js asks for paths with the animal's clearance.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { cellOf, isFree } from '../nav/grid.js';
import { HITCH } from '../sites/build/hitching.js';

const _v = new THREE.Vector3();

// ctx = { camera, entities }; opts = { notify(text, kind), isPaused() }
export function createRiding({ camera, entities }, { notify, isPaused }) {
  const el = document.getElementById('mountprompt');
  const hero = () => entities.player, mounts = () => entities.byType('mount');

  // the nearest riderless animal within mount.range of a hero on foot (who can climb on now), or null
  function nearMount() {
    const h = hero(); if (!h?.alive || h.riding || h.mounting) return null;
    let best = null, bd = CONFIG.mount.range;
    for (const m of mounts()) { if (m.rider) continue; const d = Math.hypot(m.x - h.x, m.z - h.z) - m.radius; if (d <= bd) { bd = d; best = m; } }
    return best;
  }
  // free ground beside the animal: its left side first, then its right one (rot: the animal's facing; its left = model +x)
  function dismountSpot(m) {
    const d = CONFIG.riding.side * m.def.scale, lx = Math.cos(m.rot), lz = -Math.sin(m.rot);
    for (const s of [1, -1]) {
      const x = m.x + lx * d * s, z = m.z + lz * d * s, mx = m.x + lx * d * .5 * s, mz = m.z + lz * d * .5 * s;
      if (!isFree(cellOf(x), cellOf(z)) || !isFree(cellOf(mx), cellOf(mz))) continue;
      if (mounts().some(o => o !== m && Math.hypot(o.x - x, o.z - z) < o.radius + .45)) continue;   // not into another animal
      return { x, z };
    }
    return null;
  }
  // a riderless animal left near the post walks to the nearest free slot (none free: it stays)
  function hitch(m) {
    if (!HITCH.slots.length) return;
    const ux = Math.cos(HITCH.ry), uz = -Math.sin(HITCH.ry), L = CONFIG.hitching.length / 2;   // the rail: along the post's local x
    const t = Math.max(-L, Math.min(L, (m.x - HITCH.x) * ux + (m.z - HITCH.z) * uz));
    // within hitchRange of where the tied animals stand (CONFIG.hitching.stand in front of the rail)
    if (Math.hypot(m.x - (HITCH.x + ux * t), m.z - (HITCH.z + uz * t)) - CONFIG.hitching.stand > CONFIG.mount.hitchRange) return;
    const taken = new Set(mounts().filter(o => o !== m).flatMap(o => [o.state.tied, o.state.walkTo]).filter(v => v !== null && v !== undefined));
    const free = HITCH.slots.filter(S => !taken.has(S.i)).sort((a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z))[0];
    if (free) { m.state.walkTo = free.i; m.path = null; }
  }

  // E: climb on the animal in reach, or step down
  function toggle() {
    if (isPaused?.()) return;
    const h = hero(); if (!h?.alive || h.mounting) return;
    const m = h.riding;
    if (m) {
      const p = dismountSpot(m);
      if (!p) { notify('Tady nelze sesednout – vedle zvířete není volné místo.', 'error'); return; }
      h.startDismount(p.x, p.z); hitch(m);
      return;
    }
    const n = nearMount(); if (n) h.startMount(n);
  }

  // per frame: the prompt over the animal in reach (screen position of a point above its back)
  function update() {
    const m = isPaused?.() ? null : nearMount();
    el.hidden = !m; if (!m) return;
    _v.set(m.x, m.mesh.position.y + CONFIG.riding.promptHeight * m.def.scale, m.z).project(camera);
    el.style.left = `${(_v.x + 1) / 2 * innerWidth}px`; el.style.top = `${(1 - _v.y) / 2 * innerHeight}px`;
  }
  return { toggle, update, nearMount, dismountSpot };
}
