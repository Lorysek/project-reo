// Where the sandstone towers of a rock town stand (the `rocktown` prefab), pure: every tower's oval lobes and layers, the clusters with their
// chasms, the plants on the tops and the fallen blocks, drawn from the site's stream on the finished ground; and the cells they block. The builder
// (build/rocktown.js) makes the meshes from the same layout; the baker (worldgen/pipeline.js) only marks the walk grid with it.
import { clamp, lerp } from '../utils/math.js';
import { mulberry32 } from '../worldgen/rng.js';

/* Every tower (or every lobe of a massive one) has an OVAL footprint: an ellipse with aspect 1.3–2.2, a random orientation and a low-harmonic
   outline noise, kept through all stacked bedding layers; each layer varies a little in size, offset and rotation. Shapes: taper (top 40–70% of
   the base: needles, cones), column (slight bulges and narrowings) and massive (several merged ovals forming a block or wall). A few have a wider
   weathered cap layer. */
export function ellSupport(L, dx, dz) {   // radius of the base ellipse in world direction (dx, dz)
  const c = Math.cos(L.rot), s = Math.sin(L.rot), d = Math.hypot(dx, dz) || 1, lx = (dx * c + dz * s) / d, lz = (-dx * s + dz * c) / d;
  return 1 / Math.hypot(lx / L.a, lz / L.b);
}
export const lobeGapAt = (L, x, z, env = L.env) => { const d = Math.hypot(x - L.x, z - L.z); return d - ellSupport(L, x - L.x, z - L.z) * env; };
export function lobeGap2(A, B) { const dx = B.x - A.x, dz = B.z - A.z; return Math.hypot(dx, dz) - ellSupport(A, dx, dz) * A.env - ellSupport(B, -dx, -dz) * B.env; }
function makeLobe(T, x, z, a, aspect, rot, h, shape, R, capProb) {
  const L = { x, z, a, b: a / aspect, rot, h, shape, n: [0, 1, 2].map(() => T.outline * (.4 + R() * .8)), p: [0, 1, 2].map(() => R() * 6.28), seed: Math.floor(R() * 1e6), layers: [] };
  const nL = clamp(Math.round(h / lerp(T.layerThick[0], T.layerThick[1], R())), 2, 12), w = Array.from({ length: nL }, () => .7 + R() * .6), sum = w.reduce((p, q) => p + q, 0);
  const top = lerp(T.taperTop[0], T.taperTop[1], R()), pw = .8 + R() * .5, bulge = (R() - .5) * .24, nar = R() * .12;
  for (let i = 0; i < nL; i++) { const f = (i + .5) / nL; let s;
    if (shape === 'taper') s = lerp(1, top, Math.pow(i / (nL - 1), pw)) * (i && i < nL - 1 ? 1 + (R() - .5) * .08 : 1);   // needles & cones: top layer = 40–70% of the base
    else if (shape === 'column') s = (1 + bulge * Math.sin(Math.PI * f) - nar * f) * (1 + (R() - .5) * .16) * (R() < .15 ? .88 : 1);   // bulges & narrowings
    else s = (1 - f * R() * .15) * (1 + (R() - .5) * .1);                                                                    // massive
    L.layers.push({ hh: w[i] / sum * h, s: i === 0 ? Math.max(s, .97) : s, ox: (R() - .5) * .14 * L.b, oz: (R() - .5) * .14 * L.b, dr: (R() - .5) * .22 }); }
  if (R() < capProb) { const last = L.layers[nL - 1], ch = lerp(.45, .75, R()); last.hh = Math.max(.5, last.hh - ch * .7);   // wider weathered cap layer
    L.layers.push({ hh: ch, s: last.s * lerp(1.14, 1.26, R()), ox: last.ox, oz: last.oz, dr: last.dr + (R() - .5) * .2, cap: true }); }
  const no = 1 + L.n[0] + L.n[1] + L.n[2];
  L.env = Math.max(...L.layers.map(q => q.s * no * 1.06 * 1.05 + Math.hypot(q.ox, q.oz) / L.b));   // widest extent (layers, outline noise, bevel, jitter)
  L.baseEnv = L.layers[0].s * no * 1.06 * 1.05;
  return L;
}

