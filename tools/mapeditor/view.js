// The map editor's view: the camera (pan / zoom over the world) and drawing everything onto the canvas (Canvas 2D).
import { WORLD, SCREEN, MILES_PER_UNIT, siteRadius, isCamp, RIVER_DEFAULTS } from './format.js';
import { DIMS, pointDims, features, featurePoints, pointPos, geomOf } from './model.js';
import { centroid } from './geom.js';
import { drawBakedGround, drawBakedLines, drawRegionPick } from './bakePanel.js';

export class View {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    this.ox = 0; this.oz = 0; this.s = 0.5;      // world position of the top-left corner, CSS pixels per unit
    this.w = 1; this.h = 1; this.dpr = 1;
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1; this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr); this.canvas.height = Math.round(r.height * this.dpr);
  }
  toScreen(x, z) { return [(x - this.ox) * this.s, (z - this.oz) * this.s]; }
  toWorld(sx, sy) { return [sx / this.s + this.ox, sy / this.s + this.oz]; }
  zoomAt(sx, sy, f) {
    const [wx, wz] = this.toWorld(sx, sy);
    this.s = Math.min(32, Math.max(0.12, this.s * f));
    this.ox = wx - sx / this.s; this.oz = wz - sy / this.s;
  }
  fit(x0 = 0, z0 = 0, x1 = WORLD[0], z1 = WORLD[1]) {
    this.s = Math.min(this.w / (x1 - x0), this.h / (z1 - z0)) * 0.96;
    this.ox = (x0 + x1) / 2 - this.w / 2 / this.s; this.oz = (z0 + z1) / 2 - this.h / 2 / this.s;
  }
  centerOn(x, z, s = Math.max(this.s, 2)) { this.s = s; this.ox = x - this.w / 2 / s; this.oz = z - this.h / 2 / s; }
}

const KIND_STYLE = {
  lake: { fill: 'rgba(60, 127, 192, .38)', stroke: '#2A5F98' },
  island: { fill: 'rgba(118, 160, 80, .7)', stroke: '#4E7A2E' },
  spawnZone: { fill: 'rgba(176, 64, 42, .08)', stroke: '#B0402A', dash: [7, 4] },
  barrier: { fill: 'rgba(106, 30, 20, .12)', stroke: '#6A1E14', dash: [12, 4, 2, 4] },
};
const ROAD_WIDTH = { road: 4, path: 2.5, track: 1.8 };
const SEL = '#E8780A';

