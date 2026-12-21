// Regression check of the world (DESIGN.md §19.8): run by opening the game with ?regress=<label>[&against=<label>].
// Right after boot, before the first frame of play, it fingerprints everything the world is made of and photographs it from
// fixed views, so a refactor that must not change the world (ARCHITECTURE-WORLD.md §10, "same world, same look") can be proved:
// - data: a hash of every world array (heights, refined shore cells, masks, shore field, colours, rock faces, the walk grid and
//   the mount room), the ford stones, the map image's pixels, every entity's position, and the next number of the world's `rand`
//   stream (the same count of draws);
// - scene: a hash of every drawable object (geometry attributes, index, instance matrices and colours, world matrix, material);
// - programs: a hash of the source of every compiled shader program;
// - views: 12 screenshots at 1280 × 720 from fixed camera targets and zooms (time 0, nothing animated yet).
// Math.random is seeded in this mode (debug/regressSeed.js), so runtime randomness repeats too.
// The result is saved through the dev server as tools/results/regress_<label>.json + regress_<label>_<view>.png. With
// &against=<label> it is compared with that earlier run: every differing hash is listed, and every view is compared pixel by
// pixel with the earlier PNG. Two runs of the same code differ only by ±1 of a colour channel on a few hundred water pixels
// (GPU noise), so a view within ±1 counts as the same (`ok`); `identical` means bit for bit. The report goes to the console,
// tools/results/regress_<label>_vs_<against>.json and window.regressResult; the game then starts as usual.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { rand } from '../utils/random.js';
import { randomCalls } from './regressSeed.js';
import { HALF } from '../world/constants.js';
import { BRIDGES, FORDS, LAKE, reedPos } from '../world/layout.js';
import { LAYERS } from '../world/landform.js';
import { TV } from '../world/heightmap.js';
import { FH, TFM, TH, TPM, TRD, TRS, shoreCell } from '../world/heightmap.js';
import { SDF, SREED } from '../world/shoreline.js';
import { VCOL } from '../world/terrain.js';
import { RW, TCUT, WV, rockCell } from '../world/rockFaces.js';
import { GN, blocked, mountFree, occupied } from '../nav/grid.js';
import { updateCamera } from '../camera/camera.js';
import { updateShadowCamera } from '../world/lighting.js';

const VW = 1280, VH = 720;

function hashBytes(view, h = 0x811c9dc5) {   // FNV-1a style over 32-bit words (and the tail bytes)
  const u8 = new Uint8Array(view.buffer, view.byteOffset, view.byteLength), n4 = u8.byteLength >> 2;
  const u32 = (u8.byteOffset & 3) === 0 ? new Uint32Array(u8.buffer, u8.byteOffset, n4) : new Uint32Array(u8.slice(0, n4 * 4).buffer);
  for (let i = 0; i < n4; i++) h = Math.imul(h ^ u32[i], 0x01000193);
  for (let i = n4 * 4; i < u8.byteLength; i++) h = Math.imul(h ^ u8[i], 0x01000193);
  return h >>> 0;
}
const hashNums = (nums, h) => hashBytes(new Float64Array(nums), h);   // h: the running hash to continue (omitted: a new one)
const hashStr = (s, h) => hashBytes(new TextEncoder().encode(s), h);
const hex = h => h.toString(16).padStart(8, '0');

function dataHashes({ mapImage, entities }) {
  const D = {};
  const arrays = { TH, FH, shoreCell, TPM, TRD, TRS, TFM, SDF, SREED, VCOL, RW, WV, TCUT, rockCell, blocked, occupied };
  for (const [k, a] of Object.entries(arrays)) D[k] = hex(hashBytes(a));
  for (const c of [1, 1.5, 2]) { const m = new Uint8Array(GN * GN); for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) m[j * GN + i] = mountFree(i, j, c) ? 1 : 0; D[`mountFree${c}`] = hex(hashBytes(m)); }
  D.fordStones = hex(hashStr(JSON.stringify(FORDS.map(F => F.stones || []))));
  { const c = mapImage.canvas, g = c.getContext('2d'); D.mapImage = hex(hashBytes(g.getImageData(0, 0, c.width, c.height).data)); }
  const ents = entities.all().map(e => [e.id, e.x, e.z, e.y, e.rot]); D.entities = hex(hashStr(JSON.stringify(ents))); D.entityCount = entities.count;
  return { D, ents };
}

