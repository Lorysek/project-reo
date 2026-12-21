// A sandstone rock town (the `rocktown` prefab, src/sites/rocktown.js): oval-lobed towers, clusters and massive blocks.
import * as THREE from 'three';
import { mulberry32, pickR, rand, rr } from '../../utils/random.js';
import { clamp, lerp, smooth } from '../../utils/math.js';
import { hash2, vnoise } from '../../utils/noise.js';
import { _col } from '../../utils/geometry.js';
import { C, LAY } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt, pathMaskAt, waterLevelAt } from '../../world/worldData.js';
import { GN, blocked, cellCenter, forCircle, markBlocked, markOccupied, occupied } from '../../nav/grid.js';
import { SBLOCKS, minGround } from '../../world/rocks.js';

export const TOWN_PLANTS = [];   // little pines & bushes growing on tower tops and ledges (planted with the vegetation)
export const TOWN_LOBES = [];    // every tower's base ovals (the map draws their footprints); filled by buildRockTown
/* Sandstone towers. Every tower (or every lobe of a massive one) has an OVAL footprint: an ellipse with aspect 1.3–2.2,
   a random orientation and a low-harmonic outline noise, kept through all stacked bedding layers; each layer varies a
   little in size, offset and rotation. Shapes: taper (top 40–70% of the base: needles, cones), column (slight bulges
   and narrowings) and massive (several merged ovals forming a block or wall). A few have a wider weathered cap layer.
   Per-VERTEX colours (smooth): vertical gradient, darker bedding joints, dark crevices toward neighbouring towers
   (fake ambient occlusion), dark base, moss on ledges and tops. */
