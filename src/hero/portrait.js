// High-detail hero for the character window and the creation dialog only (the hero in the world stays low-poly).
// Smooth-shaded procedural body: lofted torso and limbs (hero/portraitGeo.js), rounded mitten hands with a separate thumb,
// boots with soles, a shaped head (nose, brow, eyes with whites and irises, eyelids, ears, lips), hair and beard from
// layered strand clumps, and clothing with thickness and folds: a wool tunic with embroidered trims at the hem, cuffs and
// neckline, trousers, a leather belt with a buckle and a pouch. Gear comes from the same equipment record as the in-world
// model (hero/portraitGear.js), so both always show the same items. Skeleton: the joints are named THREE.Bones (hips, spine,
// chest, neck, head, armR/foreR/handR, thighR/shinR/footR … as in the world rig, hero/rig.js) with the smooth parts and the
// gear attached rigidly to them; an AnimationMixer plays code-generated clips on them: a relaxed contrapposto with idle
// breathing, and per arm a relaxed or a guard pose (weapon upright; the shield held in front by its central handgrip, the
// arm solved by IK), cross-faded when the equipment changes.
// Materials: MeshStandard / MeshPhysical with the canvas textures of hero/textures.js. No rand: clumps use a local seed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { adiff, bump, ringBody, seeded, spindle, taper, tube } from './portraitGeo.js';
import { buildGear } from './portraitGear.js';
import { getItem, isTwoHanded } from '../items/items.js';
import { sampleClip } from './clips.js';

// the fist's grip centre in the hand (wrist) frame; y is scaled by the body's limb scale
const GRIP_AT = [0, -.078, .004];

/* ---------- body dimensions (metres, feet at y 0, facing +z) ---------- */
// torso rings: pelvis part (hips to the waist, in the pelvis frame) and chest part (waist to the neck, in the chest frame)
function bodyOf(sex) {
  if (sex === 'female') return {
    sex, hipY: .855, hipX: .093, waistY: 1.0, shoulder: [.152, 1.318, -.005], neck: [1.36, 1.5, .047], headY: 1.555, headS: .95,
    upperL: .275, foreL: .24, handL: .16, thighL: .385, shinL: .39, ankleY: .08, limbS: .93, hemY: .4,
    pelvis: [[.79, .12, .088], [.83, .168, .117], [.88, .19, .124, .132], [.94, .188, .118, .13], [.99, .16, .106], [1.03, .148, .104]],
    chest: [[.98, .152, .106], [1.03, .146, .103], [1.11, .155, .115, .11], [1.19, .16, .127, .113, .006], [1.26, .163, .121, .116], [1.31, .16, .106],
      [1.345, .136, .089], [1.375, .094, .07], [1.392, .058, .054]],
  };
  return {
    sex: 'male', hipY: .905, hipX: .092, waistY: 1.05, shoulder: [.172, 1.386, -.005], neck: [1.43, 1.585, .052], headY: 1.64, headS: 1,
    upperL: .29, foreL: .255, handL: .17, thighL: .405, shinL: .415, ankleY: .085, limbS: 1, hemY: .56,
    pelvis: [[.84, .12, .09], [.88, .158, .113], [.93, .172, .12, .125], [.99, .175, .118, .128], [1.04, .163, .112], [1.08, .158, .11]],
    chest: [[1.02, .16, .11], [1.08, .158, .11], [1.16, .168, .118, .112], [1.25, .177, .128, .118, .005], [1.33, .181, .125, .12], [1.39, .176, .11],
      [1.435, .15, .09], [1.462, .098, .074], [1.478, .062, .058]],
  };
}
export const ringsOf = list => list.map(([y, rx, rz, rzB, cz]) => ({ y, rx, rz, rzB: rzB ?? rz, cz: cz || 0 }));

// The tunic skirt below the hips: flaring to the hem, folds growing toward it (also the base of every armour skirt).
export function skirtRings(B, hemY, flare = 1) {
  const top = ringsOf(B.pelvis)[2], n = 9, out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, y = top.y + (hemY - top.y) * t;
    out.push({ y, rx: top.rx + .045 * flare * t, rz: top.rz + .05 * flare * t ** .8, rzB: top.rzB + .05 * flare * t ** .8, cz: .012 * t });
  }
  return out;
}
export const skirtFolds = (B, amp = .011, seedA = 0) => (a, y) => {
  const t = Math.max(0, Math.min(1, (ringsOf(B.pelvis)[2].y - y) / (ringsOf(B.pelvis)[2].y - B.hemY)));
  return amp * t ** 1.3 * (Math.sin(a * 6 + 1 + seedA) * .6 + Math.sin(a * 11 + 2.3) * .28 + Math.sin(a * 17 + .7) * .12);
};
// torso shell displacement: shoulders, chest, shoulder blades, cloth gathered under the belt
const torsoShape = B => (a, y) => {
  const f = B.sex === 'female', s = B.shoulder[1];
  return .01 * bump(Math.abs(adiff(Math.abs(a), Math.PI / 2)), 0, .45) * bump(y, s - .02, .035)
    + (f ? .009 * bump(a, 0, .7) * bump(y, 1.19, .05) : .006 * bump(Math.abs(adiff(a, 0)), .45, .35) * bump(y, 1.27, .04))
    + .005 * bump(Math.abs(adiff(a, Math.PI)), .55, .35) * bump(y, s - .1, .05)
    + .0035 * Math.sin(a * 14 + y * 9) * bump(y, B.waistY + .01, .045);
};

