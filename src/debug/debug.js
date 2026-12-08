// Debug mode (F3): panel with FPS, hero position, entity count; walk-grid overlay; the hero's current path.
// Shift + right mouse teleports the hero while it is on (handled in input/input.js through `debug.enabled`).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { WL } from '../world/constants.js';
import { GN, GC, blocked, cellCenter, cellOf } from '../nav/grid.js';
import { groundY } from '../nav/ground.js';

// One mesh, one quad per walk-grid cell draped on the ground (never below the water surface): red = blocked, green = free.
function buildGridOverlay() {
  const D = CONFIG.debug, lift = D.overlayLift, hc = GC / 2;
  const pos = new Float32Array(GN * GN * 18), col = new Float32Array(GN * GN * 18);
  const cB = new THREE.Color(D.blockedColor), cF = new THREE.Color(D.freeColor);
  const yAt = (x, z) => Math.max(groundY(x, z), WL) + lift;
  let o = 0;
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const x = cellCenter(i), z = cellCenter(j), c = blocked[j * GN + i] ? cB : cF, s = hc * .92;   // small gaps show the cell borders
    const v = [[x - s, z - s], [x - s, z + s], [x + s, z + s], [x - s, z - s], [x + s, z + s], [x + s, z - s]];
    for (const [vx, vz] of v) { pos[o] = vx; pos[o + 1] = yAt(vx, vz); pos[o + 2] = vz; col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b; o += 3; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: D.overlayOpacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false }));
  m.renderOrder = 3; m.frustumCulled = false;
  return m;
}

export function createDebug({ scene, renderer, entities }, el = document.getElementById('debug')) {
  let enabled = false, overlay = null, acc = 0, frames = 0, fps = 0, panelT = 0;
  const pathLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: CONFIG.debug.pathColor, depthTest: false, transparent: true }));
  pathLine.renderOrder = 4; pathLine.frustumCulled = false; pathLine.visible = false;

  function setEnabled(v) {
    enabled = v; el.hidden = !v;
    if (v && !overlay) { overlay = buildGridOverlay(); scene.add(overlay, pathLine); }   // built on first use
    if (overlay) { overlay.visible = v; pathLine.visible = v; }
  }

  const PATH_MAX = 256, pathPos = new THREE.BufferAttribute(new Float32Array(PATH_MAX * 3), 3);
  pathPos.setUsage(THREE.DynamicDrawUsage); pathLine.geometry.setAttribute('position', pathPos);
  function updatePath(p) {   // hero → remaining waypoints
    const pts = p.path.length ? [{ x: p.x, z: p.z }, ...p.path].slice(0, PATH_MAX) : [];
    pts.forEach((q, i) => pathPos.setXYZ(i, q.x, groundY(q.x, q.z) + .25, q.z));
    pathPos.needsUpdate = true; pathLine.geometry.setDrawRange(0, pts.length);
  }

  function update(dt) {
    acc += dt; frames++; if (acc >= .5) { fps = frames / acc; acc = 0; frames = 0; }
    if (!enabled) return;
    const p = entities.player; updatePath(p);
    if ((panelT -= dt) > 0) return; panelT = CONFIG.debug.refresh;
    const counts = {}; for (const e of entities.all()) counts[e.type] = (counts[e.type] || 0) + 1;
    const r = renderer.info.render;
    el.textContent = [
      `FPS ${fps.toFixed(0)}  ·  ${r.calls} draws  ·  ${(r.triangles / 1000).toFixed(0)}k tris`,
      `Hero  x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)}  ·  cell ${cellOf(p.x)}, ${cellOf(p.z)}`,
      `Health ${p.health} / ${p.maxHealth}  ·  path ${p.path.length} pts`,
      `Entities ${entities.count}  (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')})`,
      'Grid: red blocked · green free',
      'Shift + right mouse: teleport  ·  G: one of every item',
    ].join('\n');
  }

  return { get enabled() { return enabled; }, toggle: () => setEnabled(!enabled), update };
}
