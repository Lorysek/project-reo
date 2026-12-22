// Roads (ARCHITECTURE-WORLD.md §2.2 pass 4): planned over the terrain with a slope-aware A* on a 2-unit grid. Steep grades are
// forbidden, so roads wind around slopes and climb in serpentines; later roads prefer the cells of earlier ones. The centre line
// is smoothed (Chaikin), its height smoothed, and the terrain cut and filled under it (TH, TCUT) with a path mask for the colours
// (TPM). A road's `via` list holds world points and anchor names: 'crossing:<id>' (over that bridge or ford, from the side the road
// comes from), and the names the sites resolve (`resolve`: gates, a market, a court). Where a road has to cross a river without a
// crossing, it is planned through the water and the crossing point is reported (`found`), to be placed as a bridge or ford.
import { clamp, lerp, smooth } from '../utils/math.js';
import { gridAStar } from '../nav/astar.js';
import { lineCrossings } from './geom.js';

// opts: { cell, halfWidth, maxGrade, gradeCost, reuse, water (worldgen/water.js), resolve(token, prevPoint, prevToken, nextToken) → [{ p, cross?, via?, cont? }] | null
//           (cross: straight on to the next point, over the ground as it is; via: through these points, a town's street; cont: p is the point the road is at),
//         bad(x, z) → true where a road must not go (buildings, walls), keep(x, z) → 0…1 (1: cut & fill allowed; 0 on earthworks) }
export function planRoads(Wd, roads, opts) {
  const { sx, sz, ox, oz, TH, TPM, TCUT, VNX, vx, vz } = Wd, pc = opts.cell, nx = Math.round(sx / pc), nz = Math.round(sz / pc), N = Math.max(nx, nz);
  const ccx = i => ox + (i + .5) * pc, ccz = j => oz + (j + .5) * pc;
  const PH = new Float32Array(nx * nz), bad = new Uint8Array(nx * nz), wet = new Uint8Array(nx * nz), used = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = ccx(i), z = ccz(j), k = j * nx + i; PH[k] = Wd.heightAt(x, z);
    const under = PH[k] < Wd.waterLevelAt(x, z) + .6;
    if (under || i === 0 || j === 0 || i === nx - 1 || j === nz - 1 || opts.bad?.(x, z)) bad[k] = 1;
    if (under && !opts.bad?.(x, z) && i > 0 && j > 0 && i < nx - 1 && j < nz - 1 && Wd.sampleV(Wd.TRD, x, z) < 900 && !opts.water.lakeAt(x, z, 0)) wet[k] = 1; }   // river water (not a lake): a crossing is possible
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]].map(([a, b]) => [a, b, Math.hypot(a, b)]);
  const ci = v => clamp(Math.floor((v - ox) / pc), 0, nx - 1), cj = v => clamp(Math.floor((v - oz) / pc), 0, nz - 1);
  const nearestOK = (i, j) => { for (let r = 0; r < 12; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < nz && !bad[b * nx + a]) return b * nx + a; } return j * nx + i; };
  const plan = (A, B, maxGrade, wading = false) => {
    const s = nearestOK(ci(A.x), cj(A.z)), g = nearestOK(ci(B.x), cj(B.z)), gi = g % nx, gj = Math.floor(g / nx);
    const raw = gridAStar(N, s, g, (k, push) => { const i = k % nx, j = Math.floor(k / nx);
      for (const [di, dj, len] of dirs) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const nk = b * nx + a, w = wading && wet[nk];
        if (bad[nk] && !w) continue;
        if (len > 1.5 && bad[(j + Math.round(dj / 2)) * nx + (i + Math.round(di / 2))] && !(wading && wet[(j + Math.round(dj / 2)) * nx + (i + Math.round(di / 2))])) continue;
        const grade = w ? 0 : Math.abs(PH[nk] - PH[k]) / (len * pc); if (grade > maxGrade) continue;
        push(nk, len * (1 + opts.gradeCost * grade * grade) * (used[nk] ? opts.reuse : 1) * (w ? 12 : 1)); } },
      k => Math.hypot(k % nx - gi, Math.floor(k / nx) - gj) * opts.reuse);
    if (!raw) return null;
    let pts = raw.map(k => ({ x: ccx(k % nx), z: ccz(Math.floor(k / nx)) })); pts[0] = { ...A }; pts[pts.length - 1] = { ...B };
    for (const k of raw) used[k] = 1;
    for (let it = 0; it < 3; it++) { const o = [pts[0]]; for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1];   // Chaikin smoothing
      o.push({ x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 }, { x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 }); } o.push(pts[pts.length - 1]); pts = o; }
    return pts;
  };
  const crossingOf = id => opts.water.crossings.find(c => c.id === id);
  const resolve = (tok, prevP, prevTok, nextTok) => {
    if (typeof tok !== 'string') return [{ p: tok }];
    if (tok.startsWith('crossing:')) { const c = crossingOf(tok.slice(9)); if (!c) return null;
      const hl = c.hl ?? c.hw + 3.5, a = { x: c.cx + c.ax * hl, z: c.cz + c.az * hl }, b = { x: c.cx - c.ax * hl, z: c.cz - c.az * hl };
      const first = !prevP || Math.hypot(a.x - prevP.x, a.z - prevP.z) <= Math.hypot(b.x - prevP.x, b.z - prevP.z) ? a : b;
      return [{ p: first, cross: true }, { p: first === a ? b : a }]; }
    return opts.resolve?.(tok, prevP, prevTok, nextTok) || null;
  };
  const paths = [], found = [], problems = [];
  for (const road of roads) {
    const items = []; let prevTok = null;
    for (const [ti, tok] of road.via.entries()) { const r = resolve(tok, items.length ? items[items.length - 1].p : null, prevTok, road.via[ti + 1]); prevTok = tok;
      if (!r) { problems.push(`road ${road.id || '?'}: unknown point "${tok}"`); continue; } items.push(...r); }
    for (let q = 0; q < items.length - 1; q++) { const A = items[q].p, B = items[q + 1].p;
      if (items[q + 1].cont && A === B) continue;   // the road goes on from where it is
      if (items[q].cross) { paths.push({ road: road.id, pts: [A, ...(items[q].via || []), B], cross: true }); continue; }
      let pts = plan(A, B, opts.maxGrade) || plan(A, B, opts.maxGrade * 2);
      if (!pts && (pts = plan(A, B, opts.maxGrade * 2, true))) for (const R of opts.water.rivers) for (const c of lineCrossings(pts, R.line))
        found.push({ road: road.id, x: c.x, z: c.z, river: R.id, type: R.cls === 'major' || (R.line[c.ib].w ?? 0) >= 6 ? 'bridge' : 'ford' });
      paths.push({ road: road.id, pts: pts || [A, B], cross: false }); }
  }
  // sample + smooth each road's centreline height, then cut & fill the terrain under it
  for (const P of paths) { if (P.cross) continue;
    let hs = P.pts.map(p => Wd.heightAt(p.x, p.z));
    for (let it = 0; it < 6; it++) hs = hs.map((h, q) => q === 0 || q === hs.length - 1 ? h : (hs[q - 1] + h * 2 + hs[q + 1]) / 4);
    P.hs = hs; }
  const R = opts.halfWidth, X = k => vx(k % VNX), Z = k => vz(Math.floor(k / VNX));
  for (const P of paths) if (P.cross) Wd.rasterLine(P.pts, R + 1.6, (k, d) => { if (TH[k] > Wd.waterLevelAt(X(k), Z(k)) + .2) TPM[k] = Math.max(TPM[k], 1 - smooth(R * .8, R + 1.6, d)); });   // colour the dry approaches of crossings
  for (const P of paths) { if (P.cross) continue;
    Wd.rasterLine(P.pts, R + 4, (k, d, s, t) => { const m = 1 - smooth(R * .8, R + 3.8, d), target = lerp(P.hs[s], P.hs[s + 1], t) - .12, keep = opts.keep ? opts.keep(X(k), Z(k)) : 1;   // never flatten the ramparts, ditches or moats
      TH[k] = lerp(TH[k], target, m * .9 * keep); TCUT[k] = Math.max(TCUT[k], m * keep); const pm = 1 - smooth(R * .8, R + 1.6, d); if (pm > TPM[k]) TPM[k] = pm; }); }   // wide blend for the banks, narrow strip for the colour
  return { paths, found, problems };
}