function sceneHashes(scene) {
  scene.updateMatrixWorld(true);
  const out = {}, seen = new Map();
  scene.traverse(o => {
    if (!o.geometry && !o.isSprite) return;
    let h = 0x811c9dc5;
    const g = o.geometry;
    if (g) { for (const [name, a] of Object.entries(g.attributes)) { h = hashBytes(new Uint8Array([...name].map(c => c.charCodeAt(0))), h); h = hashBytes(a.isInterleavedBufferAttribute ? a.data.array : a.array, h); }
      if (g.index) h = hashBytes(g.index.array, h);
      h = hashNums([g.drawRange.start, g.drawRange.count === Infinity ? -1 : g.drawRange.count], h); }
    if (o.isInstancedMesh) { h = hashBytes(o.instanceMatrix.array, h); if (o.instanceColor) h = hashBytes(o.instanceColor.array, h); h = hashNums([o.count], h); }
    h = hashBytes(new Float64Array(o.matrixWorld.elements), h);
    const mats = [].concat(o.material || []);
    h = hashStr(mats.map(m => `${m.type}|${m.name}|${m.color?.getHexString?.() ?? ''}|${m.opacity}|${m.transparent}|${m.visible}`).join(',') + `|${o.visible}|${o.renderOrder}|${o.castShadow}|${o.receiveShadow}`, h);
    let path = o.type + ':' + (o.name || o.userData?.system || ''); { let p = o.parent; while (p && p !== scene) { path = (p.name || p.type) + '/' + path; p = p.parent; } }
    const n = (seen.get(path) || 0) + 1; seen.set(path, n);
    out[`${path}#${n}`] = hex(h >>> 0);
  });
  return out;
}

// per 32-unit chunk (8 × 8 in the 256 world): which parts of the world a change touched (heights, colours, masks, walk grid)
function chunkHashes() {
  const out = {}, CS = 32, n = Math.ceil(HALF * 2 / CS);
  const vert = { TH, VCOL, TPM, TFM }, cell = { blocked, occupied };
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) { const k = `${cx},${cz}`, parts = [];
    for (const [name, A] of Object.entries(vert)) { const st = A.length / (TV * TV), v = [];
      for (let j = cz * CS; j <= Math.min(TV - 1, (cz + 1) * CS); j++) for (let i = cx * CS; i <= Math.min(TV - 1, (cx + 1) * CS); i++) for (let s = 0; s < st; s++) v.push(A[(j * TV + i) * st + s]);
      parts.push(name + ':' + hex(hashNums(v))); }
    for (const [name, A] of Object.entries(cell)) { const v = [];
      for (let j = cz * CS; j < Math.min(GN, (cz + 1) * CS); j++) for (let i = cx * CS; i < Math.min(GN, (cx + 1) * CS); i++) v.push(A[j * GN + i]);
      parts.push(name + ':' + hex(hashNums(v))); }
    out[k] = parts.join(' '); }
  return out;
}

function views() {   // fixed camera targets: the world's features close up, then the whole world from 4 sides at the minimum zoom
  const site = id => LAYERS.site(id) || { x: 0, z: 0 }, R = site('radim'), L = site('lhota'), T = site('rocktown');
  const moat = { x: L.x - 39.682, z: L.z + 29.643 };   // the middle of Lhota's moat at step 3 (ring angle 2.5): the same spot for the comparison
  const reeds = reedPos(6, 1), B = BRIDGES[0] || { cx: 0, cz: 0 }, F = FORDS[0] || { cx: 0, cz: 0 };
  const v = [
    ['radim', R.x, R.z, 1], ['ford', F.cx, F.cz, 1.6], ['bridge', B.cx, B.cz, 1.6], ['lhota', L.x, L.z, .8],
    ['moat', moat.x, moat.z, 1.6], ['reeds', reeds.x, reeds.z, 1.6], ['rocktown', T.x, T.z, 1], ['lake', LAKE.x, LAKE.z, .8]];
  const q = HALF * .45;
  for (const [n, x, z] of [['nw', -q, -q], ['ne', q, -q], ['sw', -q, q], ['se', q, q]]) v.push(['overview-' + n, x, z, CONFIG.view.zoomMin]);
  return v.map(([name, x, z, zoom]) => ({ name, x, z, zoom }));
}

