// Shoreline distance field (worldgen/shore.js) as a DataTexture for the terrain and water shaders, and the bank-edge mirror used
// by vegetation. One fixed rule for every shore (river, lake, ford, Lhota's moat), by DISTANCE to the water edge:
// water | wet dark mud (0–0.5) | muddy bank (0.5–1.5) | damp green (1.5–3) | grass. The field is traced against the LOCAL water
// level (waterLevelAt), so the moat's banks get the same zones. Cells near the edge are rebuilt 4×4 finer with heights that
// follow the smooth field, so the water plane meets the terrain along a smooth curve instead of triangle steps.
import * as THREE from 'three';
import { TER } from './constants.js';
import { WATER, Wd } from './landform.js';
import { computeShore as shorePass, makeBankEdge } from '../worldgen/shore.js';

export const SHO = TER.shore, SNN = Wd.SNX, SDF = Wd.SDF, SREED = Wd.SREED;
export const sAt = Wd.sAtX, sampleSDF = Wd.shoreDistAt, sampleS = Wd.sampleS;
// same maths as shoreShader: t = 0 bare brown bank … 1 green; be = border distance, w = blend half-width
export const bankEdge = makeBankEdge(Wd, SHO);
export let shoreTex = null;
export function computeShore() {
  const data = shorePass(Wd, SHO, WATER.lakes.flatMap(l => l.reeds));
  shoreTex = new THREE.DataTexture(data, Wd.SNX, Wd.SNZ, THREE.RGBAFormat); shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter; shoreTex.needsUpdate = true;
}
