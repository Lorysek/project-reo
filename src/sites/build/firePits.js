// Fire pits: exactly one per settlement (data/settlements.json `firePit`, units from the site's centre), in an open central
// spot the isometric camera sees. Each pit: a ring of stones, crossed logs, flickering flames with a point light, a thin
// smoke plume, and a spit on two forked posts. While meat cooks in it (gameState.firePits, items/cooking.js) the pieces hang
// on the turning spit, raw red turning brown with the progress, with sizzle sparks and thicker smoke; cooked meat stays on the
// spit browned until it is taken.
// Built with its village or town (sites/build/), in that site's random stream. The debug check `firePitOcclusion` casts rays from the pit toward the default camera (ISO_DIR) and reports
// any building, palisade, tree or rock in the way.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { rr } from '../../utils/random.js';
import { M4, jitter, merge, paint } from '../../utils/geometry.js';
import { C } from '../../world/constants.js';
import { matVC } from '../../world/materials.js';
import { heightAt } from '../../world/worldData.js';
import { markBlocked, markOccupied } from '../../nav/grid.js';
import { gameState } from '../../state/gameState.js';
import { ISO_DIR } from '../../camera/camera.js';
import { settlementDefs } from '../../world/settlements.js';

export const firePits = [];   // [{ id (the settlement's), name, x, y, z, group, flames, light, spit, meat: [mesh], meatMat, sparks, smoke }]

export const campFires = [];   // the work camps' fires (camps.js): [{ flames: [mesh] }], only their flames move; no cooking, no light of their own
const flicker = (flames, dt, t, k = 1) => flames.forEach((f, i) => { f.scale.set(1 + Math.sin(t * 13 + i) * .15, (.75 + Math.abs(Math.sin(t * 9 + i * 2.1)) * .6) * k, 1 + Math.cos(t * 11 + i) * .15); f.rotation.y += dt * (1 + i * .4); });

const SPIT_Y = 1.02, POST_X = .88;
export function buildFirePit(scene, siteId) {   // the fire pit of the settlement at that site
  for (const S of settlementDefs()) { if (S.id !== siteId) continue;
    const x = S.firePit.x, z = S.firePit.z, parts = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; parts.push(paint(jitter(new THREE.DodecahedronGeometry(.2, 0), .08), C.rock, M4(Math.cos(a) * .7, .1, Math.sin(a) * .7))); }
    for (let i = 0; i < 4; i++) parts.push(paint(new THREE.CylinderGeometry(.07, .07, 1, 5), C.wood, M4(0, .18, 0, Math.PI / 2 - .35, i * .8, 0)));
    for (const s of [1, -1]) {   // the spit's forked posts, outside the stones
      parts.push(paint(new THREE.CylinderGeometry(.045, .055, SPIT_Y + .05, 5), C.wood, M4(s * POST_X, (SPIT_Y + .05) / 2, 0)));
      for (const f of [1, -1]) parts.push(paint(new THREE.CylinderGeometry(.03, .035, .22, 4), C.wood, M4(s * POST_X, SPIT_Y + .08, f * .05, f * .45, 0, 0)));
    }
    const mesh = new THREE.Mesh(merge(parts), matVC); mesh.castShadow = mesh.receiveShadow = true;
    const group = new THREE.Group(), y = heightAt(x, z); group.position.set(x, y, z); group.add(mesh); group.userData.firePit = S.id; scene.add(group);
    markBlocked(x, z, .9); markOccupied(x, z, 1.5);
    const flames = [], fm1 = new THREE.MeshBasicMaterial({ color: C.flameOuter }), fm2 = new THREE.MeshBasicMaterial({ color: C.flameInner });
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(.24 - i * .04, .9 - i * .1, 5), i % 2 ? fm2 : fm1); f.position.set(rr(-.1, .1), .5, rr(-.1, .1)); f.rotation.y = rr(0, 6); group.add(f); flames.push(f); }
    const light = new THREE.PointLight(C.fireLight, 18, 13, 1.6); light.position.set(0, 1.1, 0); group.add(light);
    // the spit (a rod that turns while cooking) with up to cooking.maxStack pieces of meat on it
    const spit = new THREE.Group(); spit.position.y = SPIT_Y; group.add(spit);
    spit.add(new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, POST_X * 2 + .3, 5).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: C.woodLight, flatShading: true })));
    const meatMat = new THREE.MeshLambertMaterial({ color: C.meatRaw, flatShading: true }), fatMat = new THREE.MeshLambertMaterial({ color: C.meatRawFat, flatShading: true }), meat = [];
    const n = CONFIG.cooking.maxStack;
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group(); g.position.x = (i - (n - 1) / 2) * .3;
      const a = new THREE.Mesh(new THREE.IcosahedronGeometry(.14, 0), meatMat); a.scale.set(.85, 1.15, 1); a.rotation.set(i, i * 2, 0);
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(.07, 0), fatMat); b.position.set(.03, .1, .04);
      g.add(a, b); g.visible = false; spit.add(g); meat.push(g);
    }
    // sizzle sparks: tiny bright bits popping up from the meat (runtime visuals: Math.random, not the world's rand)
    const sparkMat = new THREE.MeshBasicMaterial({ color: C.flameInner, transparent: true, depthWrite: false }), sparks = [];
    for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(.022, 0), sparkMat.clone()); m.visible = false; group.add(m); sparks.push({ m, t: 0, life: 1, vx: 0, vy: 0, vz: 0 }); }
    // smoke: a thin plume always, thicker while cooking
    const smokeGeo = new THREE.IcosahedronGeometry(1, 0), smoke = [];
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(smokeGeo, new THREE.MeshLambertMaterial({ color: C.smoke, transparent: true, opacity: 0, depthWrite: false, flatShading: true }));
      m.renderOrder = 6; group.add(m); smoke.push({ m, ph: i / 10, extra: i >= 3 }); }
    firePits.push({ id: S.id, name: S.name, x, y, z, group, flames, light, spit, meat, meatMat, sparks, smoke, cookK: 0 });
  }
  return firePits;
}

