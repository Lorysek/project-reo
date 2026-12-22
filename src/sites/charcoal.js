// The `charcoal` prefab (Milířiště; DESIGN.md §8.0.9): the charcoal burners' camp, a clearing 12–16 units in radius: 3–5 kilns (milíře: mounds of stacked
// wood under earth and turf), of which one is being built (the upright wood round its central pole still bare), one is opened (a black
// heap of charcoal) and the rest burn, smoking from their vents; a small hut of logs or turf, a fire, piles of split wood, baskets and
// sacks of charcoal, rakes and shovels, the ground black round the kilns.
// params: size "small" | "medium"; kilns 3 … 5 (each: the seed decides without it). The layout and the anchors: camp.js.
// Pure: no three.js, no CONFIG (K = CONFIG.sites.charcoal).
import { smooth } from '../utils/math.js';
import { clampInt, pickSize, planCamp } from './camp.js';
import { streamOf } from './village.js';

export function planCharcoal(S, K) {
  const P = S.params || {}, size = pickSize(S), Z = K.sizes[size], { rand, rr, int } = streamOf(S, 'things'), n0 = int(...Z.kilns), n = clampInt(P.kilns ?? n0, ...K.kilns), hut = rand() < .5 ? 'log' : 'turf', T = K.things;
  const things = [], many = (k, fn) => { for (let i = 0; i < k; i++) things.push(fn(i)); }, back = K.back * Math.PI / 180;
  things.push({ kind: 'hut', ...T.hut, hut, where: [.55, .88], face: 'fire', side: back, spread: 1.2, pad: true, shelter: true, must: true });
  things.push({ kind: 'seat', ...T.seat, near: ['campfire', .6, 1.1], face: 'fire', room: .5, must: false });
  many(n, i => ({ kind: 'kiln', state: i === n - 1 ? 'opened' : i === n - 2 ? 'built' : 'burning', r: rr(...T.kiln.r) * (i === n - 2 ? .92 : 1), where: [.42, .82], side: back + Math.PI, spread: 2.3, gap: K.kilnGap, pad: true, must: true }));
  things.push({ kind: 'sacks', ...T.sacks, near: ['kiln', .4, 1.6], face: 'any', must: true });
  many(Z.wood, i => ({ kind: 'wood', ...T.wood, near: ['kiln', .5, 1.8], face: 'along', must: !i }));
  things.push({ kind: 'tools', ...T.tools, near: ['kiln', .4, 1.6], face: 'any', must: true });
  things.push({ kind: 'barrel', ...T.barrel, near: ['hut', .1, .8], must: false });
  many(Z.stumps, () => ({ kind: 'stump', r: rr(...T.stump.r), where: [.6, 1.12], out: 3, gap: .35, must: false }));
  const p = planCamp(S, K, { prefab: 'charcoal', size, things, work: 'kiln', plan: { kilns: n },
    paint(c, x, z, Cl, { items, noise, salt }) {   // coal dust: black round every kiln, thinner where it was trodden about
      let w = 0; for (const q of items) { const reach = q.kind === 'kiln' ? K.soot : q.kind === 'sacks' ? K.soot * .5 : 0; if (reach) w = Math.max(w, 1 - smooth(.2, reach, (q.r ? Math.hypot(x - q.x, z - q.z) - q.r : Math.hypot(x - q.x, z - q.z) - q.w / 2) + (noise.fbm(x * .5 + salt, z * .5, 2) - .5) * 2.4)); }
      if (w > 0) c.lerp(Cl.charGround, Math.min(.92, w)); } });
  if (P.kilns != null && P.kilns !== n) p.problems.push(`kilns ${P.kilns}: ${K.kilns[0]} … ${K.kilns[1]}, planned ${n}`);
  return p;
}
export default { id: 'charcoal', plan: planCharcoal };
