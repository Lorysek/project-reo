// Large rock faces: steep slopes rebuilt as finer displaced meshes (Voronoi blocks, ledges, cracks). The rock itself is computed by
// worldgen/rockFaces.js (which cells, the displacement, the colours); this module builds the meshes.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { NOISE } from '../utils/noise.js';
import { C, HALF, LAY } from './constants.js';
import { LAYERS, Wd } from './landform.js';
import { createRockFaces } from '../worldgen/rockFaces.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { CS, NCH } from './chunks.js';
import { earthworksAt } from './lhotaLayout.js';
import { TC, TN, vx } from './heightmap.js';
import { rockShader } from '../shaders/rock.js';

/* =====================================================================
   LARGE ROCK FACES — steep slopes are rebuilt as finer meshes (3×3 per cell), displaced as
   irregularly assembled rock (Voronoi blocks & slabs, domain warp, rare ledges, bulges, gullies) +
   small lateral jitter; smooth vertex colours (ledges, crevices, warm patches, moss) and a triplanar
   procedural shader (grain, cracks, very faint irregular bands, lichen).
   The displacement fades to zero at the patch border, so it joins the terrain without cracks.
   No rock faces on Radim's and Lhota's earthworks, nor where the ground layer says sandstone (the rock town's towers stand there).
   ===================================================================== */
export const TCUT = Wd.TCUT;   // how much path cut & fill reshaped each vertex (those banks stay earth, not rock faces)
export const { RW, WV, rockCell } = Wd;
export const rockChunks = [];
export const RFK = createRockFaces(Wd, LAYERS, LAY.rockFaces, NOISE, C, CONFIG.seed, { earthworks: (x, z) => earthworksAt(x, z).w });
export const { rockDisp, rockY, rockNormalY, rockVertex } = RFK;
export const computeRockFaces = () => RFK.compute();
export function buildRockFaces(scene) {
  RFK.setupFeatures();   // sparse ledges, bulges, gullies and cracks (their own derived stream)
  const S = LAY.rockFaces.subdiv, st = TC / S, cpc = Math.round(CS / TC), c = new THREE.Color();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); mat.onBeforeCompile = sh => { rockShader(sh); injectCloudShadow(sh); };
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    const pos = [], col = [], aw = [], cache = new Map();
    const V = (x, z) => { const key = Math.round((x + HALF) / st) * 100003 + Math.round((z + HALF) / st); let v = cache.get(key); if (!v) { v = rockVertex(x, z, c); v.push(c.r, c.g, c.b); cache.set(key, v); } return v; };
    const put = v => { pos.push(v[0], v[1], v[2]); col.push(v[4], v[5], v[6]); aw.push(v[3]); };
    for (let j = cz * cpc; j < (cz + 1) * cpc; j++) for (let i = cx * cpc; i < (cx + 1) * cpc; i++) { if (!rockCell[j * TN + i]) continue;
      for (let sj = 0; sj < S; sj++) for (let si = 0; si < S; si++) { const x0 = vx(i) + si * st, z0 = vx(j) + sj * st;
        const a = V(x0, z0), b = V(x0, z0 + st), cc = V(x0 + st, z0 + st), d = V(x0 + st, z0); put(a); put(b); put(d); put(b); put(cc); put(d); } }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aRock', new THREE.Float32BufferAttribute(aw, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; scene.add(m); rockChunks.push(m);
  }
}
