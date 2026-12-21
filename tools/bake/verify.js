// Checks of the world before a bake (ARCHITECTURE-WORLD.md §10.2, step 5 grows it into the baker's verify): for now the sites.
//   node tools/bake/verify.js              the sites of the layer set the game uses (CONFIG.world.layers), planned as at boot
//   node tools/bake/verify.js --sweep [n]  every prefab × ground × seeds 1…n (10) × size × gates × court on the test ground
//                                          of tools/sites.html (tools/sitesGround.js)
//   node tools/bake/verify.js --slopes [n] villages and towns of every size, gate count and court on the 6° and the 14° slope
//   node tools/bake/verify.js --real [n]   the planned real sites (Brod nad Šumnou, Kamenný Brod, Dvojhradí, Králův Dvůr)
//   --json <file>                          also write the results
// A failure: a court asked for and not placed, a building left out (houses, workshops), an error, and the ground check
// (tools/sitesGround.js checkGround: a lane steeper than 12°, a step steeper than 40° inside the footprint, a building not level on
// its pad, a gap under a gate tower). Growth of the ring, a size raised for a court and the other problems (a dry ditch, a missing
// stall …) are listed, not failures. Exit code 1 on a failure.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// the game's modules read /data and the layers with fetch: serve file: URLs from disk
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const url = new URL(String(u)); if (url.protocol !== 'file:') return realFetch(u, o);
  try { return new Response(fs.readFileSync(fileURLToPath(url)), { status: 200 }); } catch { return new Response(null, { status: 404 }); } };
const ROOT = new URL('../../', import.meta.url), mod = p => import(new URL(p, ROOT).href);

const args = process.argv.slice(2), flag = f => args.includes(f), num = (f, d) => { const i = args.indexOf(f); return i >= 0 && /^\d+$/.test(args[i + 1] || '') ? +args[i + 1] : d; };
const jsonOut = (() => { const i = args.indexOf('--json'); return i >= 0 ? args[i + 1] : null; })();
const out = { mode: flag('--sweep') ? 'sweep' : flag('--slopes') ? 'slopes' : flag('--real') ? 'real' : 'world', runs: [], failures: [] };

// one plan's verdict
function judge(label, params, P, problems, error, ground) {
  const fail = [];
  if (error) fail.push('error: ' + error);
  else {
    if (params.court && P && 'court' in P && !P.court) fail.push('no court: ' + (problems.find(p => p.includes('court')) || ''));
    if (P?.dropped?.length) fail.push(`left out: ${P.dropped.join(', ')}`);
    for (const f of ground?.flags || []) fail.push('ground: ' + f);
  }
  const r = { label, asked: params, prefab: P?.prefab, size: P?.size, sizeAsked: P?.sizeAsked, grow: P?.grow ?? 1, court: P?.court ? true : P && 'court' in P ? false : null,
    houses: P?.houses?.length, workshops: P?.workshops?.length, stalls: P?.stalls?.length, problems, notes: P?.notes || [], fail,
    ground: ground && { lane: +ground.lane.toFixed(1), step: +ground.step.toFixed(1), unlevel: ground.unlevel }, natural: P?.terrace?.natural };
  out.runs.push(r); if (fail.length) out.failures.push(r);
  return r;
}
const short = p => p.replace(/^site "[^"]+" \(\w+\): /, '');

