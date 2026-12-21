// Live preview of the terrain the baker will make: a guide height field from elevation + relief + ridges + peaks + lakes,
// an approximation of the baker's formula (ARCHITECTURE-WORLD.md §2.2 pass 1), and its hillshade for the editor.
// The river check (checks.js) reads heights from the same field.
import { LAYER_W as W, LAYER_H as H, PX_PER_UNIT, MIN_HEIGHT, MAX_HEIGHT } from './format.js';
import { pointInPolygon } from './geom.js';

const UNIT = 1 / PX_PER_UNIT;      // world units per layer pixel (2)

function boxBlur(src, dst, r, horizontal) {
  const n = horizontal ? W : H, m = horizontal ? H : W, inv = 1 / (2 * r + 1);
  for (let j = 0; j < m; j++) {
    const at = i => (horizontal ? j * W + Math.min(n - 1, Math.max(0, i)) : Math.min(n - 1, Math.max(0, i)) * W + j);
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[at(i)];
    for (let i = 0; i < n; i++) {
      dst[horizontal ? j * W + i : i * W + j] = s * inv;
      s += src[at(i + r + 1)] - src[at(i - r)];
    }
  }
}
// three box passes ≈ a Gaussian of σ ≈ 6 px = 12 units (the baker's guide blur)
function gaussian(a) {
  const t = new Float32Array(a.length);
  for (let k = 0; k < 3; k++) { boxBlur(a, t, 5, true); boxBlur(t, a, 5, false); }
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const h = (a, b) => { let n = Math.imul(a, 374761393) + Math.imul(b, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
const smooth = t => (t <= 0 ? 1 : t >= 1 ? 0 : 1 - t * t * (3 - 2 * t));

// rasters: { elevation, relief } RasterLayers; v: vectors. Returns { height: Float32Array(W*H), water: Uint8Array(W*H) }.
export function computeField(rasters, v) {
  const e = rasters.elevation.data, rel = rasters.relief.data;
  const h = new Float32Array(W * H);
  for (let i = 0; i < h.length; i++) h[i] = MIN_HEIGHT + (e[i] / 255) * (MAX_HEIGHT - MIN_HEIGHT);
  gaussian(h);
  // relief: fBm whose amplitude follows the layer (up to ±4 units on rugged ground)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, r = rel[i] / 255;
    if (!r) continue;
    const n = vnoise(x / 10, y / 10) * 0.6 + vnoise(x / 4, y / 4) * 0.3 * r + vnoise(x / 2, y / 2) * 0.1 * r;
    h[i] += (n - 0.5) * 8 * r;
  }
  // ridges: a crest along the polyline, height and width per point; plateau = flat top with steep edges
  for (const r of v.ridges || []) {
    const pts = r.points || [];
    for (let s = 0; s + 1 < pts.length; s++) {
      const [ax, az, ah = 30, aw = 24] = pts[s], [bx, bz, bh = 30, bw = 24] = pts[s + 1];
      const pad = Math.max(aw, bw) / 2 + 2;
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - pad) / UNIT)), x1 = Math.min(W, Math.ceil((Math.max(ax, bx) + pad) / UNIT));
      const y0 = Math.max(0, Math.floor((Math.min(az, bz) - pad) / UNIT)), y1 = Math.min(H, Math.ceil((Math.max(az, bz) + pad) / UNIT));
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const wx = (x + 0.5) * UNIT, wz = (y + 0.5) * UNIT;
        const t = Math.max(0, Math.min(1, ((wx - ax) * dx + (wz - az) * dz) / len2));
        const d = Math.hypot(wx - ax - dx * t, wz - az - dz * t);
        const top = ah + (bh - ah) * t, half = (aw + (bw - aw) * t) / 2;
        const k = r.profile === 'plateau' ? smooth((d / half - 0.6) / 0.4) : smooth(d / half) * (1 - 0.15 * (d / half));
        const i = y * W + x, base = h[i];
        const z = base + (top - base) * k;
        if (z > h[i]) h[i] = z;
      }
    }
  }
  // peaks: a rounded cone to the peak's height
  for (const p of v.peaks || []) {
    if (!(p.height > 0)) continue;
    const rad = 16 + p.height * 0.9, x0 = Math.max(0, Math.floor((p.x - rad) / UNIT)), x1 = Math.min(W, Math.ceil((p.x + rad) / UNIT));
    const y0 = Math.max(0, Math.floor((p.z - rad) / UNIT)), y1 = Math.min(H, Math.ceil((p.z + rad) / UNIT));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * W + x, d = Math.hypot((x + 0.5) * UNIT - p.x, (y + 0.5) * UNIT - p.z);
      const z = h[i] + (p.height - h[i]) * smooth(d / rad);
      if (z > h[i]) h[i] = z;
    }
  }
  // lakes: flat at their level (islands rise to their height)
  const water = new Uint8Array(W * H);
  for (const l of v.lakes || []) {
    const poly = l.polygon || []; if (poly.length < 3) continue;
    const [x0, y0, x1, y1] = bboxPx(poly);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const wx = (x + 0.5) * UNIT, wz = (y + 0.5) * UNIT;
      if (!pointInPolygon(wx, wz, poly)) continue;
      const isl = (l.islands || []).find(s => s.polygon?.length > 2 && pointInPolygon(wx, wz, s.polygon));
      const i = y * W + x;
      if (isl) { h[i] = Math.max(l.level ?? 2, isl.height ?? 6); continue; }
      h[i] = (l.level ?? 2) - 1.5; water[i] = 1;
    }
  }
  return { height: h, water };
}
function bboxPx(poly) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, z] of poly) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); }
  return [Math.max(0, Math.floor(a / UNIT)), Math.max(0, Math.floor(b / UNIT)), Math.min(W, Math.ceil(c / UNIT)), Math.min(H, Math.ceil(d / UNIT))];
}

// bilinear height at a world position
export function fieldHeightAt(field, wx, wz) {
  const fx = Math.min(W - 1.001, Math.max(0, wx / UNIT - 0.5)), fy = Math.min(H - 1.001, Math.max(0, wz / UNIT - 0.5));
  const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y, h = field.height, i = y * W + x;
  return (h[i] * (1 - tx) + h[i + 1] * tx) * (1 - ty) + (h[i + W] * (1 - tx) + h[i + W + 1] * tx) * ty;
}

// Hillshade into a W × H canvas: shade (light from the north-west, as on the game's map) as dark / light overlay, water blue.
export function paintHillshade(field, canvas) {
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(W, H), o = img.data, h = field.height;
  const lx = -0.55, lz = -0.55, ly = 0.63;   // light direction (normalised enough)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, k = i * 4;
    if (field.water[i]) { o[k] = 70; o[k + 1] = 130; o[k + 2] = 190; o[k + 3] = 150; continue; }
    const gx = (h[y * W + Math.min(W - 1, x + 1)] - h[y * W + Math.max(0, x - 1)]) / (2 * UNIT);
    const gz = (h[Math.min(H - 1, y + 1) * W + x] - h[Math.max(0, y - 1) * W + x]) / (2 * UNIT);
    const nl = Math.hypot(gx, 1, gz), s = (-gx * lx + ly - gz * lz) / nl;   // normal (−gx, 1, −gz)
    const t = Math.max(-1, Math.min(1, (s - 0.63) * 4));
    if (t < 0) { o[k] = 40; o[k + 1] = 30; o[k + 2] = 20; o[k + 3] = -t * 220; }
    else { o[k] = 255; o[k + 1] = 250; o[k + 2] = 235; o[k + 3] = t * 150; }
  }
  ctx.putImageData(img, 0, 0);
}
