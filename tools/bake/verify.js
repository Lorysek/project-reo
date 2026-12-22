// Checks of the world before a bake (ARCHITECTURE-WORLD.md §10.2, step 5 grows it into the baker's verify): for now the sites.
//   node tools/bake/verify.js              the sites of the layer set the game uses (CONFIG.world.layers), planned as at boot
//   node tools/bake/verify.js --sweep [n]  every prefab × ground × seeds 1…n (10) × size × gates × court on the test ground
//                                          of tools/sites.html (tools/sitesGround.js)
//   node tools/bake/verify.js --slopes [n] villages and towns of every size, gate count and court on the 6° and the 14° slope
//   node tools/bake/verify.js --real [n]   the planned real sites (Brod nad Šumnou, Kamenný Brod, Velenov, Dvojhradí, Králův Dvůr)
//   node tools/bake/verify.js --urban [n]  towns on streets (urbanCore) and on both banks (riverMode "bothBanks") on flat ground, by the
//                                          river and on both slopes, every size, court and gate count (tools/sitesGround.js checkTown)
//   node tools/bake/verify.js --moats [n]  towns with a water moat by a river (level and falling) and a lake: Kamenný Brod, Dvojhradí, Velenov
//                                          and Erkendela with their planned params, and every size, looser and on streets, moat river / lake / dug
//   --no-parts                             without the parts check (it needs three.js from the CDN, as the game does)
//   --part i/k                             only every k-th case, from the i-th (1 … k): long runs side by side
//   --json <file>                          also write the results
// A failure: a court asked for and not placed, a building left out (houses, workshops), an error, and the ground check
// (tools/sitesGround.js checkGround: a lane steeper than 12°, a step steeper than 40° inside the footprint, a building not level on
// its pad, a gap under a gate tower) and a town's street check (checkTown: a building on a street, a row house that does not face its
// street, a gate that does not reach the market, the bridge not joining the banks, a leaking wall, a road that does not come in). Growth of the ring, a size raised for a court and the other problems (a dry ditch, a missing
// stall …) are listed, not failures. The parts check (tools/siteParts.js) builds every plan with the game's builders: a part of a building
// (roof, porch, fence, outbuilding) beyond its footprint, or a planned building that was not built, is a failure too. Exit code 1 on a failure.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

// the game's modules read /data and the layers with fetch: serve file: URLs from disk
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const url = new URL(String(u)); if (url.protocol !== 'file:') return realFetch(u, o);
  try { return new Response(fs.readFileSync(fileURLToPath(url)), { status: 200 }); } catch { return new Response(null, { status: 404 }); } };
const ROOT = new URL('../../', import.meta.url), mod = p => import(new URL(p, ROOT).href);

const args = process.argv.slice(2), flag = f => args.includes(f), num = (f, d) => { const i = args.indexOf(f); return i >= 0 && /^\d+$/.test(args[i + 1] || '') ? +args[i + 1] : d; };
const jsonOut = (() => { const i = args.indexOf('--json'); return i >= 0 ? args[i + 1] : null; })();
const part = (() => { const i = args.indexOf('--part'), m = i >= 0 && /^(\d+)\/(\d+)$/.exec(args[i + 1] || ''); return m ? [m[1] - 1, +m[2]] : [0, 1]; })();
const out = { mode: flag('--urban') ? 'urban' : flag('--sweep') ? 'sweep' : flag('--slopes') ? 'slopes' : flag('--real') ? 'real' : flag('--moats') ? 'moats' : 'world', runs: [], failures: [] };