// TOWN: the plan; T: CONFIG.layout.rockTown; G: { heightAt, waterLevelAt, pathMaskAt }; draws: { rand, rr, pick } of the stream ['site', id]
// → { towers, lobes, clusters: [{ towers, lean, seed (its meshes' own stream), plants: [{ L (the lobe it grows on), pine, s }] }],
//     blocks: [{ v, x, z, ry, sx, sy, sz, rx, rz, col, r }] }
export function rocktownLayout(TOWN, T, G, { rand, rr, pick }) {
  const dryAt = (x, z) => G.pathMaskAt(x, z) < .05 && G.heightAt(x, z) > G.waterLevelAt(x, z) + .8 && TOWN.inside(x, z, 1);
  const shuffle = arr => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
  const nT = T.towers, nTaper = Math.round(nT * T.shapes.taper), nMass = Math.round(nT * T.shapes.massive);
  const shapes = shuffle([...Array(nTaper).fill('taper'), ...Array(nMass).fill('massive'), ...Array(nT - nTaper - nMass).fill('column')]);
  const heights = []; for (const [lo, hi, share] of T.heightBins) for (let i = 0; i < Math.round(share * nT); i++) heights.push(rr(lo, hi));
  while (heights.length < nT + 4) heights.push(rr(6, 10)); shuffle(heights);
  const towers = [], lobesAll = [], clusters = []; let cur = null;
  for (let si = 0, tries = 0; si < shapes.length && tries < 3000; tries++) {
    const shape = shapes[si], attach = cur && cur.kind === 'cluster' && shape !== 'massive' && cur.towers.length < cur.size ? pick(cur.towers) : null;
    let x, z; if (!attach) { const a = rr(0, 6.28), d = Math.sqrt(rand()) * TOWN.r * .92; x = TOWN.x + Math.cos(a) * d; z = TOWN.z + Math.sin(a) * d; }
    const px = attach ? attach.x : x, pz = attach ? attach.z : z, nb = towers.filter(t => Math.hypot(t.x - px, t.z - pz) < T.neighborRadius + (attach ? 3 : 0));
    let hi = -1, bestD = -1;   // neighbouring towers must not have similar heights
    for (let q = 0; q < heights.length; q++) { const hv = heights[q]; if (shape === 'massive' && hv > 12.5 && heights.some(v => v <= 12.5)) continue;
      const md = nb.length ? Math.min(...nb.map(t => Math.abs(t.h - hv))) : 99; if (md >= T.neighborDiff) { hi = q; break; } if (md > bestD) { bestD = md; hi = q; } }
    let h = heights[hi];
    if (nb.length && Math.min(...nb.map(t => Math.abs(t.h - h))) < T.neighborDiff) for (let q = 0; q < 60; q++) {   // deck has nothing distinct enough here: draw fresh heights from the bins
      let u = rand(), bin = T.heightBins[0]; for (const B of T.heightBins) { bin = B; if ((u -= B[2]) < 0) break; }
      const hv = rr(bin[0], shape === 'massive' ? Math.min(bin[1], 12.5) : bin[1]); if (Math.min(...nb.map(t => Math.abs(t.h - hv))) >= T.neighborDiff) { h = hv; hi = -1; break; } }
    if (tries < 2000 && nb.length && Math.min(...nb.map(t => Math.abs(t.h - h))) < T.neighborDiff) { if (attach && ++cur.fails > 25) cur = null; continue; }   // try another spot
    const R = mulberry32(Math.floor(rand() * 1e9)), a = rr(T.radius[0], T.radius[1]) * (.8 + h * .025) * (shape === 'massive' ? 1.3 : 1) * (h < 5.5 ? 1.12 : 1), asp = rr(T.aspect[0], T.aspect[1]), rot = rr(0, 6.28);
    let lobes;
    if (attach) { const L = makeLobe(T, 0, 0, a, asp, rot, h, shape, R, T.capChance), A = attach.lobes[0], ang = rr(0, 6.28), dx = Math.cos(ang), dz = Math.sin(ang);
      const dist = ellSupport(A, dx, dz) * A.env + ellSupport(L, -dx, -dz) * L.env + rr(T.chasm[0], T.chasm[1]); L.x = A.x + dx * dist; L.z = A.z + dz * dist; lobes = [L]; }
    else if (shape === 'massive') { lobes = [makeLobe(T, x, z, a, asp, rot, h, shape, R, T.capChance)];   // several merged ovals → a block or a wall
      const n = T.lobes[0] + Math.floor(rand() * (T.lobes[1] - T.lobes[0] + 1)), dir = rot + rr(-.3, .3);
      for (let k = 1; k < n; k++) { const P = lobes[k - 1], a2 = a * rr(.75, 1.05), d = (P.a + a2) * rr(.4, .6), da = dir + rr(-.45, .45);
        lobes.push(makeLobe(T, P.x + Math.cos(da) * d, P.z + Math.sin(da) * d, a2, rr(T.aspect[0], T.aspect[1]), dir + rr(-.35, .35), h * rr(.8, 1.04), shape, R, 0)); } }
    else lobes = [makeLobe(T, x, z, a, asp, rot, h, shape, R, T.capChance)];
    const ok = lobes.every(L => { const c = Math.cos(L.rot), s = Math.sin(L.rot), A = L.a * L.baseEnv, B = L.b * L.baseEnv;
      if (![[0, 0], [A, 0], [-A, 0], [0, B], [0, -B]].every(([u, v]) => dryAt(L.x + u * c - v * s, L.z + u * s + v * c))) return false;
      return lobesAll.every(O => lobeGap2(L, O) >= (attach && cur.towers.includes(O.tower) ? T.chasm[0] * .9 : T.groupGap)); });
    if (!ok) { if (attach && ++cur.fails > 25) cur = null; continue; }
    const tower = { x: lobes[0].x, z: lobes[0].z, h, shape, lobes }; lobes.forEach(L => L.tower = tower);
    towers.push(tower); lobesAll.push(...lobes); if (hi >= 0) heights.splice(hi, 1); si++;
    if (attach) { cur.towers.push(tower); tower.cluster = cur; }
    else { cur = { kind: shape === 'massive' ? 'massive' : 'cluster', towers: [tower], size: shape === 'massive' ? 1 : rand() < T.clusterChance ? 2 + (rand() < .35 ? 1 : 0) : 1, fails: 0 }; tower.cluster = cur; clusters.push(cur); }
  }
  // the whole cluster leans together so its chasms stay open; its meshes draw from a stream of their own (seed); little pines and bushes on the tops
  for (const cl of clusters) { cl.lean = rand() < T.leanChance ? [rr(-T.lean, T.lean), rr(-T.lean, T.lean)] : [0, 0]; cl.seed = Math.floor(rand() * 1e9); cl.plants = [];
    for (const t of cl.towers) for (const L of t.lobes) if ((L === t.lobes[0] || rand() < .5) && rand() < T.topPlants) cl.plants.push({ L, pine: rand() < .6, s: rr(.35, .6) }); }
  const blocks = [];   // fallen sandstone blocks
  for (let i = 0, t = 0; i < T.fallenBlocks && t < 400 && lobesAll.length; t++) {
    const p = pick(lobesAll), a = rr(0, 6.28), dx = Math.cos(a), dz = Math.sin(a), d = ellSupport(p, dx, dz) * p.baseEnv + rr(.7, 1.5), x = p.x + dx * d, z = p.z + dz * d, s = rr(.45, .85);
    if (!dryAt(x, z) || lobesAll.some(q => lobeGapAt(q, x, z, q.baseEnv) < s + .3)) continue;
    const v = Math.floor(rand() * 2), ry = rr(0, 6.28), sx = s * rr(1.3, 2), sy = s * rr(.6, .9), sz = s * rr(.9, 1.3), rx = rr(-.3, .3), rz = rr(-.3, .3);
    blocks.push({ v, x, z, ry, sx, sy, sz, rx, rz, col: [1 + (rand() - .5) * .08, 1 + (rand() - .5) * .08, 1 + (rand() - .5) * .08], r: s }); i++; }
  return { towers, lobes: lobesAll, clusters, blocks };
}

