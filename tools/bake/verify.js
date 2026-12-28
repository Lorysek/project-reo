// Checks of the baked world and of the sites (ARCHITECTURE-WORLD.md §2.1).
//   node tools/bake/verify.js [--world <dir>]  the baked world (CONFIG.world.baked, or another folder): its files and checksums, the roads, the navigation rules on
//                                          foot and mounted, the spawn points (tools/bake/checkWorld.js), every site and the parts of its buildings; --quiet: failures only
//   node tools/bake/verify.js --generate   the sites and roads of the layer set the game uses (CONFIG.world.layers), made as the game does with ?generate, without a bake
//   node tools/bake/verify.js --sweep [n]  every prefab × ground × seeds 1…n (10) × size × gates × court on the test ground
//                                          of tools/sites.html (tools/sitesGround.js)
//   node tools/bake/verify.js --slopes [n] villages and towns of every size, gate count and court on the 6° and the 14° slope
//   node tools/bake/verify.js --real [n]   the planned real sites (Brod nad Šumnou, Kamenný Brod, Velenov, Dvojhradí, Králův Dvůr)
//   node tools/bake/verify.js --urban [n]  towns on streets (urbanCore) and on both banks (riverMode "bothBanks") on flat ground, by the
//                                          river and on both slopes, every size, court and gate count (tools/sitesGround.js checkTown)
//   node tools/bake/verify.js --moats [n]  towns with a water moat by a river (level and falling) and a lake: Kamenný Brod, Dvojhradí, Velenov
//                                          and Erkendela with their planned params, and every size, looser and on streets, moat river / lake / dug
//   node tools/bake/verify.js --banks [n]  villages on both banks (riverMode "bothBanks", joined by a ford): every size, palisade or none, the river level
//                                          and falling, the road from 0, 90, 180 and 270°; also on the other grounds, with a court, with more gates, without
//                                          a road, and with a bridge in crossings[] that has to give way to the ford (tools/sitesGround.js checkVillage)
//   node tools/bake/verify.js --walls [n]  towns with a dry-stone wall (params.wall "stone"): every ground, size and gate count (2–4), with a court,
//                                          on streets and on both banks, water moat and dry ditch (tools/sitesGround.js checkWall)
//   node tools/bake/verify.js --camps [n]  the work camps (lumbercamp, charcoal): every ground, size, shelter and number of kilns, with a road and
//                                          without, in a forest (tools/sitesGround.js checkCamp)
//   node tools/bake/verify.js --roads [n]  roads, rivers and gates (tools/roadChecks.js; every mode runs that check too): villages and towns, palisade and stone,
//                                          2–4 gates (a village 1–3), and the work camps, by the river, a stream, a falling river and a lake, the road from 0, 90, 180 and 270°
//   --no-parts                             without the parts check (it needs three.js from the CDN, as the game does)
//   --part i/k                             only every k-th case, from the i-th (1 … k): long runs side by side
//   --json <file>                          also write the results
// A failure: a court asked for and not placed, a building left out (houses, workshops), an error, and the ground check
// (tools/sitesGround.js checkGround: a lane steeper than 12°, a step steeper than 40° inside the footprint, a building not level on
// its pad, a gap under a gate tower) and a town's street check (checkTown: a building on a street, a row house that does not face its
// street, a gate that does not reach the market, the bridge not joining the banks, a leaking wall, a road that does not come in). Growth of the ring, a size raised for a court and the other problems (a dry ditch, a missing
// stall …) are listed, not failures. A village's layout and the water (checkVillage: a building, yard, garden, field, well, fire pit or lane lower than the
// local water + a margin, ground flooded by the site's stamps, a river bed they change, two things that overlap, and on both banks the houses' shares, the green,
// the ford as the only crossing) fails a village on both banks; one on one bank fails by what stands too low or is flooded, its overlaps and changes of a bed (a lake's shore) are only counted. The parts check (tools/siteParts.js) builds every plan with the game's builders: a part of a building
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
const worldDir = (() => { const i = args.indexOf('--world'); return i >= 0 ? args[i + 1] : null; })();
const part = (() => { const i = args.indexOf('--part'), m = i >= 0 && /^(\d+)\/(\d+)$/.exec(args[i + 1] || ''); return m ? [m[1] - 1, +m[2]] : [0, 1]; })();
const out = { mode: flag('--urban') ? 'urban' : flag('--sweep') ? 'sweep' : flag('--slopes') ? 'slopes' : flag('--real') ? 'real' : flag('--moats') ? 'moats' : flag('--walls') ? 'walls' : flag('--banks') ? 'banks' : flag('--camps') ? 'camps' : flag('--roads') ? 'roads' : flag('--generate') ? 'generate' : 'world', runs: [], failures: [] };

