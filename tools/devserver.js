// Local development server for the game and the data tables editor (DESIGN.md §28.4, data/README.md).
// Built-in Node modules only, no npm packages. Started by spustit.bat / tabulky.bat, or by hand:
//   node tools/devserver.js            (port 3000; another port: node tools/devserver.js 3001, or PORT=3001)
//   node tools/devserver.js --version  prints this file's version (below) and exits
//   node tools/devserver.js --check [port]   asks the server on that port (default 3000) and exits with
//       0: this dev server, up to date · 1: this dev server, but an OLDER version (started before this file changed: restart it)
//       2: another program answers there (not this dev server) · 3: nothing listens there. The .bat files use it.
// - The version is a short SHA-1 of this file's content when the server started. A server keeps running the code it started
//   with, so after this file changes (a new API) it must be restarted; the .bat files, the map editor and the data tables
//   compare /api/ping's version with the file on disk and say so (src/utils/devserverCheck.js).
// - Serves the project folder as static files (like `npx serve`), with the right MIME types and no caching.
//   Each response carries X-File-Mtime: the file's modification time in ms (the editor's "changed meanwhile" check).
// - GET  /api/ping              → { ok: true, server: 'devserver', version } (the editors enable editing only when this answers)
// - PUT  /api/data/<file>       → saves a data file. Body: JSON { text, mtime?, force? }.
//     Only files that already exist directly in /data with the .csv or .json extension (no paths, no "..").
//     When `mtime` is given and the file on disk has another modification time, nothing is written and the answer is
//     409 { ok: false, error: 'changed', mtime } unless `force` is true.
//     Saving: the current file is copied to data/backup/<file>.<timestamp> (the last 10 per file are kept), the new content is
//     written to a temp file in /data and renamed over the original (atomic replace). CSV is always UTF-8 with BOM; JSON must
//     parse. Answer: { ok: true, file, mtime, size, backup } or { ok: false, error: <the real error message>, code }.
// - GET  /api/results[?prefix=balance_] → { ok: true, files: [...] }: saved runs in tools/results/, newest first: the world-size
//     benchmark's worldbench_*.json (default), or with prefix=balance_ the balance test's balance_*.json (tools/balance.js)
// - PUT  /api/results/<file>    → saves a benchmark result (tools/worldbench.html). Body: JSON { text }. Only files named
//     worldbench_*.json / worldbench_*.csv directly in tools/results/ (created when missing); JSON must parse. The regression
//     check (src/debug/regress.js, index.html?regress=<label>) saves regress_*.json the same way and regress_*.png as { base64 }.
// - GET  /api/layers            → { ok: true, files: [{ file, size, mtime }] }: the map layers in layers/ (ARCHITECTURE-WORLD.md §3)
// - PUT  /api/layers/<file>     → saves a map layer (tools/mapeditor.html). Only the whitelisted names (the 5 layer PNGs,
//     vectors.json, project.json); body { base64, mtime?, force? } for a PNG (must be a PNG), { text, mtime?, force? } for JSON
//     (must parse). Same conflict check (409), backup (layers/backup/, last 10 per file) and atomic replace as /api/data;
//     layers/ is created when missing.
// - GET  /api/bake[?target=map] → { ok: true, target, status: { state, why }, job }: is the baked world up to date (tools/bake/bake.js --status, in a
//     process of its own, so it always sees the files as they are): state ok | missing | outdated | partial | damaged. job: the bake running now, or
//     the last one: { target, percent, text, done, ok, log }. target "game" (default): CONFIG.world.layers → world/, what the game loads;
//     "map": layers/ → world-map/, the map editor's bakes. With ?job=1 only the job is answered (quick: for following the progress).
// - POST /api/bake              → starts a bake. Body: JSON { target?, regions?: [[rx, rz], …] } (Content-Type application/json). Answer 202 { ok, job };
//     409 while another bake runs.
// Security: listens on 127.0.0.1 only, and the API answers only requests whose Host is localhost / 127.0.0.1.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const BACKUP = path.join(DATA, 'backup');
const RESULTS = path.join(ROOT, 'tools', 'results');
const LAYERS = path.join(ROOT, 'layers');
const LAYER_BACKUP = path.join(LAYERS, 'backup');
const LAYER_FILES = new Set(['elevation.png', 'relief.png', 'forest.png', 'ground.png', 'clear.png', 'vectors.json', 'project.json']);
const KEEP_BACKUPS = 10;
const MAX_BODY = 8 * 1024 * 1024;
const HOST = '127.0.0.1';
const VERSION = crypto.createHash('sha1').update(fs.readFileSync(__filename)).digest('hex').slice(0, 12);   // this file's content
const ARGS = process.argv.slice(2);
const PORT = Number(ARGS.find(a => /^\d+$/.test(a)) || process.env.PORT || 3000);

