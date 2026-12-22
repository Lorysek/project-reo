// The layer set's rules about where one can go (vectors.json navRules, ARCHITECTURE-WORLD.md §2.2 pass 9, §3.3), pure:
// - { type: 'barrier', polygon, minHeight?, toWater?, gates: [] }: inside the polygon every cell steeper than BARRIER.slope or higher than minHeight is
//   blocked, with toWater also the banks (BARRIER.bank from the water), so a range is closed down to the river. Along each gate (a road's id, a
//   site's: the roads that name it, a crossing's, or a point) a corridor BARRIER.corridor wide stays as the ground makes it.
// - { type: 'mustConnect', a, b }: a and b (a site's id or a point) can be reached from each other, on foot and mounted.
// - { type: 'separate', a, b, unless: [] }: with the `unless` ways closed (roads, sites, crossings, points: as the gates), they cannot, on foot nor mounted.
import { insidePolygon, polygon, polygonDist } from './geom.js';
import { inCrossing } from './crossings.js';
import { clearance } from './nav.js';

export const BARRIER = { slope: .5, bank: 14, corridor: 6, closed: 12 };   // closed: how wide a named way is closed for a `separate` check
const isPoint = t => t && typeof t === 'object';
const nameOf = t => isPoint(t) ? `${t.x.toFixed(0)}, ${t.z.toFixed(0)}` : t;
const ruleName = (r, i) => r.id || `${r.type} #${i + 1}`;

// a named way → the points and lines it runs along: { lines: [[{ x, z }]], crossings: [], points: [] } or null (no such thing)
function wayOf(W, t) {
  if (isPoint(t)) return { lines: [], crossings: [], points: [t] };
  const id = t.replace(/^crossing:/, ''), c = W.water.crossings.find(q => q.id === id); if (c) return { lines: [], crossings: [c], points: [] };
  const road = W.paths.filter(p => p.road === t); if (road.length) return { lines: road.map(p => p.pts), crossings: [], points: [] };
  const site = W.L.site(t); if (!site) return null;
  const names = new Set([...W.L.V.mainRoads, ...W.L.V.roads].filter(r => r.via.some(v => typeof v === 'string' && v.split('/')[0] === t)).map(r => r.id));
  return { lines: W.paths.filter(p => names.has(p.road)).map(p => p.pts), crossings: [], points: [site] };
}
// marks the cells of a way, `half` to either side
function markWay(nav, way, half, out) {
  const mark = (x, z) => nav.forCircle(x, z, half, k => { out[k] = 1; });
  for (const p of way.points) mark(p.x, p.z);
  for (const l of way.lines) for (let i = 0; i + 1 < l.length; i++) { const a = l[i], b = l[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z))); for (let q = 0; q <= n; q++) mark(a.x + (b.x - a.x) * q / n, a.z + (b.z - a.z) * q / n); }
  for (const c of way.crossings) nav.forCircle(c.cx, c.cz, c.hl + half, k => { if (inCrossing(c, nav.atX(k % nav.nx), nav.atZ(Math.floor(k / nav.nx)), half)) out[k] = 1; });
}

