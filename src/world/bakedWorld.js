// Loading the baked world (tools/bake/, ARCHITECTURE-WORLD.md §2.4): the whole of it at start (streaming comes with step 6). When there is none, or it
// was baked from other inputs than the game has now, the loading screen says so and how to bake it, and the boot stops there.
// In the browser the configuration is compared (its hash is in index.json); whether the layers and the generator's code changed only the local dev server
// can tell (GET /api/bake); a deployed game has neither to compare (Pages bakes on every deploy).
import { genConfig } from '../worldgen/params.js';
import { PASS_LIST } from '../worldgen/pipeline.js';
import { bakeNow } from '../utils/bakeClient.js';
import { fetchReader } from '../worldgen/layers.js';
import { WorldError, loadWorld, readIndex } from '../worldgen/baked.js';

const inflate = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
async function devStatus() {   // → { state, why } or null (no dev server, or one of before the baker)
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return null;
  try { const r = await fetch(new URL('../../api/bake', import.meta.url), { cache: 'no-store' }); return r.ok && /json/.test(r.headers.get('content-type') || '') ? (await r.json()).status : null; } catch { return null; }
}
// folder: relative to index.html; check: ask the dev server whether it is up to date → { world: the state (worldgen/pipeline.js createWorld), index }
export async function loadBakedWorld(CONFIG, folder, check = true) {
  const read = fetchReader(new URL(folder, new URL('../../', import.meta.url))), cfg = genConfig(CONFIG);
  let S = null; const asked = check ? devStatus().then(r => { S = r; }) : null;
  try {
    const index = await readIndex(read, cfg), world = await loadWorld({ read, inflate, cfg, index, passes: PASS_LIST }); await asked;   // (the server is asked meanwhile)
    if (S && S.state !== 'ok') throw new WorldError(S.state, S.why.join('; '));
    return { world, index };
  } catch (e) { if (!globalThis.document?.getElementById('loading')) throw e; await asked; e.api = !!S; showProblem(e, folder); await new Promise(() => {}); }   // the boot goes no further
}
const TITLE = { missing: 'The world is not baked yet.', outdated: 'The baked world is out of date.', partial: 'The baked world is only partly up to date.', damaged: 'The baked world is damaged.' };
function showProblem(e, folder) {
  console.error('[world]', e); const el = document.getElementById('loading'); if (!el) return; const p = (tag, text, css = '') => { const d = document.createElement(tag); d.textContent = text; d.style.cssText = css; return d; }, box = p('div', '', 'text-align: center; line-height: 1.7; max-width: 640px');
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), line = p('div', ''); line.append(...local ? ['Start ', p('code', 'spustit.bat'), ' again (it bakes the world by itself), or run ', p('code', 'node tools/bake/bake.js'), ' in the game folder and reload this page.'] : ['Please reload the page in a minute; if this stays, the last deploy has failed.']);
  if (e.api) { const b = p('button', 'Bake it now', 'display: block; margin: 14px auto 0; padding: 6px 18px; font: inherit; cursor: pointer; pointer-events: auto'); line.append(b);   // the local dev server can do it
    b.onclick = async () => { b.disabled = true; try { await bakeNow({ target: 'game' }, j => { b.textContent = `Baking… ${j.percent} %`; }); location.reload(); } catch (err) { b.textContent = 'Bake it now'; b.disabled = false; alert(err.message); } }; }
  box.append(p('div', TITLE[e.kind] || 'The world could not be loaded.', 'font-weight: 700; font-size: 1.15em'), p('div', `${folder} – ${e.message}`, 'opacity: .75; font-size: .9em; margin: 4px 0 10px'), line); el.replaceChildren(box); el.dataset.world = e.kind || 'error';
}
