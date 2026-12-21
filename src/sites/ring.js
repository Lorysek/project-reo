// A settlement's ring (ARCHITECTURE-WORLD.md §9.2): an irregular rounded ellipse round the site's centre, fitted to the ground.
// Where water or the world's edge comes nearer than the ring wants to reach, the ring is pulled in (and smoothed), so it keeps out
// of the river's channel and the lake: on such a side it runs along the bank (`side(a)` → 'water' | 'lake' | 'edge' weights) and
// the prefab leaves out the ditch (the river is the moat) or the wall (a lake waterfront). Everything is measured by
//   s   = the signed distance outward from the ring line (normal-corrected, so a ditch keeps its width round the ellipse),
//   lat = the sideways distance from the nearest gate's axis.
// Pure: no three.js, no CONFIG.
import { clamp, smooth } from '../utils/math.js';

const TAU = Math.PI * 2, N = 360;
export const angDist = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// The raw shape: an ellipse (rx × rz turned by rot) with a low-harmonic wobble; area ≈ π R².
export function ellipseShape(R, aspect, rot, wobble, ph = [.7, 2.1]) {
  const rx = R * Math.sqrt(aspect), rz = R / Math.sqrt(aspect);
  return a => { const t = a - rot, c = Math.cos(t), s = Math.sin(t);
    return (1 / Math.hypot(c / rx, s / rz)) * (1 + wobble * (.55 * Math.sin(3 * t + ph[0]) + .45 * Math.sin(5 * t + ph[1]))); };
}

// cx, cz: centre; shape(a) → radius; limit[i] (optional, N entries): the largest radius allowed at angle i·TAU/N and kind[i] the
// obstacle there (0 none, 1 river water, 2 lake, 3 world edge); gates: angles (rad); gateReach: how far inside a gate counts for lat.
export function makeRing({ cx, cz, shape, limit = null, kind = null, gates = [], gateReach = 14 }) {
  let r = new Float32Array(N); for (let i = 0; i < N; i++) r[i] = shape(i / N * TAU);
  const side = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];   // water, lake, edge: 0…1 where the ring is pulled in by it
  if (limit) {
    for (let i = 0; i < N; i++) if (limit[i] < r[i]) { side[kind[i] - 1][i] = 1; }
    const blur = (a, k) => { const o = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let q = -k; q <= k; q++) s += a[(i + q + N) % N]; o[i] = s / (2 * k + 1); } return o; };
    for (let it = 0; it < 4; it++) { for (let i = 0; i < N; i++) r[i] = Math.min(r[i], limit[i]); r = blur(r, 4); }
    for (let i = 0; i < N; i++) r[i] = Math.min(r[i], limit[i]);
    for (let q = 0; q < 3; q++) side[q] = blur(blur(side[q], 6), 6);
  }
  const at = (tab, a) => { let f = ((a % TAU) + TAU) % TAU / TAU * N; const i = Math.floor(f) % N; f -= Math.floor(f); return tab[i] + (tab[(i + 1) % N] - tab[i]) * f; };
  const R = a => at(r, a);
  const sideAt = a => ({ water: at(side[0], a), lake: at(side[1], a), edge: at(side[2], a) });
  let reach = 0; for (let i = 0; i < N; i++) reach = Math.max(reach, r[i]);
  let area = 0; for (let i = 0; i < N; i++) area += .5 * r[i] * r[i]; area *= TAU / N;
  const s = (x, z) => { const px = x - cx, pz = z - cz, a = Math.atan2(pz, px), Ra = R(a), d = (R(a + 1e-3) - R(a - 1e-3)) / 2e-3;
    return (Math.hypot(px, pz) - Ra) / Math.sqrt(1 + (d / Ra) ** 2); };
  const point = a => { const Ra = R(a); return { x: cx + Math.cos(a) * Ra, z: cz + Math.sin(a) * Ra }; };
  const frame = a => { const P = point(a), e = .05, gx = s(P.x + e, P.z) - s(P.x - e, P.z), gz = s(P.x, P.z + e) - s(P.x, P.z - e), l = Math.hypot(gx, gz) || 1;
    const nx = gx / l, nz = gz / l; return { a, P, nx, nz, at: q => ({ x: P.x + nx * q, z: P.z + nz * q }) }; };
  const G = gates.map((a, i) => { const F = frame(a); return { i, a, dx: F.nx, dz: F.nz, P: F.P, at: F.at }; });
  const info = (x, z, far = Infinity) => {
    const px = x - cx, pz = z - cz, a = Math.atan2(pz, px);
    if (px * px + pz * pz > far * far) return { s: 999, lat: 99, g: -1, a };
    let lat = 99, g = -1;
    for (const Q of G) { const ox = x - Q.P.x, oz = z - Q.P.z; if (ox * Q.dx + oz * Q.dz < -gateReach) continue;
      const l = Math.abs(-ox * Q.dz + oz * Q.dx); if (l < lat) { lat = l; g = Q.i; } }
    return { s: s(x, z), lat, g, a };
  };
  return { cx, cz, R, s, point, frame, gates: G, info, side: sideAt, reach, area };
}

// The ring's limits from the terrain probe: per angle the radius where water or the world's edge begins, minus the margin the
// ring needs on that side (margin(kind) → units: a full ditch needs more room than a palisade on a river bank).
// A lake's shore can run at any angle to the rays: there the margin is kept to every shore point the rays found (the nearest one,
// not only the one straight out), so a wide margin (a bank's run, DESIGN.md §8.0) holds all along an oblique shore.
export function ringLimits(probe, cx, cz, maxR, margin) {
  const limit = new Float32Array(N).fill(Infinity), kind = new Uint8Array(N), shore = [];
  for (let i = 0; i < N; i++) { const a = i / N * TAU, hit = probe.ray(cx, cz, a, maxR + 20);
    if (hit) { limit[i] = Math.max(4, hit.d - margin(hit.kind)); kind[i] = hit.kind; if (hit.kind === 2) shore.push({ a, d: hit.d, m: margin(2) }); } }
  if (shore.length) for (let i = 0; i < N; i++) { const a = i / N * TAU;
    for (const q of shore) { const c = Math.cos(a - q.a), sn = Math.abs(Math.sin(a - q.a)) * q.d; if (c <= 0 || sn >= q.m) continue;
      const r = q.d * c - Math.sqrt(q.m * q.m - sn * sn);   // the largest radius along a that keeps q.m from that shore point
      if (r < limit[i]) { limit[i] = Math.max(4, r); kind[i] = 2; } } }
  return { limit, kind };
}

// How well a ring of radius R, aspect and rot sits on the ground: the share of it the obstacles clip, and the spread of the
// natural heights inside it (a ring on a hill takes the hilltop's shape). Lower is better.
export function fitScore(probe, cx, cz, shape, lim, samples = 90) {
  let clip = 0; for (let i = 0; i < N; i += 4) { const r0 = shape(i / N * TAU); if (lim.limit[i] < r0) clip += (r0 - lim.limit[i]) / r0; }
  let m = 0, m2 = 0, n = 0;
  for (let k = 0; k < samples; k++) { const a = k * 2.39996, f = Math.sqrt((k + .5) / samples), Ra = shape(a) * f, h = probe.h(cx + Math.cos(a) * Ra, cz + Math.sin(a) * Ra); m += h; m2 += h * h; n++; }
  const sd = Math.sqrt(Math.max(0, m2 / n - (m / n) ** 2));
  return clip / (N / 4) * 12 + sd;
}

