// The editor's checks of the vectors against each other and the guide height (ARCHITECTURE-WORLD.md §3.5).
// Each issue: { level: 'error' | 'warning' | 'info', text, at: [x, z], arrow?: [[x, z], [x, z]], ref?: { kind, id } }.
import { WORLD, siteRadius, isCamp, RIVER_DEFAULTS, round1 } from './format.js';
import { pointInPolygon, nearestSegment, segIntersect } from './geom.js';
import { fieldHeightAt } from './preview.js';
import { tokenPos } from './model.js';

const RISE = 1.0;          // a river may not climb more than this above its lowest point so far (guide height, units)
const EDGE = 8;            // a river ending this close to the map edge leaves the map

export function runChecks(v, field) {
  const out = [];
  const add = (level, text, at, extra = {}) => out.push({ level, text, at, ...extra });
  const name = f => f.name || f.id || '(unnamed)';

  // ids
  const seen = new Map();
  for (const [list, kind] of [['rivers', 'river'], ['lakes', 'lake'], ['ridges', 'ridge'], ['roads', 'road'], ['mainRoads', 'mainRoad'], ['sites', 'site'], ['spawnZones', 'spawnZone'], ['spawners', 'spawner']]) {
    for (const f of v[list] || []) {
      const at = f.points?.[0] || f.polygon?.[0] || f.via?.[0] || (f.x != null ? [f.x, f.z] : null);
      if (!f.id) { add('error', `${kind} without an id`, at, { ref: { kind, obj: f } }); continue; }
      if (seen.has(f.id)) add('error', `Duplicate id "${f.id}"`, at, { ref: { kind, obj: f } });
      seen.set(f.id, f);
    }
  }
  for (const l of v.lakes || []) for (const s of l.islands || []) {
    if (seen.has(s.id)) add('error', `Duplicate id "${s.id}"`, s.polygon?.[0]);
    seen.set(s.id, s);
  }
  const sites = new Map((v.sites || []).map(s => [s.id, s]));

  // rivers: fall along the flow, end somewhere sensible
  for (const r of v.rivers || []) {
    const p = r.points || [];
    if (p.length < 2) { add('error', `River ${name(r)} has fewer than 2 points`, p[0], { ref: { kind: 'river', obj: r } }); continue; }
    if (field) {
      let low = Infinity, rising = null;
      for (let s = 0; s + 1 < p.length; s++) {
        const len = Math.hypot(p[s + 1][0] - p[s][0], p[s + 1][1] - p[s][1]), n = Math.max(1, Math.ceil(len / 8));
        for (let k = 0; k < n; k++) {
          const t = k / n, x = p[s][0] + (p[s + 1][0] - p[s][0]) * t, z = p[s][1] + (p[s + 1][1] - p[s][1]) * t;
          const h = fieldHeightAt(field, x, z);
          if (h < low) { low = h; if (rising) flush(); continue; }
          if (h - low > RISE && !rising) rising = { from: [x, z], h0: low, to: [x, z], top: h };
          else if (rising) { rising.to = [x, z]; rising.top = Math.max(rising.top, h); }
        }
      }
      if (rising) flush();
      function flush() {
        add('warning', `River ${name(r)} climbs ${round1(rising.top - rising.h0)} units (guide height) against its flow`,
          rising.from, { arrow: [rising.from, rising.to], ref: { kind: 'river', obj: r } });
        rising = null;
      }
    }
    const [ex, ez] = p[p.length - 1];
    const atEdge = ex < EDGE || ez < EDGE || ex > WORLD[0] - EDGE || ez > WORLD[1] - EDGE;
    const inLake = (v.lakes || []).some(l => l.polygon?.length > 2 && (pointInPolygon(ex, ez, l.polygon) || nearestSegment(ex, ez, l.polygon, true).d < 6));
    const inRiver = (v.rivers || []).some(o => o !== r && o.points?.length > 1 &&
      nearestSegment(ex, ez, o.points).d < Math.max(4, (o.points[0][2] ?? RIVER_DEFAULTS[o.class || 'stream'].width)));
    if (!atEdge && !inLake && !inRiver)
      add('warning', `River ${name(r)} ends nowhere: its last point must be in a lake, on another river or at the map edge`, [ex, ez], { ref: { kind: 'river', obj: r } });
    if (r.gorge && !(r.gorge.from >= 0 && r.gorge.to < p.length && r.gorge.from < r.gorge.to))
      add('error', `River ${name(r)}: the gorge range ${r.gorge.from}–${r.gorge.to} is not inside its ${p.length} points`, p[0], { ref: { kind: 'river', obj: r } });
  }

  // lakes and islands
  for (const l of v.lakes || []) {
    if ((l.polygon || []).length < 3) { add('error', `Lake ${name(l)} has fewer than 3 points`, l.polygon?.[0], { ref: { kind: 'lake', obj: l } }); continue; }
    for (const s of l.islands || []) {
      const outside = (s.polygon || []).find(([x, z]) => !pointInPolygon(x, z, l.polygon));
      if (outside) add('error', `Island ${name(s)} reaches outside its lake ${name(l)}`, outside, { ref: { kind: 'island', obj: s, lake: l } });
    }
  }

  // sites: inside the world, named, not overlapping
  const sl = v.sites || [];
  for (const s of sl) {
    if (!(s.x >= 0 && s.z >= 0 && s.x <= WORLD[0] && s.z <= WORLD[1])) add('error', `Site ${name(s)} is outside the world`, [s.x, s.z], { ref: { kind: 'site', obj: s } });
    if (!s.name && s.prefab !== 'rocktown' && !isCamp(s)) add('warning', `Site ${s.id} has no name`, [s.x, s.z], { ref: { kind: 'site', obj: s } });
  }
  for (let i = 0; i < sl.length; i++) for (let j = i + 1; j < sl.length; j++) {
    const a = sl[i], b = sl[j], d = Math.hypot(a.x - b.x, a.z - b.z), need = siteRadius(a) + siteRadius(b);
    if (d < need) add('warning', `Sites ${name(a)} and ${name(b)} overlap (${Math.round(d)} apart, need ${need})`, [(a.x + b.x) / 2, (a.z + b.z) / 2], { ref: { kind: 'site', obj: a } });
  }

  // roads: both ends at a site or on another road
  const roads = v.roads || [];
  for (const r of roads) {
    const p = r.via || [];
    if (p.length < 2) { add('error', `Road ${name(r)} has fewer than 2 points`, p[0], { ref: { kind: 'road', obj: r } }); continue; }
    for (const e of [p[0], p[p.length - 1]]) {
      const atSite = sl.some(s => Math.hypot(s.x - e[0], s.z - e[1]) <= siteRadius(s) + 6);
      const onRoad = roads.some(o => o !== r && o.via?.length > 1 && nearestSegment(e[0], e[1], o.via).d < 4);
      if (!atSite && !onRoad) add('warning', `Road ${name(r)} ends away from any site or road`, e, { ref: { kind: 'road', obj: r } });
    }
  }
  // the access roads of the work camps: they stay on the camp's own bank of every major river (src/sites/index.js accessRoads); where the drawn way
  // would cross one, the road joins the nearest road or settlement of that bank
  const isMajor = (river, j) => river.class === 'major' || (river.points[j]?.[2] ?? RIVER_DEFAULTS[river.class || 'stream'].width) >= 6;   // as src/worldgen/crossings.js
  const majorsBetween = (p, q) => (v.rivers || []).filter(R => { let n = 0, big = false; const b = R.points || []; for (let j = 0; j + 1 < b.length; j++) if (segIntersect(p, q, b[j], b[j + 1])) { n++; big ||= isMajor(R, j); } return n % 2 && big; });
  const access = new Map();   // road → its camp
  for (const r of roads) { const p = r.via || []; if (p.length < 2) continue; const own = e => sl.find(s => isCamp(s) && Math.hypot(s.x - e[0], s.z - e[1]) < siteRadius(s)), s = own(p[0]) || own(p[p.length - 1]); if (s) access.set(r, s); }
  for (const [r, s] of access) { const via = own => own ? r.via : r.via.slice().reverse(), p = via(Math.hypot(r.via[0][0] - s.x, r.via[0][1] - s.z) < siteRadius(s)), c = [s.x, s.z], ref = { ref: { kind: 'site', obj: s } };
    const over = p.slice(1).find(q => majorsBetween(c, q).length); if (!over) continue; const river = majorsBetween(c, over)[0];
    let best = null; const take = (q, what) => { const d = Math.hypot(q[0] - s.x, q[1] - s.z); if ((!best || d < best.d) && !majorsBetween(c, q).length) best = { d, q, what }; };
    for (const o of sl) if (o.prefab === 'village' || o.prefab === 'town') take([o.x, o.z], name(o));
    for (const o of roads) { if (o === r || access.has(o)) continue; const w = o.via || []; for (let i = 0; i + 1 < w.length; i++) { const n = Math.max(1, Math.ceil(Math.hypot(w[i + 1][0] - w[i][0], w[i + 1][1] - w[i][1]) / 4)); for (let k = 0; k <= n; k++) take([w[i][0] + (w[i + 1][0] - w[i][0]) * k / n, w[i][1] + (w[i + 1][1] - w[i][1]) * k / n], `road ${name(o)}`); } }
    if (best) add('info', `The access road ${name(r)} of ${name(s)} would cross river ${name(river)}: it stays on the camp's own bank and joins ${best.what}, ${Math.round(best.d)} units away`, c, { ...ref, arrow: [c, best.q.map(round1)] });
    else add('error', `${name(s)} cannot be reached on its own bank: its road ${name(r)} would cross river ${name(river)}, and there is no road or settlement on the camp's side. Draw a road there, or move the camp`, c, ref); }

  // crossings the roads will get where a drawn road meets a river (generated village links are not known yet)
  const mains = (v.mainRoads || []).map(r => ({ ...r, obj: r, via: (r.via || []).map(t => tokenPos(t, v)).filter(p => Number.isFinite(p[0])) }));   // (the baker finds the way between the points; this is the straight line)
  for (const r of [...roads, ...mains]) for (const river of v.rivers || []) {
    const a = r.via || [], b = river.points || [];
    for (let i = 0; i + 1 < a.length; i++) for (let j = 0; j + 1 < b.length; j++) {
      const at = segIntersect(a[i], a[i + 1], b[j], b[j + 1]);
      if (!at) continue;
      const major = isMajor(river, j); if (major && access.has(r)) continue;   // (said above)
      const override = (v.crossings || []).find(c => c.at && Math.hypot(c.at[0] - at[0], c.at[1] - at[1]) < 16);
      // at a gate: the first stretch of a road out of a town or a village, the river right before it (src/sites/riverGates.js)
      const gate = [i === 0 && a[0], i + 2 === a.length && a[i + 1]].filter(Boolean).map(e => sl.find(s => (s.prefab === 'town' || (s.prefab === 'village' && s.params?.palisade !== false)) && s.params?.riverMode !== 'bothBanks' && Math.hypot(s.x - e[0], s.z - e[1]) < siteRadius(s) && Math.hypot(s.x - at[0], s.z - at[1]) < siteRadius(s) + 30)).find(Boolean);
      if (override?.type === 'none') { add('warning', `Road ${name(r)} meets river ${name(river)} where no crossing is allowed ("none"): it will look for another way`, at.map(round1), { ref: r.obj ? { kind: 'mainRoad', obj: r.obj } : { kind: 'road', obj: r } }); continue; }
      const auto = gate ? `${gate.prefab === 'town' && gate.params?.wall === 'stone' ? 'stoneBridge' : 'bridge'} at a gate of ${name(gate)}, where one faces the river, else ${major ? 'bridge' : 'ford'}` : major ? 'bridge' : 'ford';
      add('info', `Crossing: road ${name(r)} × river ${name(river)} → ${override ? `${override.type} (override)` : `${auto} (automatic)`}`, at.map(round1));
    }
  }

  // a town on both banks needs a river through its middle and crosses it by its one stone bridge
  const toRiver = (x, z) => Math.min(Infinity, ...(v.rivers || []).filter(r => r.points?.length > 1).map(r => nearestSegment(x, z, r.points).d));
  for (const s of sl) { if (s.prefab !== 'town' || s.params?.riverMode !== 'bothBanks') continue;
    const near = (v.crossings || []).filter(c => c.at && Math.hypot(c.at[0] - s.x, c.at[1] - s.z) < 45), ref = { ref: { kind: 'site', obj: s } };
    if (toRiver(s.x, s.z) > 45) add('error', `Town ${name(s)} is on both banks, but no river passes within 45 units of its centre`, [s.x, s.z], ref);
    if (near.some(c => c.type !== 'stoneBridge')) add('warning', `Town ${name(s)} on both banks has a crossing that is not its stone bridge`, [s.x, s.z], ref);
    if (near.filter(c => c.type === 'stoneBridge').length > 1) add('warning', `Town ${name(s)} has more than one stone bridge`, [s.x, s.z], ref); }
  // a village on both banks is joined by a ford: a bridge inside it is left out (src/worldgen/water.js siteCrossings)
  for (const s of sl) { if (s.prefab !== 'village' || s.params?.riverMode !== 'bothBanks') continue; const ref = { ref: { kind: 'site', obj: s } };
    if (toRiver(s.x, s.z) > 45) add('error', `Village ${name(s)} is on both banks, but no river passes within 45 units of its centre`, [s.x, s.z], ref);
    for (const c of v.crossings || []) if (c.at && ['bridge', 'stoneBridge'].includes(c.type) && Math.hypot(c.at[0] - s.x, c.at[1] - s.z) < siteRadius(s) + 6) add('warning', `Village ${name(s)} is on both banks: they are joined by a ford, the ${c.type === 'bridge' ? 'bridge' : 'stone bridge'} inside it will be left out`, c.at, { ref: { kind: 'crossing', obj: c } }); }
  for (const c of v.crossings || []) if (c.at && c.type === 'stoneBridge' && toRiver(...c.at) > 16) add('warning', 'A stone bridge away from any river', c.at, { ref: { kind: 'crossing', obj: c } });

  // references by id
  const known = new Set([...sites.keys(), ...[...v.roads || [], ...v.mainRoads || [], ...v.crossings || []].map(f => f.id).filter(Boolean)]), base = t => t.replace(/^crossing:/, '').split('/')[0];
  for (const m of v.mainRoads || []) { const ref = { ref: { kind: 'mainRoad', obj: m } }, at = (m.via || []).map(t => tokenPos(t, v)).find(p => Number.isFinite(p[0])) || null;
    if ((m.via || []).length < 2) add('error', `Main road ${m.id || ''} goes through fewer than 2 places`, at, ref);
    for (const s of m.via || []) if (typeof s === 'string' && !sites.has(base(s))) add('error', `Main road ${m.id || ''} goes via "${s}", which is not a site id`, at, ref); }
  for (const n of v.navRules || []) { const ref = { ref: { kind: n.type === 'barrier' ? 'barrier' : 'navCheck', obj: n } }, at = n.polygon?.[0] || (n.a != null && tokenPos(n.a, v).every(Number.isFinite) ? tokenPos(n.a, v) : null);
    for (const k of ['a', 'b']) { if (typeof n[k] === 'string' && !sites.has(base(n[k]))) add('error', `Nav check ${n.id || n.type} refers to "${n[k]}", which is not a site id`, at, ref); if (n.type !== 'barrier' && n[k] == null) add('error', `Nav check ${n.id || n.type} has only one end`, at, ref); }
    for (const k of ['gates', 'unless']) for (const t of n[k] || []) if (typeof t === 'string' && !known.has(base(t))) add('error', `${n.type === 'barrier' ? 'Barrier' : 'Nav check'} ${n.id || n.type}: "${t}" (${k}) is no site, road or crossing`, at, ref); }
  for (const z of v.spawnZones || []) { const ref = { ref: { kind: 'spawnZone', obj: z } }; if ((z.polygon || []).length < 3) add('error', `Spawn zone ${z.id} has fewer than 3 points`, z.polygon?.[0], ref); else if (!Object.keys(z.fauna || {}).length) add('warning', `Spawn zone ${z.id} has no animals`, z.polygon[0], ref); }
  for (const s of v.spawners || []) if (s.site && !sites.has(s.site))
    add('error', `Spawner ${s.id} belongs to the site "${s.site}", which does not exist`, null, { ref: { kind: 'spawner', obj: s } });

  const order = { error: 0, warning: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
