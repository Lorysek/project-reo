// The authored map layer format (ARCHITECTURE-WORLD.md §3, layers/README.md).
// Pure data and helpers, no DOM: the map editor uses it now, the baker (tools/bake/, step 5) will import it too.
import { isCamp, siteRadius } from '../../src/sites/siteRadius.js';

export const WORLD = [2048, 1472];          // world units, origin at the top-left corner of mapa.jpg, x east, z south
export const PX_PER_UNIT = 0.5;             // a layer pixel covers 2 × 2 units
export const LAYER_W = WORLD[0] * PX_PER_UNIT;   // 1024
export const LAYER_H = WORLD[1] * PX_PER_UNIT;   // 736
export const SCREEN = 64;                   // one screen / chunk at zoom 1
export const MILES_PER_UNIT = 393 / 2048;   // the map is ~393 miles across (§1.1)

export const MIN_HEIGHT = 3;                // elevation.png 0 → the lake shore and the lowest plains
export const MAX_HEIGHT = 40;               // elevation.png 255

// Raster layers: file, channels in the PNG (1 = grey, 4 = RGBA) and what the editor offers for painting.
export const RASTERS = [
  { id: 'elevation', file: 'elevation.png', channels: 1, label: 'Elevation', kind: 'scalar',
    help: 'Guide height: 0 = lake shore (≈ 3), 255 = 40. Soft brush; crests come from ridges.' },
  { id: 'relief', file: 'relief.png', channels: 1, label: 'Relief', kind: 'scalar',
    help: 'Terrain character: 0 smooth meadow, 128 rolling hills, 255 rugged / rocky.' },
  { id: 'ground', file: 'ground.png', channels: 1, label: 'Ground', kind: 'class',
    help: 'Ground class (palette index). Rock faces and scree take their colour from it.' },
  { id: 'forest', file: 'forest.png', channels: 4, label: 'Forest', kind: 'scalar',
    help: 'Density per forest type: R deciduous, G spruce, B Scots pine, A birch.' },
  { id: 'clear', file: 'clear.png', channels: 1, label: 'Keep clear', kind: 'scalar',
    help: 'No trees, bushes or rocks where painted.' },
];
export const FOREST_CHANNELS = ['Deciduous', 'Spruce', 'Scots pine', 'Birch'];

export const GROUND_CLASSES = [
  { id: 0, name: 'Meadow', color: '#8FB560' },
  { id: 1, name: 'Field', color: '#D2B868' },
  { id: 2, name: 'Dry heath', color: '#A6865A' },
  { id: 3, name: 'Marsh / wet meadow', color: '#4F8C7A' },
  { id: 4, name: 'Sandstone', color: '#E0B57A' },
  { id: 5, name: 'Grey rock', color: '#8E8E8A' },
  { id: 6, name: 'Sand / gravel shore', color: '#E8D9A6' },
  { id: 7, name: 'Red rock', color: '#B0523A' },
  { id: 8, name: 'Volcanic rock', color: '#3A3338' },
  { id: 9, name: 'Snow zone', color: '#F2F5F8' },
];

export const JSON_FILES = ['vectors.json', 'project.json'];
export const LAYER_FILES = [...RASTERS.map(r => r.file), ...JSON_FILES];

export function defaultProject() {
  return {
    version: 1, world: [...WORLD], pxPerUnit: PX_PER_UNIT,
    background: '/reference/mapa.jpg', backgroundOpacity: 0.85,
    region: [704, 512, 1600, 960],          // the first region (§10.1), screens x 11–24, z 8–14
    snowLine: 30, maxHeight: MAX_HEIGHT, elevationBase: MIN_HEIGHT, elevationBlur: 12,
    bakeDefaults: { workers: 4 },
  };
}

