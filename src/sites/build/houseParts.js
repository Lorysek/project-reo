// The houses' and roofs' geometry, shared by the village and the town: thatch slabs, the roof (two slabs, a bundled
// ridge, the gables) and a whole house (log, long, wattle, barn as wattle, pit house). The site's look (look.js LOOK, params.style)
// sets the roof's material (its colours come through the palette: thatch, thatchTop, thatchUnder), thickness, ragged eaves and ridge,
// the walls' height and the roofs' pitch; the default look builds them exactly as before.
// No world imports.
// footing(H, h): how a row house (a dense town's: soft, no level pad) stands on the ground h(x, z): its floor at its door, its stone
// footing down to the lowest corner → { y, foot }
import * as THREE from 'three';
import { smooth } from '../../utils/math.js';
import { hash2, vnoise } from '../../utils/noise.js';
import { M4, _col, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { LOOK } from './look.js';

export function footing(H, h) {
  const c = Math.cos(H.ry), s = Math.sin(H.ry), at = (lx, lz) => h(H.x + lx * c + lz * s, H.z - lx * s + lz * c), hw = H.w / 2, hd = H.d / 2;
  const y = Math.max(at(0, hd + .3), at(-hw * .5, hd + .2), at(hw * .5, hd + .2)); let lo = y; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) lo = Math.min(lo, at(a * hw, b * hd));
  return { y, foot: y - lo + .3 };
}
// Thick straw thatch slab (local: x along the ridge, z from ridge (−) to eave (+), y = thickness).
// Ragged, drooping eave and gable edges; smooth colours: golden straw, weathered toward the ridge, dark underside. rag: how ragged
// (1 straw; the look's shingle or stone slabs much less)
export function thatchSlabGeo(len, sl, th, seed, rag = 1) {
  const g = new THREE.BoxGeometry(len, th, sl, 6, 1, 2), p = g.attributes.position, nr = g.attributes.normal, ca = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (z > sl / 2 - 1e-3) { const k = hash2(Math.round((x + len) * 40) + seed * 131, 9); p.setZ(i, z + (k - .5) * .24 * rag); p.setY(i, y - k * .1 * rag); }   // ragged eave
    if (Math.abs(x) > len / 2 - 1e-3) p.setX(i, x + Math.sign(x) * (hash2(Math.round((z + sl) * 40) + seed * 17, 3) - .5) * .16 * rag); }                  // ragged gable edge
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = nr.getY(i), nz = nr.getZ(i);
    if (ny < -.5) _col.copy(C.thatchUnder);                                                        // underside of the eaves
    else if (nz > .5 || Math.abs(nr.getX(i)) > .5) _col.copy(C.thatchUnder).lerp(C.thatch, y > 0 ? .55 : .2);   // cut straw edge
    else _col.copy(C.thatch).lerp(C.thatchTop, smooth(sl * .15, -sl * .5, z) * .85);               // weathered toward the ridge
    _col.multiplyScalar(1 + (vnoise(x * 1.2 + seed, z * 1.2) - .5) * .07);
    ca[i * 3] = _col.r; ca[i * 3 + 1] = _col.g; ca[i * 3 + 2] = _col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); g.deleteAttribute('uv');
  return g.toNonIndexed();
}
// ov: the eaves' overhang; gov: the gables'
export function roofParts(w, d, top, slopeDeg, ov, parts, gableCol, seed = 1, gov = .6) {
  const RF = LOOK.roof, a = slopeDeg * Math.PI / 180, ta = Math.tan(a), hs = d / 2 + ov, yR = top + (d / 2) * ta, yE = top - ov * ta, th = RF.th, sl = hs / Math.cos(a), len = w + 2 * gov;
  for (const s of [1, -1]) parts.push(thatchSlabGeo(len, sl, th, seed * 7 + (s > 0 ? 1 : 2), RF.rag).applyMatrix4(
    M4(0, (yR + yE) / 2 + Math.cos(a) * th / 2, s * hs / 2 + s * Math.sin(a) * th / 2, s * a, s < 0 ? Math.PI : 0, 0)));   // thick, overhanging, eave edge outward
  { const rb = new THREE.CylinderGeometry(RF.ridge, RF.ridge, len + .1, 6, 8), p = rb.attributes.position, ca = new Float32Array(p.count * 3);   // rounded, bundled ridge
    for (let i = 0; i < p.count; i++) { const y = p.getY(i), ring = Math.round((y / (len + .1) + .5) * 8), bound = ring % 2 === 0, r = Math.hypot(p.getX(i), p.getZ(i));
      if (r > .01) { const k = bound ? .82 : 1.04; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
      _col.copy(C.thatchTop).lerp(C.thatchUnder, bound ? .45 : 0).multiplyScalar(1 + (vnoise(y * 2 + seed, 1) - .5) * .06); ca[i * 3] = _col.r; ca[i * 3 + 1] = _col.g; ca[i * 3 + 2] = _col.b; }
    rb.setAttribute('color', new THREE.BufferAttribute(ca, 3)); rb.deleteAttribute('uv'); parts.push(rb.toNonIndexed().applyMatrix4(M4(0, yR + th * .72, 0, 0, 0, Math.PI / 2))); }
  const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, (d / 2) * ta); sh.closePath();
  for (const s of [1, -1]) parts.push(paint(new THREE.ExtrudeGeometry(sh, { depth: .12, bevelEnabled: false }), gableCol, M4(s * w / 2 - .06, top, 0, 0, Math.PI / 2, 0)));
  return yR;
}
export function houseGeometry(H) {   // one merged geometry (local: door toward +z) and the roof ridge height
  const parts = [], { w, d } = H; let top;
  if (H.foot) parts.push(paint(new THREE.BoxGeometry(w + .3, H.foot, d + .3), C.greyB, M4(0, .06 - H.foot / 2, 0), .1));   // a row house on a slope: its stone footing
  if (H.type === 'log' || H.type === 'long') {          // stacked round logs with interlocking corners (the look's wall height: thicker logs)
    const n = 5, lh = .42 * LOOK.wall; top = n * lh;
    for (let k = 0; k < n; k++) { const c = k % 2 ? C.woodLight : C.wood, y = k * lh + lh / 2;
      for (const s of [1, -1]) { parts.push(paint(new THREE.CylinderGeometry(.21, .21, w + .5, 5), c, M4(0, y, s * d / 2, 0, 0, Math.PI / 2)));
        parts.push(paint(new THREE.CylinderGeometry(.21, .21, d + .5, 5), c, M4(s * w / 2, y + lh / 2, 0, Math.PI / 2, 0, 0))); } }
    parts.push(paint(new THREE.BoxGeometry(w - .2, top, d - .2), C.daub, M4(0, top / 2, 0)));
  } else if (H.type === 'wattle') {                     // daub walls with timber posts
    top = 2.0 * LOOK.wall; parts.push(paint(new THREE.BoxGeometry(w, top, d), C.daub, M4(0, top / 2, 0), .04));
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(.22, top + .1, .22), C.wood, M4(sx * w / 2, top / 2, sz * d / 2)));
    for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(w + .2, .18, .2), C.wood, M4(0, top - .05, sz * d / 2)));
  } else { top = .55; parts.push(paint(new THREE.BoxGeometry(w, 1.0, d), C.wood, M4(0, .05, 0))); }   // half-sunken pit house
  const yR = roofParts(w, d, top, (H.type === 'pit' ? 54 : 52) + LOOK.pitch, H.type === 'pit' ? .6 : .7, parts, H.type === 'pit' ? C.wood : C.daub, Math.round(H.a));
  const doorH = H.type === 'pit' ? 1.0 : 1.6;
  parts.push(paint(new THREE.BoxGeometry(.9, doorH, .12), '#3A2818', M4(0, H.type === 'pit' ? .5 : doorH / 2, d / 2 + .08)));
  if (H.type === 'pit') parts.push(thatchSlabGeo(1.4, 1.3, .3, 5).applyMatrix4(M4(0, 1.0, d / 2 + .45, .5, 0, 0)));   // thatched porch over the sunken entrance
  return { geo: merge(parts), yR };
}