// one plan's verdict
function judge(label, params, P, problems, error, ground, town = null, parts = null, moat = null, wall = null, camp = null, village = null) {
  const fail = [];
  if (error) fail.push('error: ' + error);
  else {
    if (params.court && P && 'court' in P && !P.court) fail.push('no court: ' + (problems.find(p => p.includes('court')) || ''));
    if (P?.dropped?.length) fail.push(`left out: ${P.dropped.join(', ')}`);
    for (const f of ground?.flags || []) fail.push('ground: ' + f);
    for (const f of town?.flags || []) fail.push('streets: ' + f);
    for (const f of [...moat?.flags || [], ...wall?.flags || [], ...camp?.flags || []]) fail.push(f);
    for (const f of village?.flags || []) if (village.banks || !/ overlaps |the bed of the water/.test(f)) fail.push(f);
    for (const f of parts?.flags || []) fail.push('parts: ' + f);
    for (const f of parts?.roads?.flags || []) fail.push(f);
    if (params.urbanCore && P && problems.some(p => p.includes('along the streets'))) fail.push('left out: ' + problems.find(p => p.includes('along the streets')));
  }
  const r = { label, asked: params, prefab: P?.prefab, size: P?.size, sizeAsked: P?.sizeAsked, grow: P?.grow ?? 1, court: P?.court ? true : P && 'court' in P ? false : null,
    ...(parts?.roads ? { roads: { gates: parts.roads.gates, reached: parts.roads.reached, crossings: parts.roads.crossings, wetRoad: parts.roads.wetRoad, dammed: parts.roads.dammed, gateBridges: (P?.crossings || []).length } } : {}),
    ...(parts ? { parts: { n: parts.n, built: parts.built, out: parts.out.length } } : {}), houses: P?.houses?.length, workshops: P?.workshops?.length, stalls: P?.stalls?.length, problems, notes: P?.notes || [], fail,
    ground: ground && { lane: +ground.lane.toFixed(1), step: +ground.step.toFixed(1), unlevel: ground.unlevel }, natural: P?.terrace?.natural, ...(camp ? { camp: { things: camp.things, tilt: +camp.tilt.toFixed(1), step: +camp.step.toFixed(1), anchors: camp.anchors } } : {}), ...(village ? { village: { things: village.things, low: village.low, flooded: village.flooded, bed: village.bed, overlaps: village.overlaps, banks: village.banks, ford: parts?.roads?.fords ?? null } } : {}), ...(wall ? { wall: { length: +wall.length.toFixed(1), face: wall.face.map(v => +v.toFixed(2)) } } : {}), ...(moat ? { moat: { joined: moat.joined, joins: moat.joins, gaps: moat.gaps, step: +moat.step.toFixed(3), levels: moat.levels.map(v => +v.toFixed(2)) } } : {}), ...(town ? { town: { rows: town.rows, facing: town.facing, coverage: +town.coverage.toFixed(2), type: P.houses.filter(h => h.type === 'town').length } } : {}) };
  out.runs.push(r); if (fail.length) out.failures.push(r);
  return r;
}
// the parts check, or null (--no-parts, or three.js not reachable: said at the end, exit code 1)
let noParts = flag('--no-parts') ? 'off (--no-parts)' : null;
const openParts = async o => { if (noParts) return null; try { return await (await mod('tools/bake/parts.js')).openPartsCheck(o); } catch (e) { noParts = 'NOT DONE: ' + (e.cause?.message || e.message); process.exitCode = 1; return null; } };
const short = p => p.replace(/^site "[^"]+" \(\w+\): /, '');

