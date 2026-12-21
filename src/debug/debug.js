// Debug mode (F3): panel with frame timing, renderer counters and CPU / GPU time per system (debug/profiler.js),
// hero position, entity count; walk-grid overlay; the hero's current path; H renders at half resolution (bottleneck test).
// Shift + right mouse teleports the hero while it is on (handled in input/input.js through `debug.enabled`).
// Problems found in the data files (/data, data/load.js) are listed in a second panel (#debugdata, top centre) with the file, row
// and column, errors in red, warnings in amber. The last render events (debug/eventLog.js: canvas resizes, resolution steps,
// shader compiles, shadow maps, overlays, P = "FLASH SEEN") are listed at the bottom of the panel.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { dataProblems } from '../data/gameData.js';
import { eventLog, formatEvent } from './eventLog.js';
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

const f2 = v => v == null ? '   –' : v.toFixed(2).padStart(5);
export function createDebug({ scene, renderer, entities }, { profiler, resolution, hitches } = {}, el = document.getElementById('debug')) {
  let enabled = false, overlay = null, acc = 0, frames = 0, fps = 0, panelT = 0, halfRes = false;
  const pathLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: CONFIG.debug.pathColor, depthTest: false, transparent: true }));
  pathLine.renderOrder = 4; pathLine.frustumCulled = false; pathLine.visible = false;

  let dataEl = null;
  function showDataProblems(v) {   // the list does not change while the game runs: built once
    const list = dataProblems();
    if (!list.length) return;
    if (!dataEl) {
      dataEl = document.createElement('div'); dataEl.id = 'debugdata';
      const n = l => list.filter(p => p.level === l).length;
      dataEl.innerHTML = `<b>Data: ${n('error')} errors, ${n('warning')} warnings</b> (also in the console)` +
        list.map(p => `<div class="${p.level}"></div>`).join('');
      [...dataEl.querySelectorAll('div')].forEach((d, k) => { d.textContent = list[k].text; });
      document.body.appendChild(dataEl);
    }
    dataEl.hidden = !v;
  }
  function setEnabled(v) {
    showDataProblems(v);
    enabled = v; el.hidden = !v;
    if (v && !overlay) { overlay = buildGridOverlay(); overlay.userData.sys = pathLine.userData.sys = 'debug'; scene.add(overlay, pathLine); }   // built on first use
    if (overlay) { overlay.visible = v; pathLine.visible = v; }
    if (profiler) profiler.setEnabled(v);
    if (!v && halfRes) toggleHalfRes();
  }
  function toggleHalfRes() {   // temporary: fewer pixels, same scene; if the frame gets much faster, the GPU (fill rate) is the limit
    if (!enabled && !halfRes) return;
    halfRes = !halfRes;
    resolution.setTestScale(halfRes ? CONFIG.debug.halfResScale : 1);   // on top of the dynamic resolution scale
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
    const r = renderer.info.render, P = profiler && profiler.result;
    const perf = !P ? [`FPS ${fps.toFixed(0)}  ·  ${r.calls} draws  ·  ${(r.triangles / 1000).toFixed(0)}k tris  ·  measuring…`] : [
      `FPS ${P.fps.toFixed(0)}  ·  frame ${P.frameMs.toFixed(1)} ms (p95 ${P.frameP95.toFixed(1)}, max ${P.frameMax.toFixed(1)})`,
      `CPU ${P.cpuMs.toFixed(2)} ms  ·  GPU ${P.gpuMs == null ? 'n/a' : P.gpuMs.toFixed(2) + ' ms'}  ·  ${renderer.domElement.width}×${renderer.domElement.height}  ·  res ${Math.round(resolution.dynamicScale * 100)}%${halfRes ? ' (half-res test)' : ''}`,
      `Draws ${P.drawCalls}  ·  tris ${(P.triangles / 1000).toFixed(0)}k  ·  geometries ${P.geometries}  ·  textures ${P.textures}  ·  programs ${P.programs}`,
      'System        update   draw    GPU  calls   (ms per frame)',
      ...Object.entries(P.rows).sort((a, b) => (b[1].update + b[1].draw + (b[1].gpu || 0)) - (a[1].update + a[1].draw + (a[1].gpu || 0)))
        .map(([k, v]) => `${k.padEnd(12)}  ${f2(v.update)}  ${f2(v.draw)}  ${f2(v.gpu)}  ${String(Math.round(v.calls)).padStart(5)}`),
      '',
    ];
    el.textContent = [
      ...perf,
      `Hero  x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)}  ·  cell ${cellOf(p.x)}, ${cellOf(p.z)}`,
      `Health ${p.health} / ${p.maxHealth}  ·  path ${p.path.length} pts`,
      `Entities ${entities.count}  (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')})`,
      'Grid: red blocked · green free',
      'Shift + right mouse: teleport  ·  G: one of every item  ·  H: half resolution  ·  K: shield clearance check  ·  R: reveal the whole map',
      '',
      `Hitches > ${CONFIG.debug.hitchMs} ms in the last minute: ${hitches?.lastMinute() ?? 0} (each one is a "hitch" event below; all: game.hitches.list())`,
      `Render events (last ${CONFIG.debug.logLines} of ${eventLog().length}, all in the console) · P: mark "FLASH SEEN"`,
      ...eventLog().slice(-CONFIG.debug.logLines).map(formatEvent),
    ].join('\n');
  }

  return { get enabled() { return enabled; }, get halfRes() { return halfRes; }, toggle: () => setEnabled(!enabled), toggleHalfRes, update };
}
