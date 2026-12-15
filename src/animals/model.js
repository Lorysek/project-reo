// Wild and farm animal models (Ovce, Koza, Kráva, Srnka, Jelen, Los, Divočák, Vlk, Medvěd; the spider: animals/spider.js):
// ONE SkinnedMesh per animal on the riding animals' quadruped skeleton (mount/rig.js) with the species' proportions
// (CONFIG.animalLooks[species].build: the horse's joints stretched), plus an x-ray silhouette sharing its skeleton.
// Low-poly and flat-shaded like the mounts: the barrel and the neck are lofted rings (mount/model.js loft), the head is
// lofted along its axis from the poll to the muzzle tip, the legs are tapered segments and joint balls rigid on their bones,
// ending in hooves (one or two cloven toes) or paws with claws. The species' features (wool, horns, antlers, tusks, beard,
// piebald patches, white rump, bristles, dewlap, udder, a bushy tail …) are flags and colours of its look. Everything is
// built in the species' model space (scale 1) and baked with its skin weights; the size is the root's scale.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { C } from '../world/constants.js';
import { makePartFn } from '../items/models.js';
import { bakeFrames, rigid } from '../hero/rig.js';
import { bodyMaterial } from '../hero/model.js';
import { LEGS, MBONE, createMountRig, hoofSole, legBones, mapPoint, mountBonePositions } from '../mount/rig.js';
import { ellipse, loft } from '../mount/model.js';

const TAU = Math.PI * 2, Y = new THREE.Vector3(0, 1, 0);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const V = a => new THREE.Vector3(...a);
const lerp = (a, b, t) => a + (b - a) * t;
const colorOf = c => C[c] || new THREE.Color(c);

// the head's size factor (scalar) and the muzzle tip in the head bone's frame (species units; the horse: [0, −.36, .5])
const headScale = LK => LK.build.head * ((LK.build.len + LK.build.body) / 2);
export function animalMuzzle(LK) {
  const hs = headScale(LK), H = LK.shape.head || {};
  return [0, -.36 * hs * (H.drop ?? 1), .5 * hs * (H.len ?? 1)];
}