// blocks the barriers' cells in the finished walk grid → problems
export function applyBarriers(W) {
  const { nav, Wd, water } = W, problems = [];
  W.L.V.navRules.forEach((r, i) => { if (r.type !== 'barrier') return; const name = ruleName(r, i);
    if (!(r.poly?.length >= 3)) { problems.push(`navRules "${name}": a barrier needs a polygon`); return; }
    const P = polygon(r.poly), open = new Uint8Array(nav.nx * nav.nz);
    for (const g of r.gates) { const way = wayOf(W, g); if (!way) problems.push(`navRules "${name}": no road, site or crossing "${nameOf(g)}" for its gate`); else markWay(nav, way, BARRIER.corridor / 2, open); }
    const nearWater = (x, z) => Wd.riverDistAt(x, z) - Wd.sampleV(Wd.TRH, x, z) < BARRIER.bank || water.lakes.some(l => l.edgeDist(x, z) < BARRIER.bank);
    for (let j = Math.max(0, nav.cellZ(P.box.z0)); j <= Math.min(nav.nz - 1, nav.cellZ(P.box.z1)); j++) for (let c = Math.max(0, nav.cellX(P.box.x0)); c <= Math.min(nav.nx - 1, nav.cellX(P.box.x1)); c++) {
      const k = j * nav.nx + c, x = nav.atX(c), z = nav.atZ(j); if (open[k] || nav.blocked[k] || !insidePolygon(P, x, z)) continue;
      if (Wd.slopeAt(x, z) > BARRIER.slope || (r.minHeight != null && Wd.heightAt(x, z) > r.minHeight) || (r.toWater && nearWater(x, z))) nav.blocked[k] = 1; } });
  nav.dirty = true; return problems;
}

