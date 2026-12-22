// The Bake panel: bakes the saved layers through the dev server (tools/devserver.js POST /api/bake, target "map": layers/ → world-map/) and shows the
// result over the map: the baked ground (one picture per region, tools/bake/regions.js regionPreview), the roads as planned and the crossings they got.
import { bakeNow } from '../../src/utils/bakeClient.js';

export const REGION_UNITS = 256;   // src/worldgen/chunkFormat.js: 4 × 4 chunks of 64 units
const OUT = '/world-map/';

// st.baked: { index, images: Map "rx,rz" → Image, visible, opacity, roads, crossings, state, busy }
export const emptyBaked = () => ({ index: null, images: new Map(), visible: true, opacity: .85, roads: true, crossings: true, state: null, why: [], busy: null });
export const regionAt = (x, z, world) => x >= 0 && z >= 0 && x < world[0] && z < world[1] ? [Math.floor(x / REGION_UNITS), Math.floor(z / REGION_UNITS)] : null;

// reads what is baked already (world-map/): its index, then the pictures of its regions
export async function loadBaked(B, redraw) {
  const r = await fetch('/api/bake?target=map', { cache: 'no-store' }), s = await r.json(); if (!s.ok) throw new Error(s.error);
  B.state = s.status.state; B.why = s.status.why; if (B.state === 'missing' || B.state === 'damaged') { B.index = null; B.images.clear(); redraw(); return; }
  const f = await fetch(OUT + 'index.json', { cache: 'no-store' }); if (!f.ok) { B.index = null; redraw(); return; }
  B.index = await f.json(); const old = B.images; B.images = new Map();
  for (const R of B.index.regions) { if (!R.hash) continue; const key = `${R.rx},${R.rz}`, was = old.get(key); if (was?.hash === R.hash) { B.images.set(key, was); continue; }
    const img = new Image(); img.hash = R.hash; img.onload = redraw; img.src = `${OUT}preview/r_${R.rx}_${R.rz}.png?${R.hash}`; B.images.set(key, img); }
  redraw();
}

function el(tag, props = {}, ...kids) { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; }
// ctx: { B, server, saveFirst() → true when everything is saved, pick(): choose a region on the map, centerOn(x, z), siteAt(id), redraw, saveUi }
export function renderBake(box, ctx) {
  const { B } = ctx, again = () => renderBake(box, ctx); box.innerHTML = '';
  const one = el('button', { textContent: 'Bake region', title: 'Then click a region (256 × 256 units) on the map', disabled: !ctx.server || !!B.busy }), all = el('button', { textContent: 'Bake all', title: 'Every region that changed', disabled: !ctx.server || !!B.busy });
  one.onclick = ctx.pick; all.onclick = () => startBake(box, ctx, null); box.append(el('div', { className: 'btns' }, one, all));
  if (!ctx.server) box.append(el('div', { className: 'help', textContent: 'Needs the dev server (editor.bat).' }));
  if (B.busy) { const p = el('progress', { max: 100, value: B.busy.percent }); p.style.width = '100%'; box.append(p, el('div', { className: 'help', textContent: B.busy.text })); }
  if (B.error) { const e = el('div', { className: 'help', textContent: B.error }); e.style.cssText = 'color: #9A2E1E; white-space: pre-wrap'; box.append(e); }
  const I = B.index, say = { missing: 'Nothing is baked yet.', outdated: 'The map (or the generator) has changed since the bake.', partial: 'Only some regions are baked (older ones are dimmed on the map).', damaged: 'The baked files are damaged: bake again.', ok: 'Up to date with the saved map.' }[B.state];
  if (say) box.append(el('div', { className: 'help', textContent: say, title: B.why.join('\n') }));
  if (!I) return;
  const checks = el('div', { className: 'checks' }); for (const [k, t] of [['visible', 'Baked ground'], ['roads', 'Baked roads'], ['crossings', 'Baked crossings']]) { const c = el('input', { type: 'checkbox', checked: B[k] }); c.onchange = () => { B[k] = c.checked; ctx.saveUi(); ctx.redraw(); }; checks.append(el('label', {}, c, t)); }
  const op = el('input', { type: 'range', min: 0, max: 1, step: .05, value: B.opacity, title: 'Opacity of the baked ground' }); op.oninput = () => { B.opacity = +op.value; ctx.saveUi(); ctx.redraw(); }; box.append(checks, op);
  const km = I.roads.paths.reduce((s, p) => s + p.pts.reduce((a, q, i) => a + (i ? Math.hypot(q.x - p.pts[i - 1].x, q.z - p.pts[i - 1].z) : 0), 0), 0), fresh = I.regions.filter(R => !R.stale).length;
  box.append(el('div', { className: 'meta', textContent: `${fresh} of ${I.regions.length} regions · ${I.sites.length} sites · ${Math.round(km)} u of roads · ${I.roads.crossings.length} crossings · ${I.spawns.length} spawn points` }));
  const notes = [...new Set([...I.layerProblems, ...I.roads.problems, ...I.problems])], ul = el('ul', { className: 'issues' });
  for (const t of notes) { const li = el('li', { className: 'warning', textContent: t }), m = /(?:at|near) (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?)/.exec(t), s = /site "?([\w-]+)"?/.exec(t); li.onclick = () => { const p = m ? [+m[1], +m[2]] : s && ctx.siteAt(s[1]); if (p) ctx.centerOn(p[0], p[1]); }; ul.append(li); }
  if (notes.length) box.append(el('h3', { textContent: 'The baker says' }), ul);
  ctx.again = again;
}
// regions: [[rx, rz]] or null (all); the layers are read from the disk, so the unsaved changes are saved first
export async function startBake(box, ctx, regions) {
  const { B } = ctx; if (B.busy || !await ctx.saveFirst()) return;
  B.error = null; B.busy = { percent: 0, text: 'starting' }; renderBake(box, ctx);
  try { await bakeNow({ target: 'map', ...(regions ? { regions } : {}) }, j => { B.busy = j; renderBake(box, ctx); }); } catch (e) { B.error = e.message; }
  B.busy = null; try { await loadBaked(B, ctx.redraw); } catch (e) { B.error = e.message; } renderBake(box, ctx); ctx.redraw();
}

