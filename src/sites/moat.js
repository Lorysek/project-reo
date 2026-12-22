// A water moat that joins a river or a lake (DESIGN.md §8.0.7). Where the town's ring runs into the water, the moat goes on until its bed lies
// in the river's channel; where the ring stops at an open waterfront on a lake, a short channel leads out of the moat's end into
// the lake. The moat then carries that water: its level is the river's at every mouth and falls evenly along the moat from one
// mouth to the next (as the river itself does), so there is no step. The level goes into the world's own water level (Wd.WLV,
// through the terrain stamps), so the river's water planes draw the moat too: one surface, one shore field, one walk rule.
// A moat that touches no water (Lhota's) is not handled here: it keeps its own level and its own water mesh.
// The moat follows the wall at its true distance from the wall's line (line): where the ring turns in sharply by a shore, ring.s is
// no distance any more. Pure: no three.js, no CONFIG.
import { clamp, lerp, smooth } from '../utils/math.js';
import { nearestOnLine } from '../worldgen/geom.js';
import { angDist } from './ring.js';

const TAU = Math.PI * 2, NT = 1440;

// the open water round a site: near(x, z) → { d: the distance to its edge (− in the water), kind: 'river' | 'lake', level, to: the way to it } or null
export function openWater(S, cx, cz, reach) {
  const rivers = []; for (const R of S.water.rivers || []) { let i0 = Infinity, i1 = -1; R.line.forEach((p, i) => { if (Math.hypot(p.x - cx, p.z - cz) < reach + p.w) { i0 = Math.min(i0, i); i1 = i; } }); if (i1 >= 0) rivers.push(R.line.slice(Math.max(0, i0 - 1), i1 + 2)); }
  const lakes = (S.water.lakes || []).filter(l => l.edgeDist(cx, cz) < reach);
  return (x, z) => { let b = null;
    for (const line of rivers) { if (line.length < 2) continue; const q = nearestOnLine(line, x, z), d = q.d - lerp(line[q.seg].w, line[q.seg + 1].w, q.t) / 2; if (!b || d < b.d) b = { d, kind: 'river', x: q.x, z: q.z }; }
    for (const l of lakes) { const d = l.edgeDist(x, z); if (!b || d < b.d) b = { d, kind: 'lake', lake: l }; }
    return b; };
}

