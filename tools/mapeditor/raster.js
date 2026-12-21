// Raster layers of the map editor: the pixel data (1024 × 736, 1 or 4 channels), how they are shown, and the paint tools
// (brush with add / subtract / set / smooth, flood fill, eyedropper) with stroke-level undo diffs (ARCHITECTURE-WORLD.md §3.5).
import { LAYER_W, LAYER_H, GROUND_CLASSES } from './format.js';

const W = LAYER_W, H = LAYER_H;

/* ---------- colour ramps (256-entry RGBA lookup tables) ---------- */
function hex(c) { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
function rampLut(stops, alphaOf = v => (v ? 255 : 0)) {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let v = 0; v < 256; v++) {
    const t = v / 255;
    let i = 0; while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
    const [t0, c0] = stops[i], [t1, c1] = stops[i + 1], k = Math.min(1, Math.max(0, (t - t0) / ((t1 - t0) || 1)));
    const a = hex(c0), b = hex(c1);
    for (let j = 0; j < 3; j++) lut[v * 4 + j] = a[j] + (b[j] - a[j]) * k;
    lut[v * 4 + 3] = alphaOf(v);
  }
  return lut;
}
const HYPSO = [[0, '#3F7A4A'], [0.2, '#7FA552'], [0.4, '#D8C46A'], [0.6, '#B07A3E'], [0.8, '#7A4E36'], [1, '#F4F1EA']];
export const RAMPS = {
  hypso: { label: 'Hypsometric', lut: rampLut(HYPSO) },
  bands: { label: 'Bands (every 16)', lut: (() => {
    const l = rampLut(HYPSO);
    for (let v = 1; v < 256; v++) if (v % 16 === 0) for (let j = 0; j < 3; j++) l[v * 4 + j] *= 0.45;
    return l;
  })() },
  grey: { label: 'Grey', lut: rampLut([[0, '#000000'], [1, '#FFFFFF']], () => 255) },
  relief: { label: 'Purple', lut: rampLut([[0, '#F4E8F8'], [0.5, '#A070B8'], [1, '#3A1450']]) },
  red: { label: 'Red', lut: rampLut([[0, '#F0A090'], [1, '#B0201A']], v => Math.min(255, v * 2)) },
  heat: { label: 'Heat', lut: rampLut([[0, '#20307A'], [0.33, '#2A9A8A'], [0.66, '#E8C84A'], [1, '#C02A1A']]) },
};
export const DEFAULT_RAMP = { elevation: 'hypso', relief: 'relief', clear: 'red', forest: 'forest', ground: 'palette' };
export const RAMP_CHOICES = {
  elevation: ['hypso', 'bands', 'grey', 'heat'], relief: ['relief', 'grey', 'heat'], clear: ['red', 'grey'],
  forest: ['forest'], ground: ['palette'],
};
const FOREST_COLORS = [hex('#3E7A26'), hex('#174634'), hex('#7C8A34'), hex('#C8D89A')];
const GROUND_RGB = GROUND_CLASSES.map(g => hex(g.color));

// cheap hash in [0, 1) for dithered class edges
function hash2(x, y) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

export class RasterLayer {
  constructor(def) {
    this.def = def; this.id = def.id; this.ch = def.channels;
    this.data = new Uint8Array(W * H * this.ch);
    this.visible = def.id === 'elevation' || def.id === 'forest';
    this.opacity = def.id === 'elevation' ? 0.45 : 0.6;
    this.ramp = DEFAULT_RAMP[def.id];
    this.modified = false;      // unsaved changes
    this.mtime = null;          // the file's modification time when loaded (conflict check)
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d');
    this.img = this.ctx.createImageData(W, H);
    this.redraw();
  }
  get isClass() { return this.def.kind === 'class'; }

