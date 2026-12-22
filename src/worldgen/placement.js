// Forest mask and placement (ARCHITECTURE-WORLD.md §2.2 pass 8). Every placement pass runs per 64-unit chunk with its own derived
// stream, seedOf(seed, pass, cx, cz), and a target count = density × the chunk's qualifying weight, so the result of a chunk
// does not depend on the order of the chunks or on which region is generated. Inside a pass, spacing is checked against the
// objects of EARLIER passes (the walk grid's occupied cells, through `nav`) and against the pass's own objects in the same chunk;
// the pass's marks reach the walk grid when the pass ends (two objects of one pass may touch across a chunk border).
// Output: instance records { set, v (variant), x, y, z, ry, sx, sy, sz, col: [r, g, b] (tint), rx, rz, fc (flower colour) } that the
// game turns into instanced meshes; nothing here knows about three.js.
// The passes come in groups (PASSES): the rocks, the rock faces' details and the plants mark the walk grid and are baked as instances; the scatter
// (grass, flowers, bank tufts and pebbles) marks nothing and is not baked: the game draws it again from the baked fields (chunkFormat.js).
// The baker runs a pass over the chunks in several workers (runPass on a part of the chunks, then applyMarks of all their marks).
import { clamp, lerp, smooth } from '../utils/math.js';
import { GROUND } from './layers.js';
import { streamOf } from './rng.js';

export const PASSES = {
  rocks: ['rocks-area', 'rocks-cliff', 'rocks-top', 'rocks-meadow', 'rocks-river', 'rocks-loose'],
  faces: ['rockface-outcrops', 'rockface-scree', 'rockface-plants'],
  plants: ['trees', 'bushes'],
  scatter: ['grass', 'flowers', 'bank'],
};

const CH = 64;   // chunk size (units)

// The forest density 0…1: the forest layer (all four types), cleared along rivers, lakes and roads, where clear.png says so, where
// the sites keep it out (hooks.forest(x, z) → factor), and on steep slopes.
export function computeForest(Wd, L, hooks = {}, [j0, j1] = [0, Wd.VNZ]) {   // rows j0 … j1: the part to do
  const { TFM, TPM, TRD, TRH, VNX, vx, vz } = Wd, lakes = hooks.lakes || [];
  for (let j = j0; j < j1; j++) for (let i = 0; i < VNX; i++) { const k = j * VNX + i, x = vx(i), z = vz(j);
    let f = Math.min(1, L.value('forest', x, z, 0) + L.value('forest', x, z, 1) + L.value('forest', x, z, 2) + L.value('forest', x, z, 3));
    f *= 1 - L.value('clear', x, z);
    if (hooks.forest) f *= hooks.forest(x, z);
    let ld = 999; for (const l of lakes) ld = Math.min(ld, l.edgeDist(x, z));
    f *= smooth(TRH[k] + 1.5, TRH[k] + 6, TRD[k]) * smooth(1, 6, ld) * (1 - smooth(.02, .3, TPM[k]));
    TFM[k] = f * (1 - smooth(.55, .9, Wd.vertexSlope(k, i, j))); }
}

// A chunk-local occupancy grid (1-unit cells, the walk grid's cells) with the walk grid's circle rule.
function localOcc(Wd, C, cell = 1) {
  const m = 8, i0 = Math.floor((C.x0 - m - Wd.ox) / cell), j0 = Math.floor((C.z0 - m - Wd.oz) / cell), n = Math.ceil((C.x1 - C.x0 + 2 * m) / cell) + 1, occ = new Uint8Array(n * n);
  const circle = (x, z, r, fn) => { const a0 = Math.floor((x - r - Wd.ox) / cell), a1 = Math.floor((x + r - Wd.ox) / cell), b0 = Math.floor((z - r - Wd.oz) / cell), b1 = Math.floor((z + r - Wd.oz) / cell);
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) if (Math.hypot(Wd.ox + (a + .5) * cell - x, Wd.oz + (b + .5) * cell - z) <= r) fn(a, b);
    fn(Math.floor((x - Wd.ox) / cell), Math.floor((z - Wd.oz) / cell)); };
  const at = (a, b) => { const u = a - i0, v = b - j0; return u >= 0 && v >= 0 && u < n && v < n ? v * n + u : -1; };
  return { can(x, z, r) { let ok = true; circle(x, z, r, (a, b) => { const k = at(a, b); if (k >= 0 && occ[k]) ok = false; }); return ok; },
    mark(x, z, r) { circle(x, z, r, (a, b) => { const k = at(a, b); if (k >= 0) occ[k] = 1; }); } };
}

