// The sites of a world (ARCHITECTURE-WORLD.md §9): every vectors.json site is an instance of a prefab. planSites() plans them all
// (deterministic: each site draws from its own streams, seedOf(worldSeed, 'site', id, pass)) on the terrain probe, and combines
// their hooks into the ones the generation passes take: the terrain stamps and pads, the ground paint and the earthworks, the
// site water, the forest clearings and the placement rules, the road anchors and road rules, the walk rules, the map shapes.
// Pure: no three.js, no CONFIG (K = CONFIG.sites with K.rocktown); the game (world/sites.js) and the baker run the same code.
import { mulberry32, seedOf } from '../worldgen/rng.js';
import { resolveBuildingSet, resolveStyle } from './style.js';
import village from './village.js';
import town from './town.js';
import rocktown from './rocktown.js';
import lumbercamp from './lumbercamp.js';
import charcoal from './charcoal.js';
import { abutment } from './riverGates.js';
import { isMajor, riversBetween } from '../worldgen/crossings.js';
import { nearestOnLine } from '../worldgen/geom.js';

export const PREFABS = { village, town, rocktown, lumbercamp, charcoal };
export const SETTLEMENT_PREFABS = ['village', 'town'];
export const SMALL_PREFABS = ['lumbercamp', 'charcoal'];   // a site with nothing but an access road (accessRoads)
const SMALL_SET = new Set(SMALL_PREFABS), ownToken = (t, id) => typeof t === 'string' && (t === id || t.startsWith(id + '/'));
// where a road's token lies, roughly: a point, a crossing, a site
const placeOf = (L, water) => t => { if (typeof t !== 'string') return t || null; if (t.startsWith('crossing:')) { const c = water.crossings.find(q => q.id === t.slice(9)); return c ? { x: c.cx, z: c.cz } : null; }
  const s = L.site(t.split('/')[0]); return s ? { x: s.x, z: s.z } : null; };
// The roads as they are planned: the access road of a small site (a road that ends at it) comes last, from the site outward, and stays on the
// site's own bank: it never crosses a major river; where the way drawn would, or cannot be reached, it joins the nearest road or
// settlement of its bank (worldgen/roads.js) → [{ id, via, access?: the site's id }]
export function accessRoads(L) {
  const all = [...L.V.mainRoads, ...L.V.roads], at = t => L.V.sites.find(s => SMALL_SET.has(s.prefab) && ownToken(t, s.id)), own = [], rest = [];
  for (const r of all) { const a = at(r.via[0]), b = at(r.via.at(-1)); if (a || b) own.push({ ...r, via: a ? r.via : r.via.slice().reverse(), access: (a || b).id }); else rest.push(r); }
  return [...rest, ...own];
}
// which way a small site's access road leaves it: to the next point drawn, or, that being across a major river, to the nearest road or
// settlement on its own bank; without any: away from the river. → [{ a, road, own }] ([]: no road drawn)
function accessWay(L, water, site) {
  const r = accessRoads(L).find(q => q.access === site.id); if (!r) return []; const where = placeOf(L, water), rivers = water.rivers || [], dir = p => Math.atan2(p.z - site.z, p.x - site.x), across = p => riversBetween(rivers, site, p, true).length > 0;
  // round a lake that lies between: past its nearer side
  const round = p => { const a = dir(p), d = Math.hypot(p.x - site.x, p.z - site.z), free = b => { for (let s = 4; s < d; s += 3) if ((water.lakes || []).some(l => l.edgeDist(site.x + Math.cos(b) * s, site.z + Math.sin(b) * s) < 2)) return false; return true; }; for (let o = 0; o < 2; o += .06) for (const s of [1, -1]) if (free(a + s * o)) return a + s * o; return a; };
  const next = r.via.find(t => !ownToken(t, site.id)), p = next && where(next); if (p && !(typeof next === 'string' && next.startsWith('crossing:')) && !across(p)) return [{ a: round(p), road: r.id }];
  let best = null; const take = q => { const d = Math.hypot(q.x - site.x, q.z - site.z); if ((!best || d < best.d) && d > 1 && !across(q)) best = { d, q }; };
  for (const s of L.V.sites) if (s !== site && SETTLEMENT_PREFABS.includes(s.prefab)) take(s);
  for (const o of [...L.V.mainRoads, ...L.V.roads]) { if (o.id === r.id) continue; const pts = o.via.map(where).filter(Boolean); for (let i = 0; i + 1 < pts.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z) / 4)); for (let k = 0; k <= n; k++) take({ x: pts[i].x + (pts[i + 1].x - pts[i].x) * k / n, z: pts[i].z + (pts[i + 1].z - pts[i].z) * k / n }); } }
  if (best) return [{ a: dir(best.q), road: r.id }];
  let R = null; for (const q of rivers) { const n = nearestOnLine(q.line, site.x, site.z); if (isMajor(q, n.seg) && (!R || n.d < R.d)) R = n; }
  return [{ a: R ? Math.atan2(site.z - R.z, site.x - R.x) : dir(p || { x: site.x + 1, z: site.z }), road: r.id }];
}