/* ---------- the connectivity checks (tools/bake/verify.js) ---------- */
function flood(nav, starts, ok) {
  const { nx, nz } = nav, seen = new Uint8Array(nx * nz), q = []; for (const k of starts) if (!seen[k]) { seen[k] = 1; q.push(k); }
  while (q.length) { const k = q.pop(), i = k % nx, j = (k - i) / nx; if (i > 0 && !seen[k - 1] && ok(k - 1)) { seen[k - 1] = 1; q.push(k - 1); } if (i < nx - 1 && !seen[k + 1] && ok(k + 1)) { seen[k + 1] = 1; q.push(k + 1); }
    if (j > 0 && !seen[k - nx] && ok(k - nx)) { seen[k - nx] = 1; q.push(k - nx); } if (j < nz - 1 && !seen[k + nx] && ok(k + nx)) { seen[k + nx] = 1; q.push(k + nx); } }
  return seen;
}
// W: a world with its finished walk grid; mounts: the clearance of the widest riding animal (data/mounts.csv)
// → [{ rule, type, how: 'on foot' | 'mounted', ok, why?, at?: { x, z } (a place where a barrier leaks, or an end that cannot be reached) }]
export function checkNavRules(W, { mount = 1.5 } = {}) {
  const { nav } = W, { nx, nz } = nav, out = [], ride = clearance(nav, W.roomy), rides = new Uint8Array(nx * nz);
  for (let k = 0; k < nx * nz; k++) rides[k] = ride(k % nx, Math.floor(k / nx), mount) ? 1 : 0;
  const ways = [['on foot', k => !nav.blocked[k]], ['mounted', k => !!rides[k]]];
  const ends = (t, ok) => {   // the free cells a site or a point stands for: the nearest ones within reach
    const p = isPoint(t) ? t : W.sites?.byId[t] || W.L.site(t); if (!p) return null; const r = isPoint(t) ? 10 : 24, near = [];
    nav.forCircle(p.x, p.z, r, k => { if (ok(k)) near.push([Math.hypot(nav.atX(k % nx) - p.x, nav.atZ(Math.floor(k / nx)) - p.z), k]); }); near.sort((a, b) => a[0] - b[0]);
    return near.slice(0, 1).map(q => q[1]); };
  const at = k => ({ x: nav.atX(k % nx), z: nav.atZ(Math.floor(k / nx)) });
  W.L.V.navRules.forEach((r, i) => { const rule = ruleName(r, i);
    if (r.type === 'barrier') { checkBarrier(W, r, rule, ways, out); return; }
    if (r.type !== 'mustConnect' && r.type !== 'separate') { out.push({ rule, type: r.type, how: '', ok: false, why: `an unknown type "${r.type}"` }); return; }
    const closed = new Uint8Array(nx * nz); let bad = null;
    if (r.type === 'separate') for (const u of r.unless) { const way = wayOf(W, u); if (!way) bad = `no road, site or crossing "${nameOf(u)}" (unless)`; else markWay(nav, way, BARRIER.closed / 2, closed); }
    if (bad) { out.push({ rule, type: r.type, how: '', ok: false, why: bad }); return; }
    for (const [how, free] of ways) { const ok = k => free(k) && !closed[k], A = ends(r.a, ok), B = ends(r.b, ok), miss = !A ? r.a : !B ? r.b : null;
      if (miss != null || !A.length || !B.length) { const t = miss ?? (!A.length ? r.a : r.b); out.push({ rule, type: r.type, how, ok: false, why: miss != null ? `no site "${nameOf(t)}"` : `no free ground at "${nameOf(t)}"`, ...(isPoint(t) ? { at: t } : {}) }); continue; }
      const seen = flood(nav, A, ok), joined = !!seen[B[0]], want = r.type === 'mustConnect';
      out.push({ rule, type: r.type, how, ok: joined === want, ...(joined === want ? {} : want ? { why: `"${nameOf(r.b)}" cannot be reached from "${nameOf(r.a)}"`, at: at(B[0]) } : { why: `"${nameOf(r.a)}" and "${nameOf(r.b)}" are joined`, ...leak(W, seen, B[0], ok, at) }) }); } });
  return out;
}
// a barrier: its cells are closed as applyBarriers closes them, and each of its gates that is a road can be walked and ridden through it
function checkBarrier(W, r, rule, ways, out) {
  const { nav } = W, had = nav.blocked.slice(), was = nav.dirty, problems = applyBarriers({ ...W, L: { ...W.L, V: { ...W.L.V, navRules: [r] } } }); let open = -1; for (let k = 0; k < had.length; k++) if (nav.blocked[k] !== had[k]) { open = k; break; }
  nav.blocked.set(had); nav.dirty = was; const at = k => ({ x: nav.atX(k % nav.nx), z: nav.atZ(Math.floor(k / nav.nx)) });
  if (problems.length || open >= 0) { out.push({ rule, type: 'barrier', how: '', ok: false, why: problems[0] || 'it is open where it should be closed', ...(open >= 0 ? { at: at(open) } : {}) }); return; }
  const P = polygon(r.poly);
  for (const [how, free] of ways) { let shut = null; for (const g of r.gates) for (const l of wayOf(W, g).lines) for (let q = 0; q + 1 < l.length && !shut; q++) { const a = l[q], b = l[q + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      for (let s = 0; s <= n; s++) { const x = a.x + (b.x - a.x) * s / n, z = a.z + (b.z - a.z) * s / n; if (insidePolygon(P, x, z) && !free(nav.cellZ(z) * nav.nx + nav.cellX(x))) { shut = { x, z, g }; break; } } }
    out.push({ rule, type: 'barrier', how, ok: !shut, ...(shut ? { why: `its gate "${nameOf(shut.g)}" is closed`, at: { x: shut.x, z: shut.z } } : {}) }); }
}
// where a way slips through a barrier: the shortest way between the two, and its first point inside a barrier's polygon (else its middle)
function leak(W, seen, b, ok, at) {
  const { nx, nz } = W.nav, prev = new Int32Array(nx * nz).fill(-1), q = [b]; prev[b] = b; let far = b;
  for (let h = 0; h < q.length; h++) { const k = q[h], i = k % nx; far = k; for (const [d, in_] of [[1, i < nx - 1], [-1, i > 0], [nx, k + nx < nx * nz], [-nx, k >= nx]]) if (in_ && prev[k + d] < 0 && seen[k + d] && ok(k + d)) { prev[k + d] = k; q.push(k + d); } }
  const polys = W.L.V.navRules.filter(r => r.type === 'barrier' && r.poly?.length >= 3).map(r => polygon(r.poly)); let way = []; for (let k = far; ; k = prev[k]) { way.push(k); if (prev[k] === k) break; }
  const hit = way.find(k => { const p = at(k); return polys.some(P => polygonDist(P, p.x, p.z) < 0); }); return { at: at(hit ?? way[way.length >> 1]) };
}
