// Small layout helpers shared by the prefabs: oriented rectangles and a rejection sampler that keeps them apart. Pure.
import { toLocal } from '../worldgen/geom.js';

// rect: { x, z, w, d, ry } (ry: rotation about y as three.js uses it; local x along w, local z along d)
export const corners = (r, pad = 0) => { const c = Math.cos(r.ry), s = Math.sin(r.ry), hw = r.w / 2 + pad, hd = r.d / 2 + pad;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => ({ x: r.x + lx * c + lz * s, z: r.z - lx * s + lz * c })); };
export const inRect = (x, z, r, pad = 0) => { const [lx, lz] = toLocal(x, z, r.x, r.z, r.ry); return Math.abs(lx) <= r.w / 2 + pad && Math.abs(lz) <= r.d / 2 + pad; };
// separating-axis test of two oriented rectangles, each grown by pad
export function rectsOverlap(A, B, pad = 0) {
  const ca = corners(A, pad / 2), cb = corners(B, pad / 2);
  for (const R of [A, B]) for (const [ax, az] of [[Math.cos(R.ry), -Math.sin(R.ry)], [Math.sin(R.ry), Math.cos(R.ry)]]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of ca) { const v = p.x * ax + p.z * az; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const p of cb) { const v = p.x * ax + p.z * az; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}
// distance from a point to a segment
export function segDist(x, z, a, b) { const sx = b.x - a.x, sz = b.z - a.z, l2 = sx * sx + sz * sz || 1e-9, t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / l2));
  return Math.hypot(x - a.x - sx * t, z - a.z - sz * t); }
// the rect's distance to a segment (≈: its corners, centre and edge midpoints)
export function rectSegDist(r, a, b) { let d = segDist(r.x, r.z, a, b); const C = corners(r); for (let i = 0; i < 4; i++) { const p = C[i], q = C[(i + 1) % 4];
  d = Math.min(d, segDist(p.x, p.z, a, b), segDist((p.x + q.x) / 2, (p.z + q.z) / 2, a, b)); } return d; }
// pick a weighted key: weights { key: w }
export function pickWeighted(rand, weights) { const e = Object.entries(weights).filter(([, w]) => w > 0); let t = rand() * e.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of e) if ((t -= w) < 0) return k; return e[e.length - 1]?.[0]; }
export const facingTo = (p, q) => Math.atan2(q.x - p.x, q.z - p.z);   // ry that turns local +z (the door) from p toward q
