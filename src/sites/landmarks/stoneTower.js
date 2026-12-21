// The stone tower landmark (params.landmarks kind 'stoneTower'; a placeholder for the real ones): a square tower of rough grey
// courses, tapering a little, with corner quoins, a door and slit windows, a wooden hoarding round the top, a shingled pyramid roof,
// the site's banner on a pole and its shield over the door (the colours of the site's look: banner, bannerTrim, siteShield, siteShieldRim,
// wood). L: the slot (w, d: its footprint, h: the stone body's height). Local frame: the footprint's centre on the ground, the door
// toward +z. Draws from the landmark's own stream (landmarks/index.js).
// No world imports (tools/sites.html builds it too).
import * as THREE from 'three';
import { pickR, rand, rr } from '../../utils/random.js';
import { M4, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { shieldGeo } from '../build/look.js';

export function stoneTowerGeo(L) {
  const parts = [], w = L.w - .3, d = L.d - .3, h = L.h, ch = .62, n = Math.max(4, Math.round(h / ch)), taper = .09, f = y => 1 - taper * y / h;
  const greys = [C.greyA, C.greyC, C.greyA, C.greyB];
  parts.push(paint(new THREE.BoxGeometry(w + .5, 1.3, d + .5), C.greyB, M4(0, -.5, 0), .08));                          // footing, sunk into the pad
  parts.push(paint(new THREE.BoxGeometry(w * .93 - .1, n * ch, d * .93 - .1), '#56524D', M4(0, .15 + n * ch / 2, 0), .04));   // the mortar core (in the joints)
  for (let k = 0; k < n; k++) { const y = .15 + k * ch + ch / 2, s = f(y);                                              // the courses
    parts.push(paint(new THREE.BoxGeometry(w * s + rr(-.04, .04), ch - .07, d * s + rr(-.04, .04)), pickR(greys), M4(rr(-.03, .03), y, rr(-.03, .03)), .07));
    if (k % 2 === 0) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {                                      // corner quoins, every other course
      const lw = rand() < .5 ? .9 : .55; parts.push(paint(new THREE.BoxGeometry(lw, ch - .05, lw), C.greyC, M4(sx * (w * s / 2 - lw / 2 + .05), y, sz * (d * s / 2 - lw / 2 + .05)), .06)); } }
  const top = .15 + n * ch, st = f(top), wt = w * st, dt = d * st, fz = d * f(1) / 2;
  parts.push(paint(new THREE.BoxGeometry(1.05, 1.95, .16), '#3A2818', M4(0, 1.12, fz + .02)));                            // door
  parts.push(paint(new THREE.BoxGeometry(1.5, .34, .34), C.greyC, M4(0, 2.25, fz + .04), .05));                          // its lintel stone
  for (const [yy, side] of [[h * .45, 0], [h * .45, 2], [h * .72, 1], [h * .72, 3], [h * .72, 0]]) {                     // slit windows
    const ry = side * Math.PI / 2, s = f(yy), r = (side % 2 ? w : d) * s / 2 + .02;
    parts.push(paint(new THREE.BoxGeometry(.2, .8, .1), '#2A2420', M4(Math.sin(ry) * r, yy, Math.cos(ry) * r, 0, ry, 0), .02)); }
  parts.push(paint(new THREE.BoxGeometry(wt + .45, .32, dt + .45), C.greyB, M4(0, top + .16, 0), .06));                   // corbel course
  // the wooden hoarding: a floor overhanging the walls, posts, boards, a top beam
  const Gw = wt / 2 + .55, Gd = dt / 2 + .55, gy = top + .32;
  parts.push(paint(new THREE.BoxGeometry(2 * Gw, .2, 2 * Gd), C.wood, M4(0, gy + .1, 0)));
  for (const sx of [-1, -1 / 3, 1 / 3, 1]) for (const sz of [-1, 1]) {
    parts.push(paint(new THREE.BoxGeometry(.18, 1.7, .18), C.wood, M4(sx * Gw, gy + 1.05, sz * Gd)));
    parts.push(paint(new THREE.BoxGeometry(.18, 1.7, .18), C.wood, M4(sz * Gw, gy + 1.05, sx * Gd))); }
  for (let side = 0; side < 4; side++) { const ry = side * Math.PI / 2, r = side % 2 ? Gw : Gd, len = 2 * (side % 2 ? Gd : Gw);
    const at = (y, geo, col) => parts.push(paint(geo, col, M4(Math.sin(ry) * r, y, Math.cos(ry) * r, 0, ry, 0)));
    at(gy + .5, new THREE.BoxGeometry(len, .6, .08), pickR(C.palisade));
    at(gy + 1.95, new THREE.BoxGeometry(len + .2, .18, .18), C.wood); }
  parts.push(shieldGeo(.4).applyMatrix4(M4(0, gy + .5, Gd + .05)));                                                    // a shield on the hoarding too
  // the roof: a steep shingled pyramid, a finial, the banner on its pole
  const roofR = Math.max(Gw, Gd) * Math.SQRT2 + .5, roofH = 3.2, roofY = gy + 2.0;
  parts.push(paint(new THREE.ConeGeometry(roofR, roofH, 4, 3), (cx, cy, cz, nx, ny, nz, out) => out.copy(C.shingle).multiplyScalar(.82 + rand() * .32), M4(0, roofY + roofH / 2, 0, 0, Math.PI / 4, 0), .1));
  const py = roofY + roofH;
  parts.push(paint(new THREE.CylinderGeometry(.05, .08, 2.4, 5), C.wood, M4(0, py + 1.0, 0)), paint(new THREE.OctahedronGeometry(.12, 0), C.woodLight, M4(0, py + 2.25, 0)));
  parts.push(paint(new THREE.BoxGeometry(1.2, .8, .04), C.banner, M4(.62, py + 1.7, 0), .04), paint(new THREE.BoxGeometry(1.2, .14, .05), C.bannerTrim, M4(.62, py + 1.38, 0), .02));
  parts.push(shieldGeo(.48).applyMatrix4(M4(0, 2.95, fz + .02)));                                                     // the site's shield over the door
  return merge(parts);
}