export const OSEG = 12;
export const ovalOutline = (L, th) => 1 + L.n[0] * Math.sin(3 * th + L.p[0]) + L.n[1] * Math.sin(4 * th + L.p[1]) + L.n[2] * Math.sin(5 * th + L.p[2]);
export function ellSupport(L, dx, dz) {   // radius of the base ellipse in world direction (dx, dz)
  const c = Math.cos(L.rot), s = Math.sin(L.rot), d = Math.hypot(dx, dz) || 1, lx = (dx * c + dz * s) / d, lz = (-dx * s + dz * c) / d;
  return 1 / Math.hypot(lx / L.a, lz / L.b);
}
export const lobeGapAt = (L, x, z, env = L.env) => { const d = Math.hypot(x - L.x, z - L.z); return d - ellSupport(L, x - L.x, z - L.z) * env; };
export function lobeGap2(A, B) { const dx = B.x - A.x, dz = B.z - A.z; return Math.hypot(dx, dz) - ellSupport(A, dx, dz) * A.env - ellSupport(B, -dx, -dz) * B.env; }
export function makeLobe(x, z, a, aspect, rot, h, shape, R, capProb) {
  const T = LAY.rockTown, L = { x, z, a, b: a / aspect, rot, h, shape, n: [0, 1, 2].map(() => T.outline * (.4 + R() * .8)), p: [0, 1, 2].map(() => R() * 6.28), seed: Math.floor(R() * 1e6), layers: [] };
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
export function lobeGap(o, wx, wy, wz) {   // ≈ horizontal distance from a point to lobe o's surface at that height (negative inside)
  if (wy < o.base || wy > o.top + .2) return 9;
  let y = o.base, s = o.layers[o.layers.length - 1].s; for (const q of o.layers) { if (wy <= y + q.hh) { s = q.s; break; } y += q.hh * .97; }
  const dy = wy - o.base, dx = wx - (o.x + o.lean[0] * dy), dz = wz - (o.z + o.lean[1] * dy), c = Math.cos(o.rot), sn = Math.sin(o.rot), lx = dx * c + dz * sn, lz = -dx * sn + dz * c;
  const q = Math.hypot(lx / (o.a * s), lz / (o.b * s)) || 1e-6; return Math.hypot(lx, lz) * (1 - 1 / q);
}
export function sandLobe(L, group, pos, col, R) {   // stacked oval bedding layers (bevelled: inset joints, full middle), rounded weathered top
  const lay = L.layers, put = (p, c) => { pos.push(p[0], p[1], p[2]); col.push(c[0], c[1], c[2]); };
  const vcol = (wx, wy, wz, joint, up, dome) => {
    const hf = clamp((wy - L.base) / (L.top - L.base), 0, 1);
    _col.copy(C.ssMid).lerp(C.ssB, smooth(0, .45, hf)).lerp(C.ssA, smooth(.4, 1, hf)).multiplyScalar(1 + (vnoise(wx * .5 + L.seed % 97, wy * .35) - .5) * .08);
    if (joint) _col.lerp(C.ssJoint, .55);                                                             // bedding joints
    let ao = smooth(1.4, 0, wy - L.ground) * .5;                                                     // darker base
    for (const o of group) if (o !== L) ao = Math.max(ao, smooth(.8, .05, lobeGap(o, wx, wy, wz)) * (o.tower === L.tower ? .55 : .9));   // chasm walls, merged-oval seams
    _col.lerp(C.ssCrevice, ao);
    if (up) _col.lerp(C.moss, dome ? .75 : .5);                                                       // moss on ledges & top
    return [_col.r, _col.g, _col.b];
  };
  const tri = (A, B, Cc) => { put(A[0], A[1]); put(B[0], B[1]); put(Cc[0], Cc[1]); };
  let y = L.base, ox = 0, oz = 0, plants = 0;
  for (let li = 0; li < lay.length; li++) {
    const q = lay[li], last = li === lay.length - 1, y0 = y, y1 = y + q.hh, cx = L.x + ox + q.ox, cz = L.z + oz + q.oz, rot = L.rot + q.dr, cr = Math.cos(rot), sr = Math.sin(rot);
    const ringPt = (th, rf, yy) => { const lx = Math.cos(th) * L.a * rf, lz = Math.sin(th) * L.b * rf; return [cx + lx * cr - lz * sr, yy, cz + lx * sr + lz * cr]; };
    const ring = (bevel, yy, row, joint = false, up = false, dome = false) => Array.from({ length: OSEG }, (_, k) => { const th = k / OSEG * 6.2832;
      const p = ringPt(th, ovalOutline(L, th) * bevel * q.s * (1 + (hash2(k * 13 + li * 977 + row * 7, L.seed) - .5) * .09), yy); return [p, vcol(p[0], p[1], p[2], joint, up, dome)]; });
    const side = (A, B) => { for (let k = 0; k < OSEG; k++) { const k1 = (k + 1) % OSEG; tri(A[k], B[k], A[k1]); tri(A[k1], B[k], B[k1]); } };
    const fan = (Rg, yy, upward, dome) => { const c = [[cx, yy, cz], vcol(cx, yy, cz, false, upward, dome)];
      for (let k = 0; k < OSEG; k++) { const k1 = (k + 1) % OSEG, a = [Rg[k][0], vcol(...Rg[k][0], false, upward, dome)], b = [Rg[k1][0], vcol(...Rg[k1][0], false, upward, dome)];
        if (upward) tri(c, b, a); else tri(c, a, b); } };
    const r0 = ring(.92, y0, 0, !q.cap), r1 = ring(1.05, (y0 + y1) / 2, 1), r2 = ring(.92, y1, 2, !q.cap);
    side(r0, r1); side(r1, r2);
    if (q.cap || (li > 0 && q.s > lay[li - 1].s * 1.03)) fan(r0, y0, false, false);                 // overhang underside
    if (!last) { fan(r2, y1, true, false);                                                           // ledge top
      const nx = lay[li + 1], ledge = (q.s * .9 - nx.s * .9) * L.b;
      if (ledge > .3 && plants < 2 && R() < LAY.rockTown.ledgePlants) { const th = R() * 6.2832, p = ringPt(th, ovalOutline(L, th) * .9 * (q.s + nx.s) / 2, y1);   // little pine or bush on a wide ledge
        TOWN_PLANTS.push({ x: p[0], y: y1 - .08, z: p[2], pine: R() < .6, s: .25 + R() * .2 }); plants++; } }
    else { const dh = Math.min(L.a, L.b) * q.s * .55, rA = ring(.78, y1 + dh * .45, 3, false, true, true), rB = ring(.45, y1 + dh * .85, 4, false, true, true);
      side(r2, rA); side(rA, rB); fan(rB, y1 + dh, true, true);
      L.topX = cx; L.topZ = cz; L.topY = y1 + dh; }
    y = y1 - q.hh * .03; ox += L.lean[0] * q.hh; oz += L.lean[1] * q.hh;
  }
}
export function forEllipse(L, s, pad, fn) {   // grid cells inside lobe L's base ellipse (scaled by s, padded)
  const c = Math.cos(L.rot), sn = Math.sin(L.rot), A = L.a * s + pad, B = L.b * s + pad;
  forCircle(L.x, L.z, A, k => { const dx = cellCenter(k % GN) - L.x, dz = cellCenter(Math.floor(k / GN)) - L.z, lx = dx * c + dz * sn, lz = -dx * sn + dz * c; if (Math.hypot(lx / A, lz / B) <= 1) fn(k); });
}
export function shuffleR(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }
export function buildRockTown(scene, TOWN) {   // single towers, small clusters split by narrow dark chasms, massive merged-oval blocks; TOWN: the plan
  const inRockTown = TOWN.inside;
  const T = LAY.rockTown, dryAt = (x, z) => pathMaskAt(x, z) < .05 && heightAt(x, z) > waterLevelAt(x, z) + .8 && inRockTown(x, z, 1);
  const nT = T.towers, nTaper = Math.round(nT * T.shapes.taper), nMass = Math.round(nT * T.shapes.massive);
  const shapes = shuffleR([...Array(nTaper).fill('taper'), ...Array(nMass).fill('massive'), ...Array(nT - nTaper - nMass).fill('column')]);
  const heights = []; for (const [lo, hi, share] of T.heightBins) for (let i = 0; i < Math.round(share * nT); i++) heights.push(rr(lo, hi));
  while (heights.length < nT + 4) heights.push(rr(6, 10)); shuffleR(heights);
  const towers = [], lobesAll = [], clusters = []; let cur = null;
  for (let si = 0, tries = 0; si < shapes.length && tries < 3000; tries++) {
    const shape = shapes[si], attach = cur && cur.kind === 'cluster' && shape !== 'massive' && cur.towers.length < cur.size ? pickR(cur.towers) : null;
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
    if (attach) { const L = makeLobe(0, 0, a, asp, rot, h, shape, R, T.capChance), A = attach.lobes[0], ang = rr(0, 6.28), dx = Math.cos(ang), dz = Math.sin(ang);
      const dist = ellSupport(A, dx, dz) * A.env + ellSupport(L, -dx, -dz) * L.env + rr(T.chasm[0], T.chasm[1]); L.x = A.x + dx * dist; L.z = A.z + dz * dist; lobes = [L]; }
    else if (shape === 'massive') { lobes = [makeLobe(x, z, a, asp, rot, h, shape, R, T.capChance)];   // several merged ovals → a block or a wall
      const n = T.lobes[0] + Math.floor(rand() * (T.lobes[1] - T.lobes[0] + 1)), dir = rot + rr(-.3, .3);
      for (let k = 1; k < n; k++) { const P = lobes[k - 1], a2 = a * rr(.75, 1.05), d = (P.a + a2) * rr(.4, .6), da = dir + rr(-.45, .45);
        lobes.push(makeLobe(P.x + Math.cos(da) * d, P.z + Math.sin(da) * d, a2, rr(T.aspect[0], T.aspect[1]), dir + rr(-.35, .35), h * rr(.8, 1.04), shape, R, 0)); } }
    else lobes = [makeLobe(x, z, a, asp, rot, h, shape, R, T.capChance)];
    const ok = lobes.every(L => { const c = Math.cos(L.rot), s = Math.sin(L.rot), A = L.a * L.baseEnv, B = L.b * L.baseEnv;
      if (![[0, 0], [A, 0], [-A, 0], [0, B], [0, -B]].every(([u, v]) => dryAt(L.x + u * c - v * s, L.z + u * s + v * c))) return false;
      return lobesAll.every(O => lobeGap2(L, O) >= (attach && cur.towers.includes(O.tower) ? T.chasm[0] * .9 : T.groupGap)); });
    if (!ok) { if (attach && ++cur.fails > 25) cur = null; continue; }
    const tower = { x: lobes[0].x, z: lobes[0].z, h, shape, lobes }; lobes.forEach(L => L.tower = tower);
    towers.push(tower); lobesAll.push(...lobes); TOWN_LOBES.push(...lobes); if (hi >= 0) heights.splice(hi, 1); si++;
    if (attach) { cur.towers.push(tower); tower.cluster = cur; }
    else { cur = { kind: shape === 'massive' ? 'massive' : 'cluster', towers: [tower], size: shape === 'massive' ? 1 : rand() < T.clusterChance ? 2 + (rand() < .35 ? 1 : 0) : 1, fails: 0 }; tower.cluster = cur; clusters.push(cur); }
  }
  for (const cl of clusters) {   // one merged mesh per cluster; the whole cluster leans together so its chasms stay open
    const lean = rand() < T.leanChance ? [rr(-T.lean, T.lean), rr(-T.lean, T.lean)] : [0, 0], group = cl.towers.flatMap(t => t.lobes), R = mulberry32(Math.floor(rand() * 1e9)), pos = [], col = [];
    for (const L of group) { L.lean = lean; L.ground = minGround(L.x, L.z, L.b); L.base = L.ground - .5;
      L.top = L.base + L.layers.reduce((p, q) => p + q.hh * .97, 0) + Math.min(L.a, L.b) * L.layers[L.layers.length - 1].s * .55; }
    for (const L of group) sandLobe(L, group, pos, col, R);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, matVC); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
    for (const L of group) { forEllipse(L, L.baseEnv, .2, k => blocked[k] = 1); forEllipse(L, L.baseEnv, T.groupGap * .5, k => occupied[k] = 1); }
    for (let i = 1; i < cl.towers.length; i++) for (let j = 0; j < i; j++) {   // chasms inside a cluster are not walkable
      const A = cl.towers[i], B = cl.towers[j]; if (lobeGap2(A.lobes[0], B.lobes[0]) > T.chasm[1] * 1.6) continue;
      for (let t = 0; t <= 1.001; t += .1) markBlocked(lerp(A.x, B.x, t), lerp(A.z, B.z, t), .5); }
    for (const t of cl.towers) for (const L of t.lobes) if ((L === t.lobes[0] || rand() < .5) && rand() < T.topPlants) TOWN_PLANTS.push({ x: L.topX, y: L.topY - .25, z: L.topZ, pine: rand() < .6, s: rr(.35, .6) });
  }
  TOWN.towers = towers;
  for (let i = 0, t = 0; i < T.fallenBlocks && t < 400 && lobesAll.length; t++) {
    const p = pickR(lobesAll), a = rr(0, 6.28), dx = Math.cos(a), dz = Math.sin(a), d = ellSupport(p, dx, dz) * p.baseEnv + rr(.7, 1.5), x = p.x + dx * d, z = p.z + dz * d, s = rr(.45, .85);
    if (!dryAt(x, z) || lobesAll.some(q => lobeGapAt(q, x, z, q.baseEnv) < s + .3)) continue;
    SBLOCKS[Math.floor(rand() * 2)].add(x, heightAt(x, z) - .12, z, rr(0, 6.28), s * rr(1.3, 2), s * rr(.6, .9), s * rr(.9, 1.3), .08, null, rr(-.3, .3), rr(-.3, .3));
    markBlocked(x, z, s * .9); markOccupied(x, z, s + .3); i++; }
}