  // recolour a rectangle of the display canvas (pixel bounds, exclusive end)
  redraw(x0 = 0, y0 = 0, x1 = W, y1 = H) {
    x0 = Math.max(0, x0 | 0); y0 = Math.max(0, y0 | 0); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return;
    const out = this.img.data, d = this.data, ch = this.ch;
    const lut = RAMPS[this.ramp]?.lut;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x, o = i * 4;
      if (this.id === 'forest') {
        let r = 0, g = 0, b = 0, s = 0, m = 0;
        for (let c = 0; c < 4; c++) { const v = d[i * 4 + c]; if (v) { r += FOREST_COLORS[c][0] * v; g += FOREST_COLORS[c][1] * v; b += FOREST_COLORS[c][2] * v; s += v; if (v > m) m = v; } }
        if (s) { out[o] = r / s; out[o + 1] = g / s; out[o + 2] = b / s; out[o + 3] = 60 + m * 0.76; } else out[o + 3] = 0;
      } else if (this.isClass) {
        const k = d[i], c = GROUND_RGB[k] || [255, 0, 255];
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = k ? 255 : 0;   // meadow (0) is the default: not drawn
      } else {
        const v = d[i * ch];
        out[o] = lut[v * 4]; out[o + 1] = lut[v * 4 + 1]; out[o + 2] = lut[v * 4 + 2]; out[o + 3] = lut[v * 4 + 3];
      }
    }
    this.ctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }

  // the values at a pixel: a number (grey / class) or [r, g, b, a] (forest)
  sample(px, py) {
    px = Math.floor(px); py = Math.floor(py);
    if (px < 0 || py < 0 || px >= W || py >= H) return null;
    const i = py * W + px;
    return this.ch === 1 ? this.data[i] : Array.from(this.data.subarray(i * 4, i * 4 + 4));
  }

  load(data) { this.data.set(data); this.redraw(); this.modified = false; }
  clear() { this.data.fill(0); this.redraw(); }
}

/* ---------- strokes and undo ---------- */
const strokeAlpha = new Float32Array(W * H);   // the stroke's coverage per pixel (max of the stamps), reset after each stroke

export class Stroke {
  constructor(layer) {
    this.layer = layer; this.base = layer.data.slice();
    this.x0 = W; this.y0 = H; this.x1 = 0; this.y1 = 0;
  }
  grow(x0, y0, x1, y1) { this.x0 = Math.min(this.x0, x0); this.y0 = Math.min(this.y0, y0); this.x1 = Math.max(this.x1, x1); this.y1 = Math.max(this.y1, y1); }

  // one brush dab at pixel (cx, cy). o: { mode: add|subtract|set|smooth, radius (px), hardness 0..1, strength 0..1,
  // value 0..255 (set), channel 0..3 or -1 = all (forest), cls (ground class) }
  stamp(cx, cy, o) {
    const L = this.layer, d = L.data, ch = L.ch, r = Math.max(0.5, o.radius);
    const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r));
    const x1 = Math.min(W, Math.ceil(cx + r + 1)), y1 = Math.min(H, Math.ceil(cy + r + 1));
    if (x1 <= x0 || y1 <= y0) return;
    this.grow(x0, y0, x1, y1);
    const hard = Math.min(0.999, o.hardness), chans = ch === 1 ? [0] : o.channel < 0 ? [0, 1, 2, 3] : [o.channel];
    const fall = dist => { const t = dist / r; if (t >= 1) return 0; if (t <= hard) return 1; const k = (t - hard) / (1 - hard); return 1 - k * k * (3 - 2 * k); };
    const smoothSrc = o.mode === 'smooth' ? copyRect(d, ch, x0 - 1, y0 - 1, x1 + 1, y1 + 1) : null;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const f = fall(Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
      if (!f) continue;
      const i = y * W + x, a = f * o.strength;
      if (L.isClass) {
        if (o.mode === 'smooth') { if (a > hash2(x, y) * 1.5) d[i] = majority(smoothSrc, x, y); continue; }
        if (a >= 0.999 || a > hash2(x, y)) d[i] = o.mode === 'subtract' ? 0 : o.cls;
        continue;
      }
      if (o.mode === 'smooth') {
        for (const c of chans) { const avg = boxAvg(smoothSrc, ch, c, x, y); d[i * ch + c] = Math.round(d[i * ch + c] + (avg - d[i * ch + c]) * a * 0.6); }
        continue;
      }
      if (a <= strokeAlpha[i]) continue;   // a stroke covers a pixel once: holding the mouse still does not pile up paint
      strokeAlpha[i] = a;
      for (const c of chans) {
        const b = this.base[i * ch + c];
        const v = o.mode === 'add' ? b + a * 255 : o.mode === 'subtract' ? b - a * 255 : b + (o.value - b) * a;
        d[i * ch + c] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
    L.redraw(x0, y0, x1, y1);
  }

  // finish: an undo entry with the changed rectangle before and after, or null when nothing changed
  end() {
    for (let y = this.y0; y < this.y1; y++) strokeAlpha.fill(0, y * W + this.x0, y * W + this.x1);
    if (this.x1 <= this.x0) return null;
    const L = this.layer, ch = L.ch;
    const before = extract(this.base, ch, this), after = extract(L.data, ch, this);
    let same = true; for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) { same = false; break; }
    if (same) return null;
    L.modified = true;
    return { type: 'raster', layer: L, x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1, before, after };
  }
}