if (out.mode === 'world') {
  const t0 = performance.now(), { buildHeightmap } = await mod('src/world/heightmap.js');
  buildHeightmap();
  const { SITES } = await mod('src/world/sites.js'), { LAYERS, Wd } = await mod('src/world/landform.js'), { checkGround } = await mod('tools/sitesGround.js');
  console.log(`sites of ${LAYERS.project?.name || 'the layer set'} (${Math.round(performance.now() - t0)} ms)`);
  for (const P of SITES.sites) {
    const own = q => q.startsWith(`site "${P.id}"`), params = LAYERS.site(P.id)?.params || {};
    const C = P.prefab === 'rocktown' ? null : checkGround(P, Wd), r = judge(P.id, params, P, SITES.problems.filter(own).map(short), null, C);
    console.log(`  ${r.fail.length ? 'FAIL' : 'ok  '} ${P.id} (${P.prefab}${P.size ? ' ' + P.size : ''}): R ${P.R?.toFixed(1)}${r.grow > 1 ? `, grown ×${r.grow.toFixed(2)}` : ''}`
      + `${P.houses ? `, ${P.houses.length} houses` : ''}${P.court ? ', court' : ''}${C ? `; lanes ≤ ${C.lane.toFixed(1)}°, steepest ${C.step.toFixed(0)}° inside, ${C.unlevel} not level` : ''}`);
    for (const m of [...r.fail, ...r.problems, ...SITES.notes.filter(own).map(short)]) console.log('       ' + m);
  }
} else {
  const { planOn, checkGround, GROUNDS } = await mod('tools/sitesGround.js'), n = num('--' + out.mode, 10), seeds = Array.from({ length: n }, (_, i) => i + 1);
  const cases = [];
  if (out.mode === 'sweep' || out.mode === 'slopes') {
    for (const ground of out.mode === 'slopes' ? ['slope', 'steep'] : GROUNDS) for (const seed of seeds) {
      for (const size of ['small', 'medium', 'large']) for (const court of [false, true])
        for (const pal of [[false], [true, 1], [true, 2], [true, 3]]) cases.push({ prefab: 'village', ground, seed, params: { size, court, palisade: pal[0], ...(pal[0] ? { gates: pal[1] } : {}) } });
      for (const size of ['medium', 'large']) for (const court of [false, true]) for (const gates of [2, 3, 4]) cases.push({ prefab: 'town', ground, seed, params: { size, court, gates } });
      if (out.mode === 'sweep') cases.push({ prefab: 'rocktown', ground, seed, params: {} });
    }
  } else {
    const REAL = [
      ['Brod nad Šumnou', 'village', ['river', 'flat', 'slope'], { size: 'large', court: true, palisade: true, gates: 2 }],
      ['Kamenný Brod', 'town', ['river'], { size: 'large', gates: 3, moat: 'river', court: true }],
      ['Dvojhradí', 'town', ['river'], { size: 'large', gates: 4, moat: 'river', court: true }],
      ['Králův Dvůr', 'town', ['steep'], { size: 'large', gates: 2, moat: 'none', court: true }]];
    for (const [name, prefab, grounds, params] of REAL) for (const ground of grounds) for (const seed of seeds) cases.push({ name, prefab, ground, seed, params });
  }
  const t0 = performance.now();
  for (const c of cases) {
    const label = `${c.name ? c.name + ' · ' : ''}${c.prefab} ${c.ground} seed ${c.seed} ${JSON.stringify(c.params)}`;
    try { const R = planOn({ ...c, road: 90 }), C = c.prefab === 'rocktown' ? null : checkGround(R.P, R.Wd); judge(label, c.params, R.P, R.S.problems.map(short), null, C).ms = R.ms; }
    catch (e) { judge(label, c.params, null, [], e.stack || String(e)); }
  }
  // the summary: failures, growth per prefab and size, the other problems by kind
  const runs = out.runs, ms = performance.now() - t0;
  console.log(`${runs.length} plans in ${(ms / 1000).toFixed(1)} s (mean ${(ms / runs.length).toFixed(0)} ms, max ${Math.max(...runs.map(r => r.ms || 0)).toFixed(0)} ms)`);
  console.log(`failures: ${out.failures.length} (courts missing ${out.failures.filter(r => r.fail.some(f => f.startsWith('no court'))).length}, `
    + `buildings left out ${out.failures.filter(r => r.fail.some(f => f.startsWith('left out'))).length}, errors ${out.failures.filter(r => r.fail.some(f => f.startsWith('error'))).length}, `
    + `ground ${out.failures.filter(r => r.fail.some(f => f.startsWith('ground'))).length})`);
  // the ground check per ground: the steepest lane and step, the buildings not level (in all), the plans on the natural slope
  const byG = {}; for (const r of runs) { if (!r.ground) continue; const g = r.label.split(' ')[r.label.includes(' · ') ? r.label.split(' ').indexOf('·') + 2 : 1], G = byG[g] ||= { n: 0, lane: 0, step: 0, unlevel: 0, natural: 0 };
    G.n++; G.lane = Math.max(G.lane, r.ground.lane); G.step = Math.max(G.step, r.ground.step); G.unlevel += r.ground.unlevel; if (r.natural) G.natural++; }
  console.log('ground check (the steepest lane, the steepest slope inside, buildings not level, plans on the natural slope):');
  for (const [g, G] of Object.entries(byG)) console.log(`  ${g.padEnd(7)} ${String(G.n).padStart(4)} plans: lanes ≤ ${G.lane.toFixed(1)}°, inside ≤ ${G.step.toFixed(0)}°, not level ${G.unlevel}, natural ${G.natural}`);
  const groups = {};
  for (const r of runs) { if (!r.prefab || r.prefab === 'rocktown') continue; const k = `${r.label.split(' · ').length > 1 ? r.label.split(' · ')[0] + ' ' : ''}${r.prefab} ${r.sizeAsked || r.size}${r.asked?.court ? ' +court' : ''}`;
    const G = groups[k] ||= { n: 0, grown: 0, sum: 0, max: 1, raised: 0 }; G.n++; if (r.grow > 1) { G.grown++; G.sum += r.grow; G.max = Math.max(G.max, r.grow); } if (r.size !== r.sizeAsked) G.raised++; }
  console.log('ring growth (plans grown / all, mean and largest factor of the grown):');
  for (const [k, G] of Object.entries(groups).sort()) console.log(`  ${k.padEnd(34)} ${String(G.grown).padStart(4)} / ${String(G.n).padEnd(4)} ${G.grown ? `mean ×${(G.sum / G.grown).toFixed(2)}, max ×${G.max.toFixed(2)}` : ''}${G.raised ? `  (size raised: ${G.raised})` : ''}`);
  const kinds = {}; for (const r of runs) for (const p of r.problems) { const k = p.replace(/\d+/g, '#').replace(/\(.*\)/, '(…)'); kinds[k] = (kinds[k] || 0) + 1; }
  if (Object.keys(kinds).length) { console.log('other problems (not failures):'); for (const [k, v] of Object.entries(kinds).sort((p, q) => q[1] - p[1])) console.log(`  ${String(v).padStart(5)} × ${k}`); }
  const fk = {}; for (const r of out.failures) { const a = r.asked || {}, k = `${r.prefab} ${a.size || ''}${a.court ? ' +court' : ''}${a.palisade === false ? ' open' : ''}${a.gates ? ` ${a.gates} gates` : ''} · ${r.label.split(' ')[1]}`; fk[k] = (fk[k] || 0) + 1; }
  if (out.failures.length) { console.log('failures by case:'); for (const [k, v] of Object.entries(fk).sort((p, q) => q[1] - p[1])) console.log(`  ${String(v).padStart(4)} × ${k}`); }
  for (const r of out.failures.slice(0, 12)) console.log(`FAIL ${r.label}\n     ${r.fail.join('\n     ')}`);
  if (out.mode === 'real') for (const r of runs) console.log(`  ${r.fail.length ? 'FAIL' : 'ok  '} ${r.label.split(' {')[0]}: R grown ×${r.grow.toFixed(2)}, ${r.houses} houses${r.workshops != null ? ` + ${r.workshops} workshops` : ''}${r.court ? ', court' : ''}`
    + `${r.ground ? `; lanes ≤ ${r.ground.lane}°, inside ≤ ${r.ground.step.toFixed(0)}°` : ''}${r.problems.length ? ' · ' + r.problems.join('; ') : ''}`);
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
process.exitCode = out.failures.length ? 1 : 0;
