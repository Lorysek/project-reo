// The `lumbercamp` prefab (Dřevorubecký tábor; DESIGN.md §8.0.9): a clearing the woodcutters live and work in, 12–18 units in radius: stacks of
// felled logs, stumps, felled trees with their branches still on, a sawhorse and a chopping block with an axe in it on ground covered with
// chips, a fire with a pot on a tripod, a handcart, and a shelter: a lean-to hut of logs and bark, a hide tent, or both.
// params: size "small" | "medium"; shelter "hut" | "tent" | "both" (each: the seed decides without it). The layout and the anchors: camp.js.
// Pure: no three.js, no CONFIG (K = CONFIG.sites.lumbercamp).
import { smooth } from '../utils/math.js';
import { pickSize, planCamp } from './camp.js';
import { streamOf } from './village.js';

const SHELTER = ['hut', 'tent', 'both'];
export function planLumbercamp(S, K) {
  const P = S.params || {}, size = pickSize(S), Z = K.sizes[size], { rand, rr } = streamOf(S, 'things'), t = rand(), shelter = SHELTER.includes(P.shelter) ? P.shelter : t < .4 ? 'hut' : t < .8 ? 'tent' : 'both', T = K.things;
  const things = [], many = (n, fn) => { for (let i = 0; i < n; i++) things.push(fn(i)); }, back = K.back * Math.PI / 180;
  if (shelter !== 'tent') things.push({ kind: 'hut', ...T.hut, where: [.5, .86], face: 'fire', side: back, spread: 1.3, pad: true, shelter: true, must: true });
  if (shelter !== 'hut') things.push({ kind: 'tent', ...T.tent, where: [.45, .86], face: 'fire', side: back, spread: 1.6, pad: true, shelter: true, must: true });
  many(2, () => ({ kind: 'seat', ...T.seat, near: ['campfire', .6, 1.1], face: 'fire', room: .5, must: false }));
  things.push({ kind: 'block', ...T.block, where: [.3, .6], must: true });
  things.push({ kind: 'sawhorse', ...T.sawhorse, near: ['block', .7, 1.8], face: 'any', must: true });
  many(Z.stacks, i => ({ kind: 'stack', w: rr(...T.stack.w), d: T.stack.d, rows: i ? 2 + (rand() < .5 ? 1 : 0) : 3, where: [.5, .92], face: 'along', must: !i }));
  many(Z.felled, i => ({ kind: 'felled', w: rr(...T.felled.w), d: T.felled.d, where: [.55, 1], face: 'along', out: 1.2, gap: .4, must: !i }));
  many(Z.wood, i => ({ kind: 'wood', ...T.wood, near: ['block', .6, 2], face: 'any', must: !i }));
  things.push({ kind: 'cart', ...T.cart, near: ['stack', .6, 2.4], face: 'along', must: true });
  many(Z.stumps, () => ({ kind: 'stump', r: rr(...T.stump.r), where: [.35, 1.12], out: 3, gap: .35, must: false }));
  const p = planCamp(S, K, { prefab: 'lumbercamp', size, things, work: 'block', plan: { shelter },
    paint(c, x, z, Cl, { items, noise, salt }) {   // chips and sawdust where the wood is worked
      let w = 0; for (const q of items) { const reach = K.chips[q.kind]; if (reach) w = Math.max(w, 1 - smooth(.3, reach, Math.hypot(x - q.x, z - q.z) - (q.r || q.d / 2))); }
      if (w > 0) c.lerp(Cl.woodChip, w * smooth(.3, .62, noise.fbm(x * .7 + salt, z * .7, 2) + w * .22) * .8); } });
  if (P.shelter && !SHELTER.includes(P.shelter)) p.problems.push(`no shelter "${P.shelter}" (${SHELTER.join(', ')}): ${shelter}`);
  return p;
}
export default { id: 'lumbercamp', plan: planLumbercamp };
