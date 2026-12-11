// Low-poly 3D models of the items, built from primitives with flat-shaded Lambert materials (no files).
// The same builders dress the characters (worn armour, weapon in the hand, shield on the arm), draw the item icons
// (items/icons.js) and the loot bag. Colours are keys of CONFIG.colors or hex strings.
import * as THREE from 'three';
import { C } from '../world/constants.js';

const colorOf = c => C[c] || new THREE.Color(c);

// A part factory with its own material cache: p(parent, geometry, colour, x, y, z, rx, ry, rz, sx, sy, sz) → mesh.
// Characters keep one cache each (the hit flash tints all of their materials).
export function makePartFn(mats = {}) {
  const mat = c => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: colorOf(c), flatShading: true }));
  const p = (par, geo, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, mat(c)); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz);
    o.castShadow = true; o.receiveShadow = true; par.add(o); return o;
  };
  return { p, mats };
}

const Cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n), Box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const Ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
const belt = (p, t, r) => { p(t, Cyl(r, r, .06, 8), '#3A2616', 0, .1, 0); p(t, Box(.08, .07, .04), 'metal', 0, .1, r + .01); };

/* =====================================================================
   MODELS by item `model`, each { kind, build }:
   - hand:   build(p, g) at the fist of the right hand (local −y runs from the grip to the tip along the forearm, −z is the edge)
   - shield: build(p, g) on the left forearm (the face is +x, along the forearm)
   - head:   build(p, head) in the head frame (head centre at y 0.13)
   - chest:  build(p, { torso, armR, armL }) in the torso frame (waist at y 0, shoulders at y 0.6), arms optional (shoulder at
             y 0, elbow at −0.3: a piece is skinned to the arm segment its centre lies in)
   - leg:    build(p, leg) once per leg, in the leg frame (hip at y 0, knee at −0.41, ankle at −0.8, foot at −0.84)
   - free:   build(p, g) standing on y = 0 (pack items, the loot bag)
   ===================================================================== */
