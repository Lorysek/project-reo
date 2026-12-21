// Pure 2-D geometry for world generation: smoothed polylines (rivers, roads), nearest points, polygons (lakes, islands, zones).
import { clamp, lerp } from '../utils/math.js';

/* ---------- polylines ---------- */
// A centripetal Catmull-Rom curve through the points, resampled every `step` units along its length (like three.js
// CatmullRomCurve3 'centripetal' + getSpacedPoints). Points are { x, z, ...numbers }: the other numeric fields (a river's
// width and depth) are interpolated linearly between the control points; `u` is the fractional control-point index.
export function smoothLine(pts, step) {
  const n = pts.length;
  if (n < 2) return pts.map((p, i) => ({ ...p, u: i }));
  const P = i => i < 0 ? { x: 2 * pts[0].x - pts[1].x, z: 2 * pts[0].z - pts[1].z } : i >= n ? { x: 2 * pts[n - 1].x - pts[n - 2].x, z: 2 * pts[n - 1].z - pts[n - 2].z } : pts[i];
  const point = t => {   // t ∈ [0, n − 1]
    const i = Math.min(n - 2, Math.floor(t)), w = t - i, p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    let d01 = Math.pow((p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2, .25), d12 = Math.pow((p2.x - p1.x) ** 2 + (p2.z - p1.z) ** 2, .25), d23 = Math.pow((p3.x - p2.x) ** 2 + (p3.z - p2.z) ** 2, .25);
    if (d12 < 1e-4) d12 = 1; if (d01 < 1e-4) d01 = d12; if (d23 < 1e-4) d23 = d12;
    const c = k => { const a0 = p0[k], a1 = p1[k], a2 = p2[k], a3 = p3[k];
      let t1 = (a1 - a0) / d01 - (a2 - a0) / (d01 + d12) + (a2 - a1) / d12, t2 = (a2 - a1) / d12 - (a3 - a1) / (d12 + d23) + (a3 - a2) / d23; t1 *= d12; t2 *= d12;
      const c2 = -3 * a1 + 3 * a2 - 2 * t1 - t2, c3 = 2 * a1 - 2 * a2 + t1 + t2; return a1 + t1 * w + c2 * w * w + c3 * w * w * w; };
    return { x: c('x'), z: c('z') };
  };
  const D = 24 * (n - 1), ts = [], len = [0];   // arc length table
  let prev = point(0); ts.push(0);
  for (let d = 1; d <= D; d++) { const t = d / D * (n - 1), q = point(t); len.push(len[d - 1] + Math.hypot(q.x - prev.x, q.z - prev.z)); ts.push(t); prev = q; }
  const total = len[D], m = Math.max(2, Math.ceil(total / step)), keys = Object.keys(pts[0]).filter(k => k !== 'x' && k !== 'z' && typeof pts[0][k] === 'number');
  const out = [];
  for (let s = 0, d = 0; s <= m; s++) {
    const target = total * s / m; while (d < D - 1 && len[d + 1] < target) d++;
    const f = len[d + 1] > len[d] ? (target - len[d]) / (len[d + 1] - len[d]) : 0, t = lerp(ts[d], ts[d + 1], clamp(f, 0, 1)), q = point(t);
    const i = Math.min(n - 2, Math.floor(t)), w = t - i;
    for (const k of keys) q[k] = lerp(pts[i][k], pts[i + 1][k], w);
    q.u = t; out.push(q);
  }
  return out;
}
// Nearest point of a polyline: { x, z, tx, tz (unit tangent), d, seg, t }.
export function nearestOnLine(line, x, z) {
  let best = 1e18, bx = 0, bz = 0, tx = 1, tz = 0, bs = 0, bt = 0;
  for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1], sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9;
    const t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), px = a.x + sx * t, pz = a.z + sz * t, d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; bx = px; bz = pz; const l = Math.sqrt(l2); tx = sx / l; tz = sz / l; bs = i; bt = t; } }
  return { x: bx, z: bz, tx, tz, d: Math.sqrt(best), seg: bs, t: bt };
}
export const lineLength = line => { let s = 0; for (let i = 1; i < line.length; i++) s += Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z); return s; };
// Intersections of polyline A with polyline B: [{ x, z, ia, ta, ib, tb }].
export function lineCrossings(A, B) {
  const out = [];
  for (let i = 0; i < A.length - 1; i++) { const a = A[i], b = A[i + 1];
    for (let j = 0; j < B.length - 1; j++) { const c = B[j], d = B[j + 1], den = (b.x - a.x) * (d.z - c.z) - (b.z - a.z) * (d.x - c.x); if (Math.abs(den) < 1e-12) continue;
      const ta = ((c.x - a.x) * (d.z - c.z) - (c.z - a.z) * (d.x - c.x)) / den, tb = ((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / den;
      if (ta >= 0 && ta < 1 && tb >= 0 && tb < 1) out.push({ x: a.x + (b.x - a.x) * ta, z: a.z + (b.z - a.z) * ta, ia: i, ta, ib: j, tb }); } }
  return out;
}

/* ---------- polygons (closed; any winding) ---------- */
// Precomputed: vertices, bounding box, cumulative arc length, winding sign (+1 counter-clockwise in x/z).
export function polygon(pts) {
  const n = pts.length, arc = [0]; let area = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a.x * b.z - b.x * a.z; arc.push(arc[i] + Math.hypot(b.x - a.x, b.z - a.z));
    x0 = Math.min(x0, a.x); x1 = Math.max(x1, a.x); z0 = Math.min(z0, a.z); z1 = Math.max(z1, a.z); }
  let cx = 0, cz = 0; for (const p of pts) { cx += p.x; cz += p.z; }
  return { pts, n, arc, length: arc[n], wind: area >= 0 ? 1 : -1, box: { x0, x1, z0, z1 }, cx: cx / n, cz: cz / n };
}
export function insidePolygon(P, x, z) {
  if (x < P.box.x0 || x > P.box.x1 || z < P.box.z0 || z > P.box.z1) return false;
  let c = false; const p = P.pts;
  for (let i = 0, j = P.n - 1; i < P.n; j = i++) if ((p[i].z > z) !== (p[j].z > z) && x < (p[j].x - p[i].x) * (z - p[i].z) / (p[j].z - p[i].z) + p[i].x) c = !c;
  return c;
}
// Nearest boundary point: { d (unsigned), s (arc length of the point), x, z, i (segment) }.
export function polygonNearest(P, x, z) {
  let best = 1e18, bs = 0, bx = 0, bz = 0, bi = 0; const p = P.pts;
  for (let i = 0; i < P.n; i++) { const a = p[i], b = p[(i + 1) % P.n], sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9;
    const t = clamp(((x - a.x) * sx + (z - a.z) * sz) / l2, 0, 1), px = a.x + sx * t, pz = a.z + sz * t, d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; bs = P.arc[i] + Math.sqrt(l2) * t; bx = px; bz = pz; bi = i; } }
  return { d: Math.sqrt(best), s: bs, x: bx, z: bz, i: bi };
}
// Signed distance to the boundary: + outside, − inside.
export function polygonDist(P, x, z) {
  const b = P.box, out = Math.max(b.x0 - x, x - b.x1, b.z0 - z, z - b.z1);
  if (out > 64) return out;   // far away: the box distance is a good enough lower bound (callers only use it within a few dozen units)
  const d = polygonNearest(P, x, z).d; return insidePolygon(P, x, z) ? -d : d;
}
// The boundary point at arc length s (wrapped), its unit tangent and inward normal.
export function polygonAt(P, s) {
  const L = P.length; s = ((s % L) + L) % L;
  let i = 0; while (i < P.n - 1 && P.arc[i + 1] < s) i++;
  const a = P.pts[i], b = P.pts[(i + 1) % P.n], l = P.arc[i + 1] - P.arc[i] || 1e-9, t = (s - P.arc[i]) / l, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx, tz, nx: -tz * P.wind, nz: tx * P.wind };   // counter-clockwise: the inside is to the left
}
export const toLocal = (x, z, cx, cz, rot) => { const dx = x - cx, dz = z - cz, c = Math.cos(rot), s = Math.sin(rot); return [dx * c - dz * s, dx * s + dz * c]; };