// The directions of the roads that reach a site, the gate a road names first: [{ gate: index | null, a }] (main roads first)
export function roadsAt(L, water, site) {
  const id = site.id, out = [], own = t => ownToken(t, id);
  const where = placeOf(L, water);
  for (const r of [...L.V.mainRoads, ...L.V.roads]) {
    const v = r.via;
    for (let i = 0; i < v.length; i++) { if (!own(v[i]) || (i > 0 && own(v[i - 1]) && own(v[i + 1]))) continue;
      for (const dir of [-1, 1]) { const j = i + dir; if (j < 0 || j >= v.length || own(v[j])) continue;
        // the gate this way out names: the token itself or its neighbours of the same site
        let gate = null; for (let q = i; q >= 0 && q < v.length && own(v[q]); q -= dir) { const m = /\/gate-([a-h])$/.exec(v[q]); if (m) { gate = m[1].charCodeAt(0) - 97; break; } }
        const p = where(v[j]); if (!p) continue;
        // far: it comes from the other bank of a river; crossing: over the crossing it names next
        const crossing = typeof v[j] === 'string' && v[j].startsWith('crossing:') ? v[j].slice(9) : null; out.push({ gate, a: Math.atan2(p.z - site.z, p.x - site.x), road: r.id, crossing, far: !!crossing || riversBetween(water.rivers || [], site, p).length > 0, p: { x: p.x, z: p.z } }); } }
  }
  return out;
}

// L: the layer set; probe: sites/probe.js; noise: { hash2, vnoise, fbm }; seed: the world seed; K: CONFIG.sites with rocktown (the
// prefabs' constants and the shared styles, roofs, buildingSets, landmarks, pads);
// water: worldgen/water.js; reserve: { siteId: [{ x, z, r }] } points the data puts there (fire pit, NPCs) to keep clear
export function planSites({ L, probe, noise, seed, K, water, reserve = {} }) {
  const sites = [], problems = [], notes = [];
  for (const s of L.V.sites) {
    const pf = PREFABS[s.prefab]; if (!pf) { problems.push(`site "${s.id}": no prefab "${s.prefab}"`); continue; }
    // its look (params.style) and building set (params.buildingSet), resolved from the presets (sites/style.js)
    const st = resolveStyle(s.params?.style, K), bs = resolveBuildingSet(s.params?.buildingSet, K.buildingSets);
    for (const m of [...st.problems, ...bs.problems]) problems.push(`site "${s.id}" (${s.prefab}): ${m}`);
    const S = { id: s.id, name: s.name || s.id, x: s.x, z: s.z, rot: (s.rot || 0) * Math.PI / 180, params: s.params || {}, look: st.look, buildingSet: bs.set, landmarkK: K.landmarks || {},
      probe, noise, rng: pass => mulberry32(seedOf(seed, 'site', s.id, pass)), salt: seedOf(seed, 'site', s.id, 'salt') % 1000 / 10,
      water, riverGateK: K.riverGate, roads: SMALL_SET.has(s.prefab) ? accessWay(L, water, s) : roadsAt(L, water, s), reserve: reserve[s.id] || [], others: sites.map(q => ({ x: q.x, z: q.z, r: (q.R || 0) + 12 })), padK: K.pads };
    const P = pf.plan(S, K[s.prefab]);
    for (const m of P.problems || []) problems.push(`site "${s.id}" (${s.prefab}): ${m}`);
    for (const m of P.notes || []) notes.push(`site "${s.id}" (${s.prefab}): ${m}`);
    sites.push(P);
  }
  return combine(sites, problems, notes, placeOf(L, water));   // (a town's streets lead a road out by the gate that faces its next point)
}

const box = (P, pad = 0) => { const r = (P.reach || P.R || 0) + pad; return { x0: P.x - r, x1: P.x + r, z0: P.z - r, z1: P.z + r }; };
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

