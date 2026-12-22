// World-size benchmark: the page controller (DESIGN.md §35). tools/worldbench.html shows the results; a run is a queue of
// cases (world size × mode) kept in localStorage ('worldbench.plan'), one case per page load (?case): the page scales CONFIG
// for the case's world, imports tools/worldbench-case.js (the game's modules + the measurements), runs it, stores the result
// and reloads itself for the next case. At the end the results are saved as JSON and CSV into tools/results/ through the dev
// server (PUT /api/results/<file>), shown as tables and charts, and summed up in a short conclusion.
// Never touches the game's save (its localStorage key is not read or written here).
import { mulberry32 } from '../src/utils/random.js';

const SIZES = [   // area multiples of today's 256 × 256 world; the side is a multiple of the 32-unit chunk (2× is 352: 1.89×)
  { id: '1×', side: 256 }, { id: '2×', side: 352 }, { id: '4×', side: 512 }, { id: '9×', side: 768 }, { id: '16×', side: 1024 }, { id: '25×', side: 1280 }];
const QUICK = ['1×', '4×', '16×'];
const KEY = 'worldbench.plan', BASE = 256;
const LIM = { fpsGreen: 55, fpsOrange: 30, loadGreen: 10, loadOrange: 30 };   // the colour limits of the tables (FPS, load s)
const MODES = { A: 'A · as now (whole world at startup)', B: 'B · chunked (streaming prototype)', C: 'C · baked (world/ files, whole at startup)' };
const sizesOf = (m, quick) => SIZES.filter(s => m === 'C' ? s.id === '1×' : !quick || QUICK.includes(s.id));   // only today's world exists baked
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const loadPlan = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const savePlan = p => localStorage.setItem(KEY, JSON.stringify(p));


/* =====================================================================
   SCALING CONFIG for one world size (before any world module is imported)
   ===================================================================== */
// The layer set stretches with the world (world/landform.js reads it at CONFIG.world.size: rasters, rivers, lakes, roads, sites);
// the placement densities (CONFIG.worldgen) are per area already, so trees, bushes, grass, flowers, rocks, rock-face details and
// shore tufts follow the area by themselves. Scaled here: the sandstone towers by the area. Spawn points: their offsets from
// Radim stretch with the map, and round(area) − 1 copies of each are spread over the world (the case module adds the rivers and
// the copies of Radim and Lhota). V: the layer set's vectors.json (the sites' positions at the 1× size).
export function scaleConfig(CONFIG, side, V) {
  const k = side / BASE, A = k * k, L = CONFIG.layout, r = v => Math.round(v * A);
  CONFIG.world.size = side;
  L.rockTown.towers = r(L.rockTown.towers); L.rockTown.fallenBlocks = r(L.rockTown.fallenBlocks);
  // the sites stretch with the map (the layer set's positions); settlements and NPCs are relative to their sites already
  const site = id => V.sites.find(q => q.id === id), rad = site('radim');
  const rng = mulberry32(CONFIG.seed ^ 0xB3E), vx = (rad.x - BASE / 2) * k, vz = (rad.z - BASE / 2) * k, base = CONFIG.spawners.map(S => ({ ...S }));   // layers-test: origin −128
  for (const S of CONFIG.spawners) S.at = [S.at[0] * k, S.at[1] * k];   // their offsets from Radim (site 'radim')
  for (let c = 1; c < Math.round(A); c++) for (const S of base) {
    const x = (rng() * 2 - 1) * (side / 2 - 30), z = (rng() * 2 - 1) * (side / 2 - 30);
    CONFIG.spawners.push({ ...S, id: `${S.id}~${c}`, site: 'radim', at: [x - vx, z - vz] });
  }
}

/* =====================================================================
   RUNNER: one case per page load
   ===================================================================== */
