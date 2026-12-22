// Large rock faces (ARCHITECTURE-WORLD.md §2.2 pass 7): steep slopes become rock cells, rebuilt by the game as finer displaced meshes
// (3 × 3 per cell): irregularly assembled rock (3D Voronoi blocks & slabs in a domain-warped space, rare ledges, bulges, gullies,
// cracks). The displacement fades to zero at the patch border, so it joins the terrain without cracks. Pure: the factory binds
// the world data, the noise, the palette and the params; the sparse features draw from their own derived stream.
import { clamp, lerp, smooth } from '../utils/math.js';
import { RGB } from './colors.js';
import { GROUND } from './layers.js';
import { streamOf } from './rng.js';

const REGION = 256;   // units (chunkFormat.js: 4 × 4 chunks of 64)
// RF: CONFIG.layout.rockFaces; hooks.earthworks(x, z) → 0…1 (no rock on ramparts and ditches)
export function createRockFaces(Wd, L, RF, noise, C, seed, hooks = {}) {
  const { TH, TPM, TRD, TRH, TCUT, RW, WV, rockCell, NX, NZ, VNX, VNZ, vx, vz, cell, ox, oz } = Wd, { hash2, vnoise, fbm } = noise;
  const compute = () => { weights(); cells(); };
  function weights([j0, j1] = [0, VNZ]) {   // rows j0 … j1: the part to do
    for (let j = j0; j < j1; j++) for (let i = 0; i < VNX; i++) { const k = j * VNX + i, x = vx(i), z = vz(j), h = TH[k], wl = Wd.waterLevelAt(x, z);
      const slope = Wd.vertexSlope(k, i, j), ew = hooks.earthworks ? hooks.earthworks(x, z) : 0;
      const sand = smooth(.2, .5, L.classWeight('ground', GROUND.sandstone, x, z));   // sandstone towers stand there instead (the rock town)
      RW[k] = smooth(RF.slope[0], RF.slope[1], slope) * (1 - ew) * (1 - sand) * smooth(wl + .4, wl + 1.4, h) * (1 - smooth(.05, .3, TPM[k]))
        * (1 - smooth(.04, .25, TCUT[k])) * smooth(TRH[k] + 4, TRH[k] + 8, TRD[k]); }   // not on path cuttings or river banks
  }
  function cells() {
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const a = j * VNX + i; if (!Wd.shoreCell[j * NX + i] && Math.max(RW[a], RW[a + 1], RW[a + VNX], RW[a + VNX + 1]) > .04) rockCell[j * NX + i] = 1; }
    for (let j = 0; j < VNZ; j++) for (let i = 0; i < VNX; i++) { let all = true;   // weight is 0 on any vertex touching a non-rock cell → seamless border
      for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) { const ci = i + di, cj = j + dj; if (ci < 0 || cj < 0 || ci >= NX || cj >= NZ || !rockCell[cj * NX + ci]) { all = false; break; } }
      WV[j * VNX + i] = all ? RW[j * VNX + i] : 0; }
  }
  /* Irregularly assembled rock: no periodic term anywhere, so there are no stair-like strata. */
  const h3 = (i, j, k, s) => hash2(i * 1619 + k * 31337 + s * 1013, j * 6971 + s * 7 + k * 3);
  function cell3(x, y, z, s) {   // 3D Voronoi → [F1, F2, cell id, feature point x, y, z]
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let f1 = 9, f2 = 9, id = 0, fx = 0, fy = 0, fz = 0;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const X = ix + a, Y = iy + b, Z = iz + c, px = X + h3(X, Y, Z, s), py = Y + h3(X, Y, Z, s + 1), pz = Z + h3(X, Y, Z, s + 2), d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
      if (d < f1) { f2 = f1; f1 = d; id = h3(X, Y, Z, s + 3); fx = px; fy = py; fz = pz; } else if (d < f2) f2 = d; }
    return [Math.sqrt(f1), Math.sqrt(f2), id, fx, fy, fz];
  }
  const RFEAT = new Map(), FBK = 8, fbKey = (x, z) => Math.floor((z - oz) / FBK) * 1000 + Math.floor((x - ox) / FBK);
  let shade = .5;
  // sparse ledges, bulges/slabs, gullies & cracks, bucketed by 8-unit squares; every region of the world has a stream of its own (the first one
  // the plain 'rockFeatures': all of the 256 test world), so a change in one region leaves the others' rock as it was
  function setupFeatures() { RFEAT.clear(); const n = Math.round(REGION / cell);
    for (let rz = 0; rz * n < NZ; rz++) for (let rx = 0; rx * n < NX; rx++) regionFeatures(rx || rz ? streamOf(seed, 'rockFeatures', rx, rz).rand : streamOf(seed, 'rockFeatures').rand, rx * n, rz * n, Math.min(NX, (rx + 1) * n), Math.min(NZ, (rz + 1) * n)); }
  function regionFeatures(R, i0, j0, i1, j1) {
    const cells = []; for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) if (rockCell[j * NX + i]) cells.push(j * NX + i);
    if (!cells.length) return;
    const n = cells.length, rv = (a, b) => a + (b - a) * R(), ch = Wd.coarseHeightAt;
    const add = (f, x, z, r) => { for (let bz = Math.floor((z - r - oz) / FBK); bz <= Math.floor((z + r - oz) / FBK); bz++) for (let bx = Math.floor((x - r - ox) / FBK); bx <= Math.floor((x + r - ox) / FBK); bx++) {
      const key = bz * 1000 + bx; let l = RFEAT.get(key); if (!l) RFEAT.set(key, l = []); l.push(f); } };
    const pt = () => { const c = cells[Math.floor(R() * n)]; return [vx(c % NX) + R() * cell, vz(Math.floor(c / NX)) + R() * cell]; };
    for (let i = 0; i < Math.round(n * RF.ledges); i++) { const [x, z] = pt(), len = rv(...RF.ledgeLen), a = R() * 6.28;   // short ledges, random heights & tilts
      add({ t: 0, x, z, y: ch(x, z) + rv(-.8, .8), len, H: rv(...RF.ledgeStep), k: rv(.5, .95), tilt: rv(-.28, .28), tx: Math.cos(a), tz: Math.sin(a) }, x, z, len * .5); }
    for (let i = 0; i < Math.round(n * RF.bulges); i++) { const [x, z] = pt(), r = rv(...RF.bulgeR);                    // embedded boulders and slabs
      add({ t: 1, x, z, y: ch(x, z) + rv(-.5, .5), r, amp: rv(...RF.bulgeAmp), slab: R() < .5, sy: rv(.45, 1.4) }, x, z, r * 1.4); }
    const line = (len, w, dep) => { const [x, z] = pt(), y = ch(x, z), gx = ch(x + .5, z) - ch(x - .5, z), gz = ch(x, z + .5) - ch(x, z - .5), gl = Math.hypot(gx, gz) || 1;
      const hx = -gx / gl, hz = -gz / gl, al = rv(-.9, .9), vl = Math.hypot(1, gl);                                        // vertical (down the face) or diagonal
      let dx = hx / vl * Math.cos(al) - hz * Math.sin(al), dy = -gl / vl * Math.cos(al), dz = hz / vl * Math.cos(al) + hx * Math.sin(al); const dl = Math.hypot(dx, dy, dz); dx /= dl; dy /= dl; dz /= dl;
      add({ t: 2, ax: x - dx * len / 2, ay: y - dy * len / 2, az: z - dz * len / 2, dx, dy, dz, len, w, dep }, x, z, len / 2 + w); };
    for (let i = 0; i < Math.round(n * RF.gullies); i++) line(rv(3, 9), rv(.45, 1.0), rv(.4, .8));
    for (let i = 0; i < Math.round(n * RF.cracks); i++) line(rv(1.5, 4.5), rv(.15, .3), rv(.22, .4));
  }
  function rockDisp(x, z, h) {
    const wa = RF.warp * 2;
    const px = x + (fbm(x * .08 + 3, h * .08 + 1, 2) - .5) * wa, py = h + (fbm(z * .08 + 7, x * .08 - 4, 2) - .5) * wa, pz = z + (fbm(h * .08 - 2, z * .08 + 5, 2) - .5) * wa;   // domain warp
    const s0 = RF.cells[0], B = cell3(px / s0, py / (s0 * .8), pz / s0, 11), k = Math.floor(B[2] * 1e6);                 // big blocks
    let d = lerp(RF.protrude[0], RF.protrude[1], B[2]) + ((hash2(k, 1) - .5) * (px - B[3] * s0) + (hash2(k, 2) - .5) * (py - B[4] * s0 * .8) + (hash2(k, 3) - .5) * (pz - B[5] * s0)) * 2 * RF.tilt;
    d -= RF.groove * (1 - smooth(0, .14, B[1] - B[0]));
    shade = B[2];
    const sm = smooth(.45, .7, vnoise(x * .06 + 13, z * .06 + h * .05 - 4));                                              // smaller slabs in some regions
    if (sm > 0) { const s1 = RF.cells[1], sy = lerp(.45, 1.6, hash2(k, 4)), Q = cell3(px / s1, py / (s1 * sy), pz / s1, 23), q = Math.floor(Q[2] * 1e6);
      d += sm * RF.slabs * ((Q[2] - .5) * 1.6 + ((hash2(q, 1) - .5) * (px - Q[3] * s1) + (hash2(q, 2) - .5) * (pz - Q[5] * s1)) * .8 - .6 * (1 - smooth(0, .12, Q[1] - Q[0])));
      shade = lerp(B[2], Q[2], sm * .6); }
    d += ((1 - Math.abs(2 * fbm(x * .5 + 7, z * .5 + h * .3, 3) - 1)) - .5) * RF.ridged + (fbm(x * 1.7 + 2, z * 1.7 + h * .9, 2) - .5) * .12;
    const list = RFEAT.get(fbKey(x, z));
    if (list) for (const F of list) {
      if (F.t === 0) { const m = 1 - smooth(F.len * .3, F.len * .5, Math.hypot(x - F.x, z - F.z)); if (m <= 0) continue;   // one ledge: flat bench + riser
        const fr = (h - F.y - F.tilt * ((x - F.x) * F.tx + (z - F.z) * F.tz)) / F.H; if (fr > 0 && fr < 1) d += (smooth(.55, 1, fr) - fr) * F.H * F.k * m; }
      else if (F.t === 1) { const q = Math.hypot(x - F.x, (h - F.y) / F.sy, z - F.z) / F.r; if (q < 1) d += F.amp * (F.slab ? 1 - smooth(.6, 1, q) : (1 - q * q) ** 2); }
      else { const rx = x - F.ax, ry = h - F.ay, rz = z - F.az, t = clamp(rx * F.dx + ry * F.dy + rz * F.dz, 0, F.len), dist = Math.hypot(rx - F.dx * t, ry - F.dy * t, rz - F.dz * t);
        if (dist < F.w) d -= F.dep * (1 - smooth(0, F.w, dist)) * smooth(0, F.len * .15, t) * (1 - smooth(F.len * .85, F.len, t)); }
    }
    return d;
  }
  const rockY = (x, z) => { const w = Wd.sampleV(WV, x, z), h = Wd.heightAt(x, z); return w > 0 ? h + rockDisp(x, z, h) * w : h; };
  const rockNormalY = (x, z) => { const e = .22, gx = (rockY(x + e, z) - rockY(x - e, z)) / (2 * e), gz = (rockY(x, z + e) - rockY(x, z - e)) / (2 * e); return 1 / Math.hypot(gx, 1, gz); };
  const tc = new RGB(), base = new RGB();
  // → [x, y, z, w]; the colour into `out` (an RGB or a three.js Color)
  function rockVertex(x, z, out) {
    const w = Wd.sampleV(WV, x, z), y = rockY(x, z), sh = shade, J = RF.jitter * w;
    const e = .22, y1 = rockY(x + e, z), y0 = rockY(x - e, z), y3 = rockY(x, z + e), y2 = rockY(x, z - e), ny = 1 / Math.hypot((y1 - y0) / (2 * e), 1, (y3 - y2) / (2 * e)), conc = (y0 + y1 + y2 + y3) / 4 - y;
    const gRed = L.classWeight('ground', GROUND.redRock, x, z), gVolc = L.classWeight('ground', GROUND.volcanic, x, z);
    base.copy(C.greyA).lerp(C.rockRed, gRed).lerp(C.rockVolcanic, gVolc);
    out.copy(base).lerp(C.rkB, vnoise(x * .3 + 4, z * .3) * (1 - gRed - gVolc * .7)).lerp(C.rkWarm, smooth(.55, .7, fbm(x * .06 + 20, z * .06, 2)) * .7 * (1 - gVolc));   // greys + warmer patches
    out.multiplyScalar(1 + (sh - .5) * .14);                                                                         // each block a slightly different tone
    out.lerp(C.greyC, smooth(.72, .93, ny) * .65 * (1 - gVolc * .6));                                                // lighter ledge tops
    out.lerp(C.moss, smooth(.86, .97, ny) * smooth(.42, .58, vnoise(x * .22 + 7, z * .22)) * .9);                    // moss on flatter ledges
    out.lerp(C.rkDark, smooth(.55, .2, ny) * .45).lerp(C.rkDark, smooth(.04, .22, conc) * .7);                      // risers, crevices, ledge undersides
    const vc = [0, 0, 0]; { const fx = clamp((x - ox) / cell, 0, NX - 1e-4), fz = clamp((z - oz) / cell, 0, NZ - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VNX + i, V = Wd.VCOL;
      for (let c = 0; c < 3; c++) vc[c] = lerp(lerp(V[a * 3 + c], V[(a + 1) * 3 + c], u), lerp(V[(a + VNX) * 3 + c], V[(a + VNX + 1) * 3 + c], u), v); }
    tc.setRGB(vc[0], vc[1], vc[2]); out.copy(tc.lerp(out, smooth(0, .35, w)));                                      // blend into the surrounding ground
    return [x + (vnoise(x * .9 + 5, z * .9) - .5) * J, y, z + (vnoise(x * .9, z * .9 + 9) - .5) * J, w];
  }
  // The mesh of the rock cells i0 … i1 × j0 … j1: S × S quads per cell on a lattice whose points are shared. vertex(x, z) → anything (rockVertex, or the
  // next vertex of a baked list) is asked once per lattice point, in one fixed order; → { verts, index: three per triangle }, or null without a rock cell
  function lattice(i0, j0, i1, j1, S, vertex) {
    const st = cell / S, cache = new Map(), verts = [], index = [];
    const V = (x, z) => { const key = Math.round((x - ox) / st) * 100003 + Math.round((z - oz) / st); let v = cache.get(key); if (v === undefined) { v = verts.length; verts.push(vertex(x, z)); cache.set(key, v); } return v; };
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { if (!rockCell[j * NX + i]) continue;
      for (let sj = 0; sj < S; sj++) for (let si = 0; si < S; si++) { const x0 = vx(i) + si * st, z0 = vz(j) + sj * st, a = V(x0, z0), b = V(x0, z0 + st), c = V(x0 + st, z0 + st), d = V(x0 + st, z0); index.push(a, b, d, b, c, d); } }
    return index.length ? { verts, index } : null;
  }
  return { compute, weights, cells, setupFeatures, lattice, featuresAt: (x, z) => RFEAT.get(fbKey(x, z)) || [], rockDisp, rockY, rockNormalY, rockVertex };
}