function copyRect(d, ch, x0, y0, x1, y1) {
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  return { x0, y0, x1, y1, w: x1 - x0, data: extract(d, ch, { x0, y0, x1, y1 }) };
}
function boxAvg(src, ch, c, x, y) {
  let s = 0, n = 0;
  for (let yy = Math.max(src.y0, y - 1); yy <= Math.min(src.y1 - 1, y + 1); yy++)
    for (let xx = Math.max(src.x0, x - 1); xx <= Math.min(src.x1 - 1, x + 1); xx++) { s += src.data[((yy - src.y0) * src.w + xx - src.x0) * ch + c]; n++; }
  return s / n;
}
function majority(src, x, y) {
  const count = new Uint8Array(16); let best = 0, bv = 0;
  for (let yy = Math.max(src.y0, y - 1); yy <= Math.min(src.y1 - 1, y + 1); yy++)
    for (let xx = Math.max(src.x0, x - 1); xx <= Math.min(src.x1 - 1, x + 1); xx++) {
      const v = src.data[(yy - src.y0) * src.w + xx - src.x0] & 15;
      if (++count[v] > best) { best = count[v]; bv = v; }
    }
  return bv;
}
function extract(d, ch, r) {
  const w = (r.x1 - r.x0) * ch, out = new Uint8Array(w * (r.y1 - r.y0));
  for (let y = r.y0; y < r.y1; y++) out.set(d.subarray((y * W + r.x0) * ch, (y * W + r.x1) * ch), (y - r.y0) * w);
  return out;
}
export function applyRasterEntry(e, which) {
  const src = which === 'before' ? e.before : e.after, ch = e.layer.ch, w = (e.x1 - e.x0) * ch;
  for (let y = e.y0; y < e.y1; y++) e.layer.data.set(src.subarray((y - e.y0) * w, (y - e.y0 + 1) * w), (y * W + e.x0) * ch);
  e.layer.redraw(e.x0, e.y0, e.x1, e.y1);
  e.layer.modified = true;
}

// Flood fill from (px, py) over the 4-connected pixels whose value is within `tolerance` of the start value,
// on one channel (forest) or the class / grey value. Returns an undo entry or null.
export function floodFill(layer, px, py, { channel = 0, value, tolerance = 0 }) {
  px = Math.floor(px); py = Math.floor(py);
  if (px < 0 || py < 0 || px >= W || py >= H) return null;
  const ch = layer.ch, c = ch === 1 ? 0 : Math.max(0, channel), d = layer.data;
  const start = d[(py * W + px) * ch + c];
  if (start === value && tolerance === 0) return null;
  const stroke = new Stroke(layer), seen = new Uint8Array(W * H), stack = [px, py];
  const ok = i => !seen[i] && Math.abs(d[i * ch + c] - start) <= tolerance;
  while (stack.length) {
    const y = stack.pop(); let x = stack.pop();
    while (x > 0 && ok(y * W + x - 1)) x--;
    let up = false, down = false, xs = x;
    for (; x < W && ok(y * W + x); x++) {
      const i = y * W + x; seen[i] = 1; d[i * ch + c] = value;
      if (y > 0) { const u = ok(i - W); if (u && !up) stack.push(x, y - 1); up = u; }
      if (y < H - 1) { const dn = ok(i + W); if (dn && !down) stack.push(x, y + 1); down = dn; }
    }
    stroke.grow(xs, y, x, y + 1);
  }
  layer.redraw(stroke.x0, stroke.y0, stroke.x1, stroke.y1);
  return stroke.end();
}
