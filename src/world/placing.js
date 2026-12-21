// The game's side of placement (worldgen/placement.js): the forest mask with the sites' clearings, one placement object for the
// whole boot (grey rocks and rock-face details in world/rocks.js, vegetation in world/vegetation.js), the sites' exclusion rules,
// and the instance records turned into chunked instanced meshes.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { smooth } from '../utils/math.js';
import { C, VIL, VX, VZ } from './constants.js';
import { LAYERS, WATER, Wd, uplandAt } from './landform.js';
import { computeForest as forestPass, createPlacement } from '../worldgen/placement.js';
import { GN, canPlace, cellOf, markBlocked, markOccupied, occupied } from '../nav/grid.js';
import { onBridge } from '../nav/ground.js';
import { inRockTown, ringInfo } from './layout.js';
import { LR, lhotaS } from './lhotaLayout.js';
import { bankEdge } from './shoreline.js';
import { RFK } from './rockFaces.js';

// The forest density: the forest layer, cleared along the water and the roads, on steep slopes, round Radim and on Lhota's hill
export function computeForest() {
  forestPass(Wd, LAYERS, { lakes: WATER.lakes,
    forest: (x, z) => smooth(VIL.r + 3, VIL.r + 14, Math.hypot(x - VX, z - VZ)) * smooth(LR.lip + 2, LR.lip + 14, lhotaS(x, z)) });   // Lhota's hilltop and the open ground round its moat
}
let PL = null;
export function placement() {
  return PL ??= createPlacement(Wd, {
    seed: CONFIG.seed, L: LAYERS, D: CONFIG.worldgen, up: uplandAt, water: WATER, rock: RFK, bankEdge, flowerColors: C.flowers.length,
    nav: { canPlace, markOccupied, markBlocked, isOccupied: (x, z) => !!occupied[cellOf(z) * GN + cellOf(x)] },
    hooks: {
      exclude: (x, z) => inRockTown(x, z, 8) || ringInfo(x, z).s <= 6 || lhotaS(x, z) <= LR.lip + 3,   // no grey rocks in the rock town or on the sites
      treeOut: (x, z) => Math.hypot(x - VX, z - VZ) <= VIL.r + 3 || lhotaS(x, z) <= LR.lip + 3,
      bushOut: (x, z) => lhotaS(x, z) <= LR.lip + 2,
      onBridge,
    } });
}
// records → instances: sets maps a record's set to its ChunkedInstances variants; colorOf(rec) may give a colour of its own
export function addRecords(recs, sets, colorOf = null) {
  for (const r of recs) { const S = sets[r.set]; if (!S) continue;
    const col = colorOf?.(r) || new THREE.Color(r.col[0], r.col[1], r.col[2]);
    S[r.v % S.length].add(r.x, r.y, r.z, r.ry, r.sx, r.sy, r.sz, 0, col, r.rx || 0, r.rz || 0); }
}
