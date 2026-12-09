// Frame profiler for debug mode (F3). Measures only; it never changes what is drawn.
//  • CPU update time per system: code sections wrapped in pBegin(key) … pEnd() (exclusive time: nested sections are
//    subtracted from their parent, so pathfinding inside the AI is not counted twice).
//  • CPU draw time per system inside renderer.render: a hook on every drawable's onBeforeRender / onBeforeShadow
//    charges the time since the previous hook to the previous object's system (culling and sorting go to "scene prep").
//  • GPU time per system: the same hooks switch EXT_disjoint_timer_query_webgl2 queries when the system changes;
//    results arrive a few frames later and are averaged over the same window.
// Objects get their system from userData.sys on themselves or an ancestor (tagged at build time by tagSystem),
// entity meshes count as "entities", x-ray silhouettes as "occlusion". Everything is idle while profiling is off.
import * as THREE from 'three';

const now = () => performance.now();
export const SYSTEMS = ['input', 'entities', 'pathfinding', 'combat', 'terrain', 'rocks', 'village', 'water', 'vegetation', 'clouds',
  'occlusion', 'camera', 'ui', 'scene prep', 'shadows', 'other'];

let on = false, want = false;
const cpu = {}, draw = {}, gpu = {}, calls = {};   // per-window sums (ms) and draw counts
const stack = [];
export function pBegin(k) { if (on) stack.push([k, now(), 0]); }
export function pEnd() {
  if (!on || !stack.length) return;
  const [k, t0, child] = stack.pop(), d = now() - t0;
  cpu[k] = (cpu[k] || 0) + d - child;
  if (stack.length) stack[stack.length - 1][2] += d;
}
export function pWrap(k, fn) { return function (...a) { pBegin(k); try { return fn.apply(this, a); } finally { pEnd(); } }; }

// Tag the scene children a builder adds with a system name (no effect on generation or on the seeded rand stream).
export function tagSystem(scene, sys, fn) {
  const before = new Set(scene.children), r = fn();
  for (const c of scene.children) if (!before.has(c) && !c.userData.sys) c.userData.sys = sys;
  return r;
}

export function createProfiler(renderer, scene) {
  const gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const sysOf = new WeakMap(), hooked = new Set();
  let cur = null, last = 0, q = null, qCat = null, frames = 0, gpuFrames = 0, winT = 0, rhT = 0;
  const pool = [], pending = [];   // GPU queries: free ones, and [query, system, endsFrame] waiting for results
  let frameMs = [], loopT0 = 0, loop = 0, lastFrame = 0, result = null;

  function systemOf(o) {
    if (o.material && o.material.depthFunc === THREE.GreaterDepth) return 'occlusion';   // the x-ray silhouette pass
    for (let p = o; p; p = p.parent) { if (p.userData.entity) return 'entities'; if (p.userData.sys) return p.userData.sys; }
    return 'other';
  }
  function switchTo(cat) {
    if (cat === cur) return;
    const t = now(); draw[cur] = (draw[cur] || 0) + t - last; last = t; cur = cat;
    if (ext) { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([q, qCat, false]); } q = pool.pop() || gl.createQuery(); qCat = cat; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
  }
  function onDraw() { const c = sysOf.get(this); calls[c] = (calls[c] || 0) + 1; switchTo(c); }
  function onShadow() { calls.shadows = (calls.shadows || 0) + 1; switchTo('shadows'); }
  function rehook() {   // new objects (loot bags, effects) get hooked too; recomputing the system is cheap
    scene.traverse(o => {
      if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
      sysOf.set(o, systemOf(o));
      if (!hooked.has(o)) { hooked.add(o); o.onBeforeRender = onDraw; o.onBeforeShadow = onShadow; }
    });
  }
  function unhook() { for (const o of hooked) { delete o.onBeforeRender; delete o.onBeforeShadow; } hooked.clear(); }

  function pollGpu() {
    while (pending.length) {
      const [qq, cat, endsFrame] = pending[0];
      if (!gl.getQueryParameter(qq, gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      const ns = gl.getQueryParameter(qq, gl.QUERY_RESULT);
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { gpu[cat] = (gpu[cat] || 0) + ns / 1e6; if (endsFrame) gpuFrames++; }
      pool.push(qq);
    }
  }
  const clear = o => { for (const k in o) delete o[k]; };

  return {
    get enabled() { return on; },
    get gpuTimer() { return !!ext; },
    get result() { return result; },
    setEnabled(v) { want = v; },
    frameStart() {   // call first in the frame; switching happens only here so the section stack stays balanced
      const t = now();
      if (on !== want) { on = want; stack.length = 0; if (!on) { unhook(); if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pool.push(q); q = null; } } else { rehook(); winT = 0; } }
      if (lastFrame) frameMs.push(t - lastFrame); lastFrame = t; loopT0 = t;
    },
    renderBegin() { if (!on) return; last = now(); cur = null; switchTo('scene prep'); },
    renderEnd() {
      if (!on) return;
      const t = now(); draw[cur] = (draw[cur] || 0) + t - last; cur = null;
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([q, qCat, true]); q = null; }
    },
    frameEnd(dt) {   // call last; every second the sums become per-frame averages in `result`
      if (!on) { frameMs.length = 0; return; }
      loop += now() - loopT0; frames++;
      if (ext) pollGpu();
      if ((rhT += dt) > .5) { rhT = 0; rehook(); }
      if ((winT += dt) < 1) return;
      const f = frames, g = Math.max(gpuFrames, 1), rows = {};
      for (const k of new Set([...SYSTEMS, ...Object.keys(cpu), ...Object.keys(draw), ...Object.keys(gpu)])) {
        if (k === 'null') continue;
        rows[k] = { update: (cpu[k] || 0) / f, draw: (draw[k] || 0) / f, gpu: ext && gpuFrames ? (gpu[k] || 0) / g : null, calls: (calls[k] || 0) / f };
      }
      const ft = frameMs.slice().sort((a, b) => a - b), avg = ft.reduce((a, b) => a + b, 0) / Math.max(ft.length, 1);
      const gpuTotal = ext && gpuFrames ? Object.values(gpu).reduce((a, b) => a + b, 0) / g : null;
      const info = renderer.info;
      result = { frames: f, fps: 1000 / avg, frameMs: avg, frameMax: ft[ft.length - 1] || 0, frameP95: ft[Math.floor(ft.length * .95)] || 0,
        cpuMs: loop / f, gpuMs: gpuTotal, rows,
        drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures,
        programs: info.programs ? info.programs.length : 0, pixels: renderer.domElement.width * renderer.domElement.height, pixelRatio: renderer.getPixelRatio() };
      clear(cpu); clear(draw); clear(gpu); clear(calls); frameMs.length = 0; loop = 0; frames = 0; gpuFrames = 0; winT = 0;
    },
  };
}
