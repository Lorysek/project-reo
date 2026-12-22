// The checks of a baked world (node tools/bake/verify.js, ARCHITECTURE-WORLD.md §2.1), on its files alone, for a world of any size:
//   files    index.json against what lies in the folder (missing, damaged, left over, older than the rest), every checksum, every chunk record
//   world    the plans the game will make at load are the baker's; the fields hold numbers; what was placed stands in its own chunk, on the ground
//   roads    tools/roadChecks.js: water, gates, bridges, fords, access roads
//   nav      the layer set's navRules, on foot and mounted (worldgen/navRules.js), every settlement reached from the others its roads lead to
//   spawns   on free ground, inside their zone
// verify.js adds the checks of every site and of the parts the game's builders make. No three.js.
import fs from 'node:fs';
import path from 'node:path';
import { WorldError, loadWorld, planHash, readIndex, restoreRoads } from '../../src/worldgen/baked.js';
import { CHUNK, REGION, chunkGrid, readRegion } from '../../src/worldgen/chunkFormat.js';
import { hashBytes } from '../../src/worldgen/hash.js';
import { bridgeAtIn, bridgeLocal } from '../../src/worldgen/crossings.js';
import { insidePolygon, polygon } from '../../src/worldgen/geom.js';
import { clearance } from '../../src/worldgen/nav.js';
import { checkNavRules } from '../../src/worldgen/navRules.js';
import { PASS_LIST, fords, plan } from '../../src/worldgen/pipeline.js';
import { SMALL_PREFABS } from '../../src/sites/index.js';
import { bridgeDeckY, setBridgeEnds } from '../../src/sites/crossings/stoneDeck.js';
import { checkRoads } from '../roadChecks.js';
import { inflate, readerOf } from './node.js';

// the files alone → { index, flags, bytes, files }
export async function checkFiles(dir, cfg) {
  const flags = [], read = readerOf(dir); let index;
  try { index = await readIndex(read, cfg); } catch (e) { if (!(e instanceof WorldError)) throw e; return { index: null, flags: [e.message], bytes: 0, files: 0 }; }
  const [cw, ch] = index.chunks, RW = Math.ceil(cw / REGION), RH = Math.ceil(ch / REGION), known = new Set(); let bytes = fs.statSync(path.join(dir, 'index.json')).size;
  if (cw !== index.size[0] / CHUNK || ch !== index.size[1] / CHUNK) flags.push(`index.json: ${cw} × ${ch} chunks do not make ${index.size.join(' × ')} units`);
  for (let rz = 0; rz < RH; rz++) for (let rx = 0; rx < RW; rx++) if (index.regions.filter(R => R.rx === rx && R.rz === rz).length !== 1) flags.push(`index.json: region ${rx},${rz} is not listed once`);
  for (const R of [index.coarse, ...index.regions]) { known.add(R.file); if (R.stale) { flags.push(`${R.file} is older than the rest: bake again without --region`); continue; }
    const b = await read(R.file); if (!b) { flags.push(`${R.file} is missing`); continue; } bytes += b.length;
    if (b.length !== R.bytes) { flags.push(`${R.file} has ${b.length} bytes, index.json says ${R.bytes}`); continue; } if (hashBytes(b) !== R.hash) { flags.push(`${R.file}: its checksum does not match`); continue; }
    if (R.rx == null) continue; const { records } = readRegion(b);
    for (let i = 0; i < REGION * REGION; i++) { const in_ = R.rx * REGION + i % REGION < cw && R.rz * REGION + Math.floor(i / REGION) < ch; if (in_ !== !!records[i]) flags.push(`${R.file}: chunk ${i} is ${in_ ? 'missing' : 'outside the world'}`); } }
  for (const f of fs.existsSync(path.join(dir, 'regions')) ? fs.readdirSync(path.join(dir, 'regions')) : []) if (!known.has('regions/' + f)) flags.push(`regions/${f} is not in index.json`);
  return { index, flags, bytes, files: known.size + 1 };
}

