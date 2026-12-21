// Palette (THREE.Color per CONFIG colour) and world-size aliases derived from CONFIG; Radim's centre from the layer set.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { SITES } from './landform.js';

export const C = {}; for (const [k, v] of Object.entries(CONFIG.colors)) C[k] = Array.isArray(v) ? v.map(c => new THREE.Color(c)) : new THREE.Color(v);
export const W = CONFIG.world, TER = CONFIG.terrain, HALF = W.size / 2, LAY = CONFIG.layout, VIL = LAY.village;
export const VX = SITES.radim.x, VZ = SITES.radim.z;                // Radim's centre (vectors.json site "radim")
export const polar = (a, r) => ({ x: VX + Math.cos(a * Math.PI / 180) * r, z: VZ + Math.sin(a * Math.PI / 180) * r });
