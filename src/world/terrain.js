// Terrain mesh: chunked, faceted, coloured by height & slope; diorama skirt.
import * as THREE from 'three';
import { clamp, lerp, smooth } from '../utils/math.js';
import { fbm, vnoise } from '../utils/noise.js';
import { merge, paint } from '../utils/geometry.js';
import { C, HALF, TER, VIL, VX, VZ, W } from './constants.js';
import { injectCloudShadow } from '../shaders/cloudShadow.js';
import { CS, NCH } from './chunks.js';
import { FORD, GARDEN, RH, TOWN, ringInfo, ringProfile, toLocal } from './layout.js';
import { LH, LR, lhotaInfo } from './lhotaLayout.js';
import { waterBodyLevelAt, waterLevelAt } from './waterLevel.js';
import { LMARKET } from './lhotaTown.js';
import { FC, FH, FV, SR, TC, TFM, TH, TN, TPM, TRD, TV, shoreCell, vx } from './heightmap.js';
import { shoreShader } from '../shaders/shore.js';
import { TCUT, rockCell } from './rockFaces.js';

/* =====================================================================
   TERRAIN MESH — chunked, faceted, coloured by height & slope
   ===================================================================== */
export const terrainChunks = [];
/* Terrain colour = smoothly weighted material layers per VERTEX (no per-face noise):
   grass, meadow, drier upland, forest floor, village dirt, path, earthworks, bare dirt and
   rock on slopes (sandstone only in the rock town), damp bank, wet mud, river bed.
   Only low-frequency noise: ±4.5% brightness and slightly wavy borders. */
