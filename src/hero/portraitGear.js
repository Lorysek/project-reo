// High-detail equipment for the hero portrait, keyed by the item's `model` (the same ids as items/models.js, so the
// portrait and the in-world model always show the same gear). Armour shells are built from the body's own torso rings
// (offset outward), so every piece fits both the male and the female body without separate data.
// An item's material (data/*.csv `material`) recolours the metal (metal, mail → its colour; iron → its darker one) or the
// wooden parts (wood, woodDark) and sets the metal's shine (CONFIG.materials metalness / roughness: steel the brightest).
// Frames: weapons in the fist's grip frame (local −y from the grip to the tip or axe head, −z the edge), the shield in the left
// fist's grip frame (its handgrip on the grip axis, turned by R.shieldMount), head gear in the head frame, chest armour on the chest / pelvis / arm frames, leg armour on the shins.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { adiff, bump, planarUV, ringBody, spindle, tube } from './portraitGeo.js';
import { ringAt, ringsOf, skirtRings } from './portrait.js';

function clear(g) { for (const c of [...g.children]) { g.remove(c); c.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); } }
// holder groups per slot (made once per body; the weapon's holder is the fist's grip group, rebuilt with the hand)
function holders(R, slot) {
  R.slotG ??= {};
  if (slot === 'weapon') return R.arms[0].grip ? [R.arms[0].grip] : [];
  if (slot === 'shield') return R.arms[1].grip ? [R.arms[1].grip] : [];   // held by its handgrip in the left fist
  if (!R.slotG[slot]) {
    const g = p => R.group(p);
    R.slotG[slot] = {
      head: () => [g(R.head.head)],
      chest: () => [g(R.chest), g(R.pelvis), g(R.arms[0].shoulder), g(R.arms[1].shoulder), g(R.arms[0].elbow), g(R.arms[1].elbow)],
      legs: () => R.legs.map(l => g(l.knee)),
      belt: () => [g(R.pelvis)],
    }[slot]();
  }
  return R.slotG[slot];
}

export function buildGear(R, slot, model, worn, material = null) {
  const H = holders(R, slot);
  if (slot !== 'weapon' && slot !== 'shield') H.forEach(clear);   // the fists' grip groups are rebuilt with the hand
  if (slot === 'chest') R.outer = 0;
  if (slot === 'belt') return belt(R, H[0]);
  const fn = model && GEAR[model];
  if (!fn || !H.length) return;
  const M0 = R.M; R.M = materialSet(R, material);   // the builders read R.M: swap in the material's colours while they run
  try { fn(R, H); } finally { R.M = M0; }
}
// R.M with the metal or wooden materials recoloured for an item material (cached per body)
function materialSet(R, material) {
  const D = material && CONFIG.materials[material];
  if (!D || !D.parts) return R.M;
  R.matSets ??= {};
  if (R.matSets[material]) return R.matSets[material];
  const M = { ...R.M }, col = k => CONFIG.colors[D[k]];
  const tint = (m, c, metal) => { const n = m.clone(); n.color.set(c); if (metal) { n.metalness = D.metalness; n.roughness = D.roughness; } return n; };
  if (D.parts === 'metal') { M.metal = tint(R.M.metal, col('main'), true); M.mail = tint(R.M.mail, col('main'), true); M.iron = tint(R.M.iron, col('dark'), true); }
  else { M.wood = tint(R.M.wood, col('main')); M.woodDark = tint(R.M.woodDark, col('dark')); }
  return (R.matSets[material] = M);
}

/* ---------- shared pieces ---------- */
const loop = (ring, off, n = 48, dy = 0) => Array.from({ length: n }, (_, i) => {
  const a = i / n * Math.PI * 2, rz = Math.cos(a) < 0 ? (ring.rzB ?? ring.rz) : ring.rz, k = Math.hypot(Math.sin(a) * ring.rx, Math.cos(a) * rz);
  return [Math.sin(a) * (ring.rx + ring.rx / k * off), ring.y + dy, (ring.cz || 0) + Math.cos(a) * (rz + rz / k * off)];
});
const upperRings = B => ringsOf(B.chest).slice(0, -1);
const lowerRings = (B, hemY, flare) => [...skirtRings(B, hemY, flare).reverse(), ...ringsOf(B.pelvis).slice(3)];
const sleeve = (R, H, mat, off, fore = true, upperTo = null) => {
  const { B, mesh } = R, s = B.limbS;
  for (const i of [0, 1]) {
    const up = H[2 + i], fo = H[4 + i];
    mesh(up, ringBody([{ y: .004, rx: (.068 + off) * s, rz: (.07 + off) * s }, { y: -.08, rx: (.064 + off) * s, rz: (.064 + off) * s }, { y: -.2, rx: (.057 + off) * s, rz: (.057 + off) * s },
      { y: upperTo ?? -B.upperL - .015, rx: (.052 + off) * s, rz: (.052 + off) * s }], { seg: 26, disp: (a, y) => .003 * Math.sin(a * 5 + y * 30) }), mat);
    mesh(up, new THREE.SphereGeometry((.069 + off) * s, 24, 14), mat, [(i ? 1 : -1) * -.008, .004, 0]);
    if (upperTo !== null) { mesh(up, tube(loop({ y: upperTo, rx: (.052 + off) * s, rz: (.052 + off) * s }, .001, 24), .004, { segs: 48, radial: 5, closed: true }), mat); continue; }
    if (!fore) continue;
    mesh(fo, new THREE.SphereGeometry((.052 + off) * s, 20, 12), mat);
    mesh(fo, ringBody([{ y: .012, rx: (.052 + off) * s, rz: (.052 + off) * s }, { y: -.1, rx: (.05 + off) * s, rz: (.048 + off) * s }, { y: -B.foreL + .03, rx: (.046 + off) * s, rz: (.045 + off) * s },
      { y: -B.foreL + .008, rx: (.047 + off) * s, rz: (.046 + off) * s }], { seg: 26, disp: (a, y) => .003 * Math.sin(a * 6 + y * 45) }), mat);
    mesh(fo, tube(loop({ y: -B.foreL + .008, rx: (.047 + off) * s, rz: (.046 + off) * s }, .001, 24), .0045, { segs: 48, radial: 5, closed: true }), mat);
  }
};
const dense = (rings, n) => { const y0 = rings[0].y, y1 = rings[rings.length - 1].y; return Array.from({ length: n + 1 }, (_, i) => ringAt(rings, y0 + (y1 - y0) * i / n)); };
const frac = x => x - Math.floor(x);
const shell = (R, parent, rings, mat, off, frameY, opts = {}) => { const g = ringBody(rings, { seg: 44, off, ...opts }); g.translate(0, -frameY, 0); return R.mesh(parent, g, mat); };

