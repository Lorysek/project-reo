// Forest mask and chunk-instanced vegetation (trees, bushes, grass, flowers, pebbles).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { mulberry32, pickR, rand, rr } from '../utils/random.js';
import { clamp, lerp, smooth } from '../utils/math.js';
import { fbm, hash2 } from '../utils/noise.js';
import { M4, _col, jitter, merge, paint } from '../utils/geometry.js';
import { C, HALF, LAY, NX, VIL, VX, VZ } from './constants.js';
import { ChunkedInstances } from './chunks.js';
import { RH, TOWN, lakeEdgeDist, uplandAt } from './layout.js';
import { TC, TFM, TH, TN, TPM, TRD, TV, forestAt, heightAt, pathMaskAt, slopeAt, vx } from './heightmap.js';
import { SDF, SHO, SNN, bankEdge, sAt, sampleSDF } from './shoreline.js';
import { ROCK_PLANTS } from './rockFaces.js';
import { GN, canPlace, cellOf, markBlocked, markOccupied, occupied } from '../nav/grid.js';
import { onBridge } from '../nav/ground.js';
import { greyFace } from './rocks.js';
import { TOWN_PLANTS } from './sandstone.js';
import { LR, lhotaS } from './lhotaLayout.js';
import { waterLevelAt } from './waterLevel.js';

/* =====================================================================
   FOREST MASK
   ===================================================================== */
export function computeForest() {
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) { const k = j * TV + i, x = vx(i), z = vx(j);
    let f = smooth(.47, .6, fbm(x * .022 + 40, z * .022 - 17, 4));
    f = Math.max(f, uplandAt(x, z) * .85 * smooth(.3, .5, fbm(x * .05 + 3, z * .05, 2) + .2));      // wooded upland
    f = Math.max(f, .92 * (1 - smooth(TOWN.r, TOWN.r + 22, Math.hypot(x - TOWN.x, z - TOWN.z))));   // the rock town sits inside one large forest
    f *= smooth(VIL.r + 3, VIL.r + 14, Math.hypot(x - VX, z - VZ));
    f *= smooth(RH + 1.5, RH + 6, TRD[k]) * smooth(1, 6, lakeEdgeDist(x, z)) * (1 - smooth(.02, .3, TPM[k]));
    for (const Hl of LAY.hills) if (Hl.clearing) f *= smooth(.35, .6, Math.hypot(x - NX(Hl.x), z - NX(Hl.z)) / NX(Hl.r));   // hilltop clearing
    f *= smooth(LR.lip + 2, LR.lip + 14, lhotaS(x, z));                                             // Lhota's hilltop and the open ground round its moat
    const s = Math.hypot((TH[k + (i < TN ? 1 : 0)] - TH[k - (i > 0 ? 1 : 0)]), (TH[k + (j < TN ? TV : 0)] - TH[k - (j > 0 ? TV : 0)])) / (2 * TC);
    TFM[k] = f * (1 - smooth(.55, .9, s)); }
}


/* =====================================================================
   VEGETATION (chunked instancing)
   ===================================================================== */
