// Is the local dev server (tools/devserver.js) the current version? A running server keeps the code it was started with, so after
// tools/devserver.js changes (a new API: saving the map layers, say) an old server answers "unknown API" until it is restarted.
// /api/ping reports the server's version (a short SHA-1 of its source when it started); the file on disk is fetched through the
// same server and hashed the same way. Used by the map editor and the data tables (the .bat files check with
// `node tools/devserver.js --check`).
// Returns { server: false } when no dev server answers, else { server: true, current, version, expected }.
export async function devServerStatus(root = '/') {
  let ping;
  try { const r = await fetch(new URL('api/ping', new URL(root, location.href)), { cache: 'no-store' }); if (!r.ok) return { server: false }; ping = await r.json(); }
  catch { return { server: false }; }
  if (ping?.server !== 'devserver') return { server: false };
  let expected = null;
  try { const src = await (await fetch(new URL('tools/devserver.js', new URL(root, location.href)), { cache: 'no-store' })).arrayBuffer();
    expected = [...new Uint8Array(await crypto.subtle.digest('SHA-1', src))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 12); }
  catch { /* cannot tell: treat as current */ }
  return { server: true, version: ping.version ?? null, expected, current: !expected || ping.version === expected };
}

// A bar across the top of the page telling to restart the server (`how`: which .bat file starts it again).
export function showRestartBanner(how) {
  const d = document.createElement('div');
  d.setAttribute('role', 'alert');
  d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;padding:8px 14px;background:#B3261E;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px #0005';
  d.textContent = `The local dev server is outdated: it was started before tools/devserver.js changed, so saving may fail. Restart it: close its window (or press Ctrl+C in it) and run ${how} again, then reload this page.`;
  const x = document.createElement('button'); x.textContent = '×'; x.title = 'Hide';
  x.style.cssText = 'float:right;margin-left:12px;background:none;border:0;color:#fff;font-size:18px;line-height:1;cursor:pointer';
  x.onclick = () => d.remove(); d.prepend(x);
  document.body.appendChild(d);
}
