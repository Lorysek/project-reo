// Uniform access to the features of vectors.json for the editor: which points a feature has, where a point feature is,
// creating features with defaults, and walking all features in draw order.
import { VECTOR_KINDS, RIVER_DEFAULTS, RIDGE_DEFAULTS, allIds, uniqueId, slug, round1 } from './format.js';

export const geomOf = kind => VECTOR_KINDS[kind].geom;

// the vertex list of a line or polygon feature (the array itself, edited in place)
export function featurePoints(kind, f) {
  const g = geomOf(kind);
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
  const order = ['lake', 'island', 'spawnZone', 'barrier', 'ridge', 'river', 'road', 'crossing', 'spawner', 'peak', 'site', 'label'];
  for (const kind of order) {
    if (!visible(kind)) continue;
    if (kind === 'island') { for (const l of v.lakes || []) for (const s of l.islands || []) yield { kind, obj: s, lake: l }; continue; }
    const list = v[VECTOR_KINDS[kind].list] || [];
    for (const f of list) {
      if (kind === 'barrier' && f.type !== 'barrier') continue;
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
      const cls = opts.riverClass || 'stream', d = RIVER_DEFAULTS[cls];
      return { id: id('river'), name: '', class: cls, points: pts.map(([x, z]) => [round1(x), round1(z), opts.riverWidth ?? d.width, opts.riverDepth ?? d.depth]) };
    }
    case 'ridge':
      return { id: id('ridge'), profile: opts.ridgeProfile || 'ridge', cliffs: 0.5,
        points: pts.map(([x, z]) => [round1(x), round1(z), opts.ridgeHeight ?? RIDGE_DEFAULTS.height, opts.ridgeWidth ?? RIDGE_DEFAULTS.width]) };
    case 'road': return { id: id('road'), class: opts.roadClass || 'road', via: pts.map(([x, z]) => [round1(x), round1(z)]) };
    case 'lake': return { id: id('lake'), name: '', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), level: 2.0, islands: [], reeds: [] };
    case 'island': return { id: id('island'), name: '', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), height: 6 };
    case 'spawnZone': return { id: id('zone'), polygon: pts.map(p => [round1(p[0]), round1(p[1])]), fauna: { wolf: 1 } };
    case 'barrier': return { id: id('barrier'), type: 'barrier', polygon: pts.map(p => [round1(p[0]), round1(p[1])]), minHeight: 14, gates: [] };
    case 'site': {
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

// When a feature is renamed and its id is still a placeholder or came from the old name, the id follows the new name.
export function idFollowsName(v, f, oldName, newName) {
  if (!('id' in f) || !newName) return;
  const placeholder = /^(river|ridge|road|lake|island|zone|barrier|site|rocktown|lumbercamp|charcoal|spawner)(-\d+)?$/.test(f.id);
  const fromName = oldName && (f.id === slug(oldName) || f.id.startsWith(slug(oldName) + '-'));
  if (!placeholder && !fromName) return;
  const ids = new Set(allIds(v)); ids.delete(f.id);
  f.id = uniqueId(slug(newName), ids);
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