// ctx: { seed, L, nav: { canPlace, markOccupied, markBlocked, isOccupied }, hooks: { exclude(x, z) → true where the sites keep rocks
//        and trees out, treeOut(x, z), bushOut(x, z) }, D: densities (CONFIG.worldgen), up(x, z) → 0 lowland … 1 upland,
//        water (worldgen/water.js), rock (worldgen/rockFaces.js), bankEdge, C (palette, for the flower colours: count only) }
export function createPlacement(Wd, ctx) {
  const { L, nav, D } = ctx, hooks = ctx.hooks || {}, chunks = Wd.chunks(CH), border = 4, passes = {};
  const inside = (x, z, m = border) => x > Wd.ox + m && z > Wd.oz + m && x < Wd.ox + Wd.sx - m && z < Wd.oz + Wd.sz - m;
  const clearAt = (x, z) => L.value('clear', x, z);
  // one pass: fn(C, R, can, put) per chunk; put(rec, occ, block) checks nothing, it records the marks (applied after the pass)
  const pass = (name, fn) => { passes[name] = fn; };
  // → { recs: the chunks' records in their order, marks: [x, z, r, blocked?] }; the walk grid is not touched
  function runPass(name, list = chunks) {
    const marks = [], recs = [];
    for (const C of list) {
      const R = streamOf(ctx.seed, name, C.cx, C.cz), loc = localOcc(Wd, C);
      const can = (x, z, r) => nav.canPlace(x, z, r) && loc.can(x, z, r);
      const put = (rec, occ = 0, block = 0) => { recs.push(rec); if (occ) { loc.mark(rec.x, rec.z, occ); marks.push([rec.x, rec.z, occ, 0]); } if (block) marks.push([rec.x, rec.z, block, 1]); };
      passes[name](C, R, can, put);
    }
    return { recs, marks };
  }
  const applyMarks = marks => { for (const [x, z, r, b] of marks) b ? nav.markBlocked(x, z, r) : nav.markOccupied(x, z, r); };
  // a whole group (PASSES), pass by pass → its records
  const group = name => PASSES[name].flatMap(p => { const { recs, marks } = runPass(p); applyMarks(marks); return recs; });
  const tint = (R, t) => [1 + (R.rand() - .5) * t, 1 + (R.rand() - .5) * t, 1 + (R.rand() - .5) * t];
  // the summed weight of a chunk's 1-unit cells and a sampler that returns points with probability ∝ weight
  const weightOf = (C, w) => { let s = 0; for (let z = C.z0 + .5; z < C.z1; z++) for (let x = C.x0 + .5; x < C.x1; x++) s += w(x, z); return s; };
  const count = (R, expected) => { const n = Math.floor(expected); return n + (R.rand() < expected - n ? 1 : 0); };
  const pick = (C, R) => [R.rr(C.x0, C.x1), R.rr(C.z0, C.z1)];
  const minGround = (x, z, r) => { let m = Wd.heightAt(x, z); for (let a = 0; a < 6.28; a += 1.05) m = Math.min(m, Wd.heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r)); return m; };

  /* ---------- grey rocks (grey rock ground, cliffs, high tops, meadow groups, river banks, loose) ---------- */
  {
    const dry = (x, z) => inside(x, z) && Wd.pathMaskAt(x, z) < .05 && Wd.heightAt(x, z) > Wd.waterLevelAt(x, z) + .6 && clearAt(x, z) < .5 && !hooks.exclude?.(x, z);
    const outcrop = (R, can, put, x, z, r, h) => { if (!can(x, z, r)) return false;
      put({ set: 'outcrop', v: R.int(3), x, y: minGround(x, z, r * .8) - .3, z, ry: R.rr(0, 6.28), sx: r, sy: h, sz: r * R.rr(.75, 1.1), col: tint(R, .08), rx: R.rr(-.08, .08), rz: R.rr(-.08, .08) }, r + .6, r * .95); return true; };
    const boulder = (R, can, put, x, z, s) => { if (!can(x, z, s * .8)) return false;
      put({ set: 'boulder', v: R.int(3), x, y: minGround(x, z, s * .7) - .22 * s, z, ry: R.rr(0, 6.28), sx: s * R.rr(.8, 1.2), sy: s * R.rr(.75, 1.15), sz: s * R.rr(.8, 1.2), col: tint(R, .08) }, s + .4, s * .85); return true; };
    const fill = (C, R, w, n, tryOne, tries = 30) => { for (let i = 0, t = 0; i < n && t < n * tries; t++) { const [x, z] = pick(C, R); if (R.rand() < w(x, z) && tryOne(x, z)) i++; } };
    pass('rocks-area', (C, R, can, put) => {   // grey rock ground: outcrops and boulders
      const w = (x, z) => dry(x, z) ? L.classWeight('ground', GROUND.greyRock, x, z) : 0, s = weightOf(C, w); if (!s) return;
      fill(C, R, w, count(R, s * D.areaOutcrops), (x, z) => outcrop(R, can, put, x, z, R.rr(1.2, 2.6), R.rr(1.2, 3)));
      fill(C, R, w, count(R, s * D.areaBoulders), (x, z) => boulder(R, can, put, x, z, R.rr(.4, 1.1))); });
    pass('rocks-cliff', (C, R, can, put) => {   // at the foot and on the edge of cliffs
      const w = (x, z) => dry(x, z) && Wd.slopeAt(x, z) >= .8 ? 1 : 0, s = weightOf(C, w);
      fill(C, R, w, count(R, s * D.cliffOutcrops), (x, z) => outcrop(R, can, put, x, z, R.rr(1.2, 2.4), R.rr(1.4, 3.2))); });
    pass('rocks-top', (C, R, can, put) => {   // on the high tops, each with a couple of boulders
      const w = (x, z) => dry(x, z) && ctx.up(x, z) >= .95 && Wd.slopeAt(x, z) < .8 ? 1 : 0, s = weightOf(C, w);
      fill(C, R, w, count(R, s * D.topOutcrops), (x, z) => { if (!outcrop(R, can, put, x, z, R.rr(1, 2.2), R.rr(.8, 2))) return false;
        for (let b = 0; b < 2; b++) { const bx = x + R.rr(-3, 3), bz = z + R.rr(-3, 3); if (dry(bx, bz)) boulder(R, can, put, bx, bz, R.rr(.4, .8)); } return true; }); });
    pass('rocks-meadow', (C, R, can, put) => {   // boulder groups in open meadows
      const w = (x, z) => dry(x, z) && Wd.forestAt(x, z) <= .2 && Wd.slopeAt(x, z) <= .3 ? 1 : 0, s = weightOf(C, w);
      fill(C, R, w, count(R, s * D.meadowGroups), (x, z) => { for (let b = 0, n = 3 + R.int(3); b < n; b++) { const bx = x + R.rr(-2.5, 2.5), bz = z + R.rr(-2.5, 2.5); if (dry(bx, bz)) boulder(R, can, put, bx, bz, R.rr(.4, 1.2)); } return true; }); });
    pass('rocks-river', (C, R, can, put) => {   // along the rivers, partly in the water (each river point belongs to its chunk)
      for (const Rv of ctx.water.rivers) { const ln = Rv.line;
        for (let q = 1; q < ln.length - 1; q++) { const p = ln[q]; if (p.x < C.x0 || p.x >= C.x1 || p.z < C.z0 || p.z >= C.z1 || R.rand() >= D.riverRocks) continue;
          const a = ln[q - 1], b = ln[q + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, side = R.rand() < .5 ? -1 : 1, d = p.w / 2 + R.rr(-.4, 1.6);
          const x = p.x - (b.z - a.z) / l * d * side, z = p.z + (b.x - a.x) / l * d * side;
          if (!inside(x, z, 3) || ctx.water.lakes.some(lk => lk.edgeDist(x, z) < 2) || ctx.water.crossings.some(c => Math.hypot(x - c.cx, z - c.cz) < (c.type === 'ford' ? 11 : 9))) continue;
          boulder(R, can, put, x, z, R.rr(.35, .9)); } } });
    pass('rocks-loose', (C, R, can, put) => {
      const w = (x, z) => dry(x, z) ? 1 : 0, s = weightOf(C, w);
      fill(C, R, w, count(R, s * D.looseBoulders), (x, z) => boulder(R, can, put, x, z, R.rr(.3, .7))); });
  }

  /* ---------- rock faces: embedded outcrops & slabs, scree at the foot and on ledges, grass & bushes on ledges ---------- */
  {
    const { rockCell, NX, cell } = Wd;
    const cellsOf = C => { const out = []; for (let j = Math.floor((C.z0 - Wd.oz) / cell); j < Math.floor((C.z1 - Wd.oz) / cell); j++) for (let i = Math.floor((C.x0 - Wd.ox) / cell); i < Math.floor((C.x1 - Wd.ox) / cell); i++) if (rockCell[j * NX + i]) out.push(j * NX + i); return out; };
    const inCell = (R, cells) => { const c = R.pick(cells); return [Wd.vx(c % NX) + R.rand() * cell, Wd.vz(Math.floor(c / NX)) + R.rand() * cell]; };
    pass('rockface-outcrops', (C, R, can, put) => { const cells = cellsOf(C); if (!cells.length) return; const n = count(R, cells.length * D.faceOutcrops);
      for (let i = 0, t = 0; i < n && t < n * 60; t++) { const [x, z] = inCell(R, cells); if (Wd.sampleV(Wd.WV, x, z) < .5 || !can(x, z, 1)) continue; const r = R.rr(.8, 1.8);
        put({ set: 'outcrop', v: R.int(3), x, y: ctx.rock.rockY(x, z) - r * .6, z, ry: R.rr(0, 6.28), sx: r, sy: R.rr(.6, 1.4), sz: r * R.rr(.6, 1), col: tint(R, .08), rx: R.rr(-.25, .25), rz: R.rr(-.25, .25) }, r); i++; } });
    pass('rockface-scree', (C, R, can, put) => { const cells = cellsOf(C); if (!cells.length) return; const n = count(R, cells.length * D.faceScree);
      for (let i = 0, t = 0; i < n && t < n * 20; t++) { let [x, z] = inCell(R, cells);
        if (R.rand() < .6) {   // roll downslope to the foot of the face
          for (let s = 0; s < 14; s++) { const gx = Wd.heightAt(x + .5, z) - Wd.heightAt(x - .5, z), gz = Wd.heightAt(x, z + .5) - Wd.heightAt(x, z - .5), gl = Math.hypot(gx, gz) || 1; x -= gx / gl * .5; z -= gz / gl * .5; if (Wd.sampleV(Wd.RW, x, z) < .1) break; }
          if (Wd.sampleV(Wd.RW, x, z) > .25 || Wd.slopeAt(x, z) > .5 || Wd.heightAt(x, z) < Wd.waterLevelAt(x, z) + .3 || Wd.pathMaskAt(x, z) > .3) continue;
          const s = R.rr(.12, .38); put({ set: 'boulder', v: R.int(3), x, y: Wd.heightAt(x, z) - s * .3, z, ry: R.rr(0, 6), sx: s, sy: s * .7, sz: s, col: tint(R, .1) }); }
        else { if (ctx.rock.rockNormalY(x, z) < .85) continue; const s = R.rr(.1, .28); put({ set: 'boulder', v: R.int(3), x, y: ctx.rock.rockY(x, z) - s * .25, z, ry: R.rr(0, 6), sx: s, sy: s * .7, sz: s, col: tint(R, .1) }); }   // on ledges
        i++; } });
    pass('rockface-plants', (C, R, can, put) => { const cells = cellsOf(C); if (!cells.length) return; const n = count(R, cells.length * D.facePlants);
      for (let i = 0, t = 0; i < n && t < n * 25; t++) { const [x, z] = inCell(R, cells); if (ctx.rock.rockNormalY(x, z) < .86 || Wd.sampleV(Wd.WV, x, z) < .3) continue;
        const y = ctx.rock.rockY(x, z) - .03, s = R.rr(.7, 1.1);
        if (R.rand() < .18) put({ set: 'bush', v: R.int(2), x, y: y - .05, z, ry: R.rr(0, 6.28), sx: s * .8, sy: s * .7, sz: s * .8, col: tint(R, .14) });
        else put({ set: 'grass', v: 0, x, y, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.8, 1.2), sz: s, col: tint(R, .16) });
        i++; } });
  }

  /* ---------- vegetation: trees by forest type, bushes, grass, flowers, bank tufts and pebbles ---------- */
  {
    const ground = (x, z, maxSlope = .75) => Wd.heightAt(x, z) > Wd.waterLevelAt(x, z) + .6 && Wd.pathMaskAt(x, z) < .05 && Wd.slopeAt(x, z) < maxSlope;
    const sandCore = (x, z) => smooth(.3, .9, L.classWeight('ground', GROUND.sandstone, x, z));   // thinner among the sandstone towers so they stay readable
    pass('trees', (C, R, can, put) => {
      const w = (x, z) => inside(x, z, 2) && clearAt(x, z) < .5 && !hooks.treeOut?.(x, z) && ground(x, z) ? (Wd.forestAt(x, z) * .95 + .01) * (1 - sandCore(x, z) * .6) : 0;
      const n = count(R, weightOf(C, w) * D.trees);
      for (let i = 0, t = 0; i < n && t < n * 25; t++) { const [x, z] = pick(C, R); if (!(R.rand() < w(x, z)) || !can(x, z, 1.1)) continue; i++;
        const F = [0, 1, 2, 3].map(c => L.value('forest', x, z, c)), sum = F[0] + F[1] + F[2] + F[3], s = R.rr(.8, 1.2), y = Wd.heightAt(x, z) - .15;
        let type; if (sum < .02) type = R.rand() < lerp(D.coniferLow, D.coniferUp, ctx.up(x, z)) ? 1 : 0;
        else { let r = R.rand() * sum; type = 0; while (type < 3 && r >= F[type]) { r -= F[type]; type++; } }
        if (type === 2) put({ set: 'pine', v: R.int(3), x, y, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.75, 1.25), sz: s, col: tint(R, .12), rx: R.rr(-.08, .08), rz: R.rr(-.08, .08) }, 1.1, .3);
        else if (type === 3) put({ set: 'birch', v: R.int(2), x, y, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.85, 1.15), sz: s, col: tint(R, .1) }, 1.1, .3);
        else put({ set: type === 1 ? 'con' : 'dec', v: R.int(3), x, y, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.9, 1.1), sz: s, col: tint(R, .14) }, 1.1, .3); } });
    pass('bushes', (C, R, can, put) => {
      const w = (x, z) => { if (!inside(x, z, 2) || clearAt(x, z) >= .5 || hooks.bushOut?.(x, z) || !ground(x, z)) return 0; const f = Wd.forestAt(x, z); return f > .05 && f < .8 ? .6 : .08; };
      const n = count(R, weightOf(C, w) * D.bushes);
      for (let i = 0, t = 0; i < n && t < n * 25; t++) { const [x, z] = pick(C, R); if (!(R.rand() < w(x, z)) || !can(x, z, .7)) continue; i++; const s = R.rr(.8, 1.2);
        put({ set: 'bush', v: R.int(2), x, y: Wd.heightAt(x, z) - .08, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.85, 1.1), sz: s, col: tint(R, .14) }, .7); } });
    const be = ctx.bankEdge;
    const shoreDens = (x, z, flowers) => { if (Wd.shoreDistAt(x, z) > 4.5) return 1; const E = be(x, z);   // sparser toward the mud, none on the bare bank
      return flowers ? smooth(.6, 1, E.t) * smooth(E.be + E.w, E.be + E.w + 1.5, E.d) : E.t * (.35 + .65 * smooth(E.be - E.w, E.be + E.w + 1.2, E.d)); };
    const free = (x, z) => !nav.isOccupied(x, z);
    pass('grass', (C, R, can, put) => {
      const w = (x, z) => inside(x, z, 2) && ground(x, z, .65) ? (1 - Wd.forestAt(x, z) * .6) * shoreDens(x, z, false) : 0;
      const n = count(R, weightOf(C, w) * D.grass);
      for (let i = 0, t = 0; i < n && t < n * 25; t++) { const [x, z] = pick(C, R); if (!free(x, z) || !(R.rand() < w(x, z))) continue; i++; const s = R.rr(.8, 1.2);
        put({ set: 'grass', v: 0, x, y: Wd.heightAt(x, z) - .03, z, ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.8, 1.2), sz: s, col: tint(R, .16) }); } });
    pass('flowers', (C, R, can, put) => {
      const w = (x, z) => inside(x, z, 2) && ground(x, z, .5) && Wd.forestAt(x, z) < .15 ? shoreDens(x, z, true) : 0;
      const n = count(R, weightOf(C, w) * D.flowers);
      for (let i = 0, t = 0; i < n && t < n * 25; t++) { const [x, z] = pick(C, R); if (!free(x, z) || !(R.rand() < w(x, z))) continue; i++; const s = R.rr(.8, 1.2);
        put({ set: 'flower', v: 0, x, y: Wd.heightAt(x, z) - .02, z, ry: R.rr(0, 6.28), sx: s, sy: s, sz: s, col: null, fc: R.int(ctx.flowerColors) }); } });
    pass('bank', (C, R, can, put) => {   // a few single grass tufts and small pebbles inside the brown bank, near its border with the green
      const { SDF, SNX, shoreRes: res } = Wd, cand = [];
      for (let j = Math.ceil((C.z0 - Wd.oz) / res); j < (C.z1 - Wd.oz) / res; j++) for (let i = Math.ceil((C.x0 - Wd.ox) / res); i < (C.x1 - Wd.ox) / res; i++) { const k = j * SNX + i; if (SDF[k] > .5 && SDF[k] < 3) cand.push(k); }
      if (!cand.length) return;
      const spot = () => { const k = R.pick(cand), x = Wd.sAtX(k % SNX) + R.rr(-.25, .25), z = Wd.sAtZ(Math.floor(k / SNX)) + R.rr(-.25, .25), E = be(x, z);
        return E.t < .15 && E.d > E.b1 + .25 && E.d > E.be - E.w - .9 && Wd.heightAt(x, z) > Wd.waterLevelAt(x, z) + .05 && Wd.pathMaskAt(x, z) < .05 && Wd.slopeAt(x, z) < .6 && free(x, z) && !hooks.onBridge?.(x, z) ? [x, z] : null; };
      const nt = count(R, cand.length * D.bankTufts), np = count(R, cand.length * D.bankPebbles);
      for (let i = 0, t = 0; i < nt && t < nt * 30; t++) { const p = spot(); if (!p) continue; const s = R.rr(.5, .8);
        put({ set: 'grass', v: 0, x: p[0], y: Wd.heightAt(p[0], p[1]) - .03, z: p[1], ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.8, 1.2), sz: s, col: tint(R, .16) }); i++; }
      for (let i = 0, t = 0; i < np && t < np * 30; t++) { const p = spot(); if (!p) continue; const s = R.rr(.05, .13);
        put({ set: 'pebble', v: 0, x: p[0], y: Wd.heightAt(p[0], p[1]) + s * .15, z: p[1], ry: R.rr(0, 6.28), sx: s, sy: s * R.rr(.5, .8), sz: s * R.rr(.8, 1.2), col: tint(R, .2) }); i++; } });
  }
  return { chunks, runPass, applyMarks, group };
}
