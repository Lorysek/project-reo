// The game's side of placement (worldgen/placement.js): the forest mask with the sites' clearings, the groups of placed objects (grey rocks and
// rock-face details in world/rocks.js, vegetation in world/vegetation.js), and their records turned into chunked instanced meshes.
import * as THREE from 'three';
import { BAKED, WORLD } from './landform.js';
import { forest } from '../worldgen/pipeline.js';
import { PASSES } from '../worldgen/placement.js';

// The forest density: the forest layer, cleared along the water and the roads, on steep slopes and round the sites (their clearings)
export const computeForest = () => { if (!BAKED) forest(WORLD); };
// The records of a placement group (worldgen/placement.js PASSES), its marks put into the walk grid. A baked world holds them with their marks, but for
// the scatter (grass, flowers, the banks' tufts and pebbles): that is drawn here in both cases.
export const PLACED = {};   // how many of each kind stand in the world (the benchmark's content row)
export function place(group) { const recs = recordsOf(group); for (const r of recs) PLACED[r.set] = (PLACED[r.set] || 0) + 1; return recs; }
const recordsOf = group => BAKED && group !== 'scatter' ? PASSES[group].flatMap(p => WORLD.instances.find(g => g.pass === p).recs.flat()) : WORLD.placement.group(group);
// records → instances: sets maps a record's set to its ChunkedInstances variants; colorOf(rec) may give a colour of its own
export function addRecords(recs, sets, colorOf = null) {
  for (const r of recs) { const S = sets[r.set]; if (!S) continue;
    const col = colorOf?.(r) || new THREE.Color(r.col[0], r.col[1], r.col[2]);
    S[r.v % S.length].add(r.x, r.y, r.z, r.ry, r.sx, r.sy, r.sz, 0, col, r.rx || 0, r.rz || 0); }
}
