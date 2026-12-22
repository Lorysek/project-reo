// Gates and the water (DESIGN.md §8.0.10). A gate never opens onto a river or a lake unless a road comes to it from the far bank: then a bridge
// leads from the gate's floor straight across to firm ground on the other side, stone for a stone wall, timber for a palisade (the
// type of a crossing of the layer set placed there overrides it). A gate that faces the water without such a road moves to the
// nearest land side. Used by the towns and the palisaded villages. Pure: no three.js, no CONFIG.
import { landing, layBridge, riversBetween } from '../worldgen/crossings.js';
import { nearestOnLine } from '../worldgen/geom.js';
import { lerp, smooth } from '../utils/math.js';
import { angDist } from './ring.js';

const KEEP = .22;   // a moved gate keeps this far round the ring (rad) from where the wall meets the water
const DEG = Math.PI / 180, TAU = Math.PI * 2, norm = a => Math.atan2(Math.sin(a), Math.cos(a));

// S: the site (S.roads: { gate, a, far, crossing }); ring: without its gates; KG: CONFIG.sites.riverGate; start: where the deck begins (s from the wall's
// line), outer: the end of a gate's own way out; stone: the wall → { faces(a), dry(a), spanAt(a), spanFor(road) }
export function riverSide(S, ring, KG, { start, outer, stone, half }) {
  const probe = S.probe, near = new Map(), G = { h: probe.h, wl: probe.wl, stop: (x, z) => probe.obstacle(x, z) > 1 };
  // water (or an open waterfront) straight ahead of a gate at a
  const faces = a => { const k = Math.round(a * 1e5); if (near.has(k)) return near.get(k); const F = ring.frame(a); let v = ring.side(a).lake > .3; for (let s = 0; s <= outer + KG.ahead && !v; s += .75) { const p = F.at(s), o = probe.obstacle(p.x, p.z); v = o === 1 || o === 2; } near.set(k, v); return v; };
  const dry = a => { const sd = ring.side(a); if (sd.water + sd.lake > .02 || faces(a)) return false; const q = ring.frame(a).at(outer); return !probe.obstacle(q.x, q.z) && probe.clearance(q.x, q.z, 3) > 2; };
  // the bridge a gate at a would have, or null: river water ahead, firm ground beyond it, not too long
  const spanAt = a => { if (ring.side(a).lake > .02) return null; const F = ring.frame(a), at = s => F.at(s); let w0 = null;
    for (let s = start; s <= outer + KG.ahead; s += .5) { const p = at(s), o = probe.obstacle(p.x, p.z); if (o > 1) return null; if (o === 1) { w0 = s; break; } }
    if (w0 == null) return null; const s1 = landing(at, w0, G, KG.land); if (s1 == null || s1 - start > KG.length) return null;
    let w1 = w0; for (let s = w0; s < s1; s += .25) { const p = at(s); if (probe.h(p.x, p.z) < probe.wl(p.x, p.z)) w1 = s; }
    let b = null; const m = at((w0 + w1) / 2); for (const R of S.water.rivers || []) { const q = nearestOnLine(R.line, m.x, m.z); if (!b || q.d < b.q.d) b = { R, q }; } if (!b) return null;
    // a crossing the layer set has here says what it is
    const own = (S.water.crossings || []).find(c => c.at && c.river && Math.hypot(c.cx - m.x, c.cz - m.z) < KG.override), no = own?.type === 'ford' || (S.water.none || []).some(q => Math.hypot(q.x - m.x, q.z - m.z) < KG.override);
    return no ? null : { a, F, w0: w0 - start, w1: w1 - start, from: at(start), to: at(s1), len: s1 - start, river: b.R, own, skew: 1 - Math.abs(F.nx * -b.q.tz + F.nz * b.q.tx), type: own?.type ?? (stone ? 'stoneBridge' : 'bridge') }; };
  // the best of them near the way a road from the far bank comes; a road over a crossing it names only where that crossing is the gate's own
  const spanFor = r => { if (!r.far) return null; let best = null;
    for (let d = 0; d <= KG.turn; d += 2) for (const s of d ? [1, -1] : [1]) { const q = spanAt(r.a + s * d * DEG); if (!q || (r.crossing && q.own?.id !== r.crossing)) continue; const v = q.len + q.skew * 30 + d * .22; if (!best || v < best.v) best = { ...q, a: norm(r.a + s * d * DEG), v }; }
    return best; };
  return { faces, dry, roomy: a => dry(a) && dry(a + KEEP) && dry(a - KEEP), spanAt, spanFor, half };
}

