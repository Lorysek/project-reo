// Terrain mesh: chunked, faceted, coloured by height & slope; diorama skirt.
import * as THREE from 'three';
import { NOISE } from '../utils/noise.js';
import { merge, paint } from '../utils/geometry.js';
import { C, HALF, W } from './constants.js';
import { GEN, LAYERS, WATER, Wd } from './landform.js';
import { computeTerrainColors as colorsPass, vcolAt as vcolAtWd } from '../worldgen/colors.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { CS, NCH } from './chunks.js';
import { waterBodyLevelAt } from './waterLevel.js';
import { SITES } from './sites.js';
import { FC, FH, FV, SR, TC, TH, TN, TV, shoreCell, vx } from './heightmap.js';
import { shoreShader } from '../shaders/shore.js';
import { rockCell } from './rockFaces.js';

/* =====================================================================
   TERRAIN MESH — chunked, faceted, coloured by height & slope
   ===================================================================== */
export const terrainChunks = [];
/* Terrain colour (worldgen/colors.js): smoothly weighted material layers per VERTEX (no per-face noise) by the height, the slope,
   the forest, the paths and the ground classes of the layer set; the sites paint their own ground here (src/sites/: trampled
   ground, gardens, fields, a town's market, the ramparts, ditches and moats). */
export const VCOL = Wd.VCOL;
export function computeTerrainColors() {
  colorsPass(Wd, LAYERS, GEN, NOISE, C, WATER, { paintSite: (c, x, z) => SITES.paintSite(c, x, z, C, NOISE), earthworks: (c, x, z) => SITES.paintEarthworks(c, x, z, C) });
}
export const vcolAt = (x, z, out) => vcolAtWd(Wd, x, z, out);   // bilinear terrain vertex colour (for the finer shore cells)
export const matTerrain = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
matTerrain.onBeforeCompile = sh => { shoreShader(sh); injectCloudShadow(sh); };
export function buildTerrain(scene) {
  const cpc = Math.round(CS / TC), fc = [0, 0, 0];
  for (let cz = 0; cz < NCH; cz++) for (let cx = 0; cx < NCH; cx++) {
    let nCoarse = 0, nFine = 0;
    for (let j = cz * cpc; j < (cz + 1) * cpc; j++) for (let i = cx * cpc; i < (cx + 1) * cpc; i++) { if (rockCell[j * TN + i]) continue; if (shoreCell[j * TN + i]) nFine++; else nCoarse++; }
    const pos = new Float32Array((nCoarse + nFine * SR * SR) * 18), col = new Float32Array(pos.length); let o = 0;
    const tri = (...ks) => { for (const k of ks) { pos[o] = vx(k % TV); pos[o + 1] = TH[k]; pos[o + 2] = vx(Math.floor(k / TV)); col[o] = VCOL[k * 3]; col[o + 1] = VCOL[k * 3 + 1]; col[o + 2] = VCOL[k * 3 + 2]; o += 3; } };
    const ftri = (...ks) => { for (const k of ks) { const x = -HALF + (k % FV) * FC, z = -HALF + Math.floor(k / FV) * FC; vcolAt(x, z, fc);
      pos[o] = x; pos[o + 1] = FH[k]; pos[o + 2] = z; col[o] = fc[0]; col[o + 1] = fc[1]; col[o + 2] = fc[2]; o += 3; } };
    for (let j = cz * cpc; j < (cz + 1) * cpc; j++) for (let i = cx * cpc; i < (cx + 1) * cpc; i++) { if (rockCell[j * TN + i]) continue;   // steep rock cells are replaced by detailed rock faces
      if (shoreCell[j * TN + i]) { for (let sj = 0; sj < SR; sj++) for (let si = 0; si < SR; si++) {   // finer shore cells (same diagonal as the coarse grid)
          const a = (j * SR + sj) * FV + i * SR + si, b = a + FV, c = b + 1, d = a + 1; ftri(a, b, d); ftri(b, c, d); } continue; }
      const a = j * TV + i, b = a + TV, c = b + 1, d = a + 1; tri(a, b, d); tri(b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, o), 3)); g.setAttribute('color', new THREE.BufferAttribute(col.slice(0, o), 3));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, matTerrain); m.receiveShadow = true; m.castShadow = false; scene.add(m); terrainChunks.push(m);   // receives only (shadow casters: trees, buildings, rocks, characters)
  }
  buildSkirt(scene);
}

export function buildSkirt(scene) {   // earthy diorama sides (with a turquoise "glass" band where water meets the edge)
  const parts = [], bottom = W.skirtBottom, quad = (x0, z0, y0a, y0b, x1, z1, y1a, y1b, colr) => { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0a, z0, x1, y1a, z1, x1, y1b, z1, x0, y0a, z0, x1, y1b, z1, x0, y0b, z0], 3)); parts.push(paint(g, colr, null, .08)); };
  const edge = getK => { for (let s = 0; s < TN; s++) { const k0 = getK(s), k1 = getK(s + 1), x0 = vx(k0 % TV), z0 = vx(Math.floor(k0 / TV)), x1 = vx(k1 % TV), z1 = vx(Math.floor(k1 / TV));
    quad(x0, z0, TH[k0], bottom, x1, z1, TH[k1], bottom, (TH[k0] + TH[k1]) / 2 > 4 ? C.mud : C.wood);
    const w0 = waterBodyLevelAt(x0, z0), w1 = waterBodyLevelAt(x1, z1);   // the lakes' and rivers' water at the diorama's edge
    if (TH[k0] < w0 || TH[k1] < w1) quad(x0, z0, w0, Math.min(w0, TH[k0]), x1, z1, w1, Math.min(w1, TH[k1]), C.water); } };
  edge(s => s); edge(s => (TN - s) * TV + TN); edge(s => TN * TV + TN - s); edge(s => (TN - s) * TV);
  scene.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })));
}
