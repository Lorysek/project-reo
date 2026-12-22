// Large rock faces: steep slopes rebuilt as finer displaced meshes (Voronoi blocks, ledges, cracks). The rock itself is computed by
// worldgen/rockFaces.js (which cells, the displacement, the colours); this module builds the meshes.
import * as THREE from 'three';
import { LAY } from './constants.js';
import { BAKED, WORLD, Wd } from './landform.js';
import { rockReader } from '../worldgen/baked.js';
import { CHUNK } from '../worldgen/chunkFormat.js';
import { rockCells, rockWeights } from '../worldgen/pipeline.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { CS, NCH } from './chunks.js';
import { TC } from './heightmap.js';
import { rockShader } from '../shaders/rock.js';

/* =====================================================================
   LARGE ROCK FACES — steep slopes are rebuilt as finer meshes (3×3 per cell), displaced as
   irregularly assembled rock (Voronoi blocks & slabs, domain warp, rare ledges, bulges, gullies) +
   small lateral jitter; smooth vertex colours (ledges, crevices, warm patches, moss) and a triplanar
   procedural shader (grain, cracks, very faint irregular bands, lichen).
   The displacement fades to zero at the patch border, so it joins the terrain without cracks.
   No rock faces on the sites' earthworks, nor where the ground layer says sandstone (the rock town's towers stand there).
   ===================================================================== */
export const TCUT = Wd.TCUT;   // how much path cut & fill reshaped each vertex (those banks stay earth, not rock faces)
export const { RW, WV, rockCell } = Wd;
export const rockChunks = [];
export function computeRockFaces() { if (!BAKED) { rockWeights(WORLD); rockCells(WORLD); } }
// the baked vertices of the mesh square (cx, cz): a chunk of the world holds CHUNK / CS squares a side
const per = CHUNK / CS, bakedVertices = (cx, cz) => { const l = WORLD.rockMesh[Math.floor(cz / per) * Math.ceil(NCH / per) + Math.floor(cx / per)]?.[cz % per * per + cx % per]; return l ? rockReader(l, BAKED.precision === 'exact') : null; };
export function buildRockFaces(scene) {
  const { rock } = WORLD, c = new THREE.Color(); if (!BAKED) rock.setupFeatures();   // sparse ledges, bulges, gullies and cracks (their own derived stream)
  const cpc = Math.round(CS / TC), vertex = (x, z) => { const v = rock.rockVertex(x, z, c); v.push(c.r, c.g, c.b); return v; };   // [x, y, z, weight, r, g, b]
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); mat.onBeforeCompile = sh => { rockShader(sh); injectCloudShadow(sh); };
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    const L = rock.lattice(cx * cpc, cz * cpc, (cx + 1) * cpc, (cz + 1) * cpc, LAY.rockFaces.subdiv, BAKED ? bakedVertices(cx, cz) : vertex); if (!L) continue;
    const pos = [], col = [], aw = []; for (const i of L.index) { const v = L.verts[i]; pos.push(v[0], v[1], v[2]); col.push(v[4], v[5], v[6]); aw.push(v[3]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aRock', new THREE.Float32BufferAttribute(aw, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; scene.add(m); rockChunks.push(m);
  }
}
