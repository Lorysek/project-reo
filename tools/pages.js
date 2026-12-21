// Assembles the static site for GitHub Pages: node tools/pages.js <outDir>
// Copies what the game (and the read-only table viewer) needs: index.html, tables.html, src/, data/ (without data/backup/),
// layers-test/ (the 256 test world is generated from it in the browser, migration step 3) and world/ once the baker exists
// (ARCHITECTURE-WORLD.md §2.6). Tools, layers/ (the novel's map, the baker's input), reference images and results are never deployed.
// Node built-ins only, like the other tools.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.argv[2] || '_site');
const FILES = ['index.html', 'tables.html'];
const DIRS = ['src', 'data', 'layers-test', 'world'];   // world/ is optional until step 5
const SKIP = new Set(['data/backup']);

if (out === ROOT || !path.relative(ROOT, out).length) throw new Error('refusing to write into the repository root');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

let files = 0, bytes = 0;
function copyFile(rel) {
  const from = path.join(ROOT, rel), to = path.join(out, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  files++; bytes += fs.statSync(from).size;
}
function copyDir(rel) {
  if (SKIP.has(rel)) return;
  for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) copyDir(r); else if (e.isFile()) copyFile(r);
  }
}
for (const f of FILES) copyFile(f);
for (const d of DIRS) {
  if (fs.existsSync(path.join(ROOT, d))) copyDir(d);
  else if (d !== 'world') throw new Error(`missing ${d}/`);
}
console.log(`pages: ${files} files, ${(bytes / 1048576).toFixed(1)} MB → ${out}`);
