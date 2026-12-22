// The stepping stones and boulders of a ford, pure: drawn from the crossing's stream ['site', id] on the finished ground, before anything else the
// ford's builder (crossings/ford.js) draws. The big ones become obstacles in the walk grid (worldgen/nav.js markFordStones); small and sunken ones are waded over.
// F: a ford (worldgen/crossings.js makeCrossing); A: CONFIG.layout.ford; G: { heightAt, waterLevelAt }; draws: { rand, rr, pick }
// → [{ x, z, u (across the river), t (along the flow), r, top, chain? }]
import { clamp } from '../utils/math.js';

export function fordStones(F, A, G, { rand, rr, pick }) {
  const { heightAt, waterLevelAt } = G; let u0 = null, u1 = null;
  for (let u = -F.hl; u <= F.hl; u += .1) { const x = F.cx + F.ax * u, z = F.cz + F.az * u; if (heightAt(x, z) < waterLevelAt(x, z) - .02) { if (u0 === null) u0 = u; u1 = u; } }
  const P = (u, t) => ({ x: F.cx + F.ax * u + F.tx * t, z: F.cz + F.az * u + F.tz * t });   // u = across the river, t = along the flow
  const stones = [], fits = (x, z, r) => stones.every(s => Math.hypot(s.x - x, s.z - z) > s.r + r + .06), underwater = s => s.top < waterLevelAt(s.x, s.z);
  // 1) a loose zig-zag line of stones across (purely decorative now: the hero wades)
  for (let u = u0 + .35, t = rr(-1.2, 1.2), side = rand() < .5 ? 1 : -1; u < u1 - .15;) {
    const p = P(u, t); stones.push({ ...p, u, t, r: rr(.32, .47), top: waterLevelAt(p.x, p.z) + rr(.12, .34), chain: true });
    const step = rr(1.0, 1.45), ang = side * rr(.35, .9); side = -side;
    u += step * Math.cos(ang); t = clamp(t + step * Math.sin(ang), -A.zone, A.zone); }
  { const l = stones[stones.length - 1]; if (l && u1 + .3 - l.u > 1.4) { const u = u1 - .3, t = clamp(l.t + rr(-.4, .4), -A.zone, A.zone); const p = P(u, t); stones.push({ ...p, u, t, r: rr(.32, .45), top: waterLevelAt(p.x, p.z) + rr(.12, .3), chain: true }); } }   // close the last gap to the far bank
  // 2) natural scatter around it: clusters, loners, big and small, a few just under the surface
  const total = A.stones[0] + Math.floor(rand() * (A.stones[1] - A.stones[0] + 1));
  for (let tries = 0; stones.length < total && tries < 800; tries++) {
    const cl = rand() < .45 && stones.length ? pick(stones) : null, r = rand() < .25 ? rr(.6, .95) : rr(.2, .5);
    const u = cl ? cl.u + rr(-1.4, 1.4) : rr(u0 - .2, u1 + .2), t = cl ? cl.t + rr(-1.4, 1.4) : rr(-A.zone, A.zone), p = P(u, t);
    const wl = waterLevelAt(p.x, p.z);
    if (Math.abs(t) > A.zone + .5 || heightAt(p.x, p.z) > wl - .05 || !fits(p.x, p.z, r)) continue;
    const sub = stones.filter(underwater).length < A.submerged && rand() < .4;
    stones.push({ ...p, u, t, r, top: sub ? wl - rr(.04, .12) : wl + rr(.05, .42) * (r > .6 ? 1.25 : 1) }); }
  return stones;
}
