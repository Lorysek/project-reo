// Roads (ARCHITECTURE-WORLD.md §2.2 pass 4): planned over the terrain with a slope-aware A* on a 2-unit grid. Steep grades are
// forbidden, so roads wind around slopes and climb in serpentines; later roads prefer the cells of earlier ones. The centre line
// is smoothed (Chaikin), its height smoothed, and the terrain cut and filled under it (TH, TCUT) with a path mask for the colours
// (TPM). A road's `via` list holds world points and anchor names: 'crossing:<id>' (over that bridge or ford, from the side the road
// comes from), and the names the sites resolve (`resolve`: gates, a market, a court).
// A road never dams the water. It passes a river only over a crossing: one that is there already (every crossing is a link of
// the A*), or, where no way leads round, one laid for it at the best place near its shortest way (`placed`: a wooden bridge
// over a major river, a ford over a smaller one). The ground under the water is never raised. Where nothing leads to a point, the
// road ends there and says so (`problems`); it is not drawn straight on through a lake.
// The access road of a small site (road.access, sites/index.js accessRoads) never crosses a major river: where the way drawn does,
// it joins the nearest road or settlement of the site's own bank; without one it is not built (`stranded`).
import { clamp, lerp, smooth } from '../utils/math.js';
import { gridAStar } from '../nav/astar.js';
import { lineCrossings } from './geom.js';
import { bridgeAcross, crossingEnds, isMajor, riversBetween, stampFord } from './crossings.js';
import { snapCrossing } from './water.js';

// what planRoads needs of CONFIG (its caller adds water, ford, resolve, bad, keep, settlements)
export const roadOpts = ({ layout: L, world: W, sites: S }) => ({ cell: W.pathGridCell, halfWidth: L.pathHalfWidth, maxGrade: L.pathMaxGrade, gradeCost: L.pathGradeCost, reuse: L.pathReuse,
  deckHalf: L.bridge.halfWidth, crossing: { ...S.riverGate.land, length: S.riverGate.length, none: S.riverGate.override, ...L.roadCrossing } });

