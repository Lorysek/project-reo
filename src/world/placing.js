// The game's side of placement (worldgen/placement.js): the forest mask with the sites' clearings, one placement object for the
// whole boot (grey rocks and rock-face details in world/rocks.js, vegetation in world/vegetation.js), the sites' exclusion rules,
// and the instance records turned into chunked instanced meshes.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { C } from './constants.js';
import { LAYERS, WATER, Wd, uplandAt } from './landform.js';
import { computeForest as forestPass, createPlacement } from '../worldgen/placement.js';
import { GN, canPlace, cellOf, markBlocked, markOccupied, occupied } from '../nav/grid.js';
import { onBridge } from '../nav/ground.js';
import { SITES } from './sites.js';
import { bankEdge } from './shoreline.js';
import { RFK } from './rockFaces.js';

// The forest density: the forest layer, cleared along the water and the roads, on steep slopes and round the sites (their clearings)
export function computeForest() { forestPass(Wd, LAYERS, { lakes: WATER.lakes, forest: SITES.forest }); }
let PL = null;
export function placement() {
  return PL ??= createPlacement(Wd, {
    seed: CONFIG.seed, L: LAYERS, D: CONFIG.worldgen, up: uplandAt, water: WATER, rock: RFK, bankEdge, flowerColors: C.flowers.length,
    nav: { canPlace, markOccupied, markBlocked, isOccupied: (x, z) => !!occupied[cellOf(z) * GN + cellOf(x)] },
    hooks: {
      exclude: SITES.exclude,   // no grey rocks in the rock town or on the sites
      treeOut: SITES.treeOut, bushOut: SITES.bushOut,
      onBridge,
    } });
}
// records → instances: sets maps a record's set to its ChunkedInstances variants; colorOf(rec) may give a colour of its own
export function addRecords(recs, sets, colorOf = null) {
  for (const r of recs) { const S = sets[r.set]; if (!S) continue;
    const col = colorOf?.(r) || new THREE.Color(r.col[0], r.col[1], r.col[2]);
    S[r.v % S.length].add(r.x, r.y, r.z, r.ry, r.sx, r.sy, r.sz, 0, col, r.rx || 0, r.rz || 0); }
}