/* ---------- materials ---------- */
function makeMaterials(T) {
  const P = CONFIG.portrait.colors, rep = (tex, k) => { if (!tex) return null; const t = tex.clone(); t.repeat.copy(tex.repeat).multiplyScalar(k); return t; };
  const cloth = (color, set, k = 1, extra = {}) => new THREE.MeshPhysicalMaterial({ color, map: rep(set.map, k), normalMap: rep(set.normalMap, k), roughnessMap: rep(set.roughnessMap, k),
    roughness: 1, sheen: .7, sheenRoughness: .75, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#FFFFFF'), .35), normalScale: new THREE.Vector2(.8, .8), side: THREE.DoubleSide, ...extra });
  const leather = (color, k = 1) => new THREE.MeshStandardMaterial({ color, map: rep(T.leather.map, k), normalMap: rep(T.leather.normalMap, k), roughnessMap: rep(T.leather.roughnessMap, k), roughness: 1, side: THREE.DoubleSide });
  const trim = new THREE.MeshStandardMaterial({ map: T.trim.map.clone(), normalMap: T.trim.normalMap.clone(), roughness: .85, side: THREE.DoubleSide });
  trim.map.repeat.set(1 / .12, 1); trim.normalMap.repeat.set(1 / .12, 1);
  return {
    tunic: cloth(P.tunic, T.wool), trousers: cloth(P.trousers, T.wool), linen: cloth(P.linen, T.linen), wraps: cloth(P.wraps, T.wraps),
    gambeson: cloth(P.gambeson, T.quilt, 1, { sheen: .4 }), trim,
    boots: leather(P.boots), belt: leather(P.belt, .6), leather: leather(P.leather), leatherDark: leather(P.leatherDark), strap: leather(P.strap, .5),
    metal: new THREE.MeshStandardMaterial({ color: P.metal, metalness: .92, roughness: 1, map: T.metal.map, normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap }),
    iron: new THREE.MeshStandardMaterial({ color: P.iron, metalness: .85, roughness: 1, map: T.metal.map, normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap }),
    brass: new THREE.MeshStandardMaterial({ color: P.brass, metalness: .9, roughness: .38, normalMap: T.metal.normalMap }),
    mail: new THREE.MeshStandardMaterial({ color: P.mail, metalness: .85, roughness: 1, map: T.mail.map, normalMap: T.mail.normalMap, roughnessMap: T.mail.roughnessMap, normalScale: new THREE.Vector2(1.2, 1.2), side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ color: P.wood, map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.roughnessMap, roughness: 1 }),
    woodDark: new THREE.MeshStandardMaterial({ color: P.woodDark, map: T.wood.map, normalMap: T.wood.normalMap, roughnessMap: T.wood.roughnessMap, roughness: 1 }),
    shieldFace: new THREE.MeshStandardMaterial({ map: T.shield.map, normalMap: T.shield.normalMap, roughnessMap: T.shield.roughnessMap, roughness: 1 }),
    skin: new THREE.MeshPhysicalMaterial({ color: P.skin, roughness: 1, roughnessMap: T.skin.roughnessMap, normalMap: T.skin.normalMap, normalScale: new THREE.Vector2(.35, .35),
      sheen: .35, sheenRoughness: .6, sheenColor: new THREE.Color('#FFC9AE') }),
    lips: new THREE.MeshPhysicalMaterial({ color: P.lips, roughness: .45, sheen: .3, sheenColor: new THREE.Color('#FFB0A0') }),
    eyeWhite: new THREE.MeshPhysicalMaterial({ color: P.eyeWhite, roughness: .35, clearcoat: .6, clearcoatRoughness: .15 }),
    iris: new THREE.MeshPhysicalMaterial({ color: P.iris, roughness: .4, clearcoat: 1, clearcoatRoughness: .08 }),
    pupil: new THREE.MeshStandardMaterial({ color: '#0C0A09', roughness: .2 }),
    glint: new THREE.MeshBasicMaterial({ color: '#FFFFFF', toneMapped: false }),
    lash: new THREE.MeshStandardMaterial({ color: '#2A1C14', roughness: .8 }),
    hair: new THREE.MeshPhysicalMaterial({ color: P.hair, map: T.hair.map, normalMap: T.hair.normalMap, roughnessMap: T.hair.roughnessMap, roughness: 1,
      sheen: 1, sheenRoughness: .35, sheenColor: new THREE.Color('#FFE2B8'), side: THREE.DoubleSide }),
  };
}

/* ---------- the model ---------- */
export function createPortraitModel(textures) {
  const M = makeMaterials(textures), root = new THREE.Group();
  M.face = M.skin.clone(); M.face.vertexColors = true;   // the face: skin with a per-vertex tint (warmer cheeks, lips, nose tip)
  let rig = null, heroKey = '', worn = {}, hero = null;

  const mesh = (parent, geo, mat, pos, rot) => {
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
    if (pos) m.position.set(...pos); if (rot) m.rotation.set(...rot);
    parent.add(m); return m;
  };
  const group = (parent, pos = [0, 0, 0], rot) => { const g = new THREE.Group(); g.position.set(...pos); if (rot) g.rotation.set(...rot); parent.add(g); return g; };
  let boneList = null;   // the joints of the rig being built
  const bone = (parent, pos, name) => { const b = new THREE.Bone(); b.name = name; b.position.set(...pos); parent.add(b); boneList.push(b); return b; };
  const dispose = o => o.traverse(c => { if (c.isMesh) c.geometry.dispose(); });
  let lastT = null;
  // hair strands are collected per parent and merged into one mesh each (hundreds of clumps, a few draw calls)
  let bag = null;
  const hairGeo = (parent, geo) => { if (!bag.has(parent)) bag.set(parent, []); bag.get(parent).push(geo); };
  const flushHair = () => { for (const [parent, list] of bag) { mesh(parent, mergeGeometries(list), M.hair); list.forEach(g => g.dispose()); } bag = null; };

  function build(h) {
    if (rig) { root.remove(rig.body); dispose(rig.body); rig.mixer.stopAllAction(); rig.mixer.uncacheRoot(rig.body); }
    const B = bodyOf(h.sex), body = group(root), F = B.sex === 'female', s = B.limbS; boneList = [];
    M.hair.color.set(h.appearance.hairColor); M.hair.sheenColor.set(h.appearance.hairColor).lerp(new THREE.Color('#FFE2B8'), .55);
    const R = { B, body, M, mesh, group, hero: h };

    /* pelvis: lower torso, tunic skirt with hem, trim; legs */
    const pelvis = R.pelvis = bone(body, [0, B.hipY, 0], 'hips');
    const low = ringBody(ringsOf(B.pelvis), { seg: 40, capStart: true, disp: torsoShape(B) }); low.translate(0, -B.hipY, 0); mesh(pelvis, low, M.tunic);
    const sk = skirtRings(B, B.hemY), folds = skirtFolds(B);
    const skirt = ringBody(sk, { seg: 56, disp: folds, off: .004 }); skirt.translate(0, -B.hipY, 0); mesh(pelvis, skirt, M.tunic);
    const hem = sk[sk.length - 1], hemLoop = [];
    for (let i = 0; i < 56; i++) { const a = i / 56 * Math.PI * 2, rz = Math.cos(a) < 0 ? hem.rzB : hem.rz, d = .004 + folds(a, hem.y), k = Math.hypot(Math.sin(a) * hem.rx, Math.cos(a) * rz);
      hemLoop.push([Math.sin(a) * (hem.rx + hem.rx / k * d), hem.y - B.hipY, hem.cz + Math.cos(a) * (rz + rz / k * d)]); }
    mesh(pelvis, tube(hemLoop, .0055, { segs: 112, radial: 6, closed: true }), M.tunic);
    const band = [.006, .05].map(dy => ({ ...ringAt(sk, hem.y + dy) }));
    const tg = ringBody(band, { seg: 56, disp: folds, off: .0075, uv: 'band' }); tg.translate(0, -B.hipY, 0); mesh(pelvis, tg, M.trim);
    R.legs = [-1, 1].map(side => buildLeg(R, side));

    /* chest: upper torso, neckline trim, neck, shoulders, arms, head */
    const spine = R.spine = bone(pelvis, [0, B.waistY - B.hipY, 0], 'spine'), chest = R.chest = bone(spine, [0, 0, 0], 'chest');
    const up = ringBody(ringsOf(B.chest), { seg: 40, disp: torsoShape(B) }); up.translate(0, -B.waistY, 0); mesh(chest, up, M.tunic);
    const ch = ringsOf(B.chest), nk = ch[ch.length - 2], nk2 = ch[ch.length - 1];
    const neckTrim = ringBody([{ ...nk, y: nk.y - .006 }, { ...nk2, y: nk2.y + .004 }], { seg: 40, off: .004, uv: 'band' }); neckTrim.translate(0, -B.waistY, 0); mesh(chest, neckTrim, M.trim);
    const [n0, n1, nr] = B.neck;
    const neck = ringBody([{ y: n0, rx: nr * 1.15, rz: nr * 1.05, cz: -.004 }, { y: (n0 + n1) / 2, rx: nr, rz: nr * .95, cz: .004 }, { y: n1, rx: nr * .95, rz: nr * .9, cz: .01 }], { seg: 24 });
    neck.translate(0, -B.waistY, 0); mesh(chest, neck, M.skin);
    R.arms = [-1, 1].map(side => buildArm(R, side));
    R.head = buildHead(R, h);
    R.skeleton = new THREE.Skeleton(boneList); boneList = null;
    animateRig(R);
    return R;
  }

  /* ---------- legs: thigh, knee, shin (trousers), ankle boot with sole ---------- */
  function buildLeg(R, side) {
    const { B, M } = R, s = B.limbS, S = side < 0 ? 'R' : 'L', hip = bone(R.pelvis, [side * B.hipX, 0, 0], 'thigh' + S);
    const tf = (a, y) => .0025 * Math.sin(a * 7 + y * 30) * bump(y, -.38, .05) + .0015 * Math.sin(a * 5 + 1);
    mesh(hip, ringBody([{ y: .06, rx: .075 * s, rz: .07 * s }, { y: 0, rx: .088 * s, rz: .082 * s, rzB: .09 * s }, { y: -.15, rx: .082 * s, rz: .08 * s, rzB: .086 * s },
      { y: -.3, rx: .068 * s, rz: .066 * s }, { y: -B.thighL - .02, rx: .058 * s, rz: .058 * s }], { seg: 28, disp: tf }), M.trousers);
    const knee = bone(hip, [0, -B.thighL, 0], 'shin' + S);
    mesh(knee, new THREE.SphereGeometry(.059 * s, 20, 14), M.trousers);
    const sf = (a, y) => .004 * Math.sin(a * 6 + y * 40) * bump(y, -.28, .06);
    mesh(knee, ringBody([{ y: .01, rx: .058 * s, rz: .058 * s }, { y: -.12, rx: .058 * s, rz: .056 * s, rzB: .066 * s }, { y: -.25, rx: .05 * s, rz: .048 * s, rzB: .052 * s },
      { y: -B.shinL + .02, rx: .045 * s, rz: .045 * s }], { seg: 26, disp: sf }), M.trousers);
    const ankle = bone(knee, [0, -B.shinL, 0], 'foot' + S);
    buildBoot(R, ankle, side);
    return { hip, knee, ankle, gear: group(knee) };
  }
  function buildBoot(R, ankle, side) {
    const { B, M } = R, s = B.limbS, g = B.ankleY, sole = .013;
    mesh(ankle, ringBody([{ y: .1, rx: .054 * s, rz: .058 * s }, { y: .04, rx: .05 * s, rz: .054 * s }, { y: -.02, rx: .048 * s, rz: .058 * s, cz: .01 }], { seg: 26 }), M.boots);
    mesh(ankle, tube(Array.from({ length: 26 }, (_, i) => { const a = i / 26 * Math.PI * 2; return [Math.sin(a) * .055 * s, .1, Math.cos(a) * .059 * s]; }), .004, { segs: 52, radial: 5, closed: true }), M.boots);
    const foot = [[-.065, .033, .03], [-.045, .044, .046], [0, .046, .052], [.05, .047, .04], [.1, .05, .032], [.14, .046, .026], [.17, .034, .02], [.186, .014, .011]]
      .map(([f, rx, rz]) => ({ y: f * s, rx: rx * s, rz: rz * s, cz: g - rz * s - sole }));
    const fg = ringBody(foot, { seg: 24, capStart: true, capEnd: true }); fg.rotateX(Math.PI / 2); mesh(ankle, fg, M.boots);
    const sh = new THREE.Shape(), out = foot.map(r => [r.rx + .004, -r.y]);
    sh.moveTo(out[0][0], out[0][1]); out.forEach(p => sh.lineTo(p[0], p[1])); [...out].reverse().forEach(p => sh.lineTo(-p[0], p[1]));
    const sg = new THREE.ExtrudeGeometry(sh, { depth: sole - .004, bevelEnabled: true, bevelThickness: .002, bevelSize: .003, bevelSegments: 2, curveSegments: 4 });
    sg.rotateX(-Math.PI / 2); sg.translate(0, -g + .002, 0); mesh(ankle, sg, M.leatherDark);
  }

  /* ---------- arms: shoulder cap, sleeves with folds and embroidered cuffs, hands ---------- */
  function buildArm(R, side) {
    const { B, M } = R, s = B.limbS, [sx, sy, sz] = B.shoulder;
    const S = side < 0 ? 'R' : 'L', shoulder = bone(R.chest, [side * sx, sy - B.waistY, sz], 'arm' + S);
    mesh(shoulder, new THREE.SphereGeometry(.066 * s, 24, 16), M.tunic, [side * -.012, -.004, 0], null).scale.set(1, 1.1, 1.05);
    const fu = (a, y) => .004 * Math.sin(a * 5 + y * 35) * bump(y, -B.upperL + .03, .05);
    mesh(shoulder, ringBody([{ y: .0, rx: .064 * s, rz: .066 * s }, { y: -.08, rx: .063 * s, rz: .062 * s }, { y: -.2, rx: .055 * s, rz: .055 * s }, { y: -B.upperL - .015, rx: .05 * s, rz: .05 * s }], { seg: 26, disp: fu }), M.tunic);
    const elbow = bone(shoulder, [0, -B.upperL, 0], 'fore' + S);
    mesh(elbow, new THREE.SphereGeometry(.05 * s, 20, 14), M.tunic);
    const ff = (a, y) => .0045 * Math.sin(a * 6 + y * 50) * bump(y, -B.foreL + .07, .05);
    mesh(elbow, ringBody([{ y: .01, rx: .05 * s, rz: .05 * s }, { y: -.1, rx: .048 * s, rz: .046 * s }, { y: -B.foreL + .035, rx: .044 * s, rz: .042 * s }, { y: -B.foreL + .012, rx: .046 * s, rz: .045 * s }], { seg: 26, disp: ff }), M.tunic);
    mesh(elbow, ringBody([{ y: -B.foreL + .05, rx: .046 * s, rz: .044 * s }, { y: -B.foreL + .012, rx: .047 * s, rz: .046 * s }], { seg: 26, off: .0035, uv: 'band' }), M.trim);
    mesh(elbow, tube(Array.from({ length: 20 }, (_, i) => { const a = i / 20 * Math.PI * 2; return [Math.sin(a) * .05 * s, -B.foreL + .012, Math.cos(a) * .049 * s]; }), .004, { segs: 40, radial: 5, closed: true }), M.tunic);
    const wrist = bone(elbow, [0, -B.foreL, 0], 'hand' + S);
    mesh(wrist, ringBody([{ y: .03, rx: .025 * s, rz: .03 * s }, { y: -.008, rx: .022 * s, rz: .028 * s }], { seg: 16 }), M.skin);
    return { side, shoulder, elbow, wrist, hand: group(wrist), grip: null, gear: { upper: group(shoulder), fore: group(elbow) } };
  }
  // the hand: a relaxed mitten with a thumb, or a fist closed around a grip (axis = the grip group's y)
  function buildHand(R, arm, mode) {
    const { B, M } = R, s = B.limbS, h = arm.hand; for (const c of [...h.children]) { h.remove(c); dispose(c); }
    arm.grip = null;
    const thumb = pts => mesh(h, tube(pts, t => .0105 * s * (1 - t * .35) * Math.min(1, (1 - t) * 6 + .2), { segs: 10, radial: 8 }), M.skin);
    if (mode === 'relaxed') {
      mesh(h, ringBody([{ y: .005, rx: .02 * s, rz: .03 * s }, { y: -.035, rx: .02 * s, rz: .043 * s }, { y: -.075, rx: .018 * s, rz: .046 * s, cz: .002 },
        { y: -.11, rx: .016 * s, rz: .043 * s, cz: .008 }, { y: -.135, rx: .014 * s, rz: .034 * s, cz: .016 }, { y: -.152, rx: .01 * s, rz: .018 * s, cz: .024 }], { seg: 20, capStart: true, capEnd: true }), M.skin);
      thumb([[arm.side * -.006, -.02, .03], [arm.side * -.012, -.05, .046], [arm.side * -.014, -.078, .044], [arm.side * -.012, -.095, .036]]);
      return;
    }
    // fist: the back of the hand from the wrist, then the curled fingers wrapped round the grip
    mesh(h, ringBody([{ y: .005, rx: .02 * s, rz: .03 * s }, { y: -.035, rx: .021 * s, rz: .042 * s }, { y: -.06, rx: .024 * s, rz: .045 * s, cz: -.004 }], { seg: 20, capStart: true }), M.skin);
    // the shield's handgrip runs across the hand (along its width, z: the grip's y), the weapon's grip is turned by the pose
    const shield = mode === 'shield', [gx, gy, gz] = GRIP_AT, grip = arm.grip = group(h, [gx, gy * s, gz], shield ? [Math.PI / 2, 0, 0] : [-.06, 0, arm.side * -.05]);
    const fist = new THREE.TorusGeometry(.021 * s, .0155 * s, 12, 24); fist.rotateX(Math.PI / 2); fist.scale(1, 2.3, 1.08);
    const fm = mesh(grip, fist, M.skin); fm.position.set(shield ? 0 : arm.side * -.004, 0, 0);
    mesh(grip, new THREE.CylinderGeometry(.021 * s, .021 * s, .066 * s, 16), M.skin, [shield ? 0 : arm.side * -.004, 0, 0]);   // the closed fingers' core
    if (shield) {   // the thumb wraps the bar from the palm side, crossing the curled fingers near the inner end of the fist
      const c = gy * s, r = .041 * s, p = (ang, z) => [arm.side * -r * Math.cos(ang), c + r * Math.sin(ang), gz + z * s];
      thumb([p(1.05, .036), p(.45, .034), p(-.15, .03), p(-.7, .022)]);
    } else thumb([[arm.side * -.004, .045 * s, .03 * s], [arm.side * -.012, .03 * s, .04 * s], [arm.side * -.006, .012 * s, .045 * s], [arm.side * .012, .006 * s, .04 * s]]);
  }

  /* ---------- head: skull and face, eyes, ears, lips, brows; hair group ---------- */
  function buildHead(R, h) {
    const { B, M } = R, F = B.sex === 'female', k = B.headS;
    const neck = bone(R.chest, [0, B.neck[0] - B.waistY, 0], 'neck'), head = bone(neck, [0, B.headY - B.neck[0], .012], 'head');
    const jaw = F ? .9 : 1;
    const rings = [[-.118, .03, .035, .03, .045], [-.104, .048 * jaw, .052, .045, .036], [-.085, .062 * jaw, .07, .06, .02], [-.06, .07 * (F ? .95 : 1), .085, .078, .006], [-.03, .074, .093, .09, 0],
      [0, .077, .097, .099, -.004], [.03, .079, .096, .105, -.008], [.06, .08, .093, .107, -.01], [.09, .077, .087, .1, -.012], [.115, .066, .073, .086, -.012], [.132, .045, .049, .06, -.012], [.142, .014, .017, .02, -.012]]
      .map(([y, rx, rz, rzB, cz]) => ({ y: y * k, rx: rx * k, rz: rz * k, rzB: rzB * k, cz: cz * k }));
    // facial structure by displacement: shallow eye sockets under a brow ridge, cheekbones, the nose bridge, the groove
    // under the lower lip, chin and jaw (softer for the woman), temples
    const EY = .01, EX = .031, EA = Math.asin(EX / .078);   // eye height (mid-head), eye centre offset and its ring angle
    const socket = (a, y) => Math.max(bump(adiff(a, EA), 0, .22), bump(adiff(a, -EA), 0, .22)) * bump(y, EY, .02);
    const face = (a, y) => {
      y /= k; const ab = Math.abs(a), ad = Math.abs(adiff(a, 0));
      return k * (-.0065 * socket(a, y)
        + (F ? .0032 : .0062) * bump(ad, .33, .36) * bump(y, .033, .011)    // brow ridge
        + .0038 * bump(ad, 0, .09) * bump(y, .022, .016)                    // nose bridge between the eyes
        + (F ? .0052 : .006) * bump(ad, .72, .24) * bump(y, -.018, .018)    // cheekbones
        - .0018 * bump(ad, .5, .16) * bump(y, -.045, .02)                   // soft hollow under the cheekbone
        - .003 * bump(ad, 0, .25) * bump(y, -.067, .008)                    // groove under the lower lip
        + (F ? .0035 : .0062) * bump(ad, 0, .33) * bump(y, -.098, .014)     // chin
        + (F ? .002 : .0072) * bump(ad, 1.05, .28) * bump(y, -.078, .02)    // jaw angle
        - .004 * bump(ab, 1.2, .2) * bump(y, .05, .03) * (ad < 2 ? 1 : 0)); // temples
    };
    const skull = ringBody(rings, { seg: 64, disp: face, capStart: true, capEnd: true });
    // the eyeballs sit just behind the skin of the sockets (slightly recessed under the brow); the skin inside the eye
    // opening is carved back behind them so only the lids frame the eye
    const r = .0132 * k, eyes = [-1, 1].map(sd => {
      const pos = skull.attributes.position; let zs = 0, n = 0;
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i) - sd * EX * k) < .005 * k && Math.abs(pos.getY(i) - EY * k) < .005 * k && pos.getZ(i) > 0) { zs += pos.getZ(i); n++; }
      return { sd, c: new THREE.Vector3(sd * EX * k, EY * k, (n ? zs / n : .08 * k) - r + .0012 * k), yaw: sd * .2 };
    });
    carveSockets(skull, eyes, r);
    tintFace(skull, (x, y, z) => {   // subtle skin tone variation: warmer cheeks, lips and nose tip, slightly darker sockets
      const a = Math.atan2(x, z), ad = Math.abs(a), yy = y / k;
      const warm = (F ? .9 : .75) * bump(ad, .62, .3) * bump(yy, -.028, .026) + .7 * bump(ad, 0, .3) * bump(yy, -.057, .012) + .45 * bump(ad, 0, .14) * bump(yy, -.03, .016);
      const dark = socket(a, yy) * .8 + .5 * bump(ad, .4, .2) * bump(yy, -.006, .008);
      return [1 - .04 * dark, 1 - .16 * warm - .07 * dark, 1 - .19 * warm - .05 * dark];
    });
    mesh(head, skull, M.face);
    // nose: bridge to tip, then the alae
    const nose = group(head, [0, .03 * k, .089 * k], [-.08, 0, 0]), ns = F ? .9 : 1;
    mesh(nose, ringBody([[0, .008, .006, 0], [-.02, .0095, .009, .006], [-.04, .012, .013, .013], [-.052, .015, .016, .017], [-.06, .012, .012, .018], [-.064, .005, .005, .016]]
      .map(([y, rx, rz, cz]) => ({ y: y * k * ns, rx: rx * k * ns, rz: rz * k * ns, cz: cz * k * ns })), { seg: 18, capStart: true, capEnd: true }), M.skin);
    for (const sd of [-1, 1]) mesh(nose, new THREE.SphereGeometry(.0085 * k * ns, 12, 8), M.skin, [sd * .012 * k * ns, -.056 * k * ns, .008 * k], null).scale.set(1, .8, 1);
    for (const E of eyes) {
      const sd = E.sd;
      buildEye(head, E, r, F);
      // brow: a tapered strand along the brow ridge (finer for the woman)
      mesh(head, tube([[sd * .012, .037, .094], [sd * .03, .042, .092], [sd * .048, .04, .084], [sd * .06, .033, .073]].map(p => p.map(v => v * k)), spindle((F ? .0026 : .0042) * k, .3), { segs: 12, radial: 5 }), M.hair);
      // ear: a flattened shell with a rim
      const ear = group(head, [sd * .078 * k, -.004 * k, -.012 * k], [0, sd * -.25, sd * .08]);
      mesh(ear, new THREE.SphereGeometry(.022 * k, 16, 12), M.skin).scale.set(.38, 1.35, .82);
      const rim = new THREE.TorusGeometry(.018 * k, .0045 * k, 6, 16, Math.PI * 1.5); rim.rotateY(Math.PI / 2); rim.rotateX(-Math.PI * .25); rim.scale(1, 1.4, 1);
      mesh(ear, rim, M.skin, [sd * .004 * k, 0, 0]);
    }
    // lips
    // lips: a little fuller for the woman, set into the face rather than in front of it
    const lipW = F ? .0225 : .022, lp = F ? .0053 : .0045;
    mesh(head, tube([[-lipW, -.051, .083], [-.011, -.0475, .0905], [0, -.049, .0925], [.011, -.0475, .0905], [lipW, -.051, .083]].map(p => p.map(v => v * k)), spindle(lp * k, .35), { segs: 16, radial: 8 }), M.lips);
    mesh(head, tube([[-lipW * .9, -.054, .082], [-.01, -.06, .0875], [0, -.061, .0885], [.01, -.06, .0875], [lipW * .9, -.054, .082]].map(p => p.map(v => v * k)), spindle((lp + .0009) * k, .35), { segs: 16, radial: 8 }), M.lips);
    const hairG = group(head), crown = group(hairG);
    bag = new Map(); buildHair(R, h, hairG, crown, k); flushHair();
    return { head, hair: hairG, crown, gear: group(head) };
  }

  /* ---------- eyes: eyeball in a socket, upper lid over the top of the iris, a subtle lower lid, lash line ---------- */
  // E = { sd, c (centre in the head frame), yaw }; r = eyeball radius. The white and the lids are widened × EW across, so
  // the opening is about a fifth of the head wide; the iris and pupil sit on a round cap that looks straight ahead.
  const EW = 1.24, TU = .55, TL = .35, EU = .26, EL = .45, IRIS = .44;   // lid tilts (rad), lid edges (elevation, rad), iris / r
  function buildEye(head, E, r, F) {
    const g = group(head, E.c.toArray(), [0, E.yaw, 0]), lids = group(g); lids.scale.set(EW, 1, 1);
    const wg = new THREE.SphereGeometry(r, 32, 20); wg.rotateX(Math.PI / 2); mesh(lids, wg, M.eyeWhite);
    // iris, pupil, a tiny specular highlight (looking forward: undo the yaw of the eye group)
    const look = group(g, [0, 0, 0], [0, -E.yaw, 0]), ri = r * 1.03, ia = Math.asin(IRIS / 1.03);
    mesh(look, new THREE.SphereGeometry(ri, 28, 6, 0, Math.PI * 2, 0, ia), M.iris, null, [Math.PI / 2, 0, 0]);
    mesh(look, new THREE.SphereGeometry(ri * 1.002, 20, 4, 0, Math.PI * 2, 0, ia * .4), M.pupil, null, [Math.PI / 2, 0, 0]);
    const hl = new THREE.Vector3(.32, .38, 1).normalize().multiplyScalar(ri * 1.01);
    mesh(look, new THREE.SphereGeometry(r * .075, 8, 6), M.glint, hl.toArray());
    // lids: shells round the eyeball, their edge planes tilted back so the upper edge arches up and the lower one down
    const rl = r * 1.06, thU = Math.PI / 2 - EU + TU, thL = Math.PI / 2 - EL + TL;
    mesh(lids, new THREE.SphereGeometry(rl, 36, 14, 0, Math.PI * 2, 0, thU), M.skin, null, [-TU, 0, 0]);
    mesh(lids, new THREE.SphereGeometry(rl * .995, 36, 10, 0, Math.PI * 2, Math.PI - thL, thL), M.skin, null, [TL, 0, 0]);
    // lid margins: a dark lash line on the upper edge, a thin skin rim on the lower one
    const aU = new THREE.Vector3(0, Math.cos(TU), -Math.sin(TU)), aL = new THREE.Vector3(0, -Math.cos(TL), -Math.sin(TL));
    const edge = (ax, th, other, thO, rr) => {
      const x = new THREE.Vector3(1, 0, 0), w = new THREE.Vector3().crossVectors(x, ax).normalize(); if (w.z < 0) w.negate();
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const ph = i / 40 * Math.PI, p = ax.clone().multiplyScalar(Math.cos(th)).addScaledVector(x, Math.sin(th) * Math.cos(ph)).addScaledVector(w, Math.sin(th) * Math.sin(ph));
        if (p.dot(other) <= Math.cos(thO) + .02) pts.push(p.multiplyScalar(rr));
      }
      return pts;
    };
    const up = edge(aU, thU, aL, thL, rl * 1.01), lo = edge(aL, thL, aU, thU, rl * 1.005);
    if (up.length > 3) mesh(lids, tube(up, t => r * (F ? .085 : .07) * (.35 + .65 * Math.sin(Math.PI * t)), { segs: 24, radial: 6 }), M.lash);
    if (lo.length > 3) mesh(lids, tube(lo, t => r * .045 * (.3 + .7 * Math.sin(Math.PI * t)), { segs: 24, radial: 5 }), M.skin);
  }
  // push the skin inside each eye opening back behind the eyeball (smoothly blending out round it)
  function carveSockets(geo, eyes, r) {
    const p = geo.attributes.position, d = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) for (const E of eyes) {
      d.set(p.getX(i), p.getY(i), p.getZ(i)).sub(E.c);
      q.copy(d).applyAxisAngle(new THREE.Vector3(0, 1, 0), -E.yaw); q.x /= EW;
      if (q.z < -r * .2) continue;
      const rho = Math.hypot(q.x, q.y * 1.5) / r, f = 1 - Math.min(1, Math.max(0, (rho - 1.0) / .7)), len = d.length(), target = r * .8;
      if (f <= 0 || len <= target) continue;
      const s = f * f * (3 - 2 * f), nl = len - s * (len - target);
      p.setXYZ(i, E.c.x + d.x * nl / len, E.c.y + d.y * nl / len, E.c.z + d.z * nl / len);
    }
    geo.computeVertexNormals();
  }
  // per-vertex skin tint (multiplies the skin colour): fn(x, y, z) → [r, g, b]
  function tintFace(geo, fn) {
    const p = geo.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) c.set(fn(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }

  /* ---------- hair: a scalp layer plus strand clumps; styles per sex; the beard ---------- */
  function buildHair(R, h, hairG, crown, k) {
    const { M } = R, st = h.appearance.hairStyle, S = { c: [0, .03 * k, -.012 * k], r: [.086 * k, .114 * k, .106 * k] }, rnd = seeded(7 + st.length * 13);
    const on = (th, ph, off) => { const d = [Math.sin(th) * Math.cos(ph), Math.sin(ph), Math.cos(th) * Math.cos(ph)];
      return new THREE.Vector3(S.c[0] + d[0] * (S.r[0] + off), S.c[1] + d[1] * (S.r[1] + off), S.c[2] + d[2] * (S.r[2] + off)); };
    const covered = st === 'covered';
    const lineFront = covered ? .9 : st === 'short' ? .5 : .45;   // hairline elevation (rad) at the forehead
    const hairline = th => { const a = Math.abs(adiff(th, 0)); return a < 1 ? lineFront - .25 * (a / 1) ** 2 : a < 1.8 ? .25 - (a - 1) * .45 : -.1 - (a - 1.8) * .35; };
    // scalp layer: the skull ellipsoid pushed out, sunk below the hairline
    const cap = new THREE.SphereGeometry(1, 48, 32), p = cap.attributes.position, off = covered ? .018 : .006;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), th = Math.atan2(x, z), ph = Math.asin(Math.max(-1, Math.min(1, y)));
      const t = Math.max(0, Math.min(1, (ph - hairline(th) + .06) / .08)), q = on(th, ph, off * t - .012 * (1 - t));
      p.setXYZ(i, q.x, q.y, q.z);
    }
    cap.computeVertexNormals();
    mesh(crown, cap, covered ? M.linen : M.hair);
    const clump = (parent, pts, r) => hairGeo(parent, tube(pts, spindle(r, .2), { segs: Math.max(6, pts.length * 2), radial: 5 }));
    // a clump that follows the scalp from (th, ph) toward a target direction
    const scalpClump = (parent, th0, ph0, th1, ph1, n = 5, r = .0065 * k, lift = 0) => {
      const pts = []; for (let i = 0; i <= n; i++) { const t = i / n; pts.push(on(th0 + adiff(th1, th0) * t, ph0 + (ph1 - ph0) * t, .004 * k + .006 * k * Math.sin(Math.PI * t * .8) + lift * t)); }
      clump(parent, pts, r);
    };
    const F = R.B.sex === 'female';
    if (covered) {   // linen head covering: the cap above (in linen), a woven band and a drape over the nape
      const band = []; for (let i = 0; i < 40; i++) { const th = i / 40 * Math.PI * 2; band.push(on(th, hairline(th) + .02, .02 * k)); }
      mesh(crown, tube(band, .0055 * k, { segs: 80, radial: 6, closed: true }), M.wraps);
      const dr = ringBody([[.0, .08, .09, -.02], [-.07, .1, .11, -.035], [-.16, .125, .13, -.045], [-.26, .15, .15, -.05]].map(([y, rx, rz, cz]) => ({ y: y * k, rx: rx * k, rz: rz * k, cz: cz * k })),
        { seg: 30, a0: Math.PI / 2 + .25, a1: Math.PI * 1.5 - .25, disp: (a, y) => .006 * Math.sin(a * 7) * Math.min(1, -y / .15 + .2) });
      mesh(hairG, dr, M.linen);
      return;
    }
    if (st === 'short' || st === 'tied') {
      for (let i = 0; i < 150; i++) {
        const th = (rnd() * 2 - 1) * Math.PI, ph0 = hairline(th) + .05 + rnd() * (1.45 - hairline(th));
        if (st === 'short') {
          const len = .45 + rnd() * .35, front = Math.abs(adiff(th, 0)) < 1.2;
          scalpClump(crown, th, ph0, th + (rnd() - .5) * .3 + (front ? 0 : 0), Math.max(hairline(th) - .02, ph0 - len), 4, (.006 + rnd() * .003) * k);
        } else scalpClump(crown, th, ph0, Math.PI, -.25, 7, (.006 + rnd() * .003) * k);
      }
      if (st === 'tied') {   // the tail: clumps from the tie at the back of the head down onto the upper back
        const T = on(Math.PI, -.25, .01 * k);
        for (let i = 0; i < 18; i++) {
          const sx = (rnd() - .5) * .03, sz = (rnd() - .5) * .02, L = .26 + rnd() * .08;
          clump(hairG, [T, [T.x + sx * .5, T.y - .05, T.z - .02 + sz * .5], [T.x + sx, T.y - .14, T.z - .045 + sz], [T.x + sx * 1.4, T.y - L, T.z - .06 + sz]], (.0075 + rnd() * .003) * k);
        }
        mesh(hairG, new THREE.TorusGeometry(.016 * k, .005 * k, 8, 16), M.strap, [T.x, T.y - .015, T.z - .004], [Math.PI / 2 - .4, 0, 0]);
      }
    } else {   // braids: a centre parting, the hair swept back over the scalp
      const targets = st === 'braid' ? [[Math.PI, -.45]] : [[Math.PI * .68, -.5], [-Math.PI * .68, -.5]];
      for (let i = 0; i < 160; i++) {
        const side = rnd() < .5 ? -1 : 1, th = side * (.05 + rnd() * (Math.PI - .1)), ph0 = Math.min(1.5, hairline(th) + .04 + rnd() * (1.5 - hairline(th)));
        const tg = targets.length === 1 ? targets[0] : targets[side < 0 ? 1 : 0];
        scalpClump(crown, th, ph0, tg[0], tg[1], 7, (.0065 + rnd() * .003) * k);
      }
      for (const [th, ph] of targets) {
        const N = on(th, ph, .008 * k), single = targets.length === 1, sd = Math.sign(Math.sin(th));
        const path = single ? [N, [N.x, N.y - .12, N.z - .03], [N.x, N.y - .28, N.z - .05], [N.x, N.y - .45, N.z - .052]]
          : [N, [N.x + sd * .03, N.y - .1, N.z + .07], [N.x + sd * .045, N.y - .19, N.z + .17], [N.x + sd * .04, N.y - .38, N.z + .215]];
        braid(hairG, path.map(q => q.isVector3 ? q : new THREE.Vector3(...q)), single ? .021 * k : .017 * k);
      }
    }
    if (!F && h.appearance.beard) beard(hairG, k, rnd);
  }
  // a three-strand braid along a path, tied at the end with a short tuft
  function braid(parent, path, w) {
    const curve = new THREE.CatmullRomCurve3(path), L = curve.getLength(), n = Math.max(24, Math.round(L / .006)), fr = curve.computeFrenetFrames(n, false);
    for (let s = 0; s < 3; s++) {
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n, c = curve.getPointAt(t), ph = t * L / .035 * Math.PI * 2 + s * Math.PI * 2 / 3, taper2 = 1 - t * .3;
        pts.push(c.clone().addScaledVector(fr.binormals[i], Math.sin(ph) * w * .55 * taper2).addScaledVector(fr.normals[i], Math.sin(ph * 2) * w * .22 * taper2));
      }
      hairGeo(parent, tube(pts, t => w * .55 * (1 - t * .3), { segs: n * 2, radial: 7 }));
    }
    const end = curve.getPointAt(1), dir = curve.getTangentAt(1);
    mesh(parent, new THREE.TorusGeometry(w * .45, w * .14, 8, 16), M.strap, end.toArray()).lookAt(end.clone().add(dir));
    const rnd = seeded(91);
    for (let i = 0; i < 9; i++) { const sp = new THREE.Vector3((rnd() - .5) * w, 0, (rnd() - .5) * w);
      hairGeo(parent, tube([end, end.clone().addScaledVector(dir, .03).add(sp.clone().multiplyScalar(.5)), end.clone().addScaledVector(dir, .06).add(sp)], taper(w * .22, .001), { segs: 6, radial: 5 })); }
  }
  // the beard: a shell hugging the jaw (sunk under the skin round the mouth) covered with short dense clumps, and a moustache
  function beard(parent, k, rnd) {
    const rings = [[-.012, .078, .088, -.004], [-.045, .081, .097, 0], [-.075, .077, .095, .012], [-.105, .063, .085, .03], [-.135, .043, .066, .047], [-.158, .022, .04, .058], [-.17, .005, .01, .062]]
      .map(([y, rx, rz, cz]) => ({ y: y * k, rx: rx * k, rz: rz * k, cz: cz * k }));
    const sm = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    // where the skin shows: the mouth and chin centre, the upper cheeks
    const hole = (a, y) => Math.max(bump(a, 0, .42) * sm(-.068 * k, -.058 * k, y), bump(a, 0, 1.05) * sm(-.03 * k, -.012 * k, y));
    const at = (a, y, off) => { const r = ringAt(rings, y), rz = Math.cos(a) < 0 ? r.rzB : r.rz; return new THREE.Vector3(Math.sin(a) * (r.rx + off), y, r.cz + Math.cos(a) * (rz + off)); };
    mesh(parent, ringBody(rings, { seg: 40, a0: -1.85, a1: 1.85, capEnd: true, disp: (a, y) => -.016 * k * hole(a, y) + .0012 * k * Math.sin(a * 23 + y * 300) }), M.hair);
    for (let i = 0; i < 260; i++) {
      const a = (rnd() * 2 - 1) * 1.8, y = (-.015 - rnd() * .135) * k;
      if (hole(a, y) > .25 || Math.abs(a) > 1.55 && y > -.03 * k) continue;
      const len = (.018 + rnd() * .02) * k, y2 = Math.max(rings[rings.length - 1].y + .004, y - len);
      const p0 = at(a, y, .001 * k), p1 = at(a * .97, (y + y2) / 2, (.0045 + rnd() * .002) * k), p2 = at(a * .94, y2, .002 * k);
      hairGeo(parent, tube([p0, p1, p2], spindle((.0032 + rnd() * .0018) * k, .3), { segs: 8, radial: 5 }));
    }
    for (const sd of [-1, 1]) for (let i = 0; i < 6; i++) {   // moustache, drooping into the beard at the mouth corners
      const x0 = sd * (.003 + i * .0035) * k, dz = -i * .0012;
      hairGeo(parent, tube([[x0, -.041 * k, (.098 + dz) * k], [sd * (.012 + i * .004) * k, -.047 * k, (.097 + dz) * k], [sd * (.024 + i * .003) * k, -.06 * k, (.088 + dz) * k], [sd * (.027 + i * .002) * k, -.072 * k, (.082 + dz) * k]],
        spindle(.0034 * k, .3), { segs: 10, radial: 5 }));
    }
  }

  /* ---------- pose: clips on the skeleton (contrapposto, breathing, the arms by what they hold) ---------- */
  // one loop of 8.6 s: breathing every 4.3 s, a slower sway every 8.6 s
  function animateRig(R) {
    const T = 8.6, n = 43, W = Math.PI * 2, br = t => Math.sin(t * W / 4.3), sw = t => Math.sin(t * W / T);
    const mixer = R.mixer = new THREE.AnimationMixer(R.body);
    const act = (name, bones, fn, opts) => { const a = mixer.clipAction(sampleClip(name, T, n, fn, bones, opts)); a.play(); return a; };
    const body = ['hips', 'spine', 'chest', 'neck', 'head', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'];
    act('portrait:stand', body, t => { const b = br(t), b2 = sw(t); return {
      hipsPos: [0, R.B.hipY - .004, 0], hips: [0, .05, -.035 + b2 * .004], spine: [.02, -.06, .055 - b2 * .004],
      chest: [-b * .01, 0, 0], chestScale: [1 + b * .006, 1 + b * .004, 1 + b * .011], head: [.03 + b * .008, .14 + b2 * .02, -.035],
      thighR: [.01, 0, .035], shinR: [.02, 0, 0], footR: [-.03, 0, -.035], thighL: [-.15, -.12, .045], shinL: [.27, 0, 0], footL: [-.12, 0, -.01] }; },
      { hips: [0, R.B.hipY, 0], scale: ['chest'] });
    // weapon arm: relaxed, or the guard (forearm forward, fist at waist-to-chest height; the grip turns the weapon upright)
    // shield arm: relaxed, or reaching forward and a little left, the elbow slightly bent, the fist on the shield's handgrip
    // (solved once per body by shieldArmIK; the shield hangs on the fist's grip group, R.shieldMount)
    const SA = CONFIG.portrait.guard.shieldArm, ik = shieldArmIK(R.B), _qb = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0);
    R.shieldMount = ik.mount;
    R.arm = {
      R: { relaxed: act('portrait:armR:relaxed', ['armR', 'foreR', 'handR'], t => { const b = br(t); return { armR: [.05 + b * .01, 0, -.07 - b * .006], foreR: [-.14, 0, 0], handR: [0, .2, 0] }; }),
           guard: act('portrait:armR:guard', ['armR', 'foreR', 'handR'], t => { const g = CONFIG.portrait.guard; return { armR: [g.armR[0] + br(t) * .008, g.armR[1], g.armR[2]], foreR: g.foreR }; }),
           // a two-handed weapon rests on the right shoulder, the fist in front of it
           carry: act('portrait:armR:carry', ['armR', 'foreR', 'handR'], t => { const c = CONFIG.portrait.guard.carry; return { armR: [c.armR[0] + br(t) * .008, c.armR[1], c.armR[2]], foreR: c.foreR }; }), w: 0, wc: 0 },
      L: { relaxed: act('portrait:armL:relaxed', ['armL', 'foreL', 'handL'], t => { const b = br(t); return { armL: [.03 + b * .01, 0, .1 + b * .006], foreL: [-.16, 0, 0], handL: [0, -.2, 0] }; }),
           guard: act('portrait:armL:guard', ['armL', 'foreL', 'handL'], t => ({ armL: ik.armL.clone().multiply(_qb.setFromAxisAngle(_x, br(t) * SA.breathe)), foreL: ik.foreL, handL: ik.handL })),
           // a second dagger: the weapon arm's guard mirrored (Euler x kept, y and z negated)
           dagger: act('portrait:armL:dagger', ['armL', 'foreL', 'handL'], t => { const g = CONFIG.portrait.guard; return { armL: [g.armR[0] + br(t) * .008, -g.armR[1], -g.armR[2]], foreL: [g.foreR[0], -g.foreR[1], -g.foreR[2]] }; }), w: 0, wd: 0 },
    };
  }
  // advance the mixer; the arm poses cross-fade toward what is worn (snap: jump there at once)
  function pose(R, dt, snap) {
    const offW = getItem(worn.shield)?.type === 'weapon', ease = (w, want) => snap ? want : w + (want - w) * (1 - Math.exp(-dt / .08));
    const two = isTwoHanded(worn.weapon);
    for (const [s, want, wantD, wantC] of [['R', worn.weapon && !two ? 1 : 0, 0, two ? 1 : 0], ['L', worn.shield && !offW ? 1 : 0, offW ? 1 : 0, 0]]) {
      const A = R.arm[s]; A.w = ease(A.w, want); A.wd = ease(A.wd || 0, wantD); A.wc = ease(A.wc || 0, wantC);
      A.guard.setEffectiveWeight(A.w); A.dagger?.setEffectiveWeight(A.wd); A.carry?.setEffectiveWeight(A.wc);
      A.relaxed.setEffectiveWeight(Math.max(0, 1 - A.w - A.wd - A.wc));
    }
    R.mixer.update(dt);
    // the grips, oriented in the chest frame: a weapon upright, a little forward and outward (the left one mirrored); a
    // two-handed weapon rests over the right shoulder, its head behind it
    const G = CONFIG.portrait.guard;
    for (const [i, on, dir] of [[0, worn.weapon, two ? G.carry.dir : G.weaponDir], [1, offW, G.weaponDir]]) {
      const arm = R.arms[i]; if (!on || !arm.grip) continue;
      const d = _v1.set(...dir).normalize(); if (i) d.x = -d.x;
      const y = _v2.copy(d).negate(), z = _v3.set(0, 0, -1).addScaledVector(y, y.z).normalize();
      orientIn(arm.grip, R.chest, _v4.crossVectors(y, z), y, z);
    }
    // the shield needs nothing here: it hangs on the left fist's grip group (its handgrip in the fist)
  }
  // Set o's orientation (and position) so that its local axes are x, y, z (and its origin is pos) in the frame of `ref`.
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _v5 = new THREE.Vector3();
  const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _m4 = new THREE.Matrix4();
  function orientIn(o, ref, x, y, z, pos = null) {
    ref.updateWorldMatrix(true, false); o.parent.updateWorldMatrix(true, false);
    _qa.setFromRotationMatrix(_m4.makeBasis(x, y, z)).premultiply(ref.getWorldQuaternion(_qb));
    o.quaternion.copy(o.parent.getWorldQuaternion(_qb).invert().multiply(_qa));
    if (pos) o.position.copy(o.parent.worldToLocal(ref.localToWorld(pos.clone())));
  }

  /* ---------- equipment ---------- */
  function dress(eq, force) {
    const id = s => eq?.[s]?.id ?? null;
    for (const slot of ['head', 'chest', 'legs', 'shield', 'weapon']) {
      if (!force && worn[slot] === id(slot)) continue;
      worn[slot] = id(slot);
      if (slot === 'weapon' || slot === 'shield') {
        const arm = rig.arms[slot === 'weapon' ? 0 : 1];
        buildHand(rig, arm, worn[slot] ? (slot === 'weapon' || getItem(worn[slot])?.type === 'weapon' ? 'grip' : 'shield') : 'relaxed');   // a second dagger: a weapon grip
      }
      const it = getItem(worn[slot]);
      buildGear(rig, slot, it?.model ?? null, worn, it?.material ?? null);   // in the item's material (portraitGear.js)
    }
    rig.head.crown.visible = !worn.head;   // under head gear the crown hair (or the covering's cap) is hidden; braids, tails and beard stay
    buildGear(rig, 'belt', null, worn);    // the belt sits over the outermost torso layer
  }

  return {
    root,
    get hero() { return hero; },
    // hero = { sex, name, appearance { hairColor, hairStyle, beard } }
    setHero(h, eq) {
      const key = JSON.stringify([h.sex, h.appearance]); hero = h;
      if (key === heroKey && rig) return;
      heroKey = key; rig = build(h); worn = {}; dress(eq, true); pose(rig, 0, true);
    },
    setEquipment(eq) { if (rig) { dress(eq, false); pose(rig, 0, false); } },
    // debug (shield clearance check): the pose at loop time t with the arm poses snapped; the parts to compare
    debugPose(t) { if (!rig) return null; rig.mixer.setTime(t); pose(rig, 0, true); rig.body.updateMatrixWorld(true);
      return { frame: getItem(worn.shield)?.type === 'shield' ? rig.shieldFace : null, shield: rig.shieldFace, arm: rig.arms[0].shoulder, armL: rig.arms[1].shoulder, handL: rig.arms[1].hand, gripL: rig.arms[1].grip }; },
    animate(t) { if (!rig) return; const dt = lastT === null ? 0 : Math.min(.1, Math.max(0, t - lastT)); lastT = t; pose(rig, dt, false); },
  };
}

