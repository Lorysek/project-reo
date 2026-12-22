// What the sites leave in the walk grid (ARCHITECTURE-WORLD.md §2.2 pass 9), pure: the cells their buildings, fences, walls and props block, and
// the cells kept free of plants and rocks (occupied). The 3D builders (sites/build/) draw the same plans and mark nothing, so the game and
// the baker (worldgen/pipeline.js), which builds no meshes, get one walk grid. nav: worldgen/nav.js; g: { heightAt } on the finished ground.
// A new thing in a prefab that stands in the way: its geometry in the builder, its footprint here.
import { lerp } from '../utils/math.js';
import { runFace, stoneLine } from './stoneWall.js';

const TAU = Math.PI * 2;
const toWorld = (x0, z0, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (lx, lz) => [x0 + lx * c + lz * s, z0 - lx * s + lz * c]; };

// env: { heightAt, firePits: [{ site, x, z }] (data/settlements.json, in the world) }
export function markSite(nav, P, env) {
  if (P.prefab === 'village') markVillage(nav, P, env); else if (P.prefab === 'town') markTown(nav, P, env); else if (P.camp) markCamp(nav, P);
}

/* ---------- shared parts ---------- */
function firePit(nav, id, env) { for (const F of env.firePits || []) if (F.site === id) { nav.markBlocked(F.x, F.z, .9); nav.markOccupied(F.x, F.z, 1.5); } }
function landmarks(nav, P) { for (const L of P.landmarks || []) { nav.markRect(L.x, L.z, L.w / 2 + .35, L.d / 2 + .35, L.ry); nav.markOccupied(L.x, L.z, Math.max(L.w, L.d) / 2 + 1.5); } }
const granary = (nav, p) => nav.markRect(p.x, p.z, 1.35, 1.35, p.ry, .1);
function well(nav, w) { nav.markBlocked(w.x, w.z, 1.05); nav.markOccupied(w.x, w.z, 1.6); }
// a fenced garden: its fence with the gap on side `gap`, nothing grows inside but its own beds
function garden(nav, G, gap) {
  const { w, d } = G, corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]], toW = toWorld(G.x, G.z, G.rot);
  for (let si = 0; si < 4; si++) { const [x0, z0] = corners[si], [x1, z1] = corners[(si + 1) % 4];
    for (let t = 0; t <= 1; t += .05) { if (si === gap && t > .3 && t < .7) continue; const [x, z] = toW(lerp(x0, x1, t), lerp(z0, z1, t)); nav.markBlocked(x, z, .2); } }
  for (let lx = -w / 2; lx <= w / 2; lx += .5) for (let lz = -d / 2; lz <= d / 2; lz += .5) { const [x, z] = toW(lx, lz); nav.markOccupied(x, z, .5); }
}
// the princely court: the house, the porch's posts, the yard's wattle fence with its gateway, the banner pole, the granary, the shed
function court(nav, K) {
  const L = K.len, Wd = K.wid, pl = L * K.porchLen, pz1 = Wd / 2 + K.porch, at = (x, z) => { const q = K.toW(x, z); nav.markBlocked(q.x, q.z, .2); };
  { const c0 = K.toW(0, 0); nav.markRect(c0.x, c0.z, L / 2 + .45, Wd / 2 + .45, K.ry); }
  for (const px of [-pl / 2 + .3, -pl / 6, pl / 6, pl / 2 - .3]) at(px, pz1 - .25);
  const z1 = K.yard1, hw = K.yardHalf, g = K.yardGate, fence = (x0, zA, x1, zB) => { const len = Math.hypot(x1 - x0, zB - zA); for (let t = 0; t <= 1; t += .5 / len) at(lerp(x0, x1, t), lerp(zA, zB, t)); };
  fence(-hw, pz1, -hw, z1); fence(hw, pz1, hw, z1); fence(-hw, z1, -g, z1); fence(g, z1, hw, z1); at(g + 1.2, z1 + .6);
  granary(nav, K.granaryP); nav.markRect(K.shedP.x, K.shedP.z, 2.1, 1.5, K.shedP.ry, .1);
}
// the cells of a ring's earthworks: s0 … s1 across it, where wall(angle)
function earthworks(nav, P, reach, s0, s1, wall) {
  nav.forCircle(P.x, P.z, reach, k => { const I = P.ring.info(nav.atX(k % nav.nx), nav.atZ(Math.floor(k / nav.nx))); if (I.s > s0 && I.s < s1 && wall(I.a)) nav.occupied[k] = 1; }); }

