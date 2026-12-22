// What a baked world was made from, as hashes: the layer set's files and the generator's own code (every module the pipeline imports; line ends do not
// count). The configuration's hash comes from worldgen/params.js, the same in the browser. status() says whether a baked world is up to date.
import fs from 'node:fs';
import path from 'node:path';
import { RASTERS } from '../../src/worldgen/layers.js';
import { hashBytes, hashText } from '../../src/worldgen/hash.js';
import { WorldError, readIndex } from '../../src/worldgen/baked.js';
import { ROOT, readerOf, rel } from './node.js';

const text = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
export function layersHash(dir) {
  const out = []; for (const f of ['project.json', 'vectors.json']) out.push(f, fs.existsSync(path.join(dir, f)) ? hashText(text(path.join(dir, f))) : '-');
  for (const r of RASTERS) { const f = path.join(dir, r.file); out.push(r.file, fs.existsSync(f) ? hashBytes(new Uint8Array(fs.readFileSync(f))) : '-'); } return hashText(out.join(' '));
}
// the modules reached by static imports from the generator and the file format
export function codeFiles() {
  const seen = new Set(), visit = f => { if (seen.has(f)) return; seen.add(f); for (const m of text(f).matchAll(/^\s*(?:import|export)\s[^'"\n]*?from\s*['"](\.[^'"]+)['"]|^\s*import\s*['"](\.[^'"]+)['"]/gm)) visit(path.resolve(path.dirname(f), m[1] || m[2])); };
  for (const f of ['src/worldgen/pipeline.js', 'src/worldgen/baked.js', 'tools/bake/regions.js']) visit(path.join(ROOT, f)); return [...seen].sort();
}
export const codeHash = () => hashText(codeFiles().map(f => rel(f) + ' ' + hashText(text(f))).join('\n'));

// → { state: 'ok' | 'missing' | 'outdated' | 'partial' | 'damaged', why: [text], index }
export async function status(layers, out, cfg, exact = null) {
  let index; try { index = await readIndex(readerOf(out), cfg); } catch (e) { if (!(e instanceof WorldError)) throw e; return { state: e.kind, why: [e.message], index: null }; }
  const why = []; if (index.inputs.layers !== layersHash(layers)) why.push(`the map layers (${rel(layers)}/) have changed since it was baked`); if (index.inputs.code !== codeHash()) why.push('the world generator (src/worldgen/, src/sites/) has changed since it was baked');
  if (exact !== null && (index.precision === 'exact') !== exact) why.push(`it was baked with the ${index.precision} precision`);
  if (why.length) return { state: 'outdated', why, index };
  const bad = [...index.regions, index.coarse].filter(R => { if (R.stale && !R.hash) return false; try { return fs.statSync(path.join(out, R.file)).size !== R.bytes; } catch { return true; } }); if (bad.length) return { state: 'damaged', why: [`missing or incomplete: ${bad.map(R => R.file).join(', ')}`], index };
  const stale = index.regions.filter(R => R.stale); if (stale.length) return { state: 'partial', why: [`${stale.length} of ${index.regions.length} regions are not baked or older than the rest (only some were baked)`], index };
  return { state: 'ok', why: [], index };
}
