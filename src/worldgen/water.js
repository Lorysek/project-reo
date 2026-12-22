// Rivers and lakes from vectors.json (ARCHITECTURE-WORLD.md §2.2 pass 2, §2.5): smoothed river lines with a width and depth per
// point and a water level that never rises downstream; lakes as polygons with a level, islands and reed beds; crossings snapped
// to their river. Pure: the guide height (worldgen/elevation.js makeGuide) and the noise come in as arguments.
import { clamp, lerp, smooth } from '../utils/math.js';
import { nearestOnLine, polygon, polygonAt, polygonDist, polygonNearest, smoothLine } from './geom.js';

// P: { riverDrop, waterBase, ford: { widen }, reeds: { length, reach, depth } }; guide(x, z) = the guide height (blurred elevation layer)
export function buildWaterBodies(L, P, noise, guide) {
  const lakes = L.V.lakes.map(l => {
    const poly = polygon(l.poly), lake = { id: l.id, name: l.name, level: l.level, poly, islands: l.islands.map(s => ({ ...s, P: polygon(s.poly) })) };
    lake.edgeDist = (x, z) => polygonDist(poly, x, z);   // + outside the lake, − inside
    lake.reeds = l.reeds.map(r => makeReedBed(lake, r, P.reeds, noise));
    return lake;
  });
  const rivers = L.V.rivers.map(r => ({ id: r.id, name: r.name, cls: r.cls, gorge: r.gorge, line: smoothLine(r.pts, 1.0) }));
  const lakeAt = (x, z, pad = 2) => lakes.find(l => l.edgeDist(x, z) <= pad) || null;
  // levels: from the mouth upstream, level = max(downstream level, valley floor − drop); the mouth takes the level of the lake or
  // river it flows into, or its own valley floor at a map edge. Rivers flowing into another river wait for that one (a few rounds).
  for (const R of rivers) { const n = R.line.length, vf = R.line.map(p => guide(p.x, p.z));
    for (let it = 0; it < 4; it++) { const s = vf.slice(); for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let q = -6; q <= 6; q++) { const k = clamp(i + q, 0, n - 1); a += s[k]; c++; } vf[i] = a / c; } }
    for (let i = n - 2; i >= 0; i--) vf[i] = Math.max(vf[i], vf[i + 1]);   // a valley floor never rises downstream
    R.floor = vf; R.level = null; }
  for (let round = 0; round < 4; round++) for (const R of rivers) {
    if (R.level) continue;
    const m = R.line[R.line.length - 1], lake = lakeAt(m.x, m.z);
    let mouth = lake ? lake.level : null;
    if (mouth === null) { const into = rivers.find(o => o !== R && nearestOnLine(o.line, m.x, m.z).d <= Math.max(2, o.line[0].w / 2 + 1));
      if (into) { if (!into.level) continue; const q = nearestOnLine(into.line, m.x, m.z); mouth = lerp(into.level[q.seg], into.level[q.seg + 1], q.t); } }
    if (mouth === null) mouth = Math.max(P.waterBase, R.floor[R.floor.length - 1] - P.riverDrop);
    const lv = new Array(R.line.length); lv[lv.length - 1] = mouth;
    for (let i = lv.length - 2; i >= 0; i--) lv[i] = Math.max(lv[i + 1], R.floor[i] - P.riverDrop);
    R.level = lv;
  }
  for (const R of rivers) if (!R.level) R.level = R.floor.map(f => Math.max(P.waterBase, f - P.riverDrop));   // a loop of rivers: give up
  // a town on both banks (sites/bothBanks.js) has a stone bridge at its centre: where the vectors name none near it, it gets one
  const STONE = P.stoneBridge || { halfWidth: 1.7, reach: 5 }, list = [...L.V.crossings];
  for (const s of L.V.sites || []) if (s.params?.riverMode === 'bothBanks' && !list.some(c => c.type === 'stoneBridge' && Math.hypot(c.at.x - s.x, c.at.z - s.z) < 45)) list.push({ id: s.id + '-bridge', type: 'stoneBridge', at: { x: s.x, z: s.z } });
  // type "none": the place where no road may cross (none), not a crossing
  const none = list.filter(c => c.type === 'none').map(c => ({ x: c.at.x, z: c.at.z })), crossings = list.filter(c => c.type !== 'none').map(c => snapCrossing(rivers, c, { ...P, stoneBridge: STONE }));
  return { rivers, lakes, crossings, none, lakeAt };
}
// a crossing { id, type, at } snapped to the nearest river: centre on the line, axis across it (ax, az), downstream tangent (tx, tz)
export function snapCrossing(rivers, c, P) {
  let best = null; for (const R of rivers) { const q = nearestOnLine(R.line, c.at.x, c.at.z); if (!best || q.d < best.q.d) best = { R, q }; }
  if (!best) return { ...c, river: null, cx: c.at.x, cz: c.at.z, ax: 1, az: 0, tx: 0, tz: 1, hw: 2, hl: 5.6, level: P.waterBase };
  const { R, q } = best, p = R.line[q.seg], p1 = R.line[q.seg + 1], STONE = P.stoneBridge;
  const hw = lerp(p.w, p1.w, q.t) / 2, ford = (c.type || c.id) === 'ford', stone = c.type === 'stoneBridge';   // hl: half the length of the crossing (bank to bank, with the approaches)
  return { ...c, type: ford ? 'ford' : stone ? 'stoneBridge' : 'bridge', ...(stone ? { deckHalf: STONE.halfWidth } : {}), river: R, cx: q.x, cz: q.z, ax: -q.tz, az: q.tx, tx: q.tx, tz: q.tz, hw, hl: hw + (ford ? P.ford.widen + 3.5 : stone ? STONE.reach : 3.6), depth: lerp(p.d, p1.d, q.t), level: lerp(R.level[q.seg], R.level[q.seg + 1], q.t) };
}

// A reed bed on a lake's shore (generalised from the round lake of the 256 world to any polygon): a shallow shelf `length` long
// along the shore, centred on the shore point nearest the vectors' reed point, reaching 3–5 units into the lake.
// info(x, z) → { m: mask along the shore 0…1, along: arc distance from the centre, din: distance into the lake, W: the shelf's reach }
// pos(along, din) → the world point.
export function makeReedBed(lake, at, R, noise) {
  const P = lake.poly, c = polygonNearest(P, at.x, at.z), s0 = c.s, half = R.length / 2, cx = c.x, cz = c.z, far = half + 14;
  const reach = along => lerp(R.reach[0], R.reach[1], noise.vnoise(along * .3 + 5, 3.1)) * (1 - .35 * smooth(half - 3, half + .5, Math.abs(along)));
  const info = (x, z) => {
    if (Math.abs(x - cx) > far || Math.abs(z - cz) > far) return { m: 0, along: far, din: 0, W: 0 };
    const q = polygonNearest(P, x, z); let along = q.s - s0; const Lp = P.length; if (along > Lp / 2) along -= Lp; if (along < -Lp / 2) along += Lp;
    const din = -polygonDist(P, x, z);
    return { m: 1 - smooth(half - 2.5, half + .5, Math.abs(along)), along, din, W: reach(along) };
  };
  const pos = (along, din) => { const b = polygonAt(P, s0 + along); return { x: b.x + b.nx * din, z: b.z + b.nz * din }; };
  return { info, pos, cx, cz, half, R };
}
