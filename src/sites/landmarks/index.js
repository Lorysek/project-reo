// The landmarks a plan reserved (params.landmarks; sites/slots.js places their slots): each kind has its own small module here that
// makes its geometry in the slot's local frame (the footprint's centre on the ground, the door toward +z); this places it on the
// pad, in the landmark's own random stream ['site', id, 'landmark', i], and blocks its footprint in the walk grid. Built inside the
// site's look (build/look.js withLook): its colours are the site's. A new kind: a module here, its entry in geo.js LANDMARK_GEO, its size
// and default rule in CONFIG.sites.landmarks.
import * as THREE from 'three';
import { inStream } from '../../utils/random.js';
import { matVC } from '../../world/materials.js';
import { heightAt } from '../../world/worldData.js';
import { markOccupied, markRect } from '../../nav/grid.js';
import { LANDMARK_GEO } from './geo.js';

export function buildLandmarks(scene, P) {
  for (const L of P.landmarks || []) {
    const make = LANDMARK_GEO[L.kind]; if (!make) { console.warn(`[sites] ${P.id}: no builder for the landmark kind "${L.kind}"`); continue; }
    const m = new THREE.Mesh(inStream(['site', P.id, 'landmark', L.i], () => make(L)), matVC); m.castShadow = m.receiveShadow = true;
    m.position.set(L.x, heightAt(L.x, L.z) - .05, L.z); m.rotation.y = L.ry; scene.add(m);
    markRect(L.x, L.z, L.w / 2 + .35, L.d / 2 + .35, L.ry); markOccupied(L.x, L.z, Math.max(L.w, L.d) / 2 + 1.5);
  }
}
