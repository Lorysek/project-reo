// The look of the site being built (params.style; sites/style.js resolves it, DESIGN.md §8.0.5). withLook(look, fn) builds a site in
// its look: for the length of fn its palette colours stand in for the game palette's (C: wood, woodLight, palisade, daub, the roof's
// thatch colours, banner, shield …) and LOOK holds its shapes (the roof's thickness and eaves, the walls' height, the roofs' pitch,
// the palisade's posts, shields on the gate towers), which the shared builders read (houseParts.js, village.js, town.js,
// landmarks/). The default look (no params.style) changes nothing: fn runs as it always did. Builders read C and LOOK while they
// build (never later), so nothing of one site's look leaks into the next.
// No world imports.
import * as THREE from 'three';
import { M4, merge, paint } from '../../utils/geometry.js';
import { CONFIG } from '../../config.js';
import { C } from '../../world/constants.js';

const BASE = () => ({ roof: { th: .38, rag: 1, ridge: .34 }, wall: 1, pitch: 0, palisade: { height: 1, post: 'pointed' }, shields: false });
export const LOOK = BASE();

export function withLook(look, fn) {
  if (!look || look.isDefault) return fn();
  const saved = {};
  for (const [k, v] of Object.entries(look.palette || {})) {
    if (!(k in C)) { console.warn(`[sites] style "${look.name}": no colour "${k}" in CONFIG.colors`); continue; }
    saved[k] = C[k]; C[k] = Array.isArray(v) ? v.map(c => new THREE.Color(c)) : new THREE.Color(v); }
  Object.assign(LOOK, { roof: look.roof, wall: look.house.wall, pitch: look.house.pitch, palisade: look.palisade, shields: look.shields });
  try { return fn(); } finally { Object.assign(C, saved); Object.assign(LOOK, BASE()); }
}

// builds with another roof material (a key of CONFIG.sites.roofs) for the length of fn: a town's shingled houses among the thatched
// ones; a site whose own look has a roof (highland, quarry) keeps that one everywhere
export function withRoof(kind, fn) {
  const R = CONFIG.sites.roofs[kind]; if (!R?.colors || (LOOK.roof.kind ?? 'thatch') !== 'thatch') return fn();
  const saved = {}, roof = LOOK.roof; for (const [k, v] of Object.entries(R.colors)) { saved[k] = C[k]; C[k] = new THREE.Color(v); }
  LOOK.roof = { kind, th: R.th, rag: R.rag, ridge: R.ridge };
  try { return fn(); } finally { Object.assign(C, saved); LOOK.roof = roof; }
}

// one palisade post (instanced: white, tinted per instance), its foot at y 0: a round log with a pointed top, a flat-cut log, or a
// hewn square post with a four-sided point; LOOK.palisade.height scales the shaft
export function palisadePostGeo() {
  const k = LOOK.palisade.height, H = 2.6 * k;
  if (LOOK.palisade.post === 'flat') return merge([paint(new THREE.CylinderGeometry(.19, .21, H + .12, 5), '#FFFFFF', M4(0, (H + .12) / 2, 0), .08), paint(new THREE.CylinderGeometry(.16, .19, .06, 5), '#D6D6D6', M4(0, H + .15, 0), .05)]);
  if (LOOK.palisade.post === 'square') return merge([paint(new THREE.BoxGeometry(.34, H, .34), '#FFFFFF', M4(0, H / 2, 0), .08), paint(new THREE.ConeGeometry(.25, .4, 4), '#D6D6D6', M4(0, H + .2, 0, 0, Math.PI / 4, 0), .05)]);
  return merge([paint(new THREE.CylinderGeometry(.18, .21, H, 5), '#FFFFFF', M4(0, H / 2, 0), .08), paint(new THREE.CylinderGeometry(0, .18, .45, 5), '#D6D6D6', M4(0, k === 1 ? 2.82 : H + .22, 0), .05)]);   // (2.82: bit for bit as before)
}

// a round shield facing +z (its back at z 0): the field, a rim, a metal boss; colours: C.siteShield, C.siteShieldRim
export function shieldGeo(r = .36) {
  return merge([paint(new THREE.CylinderGeometry(r, r, .06, 12), C.siteShieldRim, M4(0, 0, .03, Math.PI / 2, 0, 0), .03),
    paint(new THREE.CylinderGeometry(r * .82, r * .82, .04, 12), C.siteShield, M4(0, 0, .07, Math.PI / 2, 0, 0), .03),
    paint(new THREE.SphereGeometry(r * .2, 6, 3), C.metal, M4(0, 0, .09), .03)]);
}