/* ---------- a village ---------- */
function markVillage(nav, V, env) {
  for (const H of V.houses) { if (H.type === 'workshop') nav.markRect(H.x, H.z, H.w / 2 + .3, H.d / 2 + .3, H.ry); else if (H.type === 'granary') granary(nav, H); else nav.markRect(H.x, H.z, H.w / 2 + .35, H.d / 2 + .35, H.ry); }
  if (V.court) court(nav, V.court);
  if (V.palisade) { const R = V.ring, KR = V.K.ring, wall = a => V.sideAt(a).wall > .5;
    for (let a = 0; a < TAU; a += KR.postSpacing / R.R(a)) { const p = R.point(a); if (!wall(a) || R.info(p.x, p.z).lat < KR.towerHalf + .12) continue; nav.markBlocked(p.x, p.z, .3); }
    earthworks(nav, V, R.reach + 6, -3.4, 4.8, wall); }
  if (V.well) well(nav, V.well); firePit(nav, V.id, env);
  for (const p of V.logStacks) nav.markRect(p.x, p.z, .95, .8, p.ry, .1);
  for (const G of V.gardens) garden(nav, G, 3);
  for (const F of V.fields) { const toW = toWorld(F.x, F.z, F.ry); for (let lx = -F.w / 2; lx <= F.w / 2; lx += .5) for (let lz = -F.d / 2; lz <= F.d / 2; lz += .5) { const [x, z] = toW(lx, lz); nav.markOccupied(x, z, .5); } }
  for (const [x, z] of V.dummies) { nav.markBlocked(x, z, .45); nav.markOccupied(x, z, 1.2); }
  nav.markOccupied(V.x, V.z, 4); landmarks(nav, V);
}

/* ---------- a town ---------- */
function markTown(nav, T, env) {
  const LR = T.K.ring, wall = a => T.sideAt(a).wall > .5, half = T.K.bothBanks.corner.half;
  if (T.wall === 'stone') stoneWall(nav, T, env.heightAt);
  else { const P = LR.posts, turnIn = a => { const v = Math.hypot(1, (T.ring.R(a + 1e-3) - T.ring.R(a - 1e-3)) / 2e-3 / T.ring.R(a)); return v > P.steep ? v : 1; };
    for (let a = 0; a < TAU; a += P.spacing / T.ring.R(a) / turnIn(a)) { const p = T.ring.point(a);
      if (!wall(a) || T.ring.info(p.x, p.z).lat < LR.towerHalf + .12 || (T.corners || []).some(q => Math.hypot(q.x - p.x, q.z - p.z) < half - .1)) continue; nav.markBlocked(p.x, p.z, .32); } }
  if (T.court) { const F = T.K.court.fence, gate = T.court.gateIn, n = Math.round(TAU * Math.sqrt((F.rx * F.rx + F.rz * F.rz) / 2) / F.posts.spacing);   // the court's own palisade
    for (let i = 0; i < n; i++) { const p = T.court.fenceAt(i / n * TAU); if (Math.hypot(p.x - gate.x, p.z - gate.z) >= F.gateHalf + .05) nav.markBlocked(p.x, p.z, .3); }
    for (const t of [-1, 1]) { const q = T.court.toW(t * F.gateHalf, F.cz + F.rz); nav.markBlocked(q.x, q.z, .2); } }
  if (T.net) rows(nav, T);
  for (const H of T.houses) if (!H.soft) nav.markRect(H.x, H.z, H.w / 2 + .35, H.d / 2 + .35, H.ry);
  for (const W of T.workshops) nav.markRect(W.x, W.z, W.w / 2 + .3, W.d / 2 + .3, W.ry);
  for (const S of T.stalls) nav.markRect(S.x, S.z, S.w / 2 + .3, S.d / 2 + .35, S.ry);
  if (T.well) well(nav, T.well);
  for (const p of T.pits) { nav.markBlocked(p.x, p.z, 1.05); nav.markOccupied(p.x, p.z, 1.5); }
  for (const w of T.woodpiles) nav.markRect(w.x, w.z, 1, .8, w.ry, .1);
  for (const G of T.gardens) garden(nav, G, 2);
  if (T.cart) nav.markRect(T.cart.x, T.cart.z, .9, 1.9, T.cart.ry, .1);
  if (T.court) court(nav, T.court);
  firePit(nav, T.id, env); landmarks(nav, T);
  const keep = k => { nav.occupied[k] = 1; };
  if (T.net) for (const w of T.net.ways) for (let i = 0; i + 1 < w.pts.length; i++) nav.forCircle((w.pts[i].x + w.pts[i + 1].x) / 2, (w.pts[i].z + w.pts[i + 1].z) / 2, w.hw[i] + .4, keep);   // the streets
  if (T.market) nav.forCircle(T.market.x, T.market.z, T.market.r - 1.5, keep);   // the bare market square
  earthworks(nav, T, T.ring.reach + LR.lip + 2, LR.rampart[0] - .5, LR.lip + .5, wall);   // the earthworks and the moat
}
// a town on streets: its rows of houses, the yards behind them, the towers where the wall meets the river
function rows(nav, T) {
  for (const H of T.houses) if (H.soft) { nav.markRect(H.x, H.z, H.w / 2, H.d / 2, H.ry); for (const e of [.5, 1.2]) nav.markOccupied(H.x + Math.sin(H.ry) * (H.d / 2 + e), H.z + Math.cos(H.ry) * (H.d / 2 + e), .9); }   // no bush before the door
  for (const Q of T.sheds) nav.markRect(Q.x, Q.z, Q.w / 2, Q.d / 2, Q.ry, .1);
  for (const Y of T.yards) { if (Y.what === 'garden') continue; const toW = toWorld(Y.x, Y.z, Y.ry); for (let t = -1; t <= 1; t += .1) nav.markBlocked(...toW(t * Y.w / 2, -Y.d / 2), .12); }
  for (const Q of T.closers) { const c = Math.cos(Q.ry), s = Math.sin(Q.ry); for (let t = -.5; t <= .5; t += .1) nav.markBlocked(Q.x + t * Q.w * c, Q.z - t * Q.w * s, .15); }
  const h = T.K.bothBanks.corner.half; for (const q of T.corners) nav.markRect(q.x, q.z, h + .15, h + .15, q.ry);
}
// the dry-stone wall's face and foot, and the stakes that carry it on into a river (build/stoneWall.js draws the same line)
function stoneWall(nav, T, heightAt) {
  const K = T.K.stone, KF = K.face, line = stoneLine(T, heightAt), spacing = T.K.ring.posts.spacing;
  for (const run of line.runs) { const F = runFace(run, KF); for (let u = 0; u <= F.L; u += .4) for (const s of [0, KF.foot - .2]) { const p = F.point(u, s); nav.markBlocked(p.x, p.z, .35); } }
  let last = -9; for (const q of line.samples) { if (!q.stakes || q.u - last < spacing) continue; last = q.u; nav.markBlocked(q.F.P.x, q.F.P.z, .32); }
}

