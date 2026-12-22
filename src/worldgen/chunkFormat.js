// The files of a baked world (ARCHITECTURE-WORLD.md §2.3, §2.4), written by tools/bake/ and read by the game, both through this module.
//   regions/r_<rx>_<rz>.bin   'BDRG' · u16 format · u16 rx · u16 rz · u16 chunks per side · 16 × { u32 offset, u32 length } · 16 deflated (raw) chunk records
//   a chunk record            'BDCH' · u16 format · u16 cx · u16 cz · u16 sections · the section table (20 B each) · the sections
//   coarse.bin                a container like a chunk record ('BDCO'), deflated: what the runtime needs of the whole world (load.js)
// A section holds one array: { u8 id, u8 encoding, u16 row width, f32 scale, u32 count, u32 offset, u32 length }. Two precisions:
//   exact    every number as it was generated (the 256 test world: the game loads bit for bit what it would generate), with the generator's own fields
//   compact  rounded to 8 or 16 bits (snapField); the baker rounds a field as soon as it is final, so the later passes and the checks see the rounded world
// Everything is little-endian. Pure: no three.js, no CONFIG, no compression of its own.

export const FORMAT = 1, CHUNK = 64, REGION = 4;   // units per chunk; chunks per side of a region file
export const regionFile = (rx, rz) => `regions/r_${rx}_${rz}.bin`;
export const CELL = { shore: 1, rock: 2 };         // CELLS: per terrain cell
export const NAV = { blocked: 1, occupied: 2, water: 4, ford: 8, roomy: 16, bridge: 32 };   // NAV: per walk cell

/* ---------- number encodings ---------- */
const CONST = 0, BYTES = 1, F32 = 2, F64 = 3, I16 = 4, U8 = 5, SRGB = 6;
// the 256 linear values of the 8-bit sRGB colours, and back (the nearest one)
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c < .04045 ? c * .0773993808 : Math.pow(c * .9478672986 + .0521327014, 2.4); });
const toSrgb = v => { let lo = 0, hi = 255; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (LIN[m] <= v) lo = m; else hi = m; } return v - LIN[lo] <= LIN[hi] - v ? lo : hi; };
const clampR = (v, a, b) => { v = Math.round(v); return v < a ? a : v > b ? b : v; };
// a number as the encoding stores it, and as it is read back
const Q = { [I16]: (v, k) => clampR(v * k, -32768, 32767), [U8]: (v, k) => clampR(v * k, 0, 255), [SRGB]: toSrgb };
const UQ = { [I16]: (q, k) => q / k, [U8]: (q, k) => q / k, [SRGB]: q => LIN[q] };

// the bytes of a number array split into planes (all first bytes, all second bytes …): neighbours alike → deflates well
function shuffle(A) { const b = new Uint8Array(A.buffer, A.byteOffset, A.byteLength), s = A.BYTES_PER_ELEMENT, n = A.length, out = new Uint8Array(b.length); for (let p = 0, o = 0; p < s; p++) for (let i = 0; i < n; i++) out[o++] = b[i * s + p]; return out; }
function unshuffle(b, T, n) { const A = new T(n), out = new Uint8Array(A.buffer), s = T.BYTES_PER_ELEMENT; for (let p = 0, o = 0; p < s; p++) for (let i = 0; i < n; i++) out[i * s + p] = b[o++]; return A; }
// 16-bit numbers: each against the plane through its three neighbours; 8-bit: against the one before (rows of w)
const pred16 = (q, i, w) => i % w ? i >= w ? q[i - 1] + q[i - w] - q[i - w - 1] : q[i - 1] : i >= w ? q[i - w] : 0;
const pred8 = (q, i, w) => i % w ? q[i - 1] : i >= w ? q[i - w] : 0;
function packInts(q, enc, w) {
  const n = q.length; if (enc !== I16) { const out = new Uint8Array(n); for (let i = 0; i < n; i++) out[i] = q[i] - pred8(q, i, w); return out; }
  const out = new Uint8Array(n * 2); for (let i = 0; i < n; i++) { const d = q[i] - pred16(q, i, w) & 65535, z = d << 1 & 65535 ^ (d & 32768 ? 65535 : 0); out[i] = z & 255; out[n + i] = z >> 8; } return out;
}
function unpackInts(b, enc, n, w) {
  if (enc !== I16) { const q = new Uint8Array(n); for (let i = 0; i < n; i++) q[i] = b[i] + pred8(q, i, w); return q; }
  const q = new Int16Array(n); for (let i = 0; i < n; i++) { const z = b[i] | b[n + i] << 8, d = z & 1 ? (z >> 1) ^ 65535 : z >> 1; q[i] = d + pred16(q, i, w); } return q;
}