// The cooking state of a pit (items/cooking.js keeps it): { item: { id, n } | null, endsAt: game time | null }
const stateOf = id => gameState.firePits?.[id] || null;
const _raw = new THREE.Color(), _done = new THREE.Color();

// Per frame: flames, light, smoke, and the meat on the spit with its sparks.
export function updateFirePits(dt, t) {
  const K = CONFIG.cooking;
  campFires.forEach((F, i) => flicker(F.flames, dt, t + i * 1.7, .8));
  _raw.set(C.meatRaw); _done.set(C.meat);
  for (const P of firePits) {
    flicker(P.flames, dt, t);
    P.light.intensity = 16 + Math.sin(t * 17) * 3 + Math.sin(t * 7.3) * 3;
    const s = stateOf(P.id), item = s?.item, cooking = !!(item && s.endsAt != null);
    const done = !!item && item.id === K.output, n = item ? Math.min(item.n, P.meat.length) : 0;
    const prog = cooking ? THREE.MathUtils.clamp(1 - (s.endsAt - gameState.time) / K.time, 0, 1) : done ? 1 : 0;
    P.meat.forEach((g, i) => { g.visible = i < n; });
    P.meatMat.color.copy(_raw).lerp(_done, prog);
    if (cooking) P.spit.rotation.x += dt * 1.6;
    P.cookK += ((cooking ? 1 : 0) - P.cookK) * Math.min(1, dt * 1.5);
    // sparks: spawned while cooking, each a short hop up and out, fading
    for (const k of P.sparks) {
      if (k.t <= 0) {
        if (!cooking || Math.random() > dt * 9) { k.m.visible = false; continue; }
        const i = Math.floor(Math.random() * n), px = P.meat[i]?.position.x ?? 0;
        k.t = k.life = .35 + Math.random() * .35; k.m.position.set(px + (Math.random() - .5) * .12, SPIT_Y - .05, (Math.random() - .5) * .12);
        k.vx = (Math.random() - .5) * .8; k.vy = .8 + Math.random() * .9; k.vz = (Math.random() - .5) * .8; k.m.visible = true;
      }
      k.t -= dt; k.vy -= dt * 3; k.m.position.x += k.vx * dt; k.m.position.y += k.vy * dt; k.m.position.z += k.vz * dt;
      k.m.material.opacity = Math.max(0, k.t / k.life); if (k.t <= 0) k.m.visible = false;
    }
    // smoke: the first puffs always (faint), the rest only while cooking
    for (const p of P.smoke) {
      const w = p.extra ? P.cookK : 1, q = (t * .12 + p.ph) % 1;
      p.m.visible = w > .01;
      p.m.position.set(q * 1.2 + Math.sin(t * .8 + p.ph * 9) * .12, 1.1 + q * 3.2, q * .5);
      p.m.scale.setScalar(.1 + q * (p.extra ? .5 : .38)); p.m.rotation.set(q * 3, q * 2, 0);
      p.m.material.opacity = Math.sin(Math.PI * q) * (p.extra ? .26 : .16) * w;
    }
  }
}

// Debug check: is the pit hidden from the default camera? Rays from a few points of the pit (its centre at two heights, the
// stone ring, the spit's ends) toward the camera (ISO_DIR); a hit on a building, the palisade, a tree or a rock counts
// (scene children tagged 'village', 'vegetation' or 'rocks', except the pit itself and smoke). → { occluded, share, hits: [names] }
const OCCLUDERS = new Set(['village', 'vegetation', 'rocks']);
export function firePitOcclusion(scene, P) {
  const objs = scene.children.filter(o => OCCLUDERS.has(o.userData.sys) && !o.userData.firePit && o.visible);
  const ray = new THREE.Raycaster(); ray.far = 200;
  const pts = [[0, .4, 0], [0, 1.1, 0], [.7, .3, 0], [-.7, .3, 0], [0, .3, .7], [0, .3, -.7], [POST_X, SPIT_Y, 0], [-POST_X, SPIT_Y, 0]];
  const hits = new Set(); let blocked = 0;
  for (const [dx, dy, dz] of pts) {
    ray.set(new THREE.Vector3(P.x + dx, P.y + dy, P.z + dz), ISO_DIR);
    const h = ray.intersectObjects(objs, true).find(i => !i.object.material?.transparent);
    if (h) { blocked++; let o = h.object; while (o.parent && o.parent !== scene) o = o.parent; hits.add(`${o.userData.sys}:${h.object.name || h.object.type}`); }
  }
  const share = blocked / pts.length;
  return { occluded: share > CONFIG.firePit.occludedShare, share, hits: [...hits] };
}
