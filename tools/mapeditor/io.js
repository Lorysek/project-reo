// Loading layers/ (static GET through the dev server) and saving through PUT /api/layers/<file> (tools/devserver.js).
import { RASTERS, LAYER_W, LAYER_H } from './format.js';
import { encodePng, decodePng, toChannels, browserDeflate, browserInflate } from './png.js';
import { devServerStatus } from '../../src/utils/devserverCheck.js';

const DIR = new URL('../layers/', location.href);

// the dev server: { server: false } or { server: true, current, version, expected } (an outdated server must be restarted)
export const ping = () => devServerStatus('/');

// Fills the raster layers in place; returns { project, vectors, mtimes, found, missing, problems }. A missing file is not an
// error: the layer starts empty and the first save creates it.
export async function loadAll(rasters) {
  const mtimes = {}, found = [], missing = [], problems = [];
  // the dev server lists what exists, so missing layers are not fetched (no 404s in the console); without it, just try
  let exists = null;
  try { const r = await fetch('/api/layers', { cache: 'no-store' }); if (r.ok) exists = new Set((await r.json()).files.map(f => f.file)); } catch { /* no dev server */ }
  const get = async file => {
    if (exists && !exists.has(file)) { missing.push(file); return null; }
    const r = await fetch(new URL(file, DIR), { cache: 'no-store' });
    if (r.status === 404) { missing.push(file); return null; }
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    const m = r.headers.get('X-File-Mtime'); if (m) mtimes[file] = Number(m);
    found.push(file);
    return r;
  };
  let project = null, vectors = null;
  const pr = await get('project.json');
  if (pr) try { project = await pr.json(); } catch (e) { problems.push(`project.json: ${e.message}`); }
  const vr = await get('vectors.json');
  if (vr) try { vectors = await vr.json(); } catch (e) { problems.push(`vectors.json is not valid JSON (${e.message}); not loaded`); delete mtimes['vectors.json']; }
  for (const def of RASTERS) {
    const r = await get(def.file);
    if (!r) continue;
    try {
      const img = await decodePng(new Uint8Array(await r.arrayBuffer()), browserInflate);
      let data = toChannels(img, def.channels);
      if (img.width !== LAYER_W || img.height !== LAYER_H) {
        problems.push(`${def.file} is ${img.width} × ${img.height}, resampled to ${LAYER_W} × ${LAYER_H}`);
        data = resample(data, img.width, img.height, def.channels);
        rasters[def.id].load(data); rasters[def.id].modified = true; continue;
      }
      rasters[def.id].load(data);
    } catch (e) { problems.push(`${def.file}: ${e.message}`); }
  }
  return { project, vectors, mtimes, found, missing, problems };
}

function resample(src, w, h, ch) {
  const out = new Uint8Array(LAYER_W * LAYER_H * ch);
  for (let y = 0; y < LAYER_H; y++) for (let x = 0; x < LAYER_W; x++) {
    const sx = Math.min(w - 1, Math.floor((x + 0.5) * w / LAYER_W)), sy = Math.min(h - 1, Math.floor((y + 0.5) * h / LAYER_H));
    for (let c = 0; c < ch; c++) out[(y * LAYER_W + x) * ch + c] = src[(sy * w + sx) * ch + c];
  }
  return out;
}

export async function encodeLayer(layer) {
  const png = await encodePng({ width: LAYER_W, height: LAYER_H, channels: layer.ch, data: layer.data }, browserDeflate);
  let s = '';
  for (let i = 0; i < png.length; i += 0x8000) s += String.fromCharCode.apply(null, png.subarray(i, i + 0x8000));
  return btoa(s);
}

// PUT one file; asks before overwriting a file that changed on disk since it was loaded. Returns the server's answer.
export async function saveFile(file, body, mtime, force = false) {
  const r = await fetch(`/api/layers/${encodeURIComponent(file)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, mtime, force }),
  });
  let res; try { res = await r.json(); } catch { throw new Error(`${file}: HTTP ${r.status}`); }
  if (r.status === 409 && !force) {
    if (!confirm(`layers/${file} was changed on disk since the editor loaded it (another editor window, git, a paint program).\n\nOverwrite it with the editor's version?`))
      throw new Error(`${file} not saved: it changed on disk (reload the page to get the new version)`);
    return saveFile(file, body, mtime, true);
  }
  if (!res.ok) throw new Error(`${file}: ${res.error || res.message || `HTTP ${r.status}`}`);
  return res;
}