// the baked world: its files, then everything on it
async function verifyBaked() {
  const t0 = performance.now(), { gameConfig, inRoot, rel } = await mod('tools/bake/node.js'), CONFIG = await gameConfig(), { genConfig } = await mod('src/worldgen/params.js'), { checkBaked, checkFiles } = await mod('tools/bake/checkWorld.js');
  const dir = inRoot(worldDir || CONFIG.world.baked), cfg = genConfig(CONFIG), quiet = flag('--quiet'), F = await checkFiles(dir, cfg), at = p => p ? ` (at ${p.x.toFixed(0)}, ${p.z.toFixed(0)})` : '';
  const line = (name, flags, text, more = []) => { if (flags.length) out.failures.push({ label: name, fail: flags }); if (flags.length || !quiet) console.log(`  ${flags.length ? 'FAIL' : 'ok  '} ${name}: ${text}`); for (const m of flags) console.log('       ' + m); if (!quiet) for (const m of more) console.log('       (' + m + ')'); };
  console.log(`the baked world ${rel(dir)}/${F.index ? ` (${F.index.size.join(' × ')} units, ${F.index.precision})` : ''}`);
  line('files', F.flags, `${F.files} files, ${(F.bytes / 1e6).toFixed(2)} MB`); if (!F.index || F.flags.length) return;
  const { W, world, roads, nav, links, spawns } = await checkBaked(dir, cfg, F.index, Math.max(...CONFIG.mounts.map(m => m.clearance))), S = W.sites;
  line('world', world.flags, `${S.sites.length} sites, ${world.objects} placed objects`, F.index.layerProblems);
  line('roads', roads.flags, `${roads.roads}, ${roads.reached} of ${roads.gates} gates and camps with a road reached by it, ${roads.crossings} crossings`); out.roads = roads;
  const rules = (name, list) => line(name, list.filter(r => !r.ok).map(r => `${r.type} ${r.rule}${r.how ? ` ${r.how}` : ''}: ${r.why}${at(r.at)}`), `${list.filter(r => r.ok).length} of ${list.length} hold (each on foot and mounted)`); rules('navigation rules', nav); rules('sites joined by the roads', links); out.nav = nav; out.links = links;
  line('spawn points', spawns.flags, `${spawns.n}`);
  // the parts of the buildings, by the game's own modules on the same files
  let built = null; if (!noParts && S.sites.length) { CONFIG.world.fromBaked = pathToFileURL(dir + '/').href; CONFIG.world.size = Math.max(...F.index.size); const P = await openParts({ test: false }); if (P) { const { buildHeightmap } = await mod('src/world/heightmap.js'); buildHeightmap(); built = P.world((await mod('src/world/sites.js')).SITES); } }
  const { checkCamp, checkGround, checkMoat, checkTown, checkVillage, checkWall } = await mod('tools/sitesGround.js');
  for (const P of S.sites) siteLine(P, S, { P, S, Wd: W.Wd, water: W.water }, W.L.site(P.id)?.params || {}, built?.sites, { checkCamp, checkGround, checkMoat, checkTown, checkVillage, checkWall }, quiet);
  const other = F.index.problems.filter(p => !/^site "/.test(p) && !roads.flags.includes('road: ' + p)); line('the baker\'s notes', [], `${other.length}`, other);
  console.log(out.failures.length ? `${out.failures.length} failed (${((performance.now() - t0) / 1e3).toFixed(1)} s)` : `all checks passed (${((performance.now() - t0) / 1e3).toFixed(1)} s)`);
}
// one site's checks and its line
function siteLine(P, S, R, params, parts, K, quiet = false) {
  const own = q => q.startsWith(`site "${P.id}"`), C = P.prefab === 'rocktown' ? null : K.checkGround(P, R.Wd), r = judge(P.id, params, P, S.problems.filter(own).map(short), null, C, P.net && K.checkTown ? K.checkTown(R) : null, parts?.[P.id], K.checkMoat(R), K.checkWall(R), K.checkCamp({ ...R, params }), K.checkVillage({ ...R, params }));
  if (quiet && !r.fail.length) return;
  console.log(`  ${r.fail.length ? 'FAIL' : 'ok  '} ${P.id} (${P.prefab}${P.size ? ' ' + P.size : ''}): R ${P.R?.toFixed(1)}${r.grow > 1 ? `, grown ×${r.grow.toFixed(2)}` : ''}`
    + `${P.houses ? `, ${P.houses.length} houses` : ''}${P.court ? ', court' : ''}${C ? `; lanes ≤ ${C.lane.toFixed(1)}°, steepest ${C.step.toFixed(0)}° inside, ${C.unlevel} not level` : ''}${parts?.[P.id].n ? `; ${parts[P.id].built} of ${parts[P.id].n} buildings and props built, ${parts[P.id].out.length} with a part outside its footprint` : ''}`);
  for (const m of [...r.fail, ...r.problems, ...S.notes.filter(own).map(short)]) console.log('       ' + m);
}

if (out.mode === 'world') await verifyBaked();
else if (out.mode === 'generate') {
  const t0 = performance.now(), { buildHeightmap } = await mod('src/world/heightmap.js');
  buildHeightmap();
  const { SITES } = await mod('src/world/sites.js'), { LAYERS, WATER, Wd } = await mod('src/world/landform.js'), { checkCamp, checkGround, checkMoat, checkVillage, checkWall } = await mod('tools/sitesGround.js');
  const built = (await openParts({ test: false }))?.world(SITES), parts = built?.sites;
  console.log(`sites of ${LAYERS.project?.name || 'the layer set'} (${Math.round(performance.now() - t0)} ms)`);
  if (built) { const Q = built.roads; console.log(`  ${Q.flags.length ? 'FAIL' : 'ok  '} roads: ${Q.roads}, ${Q.reached} of ${Q.gates} gates and camps with a road reached by it, ${Q.crossings} crossings`); for (const m of Q.flags) console.log('       ' + m); if (Q.flags.length) out.failures.push({ label: 'roads', fail: Q.flags }); out.roads = Q; }
  for (const P of SITES.sites) siteLine(P, SITES, { P, S: SITES, Wd, water: WATER }, LAYERS.site(P.id)?.params || {}, parts, { checkCamp, checkGround, checkMoat, checkVillage, checkWall });
} else {
  const { planOn, checkCamp, checkGround, checkMoat, checkTown, checkVillage, checkWall, GROUNDS } = await mod('tools/sitesGround.js'), { REAL_TOWNS } = await mod('tools/realTowns.js'), n = num('--' + out.mode, 10), seeds = Array.from({ length: n }, (_, i) => i + 1);
  const cases = [];
  if (out.mode === 'sweep' || out.mode === 'slopes') {
    for (const ground of out.mode === 'slopes' ? ['slope', 'steep'] : GROUNDS) for (const seed of seeds) {
      for (const size of ['small', 'medium', 'large']) for (const court of [false, true])
        for (const pal of [[false], [true, 1], [true, 2], [true, 3]]) cases.push({ prefab: 'village', ground, seed, params: { size, court, palisade: pal[0], ...(pal[0] ? { gates: pal[1] } : {}) } });
      for (const size of ['medium', 'large']) for (const court of [false, true]) for (const gates of [2, 3, 4]) cases.push({ prefab: 'town', ground, seed, params: { size, court, gates } });
      if (out.mode === 'sweep') { cases.push({ prefab: 'rocktown', ground, seed, params: {} }); for (const prefab of ['lumbercamp', 'charcoal']) cases.push({ prefab, ground, seed, forest: true, params: {} }); }
    }
  } else if (out.mode === 'moats') {
    const real = { 'Kamenný Brod': ['river', 'falls'], 'Dvojhradí': ['river', 'falls'], Velenov: ['river', 'falls'], Erkendela: ['lake'] };
    for (const seed of seeds) {
      for (const [name, grounds] of Object.entries(real)) for (const ground of grounds) { const T = REAL_TOWNS[name]; cases.push({ name, prefab: 'town', ground, seed, params: T.params, road: T.roads }); }
      for (const size of ['medium', 'large']) for (const urbanCore of [false, true]) for (const [ground, moat] of [['river', 'river'], ['falls', 'river'], ['lake', 'lake'], ['river', 'dug'], ['lake', 'dug']])
        cases.push({ prefab: 'town', ground, seed, road: urbanCore ? [200, 330, 270] : 270, params: { size, gates: 3, court: size === 'large', moat, urbanCore } });
      for (const size of ['medium', 'large']) for (const ground of ['river', 'falls']) cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { size, gates: 3, moat: 'river', court: size === 'large', urbanCore: true, riverMode: 'bothBanks' } });
    }
  } else if (out.mode === 'camps') {
    for (const ground of [...GROUNDS, 'falls']) for (const seed of seeds) for (const size of ['small', 'medium']) for (const [prefab, key, vs] of [['lumbercamp', 'shelter', ['hut', 'tent', 'both']], ['charcoal', 'kilns', [3, 4, 5]]])
      for (const v of vs) cases.push({ prefab, ground, seed, forest: true, road: seed % 2 ? seed * 77 % 360 : '', params: { size, [key]: v } });
  } else if (out.mode === 'banks') {
    const both = { riverMode: 'bothBanks' };
    for (const ground of ['river', 'falls']) for (const size of ['small', 'medium', 'large']) for (const palisade of [false, true]) for (const road of [0, 90, 180, 270]) for (const seed of seeds) cases.push({ prefab: 'village', ground, seed, road, params: { size, palisade, ...both } });
    for (const seed of seeds) { const T = { prefab: 'village', seed, road: [0, 90, 180, 270][seed % 4] }, size = ['small', 'medium', 'large'][seed % 3];
      for (const ground of ['flat', 'slope', 'steep', 'hill']) for (const palisade of [false, true]) cases.push({ ...T, ground, params: { size, palisade, ...both } });
      for (const ground of ['river', 'falls']) { cases.push({ ...T, ground, params: { size: 'large', court: true, palisade: seed % 2 === 0, ...both } }, { ...T, ground, road: [60, 200, 300], params: { size, palisade: true, gates: 2 + seed % 2, ...both } }, { ...T, ground, road: '', params: { size, ...both } });
        // a bridge in the layer set inside the village: the ford takes its place and its id, and the plan says so
        for (const type of ['bridge', 'stoneBridge']) cases.push({ ...T, ground, params: { size, palisade: seed % 2 === 1, ...both }, crossings: [{ id: 'own', type, at: { x: 3, z: 26 } }],
          expect: R => R.P.river?.crossing.type !== 'ford' || R.P.river.crossing.id !== 'own' ? `the ${type} of the layer set did not become the ford` : !R.S.problems.some(p => p.includes('is left out')) ? `the ${type} left out is not reported` : null }); } }
  } else if (out.mode === 'walls') {
    for (const ground of [...GROUNDS, 'falls']) for (const seed of seeds) for (const size of ['medium', 'large']) for (const gates of [2, 3, 4]) { const wet = ['river', 'falls'].includes(ground) ? 'river' : ground === 'lake' ? 'lake' : null, i = seed + gates + (size === 'large' ? 1 : 0);
      cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { wall: 'stone', size, gates, court: i % 2 === 0, ...(i % 4 === 3 ? {} : { moat: [wet || 'dug', wet || 'dug', 'none'][i % 4] }), urbanCore: i % 3 === 0 && ground !== 'lake' } });
      if (ground !== 'lake' && ground !== 'hill') cases.push({ prefab: 'town', ground, seed, road: [90, 200, 330], params: { wall: 'stone', size, gates, court: i % 2 === 1, moat: wet || (i % 2 ? 'dug' : 'none'), urbanCore: i % 3 !== 1, riverMode: 'bothBanks' } }); }
  } else if (out.mode === 'roads') {
    for (const ground of ['river', 'lake', 'stream', 'falls']) for (const seed of seeds) for (const road of [0, 90, 180, 270]) {
      for (const gates of [1, 2, 3]) cases.push({ prefab: 'village', ground, seed, road, params: { size: ['small', 'medium', 'large'][(seed + gates) % 3], palisade: true, gates } }); cases.push({ prefab: 'village', ground, seed, road, params: { palisade: false } });
      for (const gates of [2, 3, 4]) for (const wall of ['palisade', 'stone']) cases.push({ prefab: 'town', ground, seed, road: (seed + gates) % 2 ? road : [road], params: { size: seed % 2 ? 'medium' : 'large', gates, wall, moat: ['none', 'dug', ground === 'lake' ? 'lake' : 'river'][(seed + gates) % 3], urbanCore: (seed + gates) % 2 === 0 } });
      for (const prefab of ['lumbercamp', 'charcoal']) cases.push({ prefab, ground, seed, road, forest: true, params: {} }); }
    // what the layer set may say about the crossing before a gate, and a camp with nothing to join on its bank: expect(R, parts) → what is wrong, or null
    const at = { x: 0, z: 30 }, gateBridge = R => R.P.crossings?.[0], kind = t => (R, Q) => gateBridge(R)?.type === t && gateBridge(R).id === 'own' ? null : `the crossing in the layer set (${t}) is not the gate's`;
    for (const seed of seeds) { const T = { prefab: 'town', ground: 'river', seed, road: 90 };
      cases.push({ ...T, params: { size: 'medium', gates: 3, wall: 'stone', moat: 'none' }, crossings: [{ id: 'own', type: 'bridge', at }], expect: kind('bridge') }, { ...T, params: { size: 'medium', gates: 3, moat: 'none' }, crossings: [{ id: 'own', type: 'stoneBridge', at }], expect: kind('stoneBridge') },
        { ...T, params: { size: 'medium', gates: 2, wall: 'stone', moat: 'none' }, crossings: [{ id: 'own', type: 'none', at }], expect: (R, Q) => gateBridge(R) && Math.hypot(gateBridge(R).cx - at.x, gateBridge(R).cz - at.z) < 10 ? 'a bridge where none is allowed' : null },
        ...['river', 'falls'].flatMap(ground => ['lumbercamp', 'charcoal'].map(prefab => ({ prefab, ground, seed, road: 90, country: false, forest: true, params: {}, expect: (R, Q) => { const i = Q.roads.flags.findIndex(f => f.includes('no road or settlement can be reached')); if (i < 0) return 'a camp with nothing to join is not reported'; Q.roads.flags.splice(i, 1); return null; } })))); }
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
    try { const R = planOn({ ...c, road: c.road ?? 90 }), Q = c.prefab === 'rocktown' ? null : parts?.plan(R), odd = Q && c.expect?.(R, Q); if (odd) Q.roads.flags.push('road: ' + odd); const C = c.prefab === 'rocktown' ? null : checkGround(R.P, R.Wd); judge(label, c.params, R.P, R.S.problems.map(short), null, C, R.P?.net ? checkTown(R) : null, Q, checkMoat(R), checkWall(R), checkCamp(R), checkVillage(R)).ms = R.ms; }
    catch (e) { judge(label, c.params, null, [], e.stack || String(e)); }
  }
  // the summary: failures, growth per prefab and size, the other problems by kind
  const runs = out.runs, ms = performance.now() - t0;
  console.log(`${runs.length} plans in ${(ms / 1000).toFixed(1)} s (mean ${(ms / runs.length).toFixed(0)} ms, max ${Math.max(...runs.map(r => r.ms || 0)).toFixed(0)} ms)`);
  console.log(`failures: ${out.failures.length} (courts missing ${out.failures.filter(r => r.fail.some(f => f.startsWith('no court'))).length}, `
    + `buildings left out ${out.failures.filter(r => r.fail.some(f => f.startsWith('left out'))).length}, errors ${out.failures.filter(r => r.fail.some(f => f.startsWith('error'))).length}, `
    + `ground ${out.failures.filter(r => r.fail.some(f => f.startsWith('ground'))).length}, parts ${out.failures.filter(r => r.fail.some(f => f.startsWith('parts'))).length}, moats ${out.failures.filter(r => r.fail.some(f => f.startsWith('moat'))).length})`);
  { const M = runs.filter(r => r.moat), J = M.filter(r => r.moat.joined); if (M.length) console.log(`moats: ${M.length} with water, ${J.length} joined to a river or lake (${J.reduce((s, r) => s + r.moat.joins, 0)} joins); dry gaps ${M.reduce((s, r) => s + r.moat.gaps, 0)}, the largest level step ${Math.max(...M.map(r => r.moat.step)).toFixed(3)}`); }
  { const M = runs.filter(r => r.camp); if (M.length) console.log(`camps: ${M.length}, ${M.reduce((s, r) => s + r.camp.things, 0)} things, ${M.reduce((s, r) => s + r.camp.anchors, 0)} of ${M.length * 5} anchors; the steepest a thing lies ${Math.max(...M.map(r => r.camp.tilt))}°, plans with a camp failure ${M.filter(r => r.fail.some(f => f.startsWith('camp'))).length}`); }
  { const M = runs.filter(r => r.village), B = M.filter(r => r.village.banks), s = (A, k) => A.reduce((n, r) => n + r.village[k], 0); if (M.length) console.log(`villages: ${M.length}, ${s(M, 'things')} buildings, yards, fields and props: ${s(M, 'low')} too low over the water, ${s(M, 'overlaps')} overlaps (${s(B, 'overlaps')} on both banks), places flooded ${s(M, 'flooded')}, of a bed changed ${s(M, 'bed')}`
    + (B.length ? `; on both banks: ${B.length}, houses ${B.reduce((n, r) => n + Math.max(...r.village.banks), 0)} + ${B.reduce((n, r) => n + Math.min(...r.village.banks), 0)}, banks joined by the ford on foot and mounted ${B.filter(r => r.village.ford === 1).length}` : '')); }
  { const M = runs.filter(r => r.wall); if (M.length) console.log(`stone walls: ${M.length}, ${M.reduce((s, r) => s + r.wall.length, 0).toFixed(0)} units of face, standing ${Math.min(...M.map(r => r.wall.face[0]))} … ${Math.max(...M.map(r => r.wall.face[1]))} clear of the ground; plans with a wall failure ${M.filter(r => r.fail.some(f => f.startsWith('wall'))).length}`); }
  { const M = runs.filter(r => r.roads), n = k => M.reduce((s, r) => s + r.roads[k], 0); if (M.length) console.log(`roads: ${n('reached')} of ${n('gates')} gates and camps with a road reached by it; ${n('crossings')} crossings, ${M.filter(r => r.roads.gateBridges).length} plans with a bridge at a gate; road points on water ${n('wetRoad')}, places where a river is raised ${n('dammed')}`); }
  { const B = runs.filter(r => r.parts), sum = k => B.reduce((s, r) => s + r.parts[k], 0); if (B.length) console.log(`parts: ${sum('built')} of ${sum('n')} buildings and props built, ${sum('out')} with a part outside its footprint`); }
  // the ground check per ground: the steepest lane and step, the buildings not level (in all), the plans on the natural slope
  const byG = {}; for (const r of runs) { if (!r.ground) continue; const g = r.label.split(' ')[r.label.includes(' · ') ? r.label.split(' ').indexOf('·') + 2 : 1], G = byG[g] ||= { n: 0, lane: 0, step: 0, unlevel: 0, natural: 0 };
    G.n++; G.lane = Math.max(G.lane, r.ground.lane); G.step = Math.max(G.step, r.ground.step); G.unlevel += r.ground.unlevel; if (r.natural) G.natural++; }
  console.log('ground check (the steepest lane, the steepest slope inside, buildings not level, plans on the natural slope):');
  for (const [g, G] of Object.entries(byG)) console.log(`  ${g.padEnd(7)} ${String(G.n).padStart(4)} plans: lanes ≤ ${G.lane.toFixed(1)}°, inside ≤ ${G.step.toFixed(0)}°, not level ${G.unlevel}, natural ${G.natural}`);
  { const T = runs.filter(r => r.town), U = T.filter(r => r.asked.urbanCore); if (T.length) console.log(`streets: ${T.reduce((s, r) => s + r.town.facing, 0)} of ${T.reduce((s, r) => s + r.town.rows, 0)} row houses face their street, ${(T.reduce((s, r) => s + r.town.type, 0) / T.length).toFixed(0)} two-storey houses a town, the core's fronts closed ${Math.round(U.reduce((s, r) => s + r.town.coverage, 0) / U.length * 100)} % (least ${Math.round(Math.min(...U.map(r => r.town.coverage)) * 100)} %; urbanCore only), plans with a street failure ${T.filter(r => r.fail.some(f => f.startsWith('streets'))).length}`); }
  const groups = {};
  for (const r of runs) { if (!r.prefab || r.prefab === 'rocktown' || r.camp) continue; const k = `${r.label.split(' · ').length > 1 ? r.label.split(' · ')[0] + ' ' : ''}${r.prefab} ${r.sizeAsked || r.size}${r.asked?.court ? ' +court' : ''}`;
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
