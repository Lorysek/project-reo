// What the bake tools share on the Node side: the game's root, reading its files (src/config.js fetches /data: here from the disk), the raw deflate of
// the chunk records, files written whole or not at all.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const webFetch = globalThis.fetch;
export function fileFetch() {   // fetch(file: URL) → the file, 404 when there is none
  globalThis.fetch = async (u, o) => { const url = new URL(String(u)); if (url.protocol !== 'file:') return webFetch(u, o); try { return new Response(fs.readFileSync(fileURLToPath(url))); } catch { return new Response(null, { status: 404 }); } };
}
export const readerOf = dir => async name => { try { return new Uint8Array(fs.readFileSync(path.join(dir, name))); } catch { return null; } };
export const inflate = async b => new Uint8Array(zlib.inflateRawSync(b)), deflate = b => new Uint8Array(zlib.deflateRawSync(b, { level: 9 }));
export const pngInflate = async b => new Uint8Array(zlib.inflateSync(b)), pngDeflate = async b => new Uint8Array(zlib.deflateSync(b, { level: 9 }));
export function writeWhole(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + '.tmp'; fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); }
export const inRoot = p => path.resolve(ROOT, p), rel = p => path.relative(ROOT, p).replace(/\\/g, '/') || '.';
export async function gameConfig() { fileFetch(); const { CONFIG } = await import('../../src/config.js'); return CONFIG; }
