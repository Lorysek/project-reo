// Dynamic resolution: when frames run over budget because of GPU work, render at CONFIG.resolution.scale (~85%) of the
// pixel ratio; go back to full resolution when there is room again. The canvas keeps its size (the browser scales the
// image up), so nothing else changes. Decisions use the frame time and, when available, the GPU time of the render
// (EXT_disjoint_timer_query_webgl2; the F3 profiler's measurement while it runs). Without a GPU timer, full resolution is
// retried now and then (15 s, doubling after each failed try up to 120 s).
// Changing the pixel ratio reallocates the canvas's drawing buffer, which CLEARS it. Done after the frame's render (as the
// decision at the end of the frame used to), the browser showed that cleared, transparent canvas for one frame: the page
// background flashed through (DESIGN.md §19.6). So a decision only queues the new ratio and renderBegin() applies it right
// before renderer.render, in the same frame: the new buffer is drawn before it is ever shown. Steps are at least
// CONFIG.resolution.cooldown s apart, and none happen in the first startHold s after the game starts or a save is loaded
// (shader compiles and uploads make those frames slow without telling anything about the GPU load); hold() restarts that.
import { CONFIG } from '../config.js';
import { logEvent } from '../debug/eventLog.js';

export function createDynamicResolution(renderer, profiler) {
  const R = CONFIG.resolution, gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), WIN = .5;
  const base = renderer.getPixelRatio(), pending = [], pool = [];
  let scale = 1, test = 1, win = 0, frames = 0, ms = 0, gpuMs = 0, gpuN = 0, q = null, overT = 0, underT = 0, lowT = 0, probeT = R.probeAfter, probing = 0;
  let upHold = R.upAfter, upSince = 30;   // time at full resolution since the last step up (to back off when it does not hold)
  let holdT = R.startHold, coolT = 0, dirty = false;   // no steps yet / until the cooldown is over; a ratio waiting for renderBegin
  const apply = () => { dirty = true; };   // applied in renderBegin, right before the render
  const setScale = s => {
    if (s !== scale) { logEvent('resolution', `dynamic scale ${scale} → ${s} (applied before the next render)`); scale = s; apply(); coolT = R.cooldown; }
    overT = underT = lowT = 0;
  };

  function poll() {
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const qq = pending.shift(), ns = gl.getQueryParameter(qq, gl.QUERY_RESULT);
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { gpuMs += ns / 1e6; gpuN++; }
      pool.push(qq);
    }
  }
  function decide() {   // every WIN seconds
    const frame = ms / frames, budget = R.budgetMs;
    let gpu = gpuN ? gpuMs / gpuN : null;
    if (profiler.enabled && profiler.result && profiler.result.gpuMs != null) gpu = profiler.result.gpuMs;
    if (test !== 1 || holdT > 0 || coolT > 0) return;   // the debug half-resolution test owns the pixel ratio; start hold; cooldown
    if (scale === 1) {
      upSince += WIN; if (upSince > 30) upHold = R.upAfter;   // held for a while: back to the quick step up
      const gpuBound = gpu == null || gpu > budget * .7;   // a CPU-bound frame does not get faster with fewer pixels
      overT = frame > budget * R.over && gpuBound ? overT + WIN : 0;
      if (probing) { if (overT > 0) { probing = 0; probeT = Math.min(probeT * 2, R.probeMax); setScale(R.scale); } else if ((probing -= WIN) <= 0) { probing = 0; probeT = R.probeAfter; } return; }
      if (overT >= R.downAfter) { if (upSince < 10) upHold = Math.min(upHold * 2, R.upMax); setScale(R.scale); }   // dropped again soon after: wait longer next time
    } else if (gpu != null) {   // predicted full-resolution GPU time: only the pixel share grows with the pixel count
      underT = gpu * (1 - R.pixelShare + R.pixelShare / (scale * scale)) < budget * R.under ? underT + WIN : 0;
      if (underT >= upHold) { setScale(1); upSince = 0; }
    } else if ((lowT += WIN) >= probeT) { probing = 2; setScale(1); }   // no GPU timer: try full resolution for 2 s
  }

  return {
    get scale() { return scale * test; },
    get dynamicScale() { return scale; },
    setTestScale(k) { test = k; apply(); },   // debug: H halves the resolution on top of the dynamic scale
    // after a load / new game: no steps for startHold s, and what was measured so far is dropped
    hold(s = R.startHold) { holdT = Math.max(holdT, s); overT = underT = lowT = 0; win = frames = ms = gpuMs = gpuN = 0; },
    renderBegin() {
      if (dirty) { dirty = false; const v = base * scale * test; if (v !== renderer.getPixelRatio()) renderer.setPixelRatio(v); }   // resize, then draw: never shown cleared
      if (!ext || profiler.enabled || q) return;
      q = pool.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    },
    renderEnd() { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); q = null; } },
    update(dt) {
      if (ext) poll();
      if (dt > 0) { coolT = Math.max(0, coolT - dt); if (holdT > 0) { holdT = Math.max(0, holdT - dt); if (holdT > 0) return; } }
      if (dt <= 0 || dt >= .099) return;   // hidden tab, hitch or clamped frame: no information
      ms += dt * 1000; frames++;
      if ((win += dt) < WIN) return;
      decide(); win = 0; frames = 0; ms = 0; gpuMs = 0; gpuN = 0;
    },
  };
}