/* ---------- the belt (always worn): over the outermost torso layer, a buckle, a strap end and a pouch ---------- */
function belt(R, P) {
  const { B, M, mesh } = R, pr = ringsOf(B.pelvis), off = (R.outer || 0) + .011, y0 = B.waistY - .022, y1 = B.waistY + .022;
  const r0 = ringAt(pr, y0), r1 = ringAt(pr, y1), mid = ringAt(pr, B.waistY);
  shell(R, P, [r0, r1], M.belt, off, B.hipY, { uv: 'band', seg: 48 });
  for (const r of [r0, r1]) mesh(P, tube(loop(r, off + .001, 48, -B.hipY), .0035, { segs: 96, radial: 5, closed: true }), M.belt);
  const front = (mid.cz || 0) + mid.rz + off + .004, by = B.waistY - B.hipY;
  const buckle = new THREE.TorusGeometry(.019, .0034, 8, 20); buckle.scale(1, 1.25, .7);
  mesh(P, buckle, M.brass, [.01, by, front]);
  mesh(P, new THREE.CylinderGeometry(.0028, .0028, .036, 8), M.brass, [.01, by, front + .002], [0, 0, Math.PI / 2]);
  mesh(P, new THREE.BoxGeometry(.02, .11, .005), M.belt, [-.012, by - .06, front + .004], [.06, 0, .05]);   // the strap end hanging down
  mesh(P, new THREE.BoxGeometry(.022, .03, .006), M.brass, [-.0155, by - .115, front + .0075], [.06, 0, .05]);
  // pouch at the right hip
  const a = -1.0, k = Math.hypot(Math.sin(a) * mid.rx, Math.cos(a) * mid.rz), px = Math.sin(a) * (mid.rx + mid.rx / k * (off + .02)), pz = (mid.cz || 0) + Math.cos(a) * (mid.rz + mid.rz / k * (off + .02));
  const pouch = R.group(P, [px, by - .075, pz], [0, a, 0]);
  mesh(pouch, ringBody([{ y: -.05, rx: .03, rz: .012 }, { y: -.04, rx: .045, rz: .022 }, { y: .0, rx: .05, rz: .026 }, { y: .04, rx: .045, rz: .02 }, { y: .048, rx: .038, rz: .014 }], { seg: 24, capStart: true, capEnd: true }), M.leather);
  mesh(pouch, ringBody([{ y: .05, rx: .044, rz: .02 }, { y: .03, rx: .049, rz: .028 }, { y: .0, rx: .048, rz: .029 }], { seg: 16, a0: -1.7, a1: 1.7, off: .002 }), M.leatherDark);   // flap
  mesh(pouch, new THREE.CylinderGeometry(.005, .005, .022, 8), M.wood, [0, .002, .031], [0, 0, Math.PI / 2]);
  mesh(pouch, new THREE.BoxGeometry(.014, .06, .004), M.belt, [0, .07, -.008]);
}