// Vector feature kinds. `list` is the key in vectors.json; geometry: line (points), polygon, point.
export const VECTOR_KINDS = {
  river:     { list: 'rivers', geom: 'line', label: 'River', color: '#2F6FB0' },
  ridge:     { list: 'ridges', geom: 'line', label: 'Ridge', color: '#7A4A22' },
  road:      { list: 'roads', geom: 'line', label: 'Road', color: '#9A6A2A' },
  mainRoad:  { list: 'mainRoads', geom: 'line', label: 'Main road', color: '#6E3A12' },   // via site ids and points
  navCheck:  { list: 'navRules', geom: 'line', label: 'Nav check', color: '#2E6E5A' },    // navRules mustConnect / separate: from a to b
  lake:      { list: 'lakes', geom: 'polygon', label: 'Lake', color: '#3C7FC0' },
  island:    { list: null, geom: 'polygon', label: 'Island', color: '#6E9A4A' },     // inside lakes[i].islands
  spawnZone: { list: 'spawnZones', geom: 'polygon', label: 'Spawn zone', color: '#B0402A' },
  barrier:   { list: 'navRules', geom: 'polygon', label: 'Barrier', color: '#6A1E14' },   // navRules with type 'barrier'
  site:      { list: 'sites', geom: 'point', label: 'Site', color: '#3A2A1A' },
  spawner:   { list: 'spawners', geom: 'point', label: 'Spawner', color: '#C0302A' },
  label:     { list: 'labels', geom: 'point', label: 'Label', color: '#4A3520' },
  peak:      { list: 'peaks', geom: 'point', label: 'Peak', color: '#5A3B22' },
  crossing:  { list: 'crossings', geom: 'point', label: 'Crossing', color: '#2A5A8A' },
};

export const RIVER_DEFAULTS = { major: { width: 8, depth: 2.5 }, stream: { width: 3, depth: 0.8 } };
export const RIDGE_DEFAULTS = { height: 30, width: 24 };
export const SITE_PREFABS = ['village', 'town', 'rocktown', 'lumbercamp', 'charcoal'];
export const PREFAB_LABELS = { village: 'village (small circle)', town: 'town (black dot)', rocktown: 'rock town', lumbercamp: 'lumber camp (Dřevorubecký tábor)', charcoal: "charcoal burners' camp (Milířiště)" };
export const SHELTERS = ['hut', 'tent', 'both'], KILNS = [3, 4, 5];
export const NAV_CHECKS = [['mustConnect', 'must connect (a way there exists)'], ['separate', 'separate (no way but by …)']];
export const LABEL_KINDS = ['region', 'mountains', 'forest', 'river', 'lake', 'place'];

export function emptyVectors() {
  return {
    version: 1, world: [...WORLD],
    rivers: [], lakes: [], ridges: [], roads: [],
    autoRoads: { linksPerVillage: 2, maxLength: 260, class: 'path' },
    crossings: [], mainRoads: [], navRules: [], peaks: [], sites: [], spawnZones: [], spawners: [], labels: [],
  };
}

// Fill in missing lists (an older or hand-written file), keep everything unknown as it is.
export function normalizeVectors(v) {
  const out = { ...emptyVectors(), ...(v && typeof v === 'object' ? v : {}) };
  for (const k of Object.keys(emptyVectors())) if (Array.isArray(emptyVectors()[k]) && !Array.isArray(out[k])) out[k] = [];
  for (const l of out.lakes) if (!Array.isArray(l.islands)) l.islands = [];
  return out;
}

// Footprint radius of a site in world units: the overlap check and the circle the editor draws (prefabs refine it in step 4).
// overrides of the automatic crossings; a stoneBridge is the one crossing of a town on both banks (site params riverMode: "bothBanks"),
// a village on both banks always has a ford
export const CROSSING_TYPES = ['ford', 'bridge', 'stoneBridge', 'none'];

export { isCamp, siteRadius };

// A stable id from a name: lower case ASCII, diacritics removed, words joined by '-' (Brod nad Šumnou → brod-nad-sumnou).
export function slug(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}
export function uniqueId(base, taken) {
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

// Every id used in the vectors (features and islands), for unique ids and the duplicate check.
export function allIds(v) {
  const ids = [];
  for (const k of Object.values(VECTOR_KINDS)) if (k.list) for (const f of v[k.list] || []) if (f.id) ids.push(f.id);
  for (const l of v.lakes || []) for (const i of l.islands || []) if (i.id) ids.push(i.id);
  return ids;
}

export const round1 = x => Math.round(x * 10) / 10;