async function runner() {
  document.body.className = 'running';
  const plan = loadPlan(), i = Number(params.get('case'));
  if (!plan || !plan.running || i !== plan.next) return location.replace('worldbench.html');
  const go = () => { plan.next++; savePlan(plan); location.replace(plan.next < plan.cases.length ? `worldbench.html?case=${plan.next}` : 'worldbench.html?done'); };
  const c = plan.cases[i], size = SIZES.find(s => s.id === c.size), base = { size: c.size, side: size.side, area: (size.side / BASE) ** 2, mode: c.mode };
  if (plan.active?.i === i) {   // this case was started before and never finished: the tab crashed or was reloaded
    plan.results.push({ ...base, status: 'failed', reason: 'the page crashed or was reloaded during this case (out of memory?)' }); plan.active = null; return go(); }
  const prev = plan.results.find(r => r.mode === c.mode && r.status !== 'ok' && r.side < size.side);
  if (prev) { plan.results.push({ ...base, status: 'skipped', reason: `skipped: ${prev.size} already failed in mode ${c.mode}` }); return go(); }
  plan.active = { i, at: Date.now() }; savePlan(plan);

  $('overlay').hidden = false; $('minimap').hidden = false;
  $('ovCase').textContent = `${c.size} world (${size.side} × ${size.side}) · mode ${MODES[c.mode]}`;
  $('ovQueue').textContent = `Case ${i + 1} of ${plan.cases.length}` + (plan.cases[i + 1] ? ` · next: ${plan.cases[i + 1].size} ${plan.cases[i + 1].mode}` : ' · the last one');
  $('ovStop').onclick = () => { const p = loadPlan(); p.running = false; p.active = null; p.stopped = true; savePlan(p); location.replace('worldbench.html?done'); };
  const prog = $('ovProg'), onProgress = msg => { prog.textContent = msg; };
  let r, heapBase = 0;
  if (performance.memory) {   // let the previous case's garbage go first (same-site reloads keep the process and its heap)
    onProgress('Waiting for the memory of the previous case to be freed…');
    let h = performance.memory.usedJSHeapSize;
    for (let t = 0; t < 50 && h > 80e6; t++) { await new Promise(res => setTimeout(res, 500)); h = performance.memory.usedJSHeapSize; }   // up to 25 s
    heapBase = performance.memory.usedJSHeapSize;
  }
  try {
    const { CONFIG } = await import('../src/config.js');
    const V = await (await fetch('../' + CONFIG.world.layers + 'vectors.json', { cache: 'no-cache' })).json();
    scaleConfig(CONFIG, size.side, V); if (c.mode === 'C') CONFIG.world.fromBaked = CONFIG.world.baked;   // world/landform.js: the baked files instead of the layers
    onProgress(c.mode === 'C' ? 'The baked world' : 'The map layers'); const t0 = performance.now();
    try { await import('../src/world/landform.js'); } catch (e) { throw c.mode === 'C' ? new Error(`${e.message}; bake it with node tools/bake/bake.js`) : e; }
    const dataMs = performance.now() - t0;
    const { runCase } = await import('./worldbench-case.js');
    r = await runCase({ mode: c.mode, dur: plan.dur, onProgress, timerLoop: !!plan.timerLoop, heapBase, dataMs });
  } catch (e) { r = { reason: `error: ${e?.message || e}`, error: e?.stack || String(e) }; }
  if (r.error) console.error(r.error);
  const p = loadPlan(); if (!p?.running) return;   // stopped meanwhile
  p.results.push({ ...base, status: r.reason ? 'failed' : 'ok', ...r }); p.active = null; Object.assign(plan, p);
  go();
}

/* =====================================================================
   RESULTS PAGE
   ===================================================================== */
let shown = null;   // the run on screen: { meta, results }
async function results() {
  $('results').hidden = false;
  const plan = loadPlan();
  if (plan?.running && params.has('done')) { plan.running = false; savePlan(plan); }
  if (plan?.running) {   // a queue in progress (e.g. the page was opened by hand): continue it
    $('saveState').textContent = 'A run is in progress…'; return location.replace(`worldbench.html?case=${plan.next}`); }
  const update = () => { const q = $('quick').checked, m = $('modes').value, n = [...m].reduce((k, a) => k + sizesOf(a, q).length, 0), d = +$('dur').value;
    $('estimate').textContent = `${n} cases · about ${Math.round(n * (d + 35) / 60)}–${Math.round(n * (d + 75) / 60)} min`; };
  for (const id of ['quick', 'dur', 'modes']) $(id).addEventListener('change', update); update();
  $('start').onclick = start;
  $('method').innerHTML = METHOD;
  if (plan) { show(plan); if (!plan.saved && plan.results.length) await saveRun(plan); }
  else { $('empty').hidden = false; $('chartsBox').hidden = $('conclusion').hidden = true; }
  // runs saved in tools/results/ (dev server only)
  try { const r = await fetch('/api/results', { cache: 'no-store' }), j = await r.json();
    for (const f of j.files || []) { const o = document.createElement('option'); o.value = f; o.textContent = f; $('saved').appendChild(o); } } catch { /* npx serve: no list */ }
  $('saved').onchange = async e => { const f = e.target.value;
    if (!f) return plan && show(plan);
    try { show(await (await fetch(`results/${f}`, { cache: 'no-store' })).json()); } catch (err) { $('saveState').textContent = `Cannot read ${f}: ${err.message}`; } };
  $('dlJson').onclick = () => shown && download(fileBase(shown.meta) + '.json', JSON.stringify(shown, null, 1), 'application/json');
  $('dlCsv').onclick = () => shown && download(fileBase(shown.meta) + '.csv', toCsv(shown), 'text/csv');
}

async function start() {
  $('start').disabled = true; $('start').textContent = 'Preparing…';
  const quick = $('quick').checked, modes = [...$('modes').value];
  const cases = []; for (const m of modes) for (const s of sizesOf(m, quick)) cases.push({ size: s.id, mode: m });
  const meta = await collectMeta(); meta.quick = quick; meta.dur = +$('dur').value; meta.modes = modes.join('');
  savePlan({ running: true, next: 0, cases, results: [], dur: meta.dur, meta, saved: false });
  location.replace('worldbench.html?case=0');
}

