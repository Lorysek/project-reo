// Uniform access to the features of vectors.json for the editor: which points a feature has, where a point feature is,
// creating features with defaults, and walking all features in draw order.
import { VECTOR_KINDS, RIVER_DEFAULTS, RIDGE_DEFAULTS, allIds, uniqueId, slug, round1 } from './format.js';

export const geomOf = kind => VECTOR_KINDS[kind].geom;

// Main roads and nav checks go by tokens: a site's id (they follow the site when it moves) or a point [x, z].
export const byTokens = kind => kind === 'mainRoad' || kind === 'navCheck';
export const tokensOf = (kind, f) => kind === 'mainRoad' ? (f.via ||= []) : [f.a, f.b];
export function tokenPos(t, v) { if (Array.isArray(t)) return t; const s = (v?.sites || []).find(s => s.id === String(t).split('/')[0]); return s ? [s.x, s.z] : [NaN, NaN]; }   // (an unknown id: drawn nowhere, reported by the checks)
export function setToken(kind, f, i, t) { if (kind === 'mainRoad') f.via[i] = t; else f[i ? 'b' : 'a'] = t; }
const token = p => p.site ?? [round1(p[0]), round1(p[1])];   // a drawn point: on a site, or where it is

// What each point of a river or a ridge has besides its place: [x, z, W, H] on a river (H = the depth), [x, z, H, W] on a ridge (H = the height).
export const DIMS = {
  river: [{ key: 'width', short: 'W', i: 2, min: 0.5, step: 0.5 }, { key: 'depth', short: 'H', i: 3, min: 0.1, step: 0.1 }],
  ridge: [{ key: 'height', short: 'H', i: 2, min: 0, step: 1 }, { key: 'width', short: 'W', i: 3, min: 1, step: 1 }],
};
export const dimDefaults = (kind, cls) => (kind === 'river' ? RIVER_DEFAULTS[cls] || RIVER_DEFAULTS.stream : RIDGE_DEFAULTS);
// the two values of a point; one that is missing is the default of the river's class
export function pointDims(kind, p, cls) { const d = dimDefaults(kind, cls); return DIMS[kind].map(f => p[f.i] ?? d[f.key]); }
// what a point drawn now gets from the tool panel (null: nothing typed there, so the default of the class the river ends up with)
export const drawnDims = (kind, o) => (kind === 'river' ? [o.riverWidth, o.riverDepth] : kind === 'ridge' ? [o.ridgeHeight, o.ridgeWidth] : []);
// one value of every point (they may be missing in a hand-written file)
export function setDim(kind, cls, pts, i, valueAt) {
  pts.forEach((p, n) => { const full = pointDims(kind, p, cls); p[2] = full[0]; p[3] = full[1]; p[i] = valueAt(n); });
}
// evenly from `a` at the first point to `b` at the last one, by the length along the line
export function dimGradient(pts, a, b) {
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = at[at.length - 1] || 1;
  return i => (i === pts.length - 1 ? b : round1(a + (b - a) * at[i] / total));
}

// the vertex list of a line or polygon feature (the array itself, edited in place; of a feature by tokens a list of their places, only to read)
export function featurePoints(kind, f, v) {
  const g = geomOf(kind);
  if (byTokens(kind)) return tokensOf(kind, f).map(t => tokenPos(t, v));
  if (g === 'line') return kind === 'road' ? (f.via ||= []) : (f.points ||= []);
  if (g === 'polygon') return (f.polygon ||= []);
  return null;
}

// position of a point feature; spawners may be placed relative to a site ({ site, at: [dx, dz] })
export function pointPos(kind, f, v) {
  if (kind === 'crossing') return f.at || [0, 0];
  if (kind === 'spawner' && f.site && f.at) {
    const s = (v.sites || []).find(s => s.id === f.site);
    if (s) return [s.x + f.at[0], s.z + f.at[1]];
  }
  return [f.x ?? 0, f.z ?? 0];
}
export function setPointPos(kind, f, v, x, z) {
  x = round1(x); z = round1(z);
  if (kind === 'crossing') { f.at = [x, z]; return; }
  if (kind === 'spawner' && f.site) {
    const s = (v.sites || []).find(s => s.id === f.site);
    if (s) { f.at = [round1(x - s.x), round1(z - s.z)]; return; }
  }
  f.x = x; f.z = z;
}

