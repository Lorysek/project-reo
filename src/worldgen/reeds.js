// A lake's reed bed, pure: where its reed tufts and cattails stand (on the shallow shelf, worldgen/water.js makeReedBed) and the cells they take.
// Drawn from the stream ['site', 'reeds']; the builder (world/reeds.js) makes the instances from the same clumps. Its cattail model takes the
// stream's first CATTAIL_DRAWS numbers (one per face), so a caller with a stream of its own skips them.
import { clamp, lerp, smooth } from '../utils/math.js';

export const CATTAIL_DRAWS = 30;
// bed: a reed bed; K: CONFIG.layout.lake.reeds; G: { heightAt, waterLevelAt }; draws: { rand, rr }; skip: the stream begins with the cattail model's draws
// → { tufts: [{ x, y, z, rx, ry, rz, sx, sy, sz, dry (0 green … 1 dry), tone }], cattails: [{ …, tone }] }
export function reedClumps(bed, K, G, noise, { rand, rr: rv }, skip = false) {
  if (skip) for (let i = 0; i < CATTAIL_DRAWS; i++) rand();
  const half = K.length / 2, tufts = [], cattails = [];
  for (let t = 0; t < K.clumps * 40 && tufts.length < K.clumps; t++) {   // densest at the shore, thinning toward open water, irregular outer edge (reach W varies along the shore)
    const along = rv(-half - .5, half + .5), q = bed.pos(along, 1), W0 = bed.info(q.x, q.z).W, din = rv(-.5, W0 * 1.1), p = bed.pos(along, din), I = bed.info(p.x, p.z), h = G.heightAt(p.x, p.z);
    const dens = I.m * (1 - smooth(I.W * .55, I.W * 1.08, din)) * smooth(-.6, .1, din) * (.75 + .5 * noise.vnoise(along * .8 + 9, din * .8)), wl = G.waterLevelAt(p.x, p.z);
    if (rand() > dens || h > wl + .22 || h < wl - .8) continue;
    const s = rv(.8, 1.25), dry = rand() < K.dryShare, dryT = dry ? rv(.65, 1) : rv(0, .2), tone = rv(.9, 1.08), rx = rv(-.13, .13), ry = rv(0, 6.28), rz = rv(-.13, .13);
    tufts.push({ x: p.x, y: h - .05, z: p.z, rx, ry, rz, sx: s, sy: rv(K.height[0], K.height[1]) * lerp(1, .75, clamp(din / I.W, 0, 1)), sz: s, dry: dryT, tone });
    if (cattails.length < K.cattails && din > .2 && din < I.W * .85 && rand() < .06) {
      const x = p.x + rv(-.2, .2), z = p.z + rv(-.2, .2), cx = rv(-.08, .08), cy = rv(0, 6.28), cz = rv(-.08, .08), sx = rv(.9, 1.2), sy = rv(1.5, 2.3), sz = rv(.9, 1.2); cattails.push({ x, y: h - .05, z, rx: cx, ry: cy, rz: cz, sx, sy, sz, tone: rv(.92, 1.06) }); }
  }
  return { tufts, cattails };
}
export function markReeds(nav, R) { for (const p of R.tufts) { nav.markBlocked(p.x, p.z, 0); nav.markOccupied(p.x, p.z, .4); } }