// the machine: date, browser, GPU (WEBGL_debug_renderer_info), screen, refresh rate (FPS cannot exceed it), power
async function collectMeta() {
  const ua = navigator.userAgent, m = /Edg\/([\d.]+)/.exec(ua) || /OPR\/([\d.]+)/.exec(ua) || /Firefox\/([\d.]+)/.exec(ua) || /Chrome\/([\d.]+)/.exec(ua) || /Version\/([\d.]+).*Safari/.exec(ua);
  const name = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'unknown';
  let gpu = 'unknown', vendor = '';
  try { const gl = document.createElement('canvas').getContext('webgl2'), ext = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); vendor = ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : ''; gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { }
  const hz = await new Promise(res => { const t = []; const f = ts => { t.push(ts); if (t.length < 61) requestAnimationFrame(f); else res(Math.round(60000 / (t[60] - t[0]))); }; requestAnimationFrame(f); setTimeout(() => res(null), 3000); });   // null: no frames (a hidden tab)
  let power = 'unknown'; try { const b = await navigator.getBattery?.(); if (b) power = b.charging ? `plugged in (${Math.round(b.level * 100)} %)` : `ON BATTERY (${Math.round(b.level * 100)} %)`; } catch { }
  return { date: new Date().toISOString(), localDate: new Date().toLocaleString(), browser: `${name} ${m?.[1] ?? ''}`.trim(), userAgent: ua, gpu, gpuVendor: vendor,
    screen: `${screen.width} × ${screen.height}`, dpr: devicePixelRatio, window: `${innerWidth} × ${innerHeight}`, refreshHz: hz, cores: navigator.hardwareConcurrency ?? null,
    deviceMemoryGB: navigator.deviceMemory ?? null, power, heapLimit: performance.memory?.jsHeapSizeLimit ?? null };
}

