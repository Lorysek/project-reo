// The checks of roads, water and gates (DESIGN.md §8.0.10), on the finished world: after the roads are planned and cut and the walk grid is made. The same
// for the layer set's world and the test ground: tools/bake/parts.js (verify.js) and the test page's 3D view (tools/siteView.js) call them.
// - no road lies on water except on a crossing; no road cell the walk grid would have to swim through;
// - the rivers are not interrupted: along every river its bed is nowhere raised by a road, and stays under the water across its width;
// - every gate with a road can be reached on the walk grid from that road's other end; no gate opens onto the water without a bridge; a gate's
//   bridge lies in line with it, at its floor, wide enough for a cart, and lands on dry ground;
// - a village on both banks: its ford can be waded over its full width, its banks reached from each other over it, on foot and mounted, and only
//   over it; every house can be walked to; no road runs through its buildings, gardens or fields;
// - the road of a small site (accessRoads) stays on its own bank, and its entrance faces that road.
// No three.js, no DOM.
import { crossingEnds, inCrossing, isMajor, riversBetween } from '../src/worldgen/crossings.js';
import { nearestOnLine } from '../src/worldgen/geom.js';

const lerp = (a, b, t) => a + (b - a) * t;
import { rectSegGap } from '../src/sites/place.js';
export const CART = 1.2;   // half the width a cart needs