/* ---------- --version, --check [port] (no server is started) ---------- */
if (ARGS.includes('--version')) { console.log(VERSION); process.exit(0); }
if (ARGS.includes('--check')) {
  const req = http.get({ host: HOST, port: PORT, path: '/api/ping', headers: { Host: `localhost:${PORT}` }, timeout: 2000 }, res => {
    let body = ''; res.setEncoding('utf8'); res.on('data', c => body += c);
    res.on('end', () => {
      let j = null; try { j = JSON.parse(body); } catch { /* not JSON: another server */ }
      if (!j || j.server !== 'devserver') { console.log(`Port ${PORT}: another program answers there (not this game's dev server), so saving will not work.`); process.exit(2); }
      if (j.version === VERSION) process.exit(0);
      console.log(`The dev server on port ${PORT} is an OLDER version (${j.version || 'without a version'}; tools/devserver.js is now ${VERSION}).`);
      console.log('It keeps running the code it was started with, so saving may fail (e.g. "unknown API").');
      console.log('Restart it: close its window (or press Ctrl+C in it), then run this file again.');
      process.exit(1);
    });
  });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', e => { if (e.code === 'ECONNREFUSED') process.exit(3); console.log(`Port ${PORT}: no answer from the server there (${e.message}).`); process.exit(2); });
  return;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.map': 'application/json; charset=utf-8',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
const fail = (res, status, error, code) => sendJson(res, status, { ok: false, error, ...(code ? { code } : {}) });
const localHost = req => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
const stamp = (d = new Date(), p = (n, w = 2) => String(n).padStart(w, '0')) =>   // local time, 2026-12-12_22-15-03-123 (sorts by time)
  `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`;

/* ---------- static files ---------- */
function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return fail(res, 400, 'bad URL'); }
  let file = path.join(ROOT, path.normalize(rel));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return fail(res, 403, 'outside the project folder');
  fs.stat(file, (err, st) => {
    if (!err && st.isDirectory()) { file = path.join(file, 'index.html'); return fs.stat(file, (e2, st2) => e2 ? notFound(res) : send(file, st2)); }
    if (err && !path.extname(file)) return fs.stat(file + '.html', (e2, st2) => e2 ? notFound(res) : send(file + '.html', st2));   // /tables → tables.html
    if (err) return notFound(res);
    send(file, st);
  });
  function send(f, st) {
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size,
      'Cache-Control': 'no-cache', 'Last-Modified': st.mtime.toUTCString(), 'X-File-Mtime': String(Math.floor(st.mtimeMs)),
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(f).on('error', () => res.destroy()).pipe(res);
  }
}
function notFound(res) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); }