/* ---------- the geometry of one species (cached) ---------- */
const geoCache = new Map();
function animalGeometry(species) {
  if (geoCache.has(species)) return geoCache.get(species);
  const LK = CONFIG.animalLooks[species], B = LK.build, S = LK.shape, BP = mountBonePositions(B);
  const { p: part, mats } = makePartFn(), root = new THREE.Group(), frames = [], geo = (par, g, c) => part(par, g, c);
  const frame = (skin, tag) => { const g = new THREE.Group(); g.userData.skin = skin; g.userData.tag = tag; root.add(g); frames.push(g); return g; };
  const W = S.girth || 1, DP = S.depth || 1, LB = S.limb || 1, coat = LK.coat;
  const M = p => mapPoint(p, B);   // a horse-space point → this species
  const seg = (par, a, b, ra, rb, c, n = 6) => {
    const A = V(a), Bv = V(b), d = A.clone().sub(Bv), o = part(par, new THREE.CylinderGeometry(ra, rb, d.length(), n), c);
    o.position.copy(A).add(Bv).multiplyScalar(.5); o.quaternion.setFromUnitVectors(Y, d.normalize()); return o;
  };
  const ball = (par, at, r, c, s = [1, 1, 1], detail = 1) => part(par, new THREE.IcosahedronGeometry(r, detail), c, ...at, 0, 0, 0, ...s);
  // a chain of tapered segments from `at` along the directions `dirs` (lengths in the vectors), radius r0 → r1 (horns, antlers)
  const chain = (par, at, dirs, r0, r1, c, cTip = c) => {
    let p = V(at); const pts = [p.clone()];
    dirs.forEach((d, i) => { const q = p.clone().add(V(d)), t0 = i / dirs.length, t1 = (i + 1) / dirs.length;
      seg(par, p.toArray(), q.toArray(), lerp(r0, r1, t0), lerp(r0, r1, t1), i === dirs.length - 1 ? cTip : c, 5); p = q; pts.push(q.clone()); });
    return pts;
  };

  /* the barrel: hips → spine → chest along z (the horse's rings, stretched; girth / depth / sag of the species) */
  const zs = B.len, barrelSkin = v => { const h = 1 - sstep(-.55 * zs, -.05 * zs, v.z), c = sstep(.05 * zs, .5 * zs, v.z); return [['hips', h], ['spine', Math.max(0, 1 - h - c)], ['chest', c]]; };
  const barrel = frame(barrelSkin, 'barrel');
  const RB = [[-.9, 1.33, .1, .1], [-.84, 1.31, .2, .22], [-.7, 1.27, .27, .29], [-.5, 1.24, .3, .32], [-.25, 1.21, .3, .32], [0, 1.19, .31, .32],
    [.25, 1.2, .3, .33], [.48, 1.24, .26, .33], [.66, 1.2, .2, .27], [.78, 1.14, .1, .14]];
  const rings = RB.map(([z, y, w, h], i) => { const c = M([0, y, z]), sag = (S.sag || 0) * Math.sin(Math.PI * i / (RB.length - 1));
    return { c: [0, c[1] - sag * .5, c[2]], w: w * B.wide * W, h: h * B.body * DP + sag * .5 }; });
  geo(barrel, loft(rings.map(r => ({ c: r.c, pts: ellipse(r.w, r.h, 12, .12) })), { capPush: .05 * B.len }), coat);
  const onBarrel = (i, a, out = 1.01) => { const r = rings[i]; return [r.w * Math.cos(a) * out, r.c[1] + r.h * Math.sin(a) * out, r.c[2]]; };
  if (LK.belly && LK.belly !== coat) {   // the lighter belly: a shell just outside the barrel's lower part
    const arc = (w, h) => { const p = []; for (let j = 0; j <= 8; j++) { const a = -Math.PI / 2 - .9 + j / 8 * 1.8, s = Math.sin(a); p.push([w * Math.cos(a), h * s * (1 - .12)]); } return p; };
    geo(barrel, loft(rings.slice(2, 8).map(r => ({ c: r.c, pts: arc(r.w * 1.015, r.h * 1.015) })), { closed: false, caps: false }), LK.belly);
  }
  if (LK.saddle) {       // a darker back (the wolf's saddle)
    const arc = (w, h) => { const p = []; for (let j = 0; j <= 8; j++) { const a = Math.PI / 2 - .85 + j / 8 * 1.7; p.push([w * Math.cos(a), h * Math.sin(a)]); } return p; };
    geo(barrel, loft(rings.slice(2, 9).map(r => ({ c: r.c, pts: arc(r.w * 1.02, r.h * 1.02).reverse() })), { closed: false, caps: false }), LK.saddle);
  }
  if (LK.wool) {         // fleece: tufts all over the barrel's top and sides
    for (let i = 1; i < rings.length - 1; i++) for (let j = 0; j < 7; j++) {
      const a = -.35 + j * (Math.PI + .7) / 6, p = onBarrel(i, a, .93), r = rings[i].h * (.42 + .08 * Math.sin(i * 2.3 + j * 1.7));
      ball(barrel, p, r, (i + j) % 3 ? LK.wool : LK.woolDark, [1, .8, 1.1], 0);
    }
  }
  // the barrel's cross-section at any z (between its rings): centre height, half width and half height
  const ringAt = z => { let k = 0; while (k < rings.length - 2 && rings[k + 1].c[2] < z) k++; const A = rings[k], R = rings[k + 1], t = Math.min(1, Math.max(0, (z - A.c[2]) / (R.c[2] - A.c[2])));
    return { y: lerp(A.c[1], R.c[1], t), w: lerp(A.w, R.w, t), h: lerp(A.h, R.h, t) }; };
  if (LK.patches) for (const [z, a, r] of LK.patches) {   // piebald spots: curved shells lying on the barrel, round-ish outlines
    const zz = z * B.len, R0 = ringAt(zz), ha = r * B.len / ((R0.w + R0.h) / 2);
    for (const s of [1, -1]) {
      const rows = [-1, -.6, 0, .6, 1].map(k => { const zk = zz + k * r * B.len * 1.1, Rk = ringAt(zk), h2 = Math.max(.12, Math.sqrt(1 - k * k)) * ha, pts = [];
        for (let j = 0; j <= 6; j++) { const t = a - h2 + 2 * h2 * j / 6 + .15 * Math.sin(k * 2 + z * 5); pts.push([Rk.w * Math.cos(t) * 1.012 * s, Rk.h * Math.sin(t) * 1.012]); }
        return { c: [0, Rk.y, zk], pts: s > 0 ? pts : pts.reverse() }; });
      geo(barrel, loft(rows, { closed: false, caps: false }), LK.patchColor);
      if (Math.abs(Math.cos(a)) < .25) break;   // a spot on the spine: once
    }
  }
  if (LK.rump) {         // the white rump patch around the tail
    const r = rings[1]; ball(barrel, [0, r.c[1] + r.h * .1, r.c[2] - .06 * B.len], r.h * 1.25, LK.rump, [1.15, 1, .35]);
  }
  if (LK.udder) { const r = rings[3]; ball(barrel, [0, r.c[1] - r.h * .92, r.c[2]], r.w * .32, LK.udder, [1, .7, 1.1]); }
  if (S.hump) {          // the shoulder hump (moose, bear): over the withers, on the chest
    const hump = frame(rigid('chest'), 'hump'), r = rings[7];
    ball(hump, [0, r.c[1] + r.h * .72, r.c[2] - .1 * B.len], r.w * .9, LK.crest || coat, [.9, (S.hump + r.h * .4) / (r.w * .9), 1.6]);
  }

  /* the neck: chest → neck1 → neck2 → head (the horse's neck rings, shortened about neck1 and stretched) */
  const N1h = [0, 1.42, .7], NK = B.neck, NW = S.neckW || 1;
  const nPt = p => M(p.map((v, i) => N1h[i] + (v - N1h[i]) * NK));
  const nA = V(M([0, 1.32, .5])), nB = V(nPt([0, 1.97, 1.02])), nD = nB.clone().sub(nA), nL = nD.length(); nD.normalize();
  const _t = new THREE.Vector3();
  const neckSkin = v => { const t = _t.copy(v).sub(nA).dot(nD) / nL, c = 1 - sstep(0, .28, t), hd = sstep(.86, 1, t), n2 = sstep(.38, .7, t) * (1 - hd);
    return [['chest', c], ['neck1', Math.max(0, 1 - c - n2 - hd)], ['neck2', n2], ['head', hd]]; };
  const neck = frame(neckSkin, 'neck');
  const NR = [[1.3, .48, .22, .31], [1.43, .66, .2, .28], [1.6, .82, .16, .23], [1.77, .93, .13, .18], [1.92, 1.0, .11, .14], [2.0, 1.04, .095, .1]];
  const nrings = NR.map(([y, z, w, h], i) => ({ c: i < 2 ? M([0, y, z]) : nPt([0, y, z]), w: w * NW * B.wide * (i ? 1 : W * .9), h: h * NW * B.body }));
  geo(neck, loft(nrings.map(r => ({ c: r.c, pts: ellipse(r.w, r.h, 10) })), { caps: false }), coat);
  if (LK.crest) {        // a mane / bristles along the crest (stag: only on the throat, moose, boar)
    if (LK.crestTop !== false) for (let i = 0; i < 6; i++) { const t = i / 5, c = V(nrings[0].c).lerp(V(nrings[5].c), t), hh = lerp(nrings[0].h, nrings[5].h, t);
      if (LK.tusks) part(neck, new THREE.ConeGeometry(.03 * B.wide, .14 * B.body, 4), LK.crest, 0, c.y + hh * .95, c.z - hh * .15, -.35, 0, 0);
      else part(neck, new THREE.BoxGeometry(.035 * B.wide, .09 * B.body * NW, .1 * B.len), LK.crest, 0, c.y + hh * .85, c.z - hh * .2, -.5, 0, 0); }
    if (LK.antlers === 'stag') for (let i = 0; i < 4; i++) { const t = .2 + i * .2, c = V(nrings[0].c).lerp(V(nrings[5].c), t), hh = lerp(nrings[0].h, nrings[5].h, t);
      part(neck, new THREE.BoxGeometry(.12 * B.wide * NW, .1, .08), LK.crest, 0, c.y - hh * .95, c.z + hh * .15, .3, 0, 0); }   // the shaggy throat mane
    if (LK.tusks) for (let i = 0; i < 8; i++) {   // the boar's bristle ridge over the shoulders and the back
      const r = rings[Math.max(2, 8 - i)]; part(barrel, new THREE.ConeGeometry(.028, .12 * B.body, 4), LK.crest, 0, r.c[1] + r.h * .98, r.c[2], -.4, 0, 0); }
  }

  /* the head (rigid on `head`, the lower jaw on `jaw`): rings along the axis poll → muzzle tip */
  const head = frame(rigid('head'), 'head'), H = BP.head, HS = S.head || {}, hs = headScale(LK), MZ = animalMuzzle(LK);
  const ax = V(MZ), axL = ax.length(), an = ax.clone().normalize(), perp = new THREE.Vector3(0, an.z, -an.y);   // toward the face's top
  const at = (k, off = 0, x = 0) => V(H).addScaledVector(ax, k).addScaledVector(perp, off * hs).setX(H[0] + x * hs).toArray();
  const sk = HS.skull || [.12, .14], sn = HS.snout || [.085, .095], tp = HS.tip || [.07, .07];
  const hRing = (k, w, h, off) => ({ c: at(k, off), pts: ellipse(w * hs, h * hs, 8, .1) });
  const prof = k => k < .35 ? [lerp(sk[0] * .8, sk[0], sstep(-.1, .15, k)), lerp(sk[1] * .75, sk[1], sstep(-.1, .15, k))] : k < .72 ? [lerp(sk[0], sn[0], sstep(.15, .6, k)), lerp(sk[1], sn[1], sstep(.15, .6, k))] : [lerp(sn[0], tp[0], sstep(.72, 1, k)), lerp(sn[1], tp[1], sstep(.72, 1, k))];
  const ks = [-.1, .12, .35, .55, .72];
  geo(head, loft(ks.map(k => { const [w, h] = prof(k); return hRing(k, w, h, k < .3 ? .02 : .015); }), { capPush: .02 * hs }), LK.face || coat);
  geo(head, loft([.7, .85, .98].map(k => { const [w, h] = prof(k); return hRing(k, w * 1.01, h * 1.01, .01); }), { capPush: .03 * hs }), LK.muzzle || coat);
  for (const s of [1, -1]) {
    const e = ball(head, at(.08, .045, s * (sk[0] * .92)), .026 * hs, LK.eye || '#120E0C', [.6, 1, 1]);   // eyes
    e.material.userData.shine = .5;
    ball(head, at(.99, .02, s * tp[0] * .45), .016 * hs, LK.nose || '#1A1614');                           // nostrils
    ball(head, at(.1, -.04, s * sk[0] * .72), sk[1] * .5 * hs, LK.face || coat, [.55, 1, 1.15]);            // the cheek
  }
  if (LK.snoutDisc) { const d = part(head, new THREE.CylinderGeometry(tp[0] * 1.05 * hs, tp[0] * 1.1 * hs, .03 * hs, 8), LK.snoutDisc, ...at(1.0, .005)); d.quaternion.setFromUnitVectors(Y, an); }
  if (LK.tusks) for (const s of [1, -1]) chain(head, at(.86, -.02, s * tp[0] * .95), [[s * .02 * hs, .03 * hs, .02 * hs], [s * .015 * hs, .035 * hs, -.005 * hs], [-s * .005 * hs, .03 * hs, -.02 * hs]], .014 * hs, .004 * hs, LK.tusks);
  if (LK.horns === 'goat') for (const s of [1, -1])   // curving back over the neck
    chain(head, at(-.05, .1, s * sk[0] * .45), [[s * .01, .07, -.01], [s * .02, .06, -.05], [s * .03, .02, -.08], [s * .02, -.03, -.07]].map(d => d.map(v => v * hs)), .028 * hs, .008 * hs, LK.hornColor);
  if (LK.horns === 'cow') for (const s of [1, -1])    // out to the sides, then forward and up
    chain(head, at(-.06, .08, s * sk[0] * .8), [[s * .09, .015, -.01], [s * .07, .05, .03], [s * .02, .06, .05]].map(d => d.map(v => v * hs)), .035 * hs, .01 * hs, LK.hornColor, LK.hornTip || LK.hornColor);
  if (LK.antlers === 'stag') for (const s of [1, -1]) {   // the beam up, back and out with forward tines, a crown of three at the top
    const q = d => d.map((v, i) => v * hs * (i === 0 ? s : 1));
    const P = chain(head, at(-.06, .1, s * sk[0] * .5), [[.1, .16, -.1], [.12, .22, -.12], [.08, .24, -.04], [.04, .2, .06]].map(q), .045 * hs, .02 * hs, LK.antlerColor, LK.antlerColor);
    ball(head, P[0].toArray(), .05 * hs, LK.antlerColor, [1, .7, 1]);   // the burr
    [[0, [.03, .06, .2]], [1, [.04, .07, .18]], [2, [.05, .08, .14]]].forEach(([i, d]) => seg(head, P[i + 1].toArray(), P[i + 1].clone().add(V(q(d))).toArray(), .022 * hs, .007 * hs, LK.antlerTip, 5));
    for (const d of [[.08, .14, -.04], [-.02, .16, .06], [.06, .12, .1]]) seg(head, P[4].toArray(), P[4].clone().add(V(q(d))).toArray(), .018 * hs, .006 * hs, LK.antlerTip, 5);
  }
  if (LK.antlers === 'moose') for (const s of [1, -1]) {   // a short beam, then the broad palm with points along its rim
    const base = V(at(-.06, .09, s * sk[0] * .7)), beam = base.clone().add(V([s * .12 * hs, .05 * hs, 0]));
    seg(head, base.toArray(), beam.toArray(), .035 * hs, .03 * hs, LK.antlerColor, 5);
    // the palm: a flat plate from the beam's end out to the side, tilted up 0.45 rad, its outer and front rim set with points
    const tilt = .45, out = (r, f, u = 0) => beam.clone().add(V([s * r * Math.cos(tilt) * hs - s * u * Math.sin(tilt) * hs, (r * Math.sin(tilt) + u * Math.cos(tilt)) * hs, f * hs]));
    const c = out(.22, -.02), palm = part(head, new THREE.IcosahedronGeometry(.2 * hs, 1), LK.antlerColor, c.x, c.y, c.z, 0, 0, 0, 1.25, .18, .95);
    palm.rotation.set(0, 0, s * tilt);
    for (let i = 0; i < 7; i++) { const a = -1.1 + i * .37, base = out(.22 + .2 * Math.cos(a), -.02 + .18 * Math.sin(a), .02), tip = out(.22 + .3 * Math.cos(a), -.02 + .25 * Math.sin(a), .1);
      seg(head, base.toArray(), tip.toArray(), .022 * hs, .006 * hs, LK.antlerTip, 4); }
  }
  // the lower jaw (rigid on `jaw`), the goat's beard and the moose's dewlap on it
  const jaw = frame(rigid('jaw'), 'jaw'), jc = V(at(.7, -sn[1] * .9)), jd = Math.atan2(-MZ[1], MZ[2]);
  part(jaw, new THREE.BoxGeometry(sn[0] * 1.3 * hs, sn[1] * .5 * hs, axL * .45), LK.muzzle || coat, jc.x, jc.y, jc.z, jd, 0, 0);
  if (LK.attack === 'lunge') for (const s of [1, -1]) { const f = V(at(.9, -tp[1] * .3, s * tp[0] * .6)); part(jaw, new THREE.ConeGeometry(.012 * hs, .045 * hs, 4), '#F2EEE6', f.x, f.y - .02 * hs, f.z, Math.PI, 0, 0); }   // fangs
  if (LK.beard) part(jaw, new THREE.ConeGeometry(.04 * hs, .16 * hs, 5), LK.beard, ...at(.55, -sn[1] * 1.9), Math.PI + .5, 0, 0);
  if (LK.dewlap) part(jaw, new THREE.ConeGeometry(.05 * hs, .3 * hs, 5), LK.dewlap, ...at(.2, -sk[1] * 2.2), Math.PI + .2, 0, 0);
  // ears (rigid on their bones)
  const ER = LK.ears || { len: .15, w: .06, set: 'up' };
  for (const [b, s] of [['earL', 1], ['earR', -1]]) {
    const e = frame(rigid(b), b), E = BP[b], pv = new THREE.Group(), len = ER.len * hs / .85, w = ER.w * hs / .85;
    pv.position.set(E[0], E[1], E[2]); e.add(pv);
    if (ER.set === 'round') { ball(pv, [s * .01, .02 * hs, 0], w, coat, [1, 1, .5]); continue; }
    if (ER.set === 'side') pv.rotation.set(.1, 0, -1.25 * s); else pv.rotation.set(-.15, 0, -.25 * s);
    part(pv, new THREE.ConeGeometry(w, len, 5), coat, 0, len / 2, 0, 0, 0, 0, 1, 1, .5);
    part(pv, new THREE.ConeGeometry(w * .6, len * .7, 5), LK.belly || LK.face || coat, 0, len * .4, .012 * hs, 0, 0, 0, 1, 1, .3);
  }

  /* the tail along its bones */
  const tailSkin = v => { const a = sstep(BP.tail1[1] - .05 * B.body, BP.tail2[1] - .02, v.y), b = sstep(BP.tail2[1] - .04, BP.tail3[1], v.y); return [['tail1', 1 - a], ['tail2', a * (1 - b)], ['tail3', a * b]]; };
  const tail = frame(tailSkin, 'tail'), T1 = BP.tail1, T2 = BP.tail2, T3 = BP.tail3;
  const tl = LK.tail || 'stub';
  if (tl === 'stub' || tl === 'flag') {
    const end = V(T1).lerp(V(T2), tl === 'flag' ? .9 : .6); end.y += tl === 'flag' ? .1 * B.body : 0;
    seg(tail, T1, end.toArray(), .05 * B.wide, .035 * B.wide, LK.wool ? LK.wool : coat);
    if (LK.rump) ball(tail, end.toArray(), .045 * B.wide, LK.rump, [1, 1.2, .8]);
  } else if (tl === 'bushy') {
    const rs = [[T1, .06], [T2, .09], [T3, .085], [[0, T3[1] - .25 * B.body, T3[2] - .05 * B.len], .05], [[0, T3[1] - .38 * B.body, T3[2] - .07 * B.len], .015]];
    geo(tail, loft(rs.map(([c, r]) => ({ c, pts: ellipse(r * B.wide, r * B.body, 7) })), { capPush: .02 }), LK.saddle || coat);
    ball(tail, [0, T3[1] - .3 * B.body, T3[2] - .06 * B.len], .05 * B.wide, '#2A2622', [1, 1.3, 1]);   // the dark tip
  } else {   // 'tuft' (cow: long and thin, a tuft at the end) | 'thin' (boar: short and thin, a small tuft)
    const lenK = tl === 'tuft' ? 1 : .45, end = [0, T3[1] - (tl === 'tuft' ? .65 : .15) * B.leg, T3[2] - .03];
    seg(tail, T1, T2, .03 * B.wide, .022 * B.wide, coat); seg(tail, T2, T3, .022 * B.wide, .016 * B.wide, coat);
    seg(tail, T3, end, .016 * B.wide, .012 * B.wide, coat); ball(tail, [0, end[1] - .04, end[2]], .05 * lenK + .02, LK.tuft || coat, [1, 1.8, 1]);
  }

  /* the legs: rigid pieces on their bones (radii × limb) */
  const SOLE = hoofSole(B);
  for (const l of LEGS) {
    const b = legBones(l), J = b.map(n => BP[n]), s = l[1] === 'l' ? 1 : -1, front = l[0] === 'f', lo = LK.points || coat, k = LB;
    const F = n => frame(rigid(b[n]), b[n]);
    const top = F(0), up = F(1), mid = F(2), can = F(3), fet = F(4), hoof = F(5);
    if (front) {
      ball(top, [J[0][0] * .85 + .03 * s, (J[0][1] + J[1][1]) / 2, (J[0][2] + J[1][2]) / 2], .13 * W * B.body, coat, [.5, 1.35, .95]);
      ball(up, [J[1][0] + .005 * s, (J[1][1] + J[2][1]) / 2 + .02, (J[1][2] + J[2][2]) / 2 + .02], .12 * W * Math.min(1.2, B.body), coat, [.7, 1.3, 1.05]);
      seg(mid, [J[2][0], J[2][1] + .04, J[2][2] + .02], J[3], .095 * k, .065 * k, LK.wool ? LK.wool : coat);
      ball(mid, [J[2][0], J[2][1] - .05, J[2][2] + .015], .085 * k, LK.wool ? LK.wool : coat, [.9, 1.3, 1]);
    } else {
      ball(top, [J[0][0] * .85, J[0][1] - .1 * B.body, J[0][2] - .05], .16 * W * B.body, coat, [.55, 1.1, 1.1]);
      ball(up, [J[1][0] * .95, (J[1][1] + J[2][1]) / 2, (J[1][2] + J[2][2]) / 2 - .06], .18 * W * Math.min(1.2, B.body), coat, [.55, 1.2, 1.12]);
      seg(mid, J[2], J[3], .105 * k, .065 * k, LK.wool ? LK.wool : coat);
      ball(mid, [J[2][0], J[2][1] - .08 * B.leg, J[2][2] - .05], .09 * k, LK.wool ? LK.wool : coat, [.8, 1.4, 1]);
      ball(can, [J[3][0], J[3][1] + .01, J[3][2] - .04], .045 * k, lo);
    }
    ball(can, J[3], .06 * k, lo, [.9, 1.15, 1]);
    seg(can, J[3], J[4], .048 * k, .044 * k, lo);
    ball(fet, J[4], .05 * k, lo, [.95, 1, 1.1]);
    seg(fet, J[4], J[5], .042 * k, .045 * k, lo);
    const sole = [J[5][0], J[5][1] + SOLE[1], J[5][2] + SOLE[2]], ft = LK.feet || 'hoof';
    if (ft === 'paw') {   // a paw: a rounded pad and four claws
      ball(hoof, [sole[0], sole[1] + .04 * k, sole[2] + .02 * k], .07 * k, lo, [1, .6, 1.3]);
      for (let c = 0; c < 4; c++) { const cx = sole[0] + (c - 1.5) * .028 * k;
        part(hoof, new THREE.ConeGeometry(.012 * k, .05 * k * (LK.claws ? 1.4 : 1), 4), LK.claws || LK.hoof, cx, sole[1] + .02 * k, sole[2] + .1 * k, Math.PI / 2 + .5, 0, 0); }
    } else if (ft === 'cloven') {   // two toes
      for (const t of [1, -1]) { const h = part(hoof, new THREE.CylinderGeometry(.022 * k, .03 * k, .07 * Math.max(.7, B.leg), 5), LK.hoof, sole[0] + t * .022 * k, sole[1] + .035 * Math.max(.7, B.leg), sole[2]); h.rotation.x = -.2; }
    } else { const h = part(hoof, new THREE.CylinderGeometry(.05 * k, .065 * k, .08, 7), LK.hoof, sole[0], sole[1] + .04, sole[2] - .005); h.rotation.x = -.15; }
  }

  const g = bakeFrames(root, frames, MBONE, new THREE.Sphere(new THREE.Vector3(0, 1.1 * B.body, 0), 2.2 * Math.max(B.len, B.body)));
  root.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); Object.values(mats).forEach(m => m.dispose());
  geoCache.set(species, g);
  return g;
}