// opts: { cell, halfWidth, maxGrade, gradeCost, reuse, water (worldgen/water.js; crossings laid here are added to it), ford (its bed: { widen, depth, bankWiden }), deckHalf, crossing (roadOpts),
//         resolve(token, prevPoint, prevToken, nextToken) → [{ p, cross?, via?, cont? }] | null
//           (cross: straight on to the next point, over the ground as it is; via: through these points, a town's street; cont: p is the point the road is at),
//         bad(x, z) → true where a road must not go (buildings, walls), keep(x, z) → 0…1 (1: cut & fill allowed; 0 on earthworks),
//         settlements: [{ id, x, z }] an access road may join }
// → { paths: [{ road, pts, cross, access? }], placed: [crossing], problems: [text], stranded: [site id] }
export function planRoads(Wd, roads, opts) {
  const { sx, sz, ox, oz, TH, TPM, TCUT, VNX, vx, vz } = Wd, pc = opts.cell, nx = Math.round(sx / pc), nz = Math.round(sz / pc), N = Math.max(nx, nz), water = opts.water, KC = opts.crossing;
  const ccx = i => ox + (i + .5) * pc, ccz = j => oz + (j + .5) * pc, cc = k => ({ x: ccx(k % nx), z: ccz(Math.floor(k / nx)) });
  const PH = new Float32Array(nx * nz), bad = new Uint8Array(nx * nz), wet = new Uint8Array(nx * nz), low = new Uint8Array(nx * nz), tight = new Uint8Array(nx * nz), used = new Uint8Array(nx * nz), byRoad = new Int32Array(nx * nz);
  const survey = (i, j) => { const x = ccx(i), z = ccz(j), k = j * nx + i, wl = Wd.waterLevelAt(x, z); PH[k] = Wd.heightAt(x, z);
    const under = PH[k] < wl + .6, edge = i === 0 || j === 0 || i === nx - 1 || j === nz - 1, no = edge || !!opts.bad?.(x, z);
    bad[k] = under || no ? 1 : 0; low[k] = under && !no ? PH[k] > wl + .1 ? 1 : PH[k] > wl - .15 ? 2 : 0 : 0;   // low: 1 dry, but hardly above the water; 2 the water's very edge: a step may pass its corner
    tight[k] = no && !edge && !under ? 1 : 0;   // dry, but a site's building or wall is there
    wet[k] = under && !no && Wd.sampleV(Wd.TRD, x, z) < 900 && !water.lakeAt(x, z, 0) && !(water.none || []).some(q => Math.hypot(q.x - x, q.z - z) < KC.none) ? 1 : 0; };   // river water (not a lake): a crossing is possible
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) survey(i, j);
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]].map(([a, b]) => [a, b, Math.hypot(a, b)]);
  const ci = v => clamp(Math.floor((v - ox) / pc), 0, nx - 1), cj = v => clamp(Math.floor((v - oz) / pc), 0, nz - 1);
  // the free cell nearest p, never across a river from it (−1: none within max cells)
  const nearestOK = (p, max = 12, lowToo = false) => { const i = ci(p.x), j = cj(p.z); for (let r = 0; r < max; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue; const a = i + di, b = j + dj, k = b * nx + a;
    if (a >= 0 && b >= 0 && a < nx && b < nz && (!bad[k] || (lowToo && low[k] === 1)) && (r < 2 || !riversBetween(water.rivers, p, cc(k)).length)) return k; } return -1; };
  // the crossings as links between the cells at their two ends (a gate's own bridge is no way through: it leads into the town)
  const links = new Map(), link = c => { if (!c.river || c.gate) return; const e = crossingEnds(c), k = e.map(p => nearestOK(p, 3, true)); if (k[0] < 0 || k[1] < 0 || k[0] === k[1]) return; const len = Math.hypot(k[0] % nx - k[1] % nx, Math.floor(k[0] / nx) - Math.floor(k[1] / nx));
    for (const s of [0, 1]) { if (!links.has(k[s])) links.set(k[s], []); links.get(k[s]).push({ to: k[1 - s], len, c, from: e[s], end: e[1 - s] }); } };
  water.crossings.forEach(link);
  // one leg from A to B → { raw: its cells, segs: [{ pts, cross }] } or null; mode: { grade, low: over low ground too, wade: through river water (only to find the
  // place of a crossing), squeeze: past buildings that leave no free cell between them, own: no major river }; goal(k): ends at the first such cell instead of B
  const plan = (A, B, { grade: maxGrade, low: lowToo = false, wade = false, own = false, squeeze = false, links: linked = true, goal = null }) => {
    const s = nearestOK(A, 12, lowToo), g = goal ? nx * nz : nearestOK(B, 12, lowToo); if (s < 0 || g < 0) return null; const gi = g % nx, gj = Math.floor(g / nx);
    const pass = k => !bad[k] || (lowToo && low[k] === 1) || (wade && wet[k]) || (squeeze && tight[k]);
    const raw = gridAStar(goal ? N + 1 : N, s, g, (k, push) => { const i = k % nx, j = Math.floor(k / nx);
      if (goal && goal(k)) { push(g, 0); return; }
      if (linked) for (const l of links.get(k) || []) if (!own || !isMajorAt(l.c)) push(l.to, l.len);
      for (const [di, dj, len] of dirs) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const nk = b * nx + a, w = bad[nk] && !(lowToo && low[nk] === 1);
        if (!pass(nk)) continue;
        const mid = (j + Math.round(dj / 2)) * nx + (i + Math.round(di / 2)); if (len > 1.5 && !pass(mid) && !(lowToo && low[mid] === 2)) continue;
        const grade = w && !tight[nk] ? 0 : Math.abs(PH[nk] - PH[k]) / (len * pc); if (grade > maxGrade) continue;
        push(nk, len * (1 + opts.gradeCost * grade * grade) * (used[nk] ? opts.reuse : 1) * (bad[nk] ? 12 : 1)); } },
      goal ? () => 0 : k => Math.hypot(k % nx - gi, Math.floor(k / nx) - gj) * opts.reuse, 16 * N * N);   // (the helper counts a cell again each time a shorter way to it turns up)
    if (!raw) return null; if (goal) raw.pop();
    // cut into its pieces at the crossings it takes
    const segs = [], ends = goal ? cc(raw.at(-1)) : B; let from = A, q0 = 0;
    const piece = (a, b, cells) => { let pts = cells.map(cc); if (pts.length < 2) pts = [a, b]; pts[0] = { x: a.x, z: a.z }; pts[pts.length - 1] = { x: b.x, z: b.z }; segs.push({ pts: smoothed(pts), cross: false }); };
    for (let q = 0; q + 1 < raw.length; q++) { const l = (links.get(raw[q]) || []).find(l => l.to === raw[q + 1] && l.len > 2.3); if (!l) continue;
      piece(from, l.from, raw.slice(q0, q + 1)); segs.push({ pts: [l.from, l.end], cross: true, crossing: l.c.id }); from = l.end; q0 = q + 1; }
    piece(from, ends, raw.slice(q0));
    return { raw, segs, low: lowToo, end: ends };
  };
  const smoothed = pts => { for (let it = 0; it < 3; it++) { const o = [pts[0]]; for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1];   // Chaikin smoothing
    o.push({ x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 }, { x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 }); } o.push(pts[pts.length - 1]); pts = o; } return pts; };
  const isMajorAt = c => { let b = 0, d = Infinity; c.river.line.forEach((p, i) => { const e = Math.hypot(p.x - c.cx, p.z - c.cz); if (e < d) { d = e; b = i; } }); return isMajor(c.river, b); };
  const g1 = { grade: opts.maxGrade }, g2 = { grade: opts.maxGrade * 2 }, g2low = { ...g2, low: true };
  // on foot all the way first (a gentle way far round over some bridge is no better than a short, steeper one); over the crossings there are where
  // nothing else leads there, or where the way round the water is much longer
  const length = W => W.segs.reduce((s, g) => { for (let i = 1; i < g.pts.length; i++) s += Math.hypot(g.pts[i].x - g.pts[i - 1].x, g.pts[i].z - g.pts[i - 1].z); return s; }, 0);
  const dry = (A, B, own = false) => { const no = { own, links: false }, W = plan(A, B, { ...g1, ...no }) || plan(A, B, { ...g2, ...no }) || plan(A, B, { ...g2low, ...no }), L = W && length(W); if (W && (!links.size || L < KC.detour * Math.hypot(A.x - B.x, A.z - B.z) + 20)) return W;
    const X = links.size ? plan(A, B, { ...g1, own }) || plan(A, B, { ...g2, own }) : null; if (X && (!W || length(X) < L / KC.detour)) return X; return W || plan(A, B, { ...g2low, own }); };

  /* ---------- a crossing laid where a road needs one ---------- */
  const placed = [], G = { h: Wd.heightAt, wl: Wd.waterLevelAt, stop: (x, z) => x < ox + 4 || z < oz + 4 || x > ox + sx - 4 || z > oz + sz - 4 || !!water.lakeAt(x, z, 1) || !!opts.bad?.(x, z) };
  const nameOf = road => { const base = (road.id || 'road') + '-crossing'; let id = base, n = 2; while (water.crossings.some(c => c.id === id)) id = base + '-' + n++; return id; };
  // the ford at a point of river R, its two ends dry and free; or null
  const fordAt = (R, x, z, id) => { const c = { ...snapCrossing([R], { id, type: 'ford', at: { x, z } }, { ford: opts.ford, waterBase: 0 }), laid: false };
    for (const e of crossingEnds(c)) for (const l of [0, 1.5, -1.5]) { const px = e.x + c.tx * l, pz = e.z + c.tz * l, up = G.h(px, pz) - G.wl(px, pz); if (G.stop(px, pz) || up < .3 || up > KC.fordBank) return null; }
    return c; };
  const forget = c => { for (const [k, L] of links) { const M = L.filter(l => l.c !== c); if (M.length) links.set(k, M); else links.delete(k); } };
  // the way from A to B over a crossing not there yet: a wading way shows where; the crossings tried at 4-unit steps along the river from there
  const over = (A, B, road, own, depth = 0) => {
    const w = plan(A, B, { grade: Infinity, low: true, wade: true, own }); if (!w) return null;   // (whatever the banks' slope: a bridge spans them)
    const pts = w.segs.flatMap(s => s.cross ? [] : s.pts); let at = null; for (const R of water.rivers) for (const c of lineCrossings(pts, R.line)) if (!at || c.ia + c.ta < at.ia + at.ta) at = { ...c, R };
    if (!at || (own && isMajor(at.R, at.ib))) return null;
    const major = isMajor(at.R, at.ib), id = nameOf(road), seen = new Set(); let fails = 0;
    const line = at.R.line, arc = [0]; for (let i = 1; i < line.length; i++) arc.push(arc[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
    const s0 = arc[at.ib] + at.tb * (arc[at.ib + 1] - arc[at.ib]), on = s => { let i = 0; while (i < line.length - 2 && arc[i + 1] < s) i++; const t = clamp((s - arc[i]) / (arc[i + 1] - arc[i] || 1), 0, 1); return { x: lerp(line[i].x, line[i + 1].x, t), z: lerp(line[i].z, line[i + 1].z, t), i }; };
    for (const bridge of major ? [true] : [false, true]) for (let n = 0; n <= 2 * KC.tries && fails < 6; n++) { const s = s0 + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * KC.step; if (s < 1 || s > arc.at(-1) - 1) continue; const p = on(s); if (!bridge && isMajor(at.R, p.i)) continue;
      if ((water.none || []).some(q => Math.hypot(q.x - p.x, q.z - p.z) < KC.none)) continue;
      const c = bridge ? bridgeAcross(at.R, p.x, p.z, G, KC, { id, deckHalf: opts.deckHalf }) : fordAt(at.R, p.x, p.z, id); if (!c) continue;
      link(c); const e = crossingEnds(c), near = riversBetween([at.R], A, e[0]).length ? 1 : 0, first = dry(A, e[near], own); if (!first) { forget(c); fails++; continue; }
      water.crossings.push(c); const rest = dry(e[near], B, own) || (depth < 4 ? over(e[1 - near], B, road, own, depth + 1) : null);
      if (!rest) { water.crossings.splice(water.crossings.indexOf(c), 1); forget(c); fails++; continue; }
      placed.push(c); const mid = { raw: [], segs: [{ pts: [e[near], e[1 - near]], cross: true, crossing: c.id }], end: e[1 - near] };
      return dry(A, B, own) || { raw: [...first.raw, ...rest.raw], segs: [...first.segs, ...(rest.segs.some(q => q.crossing === c.id) ? [] : mid.segs), ...rest.segs], low: true, end: rest.end }; }
    return null;
  };

  const crossingOf = id => water.crossings.find(c => c.id === id);
  const resolve = (tok, prevP, prevTok, nextTok) => {
    if (typeof tok !== 'string') return [{ p: tok }];
    if (tok.startsWith('crossing:')) { const c = crossingOf(tok.slice(9)); if (!c) return null;
      const [a, b] = c.ends || (hl => [{ x: c.cx + c.ax * hl, z: c.cz + c.az * hl }, { x: c.cx - c.ax * hl, z: c.cz - c.az * hl }])(c.hl ?? c.hw + 3.5);
      const first = !prevP || Math.hypot(a.x - prevP.x, a.z - prevP.z) <= Math.hypot(b.x - prevP.x, b.z - prevP.z) ? a : b;
      return [{ p: first, cross: true, crossing: c }, { p: first === a ? b : a }]; }
    return opts.resolve?.(tok, prevP, prevTok, nextTok) || null;
  };
  const paths = [], problems = [], stranded = [];
  const take = (road, W) => { const no = roads.indexOf(road) + 1; for (const k of W.raw) if (k < nx * nz) { used[k] = 1; if (!byRoad[k]) byRoad[k] = no; }
    for (const s of W.segs) paths.push({ road: road.id, pts: s.pts, cross: s.cross, ...(s.crossing ? { crossing: s.crossing } : {}), ...(W.low && !s.cross ? { low: true } : {}), ...(road.access ? { access: road.access } : {}) }); };
  const where = p => `${p.x.toFixed(0)}, ${p.z.toFixed(0)}`;
  // an access road: along the way drawn as far as that stays on the site's bank, then to the nearest road or settlement there
  const access = road => {
    const no = roads.indexOf(road) + 1; let items = [], prevTok = null; const start = resolve(road.via[0].split('/')[0] + '/entrance', null, null, null) || resolve(road.via[0], null, null, road.via[1]); if (!start) return;
    items = start; prevTok = road.via[0]; const lead = []; for (let q = 0; q + 1 < items.length; q++) lead.push({ raw: [], segs: [{ pts: [items[q].p, items[q + 1].p], cross: true }] });
    const E = items.at(-1).p, legs = []; let at = E, done = false;
    for (let ti = 1; ti < road.via.length; ti++) { const tok = road.via[ti]; if (typeof tok === 'string' && tok.split('/')[0] === road.access) continue;
      const r = resolve(tok, at, prevTok, road.via[ti + 1]); prevTok = tok; if (!r) { problems.push(`road ${road.id || '?'}: unknown point "${tok}"`); continue; }
      if (r.some(q => q.crossing && isMajorAt(q.crossing)) || riversBetween(water.rivers, at, r[0].p, true).length) break;
      const W = dry(at, r[0].p, true) || over(at, r[0].p, road, true); if (!W) break; legs.push(W);
      for (let q = 0; q + 1 < r.length; q++) legs.push({ raw: [], segs: [{ pts: [r[q].p, ...(r[q].via || []), r[q + 1].p], cross: true, ...(r[q].crossing ? { crossing: r[q].crossing.id } : {}) }] });
      at = r.at(-1).p; if (ti === road.via.length - 1) done = true; }
    if (!done && legs.length && at !== E) { const k = nearestOK(at); done = k >= 0 && byRoad[k] > 0 && byRoad[k] !== no; }
    if (!done) {   // the nearest road, else the nearest settlement, on this bank
      const mine = new Set(legs.flatMap(l => l.raw)), join = { goal: k => byRoad[k] > 0 && byRoad[k] !== no && !mine.has(k), own: true };
      let W = plan(at, null, { ...g1, ...join }) || plan(at, null, { ...g2low, ...join }), far = W ? W.raw.length * pc : Infinity;
      for (const s of (opts.settlements || []).map(q => ({ q, d: Math.hypot(q.x - at.x, q.z - at.z) })).sort((a, b) => a.d - b.d).slice(0, 4)) { if (s.d >= far || riversBetween(water.rivers, at, s.q, true).length) continue;
        const r = resolve(s.q.id, at, road.via[0], null), X = r && (dry(at, r[0].p, true) || over(at, r[0].p, road, true)); if (!X || X.raw.length * pc >= far) continue; W = X; far = X.raw.length * pc; W.after = r; }
      if (!W) { stranded.push(road.access); problems.push(`site ${road.access}: no road or settlement can be reached on its own bank without crossing a major river, so it gets no access road (${road.id || '?'})`); return; }
      legs.push(W); if (W.after) for (let q = 0; q + 1 < W.after.length; q++) legs.push({ raw: [], segs: [{ pts: [W.after[q].p, ...(W.after[q].via || []), W.after[q + 1].p], cross: true }] }); }
    for (const W of [...lead, ...legs]) take(road, W);
  };
  for (const road of roads) {
    if (road.access) { access(road); continue; }
    const items = []; let prevTok = null;
    for (const [ti, tok] of road.via.entries()) { const r = resolve(tok, items.length ? items[items.length - 1].p : null, prevTok, road.via[ti + 1]); prevTok = tok;
      if (!r) { problems.push(`road ${road.id || '?'}: unknown point "${tok}"`); continue; } items.push(...r); }
    for (let q = 0; q < items.length - 1; q++) { const A = items[q].p, B = items[q + 1].p;
      if (items[q + 1].cont && A === B) continue;   // the road goes on from where it is
      if (items[q].cross) { paths.push({ road: road.id, pts: [A, ...(items[q].via || []), B], cross: true, ...(items[q].crossing ? { crossing: items[q].crossing.id } : {}) }); continue; }
      // the last two: steeper than a road should be, but dry; squeezed between a site's buildings, too close for this grid
      const W = dry(A, B) || over(A, B, road, false) || plan(A, B, { grade: Infinity, low: true }) || plan(A, B, { grade: Infinity, low: true, squeeze: true });
      if (W) take(road, W); else problems.push(`road ${road.id || '?'}: no way from ${where(A)} to ${where(B)} without going through water`); }
  }
  // the beds of the fords laid here
  for (const c of placed) if (c.type === 'ford') stampFord(Wd, c, opts.ford);
  // sample + smooth each road's centreline height, then cut & fill the terrain under it
  for (const P of paths) { if (P.cross) continue;
    let hs = P.pts.map(p => Wd.heightAt(p.x, p.z));
    for (let it = 0; it < 6; it++) hs = hs.map((h, q) => q === 0 || q === hs.length - 1 ? h : (hs[q - 1] + h * 2 + hs[q + 1]) / 4);
    P.hs = P.low ? hs.map((h, q) => Math.max(h, Wd.waterLevelAt(P.pts[q].x, P.pts[q].z) + .55)) : hs; }
  // never a dam: the ground under water is not raised, beside a crossing neither
  const wetAt = (k, x, z) => TH[k] < Wd.waterLevelAt(x, z) + .05;
  const R = opts.halfWidth, X = k => vx(k % VNX), Z = k => vz(Math.floor(k / VNX));
  for (const P of paths) if (P.cross) Wd.rasterLine(P.pts, R + 1.6, (k, d) => { if (TH[k] > Wd.waterLevelAt(X(k), Z(k)) + .2) TPM[k] = Math.max(TPM[k], 1 - smooth(R * .8, R + 1.6, d)); });   // colour the dry approaches of crossings
  for (const P of paths) { if (P.cross) continue;
    Wd.rasterLine(P.pts, R + 4, (k, d, s, t) => { const m = 1 - smooth(R * .8, R + 3.8, d), target = lerp(P.hs[s], P.hs[s + 1], t) - .12, keep = opts.keep ? opts.keep(X(k), Z(k)) : 1;   // never flatten the ramparts, ditches or moats
      const h = lerp(TH[k], target, m * .9 * keep); if (h > TH[k] && wetAt(k, X(k), Z(k))) return; TH[k] = h; TCUT[k] = Math.max(TCUT[k], m * keep); const pm = 1 - smooth(R * .8, R + 1.6, d); if (pm > TPM[k]) TPM[k] = pm; }); }   // wide blend for the banks, narrow strip for the colour
  return { paths, placed, problems, stranded };
}