// every feature as { kind, obj, lake? } in draw order (areas first, points last)
export function* features(v, visible = () => true) {
  const order = ['lake', 'island', 'spawnZone', 'barrier', 'ridge', 'river', 'road', 'mainRoad', 'navCheck', 'crossing', 'spawner', 'peak', 'site', 'label'];
  for (const kind of order) {
    if (!visible(kind)) continue;
    if (kind === 'island') { for (const l of v.lakes || []) for (const s of l.islands || []) yield { kind, obj: s, lake: l }; continue; }
    const list = v[VECTOR_KINDS[kind].list] || [];
    for (const f of list) {
      if (kind === 'barrier' && f.type !== 'barrier') continue;
      if (kind === 'navCheck' && f.type === 'barrier') continue;
      if (kind === 'barrier' && !Array.isArray(f.polygon)) continue;
      yield { kind, obj: f };
    }
  }
}

export function removeFeature(v, sel) {
  if (sel.kind === 'island') { const i = sel.lake.islands.indexOf(sel.obj); if (i >= 0) sel.lake.islands.splice(i, 1); return; }
  const list = v[VECTOR_KINDS[sel.kind].list], i = list.indexOf(sel.obj);
  if (i >= 0) list.splice(i, 1);
}

// a new feature with defaults; opts: the draw options of the panel (river class, widths, prefab …)
export function newFeature(v, kind, pts, opts = {}) {
  const ids = new Set(allIds(v));
  const id = base => uniqueId(base, ids);
  switch (kind) {
    case 'river': {
      const cls = opts.riverClass || 'stream';   // (each point has the width and depth it was drawn with)
      return { id: id('river'), name: '', class: cls, points: pts.map(p => [round1(p[0]), round1(p[1]), ...pointDims('river', p, cls)]) };
    }
    case 'ridge':
      return { id: id('ridge'), profile: opts.ridgeProfile || 'ridge', cliffs: 0.5,
        points: pts.map(p => [round1(p[0]), round1(p[1]), ...pointDims('ridge', p)]) };
    case 'road': return { id: id('road'), class: opts.roadClass || 'road', via: pts.map(([x, z]) => [round1(x), round1(z)]) };
    case 'mainRoad': return { id: id('main-road'), class: opts.mainRoadClass || 'road', via: pts.map(token) };
    case 'navCheck': return { id: id('check'), type: opts.navCheckType || 'mustConnect', a: token(pts[0]), b: token(pts[pts.length - 1]), ...(opts.navCheckType === 'separate' ? { unless: [] } : {}) };
    case 'lake': return { id: id('lake'), name: '', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), level: 2.0, islands: [], reeds: [] };
    case 'island': return { id: id('island'), name: '', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), height: 6 };
    case 'spawnZone': return { id: id('zone'), polygon: pts.map(p => [round1(p[0]), round1(p[1])]), fauna: { wolf: 1 } };
    case 'barrier': return { id: id('barrier'), type: 'barrier', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), minHeight: 14, gates: [] };
    case 'site': {
      if (opts.preset) { const T = opts.preset; return { id: id(T.id), prefab: T.prefab, name: T.name, x: round1(pts[0][0]), z: round1(pts[0][1]), rot: 0, params: structuredClone(T.params) }; }   // a real town (tools/realTowns.js)
      const prefab = opts.sitePrefab || 'village';
      const params = prefab === 'village' ? { size: opts.siteSize || 'medium' } : prefab === 'town' ? { size: 'large', gates: 2, moat: 'none', ...(opts.townWall === 'stone' ? { wall: 'stone' } : {}) }
        : prefab === 'rocktown' ? {} : { ...(opts.campSize ? { size: opts.campSize } : {}), ...(prefab === 'lumbercamp' && opts.campShelter ? { shelter: opts.campShelter } : {}), ...(prefab === 'charcoal' && opts.campKilns ? { kilns: +opts.campKilns } : {}) };
      return { id: id(prefab === 'village' || prefab === 'town' ? 'site' : prefab), prefab, name: '', x: round1(pts[0][0]), z: round1(pts[0][1]), rot: 0, params };
    }
    case 'spawner': return { id: id('spawner'), type: 'bandit', count: 3, x: round1(pts[0][0]), z: round1(pts[0][1]) };
    case 'label': return { text: 'Name', x: round1(pts[0][0]), z: round1(pts[0][1]), kind: opts.labelKind || 'region' };
    case 'peak': return { name: '', x: round1(pts[0][0]), z: round1(pts[0][1]), height: 30 };
    case 'crossing': return { at: [round1(pts[0][0]), round1(pts[0][1])], type: opts.crossingType || 'ford' };
  }
  throw new Error(`unknown kind ${kind}`);
}

