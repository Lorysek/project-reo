// Footpaths planned with a slope-aware A* and cut into the terrain.
import { clamp, lerp, smooth } from '../utils/math.js';
import { HALF, LAY, NX, VX, VZ, W } from './constants.js';
import { BRIDGE, COURT_RECTS, FORD, GARDEN, GATES, HOUSES, ringInfo, toLocal } from './layout.js';
import { TH, TPM, TV, heightAt, rasterLine, vx } from './heightmap.js';
import { gridAStar } from '../nav/astar.js';
import { TCUT } from './rockFaces.js';
import { LGATES, LR, lhotaInfo } from './lhotaLayout.js';
import { waterLevelAt } from './waterLevel.js';
import { LCOURT_GATE, LMARKET, LRECTS, courtFenceIn } from './lhotaTown.js';

/* =====================================================================
   PATHS — planned over the terrain with a slope-aware A*: steep grades
   are forbidden, so paths wind around slopes and climb in serpentines.
   ===================================================================== */
export const PATHS = [];
export function planPaths() {
  const n = Math.round(W.size / W.pathGridCell), pc = W.size / n, cc = i => -HALF + (i + .5) * pc;
  const PH = new Float32Array(n * n), bad = new Uint8Array(n * n), used = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = cc(i), z = cc(j), k = j * n + i; PH[k] = heightAt(x, z);
    if (PH[k] < waterLevelAt(x, z) + .6 || i === 0 || j === 0 || i === n - 1 || j === n - 1) bad[k] = 1;
    for (const h of HOUSES) { const [lx, lz] = toLocal(x, z, h.x, h.z, h.ry); if (Math.abs(lx) < h.w / 2 + 1.2 && Math.abs(lz) < h.d / 2 + 1.2) bad[k] = 1; }
    for (const r of COURT_RECTS) { const [lx, lz] = toLocal(x, z, r.x, r.z, r.rot); if (Math.abs(lx) < r.hw + 1 && Math.abs(lz) < r.hd + 1) bad[k] = 1; }
    { const [lx, lz] = toLocal(x, z, GARDEN.x, GARDEN.z, GARDEN.rot); if (Math.abs(lx) < GARDEN.w / 2 + 1 && Math.abs(lz) < GARDEN.d / 2 + 1) bad[k] = 1; }
    { const s = ringInfo(x, z).s; if (s > -3.4 && s < 5) bad[k] = 1; }   // rampart & ditch: paths only pass through the gates
    { const s = lhotaInfo(x, z).s; if (s > LR.rampart[0] - .8 && s < LR.lip + .6) bad[k] = 1; }   // Lhota's rampart & moat: only over the bridges
    if (courtFenceIn(x, z, 1.2)) bad[k] = 1;                           // the princely court's enclosure (its street ends at the gate)
    for (const r of LRECTS) { const [lx, lz] = toLocal(x, z, r.x, r.z, r.rot); if (Math.abs(lx) < r.hw + 1 && Math.abs(lz) < r.hd + 1) bad[k] = 1; } }
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]].map(([a, b]) => [a, b, Math.hypot(a, b)]);
  const cellOfP = v => clamp(Math.floor((v + HALF) / pc), 0, n - 1);
  const nearestOK = (i, j) => { for (let r = 0; r < 12; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < n && b < n && !bad[b * n + a]) return b * n + a; } return j * n + i; };
  const plan = (A, B, maxGrade) => {
    const s = nearestOK(cellOfP(A.x), cellOfP(A.z)), g = nearestOK(cellOfP(B.x), cellOfP(B.z)), gi = g % n, gj = Math.floor(g / n);
    const raw = gridAStar(n, s, g, (k, push) => { const i = k % n, j = Math.floor(k / n);
      for (const [di, dj, len] of dirs) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= n || b >= n) continue; const nk = b * n + a; if (bad[nk]) continue;
        if (len > 1.5 && bad[(j + Math.round(dj / 2)) * n + (i + Math.round(di / 2))]) continue;
        const grade = Math.abs(PH[nk] - PH[k]) / (len * pc); if (grade > maxGrade) continue;
        push(nk, len * (1 + LAY.pathGradeCost * grade * grade) * (used[nk] ? LAY.pathReuse : 1)); } },
      k => Math.hypot(k % n - gi, Math.floor(k / n) - gj) * LAY.pathReuse);
    if (!raw) return null;
    let pts = raw.map(k => ({ x: cc(k % n), z: cc(Math.floor(k / n)) })); pts[0] = { ...A }; pts[pts.length - 1] = { ...B };
    for (const k of raw) used[k] = 1;
    for (let it = 0; it < 3; it++) { const o = [pts[0]]; for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1];   // Chaikin smoothing
      o.push({ x: a.x * .75 + b.x * .25, z: a.z * .75 + b.z * .25 }, { x: a.x * .25 + b.x * .75, z: a.z * .25 + b.z * .75 }); } o.push(pts[pts.length - 1]); pts = o; }
    return pts;
  };
  const resolve = (tok, prev) => {
    if (tok === 'VILLAGE') return [{ p: { x: VX, z: VZ } }];
    if (tok === 'GATE_A' || tok === 'GATE_B') { const g = GATES[tok === 'GATE_A' ? 0 : 1];   // straight through the tower and over the causeway
      return prev === 'VILLAGE' ? [{ p: g.inner, cross: true }, { p: g.outer }] : [{ p: g.outer, cross: true }, { p: g.inner }]; }
    if (tok === 'LHOTA_A' || tok === 'LHOTA_B') { const g = LGATES[tok === 'LHOTA_A' ? 0 : 1], fromInside = prev === 'LHOTA_MARKET' || prev === 'LHOTA_COURT';
      return fromInside ? [{ p: g.inner, cross: true }, { p: g.outer }] : [{ p: g.outer, cross: true }, { p: g.inner }]; }   // over the bridge, through the tower
    if (tok === 'LHOTA_MARKET') return [{ p: LMARKET }];
    if (tok === 'LHOTA_COURT') return [{ p: LCOURT_GATE }];
    if (tok === 'BRIDGE' || tok === 'FORD') { const X = tok === 'BRIDGE' ? BRIDGE : FORD; return [{ p: X.near, cross: true }, { p: X.far }]; }
    return [{ p: { x: NX(tok[0]), z: NX(tok[1]) } }];
  };
  for (const route of LAY.routes) {
    const items = route.flatMap((tok, i) => resolve(tok, route[i - 1]));
    for (let q = 0; q < items.length - 1; q++) { const A = items[q].p, B = items[q + 1].p;
      if (items[q].cross) { PATHS.push({ pts: [A, B], cross: true }); continue; }
      const pts = plan(A, B, LAY.pathMaxGrade) || plan(A, B, LAY.pathMaxGrade * 2) || [A, B];
      PATHS.push({ pts, cross: false }); }
  }
  // sample + smooth each path's centreline height, then cut & fill the terrain under it
  for (const P of PATHS) { if (P.cross) continue;
    let hs = P.pts.map(p => heightAt(p.x, p.z));
    for (let it = 0; it < 6; it++) hs = hs.map((h, q) => q === 0 || q === hs.length - 1 ? h : (hs[q - 1] + h * 2 + hs[q + 1]) / 4);
    P.hs = hs; }
  const R = LAY.pathHalfWidth;
  for (const P of PATHS) if (P.cross) rasterLine(P.pts, R + 1.6, (k, d) => { if (TH[k] > waterLevelAt(vx(k % TV), vx(Math.floor(k / TV))) + .2) TPM[k] = Math.max(TPM[k], 1 - smooth(R * .8, R + 1.6, d)); });   // colour the dry approaches of crossings
  for (const P of PATHS) { if (P.cross) continue;
    rasterLine(P.pts, R + 4, (k, d, s, t) => { const m = 1 - smooth(R * .8, R + 3.8, d), target = lerp(P.hs[s], P.hs[s + 1], t) - .12;
      const rs = ringInfo(vx(k % TV), vx(Math.floor(k / TV))).s, ls = lhotaInfo(vx(k % TV), vx(Math.floor(k / TV))).s;
      const keep = (1 - smooth(-5.5, -3.6, rs) * (1 - smooth(5, 7, rs))) * (1 - smooth(LR.rampart[0] - 2, LR.rampart[0] - .5, ls) * (1 - smooth(LR.lip, LR.lip + 2, ls)));   // never flatten the ramparts, ditch or moat
      TH[k] = lerp(TH[k], target, m * .9 * keep); TCUT[k] = Math.max(TCUT[k], m * keep); const pm = 1 - smooth(R * .8, R + 1.6, d); if (pm > TPM[k]) TPM[k] = pm; }); }   // wide blend for the banks, narrow strip for the colour
}