/* ---------- saving into tools/results/ ---------- */
const fileBase = meta => `worldbench_${meta.date.slice(0, 16).replace(/[:T]/g, '-')}_${meta.browser.split(' ')[0].toLowerCase()}${meta.quick ? '_quick' : ''}`;
async function saveRun(plan) {
  const run = { meta: plan.meta, results: plan.results, stopped: !!plan.stopped }, base = fileBase(plan.meta), out = [];
  try {
    for (const [name, text] of [[base + '.json', JSON.stringify(run, null, 1)], [base + '.csv', toCsv(run)]]) {
      const r = await fetch(`/api/results/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
      const j = await r.json(); if (!j.ok) throw new Error(j.error); out.push(name); }
    plan.saved = true; savePlan(plan);
    $('saveState').textContent = `Saved: tools/results/${out.join(', ')}`;
  } catch (e) { $('saveState').innerHTML = `<span class="warn">Not saved into tools/results/ (${esc(e.message)}): start the page through <code>node tools/devserver.js</code>, or use the download buttons.</span>`; }
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* ---------- the columns (tables and CSV) ---------- */
const MB = b => b == null ? null : b / 1048576, s = ms => ms == null ? null : ms / 1000;
const COLS = [
  { h: 'Size', g: 'World', v: r => r.size, l: true }, { h: 'Side (units)', g: 'World', v: r => r.side }, { h: 'Area ×', g: 'World', v: r => r.area, d: 2 },
  { h: 'Status', g: 'World', v: r => r.status, l: true },
  { h: 'Load (s)', g: 'Startup', v: r => s(r.load?.total), d: 1, rate: 'load' },
  { h: 'World files', g: 'Startup', v: r => s(r.load?.groups?.data), d: 2 }, { h: 'Terrain', g: 'Startup', v: r => s(r.load?.groups?.terrain), d: 2 }, { h: 'Shore SDF', g: 'Startup', v: r => s(r.load?.groups?.shore), d: 2 },
  { h: 'Nav grid', g: 'Startup', v: r => s(r.load?.groups?.nav), d: 2 }, { h: 'Map image', g: 'Startup', v: r => s(r.load?.groups?.map), d: 2 },
  { h: 'Veg. + rocks', g: 'Startup', v: r => s(r.load?.groups?.vegetation), d: 2 }, { h: 'Buildings', g: 'Startup', v: r => s(r.load?.groups?.buildings), d: 2 },
  { h: 'Entities', g: 'Startup', v: r => s(r.load?.groups?.entities), d: 2 }, { h: 'Shaders', g: 'Startup', v: r => s(r.load?.groups?.shaders), d: 2 },
  { h: 'Streaming', g: 'Startup', v: r => s(r.load?.groups?.stream), d: 2 },
  { h: 'JS heap load (MB)', g: 'Memory', v: r => MB(r.mem?.heapLoad ?? r.mem?.heapAtStop), d: 0 }, { h: 'JS heap peak (MB)', g: 'Memory', v: r => MB(r.mem?.heapPeak), d: 0 },
  { h: 'Heap at page start (MB)', g: 'Memory', v: r => MB(r.mem?.heapBase), d: 0 },
  { h: 'GPU est. (MB)', g: 'Memory', v: r => MB(r.mem?.gpuEst), d: 0 },
  { h: 'Largest GPU users (MB)', g: 'Memory', v: r => r.mem?.gpuBySys ? Object.entries(r.mem.gpuBySys).slice(0, 3).map(([k, v]) => `${k} ${Math.round(MB(v))}`).join(', ') : null, l: true }, { h: 'GPU est. end (MB)', g: 'Memory', v: r => MB(r.mem?.gpuEstEnd), d: 0 },
  { h: 'Geometries', g: 'Memory', v: r => r.mem?.geometriesEnd ?? r.mem?.geometries }, { h: 'Textures', g: 'Memory', v: r => r.mem?.textures },
  { h: 'Programs', g: 'Memory', v: r => r.mem?.programsEnd ?? r.mem?.programs }, { h: 'Map canvases (MB)', g: 'Memory', v: r => MB(r.mem?.mapBytes), d: 0 },
  { h: 'Avg FPS', g: 'Run', v: r => r.run?.avgFps, d: 1, rate: 'fps' }, { h: '1% low FPS', g: 'Run', v: r => r.run?.low1Fps, d: 1 },
  { h: 'CPU (ms)', g: 'Run', v: r => r.run?.cpuMs, d: 2 }, { h: 'GPU (ms)', g: 'Run', v: r => r.run?.gpuMs, d: 2 },
  { h: 'Draw calls', g: 'Run', v: r => r.run?.draws, d: 0 }, { h: 'Triangles (k)', g: 'Run', v: r => r.run?.tris == null ? null : r.run.tris / 1000, d: 0 },
  { h: 'Max frame (ms)', g: 'Run', v: r => r.run?.maxFrameMs, d: 0 }, { h: 'Hitches > 50 ms', g: 'Run', v: r => r.run?.hitches },
  { h: 'Stream max (ms)', g: 'Run', v: r => r.run?.streamMaxMs, d: 1 }, { h: 'Chunk loads', g: 'Run', v: r => r.run?.chunkLoads },
  { h: 'Active entities', g: 'Run', v: r => r.run?.activeEntities, d: 0 }, { h: 'Entities', g: 'Run', v: r => r.run?.entities ?? r.content?.entities },
  { h: 'A* (ms)', g: 'Pathfinding', v: r => r.path?.ms, d: 1 }, { h: 'A* found', g: 'Pathfinding', v: r => r.path == null ? null : r.path.found ? 'yes' : 'no (150k cap)' },
  { h: 'A* uncapped (ms)', g: 'Pathfinding', v: r => r.path?.uncappedMs, d: 1 }, { h: 'Distance', g: 'Pathfinding', v: r => r.path?.dist },
  { h: 'Nav grid (MB)', g: 'Pathfinding', v: r => MB(r.path?.navBytes), d: 1 },
  { h: 'gameState (KB)', g: 'Save', v: r => r.save?.gameStateBytes == null ? null : r.save.gameStateBytes / 1024, d: 1 },
  { h: 'Explored mask (KB)', g: 'Save', v: r => r.save?.exploreB64 == null ? null : r.save.exploreB64 / 1024, d: 1 },
  { h: 'Mask fully explored (KB)', g: 'Save', v: r => r.save?.fullMaskB64 == null ? null : r.save.fullMaskB64 / 1024, d: 1 },
  { h: 'Towns Radim + Lhota (wanted)', g: 'Content', v: r => r.content?.radims == null ? null : `${r.content.radims} + ${r.content.lhotas} (${r.content.townsWanted / 2} + ${r.content.townsWanted / 2})`, l: true },
  { h: 'Rivers', g: 'Content', v: r => r.content?.rivers }, { h: 'Trees', g: 'Content', v: r => r.content?.trees }, { h: 'Meshes', g: 'Content', v: r => r.content?.objects },
  { h: 'Reason', g: 'Content', v: r => r.reason ?? '', l: true, reason: true },
];
const rate = (kind, v) => v == null ? null : kind === 'fps' ? (v >= LIM.fpsGreen ? 'g' : v >= LIM.fpsOrange ? 'o' : 'r') : (v < LIM.loadGreen ? 'g' : v < LIM.loadOrange ? 'o' : 'r');
const TAG = { g: '●', o: '▲', r: '✕' };
const rowRate = r => { if (r.status !== 'ok') return 'r'; const a = rate('fps', r.run?.avgFps), b = rate('load', s(r.load?.total)); return [a, b].includes('r') ? 'r' : [a, b].includes('o') ? 'o' : 'g'; };
const fmt = (c, v) => v == null || v === '' ? '' : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: c.d ?? 0, minimumFractionDigits: c.d ?? 0 }) : String(v);

function show(run) {
  shown = run; const { meta, results: R } = run;
  $('empty').hidden = !!R.length; $('chartsBox').hidden = $('conclusion').hidden = !R.length;
  $('resTitle').textContent = `Results · ${meta.localDate}${run.stopped ? ' (stopped)' : ''}`;
  $('meta').innerHTML = `${esc(meta.browser)} · GPU: ${esc(meta.gpu)} · screen ${esc(meta.screen)} @${meta.dpr}× · window ${esc(meta.window)} · display ${meta.refreshHz ?? "?"} Hz (FPS cannot go higher) · ` +
    `${meta.cores ?? '?'} cores · power: <span class="${/BATTERY/.test(meta.power) ? 'bad' : ''}">${esc(meta.power)}</span> · run ${meta.dur} s${meta.quick ? ' · quick test' : ''}` +
    (meta.dur < 60 ? ' · <span class="warn">shorter than the 60 s benchmark</span>' : '');
  const groups = [...new Set(COLS.map(c => c.g))];
  let html = '';
  for (const m of ['A', 'B', 'C']) {
    const rows = R.filter(r => r.mode === m); if (!rows.length) continue;
    html += `<h3>Mode ${MODES[m]}</h3><div class="scroll"><table><thead><tr>${groups.map(g => `<th class="grp" colspan="${COLS.filter(c => c.g === g).length}">${g}</th>`).join('')}</tr><tr>${COLS.map(c => `<th class="${c.l ? 'l' : ''}">${c.h}</th>`).join('')}</tr></thead><tbody>`;
    for (const r of rows) {
      const rr = rowRate(r);
      html += '<tr>' + COLS.map(c => { const v = c.v(r), k = c.rate ? rate(c.rate, v) : c.h === 'Size' ? rr : null;
        const cls = [c.l ? 'l' : '', k || '', c.reason ? 'reason' : '', r.status === 'skipped' && !c.reason && c.h !== 'Size' ? 'dim' : ''].join(' ').trim();
        return `<td class="${cls}"${k ? ` title="${{ g: 'green', o: 'orange', r: 'red' }[k]}"` : ''}>${k ? `<span class="tag">${TAG[k]}</span>` : ''}${esc(fmt(c, v))}</td>`; }).join('') + '</tr>';
    }
    html += '</tbody></table></div>';
  }
  html += `<p class="note">● green: ≥ ${LIM.fpsGreen} FPS and load &lt; ${LIM.loadGreen} s · ▲ orange: ≥ ${LIM.fpsOrange} FPS, load &lt; ${LIM.loadOrange} s · ✕ red: worse, or the case failed. The size cell carries the worse of the two.</p>`;
  $('tables').innerHTML = R.length ? html : '';
  charts(R); $('concl').innerHTML = conclude(R, meta);
}

/* ---------- CSV: UTF-8 with BOM, ";" separated, decimal comma, CRLF (as the files in /data) ---------- */
function toCsv(run) {
  const q = v => { if (v == null) return ''; if (typeof v === 'number') return String(+v.toFixed(3)).replace('.', ','); const t = String(v); return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const M = run.meta, head = ['date', 'browser', 'gpu', 'screen', 'mode', ...COLS.map(c => c.h)];
  const lines = [head.map(q).join(';'), ...run.results.map(r => [M.date, M.browser, M.gpu, `${M.screen} @${M.dpr}`, r.mode, ...COLS.map(c => c.v(r))].map(q).join(';'))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/* =====================================================================
   CHARTS: one measure each (FPS, load time, JS heap, GPU memory), x = world size, A and B as two lines
   ===================================================================== */
const SERIES = { A: { name: 'A · as now', color: '#257de0' }, B: { name: 'B · chunked', color: '#f47230' }, C: { name: 'C · baked', color: '#1A7F5A' } };
function charts(R) {
  const box = $('charts'); box.innerHTML = '';
  const sizes = SIZES.filter(sz => R.some(r => r.size === sz.id)).map(sz => sz.id);
  const val = (fn, m, sz) => { const r = R.find(x => x.mode === m && x.size === sz); return r && r.status !== 'skipped' ? fn(r) ?? null : null; };
  const defs = [
    { t: 'Average FPS (higher is better)', u: 'FPS', fn: r => r.run?.avgFps, refs: [[LIM.fpsGreen, `${LIM.fpsGreen} FPS`], [LIM.fpsOrange, `${LIM.fpsOrange} FPS`]], d: 0 },
    { t: 'Load time (lower is better)', u: 's', fn: r => s(r.load?.total), refs: [[LIM.loadGreen, `${LIM.loadGreen} s`], [LIM.loadOrange, `${LIM.loadOrange} s`]], d: 1 },
    { t: 'JS heap after the load', u: 'MB', fn: r => MB(r.mem?.heapLoad ?? r.mem?.heapAtStop), refs: [[1.5e9 / 1048576, '1.5 GB limit']], d: 0 },
    { t: 'GPU memory (estimate, after the load)', u: 'MB', fn: r => MB(r.mem?.gpuEst), refs: [], d: 0 },
  ];
  for (const D of defs) box.appendChild(lineChart(D, sizes, m => sizes.map(sz => val(D.fn, m, sz)), R));
}
function lineChart(D, sizes, data, R) {
  const W = 420, H = 230, L = 44, Rt = 76, T = 10, Bm = 30, modes = ['A', 'B', 'C'].filter(m => R.some(r => r.mode === m));
  const vals = modes.flatMap(m => data(m)).filter(v => v != null), refs = D.refs.filter(([v]) => v <= Math.max(...vals, 0) * 1.6 || D.u === 'FPS');
  let top = Math.max(1, ...vals, ...refs.map(r => r[0])); const step = niceStep(top / 4); top = Math.ceil(top / step) * step;
  const X = i => L + (sizes.length < 2 ? (W - L - Rt) / 2 : i * (W - L - Rt) / (sizes.length - 1)), Y = v => T + (H - T - Bm) * (1 - v / top);
  const el = document.createElement('div'); el.className = 'chart';
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(D.t)}">`;
  for (let v = 0; v <= top + 1e-9; v += step) svg += `<line x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}" stroke="#EDE3CC"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#6B5A48">${+v.toFixed(2)}</text>`;
  for (const [v, label] of refs) svg += `<line x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}" stroke="#8C7D6A" stroke-dasharray="4 4" stroke-width="1"/><text x="${W - Rt + 4}" y="${Y(v) + 4}" font-size="10" fill="#6B5A48">${label}</text>`;
  sizes.forEach((sz, i) => { svg += `<text x="${X(i)}" y="${H - Bm + 16}" text-anchor="middle" font-size="11" fill="#4A3520">${sz}</text>`; });
  svg += `<text x="${(L + W - Rt) / 2}" y="${H - 2}" text-anchor="middle" font-size="10" fill="#6B5A48">world area (× today's)</text><text x="4" y="${T + 2}" font-size="10" fill="#6B5A48">${D.u}</text>`;
  const pts = [];
  for (const m of modes) {
    const S = SERIES[m], v = data(m); let path = '', pen = false;
    v.forEach((y, i) => { if (y == null) { pen = false; return; } path += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(y).toFixed(1)}`; pen = true; pts.push({ x: X(i), y: Y(y), m, sz: sizes[i], v: y }); });
    svg += `<path d="${path}" fill="none" stroke="${S.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    const li = v.map((y, i) => [y, i]).filter(([y]) => y != null).pop();
    if (li) svg += `<text x="${X(li[1]) + 8}" y="${Y(li[0]) + ({ A: -6, B: 12, C: 3 })[m]}" font-size="11" fill="#3E2C1E">${m}</text>`;
  }
  for (const p of pts) svg += `<circle cx="${p.x}" cy="${p.y}" r="4" fill="${SERIES[p.m].color}" stroke="#FFFDF6" stroke-width="2"/>`;
  for (const [k, p] of pts.entries()) svg += `<circle data-k="${k}" cx="${p.x}" cy="${p.y}" r="11" fill="transparent" style="cursor: default"/>`;
  // failed / skipped: a cross on the axis
  for (const m of modes) sizes.forEach((sz, i) => { const r = R.find(x => x.mode === m && x.size === sz); if (r && r.status !== 'ok' && D.fn(r) == null)
    svg += `<text x="${X(i) + ({ A: -8, B: 0, C: 8 })[m]}" y="${H - Bm - 3}" text-anchor="middle" font-size="11" fill="${SERIES[m].color}"><title>${m} ${sz}: ${esc(r.reason || r.status)}</title>✕</text>`; });
  svg += '</svg>';
  el.innerHTML = `<h4>${esc(D.t)}</h4><div class="legend">${modes.map(m => `<span><i style="background:${SERIES[m].color}"></i>${SERIES[m].name}</span>`).join('')}<span style="opacity:.7">✕ = failed / skipped</span></div>${svg}<div class="tip" hidden></div>`;
  const tip = el.querySelector('.tip'), svgEl = el.querySelector('svg');
  svgEl.addEventListener('pointermove', e => { const k = e.target.dataset?.k; if (k == null) { tip.hidden = true; return; } const p = pts[k], b = svgEl.getBoundingClientRect(), sc = b.width / W;
    tip.hidden = false; tip.textContent = `${SERIES[p.m].name} · ${p.sz}: ${p.v.toFixed(D.d)} ${D.u}`; tip.style.left = (p.x * sc + svgEl.offsetLeft) + 'px'; tip.style.top = (p.y * sc + svgEl.offsetTop) + 'px'; });
  svgEl.addEventListener('pointerleave', () => { tip.hidden = true; });
  return el;
}
function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x || 1)), f = x / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; }

/* =====================================================================
   CONCLUSION: written from the numbers (largest playable size, the first bottleneck, what would need to change)
   ===================================================================== */
const GROUP_NAMES = { data: 'reading the world files', terrain: 'terrain (heightmap, paths, colours, meshes)', shore: 'the shoreline distance field', nav: 'the walk grid', map: 'the map image and fog of war', vegetation: 'vegetation and rocks', buildings: 'buildings (towns)', entities: 'entities', shaders: 'shader compilation', stream: 'the first streamed chunks' };
const FIX = {
  data: 'load only the regions near the hero, unpacked in a worker',
  terrain: 'generate the heightmap and its derived layers per chunk (or bake them offline and load them), instead of one world-sized pass',
  shore: 'compute the shoreline distance field per chunk (only chunks with water) instead of a world-wide 0.5-unit grid',
  nav: 'build the walk grid per chunk / region and use hierarchical pathfinding (HPA*) between regions',
  map: 'paint the map image in tiles on demand (only explored tiles) instead of one world-sized canvas',
  vegetation: 'place vegetation per chunk from a chunk seed (lazily) instead of scattering over the whole world at startup',
  buildings: 'build towns when their chunk first loads, from their descriptions, instead of all at startup',
  entities: 'spawn enemies and animals only in loaded chunks (keep their records, not their models)',
  shaders: 'warm up shaders in the background / fewer material variants',
  stream: 'load fewer chunks before the first frame',
};
function conclude(R, meta) {
  const sz = id => SIZES.findIndex(s => s.id === id), out = [];
  const by = m => R.filter(r => r.mode === m).sort((a, b) => sz(a.size) - sz(b.size));
  const issues = r => { const L = [];
    if (r.status !== 'ok') L.push({ k: 'fail', t: r.reason || r.status });
    if (r.run?.avgFps != null && r.run.avgFps < LIM.fpsGreen) L.push({ k: 'fps', t: `${r.run.avgFps.toFixed(0)} FPS` });
    if (r.load?.total != null && r.load.total / 1000 >= LIM.loadGreen) L.push({ k: 'load', t: `load ${(r.load.total / 1000).toFixed(1)} s` });
    if ((r.mem?.heapPeak ?? r.mem?.heapLoad ?? 0) > 1e9) L.push({ k: 'heap', t: `JS heap ${(MB(r.mem.heapPeak ?? r.mem.heapLoad) / 1024).toFixed(2)} GB` });
    if (r.path && r.path.found === false && r.path.uncappedFound) L.push({ k: 'path', t: `A* needs more than the 150 000-node cap (${r.path.uncappedMs.toFixed(0)} ms uncapped)` });
    return L; };
  const topLoad = r => Object.entries(r.load?.groups || {}).sort((a, b) => b[1] - a[1])[0];
  const why = (r, L) => {
    const f = L[0]; if (!f) return '';
    if (f.k === 'load' || (f.k === 'fail' && /load/.test(f.t))) { const t = topLoad(r); return t ? ` The largest share of the load is ${GROUP_NAMES[t[0]] || t[0]} (${(t[1] / 1000).toFixed(1)} s of ${(r.load.total / 1000).toFixed(1)} s).` : ''; }
    if (f.k === 'fps' || (f.k === 'fail' && /FPS/.test(f.t))) { const c = r.run?.cpuMs, g = r.run?.gpuMs;
      const bound = c != null && g != null ? (c > g ? `CPU-bound (${c.toFixed(1)} ms CPU vs ${g.toFixed(1)} ms GPU per frame)` : `GPU-bound (${g.toFixed(1)} ms GPU vs ${c.toFixed(1)} ms CPU per frame)`) : c != null ? `${c.toFixed(1)} ms CPU per frame (no GPU timer in this browser)` : '';
      return ` The frame is ${bound}, with ${Math.round(r.run?.activeEntities ?? 0)} entities updated, ${Math.round(r.run?.draws ?? 0)} draw calls and ${Math.round((r.run?.tris ?? 0) / 1000)}k triangles.`; }
    if (f.k === 'heap' || (f.k === 'fail' && /heap|crash/.test(f.t))) return ' The world data (heightmap layers, shore field, walk grid, terrain geometry kept in JS) grows with the area.';
    return '';
  };
  for (const m of ['A', 'B', 'C']) {
    const rows = by(m); if (!rows.length) continue;
    const ok = rows.filter(r => r.status === 'ok'), playable = ok.filter(r => r.run?.avgFps >= LIM.fpsOrange && r.load.total / 1000 < LIM.loadOrange).pop(),
      green = ok.filter(r => r.run?.avgFps >= LIM.fpsGreen && r.load.total / 1000 < LIM.loadGreen).pop(), first = rows.find(r => issues(r).length);
    let p = `<p><b>Mode ${MODES[m]}.</b> `;
    p += playable ? `Largest playable world: <b>${playable.size}</b> (${playable.side} × ${playable.side}: ${playable.run.avgFps.toFixed(0)} FPS, load ${(playable.load.total / 1000).toFixed(1)} s)` : 'No size was playable (≥ 30 FPS and load < 30 s)';
    p += green ? `; comfortable (green) up to <b>${green.size}</b>.` : '; none reached green.';
    if (first) { const L = issues(first); p += ` First bottleneck at <b>${first.size}</b>: ${esc(L.map(x => x.t).join(', '))}.${why(first, L)}`; }
    else p += ' No limit was reached at the sizes tested.';
    out.push(p + '</p>');
  }
  // what would need to change: from the largest tested case of each mode
  const big = R.filter(r => r.load?.groups && r.status !== 'skipped').sort((a, b) => b.side - a.side)[0];
  const tips = new Set();
  if (big) { const shares = Object.entries(big.load.groups).sort((a, b) => b[1] - a[1]).slice(0, 3); for (const [g] of shares) if (FIX[g]) tips.add(FIX[g]); }
  const runs = R.filter(r => r.run), cpuB = runs.filter(r => r.run.gpuMs != null && r.run.cpuMs > r.run.gpuMs && r.run.avgFps < LIM.fpsGreen);
  if (cpuB.length) tips.add('cut the per-frame CPU work that grows with the world: freeze or coarsely simulate entities away from the hero (mode B does) and keep the scene graph small (fewer, merged objects per chunk)');
  if (runs.some(r => r.run.gpuMs != null && r.run.gpuMs >= r.run.cpuMs && r.run.avgFps < LIM.fpsGreen)) tips.add('reduce GPU work in view: LOD / impostors for trees, a shorter shadow distance, fewer draw calls per chunk');
  if (R.some(r => r.path && r.path.found === false)) tips.add("long paths: hierarchical pathfinding (HPA*) or a higher node cap: the game's A* gives up after 150 000 nodes");
  if (R.some(r => r.mode === 'B' && r.run?.maxFrameMs > 100)) tips.add('mode B hitches: spread a chunk load over several frames (build terrain and upload buffers in slices, or in a worker) and keep shared materials resident');
  if (R.some(r => (r.mem?.heapPeak ?? 0) > 1e9 || /heap|crash/.test(r.reason || ''))) tips.add('memory: keep only nearby chunks\' data in JS (typed arrays per chunk), drop CPU copies of geometry after upload, stream data from a baked world file');
  const largestSave = R.filter(r => r.save).sort((a, b) => b.side - a.side)[0];
  if (largestSave) tips.add(`saves stay small: at ${largestSave.size} the fully explored map mask is ${(largestSave.save.fullMaskB64 / 1024).toFixed(0)} KB of base64 and gameState ${(largestSave.save.gameStateBytes / 1024).toFixed(0)} KB (localStorage allows about 5 MB)`);
  out.push(`<p><b>To go bigger:</b></p><ul>${[...tips].map(t => `<li>${esc(t)}</li>`).join('')}</ul>`);
  out.push(`<p class="note">Measured on ${esc(meta.browser)} · ${esc(meta.gpu)} · ${meta.refreshHz ?? "?"} Hz display (FPS is capped by vsync at the refresh rate). Numbers from a throttled or hidden window are not meaningful.${R.some(r => r.run?.hidden) ? ' <span class="bad">Some runs had the tab hidden: their FPS is wrong.</span>' : ''}</p>`);
  return out.join('');
}

const METHOD = `
<p><b>Worlds.</b> The world size in <code>CONFIG.world.size</code> is set to 256 × √area (rounded to the 32-unit chunk: 256, 352 (1.89×), 512, 768, 1024, 1280) before the game's
modules load. The layout (river, lake, ridge, hills, Radim, Lhota, the rock town) is in fractions of the world, so it stretches; to keep today's density per area the benchmark scales
the counts of trees, bushes, grass, flowers, rocks, sandstone towers, rock-face details and shore tufts by the area, adds rivers (edge to edge, with walkable fords) until the river
length per area matches, places round(area) − 1 copies of Radim and of Lhota (their terrain, buildings and walk-grid cells copied; their fire-pit lights left out) and round(area) − 1
copies of every spawn point. Paths are planned only between today's points.</p>
<p><b>Mode A</b> builds everything at startup, like the game. <b>Mode B</b> still generates the world data whole (heightmap, shores, walk grid, placement), but keeps meshes only in
the 64 × 64 chunks within 2 chunks of the hero (5 × 5): terrain chunks are built when their chunk loads and dropped when it unloads; the other objects are added on load and
removed on unload with their GPU buffers and unused materials disposed; at most 2 chunks load per frame. Entities outside the loaded chunks are frozen and hidden.</p>
<p><b>Mode C</b> is A with the baked world (<code>world/</code>, <code>node tools/bake/bake.js</code>) instead of the generator, as the game loads it; only today's 1× world is baked.</p>
<p><b>Startup</b> = reading the world's files (the map layers, or the baked world; with the few modules that do it) + the sum of the generation steps (without the pauses that let the page repaint), split by system. <b>Memory</b>: the JS heap (performance.memory, Chrome / Edge; a reload on the
same site keeps the browser process, so each case first waits up to 25 s for the previous case's memory to be freed and counts its heap from there: approximate),
an estimate of GPU memory (all geometry and instance buffers in the scene, textures, the shadow map), the renderer's geometry / texture / program counts.
<b>Run</b>: after a 2 s warm-up the hero glides along a loop through the four corners of the world at 12 units/s (no path search), 20 enemies are kept close ahead of him and
provoked (they chase him with the game's A*), every other entity updates as in the game; the minimap and the fog of war update every frame. FPS and the 1 % low come from the frame
intervals, CPU time is the JS time of a frame (render submission included), GPU time comes from EXT_disjoint_timer_query_webgl2 when the browser offers it.
<b>Pathfinding</b>: one path between ¼ and ¾ of the world's width with the game's findPath (capped at 150 000 nodes) and with the same A* uncapped.
<b>Save</b>: the explored-area mask after the run, the mask fully explored, and the whole gameState as JSON.</p>
<p>The dynamic resolution and the UI windows of the game are not part of the benchmark. Results are saved into <code>tools/results/</code> (dev server) as JSON and CSV.</p>`;

// start (at the end: every constant above is initialised by now)
if (params.has('case')) runner(); else results();