/* ---------- drawing (view.js render) ---------- */
export function drawBakedGround(ctx, B) {   // in world units, under the vectors
  if (!B.index || !B.visible) return; ctx.save(); ctx.imageSmoothingEnabled = true;
  for (const R of B.index.regions) { const img = B.images.get(`${R.rx},${R.rz}`); if (!img?.complete || !img.naturalWidth) continue; ctx.globalAlpha = B.opacity * (R.stale ? .45 : 1); ctx.drawImage(img, R.rx * REGION_UNITS, R.rz * REGION_UNITS, img.naturalWidth, img.naturalHeight); }
  ctx.restore();
}
const LOOK = { road: ['#8A2BE2', 3], path: ['#8A2BE2', 2], track: ['#8A2BE2', 1.4] }, LETTER = { ford: 'F', bridge: 'B', stoneBridge: 'S' };
export function drawBakedLines(view, B) {   // over the drawn vectors: where the roads really run
  if (!B.index) return; const { ctx } = view;
  if (B.roads) for (const p of B.index.roads.paths) { const [color, w] = LOOK[p.cls || p.class] || LOOK.path; ctx.beginPath(); p.pts.forEach((q, i) => { const [x, y] = view.toScreen(q.x, q.z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.lineJoin = ctx.lineCap = 'round'; ctx.lineWidth = w + 2; ctx.strokeStyle = 'rgba(255, 255, 255, .7)'; ctx.stroke(); ctx.lineWidth = w; ctx.strokeStyle = color; ctx.stroke(); }
  if (B.crossings) for (const c of B.index.roads.crossings) { if (!Number.isFinite(c.cx)) continue; const [x, y] = view.toScreen(c.cx, c.cz); ctx.beginPath(); ctx.rect(x - 7, y - 7, 14, 14); ctx.fillStyle = '#8A2BE2'; ctx.fill(); ctx.strokeStyle = '#FFF'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.font = '700 11px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#FFF'; ctx.fillText(LETTER[c.type] || '?', x, y + 4); }
}
export function drawRegionPick(view, region) { if (!region) return; const { ctx } = view, [x, y] = view.toScreen(region[0] * REGION_UNITS, region[1] * REGION_UNITS), n = REGION_UNITS * view.s; ctx.fillStyle = 'rgba(138, 43, 226, .14)'; ctx.fillRect(x, y, n, n); ctx.strokeStyle = '#8A2BE2'; ctx.lineWidth = 2.5; ctx.strokeRect(x, y, n, n); }