/* ---------- models ---------- */
const GEAR = {
  /* chest */
  gambeson(R, H) {   // quilted padded coat: chest, standing collar, skirt to mid-thigh, full sleeves
    const { B, M } = R, off = .02, ch = upperRings(B), top = ch[ch.length - 1], [, , nr] = B.neck;
    shell(R, H[0], [...ch, { y: top.y + .008, rx: nr * 1.55, rz: nr * 1.45, cz: .004 }, { y: top.y + .035, rx: nr * 1.4, rz: nr * 1.32, cz: .006 }], M.gambeson, off, B.waistY);
    const lo = lowerRings(B, B.hipY - .22, 1.1);
    shell(R, H[1], lo, M.gambeson, off, B.hipY, { disp: (a, y) => .005 * Math.sin(a * 5 + 1) * bump(y, B.hipY - .2, .12) });
    R.mesh(H[1], tube(loop(lo[0], off + .001, 56, -B.hipY), .007, { segs: 112, radial: 6, closed: true }), M.gambeson);
    R.mesh(H[0], tube(loop({ y: top.y + .035, rx: nr * 1.4, rz: nr * 1.32, cz: .006 }, off, 40, -B.waistY), .006, { segs: 80, radial: 6, closed: true }), M.gambeson);
    sleeve(R, H, M.gambeson, .014);
    R.outer = off;
  },
  leatherArmor(R, H) {   // hardened leather cuirass, layered shoulder guards and a skirt of strips over the hips
    const { B, M, mesh } = R, off = .022, ch = upperRings(B).slice(0, -1), s = B.limbS;
    shell(R, H[0], ch, M.leather, off, B.waistY);
    mesh(H[0], tube(loop(ch[ch.length - 1], off, 40, -B.waistY), .006, { segs: 80, radial: 6, closed: true }), M.leatherDark);
    shell(R, H[1], ringsOf(B.pelvis).slice(2), M.leather, off, B.hipY);
    for (const i of [0, 1]) {
      const sd = i ? 1 : -1;
      for (const [j, r] of [[0, .094], [1, .084]]) {
        const g = new THREE.SphereGeometry(r * s, 28, 12, 0, Math.PI * 2, 0, Math.PI * .4); g.scale(1, .62, 1.12);
        mesh(H[2 + i], g, j ? M.leather : M.leatherDark, [sd * .012, .03 - j * .055, 0], [0, 0, sd * -.32]);
      }
    }
    const sk = skirtRings(B, B.hipY - .18, .9);
    for (let i = 0; i < 12; i++) {
      const ac = i / 12 * Math.PI * 2, o = off + .01 + (i % 2) * .005;
      shell(R, H[1], sk, i % 2 ? M.leatherDark : M.leather, o, B.hipY, { a0: ac - .235, a1: ac + .235, seg: 6, disp: (a, y) => .004 * bump(adiff(a, ac), 0, .1) });
      const r = sk[1], k = Math.hypot(Math.sin(ac) * r.rx, Math.cos(ac) * r.rz);
      mesh(H[1], new THREE.SphereGeometry(.005, 8, 6), M.brass, [Math.sin(ac) * (r.rx + r.rx / k * (o + .003)), r.y - B.hipY, r.cz + Math.cos(ac) * (r.rz + r.rz / k * (o + .003))]);
    }
    R.outer = off;
  },
  mailShirt(R, H) {   // knee-long mail with short sleeves and a collar
    const { B, M } = R, ch = upperRings(B), top = ch[ch.length - 1], [, , nr] = B.neck;
    shell(R, H[0], [...ch, { y: top.y + .006, rx: nr * 1.5, rz: nr * 1.4, cz: .004 }, { y: top.y + .04, rx: nr * 1.42, rz: nr * 1.34, cz: .005 }], M.mail, .012, B.waistY);
    const lo = lowerRings(B, B.hipY - .38, 1.25);
    shell(R, H[1], lo, M.mail, .02, B.hipY, { seg: 56, disp: (a, y) => .006 * Math.sin(a * 7 + .5) * bump(y, B.hipY - .38, .2) });
    R.mesh(H[1], tube(loop(lo[0], .021, 56, -B.hipY), .004, { segs: 112, radial: 5, closed: true }), M.iron);
    sleeve(R, H, M.mail, .012, false, -B.upperL + .03);
    R.outer = .014;
  },

  bronzeScale(R, H) {   // bronze scale armour: rows of overlapping rounded scales (staggered) on a leather coat, short sleeves
    const { B, M } = R, ch = upperRings(B), top = ch[ch.length - 1], [, , nr] = B.neck, N = 30, RH = .032;
    const scales = (a, y) => { const c = a / (Math.PI * 2) * N, u = frac(c), t = frac(y / RH + (Math.floor(c) % 2) * .5 + .45 * (1 - Math.sin(u * Math.PI)));
      return .0062 * Math.pow(1 - t, .7) - .0016 * (bump(u, 0, .07) + bump(u, 1, .07)); };
    shell(R, H[0], dense([...ch, { y: top.y + .01, rx: nr * 1.5, rz: nr * 1.4, cz: .004 }], 90), M.metal, .016, B.waistY, { seg: 120, disp: scales });
    R.mesh(H[0], tube(loop({ y: top.y + .01, rx: nr * 1.5, rz: nr * 1.4, cz: .004 }, .018, 40, -B.waistY), .006, { segs: 80, radial: 6, closed: true }), M.leatherDark);
    const lo = lowerRings(B, B.hipY - .26, 1.15);
    shell(R, H[1], dense(lo, 60), M.metal, .022, B.hipY, { seg: 120, disp: scales });
    R.mesh(H[1], tube(loop(lo[0], .024, 56, -B.hipY), .005, { segs: 112, radial: 5, closed: true }), M.leatherDark);
    sleeve(R, H, M.metal, .014, false, -B.upperL * .55);
    R.outer = .02;
  },
  steelMail(R, H) {   // steel hauberk: knee-long, long sleeves to the wrists, a high collar, a dark trim on every edge
    const { B, M } = R, ch = upperRings(B), top = ch[ch.length - 1], [, , nr] = B.neck;
    const collar = [{ y: top.y + .006, rx: nr * 1.5, rz: nr * 1.4, cz: .004 }, { y: top.y + .05, rx: nr * 1.38, rz: nr * 1.32, cz: .006 }, { y: top.y + .075, rx: nr * 1.36, rz: nr * 1.3, cz: .006 }];
    shell(R, H[0], [...ch, ...collar], M.mail, .012, B.waistY);
    R.mesh(H[0], tube(loop(collar[2], .013, 40, -B.waistY), .004, { segs: 80, radial: 5, closed: true }), M.iron);
    const lo = lowerRings(B, B.hipY - .44, 1.3);
    shell(R, H[1], lo, M.mail, .02, B.hipY, { seg: 56, disp: (a, y) => .006 * Math.sin(a * 7 + .5) * bump(y, B.hipY - .44, .22) });
    R.mesh(H[1], tube(loop(lo[0], .021, 56, -B.hipY), .004, { segs: 112, radial: 5, closed: true }), M.iron);
    sleeve(R, H, M.mail, .012, true);
    R.outer = .014;
  },

  /* legs */
  legWraps(R, H) {   // linen wraps wound round the shins, held by crossed leather garters
    const { B, M, mesh } = R, s = B.limbS, y0 = -.05, y1 = -(B.shinL - .095), shin = y => (y > -.12 ? .058 : y > -.25 ? .058 - (-.12 - y) / .13 * .008 : .05 - (-.25 - y) / (B.shinL - .27) * .005) * s;
    H.forEach((g, i) => {
      const side = i ? 1 : -1, rings = []; for (let k = 0; k <= 6; k++) { const y = y0 + (y1 - y0) * k / 6; rings.push({ y, rx: shin(y) + .006, rz: shin(y) + .006, rzB: shin(y) + .01 }); }
      mesh(g, ringBody(rings, { seg: 28, disp: (a, y) => .0018 * Math.sin((y * 40 + a * .6 * side) * Math.PI) }), M.wraps);
      for (const dir of [1, -1]) {
        const pts = []; for (let k = 0; k <= 40; k++) { const t = k / 40, y = y0 - .01 + (y1 - y0 + .02) * t, a = dir * side * t * Math.PI * 2.2 + (dir < 0 ? Math.PI : 0), r = shin(y) + .0105;
          pts.push([Math.sin(a) * r, y, Math.cos(a) * r * (Math.cos(a) < 0 ? 1.07 : 1)]); }
        mesh(g, tube(pts, .0032, { segs: 120, radial: 5 }), M.strap);
      }
    });
  },
  leatherGreaves(R, H) {   // leather shin guards with a knee cop and two straps
    const { B, M, mesh } = R, s = B.limbS, y0 = -.035, y1 = -(B.shinL - .11);
    H.forEach(g => {
      const rings = [0, .5, 1].map(t => { const y = y0 + (y1 - y0) * t, r = (.058 - .009 * t) * s + .013; return { y, rx: r, rz: r + .004, rzB: r }; });
      mesh(g, ringBody(rings, { seg: 22, a0: -2.1, a1: 2.1 }), M.leather);
      const cop = new THREE.SphereGeometry(.052 * s, 22, 12, 0, Math.PI * 2, 0, Math.PI * .5); cop.scale(1, 1, .7);
      mesh(g, cop, M.leatherDark, [0, .005, .028 * s], [Math.PI / 2, 0, 0]);
      for (const y of [-.11, -(B.shinL - .15)]) {
        const r = ((.058 - .009 * ((y - y0) / (y1 - y0))) * s + .016);
        mesh(g, tube(loop({ y, rx: r, rz: r + .003, rzB: r }, 0, 28), .004, { segs: 56, radial: 5, closed: true }), M.strap);
        mesh(g, new THREE.BoxGeometry(.012, .014, .004), M.brass, [r * .97, y, 0], [0, Math.PI / 2, 0]);
      }
    });
  },

  bronzeGreaves(R, H) {   // smooth bronze greaves round the front of the shin, a ridge down the middle, a domed knee cop, rolled edges
    const { B, M, mesh } = R, s = B.limbS, y0 = -.03, y1 = -(B.shinL - .1), r = t => (.058 - .009 * t) * s + .014;
    H.forEach(g => {
      const rings = [0, .25, .5, .75, 1].map(t => ({ y: y0 + (y1 - y0) * t, rx: r(t) + .004 * Math.sin(t * Math.PI), rz: r(t) + .006 * Math.sin(t * Math.PI), rzB: r(t) }));
      mesh(g, ringBody(rings, { seg: 30, a0: -2.2, a1: 2.2, disp: a => .004 * bump(a, 0, .2) }), M.metal);
      for (const ri of [0, rings.length - 1]) mesh(g, tube(Array.from({ length: 21 }, (_, i) => { const a = -2.2 + 4.4 * i / 20, q = rings[ri], k = Math.cos(a) < 0 ? q.rzB : q.rz; return [Math.sin(a) * (q.rx + .001), q.y, Math.cos(a) * (k + .001)]; }), .0035, { segs: 40, radial: 5 }), M.iron);
      const cop = new THREE.SphereGeometry(.054 * s, 24, 12, 0, Math.PI * 2, 0, Math.PI * .5); cop.scale(1, 1, .72); mesh(g, cop, M.metal, [0, .01, .03 * s], [Math.PI / 2, 0, 0]);
      mesh(g, tube(loop({ y: -.14, rx: r(.2) + .006, rz: r(.2) + .008, rzB: r(.2) + .004 }, 0, 28), .0035, { segs: 56, radial: 5, closed: true }), M.strap);
    });
  },
  ironGreaves(R, H) {   // iron splints riveted to a leather backing, held by straps; an iron knee cop
    const { B, M, mesh } = R, s = B.limbS, y0 = -.035, y1 = -(B.shinL - .11), r = t => (.058 - .009 * t) * s + .012;
    H.forEach(g => {
      const rings = [0, .5, 1].map(t => ({ y: y0 + (y1 - y0) * t, rx: r(t), rz: r(t) + .003, rzB: r(t) }));
      mesh(g, ringBody(rings, { seg: 26, a0: -2.3, a1: 2.3 }), M.leatherDark);
      for (let i = 0; i < 5; i++) { const ac = (i - 2) * .42;
        mesh(g, ringBody(rings, { seg: 4, a0: ac - .13, a1: ac + .13, off: .004, disp: (a) => .002 * Math.cos(adiff(a, ac) * 12) }), M.metal);
        for (const t of [.12, .88]) { const q = ringAt(rings, y0 + (y1 - y0) * t); mesh(g, new THREE.SphereGeometry(.0042, 8, 6), M.iron, [Math.sin(ac) * (q.rx + .008), q.y, Math.cos(ac) * (q.rz + .008)]); } }
      const cop = new THREE.SphereGeometry(.052 * s, 22, 12, 0, Math.PI * 2, 0, Math.PI * .5); cop.scale(1, 1, .7); mesh(g, cop, M.metal, [0, .005, .029 * s], [Math.PI / 2, 0, 0]);
      for (const y of [-.1, -(B.shinL - .16)]) { const q = ringAt(rings, y);
        mesh(g, tube(loop({ y, rx: q.rx + .009, rz: q.rz + .009, rzB: q.rzB + .004 }, 0, 28), .004, { segs: 56, radial: 5, closed: true }), M.strap);
        mesh(g, new THREE.BoxGeometry(.012, .014, .004), M.iron, [q.rx + .011, y, 0], [0, Math.PI / 2, 0]); }
    });
  },
  steelGreaves(R, H) {   // closed steel greaves: a front and a back plate, a knee cop with a side wing, buckled straps
    const { B, M, mesh } = R, s = B.limbS, y0 = -.025, y1 = -(B.shinL - .09), r = t => (.058 - .009 * t) * s + .015;
    H.forEach((g, i) => {
      const rings = [0, .2, .45, .75, 1].map(t => ({ y: y0 + (y1 - y0) * t, rx: r(t) + .005 * Math.sin(t * Math.PI), rz: r(t) + .007 * Math.sin(t * Math.PI), rzB: r(t) + .004 }));
      mesh(g, ringBody(rings, { seg: 36, a0: -1.75, a1: 1.75, disp: a => .003 * bump(a, 0, .25) }), M.metal);
      mesh(g, ringBody(rings, { seg: 24, a0: 1.6, a1: Math.PI * 2 - 1.6, off: -.002 }), M.metal);
      for (const ri of [0, rings.length - 1]) mesh(g, tube(loop(rings[ri], .002, 32), .003, { segs: 64, radial: 5, closed: true }), M.iron);
      const cop = new THREE.SphereGeometry(.058 * s, 26, 12, 0, Math.PI * 2, 0, Math.PI * .5); cop.scale(1, 1, .75); mesh(g, cop, M.metal, [0, .015, .03 * s], [Math.PI / 2, 0, 0]);
      const wing = new THREE.CylinderGeometry(.032 * s, .032 * s, .004, 20); wing.scale(1, 1, 1.3);
      mesh(g, wing, M.metal, [(i ? 1 : -1) * .05 * s, .015, .02 * s], [0, 0, Math.PI / 2 + (i ? -1 : 1) * .2]);
      for (const y of [-.11, -(B.shinL - .17)]) { const q = ringAt(rings, y);
        mesh(g, tube(loop({ y, rx: q.rx + .006, rz: q.rzB + .006, rzB: q.rzB + .006 }, 0, 28).filter(p => p[2] < .01), .0035, { segs: 40, radial: 5 }), M.strap);
        mesh(g, new THREE.BoxGeometry(.013, .015, .004), M.brass, [-(q.rx + .007), y, -.012], [0, Math.PI / 2, 0]); }
    });
  },

  /* head */
  leatherCap(R, [g]) {   // leather cap: four panels with stitched seams, a rolled rim and a top knob
    const { B, M, mesh } = R, k = B.headS, S = { c: [0, .03 * k, -.012 * k], r: [.083 * k + .017, .11 * k + .017, .102 * k + .017] };
    const edge = th => { const a = Math.abs(adiff(th, 0)); return a < 1.3 ? .22 - a * .17 : .0 - (a - 1.3) * .2; };
    const pt = (th, ph) => [S.c[0] + Math.sin(th) * Math.cos(ph) * S.r[0], S.c[1] + Math.sin(ph) * S.r[1], S.c[2] + Math.cos(th) * Math.cos(ph) * S.r[2]];
    const cap = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), p = cap.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), th = Math.atan2(x, z), e = edge(th), ph = e + Math.asin(Math.min(1, y)) / (Math.PI / 2) * (Math.PI / 2 - e);
      p.setXYZ(i, ...pt(th, ph)); }
    cap.computeVertexNormals(); mesh(g, cap, M.leather);
    mesh(g, tube(Array.from({ length: 48 }, (_, i) => { const th = i / 48 * Math.PI * 2; return pt(th, edge(th)); }), .0065, { segs: 96, radial: 6, closed: true }), M.leatherDark);
    for (let q = 0; q < 4; q++) { const th = q * Math.PI / 2 + Math.PI / 4; mesh(g, tube(Array.from({ length: 10 }, (_, i) => { const e = edge(th); return pt(th, e + (Math.PI / 2 - e) * i / 9 * .98); }), .0022, { segs: 20, radial: 4 }), M.leatherDark); }
    mesh(g, new THREE.SphereGeometry(.012, 12, 8), M.leatherDark, [S.c[0], S.c[1] + S.r[1] + .006, S.c[2]]);
  },
  spangenhelm(R, [g]) {   // conical helmet of four riveted segments on a brow band, with a nose guard
    const { B, M, mesh } = R, k = B.headS, h = R.group(g, [0, 0, 0], [-.1, 0, 0]);
    const rings = [[.04, .095, .112, .115, -.012], [.075, .093, .108, .111, -.012], [.11, .085, .097, .1, -.012], [.15, .066, .075, .078, -.012], [.185, .042, .047, .049, -.012], [.21, .018, .02, .021, -.012], [.222, .004, .004, .004, -.012]]
      .map(([y, rx, rz, rzB, cz]) => ({ y: y * k, rx: rx * k, rz: rz * k, rzB: rzB * k, cz: cz * k }));
    mesh(h, ringBody(rings, { seg: 48, capEnd: true }), M.metal);
    const bandR = [ringAt(rings, .04 * k), ringAt(rings, .072 * k)];
    mesh(h, ringBody(bandR, { seg: 48, off: .0035, uv: 'band' }), M.iron);
    for (let i = 0; i < 4; i++) {
      const ac = Math.PI / 4 + i * Math.PI / 2;
      mesh(h, ringBody(rings.slice(0, -1), { seg: 4, a0: ac - .1, a1: ac + .1, off: .003 }), M.iron);
      for (const t of [.2, .45, .7]) { const r = ringAt(rings, (.07 + t * .12) * k), kk = Math.hypot(Math.sin(ac) * r.rx, Math.cos(ac) * r.rz);
        mesh(h, new THREE.SphereGeometry(.0042, 8, 6), M.iron, [Math.sin(ac) * (r.rx + r.rx / kk * .0065), r.y, r.cz + Math.cos(ac) * ((Math.cos(ac) < 0 ? r.rzB : r.rz) + r.rz / kk * .0065)]); }
    }
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = ringAt(rings, .056 * k), rz = Math.cos(a) < 0 ? r.rzB : r.rz;
      mesh(h, new THREE.SphereGeometry(.0038, 8, 6), M.iron, [Math.sin(a) * (r.rx + .0068), r.y, r.cz + Math.cos(a) * (rz + .0068)]); }
    const nasal = ringBody([{ y: .052, rx: .009, rz: .0026 }, { y: .0, rx: .008, rz: .0026 }, { y: -.04, rx: .0065, rz: .0024 }].map(r => ({ ...r, y: r.y * k })), { seg: 12, capEnd: true });
    mesh(h, nasal, M.iron, [0, 0, .112 * k], [-.2, 0, 0]);
  },

  bronzeHelm(R, [g]) {   // a rounded bronze bowl on a brow band, a crest ridge front to back, hinged cheek guards
    const { B, M, mesh } = R, k = B.headS, h = R.group(g, [0, 0, 0], [-.08, 0, 0]);
    const rings = [[.035, .097, .114, .117], [.07, .096, .112, .115], [.11, .09, .104, .107], [.15, .074, .086, .088], [.18, .052, .06, .062], [.2, .026, .03, .031], [.207, .004, .004, .004]]
      .map(([y, rx, rz, rzB]) => ({ y: y * k, rx: rx * k, rz: rz * k, rzB: rzB * k, cz: -.012 * k }));
    mesh(h, ringBody(rings, { seg: 48, capEnd: true }), M.metal);
    mesh(h, ringBody([ringAt(rings, .035 * k), ringAt(rings, .06 * k)], { seg: 48, off: .003, uv: 'band' }), M.iron);
    mesh(h, tube(Array.from({ length: 25 }, (_, i) => { const ph = -1.35 + 2.7 * i / 24, y = .035 * k + Math.cos(ph) * .175 * k, z = -.012 * k + Math.sin(ph) * .118 * k; return [0, y, z]; }), .006, { segs: 48, radial: 6 }), M.iron);
    for (const sd of [-1, 1]) {   // cheek guards hanging from the band, curving round the jaw
      const cg = [{ y: .045, rx: .1, rz: .113, rzB: .113 }, { y: -.01, rx: .098, rz: .108 }, { y: -.07, rx: .088, rz: .1 }].map(r => ({ ...r, y: r.y * k, rx: r.rx * k, rz: r.rz * k, rzB: (r.rzB ?? r.rz) * k, cz: -.012 * k }));
      mesh(h, ringBody(cg, { seg: 10, a0: sd > 0 ? .55 : -1.7, a1: sd > 0 ? 1.7 : -.55, off: .003, disp: (a, y) => .002 * bump(y, -.01 * k, .03) }), M.metal);
      mesh(h, new THREE.SphereGeometry(.005, 8, 6), M.iron, [sd * .104 * k, .04 * k, .02 * k]);
    }
  },
  steelHelm(R, [g]) {   // a one-piece raised steel cone with a nose guard, a dark brow band and a mail aventail over neck and nape
    const { B, M, mesh } = R, k = B.headS, h = R.group(g, [0, 0, 0], [-.1, 0, 0]);
    const rings = [[.04, .096, .113, .116], [.08, .093, .108, .111], [.12, .082, .094, .097], [.16, .06, .068, .07], [.2, .034, .038, .039], [.235, .01, .011, .011], [.245, .002, .002, .002]]
      .map(([y, rx, rz, rzB]) => ({ y: y * k, rx: rx * k, rz: rz * k, rzB: rzB * k, cz: -.012 * k }));
    mesh(h, ringBody(rings, { seg: 48, capEnd: true }), M.metal);
    mesh(h, ringBody([ringAt(rings, .04 * k), ringAt(rings, .066 * k)], { seg: 48, off: .003, uv: 'band' }), M.iron);
    mesh(h, ringBody([{ y: .06, rx: .011, rz: .003 }, { y: .0, rx: .01, rz: .003 }, { y: -.045, rx: .008, rz: .0028 }].map(r => ({ ...r, y: r.y * k })), { seg: 12, capEnd: true }), M.metal, [0, 0, .114 * k], [-.2, 0, 0]);
    const av = [{ y: .05, rx: .1, rz: .115, rzB: .12 }, { y: -.03, rx: .108, rz: .118, rzB: .128 }, { y: -.11, rx: .13, rz: .13, rzB: .15 }, { y: -.15, rx: .15, rz: .15, rzB: .17 }]
      .map(r => ({ y: r.y * k, rx: r.rx * k, rz: r.rz * k, rzB: r.rzB * k, cz: -.016 * k }));
    mesh(h, ringBody(av, { seg: 40, a0: .95, a1: Math.PI * 2 - .95, disp: (a, y) => .003 * Math.sin(a * 9) * bump(y, -.15 * k, .06) }), M.mail);
  },

  /* shields (roundShieldBase below) */
  roundShield(R, [g]) { roundShieldBase(R, g); },
  ironRimShield(R, [g]) { roundShieldBase(R, g, { rim: 'band', boss: 1.15 }); },   // Okovaný štít: an iron band round the rim, a bigger iron boss
  steelBossShield(R, [g]) { roundShieldBase(R, g, { rim: 'band', boss: 1.25, paint: '#A3ACBC', strips: 4 }); },   // darker paint, steel boss and rim, riveted strips

  /* weapons, in the fist's grip frame: grip at 0, the blade toward −y */
  sword(R, [g]) {
    const { M, mesh } = R;
    mesh(g, ringBody([{ y: .052, rx: .012, rz: .0145 }, { y: 0, rx: .0135, rz: .016 }, { y: -.05, rx: .012, rz: .0145 }], { seg: 16 }), M.leatherDark);
    mesh(g, tube(Array.from({ length: 40 }, (_, i) => { const t = i / 39, a = t * Math.PI * 14; return [Math.sin(a) * .0138, .05 - t * .1, Math.cos(a) * .0158]; }), .0022, { segs: 120, radial: 4 }), M.strap);
    mesh(g, ringBody([{ y: .052, rx: .014, rz: .022 }, { y: .065, rx: .018, rz: .032 }, { y: .08, rx: .016, rz: .03 }, { y: .092, rx: .008, rz: .018 }], { seg: 24, capEnd: true, disp: a => .003 * Math.cos(a * 3) }), M.brass);
    const guard = ringBody([{ y: -.06, rx: .008, rz: .012 }, { y: 0, rx: .011, rz: .015 }, { y: .06, rx: .008, rz: .012 }], { seg: 16, capStart: true, capEnd: true }); guard.rotateX(Math.PI / 2);
    mesh(g, guard, M.iron, [0, -.058, 0]);
    const blade = []; for (let i = 0; i <= 14; i++) { const t = i / 14, y = -.066 - t * .7, w = .027 - t * .008; blade.push({ y, rx: .0046 - t * .0014, rz: w }); }
    blade.push({ y: -.8, rx: .0028, rz: .015 }, { y: -.83, rx: .002, rz: .008 }, { y: -.845, rx: .0008, rz: .002 });
    mesh(g, ringBody(blade, { seg: 20, capEnd: true, disp: (a, y) => -.0016 * bump(Math.abs(adiff(Math.abs(a), Math.PI / 2)), 0, .3) * (y > -.66 ? 1 : 0) }), M.metal);
  },
  dagger(R, [g]) {   // the sax: a single-edged broken-back knife
    const { M, mesh } = R;
    mesh(g, ringBody([{ y: .055, rx: .011, rz: .014 }, { y: 0, rx: .013, rz: .016 }, { y: -.045, rx: .012, rz: .015 }], { seg: 16, capStart: true }), M.wood);
    mesh(g, ringBody([{ y: -.045, rx: .012, rz: .017 }, { y: -.055, rx: .012, rz: .017 }], { seg: 16 }), M.brass);
    const b = [[-.055, .0045, .009, .011], [-.12, .0042, .01, .013], [-.2, .0038, .011, .014], [-.25, .0032, .006, .015], [-.29, .0024, .002, .012], [-.32, .0015, .001, .005], [-.335, .0005, .0005, .001]];
    mesh(g, ringBody(b.map(([y, rx, rz, rzB]) => ({ y, rx, rz, rzB })), { seg: 18, capEnd: true }), M.metal);
  },
  club(R, [g]) {   // Dřevěný kyj: a knotty hardwood club swelling to a heavy head, the grip wrapped in a leather thong
    const { M, mesh } = R;
    mesh(g, ringBody([{ y: .075, rx: .016, rz: .016 }, { y: .0, rx: .017, rz: .017 }, { y: -.2, rx: .022, rz: .021 }, { y: -.4, rx: .036, rz: .034 }, { y: -.52, rx: .047, rz: .044 }, { y: -.58, rx: .042, rz: .04 }, { y: -.605, rx: .02, rz: .02 }],
      { seg: 18, capStart: true, capEnd: true, disp: (a, y) => .004 * Math.sin(a * 5 + y * 30) * bump(y, -.45, .15) }), M.wood);
    mesh(g, tube(Array.from({ length: 40 }, (_, i) => { const t = i / 39, a = t * Math.PI * 12; return [Math.sin(a) * .018, .06 - t * .11, Math.cos(a) * .018]; }), .0026, { segs: 120, radial: 4 }), M.strap);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, y = -.3 - i * .03, r = .024 + i * .0025;
      mesh(g, new THREE.SphereGeometry(.009 + i * .0009, 10, 8), M.woodDark, [Math.sin(a) * r, y, Math.cos(a) * r]).scale.y = .8; }
  },
  mace(R, [g]) {   // palcát: an ash haft with a leather grip, a metal head of seven flanges, a collar and a top knob
    const { M, mesh } = R;
    mesh(g, ringBody([{ y: .085, rx: .014, rz: .014 }, { y: -.36, rx: .0135, rz: .0135 }], { seg: 14, capStart: true }), M.wood);
    mesh(g, ringBody([{ y: .06, rx: .0165, rz: .0165 }, { y: -.07, rx: .0165, rz: .0165 }], { seg: 14 }), M.leatherDark);
    mesh(g, ringBody([{ y: -.335, rx: .019, rz: .019 }, { y: -.355, rx: .024, rz: .024 }, { y: -.5, rx: .022, rz: .022 }, { y: -.515, rx: .012, rz: .012 }], { seg: 18, capEnd: true }), M.metal);
    mesh(g, ringBody([{ y: -.32, rx: .018, rz: .018 }, { y: -.34, rx: .021, rz: .021 }], { seg: 18 }), M.iron);
    const fl = new THREE.Shape(); fl.moveTo(.018, -.35); fl.lineTo(.04, -.37); fl.lineTo(.054, -.405); fl.lineTo(.056, -.46); fl.lineTo(.044, -.495); fl.lineTo(.018, -.505);
    for (let i = 0; i < 7; i++) { const geo = new THREE.ExtrudeGeometry(fl, { depth: .005, bevelEnabled: true, bevelThickness: .002, bevelSize: .002, bevelSegments: 2 });
      geo.translate(0, 0, -.0025); geo.rotateY(i / 7 * Math.PI * 2); mesh(g, geo, M.metal); }
    mesh(g, new THREE.SphereGeometry(.016, 14, 10), M.iron, [0, -.522, 0]);
  },
  greatsword(R, [g]) {   // obouruční meč: a grip long enough for both fists, a wide straight crossguard, a long fullered blade
    const { M, mesh } = R;
    mesh(g, ringBody([{ y: .23, rx: .012, rz: .0145 }, { y: .1, rx: .0135, rz: .016 }, { y: 0, rx: .0135, rz: .016 }, { y: -.05, rx: .012, rz: .0145 }], { seg: 16 }), M.leatherDark);
    mesh(g, tube(Array.from({ length: 70 }, (_, i) => { const t = i / 69, a = t * Math.PI * 28; return [Math.sin(a) * .0138, .225 - t * .27, Math.cos(a) * .0158]; }), .0022, { segs: 200, radial: 4 }), M.strap);
    mesh(g, ringBody([{ y: .23, rx: .015, rz: .022 }, { y: .245, rx: .02, rz: .034 }, { y: .262, rx: .018, rz: .032 }, { y: .275, rx: .008, rz: .018 }], { seg: 24, capEnd: true, disp: a => .003 * Math.cos(a * 3) }), M.iron);
    const guard = ringBody([{ y: -.11, rx: .008, rz: .011 }, { y: 0, rx: .012, rz: .016 }, { y: .11, rx: .008, rz: .011 }], { seg: 16, capStart: true, capEnd: true }); guard.rotateX(Math.PI / 2);
    mesh(g, guard, M.iron, [0, -.058, 0]);
    const blade = []; for (let i = 0; i <= 18; i++) { const t = i / 18, y = -.066 - t * .9, w = .033 - t * .01; blade.push({ y, rx: .0052 - t * .0016, rz: w }); }
    blade.push({ y: -1.0, rx: .003, rz: .017 }, { y: -1.035, rx: .002, rz: .008 }, { y: -1.05, rx: .0008, rz: .002 });
    mesh(g, ringBody(blade, { seg: 20, capEnd: true, disp: (a, y) => -.0019 * bump(Math.abs(adiff(Math.abs(a), Math.PI / 2)), 0, .3) * (y > -.82 ? 1 : 0) }), M.metal);
  },
  // obouruční sekera: double-bitted, two symmetrical wide blades on both sides of the head (the profile mirrored to the back)
  greataxe(R, [g]) { axeHead(R, g, 1.36, .4, [[.02, .36], [.07, .365], [.14, .4], [.2, .44], [.215, .37], [.212, .22], [.2, .12], [.14, .16], [.07, .225], [.02, .235]], .34, gripLow, true); },
  warhammer(R, [g]) {   // válečné kladivo: a long haft, a square-faced head with a back spike and a top spike, iron langets down the haft
    const { M, mesh } = R, t = haft(R, g, 1.28, .38, .34);
    mesh(t, new THREE.BoxGeometry(.05, .06, .11), M.metal, [0, .33, .045]);
    mesh(t, new THREE.BoxGeometry(.062, .072, .022), M.metal, [0, .33, .108]);   // the striking face
    const spike = new THREE.ConeGeometry(.026, .14, 4); spike.rotateX(-Math.PI / 2); mesh(t, spike, M.metal, [0, .33, -.08]);
    mesh(t, new THREE.ConeGeometry(.016, .07, 4), M.metal, [0, .395, 0]);
    for (const sd of [-1, 1]) mesh(t, new THREE.BoxGeometry(.004, .16, .016), M.iron, [sd * .016, .22, 0]);
    for (const y of [.17, .26]) mesh(t, new THREE.SphereGeometry(.0045, 8, 6), M.iron, [.019, y, 0]);
  },
  axe(R, [g]) { axeHead(R, g, .82, .3, [[.02, .28], [.06, .275], [.12, .29], [.16, .31], [.172, .23], [.16, .15], [.11, .17], [.06, .195], [.02, .205]]); },
  beardedAxe(R, [g]) { axeHead(R, g, .98, .32, [[.02, .315], [.06, .325], [.14, .345], [.178, .33], [.185, .22], [.168, .08], [.145, .055], [.125, .1], [.085, .17], [.045, .205], [.02, .215]]); },
};
// held head up (toward the grip frame's −y, like a blade) with the fist low on the haft, gripLow above its end; the blade
// profile [x out, y up] is extruded and bevelled toward the edge (−z), the beard of the bearded axe hanging toward the hand
// (two-handed weapons have a longer haft and the fist further up it: the other hand's place is between it and the end)
const gripLow = .24;
function haft(R, gr, L, top, gl = gripLow) {
  const { M, mesh } = R, y1 = top - L, g = R.group(gr, [0, y1 + gl, 0], [0, 0, Math.PI]);   // flipped: head toward −y, edge stays −z
  mesh(g, ringBody([{ y: top, rx: .013, rz: .017 }, { y: top - L * .4, rx: .0135, rz: .017 }, { y: y1 + .04, rx: .014, rz: .018 }, { y: y1, rx: .015, rz: .019 }], { seg: 16, capStart: true, capEnd: true }), M.wood);
  return g;
}
function axeHead(R, gr, L, top, profile, gl = gripLow, double = false) {   // double: a second blade mirrored to the back (−z → +z)
  const { M, mesh } = R, g = haft(R, gr, L, top, gl);
  const hi = Math.max(...profile.map(p => p[1])), lo = profile[profile.length - 1][1];
  mesh(g, ringBody([{ y: Math.min(top + .006, hi), rx: .018, rz: .025, cz: double ? 0 : -.003 }, { y: lo - .012, rx: .018, rz: .025, cz: double ? 0 : -.003 }], { seg: 20, capStart: true, capEnd: true }), M.iron);
  const sh = new THREE.Shape(); sh.moveTo(profile[0][0], profile[0][1]);
  for (let i = 1; i < profile.length; i++) sh.lineTo(profile[i][0], profile[i][1]);
  for (const s of double ? [1, -1] : [1]) {
    const geo = new THREE.ExtrudeGeometry(sh, { depth: .006, bevelEnabled: true, bevelThickness: .003, bevelSize: .0035, bevelSegments: 3, curveSegments: 8 });
    geo.rotateY(Math.PI / 2); geo.translate(-.003, 0, 0);
    if (s < 0) {   // mirrored: flip the winding back (swap the 2nd and 3rd vertex of every triangle)
      geo.scale(1, 1, -1);
      const ix = geo.index;
      if (ix) for (let i = 0; i < ix.count; i += 3) { const t = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, t); }
      else for (const a of Object.values(geo.attributes)) for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
        const t = a.array[(i + 1) * a.itemSize + k]; a.array[(i + 1) * a.itemSize + k] = a.array[(i + 2) * a.itemSize + k]; a.array[(i + 2) * a.itemSize + k] = t; }
      geo.computeVertexNormals();
    }
    mesh(g, geo, M.metal);
  }
}