// a section: { id, enc, w (row width), k (scale), data }
function encode({ id, enc, w = 0, k = 1, data }) {
  const n = data.length; w ||= n || 1;
  if (enc !== BYTES && n) { let same = true; const v = data[0]; for (let i = 1; i < n && same; i++) same = Object.is(data[i], v);   // one number all over
    if (same) return { id, enc: CONST, w: enc === F64 ? 8 : 4, k, n, bytes: new Uint8Array(new Float64Array([enc === I16 || enc === U8 || enc === SRGB ? UQ[enc](Q[enc](v, k), k) : v]).buffer) }; }
  if (enc === BYTES) return { id, enc, w, k, n, bytes: data };
  if (enc === F32 || enc === F64) return { id, enc, w, k, n, bytes: shuffle(enc === F32 ? data instanceof Float32Array ? data : Float32Array.from(data) : Float64Array.from(data)) };
  const q = enc === I16 ? new Int16Array(n) : new Uint8Array(n), f = Q[enc]; for (let i = 0; i < n; i++) q[i] = f(data[i], k);
  return { id, enc, w, k, n, bytes: packInts(q, enc, w) };
}
function decode({ enc, w, k, n, bytes }) {
  if (enc === BYTES) return bytes.slice(0, n);
  if (enc === CONST) return new (w === 8 ? Float64Array : Float32Array)(n).fill(new Float64Array(bytes.slice(0, 8).buffer)[0]);
  if (enc === F32 || enc === F64) return unshuffle(bytes, enc === F32 ? Float32Array : Float64Array, n);
  const q = unpackInts(bytes, enc, n, w), out = new Float32Array(n), f = UQ[enc]; for (let i = 0; i < n; i++) out[i] = f(q[i], k); return out;
}

