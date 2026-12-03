// Palette (THREE.Color per CONFIG colour) and world-size aliases derived from CONFIG.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

export const C = {}; for (const [k, v] of Object.entries(CONFIG.colors)) C[k] = Array.isArray(v) ? v.map(c => new THREE.Color(c)) : new THREE.Color(v);
export const W = CONFIG.world, TER = CONFIG.terrain, HALF = W.size / 2, LAY = CONFIG.layout, VIL = LAY.village, WL = W.waterLevel;
export const NX = v => v * HALF;                                    // layout fraction → world units
export const VX = NX(VIL.x), VZ = NX(VIL.z);
export const polar = (a, r) => ({ x: VX + Math.cos(a * Math.PI / 180) * r, z: VZ + Math.sin(a * Math.PI / 180) * r });