// The shield arm's guard, in the chest frame (the arm bones have no rest rotation): the fist's grip centre goes to
// `grip` (from the shoulder, scaled by the arm length); the hand turns palm down so the grip axis (the hand's width) lies
// along the shield's handgrip, horizontal across the shield face; the wrist bends the hand partway from the forearm's line
// toward the shield's facing; the elbow is a hinge (local x) whose bend plane holds the shoulder, the wrist and the pole.
// → { armL, foreL, handL: bone quaternions, mount: the shield's rotation in the fist's grip frame (its handgrip on the grip axis) }
function shieldArmIK(B) {
  const V = THREE.Vector3, Q = THREE.Quaternion, m = new THREE.Matrix4(), A = CONFIG.portrait.guard.shieldArm;
  const L1 = B.upperL, L2 = B.foreL, S = new V(B.shoulder[0], B.shoulder[1] - B.waistY, B.shoulder[2]);
  const target = S.clone().addScaledVector(new V(...A.grip), (L1 + L2) / .545);
  const n = new V(...A.face).normalize(), u = new V(0, 1, 0).addScaledVector(n, -n.y).normalize(), bar = new V().crossVectors(n, u);   // shield frame: x = bar, y = n, z = u
  const off = new V(GRIP_AT[0], GRIP_AT[1] * B.limbS, GRIP_AT[2]), pole = new V(...A.pole).normalize();
  const basis = (x, y, z) => new Q().setFromRotationMatrix(m.makeBasis(x, y, z));
  let dh = n.clone(), qh, W, E;
  for (let i = 0; i < 12; i++) {   // the wrist depends on the hand's direction, which follows the forearm: iterate to a fixed point
    const yh = dh.clone().negate(); qh = basis(new V().crossVectors(yh, bar), yh, bar);
    W = target.clone().sub(off.clone().applyQuaternion(qh));
    const d = W.clone().sub(S), dir = d.clone().normalize(), L = Math.min(d.length(), L1 + L2 - 1e-4);
    const a = (L1 * L1 - L2 * L2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    E = S.clone().addScaledVector(dir, a).addScaledVector(pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize(), h);
    W = E.clone().add(S.clone().addScaledVector(dir, L).sub(E).normalize().multiplyScalar(L2));   // the wrist actually reached
    const f = W.clone().sub(E).normalize(); f.addScaledVector(bar, -f.dot(bar)).normalize();
    dh = f.lerp(n, A.wrist).normalize();
  }
  const du = E.clone().sub(S).normalize(), df = W.clone().sub(E).normalize();
  const z1 = df.clone().addScaledVector(du, -df.dot(du)).normalize(), y1 = du.clone().negate(), x1 = new V().crossVectors(y1, z1);
  const q1 = basis(x1, y1, z1), y2 = df.clone().negate(), q2 = basis(x1, y2, new V().crossVectors(x1, y2));
  const qg = qh.clone().multiply(new Q().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));   // the grip group, as buildHand turns it
  return { armL: q1, foreL: q1.clone().invert().multiply(q2), handL: q2.clone().invert().multiply(qh), mount: qg.invert().multiply(basis(bar, n, u)) };
}

// interpolate a ring of a ring list at height y
export function ringAt(rings, y) {
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1];
    if ((y - a.y) * (y - b.y) <= 0) { const t = (y - a.y) / ((b.y - a.y) || 1), l = (p, q) => p + (q - p) * t;
      return { y, rx: l(a.rx, b.rx), rz: l(a.rz, b.rz), rzB: l(a.rzB ?? a.rz, b.rzB ?? b.rz), cz: l(a.cz || 0, b.cz || 0) }; }
  }
  const e = Math.abs(y - rings[0].y) < Math.abs(y - rings[rings.length - 1].y) ? rings[0] : rings[rings.length - 1];
  return { ...e, y };
}
