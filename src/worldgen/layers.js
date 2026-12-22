// A layer set (ARCHITECTURE-WORLD.md §3: layers/ for the novel's map, layers-test/ for the 256 test world): project.json,
// vectors.json and the five raster PNGs, read through a `read(name) → Uint8Array | null` function so the same code runs in the
// browser (fetch) and in Node (fs). Rasters are sampled in WORLD coordinates: a layer point (lx, lz) is the world point
// (lx · scale + origin.x, lz · scale + origin.z), where `origin` comes from project.json (default [0, 0]; the test world is centred,
// [-128, -128]) and `scale` stretches the set to another world size (the world-size benchmark). Vectors are converted the same
// way; widths, depths and heights are not scaled.
import { decodePng, toChannels } from './png.js';
import { clamp, lerp } from '../utils/math.js';
import { siteRadius } from '../sites/siteRadius.js';
import { autoRoads } from './autoRoads.js';

export const RASTERS = [
  { id: 'elevation', file: 'elevation.png', channels: 1 }, { id: 'relief', file: 'relief.png', channels: 1 },
  { id: 'forest', file: 'forest.png', channels: 4 }, { id: 'ground', file: 'ground.png', channels: 1 }, { id: 'clear', file: 'clear.png', channels: 1 },
];
// ground.png classes (layers/README.md)
export const GROUND = { meadow: 0, field: 1, heath: 2, marsh: 3, sandstone: 4, greyRock: 5, sand: 6, redRock: 7, volcanic: 8, snow: 9 };

const json = bytes => bytes ? JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, '')) : null;

export async function readLayerSet(read, inflate, opts = {}) {
  const project = json(await read('project.json'));
  if (!project) throw new Error('project.json is missing');
  const vectors = json(await read('vectors.json')) || {};
  const [W, H] = project.world, ppu = project.pxPerUnit ?? .5, pw = Math.round(W * ppu), ph = Math.round(H * ppu), rasters = {}, problems = [];
  for (const def of RASTERS) {
    const bytes = await read(def.file);
    let data = new Uint8Array(pw * ph * def.channels);
    if (bytes) {
      const img = await decodePng(bytes, inflate), src = toChannels(img, def.channels);
      if (img.width === pw && img.height === ph) data = src;
      else { problems.push(`${def.file} is ${img.width} × ${img.height}, resampled to ${pw} × ${ph}`);
        for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) { const sx = Math.min(img.width - 1, Math.floor((x + .5) * img.width / pw)), sy = Math.min(img.height - 1, Math.floor((y + .5) * img.height / ph));
          for (let c = 0; c < def.channels; c++) data[(y * pw + x) * def.channels + c] = src[(sy * img.width + sx) * def.channels + c]; } }
    }
    rasters[def.id] = { w: pw, h: ph, ch: def.channels, data, present: !!bytes };
  }
  return makeLayerSet(project, vectors, rasters, { ...opts, problems });
}