// the site on the map that is this real town: by its id, or by its name (renamed or drawn by hand)
export const placedTown = (v, name, T) => (v.sites || []).find(s => s.id === T.id || slug(s.name) === slug(name)) || null;

// a site has a new id: everything that names it follows
export function renameSite(v, was, now) {
  if (!was || !now || was === now) return;
  const t = x => x === was ? now : typeof x === 'string' && x.startsWith(was + '/') ? now + x.slice(was.length) : x;
  for (const r of [...v.mainRoads || [], ...v.roads || []]) r.via = (r.via || []).map(t);
  for (const n of v.navRules || []) { for (const k of ['a', 'b']) if (n[k] != null) n[k] = t(n[k]); for (const k of ['gates', 'unless']) if (Array.isArray(n[k])) n[k] = n[k].map(t); }
  for (const s of v.spawners || []) if (s.site === was) s.site = now;
}

// When a feature is renamed and its id is still a placeholder or came from the old name, the id follows the new name.
export function idFollowsName(v, f, oldName, newName) {
  if (!('id' in f) || !newName) return;
  const placeholder = /^(river|ridge|road|lake|island|zone|barrier|site|rocktown|lumbercamp|charcoal|spawner)(-\d+)?$/.test(f.id);
  const fromName = oldName && (f.id === slug(oldName) || f.id.startsWith(slug(oldName) + '-'));
  if (!placeholder && !fromName) return;
  const ids = new Set(allIds(v)); ids.delete(f.id);
  const was = f.id; f.id = uniqueId(slug(newName), ids);
  if ((v.sites || []).includes(f)) renameSite(v, was, f.id);
}

// Compact JSON for vectors.json: anything short stays on one line (points as [x, z, w, d] rows), so git diffs stay readable.
function inline(x) {
  if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null';
  if (Array.isArray(x)) return '[' + x.map(inline).join(', ') + ']';
  const e = Object.entries(x).filter(([, y]) => y !== undefined);
  return e.length ? '{ ' + e.map(([k, y]) => `${JSON.stringify(k)}: ${inline(y)}`).join(', ') + ' }' : '{}';
}
export function prettyJson(value, indent = '', width = 120) {
  const flat = inline(value);
  if (value === null || typeof value !== 'object' || flat.length + indent.length <= width) return flat;
  const inner = indent + '  ';
  if (Array.isArray(value)) return '[\n' + value.map(x => inner + prettyJson(x, inner, width)).join(',\n') + '\n' + indent + ']';
  return '{\n' + Object.entries(value).filter(([, x]) => x !== undefined)
    .map(([k, x]) => `${inner}${JSON.stringify(k)}: ${prettyJson(x, inner, width)}`).join(',\n') + '\n' + indent + '}';
}
