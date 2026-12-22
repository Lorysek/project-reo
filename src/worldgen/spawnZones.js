// The spawn zones of the layer set (vectors.json spawnZones: { id, polygon, fauna: { kind: groups per 64 × 64 chunk } }) as spawn points (ARCHITECTURE-WORLD.md
// §2.2 pass 11, §5.2): each group stands on free ground of its habitat (data/config.json spawning.groups), dangerous animals away from the
// settlements. Every zone and kind draws from its own stream, so an unchanged zone keeps its points and their ids, `<zone>#<n>`. Pure.
import { insidePolygon, polygon } from './geom.js';
import { habitatScores } from './habitat.js';
import { streamOf } from './rng.js';

const CHUNK = 64, TRIES = 60;
// the centipede (Chřestinoh) lives only in the great forests and at the rock town (ARCHITECTURE-WORLD.md §5.2)
const ONLY = { centipede: (W, P) => W.L.V.sites.some(s => s.prefab === 'rocktown' && insidePolygon(P, s.x, s.z)) || W.L.V.labels.some(l => l.kind === 'forest' && /hvozd/i.test(l.text || '') && insidePolygon(P, l.x, l.z)) };

// → { spawns: [{ id, zone, type, x, z, count, spread, wander }], problems }
export function zoneSpawns(W) {
  const { Wd, nav } = W, K = W.cfg.spawning, spawns = [], problems = [], score = habitatScores({ forestAt: Wd.forestAt, slopeAt: Wd.slopeAt, uplandAt: W.up, pathMaskAt: Wd.pathMaskAt, heightAt: Wd.heightAt, riverDistAt: Wd.riverDistAt, inRockTown: (x, z) => W.sites.inRockTown(x, z) });
  const homes = W.sites.settlements.map(P => ({ x: P.x, z: P.z, r: P.settlement.radius }));
  for (const Z of W.L.V.spawnZones) {
    if (Z.poly.length < 3) { problems.push(`spawnZones "${Z.id}": a zone needs a polygon`); continue; }
    const P = polygon(Z.poly); let n = 0;
    for (const [type, perChunk] of Object.entries(Z.fauna || {})) {
      const G = K.groups?.[type]; if (!G) { problems.push(`spawnZones "${Z.id}": no group "${type}" in data/config.json spawning.groups`); continue; }
      if (ONLY[type] && !ONLY[type](W, P)) { problems.push(`spawnZones "${Z.id}": ${type} lives only in a Hvozd (a forest label in the zone) or at the rock town`); continue; }
      const area = Math.abs(P.pts.reduce((s, a, i) => { const b = P.pts[(i + 1) % P.n]; return s + a.x * b.z - b.x * a.z; }, 0)) / 2, R = streamOf(W.seed, 'spawnZone', Z.id, type), want = Math.max(1, Math.round(area / (CHUNK * CHUNK) * perChunk)), own = [];
      const gap = Math.min(40, Math.sqrt(area / want) * .6), keep = G.safe === false ? 0 : K.safeDistance + G.wander; let missed = 0;
      for (let g = 0; g < want; g++) { let best = null, bs = 8;
        for (let t = 0; t < TRIES; t++) { const x = R.rr(P.box.x0, P.box.x1), z = R.rr(P.box.z0, P.box.z1), i = nav.cellX(x), j = nav.cellZ(z);
          if (!insidePolygon(P, x, z) || !nav.isFree(i, j) || Wd.heightAt(x, z) < Wd.waterLevelAt(x, z) + .3 || homes.some(h => Math.hypot(x - h.x, z - h.z) < h.r + keep)) continue;
          const s = score[G.habitat](x, z) + (own.some(o => Math.hypot(o.x - x, o.z - z) < gap) ? 4 : 0); if (s < bs) { bs = s; best = { x: nav.atX(i), z: nav.atZ(j) }; } }
        const count = G.count[0] + R.int(G.count[1] - G.count[0] + 1); if (!best) { missed++; continue; }
        own.push(best); spawns.push({ id: `${Z.id}#${++n}`, zone: Z.id, type, x: best.x, z: best.z, count, spread: G.spread, wander: G.wander }); }
      if (missed) problems.push(`spawnZones "${Z.id}": ${missed} of ${want} groups of ${type} found no free ground`); }
  }
  return { spawns, problems };
}