// W: { Wd, water (WATER), S (SITES), paths (PATHS), report (ROAD_REPORT), small: the ids of the small sites, bed: TH before the roads (Float32Array) or null,
//      grid: { nx, nz, blocked, cellX, cellZ, atX, atZ, mountFree(i, j, clearance) } (worldgen/nav.js createNav), groundY } → { crossings, reached, gates, wetRoad, flags: [text] }
export function checkRoads({ Wd, water, S, paths, report, small = [], bed = null, grid, groundY, mount = 1.5 }) {   // mount: the clearance of the largest mount (data/mounts.csv)
  const out = { fords: 0, roads: new Set(paths.map(p => p.road)).size, crossings: water.crossings.filter(c => c.river).length, gates: 0, reached: 0, wetRoad: 0, dammed: 0, flags: [] }, flag = t => { if (out.flags.length < 14) out.flags.push('road: ' + t); };
  const at = p => `${p.x.toFixed(0)}, ${p.z.toFixed(0)}`, H = Wd.heightAt, wlOf = Wd.waterBodyLevelAt, cross = water.crossings.filter(c => c.river), on = (x, z, pad) => cross.some(c => inCrossing(c, x, z, pad));
  for (const p of report?.problems || []) flag(p);
  // the roads and the water
  const wetSeen = new Set(); for (const P of paths) for (let i = 0; i + 1 < P.pts.length; i++) { const a = P.pts[i], b = P.pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / .5));
    for (let k = 0; k <= n; k++) { const x = lerp(a.x, b.x, k / n), z = lerp(a.z, b.z, k / n); if (H(x, z) >= wlOf(x, z) - .02 || on(x, z, .4) || S.deckAt?.(x, z) != null) continue; out.wetRoad++; if (!wetSeen.has(P.road)) { wetSeen.add(P.road); flag(`road ${P.road} lies on water at ${at({ x, z })} without a crossing`); } } }
  for (const P of paths) for (const R of water.rivers) for (let i = 0; i + 1 < P.pts.length; i++) { const b = riversBetween([R], P.pts[i], P.pts[i + 1])[0]; if (b && !on(b.x, b.z, .5)) flag(`road ${P.road} crosses river ${R.id} at ${at(b)} without a crossing`); }
  // the rivers: the bed against its height before the roads, and water over the whole middle of the channel (a brook under 4 wide is only a few
  // hundredths deep once the shore pass has smoothed its banks: there it only has to be wet)
  if (bed) for (let k = 0; k < Wd.TH.length; k++) { if (Wd.TH[k] <= bed[k] + .02 || bed[k] >= Wd.WLV[k] - .05) continue; const x = Wd.vx(k % Wd.VNX), z = Wd.vz(Math.floor(k / Wd.VNX)); if (cross.some(c => c.type === 'ford' && inCrossing(c, x, z, 3))) continue; if (!out.dammed++) flag(`the ground under the water is raised by ${(Wd.TH[k] - bed[k]).toFixed(2)} at ${at({ x, z })}`); }
  const inside = (x, z) => x > Wd.ox + 1 && z > Wd.oz + 1 && x < Wd.ox + Wd.sx - 1 && z < Wd.oz + Wd.sz - 1;
  for (const R of water.rivers) { let bad = null; for (let i = 0; i + 1 < R.line.length && !bad; i++) { const a = R.line[i], b = R.line[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      for (const s of [-.5, -.25, 0, .25, .5]) { const x = a.x + nx * s * a.w / 2, z = a.z + nz * s * a.w / 2; if (inside(x, z) && H(x, z) > wlOf(x, z) - (a.w < 4 ? .01 : .1)) { bad = { x, z }; break; } } }
    if (bad) { out.dammed++; flag(`river ${R.id} is interrupted at ${at(bad)}`); } }
  // walking
  const { nx: GN, nz: GM, blocked, cellX, cellZ, atX, atZ } = grid, idx = p => cellZ(p.z) * GN + cellX(p.x);
  const free = (p, r = 2) => { const i = cellX(p.x), j = cellZ(p.z); let b = -1, bd = 1e9; for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= GN || c >= GM || blocked[c * GN + a]) continue; const d = di * di + dj * dj; if (d < bd) { bd = d; b = c * GN + a; } } return b; };
  // the connected parts of the free cells, numbered once; reach(a, b): can cell b be walked to from cell a
  const part = new Int32Array(GN * GM); { let n = 0; const q = []; for (let s = 0; s < part.length; s++) { if (part[s] || blocked[s]) continue; part[s] = ++n; q.push(s); while (q.length) { const k = q.pop(), i = k % GN; for (const [d, ok] of [[1, i < GN - 1], [-1, i > 0], [GN, true], [-GN, true]]) { const m = k + d; if (ok && m >= 0 && m < part.length && !part[m] && !blocked[m]) { part[m] = n; q.push(m); } } } } }
  const reach = (a, b) => a >= 0 && b >= 0 && part[a] === part[b];
  const byRoad = new Map(); for (const P of paths) { if (!byRoad.has(P.road)) byRoad.set(P.road, []); byRoad.get(P.road).push(P); }
  for (const P of S.sites) { const letter = i => String.fromCharCode(65 + i), Ks = P.K?.ring;
    for (const G of (P.camp ? [] : P.gates) || []) { if (!G.outer) continue; const mine = [...byRoad].filter(([, L]) => L.some(p => p.pts.some(q => Math.hypot(q.x - G.outer.x, q.z - G.outer.z) < .3))), name = `${P.id} gate ${letter(G.i ?? P.gates.indexOf(G))}`;
      const br = cross.find(c => c.gate?.site === P.id && c.gate.i === G.i);
      if (br) checkBridge(br, G, name); else { const L = Ks.lip ?? Ks.outerReach; for (let s = L; s <= L + 5; s += .5) { const p = G.at(s); if (water.rivers.some(R => { const q = nearestOnLine(R.line, p.x, p.z); return q.d < R.line[q.seg].w / 2; }) || water.lakes.some(l => l.edgeDist(p.x, p.z) < 0)) { flag(`${name} opens onto the water without a bridge`); break; } } }
      if (!mine.length) continue; out.gates++;
      const [id, L] = mine[0], a = L[0].pts[0], z = L.at(-1).pts.at(-1), far = Math.hypot(a.x - P.x, a.z - P.z) > Math.hypot(z.x - P.x, z.z - P.z) ? a : z, from = free(far, 3), k = free(G.inner, 2), m = free(G.outer, 2);
      if (!reach(from, k)) flag(`${name} cannot be reached on foot by its road ${id}`); else if (!reach(from, m)) flag(`${name}: its road ${id} does not reach its outer end`); else out.reached++; } }
  function checkBridge(c, G, name) { const [a, b] = c.ends, l = Math.hypot(b.x - a.x, b.z - a.z), dot = ((b.x - a.x) * G.dx + (b.z - a.z) * G.dz) / l, side = Math.abs((a.x - G.P.x) * -G.dz + (a.z - G.P.z) * G.dx); if (dot < .999 || side > .1) flag(`${name}: its bridge is not in line with it`);
    if (c.deckHalf < CART) flag(`${name}: its bridge is too narrow for a cart`); if (H(b.x, b.z) < wlOf(b.x, b.z) + .4) flag(`${name}: its bridge does not land on dry ground`);
    const floor = H((G.tower || G.crest).x, (G.tower || G.crest).z), y = groundY(a.x - c.ax * .3, a.z - c.az * .3); if (Math.abs(y - floor) > .45) flag(`${name}: its bridge starts ${(y - floor).toFixed(2)} from the gate's floor`);
    let prev = null; for (let s = -l / 2 - 1.5; s <= l / 2 + 1.5; s += .5) { const q = groundY(c.cx - c.ax * s, c.cz - c.az * s); if (prev != null && Math.abs(q - prev) > .62) { flag(`${name}: a step of ${Math.abs(q - prev).toFixed(2)} on the way over its bridge`); break; } prev = q; } }
  // the small sites
  for (const id of small) { const P = S.byId[id]; if (!P?.anchors) continue; const L = paths.filter(p => p.access === id); if (!L.length) continue; const E = P.anchors.entrance;
    for (const p of L) for (const q of p.pts) { const b = riversBetween(water.rivers, { x: P.x, z: P.z }, q).filter(r => isMajor(r.river, r.ib)); if (b.length) { flag(`${id}: its road leaves its own bank at ${at(q)}`); break; } }
    const first = L.find(p => p.pts.length > 2) || L[0], rE = Math.hypot(E.x - P.x, E.z - P.z), n = first.pts.find(q => Math.hypot(q.x - P.x, q.z - P.z) > rE + 4) || first.pts.at(-1), out_ = Math.atan2(E.z - P.z, E.x - P.x), go = Math.atan2(n.z - E.z, n.x - E.x), turn = Math.abs(Math.atan2(Math.sin(go - out_), Math.cos(go - out_))) * 180 / Math.PI;
    if (turn > 100) flag(`${id}: its road leaves ${turn.toFixed(0)}° away from the way its entrance faces`);
    const far = L.at(-1).pts.at(-1); if (!reach(free(far, 3), free(E, 2))) flag(`${id}: its entrance cannot be reached on foot by its road`); else out.reached++; out.gates++; }
  // the villages on both banks
  for (const P of S.sites) { if (P.prefab !== 'village' || !P.banks) continue; const K = P.banks, F = K.ford, name = P.id, R = P.ring.reach + 4, near = k => Math.hypot(atX(k % GN) - P.x, atZ(Math.floor(k / GN)) - P.z) < R;
    const inFord = k => inCrossing(F, atX(k % GN), atZ(Math.floor(k / GN)), .6), walk = k => !blocked[k], ride = k => !blocked[k] && grid.mountFree(k % GN, Math.floor(k / GN), mount);
    const from = (p, ok) => { for (let r = 0; r <= 4; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const k = (cellZ(p.z) + dj) * GN + cellX(p.x) + di; if (ok(k)) return k; } return -1; };
    const spread = (k0, ok) => { const seen = new Uint8Array(GN * GM); if (k0 < 0) return seen; const q = [k0]; seen[k0] = 1; while (q.length) { const k = q.pop(); for (const d of [1, -1, GN, -GN]) { const m = k + d; if (m >= 0 && m < GN * GM && !seen[m] && ok(m) && near(m)) { seen[m] = 1; q.push(m); } } } return seen; };
    let fine = true; for (const [how, ok] of [['on foot', walk], ['mounted', ride]]) { const seen = spread(from(K.hub[1], ok), ok), b = from(K.hub[-1], ok); if (b < 0 || !seen[b]) { fine = false; flag(`${name}: its banks are not joined by the ford ${how}`); }
      const dry = spread(from(K.hub[1], ok), k => ok(k) && !inFord(k)); if (b >= 0 && dry[b]) flag(`${name}: its banks are joined ${how} beside the ford`);
      if (how === 'on foot') for (const h of P.houses) { const p = { x: h.x + Math.sin(h.ry) * (h.d / 2 + 1.1), z: h.z + Math.cos(h.ry) * (h.d / 2 + 1.1) }; if (![0, 1, 2, 3].some(r => { const k = from(p, m => seen[m]); return k >= 0; })) { flag(`${name}: the ${h.type} house at ${at(h)} cannot be reached`); break; } } }
    // the full width of its shallows: in every row along the flow half the way at least is free (the big stones stand in it), and no step on it
    for (let u = -F.hl; u <= F.hl; u += .5) { let free_ = 0, all = 0; for (let v = -3.5; v <= 3.5; v += .5) { const x = F.cx + F.ax * u + F.tx * v, z = F.cz + F.az * u + F.tz * v; all++; if (!blocked[idx({ x, z })]) free_++; } if (free_ < all / 2) { fine = false; flag(`${name}: the ford is blocked ${u.toFixed(0)} from its middle`); break; } }
    { const y = u => groundY(F.cx + F.ax * u, F.cz + F.az * u); for (let u = -F.hl; u < F.hl; u += 1) if (Math.abs(y(u + 1) - y(u)) > .5) { fine = false; flag(`${name}: the ford's bank is too steep, ${u.toFixed(0)} from its middle`); break; } }
    if (fine) out.fords++;
    const T = [...P.houses.map(q => [`${q.type} house`, q]), ...P.gardens.map(q => ['garden', q]), ...P.fields.map(q => ['field', q]), ...(P.court ? P.court.rects.map(q => ['court', q]) : []), ...P.logStacks.map(q => ['log stack', q]), ...P.landmarks.map(q => ['landmark', q])];
    const hit = new Set(); for (const Q of paths) for (let i = 0; i + 1 < Q.pts.length; i++) { const a = Q.pts[i], b = Q.pts[i + 1]; if (Math.min(Math.hypot(a.x - P.x, a.z - P.z), Math.hypot(b.x - P.x, b.z - P.z)) > P.reach + 20) continue;
      for (const [k, q] of T) if (!hit.has(q) && rectSegGap(q, a, b) < .9) { hit.add(q); if (hit.size < 3) flag(`road ${Q.road} runs over the ${k} at ${at(q)} of ${name}`); } }
    const used = paths.filter(q => q.cross && q.crossing === F.id).length; if (S.sites.length && paths.length && !used) flag(`${name}: no road leads over its ford`);
    for (const c of cross) if (c !== F && c.id !== F.id && !c.gate && Math.hypot(c.cx - P.x, c.cz - P.z) < P.R + 4) flag(`${name}: one more crossing inside it (${c.id}, a ${c.type})`); }
  // every crossing a road uses can be walked over
  for (const c of cross) { if (!paths.some(p => p.crossing === c.id)) continue; const [a, b] = crossingEnds(c); if (!reach(free(a, 2), free(b, 2))) flag(`crossing ${c.id} cannot be walked over`); }
  return out;
}