/* ---------- containers ---------- */
const magic = s => s.charCodeAt(0) | s.charCodeAt(1) << 8 | s.charCodeAt(2) << 16 | s.charCodeAt(3) << 24;
export function packSections(tag, a, b, sections) {
  const S = sections.map(encode), head = 12 + S.length * 20, out = new Uint8Array(head + S.reduce((s, e) => s + e.bytes.length, 0)), dv = new DataView(out.buffer);
  dv.setInt32(0, magic(tag), true); [FORMAT, a, b, S.length].forEach((v, i) => dv.setUint16(4 + i * 2, v, true));
  let o = head; S.forEach((e, i) => { const p = 12 + i * 20; dv.setUint8(p, e.id); dv.setUint8(p + 1, e.enc); dv.setUint16(p + 2, Math.min(65535, e.w), true); dv.setFloat32(p + 4, e.k, true); dv.setUint32(p + 8, e.n, true); dv.setUint32(p + 12, o, true); dv.setUint32(p + 16, e.bytes.length, true); out.set(e.bytes, o); o += e.bytes.length; });
  return out;
}
// → { a, b, get(id): the numbers or null, ids }
export function readSections(tag, u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); if (u8.length < 12 || dv.getInt32(0, true) !== magic(tag)) throw new Error(`not a ${tag} record`);
  if (dv.getUint16(4, true) !== FORMAT) throw new Error(`${tag}: format ${dv.getUint16(4, true)}, this build reads ${FORMAT}`);
  const T = new Map(); for (let i = 0, n = dv.getUint16(10, true); i < n; i++) { const p = 12 + i * 20, o = dv.getUint32(p + 12, true), l = dv.getUint32(p + 16, true); if (o + l > u8.length) throw new Error(`${tag}: cut short`);
    T.set(dv.getUint8(p), { enc: dv.getUint8(p + 1), w: dv.getUint16(p + 2, true), k: dv.getFloat32(p + 4, true), n: dv.getUint32(p + 8, true), bytes: u8.subarray(o, o + l) }); }
  return { a: dv.getUint16(6, true), b: dv.getUint16(8, true), ids: [...T.keys()], sizes: Object.fromEntries([...T].map(([id, e]) => [id, e.bytes.length])), get: id => T.has(id) ? decode(T.get(id)) : null };
}
export function packRegion(rx, rz, records) {   // records: REGION² deflated chunks in rows (null: beyond the world's edge)
  const N = REGION * REGION, head = 12 + N * 8, out = new Uint8Array(head + records.reduce((s, r) => s + (r?.length || 0), 0)), dv = new DataView(out.buffer);
  dv.setInt32(0, magic('BDRG'), true); [FORMAT, rx, rz, REGION].forEach((v, i) => dv.setUint16(4 + i * 2, v, true));
  let o = head; records.forEach((r, i) => { dv.setUint32(12 + i * 8, r ? o : 0, true); dv.setUint32(16 + i * 8, r?.length || 0, true); if (r) { out.set(r, o); o += r.length; } }); return out;
}
export function readRegion(u8) {   // → { rx, rz, records: [bytes or null] }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); if (u8.length < 12 || dv.getInt32(0, true) !== magic('BDRG')) throw new Error('not a region file');
  if (dv.getUint16(4, true) !== FORMAT) throw new Error(`region file: format ${dv.getUint16(4, true)}, this build reads ${FORMAT}`);
  const records = []; for (let i = 0; i < REGION * REGION; i++) { const o = dv.getUint32(12 + i * 8, true), l = dv.getUint32(16 + i * 8, true); if (o + l > u8.length) throw new Error('region file: cut short'); records.push(l ? u8.subarray(o, o + l) : null); }
  return { rx: dv.getUint16(6, true), rz: dv.getUint16(8, true), records };
}

/* ---------- the fields of a chunk ---------- */
// per vertex (65 × 65, the edges shared with the neighbours) or per shore sample (129 × 129); c: numbers per vertex; exact: only in the exact precision
const V = 'vertex', S = 'shore';
export const FIELDS = {
  TH: { id: 1, on: V, enc: I16, k: 256 }, WLV: { id: 2, on: V, enc: I16, k: 256 }, TPM: { id: 3, on: V, enc: U8, k: 255 }, TRD: { id: 4, on: V, enc: I16, k: 16 }, TFM: { id: 5, on: V, enc: U8, k: 255 },
  VCOL: { id: 6, on: V, c: 3, enc: SRGB, k: 1 }, WV: { id: 7, on: V, enc: U8, k: 255 }, SDF: { id: 10, on: S, enc: I16, k: 1024 }, SREED: { id: 11, on: S, enc: U8, k: 255 },
  TRS: { id: 32, on: V, exact: true }, RW: { id: 33, on: V, exact: true }, TCUT: { id: 34, on: V, exact: true },
};
export const SECTION = { CELLS: 8, FH: 9, NAV: 12, ROCK: 13, ROCKN: 14, INST: 15, SITES: 16, SPAWNS: 17 };
export const SECTION_NAME = { ...Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [f.id, k])), ...Object.fromEntries(Object.entries(SECTION).map(([k, id]) => [id, k])) };
const FHK = 1024;   // the refined shore heights, against the chunk's own coarse surface (whose quarter points are whole 1/1024s): the seams stay closed