async function shoot(ctx, sun, groundY, list) {
  const { renderer, scene, camera } = ctx, gl = renderer.getContext();
  const size = renderer.getSize(new THREE.Vector2()), pr = renderer.getPixelRatio();
  const saved = { left: camera.left, right: camera.right, top: camera.top, bottom: camera.bottom, zoom: camera.zoom };
  renderer.setPixelRatio(1); renderer.setSize(VW, VH, false);
  const h = CONFIG.view.height, a = VW / VH; Object.assign(camera, { left: -h * a / 2, right: h * a / 2, top: h / 2, bottom: -h / 2 });
  const rig = { camera, target: new THREE.Vector3(), zoomTarget: 1 }, focus = new THREE.Vector3(), shots = [];
  const cv = document.createElement('canvas'); cv.width = VW; cv.height = VH; const g2 = cv.getContext('2d');
  for (const V of list) {
    camera.zoom = rig.zoomTarget = V.zoom; camera.updateProjectionMatrix();
    focus.set(V.x, 0, V.z); focus.y = groundY(V.x, V.z); updateCamera(rig, 0, focus, true); updateShadowCamera(sun, focus);
    renderer.render(scene, camera);
    const px = new Uint8Array(VW * VH * 4); gl.readPixels(0, 0, VW, VH, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const img = g2.createImageData(VW, VH);   // flip rows: GL reads bottom-up
    for (let y = 0; y < VH; y++) img.data.set(px.subarray((VH - 1 - y) * VW * 4, (VH - y) * VW * 4), y * VW * 4);
    g2.putImageData(img, 0, 0);
    shots.push({ ...V, hash: hex(hashBytes(img.data)), pixels: img.data, png: cv.toDataURL('image/png') });
  }
  renderer.setPixelRatio(pr); renderer.setSize(size.x, size.y); Object.assign(camera, saved); camera.updateProjectionMatrix();
  return shots;
}

function programHashes(renderer) {   // the source of every compiled shader program (exact: the pixel check allows ±1 of GPU noise)
  const gl = renderer.getContext(), out = {};
  for (const P of renderer.info.programs || []) {
    const src = gl.getAttachedShaders(P.program).map(sh => gl.getShaderSource(sh)).sort().join('\n//----\n');
    const k = P.name || 'program'; out[k] = [...(out[k] || []), hex(hashStr(src))].sort();
  }
  for (const k of Object.keys(out)) out[k] = out[k].join(',');
  return out;
}

async function put(name, body) {
  const r = await fetch(`api/results/${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (!r.ok || !j.ok) throw new Error(`saving ${name}: ${j.error || r.status}`);
}
const loadPixels = src => new Promise((res, rej) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0); res(g.getImageData(0, 0, im.width, im.height).data); }; im.onerror = () => rej(new Error('cannot load ' + src)); im.src = src; });

// extra close-ups (?regress=<label>&shots=<site>:dx,dz,zoom;…): saved as regress_<label>_shot<i>.png for before/after pictures,
// not hashed and not compared (they do not change the result or the report)
function extraViews(spec) {
  return (spec || '').split(';').filter(Boolean).map((s, i) => { const [id, rest = ''] = s.includes(':') ? s.split(':') : ['', s], [dx = 0, dz = 0, zoom = 2] = rest.split(',').map(Number);
    const o = id ? LAYERS.site(id) || { x: 0, z: 0 } : { x: 0, z: 0 }; return { name: `shot${i + 1}`, x: o.x + dx, z: o.z + dz, zoom }; });
}

export async function runRegression(ctx, { label, against, sun, groundY, mapImage, shots: extra }) {
  const t0 = performance.now(), mathRandomCalls = randomCalls;
  const result = { label, date: new Date().toISOString(), userAgent: navigator.userAgent, ...(({ D, ents }) => ({ data: D, entities: ents }))(dataHashes({ mapImage, entities: ctx.entities })), scene: sceneHashes(ctx.scene), chunks: chunkHashes(), views: {} };
  const shots = await shoot(ctx, sun, groundY, views());
  for (const s of shots) result.views[s.name] = s.hash;
  result.programs = programHashes(ctx.renderer);
  result.data.randNext = rand();   // last: one draw from the world stream (the same count of draws before it ⇒ the same number)
  result.mathRandomCalls = mathRandomCalls;
  result.ms = Math.round(performance.now() - t0);
  if (extra) for (const s of await shoot(ctx, sun, groundY, extraViews(extra))) await put(`regress_${label}_${s.name}.png`, { base64: s.png.slice(s.png.indexOf(',') + 1) });
  await put(`regress_${label}.json`, { text: JSON.stringify(result, null, 1) });
  for (const s of shots) await put(`regress_${label}_${s.name}.png`, { base64: s.png.slice(s.png.indexOf(',') + 1) });
  const report = { label, against, ok: true, data: [], scene: [], programs: [], views: [] };
  if (against) {
    const base = await (await fetch(`tools/results/regress_${against}.json`, { cache: 'no-store' })).json();
    for (const k of new Set([...Object.keys(base.data), ...Object.keys(result.data)])) if (base.data[k] !== result.data[k]) report.data.push({ key: k, was: base.data[k], now: result.data[k] });
    for (const k of new Set([...Object.keys(base.scene), ...Object.keys(result.scene)])) if (base.scene[k] !== result.scene[k]) report.scene.push({ key: k, was: base.scene[k] ?? '(missing)', now: result.scene[k] ?? '(missing)' });
    for (const k of new Set([...Object.keys(base.programs || {}), ...Object.keys(result.programs)])) if (base.programs?.[k] !== result.programs[k]) report.programs.push({ key: k, was: base.programs?.[k] ?? '(missing)', now: result.programs[k] ?? '(missing)' });
    for (const s of shots) {
      if (base.views[s.name] === s.hash) { report.views.push({ view: s.name, same: true }); continue; }
      let diff = 0, maxD = 0;
      try { const p = await loadPixels(`tools/results/regress_${against}_${s.name}.png?t=${Date.now()}`);
        for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - s.pixels[i]), Math.abs(p[i + 1] - s.pixels[i + 1]), Math.abs(p[i + 2] - s.pixels[i + 2])); if (d) { diff++; if (d > maxD) maxD = d; } } }
      catch (e) { diff = -1; }
      report.views.push({ view: s.name, same: false, withinNoise: diff >= 0 && maxD <= 1, pixelsDiffering: diff, maxChannelDiff: maxD });   // ±1 of a colour channel: GPU noise (seen between two runs of the same code)
    }
    if (base.chunks) { report.chunks = []; for (const k of Object.keys(result.chunks)) if (base.chunks[k] !== result.chunks[k]) {
      const was = Object.fromEntries((base.chunks[k] || '').split(' ').map(s => s.split(':'))), now = Object.fromEntries(result.chunks[k].split(' ').map(s => s.split(':')));
      report.chunks.push({ chunk: k, world: k.split(',').map(v => +v * 32 - HALF), changed: Object.keys(now).filter(n => was[n] !== now[n]) }); } }
    report.identical = !report.data.length && !report.scene.length && !report.programs.length && report.views.every(v => v.same);
    report.ok = !report.data.length && !report.scene.length && !report.programs.length && report.views.every(v => v.same || v.withinNoise);
    await put(`regress_${label}_vs_${against}.json`, { text: JSON.stringify(report, null, 1) });
  }
  console.log(`[regress] ${label}${against ? ` vs ${against}: ${report.identical ? 'IDENTICAL' : report.ok ? 'SAME (pixels within ±1 GPU noise)' : 'DIFFERENT'}` : ' saved'} (${result.ms} ms, ${Object.keys(result.scene).length} scene objects, ${shots.length} views)`, report);
  window.regressResult = { result, report };
  return report;
}