export const VCOL = new Float32Array(TV * TV * 3);
export function computeTerrainColors() {
  const c = new THREE.Color(), rock = new THREE.Color(), bed = new THREE.Color();
  for (let j = 0; j < TV; j++) for (let i = 0; i < TV; i++) {
    const k = j * TV + i, x = vx(i), z = vx(j), h = TH[k];
    const n1 = fbm(x * .045 + 7, z * .045, 3), wob = vnoise(x * .22 + 3, z * .22 - 5) - .5;
    const slope = Math.hypot(TH[k + (i < TN ? 1 : 0)] - TH[k - (i > 0 ? 1 : 0)], TH[k + (j < TN ? TV : 0)] - TH[k - (j > 0 ? TV : 0)]) / (2 * TC) + wob * .08;
    const town = 1 - smooth(TOWN.r + 3, TOWN.r + 9, Math.hypot(x - TOWN.x, z - TOWN.z));
    const ri = ringInfo(x, z), li = lhotaInfo(x, z), wl = waterLevelAt(x, z);
    const lew = li.s > 900 ? 0 : smooth(LR.rampart[0] - 1.5, LR.rampart[0] - .5, li.s) * (1 - smooth(LR.lip, LR.lip + 1.5, li.s));   // Lhota's earthworks
    const rew = smooth(-4.4, -3.4, ri.s) * (1 - smooth(4.6, 5.6, ri.s)), earthworks = Math.max(rew, lew);
    c.copy(C.grass).lerp(C.meadow, smooth(.52, .68, n1) * (1 - TFM[k]) * .7);                         // grass ↔ meadow highlights
    c.lerp(C.dry, smooth(TER.dryHeight, TER.dryHeight + 5, h + wob * 2) * .7);                         // drier, yellower upland
    c.lerp(C.forestFloor, smooth(.15, .55, TFM[k] + wob * .15));                                       // olive forest floor at forest edges
    const dv = Math.hypot(x - VX, z - VZ);
    c.lerp(C.dirt, (1 - smooth(VIL.r * .5, VIL.r * .72, dv)) * smooth(.42, .62, fbm(x * .16, z * .16, 2)) * .55);   // trampled village ground
    { const [gx, gz] = toLocal(x, z, GARDEN.x, GARDEN.z, GARDEN.rot), e = Math.min(GARDEN.w / 2 - Math.abs(gx), GARDEN.d / 2 - Math.abs(gz)); c.lerp(C.mud, smooth(-.3, .6, e) * .9); }   // tilled garden soil
    if (li.s < LR.rampart[0]) { c.lerp(C.dirt, (1 - smooth(LR.rampart[0] - 10, LR.rampart[0] - 1, li.s) * .6) * smooth(.4, .62, fbm(x * .15 + 7, z * .15, 2)) * .5);   // trampled town ground
      const dm = Math.hypot(x - LMARKET.x, z - LMARKET.z) + (fbm(x * .3 + 2, z * .3, 2) - .5) * 3;   // the market square: bare trampled earth
      c.lerp(C.path, (1 - smooth(LH.town.market.r - 2, LH.town.market.r + 1, dm)) * .8); }
    c.lerp(C.path, smooth(.08, .75, TPM[k] + wob * .12));                                              // paths fade softly into the grass
    if (earthworks > 0) { const rp = ringProfile(ri.s);
      c.lerp(C.grassShade, smooth(.4, 1.0, ri.s) * (1 - smooth(4, 4.8, ri.s)) * .7 * rew);             // grassy ditch sides
      c.lerp(C.mud, smooth(-.55, -1.0, rp) * rew);                                                      // muddy ditch bottom
      c.lerp(C.path, (1 - smooth(1.1, 1.7, ri.lat)) * rew * .9);                                       // causeways & gate passages
      if (lew > 0) { c.lerp(C.grassShade, smooth(LR.rampart[0], LR.rampart[1], li.s) * (1 - smooth(LR.moat.inner[0] - .4, LR.moat.inner[0] + .4, li.s)) * .55 * lew);   // grassy rampart
        c.lerp(C.path, (1 - smooth(LR.passageHalf + .1, LR.passageHalf + .8, li.lat)) * (1 - smooth(LR.moat.inner[0] - .3, LR.moat.inner[0] + .2, li.s)) * lew); } }   // Lhota's gate passages
    rock.copy(C.greyA).lerp(C.greyC, smooth(.4, .6, n1)).lerp(C.ssB, town);                            // grey rock, sandstone only in the rock town
    c.lerp(C.dirt, smooth(.42, .62, slope) * (1 - earthworks));                                        // grass → bare dirt/gravel → rock on steep slopes
    c.lerp(rock, smooth(.62, .86, slope) * (1 - earthworks) * (1 - smooth(.04, .25, TCUT[k])) * smooth(RH + 3, RH + 7, TRD[k]));   // path cuttings & river banks stay earthy
    c.lerp(rock, smooth(TER.rockyHeight, TER.rockyHeight + 2, h + wob * 2) * smooth(.5, .62, fbm(x * .09, z * .09, 2)));   // rocky patches on ridge tops
    // the shore zones (wet mud, muddy bank, damp green) are drawn per pixel by shoreShader from the distance field
    if (h < wl) { const fk = 1 - smooth(4, 10, Math.hypot(x - FORD.cx, z - FORD.cz));                 // gravel bed (light & pebbly at the ford)
      bed.copy(C.bedLight).lerp(C.bedDark, clamp((wl - h) / 1.4, 0, 1) * (1 - fk * .8)).lerp(C.gravel, fk * .45); c.lerp(bed, smooth(wl - .05, wl - .4, h)); }
    const b = 1 + (fbm(x * .03 + 90, z * .03, 2) - .5) * .09;
    VCOL[k * 3] = c.r * b; VCOL[k * 3 + 1] = c.g * b; VCOL[k * 3 + 2] = c.b * b;
  }
}
export function vcolAt(x, z, out) {   // bilinear terrain vertex colour (for the finer shore cells)
  const fx = clamp((x + HALF) / TC, 0, TN - 1e-4), fz = clamp((z + HALF) / TC, 0, TN - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * TV + i;
  for (let c = 0; c < 3; c++) out[c] = lerp(lerp(VCOL[a * 3 + c], VCOL[(a + 1) * 3 + c], u), lerp(VCOL[(a + TV) * 3 + c], VCOL[(a + TV + 1) * 3 + c], u), v);
}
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