export function canopyFace(cx, cy, cz, nx, ny, nz, out) { out.copy(C.canopyDark).lerp(C.canopyLight, clamp(ny * .6 + .45 + (rand() - .5) * .3, 0, 1)); }
export function deciduousGeo(blobs, detail, seed) {   // ≤300 tris
  const R = mulberry32(seed), parts = [paint(new THREE.CylinderGeometry(.13, .22, 2.6, 6, 1, true), C.wood, M4(0, 1.0, 0))];
  for (let i = 0; i < blobs; i++) { const a = R() * 6.28, d = i === 0 ? 0 : .55 + R() * .45, r = (i === 0 ? 1.2 : .85) + R() * .3;
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, detail), .18), canopyFace, M4(Math.cos(a) * d, 2.6 + (i === 0 ? .35 : R() * .6), Math.sin(a) * d, 0, 0, 0, 1, .9, 1), .05)); }
  return merge(parts);
}
export function coniferGeo(tiers, seed) {
  const R = mulberry32(seed), parts = [paint(new THREE.CylinderGeometry(.1, .17, 1.8, 6, 1, true), C.wood, M4(0, .5, 0))];
  for (let i = 0; i < tiers; i++) { const t = i / (tiers - 1), r = lerp(1.35, .6, t), h = lerp(1.9, 1.4, t);
    parts.push(paint(new THREE.ConeGeometry(r, h, 7), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.conifer).multiplyScalar(ny < -.5 ? .7 : .9 + rand() * .25), M4(0, 1.2 + i * 1.05 + h / 2, 0, rr(-.05, .05), R() * 6.28, rr(-.05, .05)), .04)); }
  return merge(parts);
}
export function pineGeo(seed) {   // Scots pine, ≤250 tris: crooked trunk (grey-brown → orange-red), bare lower 2/3, flat umbrella crown
  const R = mulberry32(seed), parts = [], H = 7.5 + R() * 2, crownY = H * .7;
  let x = 0, z = 0;
  for (let i = 0; i < 4; i++) { const y0 = H * .82 * i / 4, y1 = H * .82 * (i + 1) / 4, nx = x + (R() - .5) * .4, nz = z + (R() - .5) * .4, len = y1 - y0;
    parts.push(paint(new THREE.CylinderGeometry(.13 - i * .022, .2 - i * .022, len + .05, 6, 1, true), (cx, cy) => _col.copy(C.pineBarkLow).lerp(C.pineBark, smooth(H * .3, H * .6, cy)),
      M4((x + nx) / 2, (y0 + y1) / 2, (z + nz) / 2, (nz - z) / len, 0, -(nx - x) / len), .03)); x = nx; z = nz; }
  const tx = x, tz = z, n = 3 + Math.floor(R() * 4);
  for (let i = 0; i < n; i++) { const top = i === 0, a = R() * 6.28, d = top ? 0 : .7 + R() * .7, by = top ? H * .9 : crownY + R() * H * .2, r = top ? 1.25 : .8 + R() * .5;
    const cx = tx + Math.cos(a) * d, cz = tz + Math.sin(a) * d;
    if (!top) parts.push(paint(new THREE.CylinderGeometry(.035, .06, d + .2, 4, 1, true), C.pineBark, M4((tx + cx) / 2, by - .25, (tz + cz) / 2, Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1), .03));
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, 0), .2, seed + i), (px, py, pz, nx, ny) => _col.copy(C.pineB).lerp(C.pineA, clamp(ny * .5 + .5, 0, 1)), M4(cx, by, cz, 0, R() * 6, 0, 1, .38, 1), .03)); }
  return merge(parts);
}
export function birchGeo(seed) {   // slender white trunk with dark marks, small light crown (~130 tris)
  const R = mulberry32(seed), parts = [], H = 5 + R() * 1.5;
  parts.push(paint(new THREE.CylinderGeometry(.08, .14, H, 6, 4, true), (cx, cy) => _col.copy(hash2(Math.round(cy * 3.3), seed) < .3 ? C.birchMark : C.birchBark), M4(0, H / 2, 0), .02));
  for (let i = 0; i < 4; i++) { const a = R() * 6.28, d = i ? .4 + R() * .3 : 0;
    parts.push(paint(jitter(new THREE.IcosahedronGeometry(.6 + R() * .3, 0), .15, seed + i), (px, py, pz, nx, ny) => _col.copy(C.birchLeaf).multiplyScalar(.8 + .25 * (ny * .5 + .5)), M4(Math.cos(a) * d, H * .78 + R() * H * .25, Math.sin(a) * d, 0, 0, 0, 1, 1.35, 1), .03)); }
  return merge(parts);
}
export function bushGeo(seed) { const R = mulberry32(seed), parts = [], n = 2 + Math.floor(R() * 2);
  for (let i = 0; i < n; i++) { const a = R() * 6.28, d = i ? .35 : 0, r = .45 + R() * .25; parts.push(paint(jitter(new THREE.IcosahedronGeometry(r, 0), .12), canopyFace, M4(Math.cos(a) * d, r * .7, Math.sin(a) * d, 0, 0, 0, 1, .8, 1), .06)); }
  return merge(parts); }
export function grassGeo() { const parts = []; for (let i = 0; i < 3; i++) { const a = i * 2.1;
  parts.push(paint(new THREE.ConeGeometry(.06, .5 + i * .08, 3, 1, true), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.grassShade).lerp(C.meadow, rand() * .5), M4(Math.cos(a) * .08, .25, Math.sin(a) * .08, Math.sin(a) * .35, 0, -Math.cos(a) * .35), .05)); }
  return merge(parts); }