// one plan's verdict
function judge(label, params, P, problems, error, ground, town = null, parts = null, moat = null) {
  const fail = [];
  if (error) fail.push('error: ' + error);
  else {
    if (params.court && P && 'court' in P && !P.court) fail.push('no court: ' + (problems.find(p => p.includes('court')) || ''));
    if (P?.dropped?.length) fail.push(`left out: ${P.dropped.join(', ')}`);
    for (const f of ground?.flags || []) fail.push('ground: ' + f);
    for (const f of town?.flags || []) fail.push('streets: ' + f);
    for (const f of moat?.flags || []) fail.push(f);
    for (const f of parts?.flags || []) fail.push('parts: ' + f);
    if (params.urbanCore && P && problems.some(p => p.includes('along the streets'))) fail.push('left out: ' + problems.find(p => p.includes('along the streets')));
  }
  const r = { label, asked: params, prefab: P?.prefab, size: P?.size, sizeAsked: P?.sizeAsked, grow: P?.grow ?? 1, court: P?.court ? true : P && 'court' in P ? false : null,
    ...(parts ? { parts: { n: parts.n, built: parts.built, out: parts.out.length } } : {}), houses: P?.houses?.length, workshops: P?.workshops?.length, stalls: P?.stalls?.length, problems, notes: P?.notes || [], fail,
    ground: ground && { lane: +ground.lane.toFixed(1), step: +ground.step.toFixed(1), unlevel: ground.unlevel }, natural: P?.terrace?.natural, ...(moat ? { moat: { joined: moat.joined, joins: moat.joins, gaps: moat.gaps, step: +moat.step.toFixed(3), levels: moat.levels.map(v => +v.toFixed(2)) } } : {}), ...(town ? { town: { rows: town.rows, facing: town.facing, coverage: +town.coverage.toFixed(2), type: P.houses.filter(h => h.type === 'town').length } } : {}) };
  out.runs.push(r); if (fail.length) out.failures.push(r);
  return r;
}
// the parts check, or null (--no-parts, or three.js not reachable: said at the end, exit code 1)
let noParts = flag('--no-parts') ? 'off (--no-parts)' : null;
const openParts = async o => { if (noParts) return null; try { return await (await mod('tools/bake/parts.js')).openPartsCheck(o); } catch (e) { noParts = 'NOT DONE: ' + (e.cause?.message || e.message); process.exitCode = 1; return null; } };
const short = p => p.replace(/^site "[^"]+" \(\w+\): /, '');