export const ITEM_MODELS = {
  none: { kind: 'hand', build() {} },
  dagger: { kind: 'hand', build(p, g) {
    p(g, Cyl(.02, .02, .14, 5), 'leather', 0, .02, 0); p(g, Box(.04, .03, .14), 'metal', 0, -.06, 0);
    p(g, Box(.022, .3, .055), 'metal', 0, -.23, 0); p(g, new THREE.ConeGeometry(.03, .07, 4), 'metal', 0, -.41, 0, Math.PI, Math.PI / 4, 0, 1, 1, .6); } },
  sword: { kind: 'hand', build(p, g) {
    p(g, Cyl(.022, .022, .2, 5), 'leather', 0, .02, 0); p(g, Box(.05, .04, .26), 'metal', 0, -.09, 0);
    p(g, Box(.025, .72, .075), 'metal', 0, -.47, 0); p(g, new THREE.ConeGeometry(.04, .1, 4), 'metal', 0, -.88, 0, Math.PI, Math.PI / 4, 0, 1, 1, .6);
    p(g, Ico(.035), 'metal', 0, .13, 0); } },
  axe: { kind: 'hand', build(p, g) {
    p(g, Cyl(.025, .03, .82, 5), 'woodLight', 0, -.32, 0); p(g, Box(.04, .22, .2), 'metal', 0, -.66, -.11);
    p(g, Box(.035, .14, .1), 'metal', 0, -.57, -.19, .55, 0, 0); } },
  beardedAxe: { kind: 'hand', build(p, g) {   // longer haft, a wide blade whose lower "beard" hooks down
    p(g, Cyl(.027, .033, .98, 5), 'wood', 0, -.38, 0); p(g, Box(.05, .14, .09), 'metal', 0, -.8, -.05);
    p(g, Box(.036, .26, .16), 'metal', 0, -.82, -.16); p(g, Box(.032, .2, .1), 'metal', 0, -.95, -.22, .35, 0, 0);
    p(g, Box(.03, .08, .12), 'metal', 0, -.7, -.2, -.3, 0, 0); } },
  roundShield: { kind: 'shield', build(p, g) {
    p(g, Cyl(.34, .34, .05, 10), 'shield', 0, 0, 0, 0, 0, Math.PI / 2); p(g, Box(.056, .62, .1), 'shieldPaint', 0, 0, 0);
    p(g, Cyl(.345, .345, .03, 10), 'wood', -.012, 0, 0, 0, 0, Math.PI / 2, 1, 1, 1); p(g, Ico(.07), 'metal', .04, 0, 0); } },
  leatherCap: { kind: 'head', build(p, h) {
    p(h, new THREE.SphereGeometry(.168, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), 'leatherArmor', 0, .15, 0, 0, 0, 0, 1, 1.05, 1.02);
    p(h, Cyl(.172, .172, .04, 8), 'leatherDark', 0, .16, 0); p(h, Ico(.03), 'leatherDark', 0, .33, 0); } },
  spangenhelm: { kind: 'head', build(p, h) {   // conical helmet of riveted segments, rim band and nose guard
    p(h, new THREE.ConeGeometry(.165, .25, 8), 'metal', 0, .3, 0); p(h, Cyl(.168, .168, .05, 8), 'mailDark', 0, .19, 0);
    p(h, Box(.025, .12, .02), 'metal', 0, .12, .155); p(h, Ico(.025), 'mailDark', 0, .43, 0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, o = p(h, Box(.024, .27, .02), 'mailDark', Math.sin(a) * .085, .3, Math.cos(a) * .085);
      o.rotation.order = 'YXZ'; o.rotation.set(-.58, a, 0); } } },   // leaning in with the cone
  gambeson: { kind: 'chest', build(p, { torso, armR, armL }) {   // quilted padded coat: horizontal seams, high collar, sleeves
    p(torso, Cyl(.225, .285, .6, 8), 'gambeson', 0, .35, 0); p(torso, Cyl(.285, .355, .3, 8), 'gambeson', 0, -.05, 0);
    for (const [y, r] of [[.5, .244], [.32, .264], [.2, .277]]) p(torso, Cyl(r, r, .022, 8), 'gambesonSeam', 0, y, 0);
    p(torso, Cyl(.152, .2, .09, 8), 'gambesonSeam', 0, .66, 0); p(torso, Cyl(.33, .33, .02, 8), 'gambesonSeam', 0, -.09, 0);
    belt(p, torso, .29);
    for (const a of [armR, armL]) if (a) {   // the sleeve in two pieces, above and below the elbow (-0.3), so it bends with the arm
      p(a, Cyl(.088, .082, .3, 6), 'gambeson', 0, -.15, 0); p(a, Cyl(.082, .078, .14, 6), 'gambeson', 0, -.37, 0); p(a, Cyl(.08, .08, .02, 6), 'gambesonSeam', 0, -.43, 0); } } },
  leatherArmor: { kind: 'chest', build(p, { torso }) {   // hardened leather cuirass with shoulder guards and a skirt of strips
    p(torso, Cyl(.232, .282, .5, 8), 'leatherArmor', 0, .38, 0);
    for (const s of [-1, 1]) p(torso, Ico(.13), 'leatherDark', .25 * s, .62, 0, 0, 0, 0, 1, .55, 1.1);
    p(torso, Box(.05, .56, .02), 'leatherDark', 0, .38, .262, 0, 0, .55); p(torso, Box(.05, .56, .02), 'leatherDark', 0, .38, -.262, 0, 0, -.55);
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; p(torso, Box(.13, .28, .03), i % 2 ? 'leatherDark' : 'leatherArmor', Math.sin(a) * .335, -.06, Math.cos(a) * .335, 0, a, 0); }
    belt(p, torso, .29); } },
  mailShirt: { kind: 'chest', build(p, { torso, armR, armL }) {   // knee-long mail with short sleeves
    p(torso, Cyl(.232, .292, .64, 8), 'mail', 0, .34, 0); p(torso, Cyl(.292, .372, .36, 8), 'mail', 0, -.08, 0);
    p(torso, Cyl(.374, .374, .03, 8), 'mailDark', 0, -.255, 0); p(torso, Cyl(.17, .215, .08, 8), 'mailDark', 0, .66, 0);
    belt(p, torso, .3);
    for (const a of [armR, armL]) if (a) { p(a, Cyl(.09, .084, .3, 6), 'mail', 0, -.15, 0); p(a, Cyl(.086, .086, .025, 6), 'mailDark', 0, -.29, 0); } } },
  legWraps: { kind: 'leg', build(p, l) {   // linen wraps on the shins, held by crossed leather garters
    p(l, Cyl(.08, .078, .32, 6), 'wraps', 0, -.62, 0);
    p(l, Cyl(.083, .083, .018, 6), 'leatherDark', 0, -.55, 0, 0, 0, .28); p(l, Cyl(.083, .083, .018, 6), 'leatherDark', 0, -.69, 0, 0, 0, -.28); } },
  leatherGreaves: { kind: 'leg', build(p, l) {   // leather shin guards with a knee cop
    p(l, Cyl(.09, .082, .34, 6), 'leatherArmor', 0, -.6, 0); p(l, Ico(.062), 'leatherDark', 0, -.43, .055, 0, 0, 0, 1, .8, .8);   // the knee cop rides on the shin
    for (const y of [-.5, -.7]) p(l, Cyl(.093, .093, .02, 6), 'leatherDark', 0, y, 0); } },
  coins: { kind: 'free', build(p, g) {   // zlaťáky: stacked gold coins, each with a darker rim and a raised centre
    const coin = (x, y, z, rx = 0, rz = 0) => { const c = p(g, Cyl(.09, .09, .028, 12), 'coinEdge', x, y, z, rx, 0, rz);
      p(c, Cyl(.078, .078, .031, 12), 'coin'); p(c, Cyl(.04, .04, .034, 8), 'coin', 0, 0, 0, 0, .3, 0); };
    for (let i = 0; i < 4; i++) coin((i % 2) * .012, .014 + i * .03, 0);
    for (let i = 0; i < 2; i++) coin(.17, .014 + i * .03, .06);
    coin(-.12, .06, .12, .9, .3); } },
  cabbage: { kind: 'free', build(p, g) {   // zelí: a round head of cabbage, a pale tight core wrapped in loose outer leaves
    p(g, Ico(.15, 1), 'cabbageLight', 0, .17, 0, 0, 0, 0, 1, .95, 1);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + .3;   // outer leaves wrapping the sides, overlapping, flaring out
      p(g, new THREE.SphereGeometry(.185, 5, 3, -Math.PI * .32, Math.PI * .64, Math.PI * .26, Math.PI * .52), i % 2 ? 'cabbage' : 'cabbageDark',
        0, .16, 0, 0, a, i % 2 ? .12 : -.08, 1, 1, 1); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2;        // loose outer leaves splaying out on the ground
      const l = p(g, new THREE.SphereGeometry(.14, 6, 3, 0, Math.PI * 2, 0, Math.PI * .5), i % 2 ? 'cabbage' : 'cabbageDark', Math.sin(a) * .17, .03, Math.cos(a) * .17, 0, a, 0, .8, .3, 1);
      l.rotation.x = .45; l.rotation.order = 'YXZ'; }
    p(g, Cyl(.03, .04, .04, 6), 'cabbageDark', 0, .015, 0); } },
  sausage: { kind: 'free', build(p, g) {   // klobása: a curved, plump sausage in segments, twine-tied ends
    const n = 7, R = .2;
    for (let i = 0; i < n; i++) { const a = -.95 + 1.9 * i / (n - 1), x = Math.sin(a) * R, z = (1 - Math.cos(a)) * R - .08;
      p(g, Cyl(.058, .058, .085, 8), 'sausage', x, .06, z, 0, -a, -Math.PI / 2); }   // along the arc
    for (const a of [-1.05, 1.05]) { const x = Math.sin(a) * R, z = (1 - Math.cos(a)) * R - .08;
      p(g, Ico(.052), 'sausageDark', x, .06, z, 0, 0, 0, 1, .9, 1);
      p(g, Cyl(.014, .014, .05, 4), 'sackTie', x + Math.sign(a) * .05, .065, z + .01, 0, 0, Math.PI / 2); }
    p(g, Ico(.02), 'sausageFat', -.05, .115, .02); p(g, Ico(.016), 'sausageFat', .07, .113, .015); } },
  roastMeat: { kind: 'free', build(p, g) {   // pečené maso: a roasted haunch on the bone, browned crust, a cut showing the fat
    p(g, Ico(.17, 1), 'meatCrust', 0, .15, 0, 0, 0, 0, 1.35, .85, 1);
    p(g, Ico(.15, 1), 'meat', .03, .17, .02, 0, .4, 0, 1.25, .8, .95);
    for (const [x, z] of [[-.08, .07], [.06, .1], [.1, -.06], [-.05, -.09]]) p(g, Ico(.045), 'meatCrust', x, .27, z);
    p(g, Cyl(.1, .1, .02, 8), 'meatFat', .2, .16, 0, 0, 0, Math.PI / 2, 1, 1, .8);
    p(g, Cyl(.03, .03, .2, 6), 'bone', .27, .17, 0, 0, 0, Math.PI / 2);
    p(g, Ico(.042), 'bone', .38, .19, .02); p(g, Ico(.04), 'bone', .38, .15, -.02); } },
  bread: { kind: 'free', build(p, g) {
    p(g, Ico(.2, 1), 'bread', 0, .12, 0, 0, 0, 0, 1.35, .62, 1);
    for (const x of [-.1, 0, .1]) p(g, Box(.025, .02, .18), 'breadTop', x, .235, 0, 0, .35, 0); } },
  sack: { kind: 'free', build(p, g) {   // the loot bag on the ground
    p(g, Ico(.26, 1), 'sack', 0, .22, 0, 0, 0, 0, 1, .85, 1); p(g, Cyl(.08, .13, .14, 7), 'sack', 0, .46, 0);
    p(g, Cyl(.095, .095, .04, 7), 'sackTie', 0, .45, 0); p(g, new THREE.ConeGeometry(.12, .1, 7), 'sack', 0, .56, 0, Math.PI, 0, 0); } },
};