/* the round shield family: held by a central handgrip, as early medieval round shields were. A dished plank board with a
   hole in the middle, the hollow boss over the hole, and a wooden handgrip bar across the hole on the back, nailed to the
   board at its ends. Built in the left fist's grip frame (grip y = the bar's axis): R.shieldMount (hero/portrait.js) turns
   the shield so the bar lies in the fist, the face forward; the fist sits in the hollow behind the boss.
   o = { rim: 'band' (a nailed metal band instead of the leather edging; the boss then of the shield's metal too),
         boss: its size factor, paint: a tint of the painted face, strips: riveted strips from the boss to the rim } */
function roundShieldBase(R, g, o = {}) {
    const { M, mesh } = R, S = CONFIG.portrait.shield, Rr = S.radius, bossR = S.bossR * (o.boss || 1);
    const faceAt = r => { const p = S.profile; for (let i = 0; i < p.length - 1; i++) if (r <= p[i + 1][0]) return p[i][1] + (p[i + 1][1] - p[i][1]) * (r - p[i][0]) / (p[i + 1][0] - p[i][0]); return 0; };
    const sh = R.shieldFace = R.group(g);
    sh.quaternion.copy(R.shieldMount); sh.position.set(0, -S.gripY, 0).applyQuaternion(R.shieldMount);   // the bar's axis on the grip's
    const prof = S.profile.map(([r, h]) => new THREE.Vector2(r, h));
    const face = planarUV(new THREE.LatheGeometry(prof, 64), Rr, ['x', 'z']);
    const faceMat = M.shieldFace.clone(); faceMat.side = THREE.DoubleSide; if (o.paint) faceMat.color.set(o.paint);
    mesh(sh, face, faceMat);
    const back = planarUV(new THREE.LatheGeometry(prof.map(v => new THREE.Vector2(v.x, v.y - S.thick)), 64), Rr, ['x', 'z']);
    const backMat = M.woodDark.clone(); backMat.side = THREE.DoubleSide; mesh(sh, back, backMat);
    const [h0, f0] = S.profile[0];   // the hole's wall through the board
    mesh(sh, new THREE.CylinderGeometry(h0, h0, S.thick, 48, 1, true), backMat, [0, f0 - S.thick / 2, 0]);
    const band = o.rim === 'band', rim = new THREE.TorusGeometry(Rr, band ? .011 : .0095, 8, 72); rim.rotateX(Math.PI / 2); if (band) rim.scale(1, 1.5, 1);
    mesh(sh, rim, band ? M.metal : M.leather, [0, -.005, 0]);
    if (band) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r = Rr - .016; mesh(sh, new THREE.SphereGeometry(.0042, 8, 6), M.iron, [Math.sin(a) * r, faceAt(r) + .001, Math.cos(a) * r]); }
    for (let i = 0; i < (o.strips || 0); i++) {   // riveted reinforcing strips from the boss to the rim, following the dished face
      const a = (i + .5) / o.strips * Math.PI * 2, pts = []; for (let k = 0; k <= 16; k++) { const r = bossR + .02 + (Rr - .03 - bossR - .02) * k / 16; pts.push([Math.sin(a) * r, faceAt(r) + .003, Math.cos(a) * r]); }
      mesh(sh, tube(pts, .008, { segs: 32, radial: 6 }), M.iron);
      for (const k of [0, 8, 16]) mesh(sh, new THREE.SphereGeometry(.005, 8, 6), M.metal, [pts[k][0], pts[k][1] + .007, pts[k][2]]);
    }
    // the boss: an iron dome over the hole, hollow (its inside shows from the back), with a flange and six nails
    const bossM = band ? M.metal : M.iron;   // a fitted shield's boss is of its material (iron, polished steel)
    mesh(sh, new THREE.SphereGeometry(bossR, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), bossM, [0, S.bossY, 0]).scale.y = o.boss > 1.2 ? 1.15 : 1;
    const bossIn = bossM.clone(); bossIn.side = THREE.BackSide;
    mesh(sh, new THREE.SphereGeometry(S.bossIn * (o.boss || 1), 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), bossIn, [0, S.bossY, 0]);
    const fl = new THREE.TorusGeometry(bossR + .004, .007, 8, 32); fl.rotateX(Math.PI / 2); fl.scale(1, .35, 1); mesh(sh, fl, M.iron, [0, S.bossY + .002, 0]);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; mesh(sh, new THREE.SphereGeometry(.005, 8, 6), M.iron, [Math.sin(a) * (bossR + .012), S.bossY + .003, Math.cos(a) * (bossR + .012)]); }
    // the handgrip: a rounded bar where the fist closes round it, flattened ends against the back of the board, nailed through
    const backAt = r => { const p = S.profile; for (let i = 0; i < p.length - 1; i++) if (r <= p[i + 1][0]) return p[i][1] + (p[i + 1][1] - p[i][1]) * (r - p[i][0]) / (p[i + 1][0] - p[i][0]) - S.thick; return -S.thick; };
    const bar = new THREE.CylinderGeometry(S.gripR, S.gripR, 2 * (h0 + .012), 16); bar.rotateZ(Math.PI / 2);
    mesh(sh, bar, M.wood, [0, S.gripY, 0]);
    for (const sd of [-1, 1]) {
      const x0 = sd * (h0 + .012), x1 = sd * S.gripHalf, xm = (x0 + x1) / 2, top = backAt(Math.abs(xm)), th = top - (S.gripY - S.gripR);
      mesh(sh, new THREE.BoxGeometry(Math.abs(x1 - x0) + .008, th, .028), M.wood, [xm, top - th / 2, 0]);
      for (const x of [x0 + sd * .012, x1 - sd * .014]) {
        mesh(sh, new THREE.CylinderGeometry(.0045, .0045, .003, 8), M.iron, [x, top - th - .0012, 0]);                 // clenched nail on the bar
        mesh(sh, new THREE.SphereGeometry(.005, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.iron, [x, backAt(Math.abs(x)) + S.thick - .001, 0]);   // its head on the face
      }
    }
}
