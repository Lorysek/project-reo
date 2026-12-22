// Baking through the local dev server (tools/devserver.js POST /api/bake): the game's "the world is out of date" message and the map editor use it.
// what: { target: 'game' | 'map', regions?: [[rx, rz]] }; onProgress({ percent, text }) → the finished job; throws with the baker's message when it failed
export async function bakeNow(what, onProgress = () => {}) {
  const ask = async o => { const r = await fetch('/api/bake?job=1', o); let j; try { j = await r.json(); } catch { throw new Error(`the dev server answered HTTP ${r.status}`); } return j; };
  const s = await ask({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(what) }); if (!s.ok) throw new Error(s.error);
  let job = s.job; while (!job.done) { onProgress(job); await new Promise(res => setTimeout(res, 250)); job = (await ask({ cache: 'no-store' })).job || { done: true, ok: false, log: ['the dev server was restarted'] }; }
  if (!job.ok) throw new Error(job.log.slice(-6).join('\n') || 'the bake failed'); onProgress(job); return job;
}