// The gates of a looser plan (gA: their angles) put right: → { angles, spans: [span | null], notes }. The same angles when no gate faces water.
// room: a moved gate stands where it leaves the widest free arc of land between the gates (for a court that found no place; the gates no road uses move too, the lot of them twice over), else as near as it can to where it was
export function settleGates(S, side, gA, minGap, room = false) {
  const free = A => { let b = 0; for (let k = 0; k < 72; k++) { const c = k / 72 * TAU; if (side.dry(c)) b = Math.max(b, Math.min(...A.map(a => angDist(a, c)))); } return b; };
  const angles = gA.slice(), spans = gA.map(() => null), notes = [], name = i => String.fromCharCode(65 + i), deg = a => Math.round(((a / DEG) % 360 + 360) % 360), wet = gA.map(a => side.faces(a));
  if (!wet.some(Boolean)) return { angles, spans, notes };
  const only = i => S.roads.filter(r => r.gate === i).every(r => r.far);   // no road of its own bank needs this gate
  for (const r of S.roads) { if (!r.far) continue;
    let i = r.gate ?? -1; if (i < 0) for (let k = 0; k < gA.length; k++) if (wet[k] && !spans[k] && only(k) && (i < 0 || angDist(gA[k], r.a) < angDist(gA[i], r.a))) i = k;
    if (i < 0 || i >= gA.length || !wet[i] || spans[i] || !only(i)) continue; const q = side.spanFor(r); if (!q || spans.some(p => p && angDist(p.a, q.a) < minGap * .7)) continue;
    spans[i] = q; angles[i] = q.a; }
  const idle = i => room && S.roads.every(r => r.gate !== i && (r.far || angDist(r.a, gA[i]) > .3)), fixed = i => spans[i] || !(wet[i] || idle(i)), n = gA.length;
  for (let t = 0; t < (room ? 2 * n : n); t++) { const i = t % n; if (spans[i] || (!wet[i] && !idle(i) && !spans.some(p => p && angDist(p.a, angles[i]) < minGap * .7))) continue;
    let best = null; for (let k = 0; k < 360; k++) { const a = k / 360 * TAU; if (!side.roomy(a)) continue; const gap = Math.min(Math.PI, ...angles.filter((_, j) => j !== i && (fixed(j) || j < i || t >= n)).map(b => angDist(a, b))), v = (room ? -4 * free(angles.map((b, j) => j === i ? a : b)) : angDist(a, gA[i])) + Math.max(0, minGap * (room ? .75 : 1) - gap) * 6; if (!best || v < best.v) best = { a, v }; }
    if (!best) continue; angles[i] = norm(best.a); if (t >= n || !room) notes.push(`gate ${name(i)} moved from ${deg(gA[i])}° to ${deg(best.a)}°: ${wet[i] ? 'it faced the water and no road comes to it from the far bank' : idle(i) ? 'to make room for the court' : 'too near the gate on the bridge'}`); }
  return { angles, spans, notes };
}

// A road that names a walled place without a gate goes in and out by the gate nearest its way: one from the far bank over a gate's bridge, any other
// by a gate on land. centre: where it leads; prevP, nextP: its points before and after (null: it starts or ends here, or stays inside)
export function byGates(S, gates, centre, { prevP = null, nextP = null, own = false } = {}) {
  const at = p => { const far = riversBetween(S.water.rivers || [], centre, p).length > 0; let b = null; for (const G of gates) { const v = Math.hypot(G.outer.x - p.x, G.outer.z - p.z) + (far !== !!G.span ? 200 : 0); if (!b || v < b.v) b = { v, G }; } return b?.G; };
  const i = prevP && !own ? at(prevP) : null, o = nextP ? at(nextP) : null;
  return [...(i ? [{ p: i.outer, cross: true }, { p: i.inner }] : []), { p: centre }, ...(o ? [{ p: o.inner, cross: true }, { p: o.outer }] : [])];
}

// the ground under a gate bridge's near end: at the gate's floor from inside the gate to just past the deck's start, never in the water
export function abutment(c) {
  const [a] = c.ends, y = c.yNear - .12, r = 6 + c.deckHalf;
  return { x0: a.x - r, x1: a.x + r, z0: a.z - r, z1: a.z + r, fn(h, x, z, rd, ld, rhw, wl) { if (h >= y || h < wl) return h;
    const u = -(x - a.x) * c.ax - (z - a.z) * c.az, l = Math.abs(-(x - a.x) * c.az + (z - a.z) * c.ax), k = smooth(-5, -3.5, u) * (1 - smooth(1, 2.6, u)) * (1 - smooth(c.deckHalf + .5, c.deckHalf + 2.2, l)); return lerp(h, y, k); } };
}

// a gate's bridge as a crossing of the world: from the gate's floor (y) to the far bank; its road's way in runs straight over it to G.inner
export const gateBridge = (S, G, q, half, y) => layBridge({ id: q.own?.id ?? `${S.id}-gate-${String.fromCharCode(97 + G.i)}`, type: q.type, river: q.river, a: q.from, b: q.to, w0: q.w0, w1: q.w1, deckHalf: half, yNear: y, gate: { site: S.id, i: G.i }, way: [G.inner, G.outer] });