/* ---------- saving a data file ---------- */
// the whitelist: a bare file name with .csv / .json that already exists directly in /data
function dataFile(name) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*\.(csv|json)$/i.test(name) || name.includes('..')) return null;
  const file = path.join(DATA, name);
  if (path.dirname(file) !== DATA) return null;
  try { return fs.statSync(file).isFile() ? file : null; } catch { return null; }
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error(`the request is larger than ${MAX_BODY} bytes`), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function pruneBackups(name, dir = BACKUP) {
  const old = fs.readdirSync(dir).filter(f => f.startsWith(name + '.')).sort();
  for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(dir, f));
}
async function saveData(req, res, name) {
  const file = dataFile(name);
  if (!file) return fail(res, 403, `"${name}" cannot be saved: only existing .csv / .json files directly in /data`);
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return fail(res, e.status || 400, e.status ? e.message : `the body is not valid JSON: ${e.message}`); }
  if (typeof body?.text !== 'string') return fail(res, 400, 'the body needs "text" (the whole file as a string)');
  const csv = /\.csv$/i.test(name);
  let text = body.text.replace(/^﻿/, '');
  if (csv) text = '﻿' + text;   // CSV: always UTF-8 with BOM (Czech Excel)
  else { try { JSON.parse(text); } catch (e) { return fail(res, 400, `${name} is not valid JSON: ${e.message}`); } }
  let tmp = null;
  try {
    const before = fs.statSync(file);
    if (body.mtime != null && !body.force && Math.floor(before.mtimeMs) !== Math.floor(Number(body.mtime)))
      return sendJson(res, 409, { ok: false, error: 'changed', mtime: Math.floor(before.mtimeMs), message: `${name} was changed on disk since it was loaded` });
    fs.mkdirSync(BACKUP, { recursive: true });
    const backup = `${name}.${stamp()}`;
    fs.copyFileSync(file, path.join(BACKUP, backup));
    pruneBackups(name);
    tmp = path.join(DATA, `.${name}.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file); tmp = null;   // atomic replace
    const after = fs.statSync(file);
    console.log(`saved data/${name} (${after.size} B, backup ${backup})`);
    sendJson(res, 200, { ok: true, file: name, mtime: Math.floor(after.mtimeMs), size: after.size, backup });
  } catch (e) {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { } }
    console.error(`saving data/${name} failed:`, e);
    fail(res, 500, e.message, e.code);
  }
}

/* ---------- map layers (tools/mapeditor.html) ---------- */
function listLayers(res) {
  const files = [];
  for (const f of LAYER_FILES) { try { const st = fs.statSync(path.join(LAYERS, f)); files.push({ file: f, size: st.size, mtime: Math.floor(st.mtimeMs) }); } catch { /* not created yet */ } }
  sendJson(res, 200, { ok: true, files });
}
async function saveLayer(req, res, name) {
  if (!LAYER_FILES.has(name)) return fail(res, 403, `"${name}" cannot be saved: only ${[...LAYER_FILES].join(', ')}`);
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return fail(res, e.status || 400, e.status ? e.message : `the body is not valid JSON: ${e.message}`); }
  const png = name.endsWith('.png');
  let bytes;
  if (png) {
    if (typeof body?.base64 !== 'string') return fail(res, 400, 'the body needs "base64" (the PNG file)');
    bytes = Buffer.from(body.base64, 'base64');
    if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504E47) return fail(res, 400, `${name} is not a PNG file`);
  } else {
    if (typeof body?.text !== 'string') return fail(res, 400, 'the body needs "text" (the whole file as a string)');
    try { JSON.parse(body.text); } catch (e) { return fail(res, 400, `${name} is not valid JSON: ${e.message}`); }
    bytes = Buffer.from(body.text, 'utf8');
  }
  const file = path.join(LAYERS, name);
  let tmp = null, backup = null;
  try {
    fs.mkdirSync(LAYERS, { recursive: true });
    const before = fs.existsSync(file) ? fs.statSync(file) : null;
    if (before && body.mtime != null && !body.force && Math.floor(before.mtimeMs) !== Math.floor(Number(body.mtime)))
      return sendJson(res, 409, { ok: false, error: 'changed', mtime: Math.floor(before.mtimeMs), message: `layers/${name} was changed on disk since it was loaded` });
    if (before) {
      fs.mkdirSync(LAYER_BACKUP, { recursive: true });
      backup = `${name}.${stamp()}`;
      fs.copyFileSync(file, path.join(LAYER_BACKUP, backup));
      pruneBackups(name, LAYER_BACKUP);
    }
    tmp = path.join(LAYERS, `.${name}.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, file); tmp = null;   // atomic replace
    const after = fs.statSync(file);
    console.log(`saved layers/${name} (${after.size} B${backup ? `, backup ${backup}` : ''})`);
    sendJson(res, 200, { ok: true, file: name, mtime: Math.floor(after.mtimeMs), size: after.size, backup });
  } catch (e) {
    if (tmp) { try { fs.unlinkSync(tmp); } catch { } }
    console.error(`saving layers/${name} failed:`, e);
    fail(res, 500, e.message, e.code);
  }
}