// st: everything the frame shows (see main.js `frameState`)
export function render(view, st) {
  const { ctx, s } = view;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = '#D9CCA8'; ctx.fillRect(0, 0, view.w, view.h);

  // world-space images: background, raster layers, preview
  ctx.save();
  ctx.translate(-view.ox * s, -view.oz * s); ctx.scale(s, s);
  ctx.fillStyle = '#EFE4C8'; ctx.fillRect(0, 0, WORLD[0], WORLD[1]);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (st.bg.img && st.bg.visible) { ctx.globalAlpha = st.bg.opacity; ctx.drawImage(st.bg.img, 0, 0, WORLD[0], WORLD[1]); }
  ctx.imageSmoothingEnabled = s < 3;   // zoomed in: show the 2-unit layer pixels as they are
  for (const L of st.rasters) if (L.visible) { ctx.globalAlpha = L.opacity; ctx.drawImage(L.canvas, 0, 0, WORLD[0], WORLD[1]); }
  if (st.preview.visible && st.preview.ready) { ctx.globalAlpha = st.preview.opacity; ctx.imageSmoothingEnabled = true; ctx.drawImage(st.preview.canvas, 0, 0, WORLD[0], WORLD[1]); }
  ctx.globalAlpha = 1; drawBakedGround(ctx, st.baked);
  ctx.restore();
  ctx.globalAlpha = 1;

  if (st.showGrid) drawGrid(view);
  drawFrame(view, 0, 0, WORLD[0], WORLD[1], 'rgba(90, 59, 34, .8)', [], 1.5);
  if (st.showRegion && st.project.region) {
    const [x0, z0, x1, z1] = st.project.region;
    drawFrame(view, x0, z0, x1, z1, '#B02A1A', [10, 5], 2);
    const [sx, sy] = view.toScreen(x0, z0);
    text(ctx, 'first region', sx + 4, sy - 5, '600 12px system-ui', '#B02A1A');
  }

  const sel = st.selection;
  for (const f of features(st.vectors, st.kindVisible)) drawFeature(view, st, f, sel && sel.obj === f.obj ? sel : null);
  drawBakedLines(view, st.baked); drawRegionPick(view, st.pickRegion);
  if (sel) drawSelection(view, st, sel);

  for (const is of st.issues) drawIssue(view, is, is === st.focusIssue);
  if (st.drawing) drawInProgress(view, st.drawing);
  if (st.brush) {
    const [sx, sy] = view.toScreen(st.brush.x, st.brush.z), r = st.brush.r * s;
    ctx.lineWidth = 1.5; ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,.9)'; circle(ctx, sx, sy, r); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,30,20,.9)'; circle(ctx, sx, sy, r + 1.5); ctx.stroke();
    if (st.brush.hardness < 0.98) { ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,.7)'; circle(ctx, sx, sy, r * st.brush.hardness); ctx.stroke(); ctx.setLineDash([]); }
  }
  drawScaleBar(view);
}

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.5, r), 0, Math.PI * 2); }
function text(ctx, t, x, y, font, color, align = 'left', halo = true) {
  ctx.font = font; ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
  if (halo) { ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(250, 246, 236, .85)'; ctx.lineJoin = 'round'; ctx.strokeText(t, x, y); }
  ctx.fillStyle = color; ctx.fillText(t, x, y);
}
function drawFrame(view, x0, z0, x1, z1, color, dash, width) {
  const { ctx } = view, [a, b] = view.toScreen(x0, z0), [c, d] = view.toScreen(x1, z1);
  ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.strokeRect(a, b, c - a, d - b); ctx.setLineDash([]);
}

function drawGrid(view) {
  const { ctx, s } = view, px = SCREEN * s;
  if (px < 6) return;
  const [x0, z0] = view.toWorld(0, 0), [x1, z1] = view.toWorld(view.w, view.h);
  const i0 = Math.max(0, Math.floor(x0 / SCREEN)), i1 = Math.min(WORLD[0] / SCREEN, Math.ceil(x1 / SCREEN));
  const j0 = Math.max(0, Math.floor(z0 / SCREEN)), j1 = Math.min(WORLD[1] / SCREEN, Math.ceil(z1 / SCREEN));
  const [, top] = view.toScreen(0, 0), [, bottom] = view.toScreen(0, WORLD[1]), [left] = view.toScreen(0, 0), [right] = view.toScreen(WORLD[0], 0);
  ctx.lineWidth = 1;
  for (let i = i0; i <= i1; i++) {
    const [x] = view.toScreen(i * SCREEN, 0);
    ctx.strokeStyle = i % 4 === 0 ? 'rgba(90, 59, 34, .45)' : 'rgba(90, 59, 34, .18)';
    ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, Math.max(0, top)); ctx.lineTo(Math.round(x) + 0.5, Math.min(view.h, bottom)); ctx.stroke();
  }
  for (let j = j0; j <= j1; j++) {
    const [, y] = view.toScreen(0, j * SCREEN);
    ctx.strokeStyle = j % 4 === 0 ? 'rgba(90, 59, 34, .45)' : 'rgba(90, 59, 34, .18)';
    ctx.beginPath(); ctx.moveTo(Math.max(0, left), Math.round(y) + 0.5); ctx.lineTo(Math.min(view.w, right), Math.round(y) + 0.5); ctx.stroke();
  }
  // screen numbers along the top and left edge of the view
  const step = px >= 28 ? 1 : px >= 14 ? 2 : 4;
  for (let i = i0; i < i1; i++) if (i % step === 0) { const [x] = view.toScreen((i + 0.5) * SCREEN, 0); text(ctx, String(i), x, 13, '11px system-ui', '#5A3B22', 'center'); }
  for (let j = j0; j < j1; j++) if (j % step === 0) { const [, y] = view.toScreen(0, (j + 0.5) * SCREEN); text(ctx, String(j), 4, y + 4, '11px system-ui', '#5A3B22'); }
}