if (out.mode === 'world') {
  const t0 = performance.now(), { buildHeightmap } = await mod('src/world/heightmap.js');
  buildHeightmap();
  const { SITES } = await mod('src/world/sites.js'), { LAYERS, WATER, Wd } = await mod('src/world/landform.js'), { checkGround, checkMoat } = await mod('tools/sitesGround.js');
  const parts = (await openParts({ test: false }))?.world(SITES);
  console.log(`sites of ${LAYERS.project?.name || 'the layer set'} (${Math.round(performance.now() - t0)} ms)`);
  for (const P of SITES.sites) {
    const own = q => q.startsWith(`site "${P.id}"`), params = LAYERS.site(P.id)?.params || {};
    const C = P.prefab === 'rocktown' ? null : checkGround(P, Wd), r = judge(P.id, params, P, SITES.problems.filter(own).map(short), null, C, null, parts?.[P.id], checkMoat({ P, S: SITES, Wd, water: WATER }));
    console.log(`  ${r.fail.length ? 'FAIL' : 'ok  '} ${P.id} (${P.prefab}${P.size ? ' ' + P.size : ''}): R ${P.R?.toFixed(1)}${r.grow > 1 ? `, grown ×${r.grow.toFixed(2)}` : ''}`
      + `${P.houses ? `, ${P.houses.length} houses` : ''}${P.court ? ', court' : ''}${C ? `; lanes ≤ ${C.lane.toFixed(1)}°, steepest ${C.step.toFixed(0)}° inside, ${C.unlevel} not level` : ''}${parts?.[P.id].n ? `; ${parts[P.id].built} of ${parts[P.id].n} buildings and props built, ${parts[P.id].out.length} with a part outside its footprint` : ''}`);
    for (const m of [...r.fail, ...r.problems, ...SITES.notes.filter(own).map(short)]) console.log('       ' + m);
  }
} else {
  const { planOn, checkGround, checkMoat, checkTown, GROUNDS, REAL_TOWNS } = await mod('tools/sitesGround.js'), n = num('--' + out.mode, 10), seeds = Array.from({ length: n }, (_, i) => i + 1);
  const cases = [];
  if (out.mode === 'sweep' || out.mode === 'slopes') {
    for (const ground of out.mode === 'slopes' ? ['slope', 'steep'] : GROUNDS) for (const seed of seeds) {
      for (const size of ['small', 'medium', 'large']) for (const court of [false, true])
        for (const pal of [[false], [true, 1], [true, 2], [true, 3]]) cases.push({ prefab: 'village', ground, seed, params: { size, court, palisade: pal[0], ...(pal[0] ? { gates: pal[1] } : {}) } });
      for (const size of ['medium', 'large']) for (const court of [false, true]) for (const gates of [2, 3, 4]) cases.push({ prefab: 'town', ground, seed, params: { size, court, gates } });
      if (out.mode === 'sweep') cases.push({ prefab: 'rocktown', ground, seed, params: {} });
    }
  } else if (out.mode === 'moats') {
    const real = { 'Kamenný Brod': ['river', 'falls'], 'Dvojhradí': ['river', 'falls'], Velenov: ['river', 'falls'], Erkendela: ['lake'] };
    for (const seed of seeds) {
      for (const [name, grounds] of Object.entries(real)) for (const ground of grounds) { const T = REAL_TOWNS[name]; cases.push({ name, prefab: 'town', ground, seed, params: T.params, road: T.roads }); }
      for (const size of ['medium', 'large']) for (const urbanCore of [false, true]) for (const [ground, moat] of [['river', 'river'], ['falls', 'river'], ['lake', 'lake'], ['river', 'dug'], ['lake', 'dug']])
        cases.push({ prefab: 'town', ground, seed, road: urbanCore ? [200, 330, 270] : 270, params: { size, gates: 3, court: size === 'large', moat, urbanCore } });
      for (const size of ['medium', 'large']) for (const ground of ['river', 'falls']) cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { size, gates: 3, moat: 'river', court: size === 'large', urbanCore: true, riverMode: 'bothBanks' } });
    }
  } else if (out.mode === 'urban') {
    for (const ground of ['flat', 'river', 'slope', 'steep']) for (const seed of seeds) for (const riverMode of ['oneBank', 'bothBanks']) for (const size of ['medium', 'large']) for (const court of [false, true])
      cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { size, court, gates: 2 + (seed + (court ? 1 : 0)) % 3, urbanCore: true, riverMode } });
    for (const seed of seeds) for (const ground of ['flat', 'steep']) cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { size: 'large', court: true, gates: 3, riverMode: 'bothBanks' } });   // both banks with the looser layout
  } else {
    const REAL = [
      ['Brod nad Šumnou', 'village', ['river', 'flat', 'slope'], { size: 'large', court: true, palisade: true, gates: 2 }],
      ...Object.entries(REAL_TOWNS).map(([name, T]) => [name, 'town', T.grounds, T.params, T.roads])];
    for (const [name, prefab, grounds, params, road] of REAL) for (const ground of grounds) for (const seed of seeds) cases.push({ name, prefab, ground, seed, params, road });
  }
  const parts = await openParts(), t0 = performance.now();
  for (const c of cases.filter((_, i) => i % part[1] === part[0])) {
    const label = `${c.name ? c.name + ' · ' : ''}${c.prefab} ${c.ground} seed ${c.seed} ${JSON.stringify(c.params)}`;
    try { const R = planOn({ ...c, road: c.road ?? 90 }), C = c.prefab === 'rocktown' ? null : checkGround(R.P, R.Wd); judge(label, c.params, R.P, R.S.problems.map(short), null, C, R.P?.net ? checkTown(R) : null, c.prefab === 'rocktown' ? null : parts?.plan(R), checkMoat(R)).ms = R.ms; }
    catch (e) { judge(label, c.params, null, [], e.stack || String(e)); }
  }
  // the summary: failures, growth per prefab and size, the other problems by kind
  const runs = out.runs, ms = performance.now() - t0;
  console.log(`${runs.length} plans in ${(ms / 1000).toFixed(1)} s (mean ${(ms / runs.length).toFixed(0)} ms, max ${Math.max(...runs.map(r => r.ms || 0)).toFixed(0)} ms)`);
  console.log(`failures: ${out.failures.length} (courts missing ${out.failures.filter(r => r.fail.some(f => f.startsWith('no court'))).length}, `
    + `buildings left out ${out.failures.filter(r => r.fail.some(f => f.startsWith('left out'))).length}, errors ${out.failures.filter(r => r.fail.some(f => f.startsWith('error'))).length}, `
    + `ground ${out.failures.filter(r => r.fail.some(f => f.startsWith('ground'))).length}, parts ${out.failures.filter(r => r.fail.some(f => f.startsWith('parts'))).length}, moats ${out.failures.filter(r => r.fail.some(f => f.startsWith('moat'))).length})`);
  { const M = runs.filter(r => r.moat), J = M.filter(r => r.moat.joined); if (M.length) console.log(`moats: ${M.length} with water, ${J.length} joined to a river or lake (${J.reduce((s, r) => s + r.moat.joins, 0)} joins); dry gaps ${M.reduce((s, r) => s + r.moat.gaps, 0)}, the largest level step ${Math.max(...M.map(r => r.moat.step)).toFixed(3)}`); }
  { const B = runs.filter(r => r.parts), sum = k => B.reduce((s, r) => s + r.parts[k], 0); if (B.length) console.log(`parts: ${sum('built')} of ${sum('n')} buildings and props built, ${sum('out')} with a part outside its footprint`); }
  // the ground check per ground: the steepest lane and step, the buildings not level (in all), the plans on the natural slope
  const byG = {}; for (const r of runs) { if (!r.ground) continue; const g = r.label.split(' ')[r.label.includes(' · ') ? r.label.split(' ').indexOf('·') + 2 : 1], G = byG[g] ||= { n: 0, lane: 0, step: 0, unlevel: 0, natural: 0 };
    G.n++; G.lane = Math.max(G.lane, r.ground.lane); G.step = Math.max(G.step, r.ground.step); G.unlevel += r.ground.unlevel; if (r.natural) G.natural++; }
  console.log('ground check (the steepest lane, the steepest slope inside, buildings not level, plans on the natural slope):');
  for (const [g, G] of Object.entries(byG)) console.log(`  ${g.padEnd(7)} ${String(G.n).padStart(4)} plans: lanes ≤ ${G.lane.toFixed(1)}°, inside ≤ ${G.step.toFixed(0)}°, not level ${G.unlevel}, natural ${G.natural}`);
  { const T = runs.filter(r => r.town), U = T.filter(r => r.asked.urbanCore); if (T.length) console.log(`streets: ${T.reduce((s, r) => s + r.town.facing, 0)} of ${T.reduce((s, r) => s + r.town.rows, 0)} row houses face their street, ${(T.reduce((s, r) => s + r.town.type, 0) / T.length).toFixed(0)} two-storey houses a town, the core's fronts closed ${Math.round(U.reduce((s, r) => s + r.town.coverage, 0) / U.length * 100)} % (least ${Math.round(Math.min(...U.map(r => r.town.coverage)) * 100)} %; urbanCore only), plans with a street failure ${T.filter(r => r.fail.some(f => f.startsWith('streets'))).length}`); }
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
  if (out.mode === 'real') for (const r of runs) console.log(`  ${r.fail.length ? 'FAIL' : 'ok  '} ${r.label.split(' {')[0]}: R grown ×${r.grow.toFixed(2)}, ${r.houses} houses${r.workshops != null ? ` + ${r.workshops} workshops` : ''}${r.court ? ', court' : ''}${r.town ? `, rows closed ${Math.round(r.town.coverage * 100)} %` : ''}`
    + `${r.ground ? `; lanes ≤ ${r.ground.lane}°, inside ≤ ${r.ground.step.toFixed(0)}°` : ''}${r.problems.length ? ' · ' + r.problems.join('; ') : ''}`);
}
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(out, null, 1));
if (noParts) console.log('parts check ' + noParts);
process.exitCode = out.failures.length || /NOT DONE/.test(noParts || '') ? 1 : 0;
