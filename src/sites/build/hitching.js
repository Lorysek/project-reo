// The hitching post (úvazník) of a village with params.hitching, inside the palisade near gate A (the plan places it:
// CONFIG.sites.village.hitching): a wooden rail on posts, a pile of hay at one end and a wooden water trough at the other
// (CONFIG.hitching: rail length / height, posts, slots, hay and trough offsets along the rail). The riding animals stand in the slots on the village side, their heads at the rail, tied by
// a rope (entities/Mount.js). Built once after the walk grid is finalized (no rand: the hay's tufts come from a hash), so the
// world's generation is unchanged; the rail, the hay and the trough block their cells.
// HITCH = { x, z, ry, slots: [{ x, z, rot, ring: { x, y, z } }] } (world): ry turns the post's local x (along the rail) into the
// world; local +z points into the village (where the animals stand); a slot's ring is where its rope is tied on the rail.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { heightAt } from '../../world/worldData.js';
import { makePartFn } from '../../items/models.js';
import { markBlocked, markRect } from '../../nav/grid.js';

export const HITCH = { x: 0, z: 0, ry: 0, slots: [] };
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

export function buildHitching(scene, V) {   // V: the village plan (V.hitch: { x, z, th = its angle round the village centre })
  const H = CONFIG.hitching, p = V.hitch, th = p.th, ry = Math.atan2(-Math.cos(th), -Math.sin(th)) + (H.facing || 0);
  const c = Math.cos(ry), s = Math.sin(ry), toW = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });   // local → world (as group.rotation.y = ry)
  Object.assign(HITCH, { x: p.x, z: p.z, ry });
  const { p: part } = makePartFn(), g = new THREE.Group(), y0 = heightAt(p.x, p.z);
  g.position.set(p.x, y0, p.z); g.rotation.y = ry; g.name = 'hitching';
  const L = H.length, Hh = H.height, Cyl = (a, b, h, n = 6) => new THREE.CylinderGeometry(a, b, h, n);
  // the posts (sunk a little where the ground is lower) and the rail on top, with a second, lower rail between them
  for (let i = 0; i < H.posts; i++) {
    const lx = -L / 2 + .15 + i * (L - .3) / (H.posts - 1), q = toW(lx, 0), dy = heightAt(q.x, q.z) - y0;
    part(g, Cyl(.075, .09, Hh + .25 - dy, 6), 'wood', lx, (Hh + .25 + dy) / 2 - .15, 0, 0, i * .7, 0);
    part(g, Cyl(.08, .08, .05, 6), 'woodLight', lx, Hh + .1, 0);   // the cut top
  }
  part(g, Cyl(.06, .065, L + .25, 6), 'woodLight', 0, Hh, 0, 0, 0, Math.PI / 2);
  part(g, Cyl(.045, .05, L - .1, 6), 'wood', 0, Hh * .55, 0, .02, 0, Math.PI / 2);
  // the rope rings where the animals are tied (rope wound round the rail)
  HITCH.slots = H.slots.map((lx, i) => {
    part(g, new THREE.TorusGeometry(.075, .022, 4, 8), H.rope, lx, Hh, 0, 0, Math.PI / 2, 0);
    const q = toW(lx, H.stand), ring = toW(lx, .06);
    return { i, x: q.x, z: q.z, rot: Math.atan2(-s, -c), ring: { x: ring.x, y: y0 + Hh, z: ring.z } };   // facing −z local: head to the rail
  });
  // the hay pile: flattened lumps in two straw colours and a few loose wisps
  { const [hx, hz] = H.hay;
    for (let k = 0; k < 9; k++) { const a = k * 2.4, r = k ? .25 + hash(k, 1) * .35 : 0, sz = .55 - r * .5;
      part(g, new THREE.IcosahedronGeometry(sz, 0), k % 3 ? H.hayColor : H.hayDark, hx + Math.cos(a) * r, sz * .35 + (k ? 0 : .12), hz + Math.sin(a) * r, hash(k, 2), hash(k, 3) * 3, 0, 1.15, .55 + hash(k, 4) * .2, 1.1); }
    for (let k = 0; k < 7; k++) { const a = k * .9 + 1, r = .7 + hash(k, 5) * .3;
      part(g, new THREE.BoxGeometry(.3, .02, .03), H.hayColor, hx + Math.cos(a) * r, .03, hz + Math.sin(a) * r, 0, a + hash(k, 6), 0); }
    const q = toW(hx, hz); markBlocked(q.x, q.z, .75); }
  // the water trough: a long box of boards on two blocks, water inside
  { const [tx, tz] = H.trough, tw = 1.5, td = .55, th2 = .42;
    for (const sx of [-1, 1]) part(g, new THREE.BoxGeometry(.18, .16, td + .1), 'wood', tx + sx * (tw / 2 - .2), .08, tz);
    part(g, new THREE.BoxGeometry(tw, .05, td), 'woodLight', tx, .18, tz);
    for (const sz of [-1, 1]) part(g, new THREE.BoxGeometry(tw, th2, .05), 'woodLight', tx, .18 + th2 / 2, tz + sz * (td / 2 - .025));
    for (const sx of [-1, 1]) part(g, new THREE.BoxGeometry(.05, th2, td - .1), 'wood', tx + sx * (tw / 2 - .025), .18 + th2 / 2, tz);
    part(g, new THREE.BoxGeometry(tw - .1, .02, td - .1), H.water, tx, .18 + th2 - .07, tz);
    const q = toW(tx, tz); markRect(q.x, q.z, tw / 2, td / 2, ry, .1); }
  markRect(p.x, p.z, L / 2 + .05, .1, ry, .1);   // the rail
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(g);
  return g;
}