function drawScaleBar(view) {
  const { ctx, s } = view;
  const nice = [5, 10, 20, 50, 100, 200, 500, 1000];
  const units = nice.find(u => u * s >= 70) ?? 1000, len = units * s, x = 14, y = view.h - 18;
  ctx.fillStyle = 'rgba(250, 246, 236, .85)'; ctx.fillRect(x - 6, y - 20, len + 12, 28);
  ctx.strokeStyle = '#3E2C1E'; ctx.lineWidth = 2; ctx.beginPath();
  ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + len, y); ctx.lineTo(x + len, y - 5); ctx.stroke();
  text(ctx, `${units} u · ${(units * MILES_PER_UNIT).toFixed(units < 20 ? 1 : 0)} mi`, x + len / 2, y - 7, '11px system-ui', '#3E2C1E', 'center', false);
}

function pathOf(view, pts, closed) {
  const { ctx } = view; ctx.beginPath();
  pts.forEach((p, i) => { const [x, y] = view.toScreen(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  if (closed) ctx.closePath();
}

function drawFeature(view, st, { kind, obj }, sel) {
  const { ctx, s } = view, g = geomOf(kind), names = st.showNames;
  ctx.setLineDash([]);
  if (g === 'polygon') {
    const pts = featurePoints(kind, obj, st.vectors); if (pts.length < 2) return;
    const k = KIND_STYLE[kind];
    pathOf(view, pts, true);
    ctx.fillStyle = k.fill; ctx.fill();
    ctx.setLineDash(k.dash || []); ctx.lineWidth = sel ? 2.5 : 1.5; ctx.strokeStyle = sel ? SEL : k.stroke; ctx.stroke(); ctx.setLineDash([]);
    if (names && pts.length > 2) {
      const [cx, cz] = centroid(pts), [x, y] = view.toScreen(cx, cz);
      const t = obj.name || (kind === 'lake' || kind === 'island' ? '' : obj.id);
      if (t) text(ctx, t, x, y, kind === 'lake' ? 'italic 13px Georgia' : '12px system-ui', k.stroke, 'center');
    }
    return;
  }
  if (g === 'line') {
    const pts = featurePoints(kind, obj, st.vectors); if (!pts.length) return;
    if (kind === 'river') {
      const major = obj.class === 'major', def = RIVER_DEFAULTS[obj.class || 'stream'];
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(47, 111, 176, .42)';
      for (let i = 0; i + 1 < pts.length; i++) {
        const w = ((pts[i][2] ?? def.width) + (pts[i + 1][2] ?? def.width)) / 2;
        ctx.lineWidth = Math.max(2, w * s); pathOf(view, [pts[i], pts[i + 1]]); ctx.stroke();
      }
      pathOf(view, pts); ctx.lineWidth = major ? 2 : 1.3; ctx.strokeStyle = sel ? SEL : '#1F5A9A'; ctx.stroke();
      flowArrows(view, pts, sel ? SEL : '#1F5A9A');
      if (obj.gorge) { const g2 = pts.slice(obj.gorge.from, obj.gorge.to + 1); pathOf(view, g2); ctx.setLineDash([3, 4]); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(80, 60, 50, .7)'; ctx.stroke(); ctx.setLineDash([]); }
      if (names && obj.name) { const m = pts[Math.floor(pts.length / 2)], [x, y] = view.toScreen(m[0], m[1]); text(ctx, obj.name, x + 6, y - 6, 'italic 600 12px Georgia', '#B02A1A'); }
    } else if (kind === 'ridge') {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = obj.profile === 'plateau' ? 'rgba(150, 110, 60, .32)' : 'rgba(122, 74, 34, .28)';
      for (let i = 0; i + 1 < pts.length; i++) {
        const w = ((pts[i][3] ?? 24) + (pts[i + 1][3] ?? 24)) / 2;
        ctx.lineWidth = Math.max(3, w * s); pathOf(view, [pts[i], pts[i + 1]]); ctx.stroke();
      }
      pathOf(view, pts); ctx.lineWidth = 2; ctx.strokeStyle = sel ? SEL : '#7A4A22'; ctx.stroke();
      ridgeTicks(view, pts, sel ? SEL : '#7A4A22');
      if (names) { const m = pts[Math.floor(pts.length / 2)], [x, y] = view.toScreen(m[0], m[1]); text(ctx, obj.name || obj.id, x + 6, y + 14, '11px system-ui', '#7A4A22'); }
    } else if (kind === 'navCheck') {   // a dashed line between the two ends: = must connect, ≠ separate
      const color = sel ? SEL : obj.type === 'separate' ? '#9A2E1E' : '#2E6E5A', [ax, ay] = view.toScreen(...pts[0]), [bx, by] = view.toScreen(...pts[1]); if (!Number.isFinite(ax + bx)) return;
      pathOf(view, pts); ctx.setLineDash([2, 6]); ctx.lineCap = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = color; ctx.stroke(); ctx.setLineDash([]);
      const mx = (ax + bx) / 2, my = (ay + by) / 2; circle(ctx, mx, my, 8); ctx.fillStyle = '#FAF6EC'; ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke(); text(ctx, obj.type === 'separate' ? '≠' : '=', mx, my + 5, '700 14px system-ui', color, 'center', false);
    } else {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (kind === 'mainRoad') { pathOf(view, pts); ctx.lineWidth = Math.max(3, 4 * s) + 5; ctx.strokeStyle = 'rgba(110, 58, 18, .45)'; ctx.stroke(); }
      pathOf(view, pts); ctx.lineWidth = Math.max(3, (ROAD_WIDTH[obj.class] ?? 3) * s) + 2; ctx.strokeStyle = 'rgba(250, 240, 210, .7)'; ctx.stroke();
      ctx.setLineDash(obj.class === 'road' ? [] : [8, 5]); ctx.lineWidth = Math.max(1.5, (ROAD_WIDTH[obj.class] ?? 3) * s);
      ctx.strokeStyle = sel ? SEL : '#9A6A2A'; ctx.stroke(); ctx.setLineDash([]);
    }
    return;
  }
  // points
  const [px, pz] = pointPos(kind, obj, st.vectors), [x, y] = view.toScreen(px, pz);
  ctx.lineWidth = 1.5;
  if (kind === 'site') {
    const r = siteRadius(obj) * s;
    if (r > 6) { circle(ctx, x, y, r); ctx.fillStyle = 'rgba(250, 240, 210, .25)'; ctx.fill(); ctx.setLineDash([4, 4]); ctx.strokeStyle = sel ? SEL : 'rgba(58, 42, 26, .6)'; ctx.stroke(); ctx.setLineDash([]); }
    if (obj.prefab === 'town') { circle(ctx, x, y, 6); ctx.fillStyle = sel ? SEL : '#1E140C'; ctx.fill(); }
    else if (obj.prefab === 'rocktown') { ctx.fillStyle = sel ? SEL : '#C08A4A'; ctx.fillRect(x - 5, y - 5, 10, 10); ctx.strokeStyle = '#5A3B22'; ctx.strokeRect(x - 5, y - 5, 10, 10); }
    else if (isCamp(obj)) {   // the work camps: a tent for the woodcutters, a black mound with a wisp of smoke for the charcoal burners
      ctx.beginPath(); if (obj.prefab === 'lumbercamp') { ctx.moveTo(x - 7, y + 5); ctx.lineTo(x, y - 7); ctx.lineTo(x + 7, y + 5); } else ctx.arc(x, y + 4, 7, Math.PI, 0);
      ctx.closePath(); ctx.fillStyle = sel ? SEL : obj.prefab === 'lumbercamp' ? '#8A6440' : '#2B2118'; ctx.fill(); ctx.strokeStyle = '#FAF6EC'; ctx.stroke();
      if (obj.prefab === 'charcoal') { ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.quadraticCurveTo(x + 4, y - 7, x + 1, y - 10); ctx.strokeStyle = '#6E6A64'; ctx.stroke(); }
    } else { circle(ctx, x, y, obj.params?.size === 'large' ? 6 : 4.5); ctx.fillStyle = '#FAF6EC'; ctx.fill(); ctx.strokeStyle = sel ? SEL : '#1E140C'; ctx.lineWidth = 2; ctx.stroke(); }
    if (obj.params?.court) { ctx.fillStyle = '#B02A1A'; ctx.fillRect(x + 6, y - 10, 5, 5); }
    if (names) text(ctx, obj.name || `(${obj.id})`, x + 9, y - 6, `${obj.prefab === 'town' || obj.params?.size === 'large' ? 600 : 400} 12px system-ui`, '#2A1C10');
  } else if (kind === 'peak') {
    ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 6, y + 4); ctx.lineTo(x - 6, y + 4); ctx.closePath();
    ctx.fillStyle = sel ? SEL : '#5A3B22'; ctx.fill();
    if (names) text(ctx, `${obj.name || 'peak'} ${obj.height ?? ''}`, x + 8, y + 4, 'italic 12px Georgia', '#5A3B22');
  } else if (kind === 'label') {
    const font = { region: 'italic 600 18px Georgia', mountains: 'italic 600 15px Georgia', forest: 'italic 14px Georgia', river: 'italic 13px Georgia', lake: 'italic 14px Georgia', place: '12px system-ui' }[obj.kind] || '14px Georgia';
    const col = { forest: '#2E5A22', river: '#1F5A9A', lake: '#1F5A9A', mountains: '#5A3B22' }[obj.kind] || '#4A3520';
    text(ctx, obj.text || '?', x, y, font, sel ? SEL : col, 'center');
    circle(ctx, x, y + 4, 2); ctx.fillStyle = sel ? SEL : 'rgba(74, 53, 32, .5)'; ctx.fill();
  } else if (kind === 'crossing') {
    circle(ctx, x, y, 7); ctx.fillStyle = '#FAF6EC'; ctx.fill(); ctx.strokeStyle = sel ? SEL : '#2A5A8A'; ctx.stroke();
    text(ctx, { ford: 'F', bridge: 'B', stoneBridge: 'S', none: '×' }[obj.type] || '?', x, y + 4, '600 11px system-ui', '#2A5A8A', 'center', false);
  } else if (kind === 'spawner') {
    ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath();
    ctx.fillStyle = sel ? SEL : '#C0302A'; ctx.fill();
    if (names) text(ctx, `${obj.type} ×${obj.count ?? 1}`, x + 8, y + 4, '11px system-ui', '#8A2414');
  }
}

function flowArrows(view, pts, color) {
  const { ctx } = view; let acc = 40;
  ctx.fillStyle = color;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = view.toScreen(pts[i][0], pts[i][1]), [bx, by] = view.toScreen(pts[i + 1][0], pts[i + 1][1]);
    const len = Math.hypot(bx - ax, by - ay); if (!len) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    for (let t = 90 - acc; t < len; t += 90) {
      const x = ax + ux * t, y = ay + uy * t;
      ctx.beginPath(); ctx.moveTo(x + ux * 6, y + uy * 6); ctx.lineTo(x - ux * 4 - uy * 5, y - uy * 4 + ux * 5); ctx.lineTo(x - ux * 4 + uy * 5, y - uy * 4 - ux * 5); ctx.closePath(); ctx.fill();
    }
    acc = (acc + len) % 90;
  }
}
function ridgeTicks(view, pts, color) {
  const { ctx } = view; ctx.strokeStyle = color; ctx.lineWidth = 1.2;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = view.toScreen(pts[i][0], pts[i][1]), [bx, by] = view.toScreen(pts[i + 1][0], pts[i + 1][1]);
    const len = Math.hypot(bx - ax, by - ay); if (!len) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    ctx.beginPath();
    for (let t = 6; t < len; t += 12) { const x = ax + ux * t, y = ay + uy * t; ctx.moveTo(x - uy * 5, y + ux * 5); ctx.lineTo(x + uy * 5, y - ux * 5); }
    ctx.stroke();
  }
}

// vertices, the selected vertex and its width handle
function drawSelection(view, st, sel) {
  const { ctx } = view, g = geomOf(sel.kind);
  if (g === 'point') return;
  const pts = featurePoints(sel.kind, sel.obj, st.vectors);
  pts.forEach((p, i) => {
    const [x, y] = view.toScreen(p[0], p[1]), on = i === sel.vertex;
    ctx.fillStyle = on ? SEL : '#FAF6EC'; ctx.strokeStyle = on ? '#5A2A00' : SEL; ctx.lineWidth = 1.5;
    const r = on ? 5 : (i === 0 || i === pts.length - 1) && g === 'line' ? 4.5 : 3.5;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
  });
  if (g === 'line' && pts.length) {   // start / end marks
    const [x, y] = view.toScreen(pts[0][0], pts[0][1]);
    text(ctx, sel.kind === 'river' ? 'source' : 'start', x + 8, y - 8, '600 11px system-ui', SEL);
  }
  const h = widthHandle(sel, 16 / view.s);
  if (h) {
    const [vx, vy] = view.toScreen(h.vx, h.vz), [hx, hy] = view.toScreen(h.x, h.z);
    ctx.strokeStyle = SEL; ctx.lineWidth = 1.2; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(hx, hy); ctx.stroke(); ctx.setLineDash([]);
    circle(ctx, hx, hy, 5); ctx.fillStyle = '#FFF'; ctx.fill(); ctx.stroke();
  }
  if (DIMS[sel.kind]) dimLabels(view, sel.kind, pts, sel.obj.class, sel.vertex);
}

// W / H next to the points of a river or a ridge. Where they would cover each other only some are drawn (the selected point's always): zoom in for the rest.
function dimLabels(view, kind, pts, cls, selected = null) {
  const { ctx } = view, taken = [], [a, b] = DIMS[kind], H = 13;
  const order = pts.map((_, i) => i); if (selected != null) order.unshift(...order.splice(selected, 1));
  for (const i of order) {
    const [x, y] = view.toScreen(pts[i][0], pts[i][1]); if (x < -80 || y < -20 || x > view.w + 20 || y > view.h + 20) continue;
    const v = pointDims(kind, pts[i], cls), t = `${a.short} ${v[0]} · ${b.short} ${v[1]}`, on = i === selected;
    ctx.font = `${on ? 700 : 400} 11px system-ui`;
    const w = ctx.measureText(t).width, x0 = x + 8 + w > view.w ? x - 8 - w : x + 8, box = [x0, y + 6, x0 + w, y + 6 + H];
    if (taken.some(q => box[0] < q[2] + 4 && box[2] + 4 > q[0] && box[1] < q[3] && box[3] > q[1])) continue;
    taken.push(box); text(ctx, t, x0, y + 16, ctx.font, on ? '#B04A00' : '#5A2A00');
  }
}

// the width handle of the selected river / ridge vertex: perpendicular to the line, at half the width, but at least minOff
// units from the vertex (so it never covers the vertex on a narrow stream; dragging it changes the width relatively)
export function widthHandle(sel, minOff = 0) {
  if (!sel || sel.vertex == null || (sel.kind !== 'river' && sel.kind !== 'ridge')) return null;
  const pts = featurePoints(sel.kind, sel.obj), i = sel.vertex, p = pts[i]; if (!p) return null;
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const wi = sel.kind === 'river' ? 2 : 3, width = p[wi] ?? (sel.kind === 'river' ? 3 : 24);
  const off = Math.max(width / 2, minOff);
  return { vx: p[0], vz: p[1], x: p[0] - dz * off, z: p[1] + dx * off, width, nx: -dz, nz: dx, index: wi };
}

function drawIssue(view, is, focus) {
  const { ctx } = view;
  if (!is.at) return;
  const color = is.level === 'error' ? '#B8202A' : is.level === 'warning' ? '#C07A12' : '#2A6AA8';
  if (is.arrow) {
    const [ax, ay] = view.toScreen(is.arrow[0][0], is.arrow[0][1]), [bx, by] = view.toScreen(is.arrow[1][0], is.arrow[1][1]);
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    const l = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / l, uy = (by - ay) / l;
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(bx + ux * 4, by + uy * 4); ctx.lineTo(bx - ux * 8 - uy * 6, by - uy * 8 + ux * 6); ctx.lineTo(bx - ux * 8 + uy * 6, by - uy * 8 - ux * 6); ctx.closePath(); ctx.fill();
  }
  const [x, y] = view.toScreen(is.at[0], is.at[1]);
  circle(ctx, x, y, focus ? 11 : is.level === 'info' ? 5 : 8);
  ctx.fillStyle = color; ctx.globalAlpha = focus ? 0.95 : 0.8; ctx.fill(); ctx.globalAlpha = 1;
  if (is.level !== 'info' || focus) text(ctx, is.level === 'info' ? 'i' : '!', x, y + 4, '700 11px system-ui', '#FFF', 'center', false);
}

function drawInProgress(view, d) {
  const { ctx } = view, pts = d.cursor ? [...d.pts, d.cursor] : d.pts;
  if (!pts.length) return;
  const closed = geomOf(d.kind) === 'polygon';
  pathOf(view, pts, closed && pts.length > 2);
  if (closed && pts.length > 2) { ctx.fillStyle = 'rgba(232, 120, 10, .12)'; ctx.fill(); }
  ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = SEL; ctx.stroke(); ctx.setLineDash([]);
  for (const p of d.pts) { const [x, y] = view.toScreen(p[0], p[1]); ctx.fillStyle = SEL; ctx.fillRect(x - 3, y - 3, 6, 6); }
  if (DIMS[d.kind]) dimLabels(view, d.kind, d.pts, d.cls);
}

