// Geometry helpers for the high-detail hero portrait (smooth-shaded, procedural):
// - ringBody: a surface lofted through elliptical rings (torso, limbs, clothing shells, head), with per-vertex displacement
//   (folds, facial features), optional partial angle ranges and caps; UVs in metres (or across a band for trims)
// - tube:     a tapered tube along a smooth curve (hair clumps, braids, straps, lips, hems)
// Angles: a = 0 is the +z side (front), a = π/2 the +x side.
import * as THREE from 'three';

// rings: [{ y, rx, rz, rzB?, cx?, cz? }] in order along the surface (rzB = depth toward −z, default rz)
// opts: seg (around), a0 / a1 (angle range, default the full ring), disp(a, y, i, ringIndex) → extra radial offset (m),
//       off (constant offset), capStart / capEnd (close the first / last ring with a fan), uv: 'metric' | 'band'
export function ringBody(rings, { seg = 32, a0 = 0, a1 = Math.PI * 2, disp = null, off = 0, capStart = false, capEnd = false, uv = 'metric', flip = false } = {}) {
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6, cols = seg + 1, pos = [], uvs = [], idx = [];
  if (rings.length > 1 && rings[rings.length - 1].y < rings[0].y) flip = !flip;   // rings running down: keep the faces outward
  let vacc = 0, prev = null;
  rings.forEach((r, ri) => {
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (a1 - a0) * i / seg, ca = Math.cos(a), sa = Math.sin(a), rz = ca < 0 ? (r.rzB ?? r.rz) : r.rz;
      const d = off + (disp ? disp(a, r.y, i, ri) : 0), k = Math.hypot(sa * r.rx, ca * rz) || 1;
      pts.push([(r.cx || 0) + sa * r.rx + sa * r.rx / k * d, r.y, (r.cz || 0) + ca * rz + ca * rz / k * d]);
    }
    if (prev) vacc += Math.hypot(r.y - prev.y, ((r.cz || 0) - (prev.cz || 0)), (r.rx + r.rz - prev.rx - prev.rz) / 2);
    let uacc = 0;
    pts.forEach((p, i) => {
      if (i) uacc += Math.hypot(p[0] - pts[i - 1][0], p[2] - pts[i - 1][2]);
      pos.push(...p); uvs.push(uv === 'band' ? uacc : uacc, uv === 'band' ? 0 : vacc);
    });
    prev = r;
  });
  if (uv === 'band') { const n = rings.length; for (let ri = 0; ri < n; ri++) for (let i = 0; i < cols; i++) uvs[(ri * cols + i) * 2 + 1] = n > 1 ? ri / (n - 1) : 0; }
  for (let ri = 0; ri < rings.length - 1; ri++) for (let i = 0; i < seg; i++) {
    const a = ri * cols + i, b = a + 1, c = a + cols, d = c + 1;
    if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const cap = (ri, end) => {
    const r = rings[ri], ci = pos.length / 3; pos.push(r.cx || 0, r.y, r.cz || 0); uvs.push(0, 0);
    for (let i = 0; i < seg; i++) { const a = ri * cols + i, b = a + 1; (end !== flip) ? idx.push(a, b, ci) : idx.push(b, a, ci); }   // outward with the walls
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(rings.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  if (full) weldSeam(g, rings.length, cols);
  return g;
}
// The first and last column of a closed ring share positions: average their normals so the seam does not show.
function weldSeam(g, n, cols) {
  const N = g.attributes.normal;
  for (let ri = 0; ri < n; ri++) {
    const a = ri * cols, b = a + cols - 1, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1;
    N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l);
  }
}

// A tapered tube through points (Vector3 or [x, y, z]): radius(t) for t 0..1, smooth (Catmull-Rom), ends closed to a point
// when the radius reaches 0. UV: u around (metres), v along (metres).
export function tube(points, radius, { segs = 12, radial = 6, closed = false } = {}) {
  const P = points.map(p => p.isVector3 ? p : new THREE.Vector3(...p)), curve = new THREE.CatmullRomCurve3(P, closed, 'centripetal');
  const fr = curve.computeFrenetFrames(segs, closed), L = curve.getLength(), pos = [], uvs = [], idx = [], cols = radial + 1;
  const rf = typeof radius === 'function' ? radius : () => radius;
  for (let s = 0; s <= segs; s++) {
    const t = s / segs, c = curve.getPointAt(t), r = rf(t), N = fr.normals[s], B = fr.binormals[s];
    for (let i = 0; i <= radial; i++) {
      const a = i / radial * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(c.x + (N.x * ca + B.x * sa) * r, c.y + (N.y * ca + B.y * sa) * r, c.z + (N.z * ca + B.z * sa) * r);
      uvs.push(a * Math.max(r, .004), t * L);
    }
  }
  for (let s = 0; s < segs; s++) for (let i = 0; i < radial; i++) { const a = s * cols + i, b = a + 1, c = a + cols, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Taper profiles for tubes
export const taper = (r0, r1 = 0, p = 1) => t => r0 + (r1 - r0) * t ** p;
export const spindle = (r, end = .15) => t => r * Math.min(1, t / end + .25, (1 - t) / end + .05);

// Smooth bump: 1 at x = c, falling off with width w (gaussian)
export const bump = (x, c, w) => Math.exp(-((x - c) * (x - c)) / (w * w));
// angle difference wrapped to −π … π
export const adiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// Planar UVs over the xz plane (a disc of radius R → 0..1), for lathe surfaces seen face-on (the shield face).
export function planarUV(g, R, axes = ['x', 'z']) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2), get = { x: i => p.getX(i), y: i => p.getY(i), z: i => p.getZ(i) };
  for (let i = 0; i < p.count; i++) { uv[i * 2] = get[axes[0]](i) / (2 * R) + .5; uv[i * 2 + 1] = get[axes[1]](i) / (2 * R) + .5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

// Deterministic local generator (hair clump placement); never the world rand stream.
export function seeded(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