// The x-ray silhouette: a second skinned mesh on the same skeleton, drawn only where scenery hides the animal.
export function silhouetteMesh(body, colour) {
  const mat = new THREE.MeshBasicMaterial({ color: colorOf(colour), depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: false, opacity: .55,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
  const m = new THREE.SkinnedMesh(body.geometry, mat); m.renderOrder = 1; m.frustumCulled = false;
  body.parent.add(m); m.bind(body.skeleton, body.bindMatrix);
  return { mesh: m, mat };
}

// A quadruped animal's model: { root, body, silMesh, sil, bones, skeleton, scale, species, mats } (root scaled).
export function buildQuadModel(scene, species, size = 1) {
  const LK = CONFIG.animalLooks[species], rig = createMountRig(LK.build), mat = bodyMaterial();
  rig.body.geometry = animalGeometry(species); rig.body.material = mat;
  rig.body.castShadow = rig.body.receiveShadow = true; rig.body.renderOrder = 2;
  const S = LK.silhouette ? silhouetteMesh(rig.body, LK.silhouette) : null;
  const scale = LK.scale * size; rig.root.scale.setScalar(scale);
  scene.add(rig.root);
  return { ...rig, silMesh: S?.mesh || null, sil: S?.mat || null, mats: { merged: mat }, scale, species };
}