// S: the site; ring; K: CONFIG.sites.town.ring.moat; dug: params.moat is "dug" (it joins only water that breaks into it);
// lakeside(a): 0…1 an open waterfront (no wall, no moat) or a lake shore the wall runs along; gates: [{ a, open }] (open: a gate
// facing the water, no moat before it); narrow(a): 0…1 where the wall ends in a tower: the moat leaves it room
// → null (no water touched) or { presence(a), lat(s, a), level(x, z, w0, clear), carve(h, …), bed, silt(a), at(x, z), mouths }
export function joinMoat(S, ring, K, { dug, lakeside, gates, narrow = () => 0 }) {
  const J = K.join, probe = S.probe, near = openWater(S, ring.cx, ring.cz, ring.reach + J.search + 30);
  const mid = (K.inner[1] + K.outer[0]) / 2, dh = q => probe.h(q.x, q.z) - probe.wl(q.x, q.z);
  const A = Array.from({ length: NT }, (_, i) => { const a = i / NT * TAU, F = ring.frame(a), sh = J.berm * narrow(a); return { a, F, sh, c: F.at(mid + sh), o: F.at(K.outer[0] + sh), lake: lakeside(a) }; });
  // the signed distance to the wall's line and the angle of its nearest point (lists of segments per cell, made when first asked for)
  const cells = new Map(), CELL = 4, FAR = 26;
  const line = (x, z, s) => { const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), key = ci * 65536 + cj; let L = cells.get(key);
    if (L === undefined) { const mx = (ci + .5) * CELL, mz = (cj + .5) * CELL, ds = A.map(q => Math.hypot(q.F.P.x - mx, q.F.P.z - mz)), m = Math.min(...ds);
      L = m > FAR + CELL ? null : ds.flatMap((d, i) => d < m + CELL * 1.5 + 3 ? [i] : []); cells.set(key, L); }
    if (!L) return null; let b = null;
    for (const i of L) { const p = A[i].F.P, q = A[(i + 1) % NT].F.P, ex = q.x - p.x, ez = q.z - p.z, t = clamp(((x - p.x) * ex + (z - p.z) * ez) / (ex * ex + ez * ez || 1), 0, 1), d = Math.hypot(x - p.x - ex * t, z - p.z - ez * t); if (!b || d < b.d) b = { d, a: (i + t) / NT * TAU }; }
    return { s: s < 0 ? -b.d : b.d, a: b.a }; };
  const step = A.map((q, i) => { const n = A[(i + 1) % NT]; return Math.hypot(n.c.x - q.c.x, n.c.z - q.c.z); });   // the way along the moat
  // open: here the moat lies in the river (or runs along it, its outer bank gone)
  const inWater = q => dh(q) < -.1 && (near(q.x, q.z)?.d ?? 99) < 3, open = A.map(q => q.lake > .5 || inWater(q.o) || inWater(q.c));
  // a gate that faces the water (a landing): the ground before it stays, the moat opens into the water on both sides of it
  const landings = gates.filter(g => { const F = ring.frame(g.a); return g.open || [K.outer[1], K.outer[1] + 2.5].some(t => inWater(F.at(t))); }).map(g => ({ a: g.a, ...ring.point(g.a) }));
  const ends = []; for (let i = 0; i < NT; i++) { const j = (i + 1) % NT; if ((A[i].lake > .5) !== (A[j].lake > .5)) ends.push(A[i].lake > .5 ? { i: j, dir: -1 } : { i, dir: 1 }); }
  const channels = [];
  // a channel from the moat's centre line at index i out into the nearest water; dir: the way round the ring it leaves by (0: straight out)
  const channel = (i, dir) => { const { F, c } = A[i], tx = -F.nz * dir, tz = F.nx * dir, p1 = { x: c.x + tx * J.turn + (dir ? 0 : F.nx * 2), z: c.z + tz * J.turn + (dir ? 0 : F.nz * 2) };
    // the nearest open water beyond p1, never back through the wall
    let best = null; for (let k = 0; k < 72; k++) { const a = k / 72 * TAU, dx = Math.cos(a), dz = Math.sin(a); for (let d = .5; d <= J.search && (!best || d < best.d); d += .5) { const q = { x: p1.x + dx * d, z: p1.z + dz * d }; if (ring.s(q.x, q.z) < K.inner[1]) break; if (dh(q) < 0 && near(q.x, q.z)?.d < 3) { best = { d, dx, dz, q }; break; } } }
    if (!best) return false; const p2 = { x: best.q.x + best.dx * J.into, z: best.q.z + best.dz * J.into }, pts = [];
    for (let k = 0; k <= 20; k++) { const t = k / 20, u = 1 - t; pts.push({ x: u * u * c.x + 2 * u * t * p1.x + t * t * p2.x, z: u * u * c.z + 2 * u * t * p1.z + t * t * p2.z }); }
    const n = near(p2.x, p2.z); channels.push({ pts, i, level: n?.kind === 'lake' && n.lake.level != null ? n.lake.level : probe.wl(p2.x, p2.z) }); return true; };
  for (const e of ends) channel(e.i, e.dir);
  // beside a landing the moat's end may lie short of the water: a channel out of it there too
  for (const g of landings) for (const dir of [1, -1]) { let i = Math.round(((g.a % TAU) + TAU) % TAU / TAU * NT) % NT, n = 0; while (n++ < NT / 4 && Math.hypot(A[i].F.P.x - g.x, A[i].F.P.z - g.z) < J.causeway[1] + J.half[0] + 1) i = (i + dir + NT) % NT;
    if (!open[i] && lakeside(g.a) < .4 && A[i].lake < .4) channel(i, 0); }
  if (!dug && !open.some(Boolean)) {   // the water runs past the moat with a strip of land between: one short channel at the nearest place
    let b = null; for (let i = 0; i < NT; i += 8) { if (gates.some(g => angDist(g.a, A[i].a) * ring.R(g.a) < 9)) continue; const q = A[i].F.at(K.outer[1]), d = near(q.x, q.z)?.d ?? 99; if (d < J.gap && (!b || d < b.d)) b = { d, i }; } if (b) channel(b.i, 0); }
  if (!channels.length && !open.some((o, i) => o && A[i].lake <= .5)) return null;

  // the levels: known where the moat meets the water, between two such places falling evenly along the way
  const lev = new Float32Array(NT), known = new Uint8Array(NT);
  A.forEach((q, i) => { if (open[i] && q.lake <= .5) { const p = inWater(q.c) ? q.c : q.o; lev[i] = probe.wl(p.x, p.z); known[i] = 1; } });
  for (const C of channels) { lev[C.i] = C.level; known[C.i] = 1; }
  const K0 = []; for (let i = 0; i < NT; i++) if (known[i]) K0.push(i);
  const away = new Float32Array(NT);   // the way to the nearest join
  K0.forEach((i, q) => { const j = K0[(q + 1) % K0.length], n = (j - i + NT) % NT || NT; let L = 0; for (let k = 0; k < n; k++) L += step[(i + k) % NT];
    let l = 0; for (let k = 0; k <= n; k++) { const m = (i + k) % NT; if (k > 0 && k < n) { lev[m] = lerp(lev[i], lev[j], l / L); away[m] = Math.min(l, L - l); } l += step[m]; } });
  const pres = new Float32Array(NT);
  A.forEach((q, i) => { let p = smooth(-J.deep, -J.deep * .4, dh(q.c)) * (1 - smooth(.45, .6, q.lake)); for (const g of landings) p *= smooth(J.causeway[0], J.causeway[1], Math.hypot(g.x - q.F.P.x, g.z - q.F.P.z)); pres[i] = p; });
  const tab = T => a => { let f = (((a % TAU) + TAU) % TAU) / TAU * NT; const i = Math.floor(f) % NT; f -= Math.floor(f); return T[i] + (T[(i + 1) % NT] - T[i]) * f; };
  const presence = tab(pres), levAt = tab(lev), awayAt = tab(away), shift = tab(Float32Array.from(A, q => q.sh));
  const silt = a => smooth(J.siltFree[0], J.siltFree[1], awayAt(a));   // the current keeps the mouths clear
  // the distance to the channels' centre lines
  const chan = (x, z) => { let b = null; for (const C of channels) { if (Math.hypot(C.pts[10].x - x, C.pts[10].z - z) > J.search + J.turn + 12) continue; const q = nearestOnLine(C.pts, x, z); if (!b || q.d < b.d) b = { d: q.d, t: (q.seg + q.t) / (C.pts.length - 1), level: C.level }; } return b; };
  const [bw, tw] = J.half;   // a channel's half-width: of its bed, to the top of its banks (wider at its mouth)
  const profile = (s, a) => { const q = s - shift(a); return smooth(J.inner[0], J.inner[1], q) * (1 - smooth(J.outer[0], J.outer[1], q)) * presence(a); };
  const cut = c => c ? 1 - smooth(bw + J.flare * c.t, tw + J.flare * c.t, c.d) : 0;
  // the water surface: the moat's own round the ring, the world's (w0) beyond it and wherever the river or lake itself is (clear: the distance to its edge)
  const level = (x, z, w0, clear, I) => { const free = smooth(0, J.blend, clear); let w = w0;
    const l = I.s < 900 ? line(x, z, I.s) : null;
    if (l) { const g = smooth(-7, -2, l.s) * (1 - smooth(K.outer[1] + 3, K.outer[1] + 8, l.s)) * free * (1 - smooth(.5, .7, lakeside(l.a))); if (g > 0) w = lerp(w, levAt(l.a), g); }
    const c = channels.length ? chan(x, z) : null; if (c && c.d < 10) w = lerp(w, c.level, (1 - smooth(6, 10, c.d)) * free);
    return w; };
  return {
    presence, silt, channels, away: awayAt,
    level, levAt,
    // the bed cut into the ground h; w: the water level here, deep: the bed under it
    carve(h, x, z, w, I, deep) {
      const l = I.s < 900 ? line(x, z, I.s) : null; let c = l ? profile(l.s, l.a) : 0; if (channels.length) c = Math.max(c, cut(chan(x, z)));
      return c > 0 ? lerp(h, Math.min(h, w - deep), c) : h; },
    cutAt: (x, z) => channels.length ? cut(chan(x, z)) : 0,       // 0…1 in the channels outside the ring
    bankAt: (x, z, I) => { const l = line(x, z, I.s); if (!l) return 0; const { s, a } = l, q = s - shift(a); return smooth(J.inner[0] - .5, J.inner[1], q) * (1 - smooth(J.outer[0], J.outer[1] + .5, q)) * presence(a); },
    clear: (x, z) => near(x, z)?.d ?? 99,
  };
}
