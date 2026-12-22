// The baker's own tests (ARCHITECTURE-WORLD.md §2.1): node tools/bake/test.js [--keep]
//   1  the number of workers does not matter: 1, 2, 3 and 8 give the same files, byte for byte (both precisions)
//   2  a second bake with nothing changed makes nothing
//   3  incremental: after a change in one corner only the regions it reaches are made again, and every file equals a full bake of the changed layers
//   4  --region: one region baked alone, then the rest: again the files of a full bake; the ones left over are marked stale meanwhile
//   5  reading the files back gives the world that was baked: fields, walk grid, placed objects, roads, crossings, the sites' plans, the rock's vertices
// It works on tools/bake/testLayers.js (every prefab, four regions) in a folder of its own under the system's temporary one; layers/ and world/ are not touched.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { genConfig } from '../../src/worldgen/params.js';
import { PASS_LIST, fords, plan } from '../../src/worldgen/pipeline.js';
import { chunkGrid, rockLists } from '../../src/worldgen/chunkFormat.js';
import { loadWorld, planHash, readIndex, restoreRoads } from '../../src/worldgen/baked.js';
import { RGB } from '../../src/worldgen/colors.js';
import { bake } from './bake.js';
import { writeTestLayers } from './testLayers.js';
import { gameConfig, inflate, readerOf } from './node.js';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bake-test-')), at = n => path.join(DIR, n), BAKE = fileURLToPath(new URL('./bake.js', import.meta.url)); let failed = 0; const t0 = performance.now();
const check = (ok, what, more = '') => { console.log(`${ok ? 'ok   ' : 'FAIL '} ${what}${!ok && more ? ` – ${more}` : ''}`); if (!ok) failed++; };
const run = (...args) => new Promise((resolve, reject) => { const p = spawn(process.execPath, [BAKE, ...args]); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', c => c ? reject(new Error(`bake ${args.join(' ')} → ${c}\n${out}`)) : resolve(out)); });
const files = d => Object.fromEntries(['index.json', 'coarse.bin', 'bake-cache.json', ...['regions', 'preview'].flatMap(s => fs.readdirSync(path.join(d, s)).sort().map(f => `${s}/${f}`))].map(f => [f, fs.readFileSync(path.join(d, f))]));
const differ = (a, b) => { const A = files(a), B = files(b), n = new Set([...Object.keys(A), ...Object.keys(B)]); return [...n].filter(f => !A[f] || !B[f] || !A[f].equals(B[f])); };
const madeOf = out => +/: (\d+) region files? made/.exec(out)?.[1];
const same = (a, b, what) => { const d = differ(at(a), at(b)); check(!d.length, what, d.join(', ')); };

try {
  await writeTestLayers(at('layers'));
  // a clearing painted into the south-east corner, a farm road's end moved there: the other regions stay as they are
  await writeTestLayers(at('layers2'), (V, R) => { for (let j = 200; j < 212; j++) for (let i = 236; i < 250; i++) for (let c = 0; c < 4; c++) R.forest.d[(j * R.forest.w + i) * 4 + c] = 255; });
  const L = ['--layers', at('layers')], L2 = ['--layers', at('layers2')], O = n => ['--out', at(n)];
  // the parts do not depend on each other but for these four full bakes, so they run side by side (few workers each: the cores are shared)
  await Promise.all([run(...L, ...O('w1'), '--workers', '1'), run(...L, ...O('w3'), '--workers', '3'), run(...L2, ...O('full'), '--workers', '3'), run(...L, ...O('w2'), '--workers', '2')]);
  same('w1', 'w2', '1 and 2 workers: the same files'); same('w1', 'w3', '1 and 3 workers: the same files');
  await Promise.all([
    (async () => { await run(...L, ...O('w8'), '--workers', '8'); same('w1', 'w8', '1 and 8 workers: the same files');
      check(/up to date/.test(await run(...L, ...O('w8'))), 'nothing changed: nothing made'); check(madeOf(await run(...L, ...O('w8'), '--force', '--workers', '3')) === 4, '--force makes all four regions'); same('w1', 'w8', 'made again over itself: the same files'); })(),
    (async () => { await Promise.all([run(...L, ...O('x1'), '--workers', '1', '--exact'), run(...L, ...O('x3'), '--workers', '3', '--exact')]); same('x1', 'x3', '1 and 3 workers, exact: the same files'); })(),
    (async () => { const inc = await run(...L2, ...O('w2'), '--workers', '2'); check(madeOf(inc) >= 1 && madeOf(inc) < 4, `a change in one corner: ${madeOf(inc)} of 4 regions made again`, inc); same('w2', 'full', 'incremental = a full bake of the changed layers'); })(),
    (async () => { fs.cpSync(at('w1'), at('one'), { recursive: true }); const one = await run(...L2, ...O('one'), '--region', '1,1', '--workers', '2'), index = JSON.parse(fs.readFileSync(at('one/index.json'), 'utf8'));
      check(madeOf(one) === 1 && index.regions.every(R => !R.stale), '--region of the changed corner: it alone is made, nothing is left older'); same('one', 'full', '--region = a full bake'); })(),
    (async () => { const first = await run(...L, ...O('part'), '--region', '0,1', '--workers', '2'), I = JSON.parse(fs.readFileSync(at('part/index.json'), 'utf8')); check(madeOf(first) === 1 && I.regions.filter(R => R.stale).length === 3, '--region into an empty folder: one region, three marked as not up to date'); check(/partly|only some were baked/.test(await run(...L, ...O('part'), '--status').catch(e => e.message)), '--status says that only some are baked');
      await run(...L, ...O('part'), '--workers', '2'); same('part', 'w1', 'the rest baked later: a full bake'); })()]);

  // verify.js passes the good world and finds what is wrong with a broken one
  const VERIFY = fileURLToPath(new URL('./verify.js', import.meta.url)), verify = dir => new Promise(res => { const p = spawn(process.execPath, [VERIFY, '--world', dir, '--quiet', '--no-parts']); let out = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', code => res({ code, out })); });
  const broken = async (name, spoil, find, what) => { fs.cpSync(at('w1'), at(name), { recursive: true }); spoil(at(name)); const r = await verify(at(name)); check(r.code !== 0 && find.test(r.out), `verify finds ${what}`, r.out); };
  const edit = (d, f) => { const p = path.join(d, 'index.json'), I = JSON.parse(fs.readFileSync(p, 'utf8')); f(I); fs.writeFileSync(p, JSON.stringify(I)); };
  await Promise.all([verify(at('w1')).then(r => check(r.code === 0, 'verify passes the baked test world', r.out)),
    broken('b1', d => { const f = path.join(d, 'regions/r_1_0.bin'), b = fs.readFileSync(f); b[b.length >> 1] ^= 1; fs.writeFileSync(f, b); }, /r_1_0\.bin: its checksum/, 'one wrong bit in a region file'),
    broken('b2', d => fs.unlinkSync(path.join(d, 'regions/r_0_1.bin')), /r_0_1\.bin is missing/, 'a missing region file'),
    broken('b3', d => edit(d, I => { I.vectors.navRules = [{ type: 'separate', a: 'mesto', b: 'ves-court', unless: [] }]; }), /are joined/, 'a broken "separate" rule'),
    broken('b4', d => edit(d, I => { I.vectors.navRules = [{ type: 'mustConnect', a: 'mesto', b: [400, 410] }]; }), /cannot be reached|no free ground/, 'a broken "mustConnect" rule'),
    broken('b5', d => edit(d, I => { I.vectors.navRules = [{ id: 'x', type: 'barrier', polygon: [[60, 200], [500, 200], [500, 230], [60, 230]], minHeight: 0 }]; }), /open where it should be closed/, 'a barrier that is not closed'),
    broken('b6', d => edit(d, I => { I.plan = 'other'; }), /plan themselves otherwise/, 'plans that differ from the baker\'s')]);

  const cfg = genConfig(await gameConfig());
  for (const exact of [true, false]) { const p = exact ? 'exact' : 'compact', out = at('read-' + p), { W } = await bake({ layers: at('layers'), out, exact, workers: 2 }), read = readerOf(out), idx = await readIndex(read, cfg), R = await loadWorld({ read, inflate, cfg, index: idx, passes: PASS_LIST }), bad = [];
    const eq = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    for (const f of ['TH', 'WLV', 'TPM', 'TRD', 'TFM', 'VCOL', 'WV', 'SDF', 'SREED', 'FH', 'shoreCell', 'rockCell', ...(exact ? ['TRS', 'RW', 'TCUT'] : [])]) if (!eq(W.Wd[f], R.Wd[f])) bad.push(f);
    for (const f of ['blocked', 'occupied']) if (!eq(W.nav[f], R.nav[f])) bad.push(f); if (!eq(W.roomy, R.roomy)) bad.push('roomy');
    check(!bad.length, `${p}: every field and the walk grid read back as baked`, bad.join(', '));
    plan(R); restoreRoads(R, idx); fords(R);   // (a ford's stones are drawn again by its builder, src/sites/crossings/ford.js)
    check(planHash(R.sites) === planHash(W.sites) && idx.plan === planHash(W.sites), `${p}: the sites plan themselves the same again`);
    const plain = c => JSON.stringify(c, (k, v) => k === 'river' ? v?.id : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v); check(plain(R.paths) === plain(W.paths) && plain(R.water.crossings) === plain(W.water.crossings) && plain(R.X.list) === plain(W.X.list), `${p}: roads and crossings`);
    const tol = exact ? 0 : .025, near = (a, b) => Math.abs(a - b) <= tol, recs = w => w.instances.map(g => g.recs.map(l => l.length)); let off = 0, n = 0;
    W.instances.forEach((g, q) => g.recs.forEach((l, c) => l.forEach((r, i) => { const s = R.instances[q].recs[c][i]; n++; if (!s || s.set !== r.set || s.v !== r.v || !near(s.x, r.x) || !near(s.y, r.y) || !near(s.z, r.z) || !near(Math.cos(s.ry - r.ry), 1) || !near(s.sx, r.sx) || !near(s.sy, r.sy) || !near(s.sz, r.sz) || !r.col.every((v, k) => near(v, s.col[k])) || !near(s.rx, r.rx || 0) || !near(s.rz, r.rz || 0)) off++; })));
    check(n > 500 && !off && JSON.stringify(recs(W)) === JSON.stringify(recs(R)), `${p}: ${n} placed objects, each in its pass and chunk`, `${off} differ`);
    const { cw, ch } = chunkGrid(W.Wd), rgb = new RGB(); let verts = 0, wrong = 0; for (let cz = 0; cz < ch; cz++) for (let cx = 0; cx < cw; cx++) { const A = rockLists(W, cx, cz, 32, rgb), B = R.rockMesh[cz * cw + cx]; A.forEach((l, q) => { const m = B?.[q]; if (!!l !== !!m || (l && l.verts.length !== m.length)) { wrong++; return; } l?.verts.forEach((v, i) => { verts++; const b = m[i], f = Math.fround; if (exact ? v.some((e, c) => f(e) !== b[c]) : Math.abs(v[0] - l.at[i][0] - b[0]) > .003 || Math.abs(v[1] - b[1]) > .003 || Math.abs(v[2] - l.at[i][1] - b[2]) > .003) wrong++; }); }); }
    check(verts > 1000 && !wrong, `${p}: ${verts} vertices of the rock faces`, `${wrong} differ`); }
} catch (e) { failed++; console.error(e); }
if (process.argv.includes('--keep')) console.log('kept:', DIR); else fs.rmSync(DIR, { recursive: true, force: true });
console.log(failed ? `${failed} check${failed > 1 ? 's' : ''} failed` : `all passed (${((performance.now() - t0) / 1e3).toFixed(0)} s)`); process.exitCode = failed ? 1 : 0;
