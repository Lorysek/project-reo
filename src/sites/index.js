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

export const PREFABS = { village, town, rocktown };
export const SETTLEMENT_PREFABS = ['village', 'town'];

// The directions of the roads that reach a site, the gate a road names first: [{ gate: index | null, a }] (main roads first)
export function roadsAt(L, water, site) {
  const id = site.id, out = [], own = t => typeof t === 'string' && (t === id || t.startsWith(id + '/'));
  const where = t => { if (typeof t !== 'string') return t;
    if (t.startsWith('crossing:')) { const c = water.crossings.find(q => q.id === t.slice(9)); return c ? { x: c.cx, z: c.cz } : null; }
    const s = L.site(t.split('/')[0]); return s ? { x: s.x, z: s.z } : null; };
  for (const r of [...L.V.mainRoads, ...L.V.roads]) {
    const v = r.via;
    for (let i = 0; i < v.length; i++) { if (!own(v[i]) || (i > 0 && own(v[i - 1]) && own(v[i + 1]))) continue;
      for (const dir of [-1, 1]) { const j = i + dir; if (j < 0 || j >= v.length || own(v[j])) continue;
        // the gate this way out names: the token itself or its neighbours of the same site
        let gate = null; for (let q = i; q >= 0 && q < v.length && own(v[q]); q -= dir) { const m = /\/gate-([a-h])$/.exec(v[q]); if (m) { gate = m[1].charCodeAt(0) - 97; break; } }
        const p = where(v[j]); if (p) out.push({ gate, a: Math.atan2(p.z - site.z, p.x - site.x), road: r.id }); } }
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
      water, roads: roadsAt(L, water, s), reserve: reserve[s.id] || [], others: sites.map(q => ({ x: q.x, z: q.z, r: (q.R || 0) + 12 })), padK: K.pads };
    const P = pf.plan(S, K[s.prefab]);
    for (const m of P.problems || []) problems.push(`site "${s.id}" (${s.prefab}): ${m}`);
    for (const m of P.notes || []) notes.push(`site "${s.id}" (${s.prefab}): ${m}`);
    sites.push(P);
  }
  // where a road's token lies, roughly (a town's streets lead a road out by the gate that faces its next point)
  const where = t => { if (typeof t !== 'string') return t || null; if (t.startsWith('crossing:')) { const c = water.crossings.find(q => q.id === t.slice(9)); return c ? { x: c.cx, z: c.cz } : null; }
    const s = L.site(t.split('/')[0]); return s ? { x: s.x, z: s.z } : null; };
  return combine(sites, problems, notes, where);
}

const box = (P, pad = 0) => { const r = (P.reach || P.R || 0) + pad; return { x0: P.x - r, x1: P.x + r, z0: P.z - r, z1: P.z + r }; };
const inBox = (b, x, z) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1;

// the hooks of all sites in one object; each hook asks only the sites whose box holds the point
export function combine(sites, problems = [], notes = [], where = () => null) {
  const B = sites.map(P => box(P, 2)), byId = Object.fromEntries(sites.map(P => [P.id, P]));
  const any = (name, x, z) => { for (let i = 0; i < sites.length; i++) { const f = sites[i][name]; if (f && inBox(B[i], x, z) && f(x, z)) return true; } return false; };
  return {
    sites, problems, notes, byId,
    settlements: sites.filter(P => SETTLEMENT_PREFABS.includes(P.prefab)),
    // terrain: [{ ...box, fn(h, x, z, riverDist, lakeDist, riverHalfWidth) }] for worldgen/elevation.js applyStamps
    stamps: sites.filter(P => P.stamp).map(P => ({ ...box(P), fn: P.stamp, level: P.level })),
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
      return P.anchor(name, insideFirst, { prevP, own: of(prevTok), nextP: nextTok == null || of(nextTok) ? null : where(nextTok) });
    },
    // the walk grid: 1 blocked, 0 free (overrides the terrain's own rules), −1 no opinion
    walk(x, z) { let r = -1; for (let i = 0; i < sites.length; i++) if (sites[i].walk && inBox(B[i], x, z)) { const w = sites[i].walk(x, z); if (w === 0) return 0; if (w === 1) r = 1; } return r; },
    roomy: (x, z) => any('roomy', x, z), wallAt: (x, z) => any('wallAt', x, z),
    inRockTown(x, z, pad = 0) { for (const P of sites) if (P.prefab === 'rocktown' && P.inside(x, z, pad)) return true; return false; },
  };
}