// Rounds a whole field to what the compact file holds (the refined heights FH against the coarse ones)
export function snapField(Wd, name) {
  const A = Wd[name];
  if (name === 'FH') { const { FVX, SR, NX, NZ, shoreCell } = Wd;   // (a point shared by two cells is rounded twice: the second time changes nothing)
    for (let b = 0; b < NZ; b++) for (let a = 0; a < NX; a++) if (shoreCell[b * NX + a]) for (let j = b * SR; j <= (b + 1) * SR; j++) for (let i = a * SR; i <= (a + 1) * SR; i++) {
      const k = j * FVX + i, h = coarseIn(Wd.TH, NX, SR, i, j, NZ); A[k] = h + clampR((A[k] - h) * FHK, -32768, 32767) / FHK; }
    return; }
  const f = FIELDS[name], q = Q[f.enc], u = UQ[f.enc]; for (let i = 0; i < A.length; i++) A[i] = u(q(A[i], f.k), f.k);
}
// the refined points of a chunk's shore cells, each once, in rows: fn(i, j) on its (n · SR + 1)² lattice; cells: its n × n CELLS flags
export function shorePoints(cells, n, SR, fn) {
  const w = n * SR + 1, on = new Uint8Array(w * w);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (cells[j * n + i] & CELL.shore) for (let b = 0; b <= SR; b++) on.fill(1, (j * SR + b) * w + i * SR, (j * SR + b) * w + i * SR + SR + 1);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) if (on[j * w + i]) fn(i, j);
}
// the coarse surface at a refined point of a chunk, from its own (n + 1)² heights (or of the whole world: n × m cells)
function coarseIn(TH, n, SR, i, j, m = n) {
  const a = Math.min(n - 1, i / SR | 0), b = Math.min(m - 1, j / SR | 0), u = i / SR - a, v = j / SR - b, k = b * (n + 1) + a, ha = TH[k], hd = TH[k + 1], hb = TH[k + n + 1], hc = TH[k + n + 2];
  return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
}

/* ---------- placed objects ---------- */
export const SETS = ['outcrop', 'boulder', 'bush', 'grass', 'dec', 'con', 'pine', 'birch'];   // the kinds of a record (worldgen/placement.js put)
const NUM = [r => r.x, r => r.y, r => r.z, r => r.ry, r => r.sx, r => r.sy, r => r.sz, r => r.col[0], r => r.col[1], r => r.col[2], r => r.rx || 0, r => r.rz || 0], NC = NUM.length;
const M = 16, TAU = Math.PI * 2;   // a record may stand up to M units outside its chunk (a boulder rolled down a slope)
// how the compact precision keeps the columns: [bytes, from, to]
const COLS = [[2, -M, CHUNK + M], [2, -128, 128], [2, -M, CHUNK + M], [1, 0, TAU], [2, 0, 16], [2, 0, 16], [2, 0, 16], [1, .8, 1.2], [1, .8, 1.2], [1, .8, 1.2], [1, -.32, .32], [1, -.32, .32]];
// groups: [{ pass (index in pipeline.js PASS_LIST), recs }]
function packInstances(groups, exact, x0, z0) {
  const parts = [], u32 = (...v) => parts.push(new Uint8Array(new Uint32Array(v).buffer)); u32(groups.length);
  for (const { pass, recs } of groups) { const n = recs.length; u32(pass, n);
    parts.push(Uint8Array.from(recs, r => { const s = SETS.indexOf(r.set); if (s < 0) throw new Error(`no such set of instances: ${r.set}`); return s; }), Uint8Array.from(recs, r => r.v));
    if (exact) { const A = new Float64Array(n * NC); NUM.forEach((f, c) => recs.forEach((r, i) => { A[c * n + i] = f(r); })); parts.push(shuffle(A)); continue; }
    NUM.forEach((f, c) => { const [b, lo, hi] = COLS[c], top = b === 2 ? 65535 : 255, off = c === 0 ? x0 : c === 2 ? z0 : 0, q = recs.map(r => { let v = f(r) - off; if (c === 3) v = ((v % TAU) + TAU) % TAU; return clampR((v - lo) / (hi - lo) * top, 0, top); });
      parts.push(Uint8Array.from(q, v => v & 255)); if (b === 2) parts.push(Uint8Array.from(q, v => v >> 8)); }); }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
function unpackInstances(b, exact, x0, z0) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), groups = []; let o = 0; const u32 = () => { const v = dv.getUint32(o, true); o += 4; return v; };
  for (let g = u32(); g > 0; g--) { const pass = u32(), n = u32(), set = b.subarray(o, o += n), v = b.subarray(o, o += n), C = [];
    if (exact) { const A = unshuffle(b.subarray(o, o += n * NC * 8), Float64Array, n * NC); for (let c = 0; c < NC; c++) C.push(A.subarray(c * n, (c + 1) * n)); }
    else for (let c = 0; c < NC; c++) { const [w, lo, hi] = COLS[c], off = c === 0 ? x0 : c === 2 ? z0 : 0, A = new Float64Array(n), l = b.subarray(o, o += n), h = w === 2 ? b.subarray(o, o += n) : null, top = h ? 65535 : 255; for (let i = 0; i < n; i++) A[i] = lo + (h ? l[i] | h[i] << 8 : l[i]) / top * (hi - lo) + off; C.push(A); }
    const recs = new Array(n); for (let i = 0; i < n; i++) recs[i] = { set: SETS[set[i]], v: v[i], x: C[0][i], y: C[1][i], z: C[2][i], ry: C[3][i], sx: C[4][i], sy: C[5][i], sz: C[6][i], col: [C[7][i], C[8][i], C[9][i]], rx: C[10][i], rz: C[11][i] };
    groups.push({ pass, recs }); }
  return groups;
}

