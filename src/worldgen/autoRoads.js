// The village links the layer set asks for (vectors.json autoRoads: { linksPerVillage, maxLength, class }): every village gets a path to its nearest
// settlements, as if they had been drawn, so the sites turn their gates to them and the roads are planned like the others. Not over a major
// river (the roads there are drawn), not where a drawn road joins the two already. Pure.
import { isMajor } from './crossings.js';
import { lineCrossings } from './geom.js';

// V: the normalised vectors (worldgen/layers.js) → [{ id: 'auto:<a>:<b>', cls, via: [a, b], auto: true }]
export function autoRoads(V, A) {
  const links = Math.floor(A?.linksPerVillage || 0), maxLen = A?.maxLength ?? 260; if (links <= 0) return [];
  const S = V.sites.filter(s => s.prefab === 'village' || s.prefab === 'town'), siteOf = t => typeof t === 'string' ? t.split('/')[0] : null, key = (a, b) => a < b ? `${a}:${b}` : `${b}:${a}`, joined = new Set();
  for (const r of [...V.mainRoads, ...V.roads]) { let prev = null; for (const t of r.via) { const id = siteOf(t); if (id && !id.startsWith('crossing:')) { if (prev && prev !== id) joined.add(key(prev, id)); prev = id; } } }
  const over = (a, b) => V.rivers.some(r => { const R = { cls: r.cls, line: r.pts }; return lineCrossings([a, b], r.pts).some(c => isMajor(R, c.ib)); });
  const out = [];
  for (const a of S) { if (a.prefab !== 'village') continue;
    const near = S.filter(b => b !== a).map(b => ({ b, d: Math.hypot(a.x - b.x, a.z - b.z) })).filter(q => q.d <= maxLen && !over(a, q.b)).sort((p, q) => p.d - q.d || (p.b.id < q.b.id ? -1 : 1)).slice(0, links);
    for (const { b } of near) { const k = key(a.id, b.id); if (joined.has(k)) continue; joined.add(k); out.push({ id: 'auto:' + k, cls: A.class || 'path', class: A.class || 'path', via: k.split(':'), auto: true }); } }
  return out;
}