/* ---------- a work camp ---------- */
function markCamp(nav, P) {
  for (const q of P.items) { if (q.r) { nav.markBlocked(q.x, q.z, q.r + (q.kind === 'stump' ? 0 : .1)); nav.markOccupied(q.x, q.z, q.r + .5); } else nav.markRect(q.x, q.z, q.w / 2, q.d / 2, q.ry, .1); }
  const F = P.fire; nav.markBlocked(F.x, F.z, F.r + .15); nav.markOccupied(F.x, F.z, F.r + .8);
  // no grass on the trodden ground and the soot
  nav.forCircle(P.x, P.z, P.ring.reach + 2, k => { const x = nav.atX(k % nav.nx), z = nav.atZ(Math.floor(k / nav.nx)); if (P.trodden(x, z) > .55 || P.items.some(q => q.kind === 'kiln' && Math.hypot(x - q.x, z - q.z) < q.r + P.K.soot * .7)) nav.occupied[k] = 1; });
}

/* ---------- the hitching post ---------- */
export const TROUGH = { w: 1.5, d: .55 };
// its frame: ry turns the post's local x (along the rail) into the world, local +z points into the village; KH: CONFIG.hitching
export function hitchFrame(p, KH) { const ry = Math.atan2(-Math.cos(p.th), -Math.sin(p.th)) + (KH.facing || 0), toW = toWorld(p.x, p.z, ry); return { ry, toW: (lx, lz) => { const [x, z] = toW(lx, lz); return { x, z }; } }; }
export function markHitching(nav, V, KH) {
  const p = V.hitch, { ry, toW } = hitchFrame(p, KH);
  { const q = toW(...KH.hay); nav.markBlocked(q.x, q.z, .75); }
  { const q = toW(...KH.trough); nav.markRect(q.x, q.z, TROUGH.w / 2, TROUGH.d / 2, ry, .1); }
  nav.markRect(p.x, p.z, KH.length / 2 + .05, .1, ry, .1);
}
