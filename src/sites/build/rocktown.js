// A sandstone rock town (the `rocktown` prefab, src/sites/rocktown.js): oval-lobed towers, clusters and massive blocks.
import * as THREE from 'three';
import { mulberry32, pickR, rand, rr } from '../../utils/random.js';
import { clamp, smooth } from '../../utils/math.js';
import { hash2, vnoise } from '../../utils/noise.js';
import { _col } from '../../utils/geometry.js';
import { C, LAY } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt, pathMaskAt, waterLevelAt } from '../../world/worldData.js';
import { NAV } from '../../nav/grid.js';
import { ellSupport, lobeGap2, lobeGapAt, markRocktown, rocktownLayout } from '../rocktownLayout.js';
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
export { ellSupport, lobeGap2, lobeGapAt };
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
export function buildRockTown(scene, TOWN) {   // single towers, small clusters split by narrow dark chasms, massive merged-oval blocks; TOWN: the plan
  const T = LAY.rockTown, G = { heightAt, waterLevelAt, pathMaskAt }, { towers, lobes, clusters, blocks } = TOWN.layout = rocktownLayout(TOWN, T, G, { rand, rr, pick: pickR });
  TOWN_LOBES.push(...lobes); TOWN.towers = towers; markRocktown(NAV, TOWN.layout, T);
  for (const cl of clusters) {   // one merged mesh per cluster; the whole cluster leans together so its chasms stay open
    const { lean } = cl, group = cl.towers.flatMap(t => t.lobes), R = mulberry32(cl.seed), pos = [], col = [];
    for (const L of group) { L.lean = lean; L.ground = minGround(L.x, L.z, L.b); L.base = L.ground - .5;
      L.top = L.base + L.layers.reduce((p, q) => p + q.hh * .97, 0) + Math.min(L.a, L.b) * L.layers[L.layers.length - 1].s * .55; }
    for (const L of group) sandLobe(L, group, pos, col, R);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, matVC); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
    for (const { L, pine, s } of cl.plants) TOWN_PLANTS.push({ x: L.topX, y: L.topY - .25, z: L.topZ, pine, s });
  }
  for (const b of blocks) SBLOCKS[b.v].add(b.x, heightAt(b.x, b.z) - .12, b.z, b.ry, b.sx, b.sy, b.sz, 0, new THREE.Color(...b.col), b.rx, b.rz);   // fallen blocks
}