export function makeLayerSet(project, vectors, rasters, { worldSize = null, problems = [] } = {}) {
  const [W, H] = project.world, scale = worldSize ? worldSize / W : 1, [ox, oz] = (project.origin || [0, 0]).map(v => v * scale);
  const upp = 1 / (project.pxPerUnit ?? .5) * scale;   // world units per pixel
  const P = p => ({ x: p[0] * scale + ox, z: p[1] * scale + oz });
  // bilinear between pixel centres; channel c; result 0…1
  const value = (id, x, z, c = 0) => {
    const R = rasters[id], fx = clamp((x - ox) / upp - .5, 0, R.w - 1.0001), fz = clamp((z - oz) / upp - .5, 0, R.h - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, ch = R.ch, d = R.data, a = (j * R.w + i) * ch + c;
    return lerp(lerp(d[a], d[a + ch], u), lerp(d[a + R.w * ch], d[a + R.w * ch + ch], u), v) / 255;
  };
  // the share of class `cls` around (x, z): bilinear over the four nearest pixels (a soft edge one pixel wide)
  const classWeight = (id, cls, x, z) => {
    const R = rasters[id], fx = clamp((x - ox) / upp - .5, 0, R.w - 1.0001), fz = clamp((z - oz) / upp - .5, 0, R.h - 1.0001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, d = R.data, a = j * R.w + i;
    const q = k => d[k] === cls ? 1 : 0; return lerp(lerp(q(a), q(a + 1), u), lerp(q(a + R.w), q(a + R.w + 1), u), v);
  };
  const classAt = (id, x, z) => { const R = rasters[id], i = clamp(Math.floor((x - ox) / upp), 0, R.w - 1), j = clamp(Math.floor((z - oz) / upp), 0, R.h - 1); return R.data[j * R.w + i]; };
  const V = vectors, arr = a => Array.isArray(a) ? a : [];
  const via = t => Array.isArray(t) ? P(t) : String(t);
  const norm = {
    rivers: arr(V.rivers).map(r => ({ ...r, cls: r.class || 'stream', pts: arr(r.points).map(p => ({ ...P(p), w: p[2] ?? 4, d: p[3] ?? 1 })) })).filter(r => r.pts.length >= 2),
    lakes: arr(V.lakes).map(l => ({ ...l, level: l.level ?? 2, poly: arr(l.polygon).map(P), islands: arr(l.islands).map(s => ({ ...s, poly: arr(s.polygon).map(P) })), reeds: arr(l.reeds).map(r => ({ ...P(r), angle: r[2] ?? 0 })) })).filter(l => l.poly.length >= 3),
    ridges: arr(V.ridges).map(r => ({ ...r, pts: arr(r.points).map(p => ({ ...P(p), h: p[2] ?? 10, w: (p[3] ?? 20) * scale })) })).filter(r => r.pts.length >= 2),
    roads: arr(V.roads).map(r => ({ ...r, cls: r.class || 'path', via: arr(r.via).map(via) })),
    mainRoads: arr(V.mainRoads).map(r => ({ ...r, cls: r.class || 'road', via: arr(r.via).map(via) })),
    crossings: arr(V.crossings).map(c => ({ ...c, at: P(c.at) })),
    peaks: arr(V.peaks).map(p => ({ ...p, ...P([p.x, p.z]) })),
    sites: arr(V.sites).map(s => ({ ...s, ...P([s.x, s.z]), params: s.params || {} })),
    labels: arr(V.labels).map(l => ({ ...l, ...P([l.x, l.z]) })),
    spawnZones: arr(V.spawnZones).map(s => ({ ...s, poly: arr(s.polygon).map(P) })),
    navRules: arr(V.navRules).map(n => ({ ...n, ...(n.polygon ? { poly: arr(n.polygon).map(P) } : {}), ...(n.a != null ? { a: via(n.a) } : {}), ...(n.b != null ? { b: via(n.b) } : {}), gates: arr(n.gates).map(via), unless: arr(n.unless).map(via) })),
  };
  // a drawn road (its points are places, not names) that ends on a settlement or a work camp is that site's road: it comes in by its gate or its way in
  for (const r of [...norm.roads, ...norm.mainRoads]) for (const i of [0, r.via.length - 1]) { const p = r.via[i]; if (!p || typeof p === 'string') continue;
    const s = norm.sites.find(s => s.prefab !== 'rocktown' && Math.hypot(s.x - p.x, s.z - p.z) < siteRadius(s)); if (s && typeof r.via[i ? i - 1 : 1] !== 'string') r.via[i] = s.id; }
  norm.roads.push(...autoRoads(norm, V.autoRoads));   // the village links the set asks for, as if they had been drawn
  return { project, vectors, rasters, problems, scale, origin: [ox, oz], size: [W * scale, H * scale], upp, value, classWeight, classAt, V: norm,
    site: id => norm.sites.find(s => s.id === id) || null, crossing: id => norm.crossings.find(c => c.id === id) || null };
}

// Readers: a base URL in the browser (fetch; a missing file is null), a folder in Node (fs, passed in so this module has no Node imports).
export const fetchReader = base => async name => { const r = await fetch(new URL(name, base), { cache: 'no-cache' }); if (r.status === 404) return null; if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`); return new Uint8Array(await r.arrayBuffer()); };
