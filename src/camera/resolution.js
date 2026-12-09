// Dynamic resolution: when frames run over budget because of GPU work, render at CONFIG.resolution.scale (~85%) of the
// pixel ratio; go back to full resolution when there is room again. The canvas keeps its size (the browser scales the
// image up), so nothing else changes. Decisions use the frame time and, when available, the GPU time of the render
// (EXT_disjoint_timer_query_webgl2; the F3 profiler's measurement while it runs). Without a GPU timer, full resolution is
// retried now and then (15 s, doubling after each failed try up to 120 s).
import { CONFIG } from '../config.js';

export function createDynamicResolution(renderer, profiler) {
  const R = CONFIG.resolution, gl = renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), WIN = .5;
  const base = renderer.getPixelRatio(), pending = [], pool = [];
  let scale = 1, test = 1, win = 0, frames = 0, ms = 0, gpuMs = 0, gpuN = 0, q = null, overT = 0, underT = 0, lowT = 0, probeT = R.probeAfter, probing = 0;
  let upHold = R.upAfter, upSince = 30;   // time at full resolution since the last step up (to back off when it does not hold)
  const apply = () => renderer.setPixelRatio(base * scale * test);
  const setScale = s => { if (s !== scale) { scale = s; apply(); } overT = underT = lowT = 0; };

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
    if (test !== 1) return;   // the debug half-resolution test owns the pixel ratio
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
    renderBegin() {
      if (!ext || profiler.enabled || q) return;
      q = pool.pop() || gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    },
    renderEnd() { if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q); q = null; } },
    update(dt) {
      if (ext) poll();
      if (dt <= 0 || dt >= .099) return;   // hidden tab, hitch or clamped frame: no information
      ms += dt * 1000; frames++;
      if ((win += dt) < WIN) return;
      decide(); win = 0; frames = 0; ms = 0; gpuMs = 0; gpuN = 0;
    },
  };
}