/* ---------- world-size benchmark results (tools/worldbench.html) ---------- */
async function saveResult(req, res, name) {
  if (!(/^worldbench_[A-Za-z0-9_.-]+\.(json|csv)$/.test(name) || /^regress_[A-Za-z0-9_.-]+\.(json|png)$/.test(name)) || name.includes('..'))
    return fail(res, 403, `"${name}" cannot be saved: only worldbench_*.json / .csv and regress_*.json / .png`);
  let body;
  try { body = JSON.parse(await readBody(req)); } catch (e) { return fail(res, e.status || 400, e.status ? e.message : `the body is not valid JSON: ${e.message}`); }
  const png = /\.png$/.test(name);
  if (png ? typeof body?.base64 !== 'string' : typeof body?.text !== 'string') return fail(res, 400, png ? 'the body needs "base64" (the PNG file)' : 'the body needs "text" (the whole file as a string)');
  if (/\.json$/.test(name)) { try { JSON.parse(body.text); } catch (e) { return fail(res, 400, `${name} is not valid JSON: ${e.message}`); } }
  try {
    fs.mkdirSync(RESULTS, { recursive: true });
    const file = path.join(RESULTS, name); fs.writeFileSync(file, png ? Buffer.from(body.base64, 'base64') : body.text, png ? undefined : 'utf8');
    console.log(`saved tools/results/${name} (${fs.statSync(file).size} B)`);
    sendJson(res, 200, { ok: true, file: `tools/results/${name}` });
  } catch (e) { fail(res, 500, e.message, e.code); }
}
function listResults(res, prefix) {
  const pre = prefix === 'balance_' ? 'balance_' : 'worldbench_';
  let files = [];
  try { files = fs.readdirSync(RESULTS).filter(f => f.startsWith(pre) && f.endsWith('.json')).sort().reverse(); } catch { /* no results yet */ }
  sendJson(res, 200, { ok: true, files });
}

/* ---------- baking the world (tools/bake/bake.js) ---------- */
const BAKE = path.join(ROOT, 'tools', 'bake', 'bake.js'), BAKE_TARGETS = { game: [], map: ['--layers', 'layers', '--out', 'world-map'] };
let bakeJob = null;
function runBake(args, onLine = () => {}) {   // → { code, out: [lines] }
  return new Promise(resolve => {
    const p = spawn(process.execPath, [BAKE, ...args], { cwd: ROOT, windowsHide: true }), out = []; let rest = '';
    const eat = d => { rest += d; const l = rest.split(/\r?\n/); rest = l.pop(); for (const s of l) { out.push(s); onLine(s); } };
    p.stdout.setEncoding('utf8').on('data', eat); p.stderr.setEncoding('utf8').on('data', eat);
    p.on('error', e => { out.push(e.message); resolve({ code: -1, out }); });
    p.on('close', code => { if (rest) { out.push(rest); onLine(rest); } resolve({ code, out }); });
  });
}
async function bakeStatus(res, target, jobOnly) {
  if (!Object.hasOwn(BAKE_TARGETS, target)) return fail(res, 400, `no bake target "${target}" (game, map)`);
  if (jobOnly) return sendJson(res, 200, { ok: true, target, job: bakeJob });
  const R = await runBake([...BAKE_TARGETS[target], '--status', '--json']); let status = null;
  for (const l of R.out) { try { const j = JSON.parse(l); if (j?.state) status = { state: j.state, why: j.why || [] }; } catch { /* another line */ } }
  if (!status) return fail(res, 500, R.out.join('\n') || 'tools/bake/bake.js --status gave no answer');
  sendJson(res, 200, { ok: true, target, status, job: bakeJob });
}
async function startBake(req, res) {
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return fail(res, 415, 'the body must be application/json');
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); } catch (e) { return fail(res, e.status || 400, e.status ? e.message : `the body is not valid JSON: ${e.message}`); }
  const target = body?.target ?? 'game', regions = body?.regions ?? [];
  if (!Object.hasOwn(BAKE_TARGETS, target)) return fail(res, 400, `no bake target "${target}" (game, map)`);
  if (!Array.isArray(regions) || regions.length > 256 || !regions.every(r => Array.isArray(r) && r.length === 2 && r.every(n => Number.isInteger(n) && n >= 0 && n < 1000))) return fail(res, 400, 'regions: a list of [rx, rz]');
  if (bakeJob && !bakeJob.done) return sendJson(res, 409, { ok: false, error: 'a bake is running already', job: bakeJob });
  const job = bakeJob = { target, regions, percent: 0, text: 'starting', done: false, ok: null, log: [] };
  runBake([...BAKE_TARGETS[target], ...regions.flatMap(r => ['--region', r.join(',')]), '--progress'], l => {
    const m = /^@@ (\d+) (.*)$/.exec(l); if (m) { job.percent = +m[1]; job.text = m[2]; } else if (l.trim()) job.log.push(l);
  }).then(R => { job.done = true; job.ok = R.code === 0; if (job.ok) job.percent = 100; job.text = job.log.at(-1) || ''; console.log(`bake (${target}): ${job.text}`); });
  sendJson(res, 202, { ok: true, job });
}

