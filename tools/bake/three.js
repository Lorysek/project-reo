// three.js in Node for the checks that build geometry (tools/bake/parts.js): the version index.html's import map names, read from the
// same CDN into memory (nothing is written to disk). Call it before importing any module that imports three.
import fs from 'node:fs';
import { registerHooks } from 'node:module';

export async function loadThree() {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), main = /"three":\s*"([^"]+)"/.exec(html)[1], addons = /"three\/addons\/":\s*"([^"]+)"/.exec(html)[1], base = addons.replace(/examples\/jsm\/$/, ''), src = new Map();
  await Promise.all([main, new URL('three.core.js', main).href, addons + 'utils/BufferGeometryUtils.js'].map(async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); src.set(u, await r.text()); }));
  registerHooks({
    resolve(s, ctx, next) { const url = s === 'three' ? main : s.startsWith('three/addons/') ? addons + s.slice(13) : ctx.parentURL?.startsWith(base) && s.startsWith('.') ? new URL(s, ctx.parentURL).href : null;
      return url ? { url, format: 'module', shortCircuit: true } : next(s, ctx); },
    load(u, ctx, next) { if (!u.startsWith(base)) return next(u, ctx); if (!src.has(u)) throw new Error(`three.js module not read: ${u} (tools/bake/three.js)`); return { format: 'module', source: src.get(u), shortCircuit: true }; } });
  return import('three');
}
