// Render event log: what touches the canvas, the GPU state or the screen, with the time since page load and the frame
// number. It records from the start (most of it happens while the game boots, before F3 can be pressed), prints every
// event to the console ("[render] …") and the last ones are listed in the F3 panel (debug/debug.js). P marks the moment
// a flash was seen ("FLASH SEEN").
//   - renderer: setSize / setPixelRatio (each one reallocates the canvas buffer, which clears it), setRenderTarget and
//     compile outside a frame's render, the drawing buffer size actually changing (a MutationObserver on the canvas), and
//     for the second renderer (icons, then the portrait) its first render and every resumption after a pause
//   - the frame phase: a buffer reallocation after the frame's render and before the browser shows it leaves that frame
//     blank (the page background shows through the transparent canvas): logged as "BLANK FRAME"
//   - new shader programs (renderer.info.programs growing), shadow maps being allocated or resized
//   - dynamic resolution steps (camera/resolution.js), the icon pass at startup
//   - overlays shown / hidden: the loading screen, character creation, menu, death fade, the settlement name, the windows
const MAX = 400, t0 = performance.now(), events = [];
let frame = 0, phase = 'boot';   // boot → (update → render → after) per frame; 'event' between frames

export const eventLog = () => events;
export const frameNo = () => frame;

export function logEvent(kind, msg, warn = false) {
  const last = events[events.length - 1];
  if (last && last.kind === kind && last.msg === msg && last.frame === frame) { last.n = (last.n || 1) + 1; return last; }   // a burst: counted
  const e = { t: (performance.now() - t0) / 1000, frame, kind, msg, warn };
  events.push(e); if (events.length > MAX) events.shift();
  (warn ? console.warn : console.info)(`[render] ${e.t.toFixed(3)} s · frame ${frame} · ${kind}: ${msg}`);
  return e;
}
export const formatEvent = e => `${e.t.toFixed(2).padStart(7)} s  f${String(e.frame).padStart(5)}  ${e.kind}: ${e.msg}${e.n > 1 ? ` (×${e.n})` : ''}`;

// The main loop marks its phases: frameStart() at the top, beforeRender() / afterRender() around renderer.render,
// frameEnd() at the bottom (anything after that until the next frame runs in an event handler).
export function frameStart() { frame++; phase = 'update'; }
export function beforeRender() { phase = 'render'; }
export function afterRender() { phase = 'after'; }
export function frameEnd() { phase = 'event'; }
export const framePhase = () => phase;

// Wraps a renderer's methods to log the calls that resize its canvas, change its target or compile programs.
// `main`: the game's renderer (a resize after the frame's render is a blank frame); otherwise a secondary one.
export function instrumentRenderer(renderer, name, main = false) {
  const canvas = renderer.domElement, wrap = (key, fn) => { const orig = renderer[key].bind(renderer); renderer[key] = (...a) => fn(orig, ...a); };
  let rendering = false, lastRender = -1e9;
  wrap('setPixelRatio', (orig, v) => {
    if (v !== undefined && v !== renderer.getPixelRatio()) logEvent(name, `setPixelRatio ${renderer.getPixelRatio().toFixed(3)} → ${(+v).toFixed(3)} (${phase})`);
    return orig(v);
  });
  wrap('setSize', (orig, w, h, style) => {
    const before = `${canvas.width}×${canvas.height}`, r = orig(w, h, style), after = `${canvas.width}×${canvas.height}`;
    if (before !== after) {
      const blank = main && phase === 'after';
      logEvent(name, `canvas buffer ${before} → ${after} (setSize ${w}×${h}, ${phase})${blank ? ' — after the render: BLANK FRAME' : ''}`, blank);
    }
    return r;
  });
  wrap('setRenderTarget', (orig, target, ...a) => {
    if (!rendering && target) logEvent(name, `setRenderTarget ${target.width}×${target.height} outside a frame render (${phase})`);
    return orig(target, ...a);
  });
  wrap('render', (orig, ...a) => {
    const now = performance.now();
    if (!main && now - lastRender > 1000) logEvent(name, `render ${canvas.width}×${canvas.height}${lastRender < 0 ? ' (first)' : ' (resumed)'}`);
    lastRender = now; rendering = true;
    try { return orig(...a); } finally { rendering = false; }
  });
  for (const key of ['compile', 'compileAsync']) if (renderer[key]) wrap(key, (orig, ...a) => { logEvent(name, `${key} (${phase})`); return orig(...a); });
  // any change of the drawing buffer size, whoever made it
  new MutationObserver(() => logEvent(name, `canvas attributes now ${canvas.width}×${canvas.height}`)).observe(canvas, { attributes: true, attributeFilter: ['width', 'height'] });
}

// Per frame after the render: new shader programs and shadow map (re)allocations.
export function createGpuWatch(renderer, scene) {
  let programs = renderer.info.programs?.length ?? 0;
  const shadows = new Map();   // light → its shadow map render target
  let lights = null;
  return function watch() {
    const list = renderer.info.programs || [];
    if (list.length !== programs) {
      const kinds = {};   // by shader type: "lambert ×12, depth ×3"
      for (const p of list.slice(programs)) { const k = String(p.name || p.cacheKey || '?').split(',')[0] || '?'; kinds[k] = (kinds[k] || 0) + 1; }
      const added = Object.entries(kinds).map(([k, n]) => n > 1 ? `${k} ×${n}` : k).join(', ');
      logEvent('programs', list.length > programs ? `+${list.length - programs} compiled (${list.length} total): ${added}` : `${programs} → ${list.length}`);
      programs = list.length;
    }
    if (!lights) { lights = []; scene.traverse(o => { if (o.isLight && o.castShadow) { lights.push(o); shadows.set(o, o.shadow?.map ?? null); } }); }   // maps made before: known
    for (const l of lights) {
      const m = l.shadow?.map; if (m === shadows.get(l)) continue;
      shadows.set(l, m); if (m) logEvent('shadow', `${l.type} shadow map allocated ${m.width}×${m.height}`);
    }
  };
}

// Overlays: `hidden` toggles, removal, and the opacity of fades crossing zero.
export function watchOverlays({ hidden = [], opacity = [], removed = [] }) {
  for (const id of hidden) {
    const el = document.getElementById(id); if (!el) continue;
    let was = el.hidden;   // some code sets `hidden` every frame: only real changes count
    new MutationObserver(() => { if (el.hidden !== was) { was = el.hidden; logEvent('overlay', `#${id} ${was ? 'hidden' : 'shown'}`); } }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
  }
  for (const id of opacity) {
    const el = document.getElementById(id); if (!el) continue;
    let on = false;
    new MutationObserver(() => { const v = parseFloat(el.style.opacity || '0') > 0; if (v !== on) { on = v; logEvent('overlay', `#${id} ${v ? 'fading in' : 'gone (opacity 0)'}`); } })
      .observe(el, { attributes: true, attributeFilter: ['style'] });
  }
  for (const id of removed) {
    const el = document.getElementById(id); if (!el?.parentNode) continue;
    new MutationObserver((_, obs) => { if (!el.isConnected) { logEvent('overlay', `#${id} removed`); obs.disconnect(); } }).observe(el.parentNode, { childList: true });
  }
}