/* ---------- the server ---------- */
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  if (p.startsWith('/api/')) {
    if (!localHost(req)) return fail(res, 403, 'the API answers only localhost');
    if (p === '/api/ping' && req.method === 'GET') return sendJson(res, 200, { ok: true, server: 'devserver', version: VERSION, data: '/data' });
    if (p === '/api/results' && req.method === 'GET') return listResults(res, url.searchParams.get('prefix'));
    const rm = /^\/api\/results\/([^/]+)$/.exec(p);
    if (rm) {
      if (req.method !== 'PUT') { res.setHeader('Allow', 'PUT'); return fail(res, 405, 'use PUT to save a result'); }
      let name; try { name = decodeURIComponent(rm[1]); } catch { return fail(res, 400, 'bad file name'); }
      return saveResult(req, res, name).catch(e => fail(res, 500, e.message, e.code));
    }
    if (p === '/api/bake') {
      if (req.method === 'GET') return bakeStatus(res, url.searchParams.get('target') || 'game', url.searchParams.has('job')).catch(e => fail(res, 500, e.message, e.code));
      if (req.method === 'POST') return startBake(req, res).catch(e => fail(res, 500, e.message, e.code));
      res.setHeader('Allow', 'GET, POST'); return fail(res, 405, 'use GET for the state, POST to bake');
    }
    if (p === '/api/layers' && req.method === 'GET') return listLayers(res);
    const lm = /^\/api\/layers\/([^/]+)$/.exec(p);
    if (lm) {
      if (req.method !== 'PUT') { res.setHeader('Allow', 'PUT'); return fail(res, 405, 'use PUT to save a layer'); }
      let name; try { name = decodeURIComponent(lm[1]); } catch { return fail(res, 400, 'bad file name'); }
      return saveLayer(req, res, name).catch(e => fail(res, 500, e.message, e.code));
    }
    const m = /^\/api\/data\/([^/]+)$/.exec(p);
    if (m) {
      if (req.method !== 'PUT') { res.setHeader('Allow', 'PUT'); return fail(res, 405, 'use PUT to save a data file'); }
      let name; try { name = decodeURIComponent(m[1]); } catch { return fail(res, 400, 'bad file name'); }
      return saveData(req, res, name).catch(e => fail(res, 500, e.message, e.code));
    }
    return fail(res, 404, `unknown API ${req.method} ${p}`);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, `${req.method} is not supported here`);
  serveStatic(req, res, p);
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is already in use: another server is running (close it, or open http://localhost:${PORT}).`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`Serving ${ROOT} (dev server version ${VERSION})`);
  console.log(`  game:        http://localhost:${PORT}/`);
  console.log(`  data tables: http://localhost:${PORT}/tables.html  (saving into data/, backups in data/backup/)`);
  console.log(`  map editor:  http://localhost:${PORT}/tools/mapeditor.html  (saving into layers/, backups in layers/backup/)`);
  console.log(`  benchmark:   http://localhost:${PORT}/tools/worldbench.html  (results into tools/results/)`);
  console.log('Close this window or press Ctrl+C to stop.');
});