// the cells the towers, the chasms inside a cluster and the fallen blocks take
export function markRocktown(nav, LT, T) {
  const inEllipse = (L, s, pad, fn) => { const c = Math.cos(L.rot), sn = Math.sin(L.rot), A = L.a * s + pad, B = L.b * s + pad;
    nav.forCircle(L.x, L.z, A, k => { const dx = nav.atX(k % nav.nx) - L.x, dz = nav.atZ(Math.floor(k / nav.nx)) - L.z, lx = dx * c + dz * sn, lz = -dx * sn + dz * c; if (Math.hypot(lx / A, lz / B) <= 1) fn(k); }); };
  nav.dirty = true;
  for (const cl of LT.clusters) {
    for (const t of cl.towers) for (const L of t.lobes) { inEllipse(L, L.baseEnv, .2, k => { nav.blocked[k] = 1; }); inEllipse(L, L.baseEnv, T.groupGap * .5, k => { nav.occupied[k] = 1; }); }
    for (let i = 1; i < cl.towers.length; i++) for (let j = 0; j < i; j++) { const A = cl.towers[i], B = cl.towers[j]; if (lobeGap2(A.lobes[0], B.lobes[0]) > T.chasm[1] * 1.6) continue;
      for (let t = 0; t <= 1.001; t += .1) nav.markBlocked(lerp(A.x, B.x, t), lerp(A.z, B.z, t), .5); } }
  for (const b of LT.blocks) { nav.markBlocked(b.x, b.z, b.r * .9); nav.markOccupied(b.x, b.z, b.r + .3); }
}