/* ---------- a chunk ---------- */
// cut(A, w, i0, j0, nw, nh, c): a window of a grid as an array of its own; c numbers per point: one plane after another
function cut(A, w, i0, j0, nw, nh, c = 1) { const out = new A.constructor(nw * nh * c); if (c === 1) { for (let j = 0; j < nh; j++) out.set(A.subarray((j0 + j) * w + i0, (j0 + j) * w + i0 + nw), j * nw); return out; }
  for (let q = 0, o = 0; q < c; q++) for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) out[o++] = A[((j0 + j) * w + i0 + i) * c + q]; return out; }
function paste(A, w, i0, j0, nw, nh, src, c = 1) { if (c === 1) { for (let j = 0; j < nh; j++) A.set(src.subarray(j * nw, (j + 1) * nw), (j0 + j) * w + i0); return; }
  for (let q = 0, o = 0; q < c; q++) for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) A[((j0 + j) * w + i0 + i) * c + q] = src[o++]; }
export function chunkGrid(Wd) { const n = Math.round(CHUNK / Wd.cell), s = Math.round(CHUNK / Wd.shoreRes); return { n, s, SR: Wd.SR, cw: Math.ceil(Wd.NX / n), ch: Math.ceil(Wd.NZ / n) }; }

// W: the finished world; rock: [per mesh square of the chunk: { verts: [[x, y, z, w, r, g, b]], at: [[x, z] of the lattice] } or null] (rockLists);
// inst: [{ pass, recs }]; sites, spawns: indices into index.json's lists → the record's bytes
export function packChunk(W, cx, cz, { exact, rock, inst, sites = [], spawns = [] }) {
  const { Wd, nav } = W, { n, s, SR } = chunkGrid(Wd), i0 = cx * n, j0 = cz * n, sec = [];
  for (const [name, f] of Object.entries(FIELDS)) { if (f.exact && !exact) continue;
    const data = f.on === V ? cut(Wd[name], Wd.VNX, i0, j0, n + 1, n + 1, f.c) : cut(Wd[name], Wd.SNX, cx * s, cz * s, s + 1, s + 1), w = f.on === V ? n + 1 : s + 1;
    sec.push(exact ? { id: f.id, enc: F32, data } : { id: f.id, enc: f.enc, w, k: f.k, data }); }
  const cells = new Uint8Array(n * n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j0 + j) * Wd.NX + i0 + i; cells[j * n + i] = (Wd.shoreCell[k] ? CELL.shore : 0) | (Wd.rockCell[k] ? CELL.rock : 0); }
  if (cells.some(Boolean)) sec.push({ id: SECTION.CELLS, enc: BYTES, w: n, data: cells });
  { const fh = [], TH = exact ? null : cut(Wd.TH, Wd.VNX, i0, j0, n + 1, n + 1); shorePoints(cells, n, SR, (i, j) => { const h = Wd.FH[(j0 * SR + j) * Wd.FVX + i0 * SR + i]; fh.push(exact ? h : h - coarseIn(TH, n, SR, i, j)); });
    if (fh.length) sec.push(exact ? { id: SECTION.FH, enc: F32, data: Float32Array.from(fh) } : { id: SECTION.FH, enc: I16, k: FHK, data: fh }); }
  sec.push({ id: SECTION.NAV, enc: BYTES, w: n, data: navFlags(W, cx, cz) });
  if (rock?.some(Boolean)) { const count = rock.map(r => r ? r.verts.length : 0), P = (c, f) => { const out = []; for (const r of rock) if (r) r.verts.forEach((v, i) => out.push(f ? f(v, r.at[i]) : v[c])); return out; };
    sec.push({ id: SECTION.ROCKN, enc: F32, data: Float32Array.from(count) });
    if (exact) sec.push({ id: SECTION.ROCK, enc: F32, data: Float32Array.from([0, 1, 2, 3, 4, 5, 6].flatMap(c => P(c))) });
    else [[P(0, (v, a) => (v[0] - a[0]) * 256 + 128), U8, 1], [P(2, (v, a) => (v[2] - a[1]) * 256 + 128), U8, 1], [P(1), I16, 256], [P(3), U8, 255], [P(4), SRGB, 1], [P(5), SRGB, 1], [P(6), SRGB, 1]].forEach(([data, enc, k], i) => sec.push({ id: SECTION.ROCK + 40 + i, enc, k, data })); }
  if (inst?.some(g => g.recs.length)) sec.push({ id: SECTION.INST, enc: BYTES, data: packInstances(inst.filter(g => g.recs.length), exact, Wd.ox + cx * CHUNK, Wd.oz + cz * CHUNK) });
  if (sites.length) sec.push({ id: SECTION.SITES, enc: F32, data: Float32Array.from(sites) });
  if (spawns.length) sec.push({ id: SECTION.SPAWNS, enc: F32, data: Float32Array.from(spawns) });
  return packSections('BDCH', cx, cz, sec);
}
// a chunk's 64 × 64 walk flags
function navFlags(W, cx, cz) {
  const { nav, Wd } = W, n = Math.round(CHUNK / nav.cell), out = new Uint8Array(n * n), F = W.crossingAt;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = cx * n + i, b = cz * n + j, k = b * nav.nx + a, x = nav.atX(a), z = nav.atZ(b), c = F(x, z);
    out[j * n + i] = (nav.blocked[k] ? NAV.blocked : 0) | (nav.occupied[k] ? NAV.occupied : 0) | (Wd.heightAt(x, z) < Wd.waterLevelAt(x, z) ? NAV.water : 0) | (W.roomy[k] ? NAV.roomy : 0) | (c === 1 ? NAV.bridge : c === 2 ? NAV.ford : 0); }
  return out;
}
// The vertices of the rock meshes of one chunk, in the order `lattice` asks for them: one list per mesh square (mesh: its side in units); rgb: a colour to write into
export function rockLists(W, cx, cz, mesh, rgb) {
  const { Wd, rock } = W, n = Math.round(mesh / Wd.cell), m = CHUNK / mesh, out = [];
  for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) { const i0 = (cx * m + a) * n, j0 = (cz * m + b) * n, at = [];
    const L = rock.lattice(i0, j0, i0 + n, j0 + n, W.cfg.layout.rockFaces.subdiv, (x, z) => { at.push([x, z]); const v = rock.rockVertex(x, z, rgb); v.push(rgb.r, rgb.g, rgb.b); return v; }); out.push(L ? { verts: L.verts, at } : null); }
  return out;
}

