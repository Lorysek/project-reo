// Landmark slots (params.landmarks, DESIGN.md §8.0.5): named places for unique structures (a stone tower today; a keep, a temple,
// a harbour, a mill later) that a village or town plan reserves before its houses, each by its position rule, and that the kind's
// own module in sites/landmarks/ builds. The plan only reserves the footprint (w × d, kept `gap` from the rest); what stands on
// it is the builder's.
//   params.landmarks: [{ kind: 'stoneTower', name: 'Hláska', at: 'hilltop' | 'riverbank' | 'centre' | 'gate', gate: 'a' }]
//   (at: the kind's default rule, K.landmarks[kind].at; gate: which gate, 'a' … or its index, for at 'gate')
// Rules: hilltop – the highest natural ground inside; riverbank – inside, as near the river side of the ring as it fits (a lake's
// side without a river; neither: the centre); centre – beside the green / the market; gate – just inside the gate, beside its lane
// (an open village: its first road's end). When the rule finds no free place, the next try is another gate (rule gate), then beside
// the centre, then anywhere inside (the plan notes the rule that placed it); only when nothing is free does the ring grow (as for a
// house that does not fit).
// Pure: no three.js, no CONFIG.
import { facingTo } from './place.js';

const TAU = Math.PI * 2, RULES = ['hilltop', 'riverbank', 'centre', 'gate'];

// params.landmarks → the wanted slots with their sizes; KL: CONFIG.sites.landmarks
export function wantLandmarks(list, KL = {}) {
  const want = [], problems = [];
  for (const [i, L] of (Array.isArray(list) ? list : list ? [list] : []).entries()) {
    const kind = typeof L === 'string' ? L : L?.kind, Kk = KL[kind];
    if (!Kk) { problems.push(`landmark ${i + 1}: no kind "${kind}" (${Object.keys(KL).join(', ')})`); continue; }
    const at = RULES.includes(L.at) ? L.at : Kk.at, gate = typeof L.gate === 'string' ? L.gate.charCodeAt(0) - 97 : (L.gate ?? 0);
    if (L.at && !RULES.includes(L.at)) problems.push(`landmark "${L.name || kind}": no position rule "${L.at}" (${RULES.join(', ')}): ${at}`);
    want.push({ i, kind, name: L.name || kind, at, gate, w: L.w ?? Kk.w, d: L.d ?? Kk.d, h: L.h ?? Kk.h, gap: Kk.gap ?? 1.5 });
  }
  return { want, problems };
}

// one slot's place. ctx: { cx, cz, ring, Rin(a) (how far out a building may reach at angle a), centre: { x, z, r } (the green /
// the market), ways: [{ a, dx, dz, at(s) }] (the gates, or an open village's road ends; dx, dz outward), lane (a building's least
// distance from a lane's axis), probe, rand, fits(rect) } → { ...L, x, z, ry, rule } | null (rule: the one that placed it)
export function placeLandmark(L, ctx) {
  const { cx, cz, ring, Rin, centre, ways, probe, rand, fits } = ctx, half = Math.max(L.w, L.d) / 2, a0 = rand() * TAU;
  const rect = (p, ry) => ({ x: p.x, z: p.z, w: L.w, d: L.d, ry });
  const polar = (a, r) => ({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  const tryList = (list, rule) => { for (const q of list) if (fits(q)) return { ...L, x: q.x, z: q.z, ry: q.ry, rule }; return null; };
  const around = () => { const out = [];   // inside the ring, by angle and share of the radius
    for (let i = 0; i < 48; i++) for (const f of [.2, .35, .5, .65, .8]) { const a = a0 + i / 48 * TAU, r = Math.max(0, Rin(a) - half) * f, p = polar(a, r); out.push(rect(p, facingTo(p, centre))); }
    return out; };
  const centreRule = () => { const out = [];
    for (const k of [0, 1.5, 3, 4.5, 6, 8]) for (let i = 0; i < 24; i++) { const a = a0 + i / 24 * TAU, p = { x: centre.x + Math.cos(a) * (centre.r + half + L.gap + k), z: centre.z + Math.sin(a) * (centre.r + half + L.gap + k) };
      out.push(rect(p, facingTo(p, centre))); }
    return tryList(out, 'centre'); };
  const gateRule = (G, rule) => { const out = [], sx = -G.dz, sz = G.dx;
    for (let t = 2; t <= 20; t += 1.5) for (const side of [1, -1]) {
      const b = G.at(-t - L.d / 2), off = ctx.lane + L.w / 2 + .5, p = { x: b.x + sx * side * off, z: b.z + sz * side * off };
      out.push(rect(p, Math.atan2(-sx * side, -sz * side))); }   // its door toward the lane
    return tryList(out, rule); };
  let got = null;
  if (L.at === 'hilltop') got = tryList(around().map(q => ({ q, h: probe.h(q.x, q.z) })).sort((p, q) => q.h - p.h).map(o => o.q), 'hilltop');
  else if (L.at === 'riverbank') {
    for (const key of ['water', 'lake']) {
      const as = []; for (let i = 0; i < 72; i++) { const a = a0 + i / 72 * TAU; if (ring.side(a)[key] > .5) as.push(a); }
      if (!as.length) continue;
      const out = []; for (let k = 0; k < 10; k++) for (const a of as) { const r = Rin(a) - half - k * 1.5; if (r < centre.r + half) continue; const p = polar(a, r); out.push(rect(p, facingTo(p, centre))); }
      got = tryList(out, key === 'water' ? 'riverbank' : 'riverbank (lake)'); break;
    } }
  else if (L.at === 'gate' && ways.length) {
    const first = ways[L.gate] ? L.gate : 0; got = gateRule(ways[first], 'gate');
    for (let i = 0; !got && i < ways.length; i++) if (i !== first) got = gateRule(ways[i], `gate ${String.fromCharCode(97 + i)}`);
  }
  if (!got) got = centreRule() || tryList(around(), 'inside');
  return got;
}