export function flowerGeo() { return merge([paint(new THREE.OctahedronGeometry(.11, 0), '#FFFFFF', M4(0, .32, 0), 0), paint(new THREE.CylinderGeometry(.015, .015, .3, 3, 1, true), '#8FB860', M4(0, .15, 0), 0)]); }
export function scatter(count, accept, place) { let n = 0; for (let t = 0; t < count * 25 && n < count; t++) { const x = rr(-HALF + 2, HALF - 2), z = rr(-HALF + 2, HALF - 2); if (accept(x, z)) { place(x, z); n++; } } }
export function buildVegetation(scene) {
  const N = CONFIG.counts;
  const DEC = [deciduousGeo(2, 1, 11), deciduousGeo(3, 1, 23), deciduousGeo(4, 0, 37)].map(g => new ChunkedInstances(g));
  const CON = [coniferGeo(3, 5), coniferGeo(4, 9), coniferGeo(4, 13)].map(g => new ChunkedInstances(g));
  const BUSH = [bushGeo(41), bushGeo(57)].map(g => new ChunkedInstances(g, false)), GRASS = new ChunkedInstances(grassGeo(), false), FLOW = new ChunkedInstances(flowerGeo(), false);   // bushes and ground cover cast no shadow
  const ground = (x, z, maxSlope = .75) => heightAt(x, z) > waterLevelAt(x, z) + .6 && pathMaskAt(x, z) < .05 && slopeAt(x, z) < maxSlope;
  const free = (x, z) => !occupied[cellOf(z) * GN + cellOf(x)];
  const PINE = [pineGeo(61), pineGeo(73), pineGeo(89)].map(g => new ChunkedInstances(g)), BIRCH = [birchGeo(97), birchGeo(103)].map(g => new ChunkedInstances(g));
  const pick = set => set[Math.floor(rand() * set.length)];
  const townCore = (x, z) => 1 - smooth(TOWN.r - 2, TOWN.r + 4, Math.hypot(x - TOWN.x, z - TOWN.z));   // thinner among the towers so they stay readable
  scatter(N.trees, (x, z) => ground(x, z) && Math.hypot(x - VX, z - VZ) > VIL.r + 3 && lhotaS(x, z) > LR.lip + 3 && canPlace(x, z, 1.1) && rand() < (forestAt(x, z) * .95 + .01) * (1 - townCore(x, z) * .6), (x, z) => {
    const town = 1 - smooth(TOWN.r + 4, TOWN.r + 22, Math.hypot(x - TOWN.x, z - TOWN.z)), r = rand(), s = rr(.8, 1.2), y = heightAt(x, z) - .15;
    if (town > .05) {   // sandstone forest: Scots pines dominate, a few birches and spruces toward its edges
      const pineP = town > .6 ? .88 : N.pineShareTown * .7, birchP = town > .6 ? .05 : .16;
      if (r < pineP) pick(PINE).add(x, y, z, rr(0, 6.28), s, s * rr(.75, 1.25), s, .12, null, rr(-.08, .08), rr(-.08, .08));
      else if (r < pineP + birchP) pick(BIRCH).add(x, y, z, rr(0, 6.28), s, s * rr(.85, 1.15), s, .1);
      else pick(CON).add(x, y, z, rr(0, 6.28), s, s * rr(.9, 1.1), s, .14);
    } else if (r < N.pineShareElsewhere) pick(PINE).add(x, y, z, rr(0, 6.28), s, s * rr(.75, 1.25), s, .12, null, rr(-.08, .08), rr(-.08, .08));
    else { const conifer = rand() < lerp(N.coniferShareLow, N.coniferShareUpland, uplandAt(x, z)); pick(conifer ? CON : DEC).add(x, y, z, rr(0, 6.28), s, s * rr(.9, 1.1), s, .14); }
    markBlocked(x, z, .3); markOccupied(x, z, 1.1); });
  for (const p of ROCK_PLANTS) { const s = rr(.7, 1.1); if (p.bush) BUSH[rand() < .5 ? 0 : 1].add(p.x, p.y - .05, p.z, rr(0, 6.28), s * .8, s * .7, s * .8, .14); else GRASS.add(p.x, p.y, p.z, rr(0, 6.28), s, s * rr(.8, 1.2), s, .16); }   // tufts & bushes on rock ledges
  for (const p of TOWN_PLANTS) { if (p.pine) pick(PINE).add(p.x, p.y, p.z, rr(0, 6.28), p.s, p.s * rr(.8, 1.2), p.s, .12, null, rr(-.12, .12), rr(-.12, .12));   // pines & bushes on tower tops
    else pick(BUSH).add(p.x, p.y, p.z, rr(0, 6.28), p.s * 1.4, p.s * 1.2, p.s * 1.4, .14); }
  scatter(N.bushes, (x, z) => ground(x, z) && lhotaS(x, z) > LR.lip + 2 && canPlace(x, z, .7) && rand() < (forestAt(x, z) > .05 && forestAt(x, z) < .8 ? .6 : .08),
    (x, z) => { const s = rr(.8, 1.2); BUSH[rand() < .5 ? 0 : 1].add(x, heightAt(x, z) - .08, z, rr(0, 6.28), s, s * rr(.85, 1.1), s, .14); markOccupied(x, z, .7); });
  const shoreDens = (x, z, flowers) => { if (sampleSDF(x, z) > 4.5) return 1; const E = bankEdge(x, z);   // sparser toward the mud, none on the bare bank
    return flowers ? smooth(.6, 1, E.t) * smooth(E.be + E.w, E.be + E.w + 1.5, E.d) : E.t * (.35 + .65 * smooth(E.be - E.w, E.be + E.w + 1.2, E.d)); };
  scatter(N.grass, (x, z) => ground(x, z, .65) && free(x, z) && rand() < (1 - forestAt(x, z) * .6) * shoreDens(x, z, false),
    (x, z) => { const s = rr(.8, 1.2); GRASS.add(x, heightAt(x, z) - .03, z, rr(0, 6.28), s, s * rr(.8, 1.2), s, .16); });
  scatter(N.flowers, (x, z) => ground(x, z, .5) && forestAt(x, z) < .15 && free(x, z) && rand() < shoreDens(x, z, true),
    (x, z) => { const s = rr(.8, 1.2); FLOW.add(x, heightAt(x, z) - .02, z, rr(0, 6.28), s, s, s, 0, pickR(C.flowers).clone()); });
  { // a few single grass tufts and small pebbles inside the brown bank, near its border with the green
    const E0 = SHO.edge, cand = []; for (let k = 0; k < SNN * SNN; k++) if (SDF[k] > .5 && SDF[k] < 3) cand.push(k);
    const PEB = new ChunkedInstances(paint(jitter(new THREE.DodecahedronGeometry(1, 0), .3, 9), greyFace, null, .1), false);
    const bankSpot = () => { const k = pickR(cand), x = sAt(k % SNN) + rr(-.25, .25), z = sAt(Math.floor(k / SNN)) + rr(-.25, .25), E = bankEdge(x, z);
      return E.t < .15 && E.d > E.b1 + .25 && E.d > E.be - E.w - .9 && heightAt(x, z) > waterLevelAt(x, z) + .05 && pathMaskAt(x, z) < .05 && slopeAt(x, z) < .6 && free(x, z) && !onBridge(x, z) ? [x, z] : null; };
    for (let i = 0, t = 0; cand.length && i < E0.tufts && t < E0.tufts * 30; t++) { const p = bankSpot(); if (!p) continue; const s = rr(.5, .8);
      GRASS.add(p[0], heightAt(p[0], p[1]) - .03, p[1], rr(0, 6.28), s, s * rr(.8, 1.2), s, .16); i++; }
    for (let i = 0, t = 0; cand.length && i < E0.pebbles && t < E0.pebbles * 30; t++) { const p = bankSpot(); if (!p) continue; const s = rr(.05, .13);
      PEB.add(p[0], heightAt(p[0], p[1]) + s * .15, p[1], rr(0, 6.28), s, s * rr(.5, .8), s * rr(.8, 1.2), .2); i++; }
    PEB.build(scene); }
  [...DEC, ...CON, ...PINE, ...BIRCH, ...BUSH, GRASS, FLOW].forEach(c => c.build(scene));
}