// the hooks of all sites in one object; each hook asks only the sites whose box holds the point
export function combine(sites, problems = [], notes = [], where = () => null) {
  const B = sites.map(P => box(P, 2)), byId = Object.fromEntries(sites.map(P => [P.id, P]));
  const any = (name, x, z) => { for (let i = 0; i < sites.length; i++) { const f = sites[i][name]; if (f && inBox(B[i], x, z) && f(x, z)) return true; } return false; };
  return {
    sites, problems, notes, byId,
    crossings: sites.flatMap(P => P.crossings || []),   // the river gates' bridges: the caller puts them among the world's (worldgen/crossings.js addCrossings)
    settlements: sites.filter(P => SETTLEMENT_PREFABS.includes(P.prefab)),
    // terrain: [{ ...box, fn(h, x, z, riverDist, lakeDist, riverHalfWidth) }] for worldgen/elevation.js applyStamps
    stamps: [...sites.filter(P => P.stamp).map(P => ({ ...box(P), fn: P.stamp, level: P.level })), ...sites.flatMap(P => (P.crossings || []).map(abutment))],
    pads: sites.flatMap(P => P.pads || []), ramps: sites.flatMap(P => P.ramps || []),
    paintSite(c, x, z, Cl, noise) { for (let i = 0; i < sites.length; i++) if (sites[i].paint && inBox(B[i], x, z)) sites[i].paint(c, x, z, Cl, noise); },
    earthworks(x, z) { let w = 0; for (let i = 0; i < sites.length; i++) if (sites[i].earthworks && inBox(B[i], x, z)) w = Math.max(w, sites[i].earthworks(x, z)); return w; },
    paintEarthworks(c, x, z, Cl) { let w = 0; for (let i = 0; i < sites.length; i++) if (sites[i].paintEarthworks && inBox(B[i], x, z)) w = Math.max(w, sites[i].paintEarthworks(c, x, z, Cl)); return w; },
    water(x, z) { for (let i = 0; i < sites.length; i++) if (sites[i].water && inBox(B[i], x, z)) { const w = sites[i].water(x, z); if (w !== null) return w; } return null; },
    deckAt(x, z) { for (let i = 0; i < sites.length; i++) if (sites[i].deckAt && inBox(B[i], x, z)) { const d = sites[i].deckAt(x, z); if (d !== null) return d; } return null; },
    forest(x, z) { let f = 1; for (let i = 0; i < sites.length; i++) if (sites[i].forest && inBox(B[i], x, z)) f *= sites[i].forest(x, z); return f; },
    exclude: (x, z) => any('exclude', x, z), treeOut: (x, z) => any('treeOut', x, z), bushOut: (x, z) => any('bushOut', x, z),
    roadBad: (x, z) => any('roadBad', x, z),
    roadKeep(x, z) { let k = 1; for (let i = 0; i < sites.length; i++) if (sites[i].roadKeep && inBox(B[i], x, z)) k *= sites[i].roadKeep(x, z); return k; },
    // a road token: '<site>', '<site>/<anchor>' → [{ p, cross? }] or null; prevTok tells which side the road comes from
    // prevP: the road's point so far, nextTok: its next token (towns on streets: sites/town.js streetAnchor)
    anchor(tok, prevTok, prevP = null, nextTok = null) {
      if (typeof tok !== 'string') return null; const [id, name = ''] = tok.split('/'), P = byId[id]; if (!P?.anchor) return null;
      const insideFirst = typeof prevTok === 'string' && prevTok.startsWith(id + '/') && !/\/gate-/.test(prevTok) || prevTok === id;
      const of = t => typeof t === 'string' && (t === id || t.startsWith(id + '/'));
      return P.anchor(name, insideFirst, { prevP, own: of(prevTok), nextP: nextTok == null || of(nextTok) ? null : where(nextTok), nextOwn: of(nextTok) ? nextTok : null });
    },
    // the walk grid: 1 blocked, 0 free (overrides the terrain's own rules), −1 no opinion
    walk(x, z) { let r = -1; for (let i = 0; i < sites.length; i++) if (sites[i].walk && inBox(B[i], x, z)) { const w = sites[i].walk(x, z); if (w === 0) return 0; if (w === 1) r = 1; } return r; },
    roomy: (x, z) => any('roomy', x, z), wallAt: (x, z) => any('wallAt', x, z), stoneAt: (x, z) => any('stoneAt', x, z),
    inRockTown(x, z, pad = 0) { for (const P of sites) if (P.prefab === 'rocktown' && P.inside(x, z, pad)) return true; return false; },
  };
}