// → { cx, cz, exact, fields: { TH: Float32Array … }, cells, FH: [numbers in shorePoints' order], nav, rock: [per mesh square: list of [x, y, z, w, r, g, b] (rel: x, z against the lattice)], inst, sites, spawns }
export function readChunk(u8, { exact, n, SR, x0, z0 }) {
  const R = readSections('BDCH', u8), out = { cx: R.a, cz: R.b, exact, fields: {}, sizes: R.sizes };
  for (const [name, f] of Object.entries(FIELDS)) { const A = R.get(f.id); if (A) out.fields[name] = A; }
  out.cells = R.get(SECTION.CELLS) || new Uint8Array(n * n); out.nav = R.get(SECTION.NAV);
  out.FH = R.get(SECTION.FH) || new Float32Array(0); if (!exact && out.FH.length) { let i = 0; const TH = out.fields.TH; shorePoints(out.cells, n, SR, (a, b) => { out.FH[i] += coarseIn(TH, n, SR, a, b); i++; }); }
  const count = R.get(SECTION.ROCKN); out.rock = null;
  if (count) { const N = count.reduce((p, q) => p + q, 0); let P;
    if (exact) { const A = R.get(SECTION.ROCK); P = [0, 1, 2, 3, 4, 5, 6].map(c => A.subarray(c * N, (c + 1) * N)); }
    else { const [dx, dz, y, w, r, g, b] = [0, 1, 2, 3, 4, 5, 6].map(i => R.get(SECTION.ROCK + 40 + i)), off = v => (v - 128) / 256; P = [dx.map(off), y, dz.map(off), w, r, g, b]; }
    let o = 0; out.rock = [...count].map(c => { const l = []; for (let i = 0; i < c; i++, o++) l.push(P.map(A => A[o])); return c ? l : null; }); }
  const I = R.get(SECTION.INST); out.inst = I ? unpackInstances(I, exact, x0, z0) : [];
  out.sites = [...(R.get(SECTION.SITES) || [])]; out.spawns = [...(R.get(SECTION.SPAWNS) || [])];
  return out;
}
// Writes a read chunk into the world's arrays (the walk grid's blocked and occupied cells, the roomy ones into W.roomy)
export function installChunk(W, c) {
  const { Wd, nav } = W, { n, s, SR } = chunkGrid(Wd), i0 = c.cx * n, j0 = c.cz * n;
  for (const [name, A] of Object.entries(c.fields)) { const f = FIELDS[name]; f.on === V ? paste(Wd[name], Wd.VNX, i0, j0, n + 1, n + 1, A, f.c) : paste(Wd[name], Wd.SNX, c.cx * s, c.cz * s, s + 1, s + 1, A); }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j0 + j) * Wd.NX + i0 + i, v = c.cells[j * n + i]; Wd.shoreCell[k] = v & CELL.shore ? 1 : 0; Wd.rockCell[k] = v & CELL.rock ? 1 : 0; }
  { let q = 0; shorePoints(c.cells, n, SR, (i, j) => { Wd.FH[(j0 * SR + j) * Wd.FVX + i0 * SR + i] = c.FH[q++]; }); }
  const m = Math.round(CHUNK / nav.cell); for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const k = (c.cz * m + j) * nav.nx + c.cx * m + i, v = c.nav[j * m + i]; nav.blocked[k] = v & NAV.blocked ? 1 : 0; nav.occupied[k] = v & NAV.occupied ? 1 : 0; W.roomy[k] = v & NAV.roomy ? 1 : 0; }
}
export { BYTES as ENC_BYTES, F32 as ENC_F32, I16 as ENC_I16 };
