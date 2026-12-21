// Hitch recorder: every frame whose interval exceeds CONFIG.debug.hitchMs (a "hitch", a visible stutter) is written to the
// render event log (debug/eventLog.js: the console and the F3 panel) with where the time went, so a stutter seen while
// playing can be explained afterwards (DESIGN.md §19.7). Always on from the start; it only reads timestamps.
//   interval  time between the starts of two frames (what the player sees)
//   loop      CPU time of the previous frame's callback (update + render + UI), render = its renderer.render part
//   outside   interval − loop: time the browser spent elsewhere (GPU / compositor waiting, garbage collection, an event
//             handler, another tab); a long animation frame (LoAF, Chrome) adds the scripts that ran in it
// Frames in a hidden tab, or after a pause longer than CONFIG.debug.hitchMaxMs (a breakpoint, a minimised window), are skipped.
import { CONFIG } from '../config.js';
import { logEvent } from './eventLog.js';

export function createHitchWatch() {
  const H = CONFIG.debug, list = [], loaf = [];
  let lastTs = null, c0 = 0, r0 = 0, prevLoop = 0, prevRender = 0, renderMs = 0;
  if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
    new PerformanceObserver(l => {
      for (const e of l.getEntries()) {
        if (e.duration < H.hitchMs) continue;
        loaf.push({ start: e.startTime, end: e.startTime + e.duration, scripts: [...e.scripts].sort((a, b) => b.duration - a.duration).slice(0, 3)
          .map(s => `${s.sourceFunctionName || s.invoker || '?'} ${(s.sourceURL || '').split('/').pop()}:${s.sourceCharPosition} ${Math.round(s.duration)} ms`) });
        if (loaf.length > 50) loaf.shift();
      }
    }).observe({ type: 'long-animation-frame' });
  }

  function report(h) {
    const where = h.loop > h.interval * .6 ? (h.render > h.loop * .5 ? 'in the frame: render' : 'in the frame: update / UI') : 'outside the frame (GPU, browser, GC or an event)';
    const s = h.scripts.length ? ` · scripts: ${h.scripts.join('; ')}` : '';
    logEvent('hitch', `${Math.round(h.interval)} ms frame (loop ${h.loop.toFixed(1)}, render ${h.render.toFixed(1)}, outside ${Math.round(h.interval - h.loop)}) – ${where}${s}`, true);
  }

  return {
    // top of the frame callback, with its rAF timestamp
    begin(ts) {
      c0 = performance.now(); renderMs = 0;
      if (lastTs !== null && !document.hidden) {
        const interval = ts - lastTs;
        if (interval > H.hitchMs && interval < H.hitchMaxMs) {
          // the LoAF entry arrives a moment later: match it on the next report pass
          const h = { at: ts, interval, loop: prevLoop, render: prevRender, scripts: [], pendingLoaf: true };
          list.push(h); if (list.length > H.hitchKeep) list.shift();
          setTimeout(() => {
            const m = loaf.find(e => e.end >= ts - interval && e.start <= ts);
            if (m) h.scripts = m.scripts;
            h.pendingLoaf = false; report(h);
          }, 200);
        }
      }
      lastTs = ts;
    },
    renderBegin() { r0 = performance.now(); },
    renderEnd() { renderMs += performance.now() - r0; },
    end() { prevLoop = performance.now() - c0; prevRender = renderMs; },
    // hitches in the last minute (for the F3 panel) and all kept ones (console: game.hitches.list())
    lastMinute() { const now = performance.now(); return list.filter(h => now - h.at < 60000).length; },
    list: () => list.map(h => ({ ...h })),
  };
}