// the ground to walk on (terrain, bridges, the sites' decks), as nav/ground.js has it in the game
function groundOf(W) {
  for (const B of W.X.bridges) setBridgeEnds(B, W.Wd.heightAt, W.cfg.layout.stoneBridge);
  return (x, z) => { const h = W.Wd.heightAt(x, z), B = bridgeAtIn(W.X.bridges, x, z); if (B) return Math.max(h, bridgeDeckY(B, bridgeLocal(B, x, z)[0], W.Wd.waterLevelAt)); const d = W.sites.deckAt(x, z) ?? null; return d === null ? h : Math.max(h, d); };
}
const finite = a => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };

// → { W, world: { flags }, roads, nav: [checkNavRules' results], spawns: { n, flags }, links }; mount: the clearance of the widest riding animal
export async function checkBaked(dir, cfg, index, mount) {
  const W = await loadWorld({ read: readerOf(dir), inflate, cfg, index, passes: PASS_LIST }), { Wd, nav } = W, flags = [], { cw } = chunkGrid(Wd); plan(W);
  if (planHash(W.sites) !== index.plan) flags.push('the sites plan themselves otherwise than when it was baked');
  restoreRoads(W, index); fords(W);
  for (const k of ['TH', 'FH', 'WLV', 'VCOL', 'SDF']) if (!finite(Wd[k])) flags.push(`the field ${k} holds something that is not a number`);
  let objects = 0, off = 0; for (const g of W.instances) g.recs.forEach((l, c) => { for (const r of l) { objects++; const over = (v, a) => Math.max(a - v, v - a - CHUNK);   // (a rock drawn in one chunk may roll a little over its edge: a row of river stones, scree)
    if (!Number.isFinite(r.y) || over(r.x, Wd.ox + c % cw * CHUNK) > 12 || over(r.z, Wd.oz + Math.floor(c / cw) * CHUNK) > 12 || Math.abs(r.y - Wd.heightAt(r.x, r.z)) > 8) off++; } });
  if (off) flags.push(`${off} of ${objects} placed objects are not in their chunk or not on the ground`);
  const ride = clearance(nav, W.roomy), small = W.sites.sites.filter(P => SMALL_PREFABS.includes(P.prefab)).map(P => P.id);
  const roads = checkRoads({ Wd, water: W.water, S: W.sites, paths: W.paths, report: { problems: W.roadProblems }, small, grid: { ...nav, mountFree: (i, j, c) => nav.isFree(i, j) && ride(i, j, c) }, groundY: groundOf(W), mount });
  // every pair of sites a road joins, on foot and mounted: the same check as a mustConnect rule
  const pairs = new Map(); for (const r of [...W.L.V.mainRoads, ...W.L.V.roads]) { let prev = null; for (const t of r.via) { const id = typeof t === 'string' && !t.startsWith('crossing:') ? t.split('/')[0] : null; if (!id || !W.sites.byId[id]) continue; if (prev && prev !== id) pairs.set([prev, id].sort().join(' – '), { id: `${prev} – ${id}`, type: 'mustConnect', a: prev, b: id }); prev = id; } }
  const spawnFlags = [], zones = new Map(W.L.V.spawnZones.map(Z => [Z.id, polygon(Z.poly)]));
  for (const s of W.spawns) if (!nav.isFree(nav.cellX(s.x), nav.cellZ(s.z)) || !zones.get(s.zone) || !insidePolygon(zones.get(s.zone), s.x, s.z)) spawnFlags.push(`${s.id} (${s.type}) at ${s.x.toFixed(0)}, ${s.z.toFixed(0)} is not on free ground of its zone`);
  return { W, world: { flags, objects }, roads, nav: checkNavRules(W, { mount }), links: checkNavRules({ ...W, L: { ...W.L, site: id => W.L.site(id), V: { ...W.L.V, navRules: [...pairs.values()] } } }, { mount }), spawns: { n: W.spawns.length, flags: spawnFlags } };
}
