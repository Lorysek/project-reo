// Low-poly 3D models of the items, built from primitives with flat-shaded Lambert materials (no files).
// The same builders dress the characters (worn armour, weapon in the hand, shield on the arm), draw the item icons
// (items/icons.js) and the loot bag. Colours are keys of CONFIG.colors or hex strings. An item's material (data/*.csv
// `material`) recolours its metal or wooden parts (materialPart); polished metals (CONFIG.materials shine, steel the most)
// get a Phong material with a specular highlight, and its strength is baked into the characters' vertices (hero/rig.js).
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { C } from '../world/constants.js';

const colorOf = c => C[c] || new THREE.Color(c);
// colour key → specular strength (the main and dark colours of a shiny material)
const SHINE = {};
for (const m of Object.values(CONFIG.materials)) if (m.shine) { SHINE[m.main] = m.shine; SHINE[m.dark] = m.shine * .7; }
export const shineOf = c => SHINE[c] || 0;

// A part factory with its own material cache: p(parent, geometry, colour, x, y, z, rx, ry, rz, sx, sy, sz) → mesh.
// Characters keep one cache each (the hit flash tints all of their materials). material.userData.shine = the specular strength.
export function makePartFn(mats = {}) {
  const mat = c => mats[c] || (mats[c] = Object.assign(SHINE[c]
    ? new THREE.MeshPhongMaterial({ color: colorOf(c), flatShading: true, specular: new THREE.Color().setScalar(SHINE[c]), shininess: 38 })
    : new THREE.MeshLambertMaterial({ color: colorOf(c), flatShading: true }), { userData: { shine: SHINE[c] || 0 } }));
  const p = (par, geo, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const o = new THREE.Mesh(geo, mat(c)); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz);
    o.castShadow = true; o.receiveShadow = true; par.add(o); return o;
  };
  return { p, mats };
}

// The part factory of an item made of `material` (CONFIG.materials): a metal recolours the model's metal parts (metal,
// mail → its main colour; mailDark → its dark one), wood the wooden ones (wood, woodLight → main; woodDark → dark). Other
// colours (leather grips, painted boards, the round shield's iron boss on a wooden shield) stay.
const PARTS = { metal: { metal: 'main', mail: 'main', mailDark: 'dark' }, wood: { wood: 'main', woodLight: 'main', woodDark: 'dark' } };
export function materialPart(p, material) {
  const M = material && CONFIG.materials[material], map = M && PARTS[M.parts]; if (!map) return p;
  return (par, geo, c, ...rest) => p(par, geo, typeof c === 'string' && map[c] ? M[map[c]] : c, ...rest);
}

const Cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n), Box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const Cone = (r, h, n) => new THREE.ConeGeometry(r, h, n);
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
  /* ----- the material tiers' weapons: the hand frame as above; two-handed weapons have a grip long enough for both fists
     (the right one at 0, the left one hero/animator.js twoHand.gripGap toward +y, the pommel side) ----- */
  club: { kind: 'hand', build(p, g) {   // Dřevěný kyj: a knobbly club, a thin wrapped grip swelling to a heavy knotted head
    p(g, Cyl(.024, .024, .17, 5), 'leather', 0, .02, 0); p(g, Cyl(.028, .062, .56, 6), 'wood', 0, -.34, 0); p(g, Ico(.066), 'wood', 0, -.62, 0);
    for (let i = 0; i < 7; i++) { const a = i * 2.4, y = -.3 - i * .045, r = .03 + (i / 6) * .03;   // knots spiralling round the head
      p(g, Ico(.024 + i * .002), i % 2 ? 'woodDark' : 'wood', Math.sin(a) * r, y, Math.cos(a) * r); } } },
  mace: { kind: 'hand', build(p, g) {   // palcát: a wooden haft with a leather grip, six flanges round a metal core, a top knob
    p(g, Cyl(.024, .024, .18, 5), 'leather', 0, .02, 0); p(g, Cyl(.02, .023, .4, 5), 'woodLight', 0, -.27, 0);
    p(g, Cyl(.046, .046, .15, 6), 'metal', 0, -.52, 0); p(g, Cyl(.03, .046, .04, 6), 'mailDark', 0, -.43, 0);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; p(g, Box(.016, .16, .07), 'metal', Math.sin(a) * .06, -.52, Math.cos(a) * .06, 0, a, 0); }
    p(g, Ico(.032), 'mailDark', 0, -.61, 0); } },
  greatsword: { kind: 'hand', build(p, g) {   // obouruční meč: a long grip for both hands, a wide crossguard, a long blade with a fuller
    p(g, Cyl(.022, .022, .38, 5), 'leather', 0, .1, 0); p(g, Ico(.042), 'metal', 0, .31, 0);
    p(g, Box(.05, .045, .36), 'metal', 0, -.11, 0); p(g, Box(.028, 1.0, .085), 'metal', 0, -.63, 0);
    p(g, Box(.031, .7, .022), 'mailDark', 0, -.52, 0); p(g, Cone(.043, .12, 4), 'metal', 0, -1.19, 0, Math.PI, Math.PI / 4, 0, 1, 1, .6); } },
  greataxe: { kind: 'hand', build(p, g) {   // obouruční sekera: a double-bitted head (two symmetrical wide blades on both sides of
    // the haft's head, each flaring into horns) on a long haft, held low with both hands
    p(g, Cyl(.027, .033, 1.42, 6), 'woodLight', 0, -.4, 0); p(g, Cyl(.031, .031, .2, 6), 'leather', 0, .08, 0);
    p(g, Box(.06, .2, .09), 'mailDark', 0, -1.0, 0); p(g, Cyl(.034, .034, .05, 6), 'mailDark', 0, -1.13, 0);   // the eye round the haft, its top
    for (const s of [-1, 1]) {   // a blade on each side (−z and +z), mirrored
      p(g, Box(.03, .18, .1), 'metal', 0, -1.0, .09 * s);                                    // the cheek, narrow by the eye
      p(g, Box(.026, .38, .08), 'metal', 0, -1.0, .17 * s);                                  // the wide bit
      p(g, Box(.024, .13, .09), 'metal', 0, -.83, .19 * s, -.6 * s, 0, 0); p(g, Box(.024, .13, .09), 'metal', 0, -1.17, .19 * s, .6 * s, 0, 0);   // its horns
      p(g, Box(.014, .4, .02), 'mailDark', 0, -1.0, .215 * s);                               // the honed edge
    } } },
  warhammer: { kind: 'hand', build(p, g) {   // válečné kladivo: a long haft, a heavy square head, a spike at the back
    p(g, Cyl(.026, .031, 1.32, 6), 'woodLight', 0, -.38, 0); p(g, Cyl(.031, .031, .2, 6), 'leather', 0, .08, 0);
    p(g, Box(.13, .13, .3), 'metal', 0, -1.0, -.04); p(g, Box(.15, .15, .045), 'mailDark', 0, -1.0, -.2);
    p(g, Cone(.045, .2, 4), 'metal', 0, -1.0, .2, Math.PI / 2, 0, 0); p(g, Ico(.035), 'mailDark', 0, -1.1, 0);
    for (const y of [-.86, -.9]) p(g, Box(.07, .012, .07), 'mailDark', 0, y, 0); } },   // langets binding the head to the haft

  roundShield: { kind: 'shield', build(p, g) {
    p(g, Cyl(.34, .34, .05, 10), 'shield', 0, 0, 0, 0, 0, Math.PI / 2); p(g, Box(.056, .62, .1), 'shieldPaint', 0, 0, 0);
    p(g, Cyl(.345, .345, .03, 10), 'wood', -.012, 0, 0, 0, 0, Math.PI / 2, 1, 1, 1); p(g, Ico(.07), 'metal', .04, 0, 0); } },
  ironRimShield: { kind: 'shield', build(p, g) {   // Okovaný štít: the wooden round shield with an iron rim band and a bigger iron boss
    p(g, Cyl(.34, .34, .05, 10), 'shield', 0, 0, 0, 0, 0, Math.PI / 2); p(g, Box(.056, .62, .1), 'shieldPaint', 0, 0, 0);
    p(g, new THREE.TorusGeometry(.343, .024, 4, 12), 'metal', 0, 0, 0, 0, Math.PI / 2, 0);
    p(g, Cyl(.115, .115, .02, 10), 'mailDark', .028, 0, 0, 0, 0, Math.PI / 2); p(g, Ico(.082, 1), 'metal', .045, 0, 0, 0, 0, 0, .8, 1, 1);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; p(g, Ico(.013), 'mailDark', .032, Math.sin(a) * .1, Math.cos(a) * .1); } } },
  steelBossShield: { kind: 'shield', build(p, g) {   // Štít s ocelovou puklicí: a darker painted board, a bright steel boss and rim, riveted strips
    p(g, Cyl(.34, .34, .05, 10), 'steelShieldBoard', 0, 0, 0, 0, 0, Math.PI / 2);
    p(g, Box(.056, .62, .13), 'steelShieldPaint', 0, 0, 0); p(g, Box(.054, .13, .62), 'steelShieldPaint', 0, 0, 0);
    p(g, new THREE.TorusGeometry(.343, .022, 4, 12), 'metal', 0, 0, 0, 0, Math.PI / 2, 0);
    for (let i = 0; i < 3; i++) { const a = Math.PI / 6 + i * Math.PI / 3;   // reinforcing strips across the face, riveted at both ends
      p(g, Box(.018, .56, .035), 'mailDark', .033, 0, 0, a, 0, 0);
      for (const s of [-1, 1]) p(g, Ico(.014), 'metal', .044, Math.cos(a) * .25 * s, -Math.sin(a) * .25 * s); }
    p(g, Cyl(.12, .12, .02, 10), 'mailDark', .03, 0, 0, 0, 0, Math.PI / 2); p(g, Ico(.088, 1), 'metal', .048, 0, 0, 0, 0, 0, .85, 1, 1); } },

  leatherCap: { kind: 'head', build(p, h) {
    p(h, new THREE.SphereGeometry(.168, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), 'leatherArmor', 0, .15, 0, 0, 0, 0, 1, 1.05, 1.02);
    p(h, Cyl(.172, .172, .04, 8), 'leatherDark', 0, .16, 0); p(h, Ico(.03), 'leatherDark', 0, .33, 0); } },
  spangenhelm: { kind: 'head', build(p, h) {   // conical helmet of riveted segments, rim band and nose guard
    p(h, new THREE.ConeGeometry(.165, .25, 8), 'metal', 0, .3, 0); p(h, Cyl(.168, .168, .05, 8), 'mailDark', 0, .19, 0);
    p(h, Box(.025, .12, .02), 'metal', 0, .12, .155); p(h, Ico(.025), 'mailDark', 0, .43, 0);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, o = p(h, Box(.024, .27, .02), 'mailDark', Math.sin(a) * .085, .3, Math.cos(a) * .085);
      o.rotation.order = 'YXZ'; o.rotation.set(-.58, a, 0); } } },   // leaning in with the cone
  bronzeHelm: { kind: 'head', build(p, h) {   // Bronzová přilba: a rounded bowl with a brow band, a crest ridge and cheek guards
    p(h, new THREE.SphereGeometry(.172, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 'metal', 0, .15, 0, 0, 0, 0, 1, 1.12, 1.05);
    p(h, Cyl(.176, .176, .045, 8), 'mailDark', 0, .165, 0); p(h, Box(.028, .06, .3), 'mailDark', 0, .335, -.01);
    for (const s of [-1, 1]) p(h, Box(.03, .13, .085), 'metal', .155 * s, .07, .05, 0, 0, s * .14); } },
  steelHelm: { kind: 'head', build(p, h) {   // Ocelová přilba: a one-piece conical helmet with a nose guard and a mail aventail at the back
    p(h, Cone(.17, .27, 8), 'metal', 0, .31, 0); p(h, Cyl(.172, .172, .05, 8), 'metal', 0, .19, 0); p(h, Ico(.022), 'mailDark', 0, .45, 0);
    p(h, Box(.032, .14, .022), 'metal', 0, .11, .16);
    p(h, new THREE.CylinderGeometry(.176, .215, .17, 8, 1, true, Math.PI * .3, Math.PI * 1.4), 'mailDark', 0, .09, -.01); } },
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
  bronzeScale: { kind: 'chest', build(p, { torso, armR, armL }) {   // Bronzová šupinová zbroj: rows of overlapping scales, staggered, to mid-thigh
    const r = y => .285 - (y - .05) / .6 * .055;   // the tunic's radius at height y (waist frame)
    for (let i = 0; i < 6; i++) { const y = .6 - i * .1;   // each row a short frustum flaring at its lower edge, shades alternating
      p(torso, Cyl(r(y + .05) + .006, r(y - .05) + .024, .11, 8), i % 2 ? 'mailDark' : 'metal', 0, y, 0, 0, i % 2 * Math.PI / 8, 0); }
    for (let i = 0; i < 3; i++) { const y = -.02 - i * .09, rr = .3 + i * .025;
      p(torso, Cyl(rr, rr + .03, .1, 8), i % 2 ? 'mailDark' : 'metal', 0, y, 0, 0, i % 2 * Math.PI / 8, 0); }
    p(torso, Cyl(.16, .2, .07, 8), 'leatherDark', 0, .67, 0); belt(p, torso, .3);
    for (const a of [armR, armL]) if (a) { p(a, Cyl(.09, .094, .12, 6), 'metal', 0, -.05, 0); p(a, Cyl(.094, .1, .1, 6), 'mailDark', 0, -.15, 0, 0, Math.PI / 6, 0); } } },
  steelMail: { kind: 'chest', build(p, { torso, armR, armL }) {   // Ocelová kroužková zbroj: a knee-long hauberk with long sleeves and a high collar
    p(torso, Cyl(.232, .292, .64, 8), 'mail', 0, .34, 0); p(torso, Cyl(.292, .388, .44, 8), 'mailDark', 0, -.12, 0);
    p(torso, Cyl(.39, .39, .03, 8), 'mailDark', 0, -.335, 0); p(torso, Cyl(.17, .222, .12, 8), 'mail', 0, .68, 0); p(torso, Cyl(.172, .172, .025, 8), 'mailDark', 0, .742, 0);
    belt(p, torso, .3);
    for (const a of [armR, armL]) if (a) { p(a, Cyl(.09, .084, .3, 6), 'mail', 0, -.15, 0); p(a, Cyl(.084, .078, .15, 6), 'mail', 0, -.375, 0); p(a, Cyl(.08, .08, .025, 6), 'mailDark', 0, -.44, 0); } } },
  legWraps: { kind: 'leg', build(p, l) {   // linen wraps on the shins, held by crossed leather garters
    p(l, Cyl(.08, .078, .32, 6), 'wraps', 0, -.62, 0);
    p(l, Cyl(.083, .083, .018, 6), 'leatherDark', 0, -.55, 0, 0, 0, .28); p(l, Cyl(.083, .083, .018, 6), 'leatherDark', 0, -.69, 0, 0, 0, -.28); } },
  leatherGreaves: { kind: 'leg', build(p, l) {   // leather shin guards with a knee cop
    p(l, Cyl(.09, .082, .34, 6), 'leatherArmor', 0, -.6, 0); p(l, Ico(.062), 'leatherDark', 0, -.43, .055, 0, 0, 0, 1, .8, .8);   // the knee cop rides on the shin
    for (const y of [-.5, -.7]) p(l, Cyl(.093, .093, .02, 6), 'leatherDark', 0, y, 0); } },
  bronzeGreaves: { kind: 'leg', build(p, l) {   // Bronzové chrániče: smooth shin greaves with a ridge down the front and a knee cop
    p(l, Cyl(.093, .081, .34, 7), 'metal', 0, -.6, 0); p(l, Box(.02, .3, .03), 'mailDark', 0, -.6, .088);
    p(l, Ico(.062), 'metal', 0, -.43, .055, 0, 0, 0, 1, .8, .8); p(l, Cyl(.083, .083, .02, 7), 'mailDark', 0, -.77, 0); } },
  ironGreaves: { kind: 'leg', build(p, l) {   // Železné chrániče: iron splints on a leather backing, strapped, with a knee cop
    p(l, Cyl(.088, .08, .34, 6), 'leatherDark', 0, -.6, 0);
    for (let i = 0; i < 5; i++) { const a = (i - 2) * .48; p(l, Box(.03, .31, .018), 'metal', Math.sin(a) * .091, -.6, Math.cos(a) * .091, 0, a, 0); }
    p(l, Ico(.062), 'metal', 0, -.43, .055, 0, 0, 0, 1, .8, .8);
    for (const y of [-.49, -.71]) p(l, Cyl(.095, .095, .02, 6), 'leatherDark', 0, y, 0); } },
  steelGreaves: { kind: 'leg', build(p, l) {   // Ocelové chrániče: closed plate greaves, a domed knee cop with a wing, buckled straps
    p(l, Cyl(.095, .083, .36, 8), 'metal', 0, -.6, 0); p(l, Ico(.07), 'metal', 0, -.43, .05, 0, 0, 0, 1.05, .85, .85);
    p(l, Box(.1, .05, .02), 'mailDark', 0, -.44, .095, 0, 0, 0); p(l, Cyl(.098, .098, .018, 8), 'mailDark', 0, -.78, 0);
    for (const y of [-.52, -.7]) { p(l, Cyl(.098, .098, .016, 8), 'leatherDark', 0, y, 0); p(l, Ico(.011), 'metal', .098, y, 0); } } },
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
  meat: { kind: 'free', build(p, g) {   // syrové maso: a raw red cut, a white fat cap along one side, marbling, a darker cut face
    p(g, Ico(.17, 1), 'meatRaw', 0, .1, 0, 0, .3, 0, 1.3, .55, 1);
    p(g, Ico(.15, 1), 'meatRawFat', -.06, .13, -.05, 0, .3, 0, 1.25, .45, .55);
    for (const [x, z, r] of [[.06, .05, .03], [-.03, .09, .022], [.12, -.04, .02], [-.1, .02, .018]]) p(g, Ico(r), 'meatRawFat', x, .17, z, 0, 0, 0, 1.6, .35, 1);
    p(g, Cyl(.12, .13, .03, 9), 'meatRawDark', .17, .1, .05, 0, .3, Math.PI / 2 - .2, 1, 1, .55); } },
  hide: { kind: 'free', build(p, g) {   // kůže: a rolled-up animal skin, fur outside, the pale flesh side showing at the ends, tied
    p(g, Cyl(.12, .12, .42, 9), 'hide', 0, .12, 0, 0, 0, Math.PI / 2);
    for (const s of [1, -1]) { p(g, Cyl(.1, .1, .02, 9), 'hideInner', .21 * s, .12, 0, 0, 0, Math.PI / 2); p(g, Cyl(.05, .05, .025, 7), 'hideDark', .212 * s, .12, 0, 0, 0, Math.PI / 2); }
    p(g, Box(.3, .02, .16), 'hide', .08, .015, .13, 0, .25, 0);   // a loose flap on the ground
    for (const x of [-.11, .11]) p(g, Cyl(.125, .125, .03, 9), 'sackTie', x, .12, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) p(g, Box(.04, .015, .03), 'hideDark', -.15 + i * .06, .24, (i % 2 - .5) * .05, 0, i, 0); } },
  // trophies from dangerous animals (items.csv type trophy)
  wolfTeeth: { kind: 'free', build(p, g) {   // vlčí zuby: big curved fangs hanging from a leather cord (the cord hangs in a U, face-on)
    p(g, new THREE.TorusGeometry(.26, .016, 4, 16, Math.PI), 'sackTie', 0, .3, 0, 0, 0, Math.PI);
    for (let i = 0; i < 5; i++) { const a = Math.PI * (1.2 + i * .15), x = Math.cos(a) * .26, y = .3 + Math.sin(a) * .26, l = i === 2 ? .26 : .2;
      p(g, Ico(.03), 'toothRoot', x, y, 0);
      p(g, Cone(.042, l, 5), 'tooth', x + Math.cos(a) * l / 2, y + Math.sin(a) * l / 2, 0, 0, 0, a - Math.PI / 2); } } },
  stagAntler: { kind: 'free', build(p, g) {   // jelení paroží: one shed antler, the beam curving up with forward tines, a crown
    const pts = [[0, .03, 0], [.1, .14, -.02], [.16, .3, -.04], [.15, .46, 0], [.1, .58, .04]];
    p(g, Ico(.06), 'antlerTrophy', 0, .04, 0, 0, 0, 0, 1, .7, 1);   // the burr
    for (let i = 0; i < pts.length - 1; i++) { const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]), d = b.clone().sub(a), m = a.clone().add(b).multiplyScalar(.5);
      const o = p(g, Cyl(.03 - i * .004, .034 - i * .004, d.length(), 6), 'antlerTrophy', m.x, m.y, m.z); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
    for (const [x, y, z, rz, l] of [[.05, .09, .05, -.9, .16], [.14, .26, .04, -.7, .14], [.15, .44, .05, -.5, .12], [.1, .6, .07, -.2, .1], [.07, .58, .0, .4, .1]])
      p(g, Cone(.018, l, 5), 'antlerTip', x, y + l / 2 * .6, z + .03, .9, 0, rz); } },
  mooseAntler: { kind: 'free', build(p, g) {   // losí paroží: a broad flat palm on a short beam, long points along its upper rim
    p(g, Cyl(.05, .06, .2, 6), 'antlerTrophy', -.16, .1, 0, 0, 0, .55);
    p(g, Ico(.24, 1), 'antlerTrophy', .1, .3, 0, 0, 0, .25, 1.35, .8, .2);
    for (let i = 0; i < 7; i++) { const a = .05 + i * .4, x = .1 + Math.cos(a) * .3, y = .3 + Math.sin(a) * .18, l = .18;
      p(g, Cone(.04, l, 5), 'antlerTip', x + Math.cos(a) * l * .4, y + Math.sin(a) * l * .4, 0, 0, 0, a - Math.PI / 2); } } },
  silk: { kind: 'free', build(p, g) {   // pavoučí hedvábí: a pale skein wound round a little stick, loose strands
    p(g, Cyl(.012, .012, .34, 5), 'woodLight', 0, .08, 0, 0, 0, Math.PI / 2);
    p(g, Ico(.13, 1), 'silk', 0, .1, 0, 0, 0, 0, 1.15, .78, .9);
    for (let i = 0; i < 4; i++) p(g, new THREE.TorusGeometry(.1 + i * .008, .006, 3, 12), i % 2 ? 'silkShade' : 'silk', 0, .1, 0, 0, i * .7, .3 + i * .5);
    p(g, Cyl(.004, .004, .22, 3), 'silk', .14, .03, .06, 0, .6, 1.35); } },
  bearClaws: { kind: 'free', build(p, g) {   // medvědí drápy: three long dark claws bound to a strip of hide
    p(g, Box(.2, .03, .1), 'hide', 0, .015, 0);
    for (const x of [-.06, 0, .06]) { p(g, Cone(.026, .22, 5), 'claw', x, .04, .12, Math.PI / 2 + .25, 0, 0); p(g, Ico(.028), 'clawBase', x, .04, .03); }
    p(g, Box(.22, .035, .03), 'sackTie', 0, .035, .03); } },
  carapacePlate: { kind: 'free', build(p, g) {   // článek krunýře: one glossy blue-black back plate of a Chřestinoh, amber below
    p(g, Ico(.26, 1), 'centipedeBelly', 0, .07, 0, 0, 0, 0, 1.05, .2, .72);
    p(g, Ico(.28, 1), 'centipedeChitin', 0, .12, 0, -.12, 0, 0, 1.12, .34, .8);
    p(g, Box(.06, .03, .4), 'centipedeSheen', 0, .215, 0, -.12, 0, 0);
    for (const s of [-1, 1]) { p(g, Box(.035, .025, .34), 'centipedeSheen', s * .2, .17, 0, -.12, 0, s * -.55); p(g, Cone(.04, .12, 4), 'centipedeChitin', s * .33, .08, -.05, 0, 0, s * -Math.PI / 2); }
  } },
  bread: { kind: 'free', build(p, g) {
    p(g, Ico(.2, 1), 'bread', 0, .12, 0, 0, 0, 0, 1.35, .62, 1);
    for (const x of [-.1, 0, .1]) p(g, Box(.025, .02, .18), 'breadTop', x, .235, 0, 0, .35, 0); } },
  sack: { kind: 'free', build(p, g) {   // the loot bag on the ground
    p(g, Ico(.26, 1), 'sack', 0, .22, 0, 0, 0, 0, 1, .85, 1); p(g, Cyl(.08, .13, .14, 7), 'sack', 0, .46, 0);
    p(g, Cyl(.095, .095, .04, 7), 'sackTie', 0, .45, 0); p(g, new THREE.ConeGeometry(.12, .1, 7), 'sack', 0, .56, 0, Math.PI, 0, 0); } },
};
