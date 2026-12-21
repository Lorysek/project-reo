// Entry point: renderer & scene, world generation in a fixed order, entities, save system, UI, game loop.
import './debug/regressSeed.js';   // first: seeds Math.random for the regression check (?regress only)
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { inStream } from './utils/random.js';
import { VIL, VX, VZ } from './world/constants.js';
import { FORD, GATES, TOWN, ringInfo } from './world/layout.js';
import { buildHeightmap } from './world/heightmap.js';
import { groundY, heightAt } from './world/worldData.js';
import { PATHS, planPaths } from './world/paths.js';
import { computeShore } from './world/shoreline.js';
import { buildTerrain, computeTerrainColors, terrainChunks } from './world/terrain.js';
import { buildRockFaces, computeRockFaces, rockChunks } from './world/rockFaces.js';
import { buildWater, waveTime } from './world/water.js';
import { bakeRockTexture } from './shaders/rock.js';
import { bakeShoreTextures } from './shaders/shore.js';
import { cellCenter, cellOf, finalizeGrid, isFree, nearestFree } from './nav/grid.js';
import { findPath } from './nav/pathfinding.js';
import { buildRocks } from './world/rocks.js';
import { buildVillage, dummySpawns, updateSmoke, vanes } from './world/village.js';
import { firePitOcclusion, firePits, updateFirePits } from './world/firePits.js';
import { cookingEvents, updateCooking } from './items/cooking.js';
import { createNameLabels } from './ui/nameLabels.js';
import { nextAnchorFrame } from './ui/labelAnchor.js';
import { buildHitching } from './world/hitching.js';
import { buildBridge } from './world/bridge.js';
import { banners } from './world/court.js';
import { buildFord, updateFord } from './world/ford.js';
import { buildReeds } from './world/reeds.js';
import { buildLhota } from './world/lhota.js';
import { buildVegetation, computeForest } from './world/vegetation.js';
import { sortDrawOrder } from './world/drawOrder.js';
import { buildSkyLife, updateSkyLife } from './world/sky.js';
import { marker, splinterMesh, strawMesh, updateEffects } from './hero/effects.js';
import { EntityManager } from './entities/EntityManager.js';
import { Player } from './entities/Player.js';
import { Dummy } from './entities/Dummy.js';
import { registerEntityTypes } from './entities/types.js';
import { createSpawners } from './entities/spawners.js';
import { dropIntoBag, rollEnemyLoot } from './entities/LootBag.js';
import { createCombatFx } from './combat/fx.js';
import { resetSkillMessages } from './combat/skills.js';
import { combatEvents } from './utils/events.js';
import { gameState } from './state/gameState.js';
import { createSaveSystem } from './state/session.js';
import { ITEMS, makeItem } from './items/items.js';
import { createInventory } from './items/inventory.js';
import { createItemRenderer } from './items/icons.js';
import { createHeroTextures } from './hero/textures.js';
import { createPortraitModel } from './hero/portrait.js';
import { createPortraitView } from './ui/portraitView.js';
import { createCreation } from './ui/creation.js';
import { createMessages, createSkillLog } from './ui/messages.js';
import { createPlaceName } from './ui/placeName.js';
import { createDeathScreen } from './ui/deathScreen.js';
import { createCharWindow } from './ui/charWindow.js';
import { createTradeWindow } from './ui/tradeWindow.js';
import { createDialogueWindow } from './ui/dialogueWindow.js';
import { createJournal } from './ui/journal.js';
import { createQuestSystem } from './quests/questSystem.js';
import { createHealthHud } from './ui/healthHud.js';
import { createNpcs } from './entities/NPC.js';
import { createMounts } from './entities/Mount.js';
import { createRiding } from './mount/riding.js';
import { updateFood } from './items/food.js';
import { buildMapImage } from './map/mapImage.js';
import { createMapRenderer } from './map/mapView.js';
import { loadExploration, revealAll, revealAround, syncExploration } from './map/exploration.js';
import { createMinimap } from './ui/minimap.js';
import { createFullMap } from './ui/fullMap.js';
import { setupMenu } from './ui/menu.js';
import { createDebug } from './debug/debug.js';
import { logEvent, instrumentRenderer, createGpuWatch, watchOverlays, frameStart, beforeRender, afterRender, frameEnd } from './debug/eventLog.js';
import { createProfiler, pBegin, pEnd, tagSystem } from './debug/profiler.js';
import { createHitchWatch } from './debug/hitches.js';
import { createCameraRig, updateCamera } from './camera/camera.js';
import { createDynamicResolution } from './camera/resolution.js';
import { setupLighting, updateShadowCamera } from './world/lighting.js';
import { setupInput } from './input/input.js';
import { setupHotkeys } from './input/keys.js';

// The world is generated from the layer set (CONFIG.world.layers, world/landform.js) by the passes of src/worldgen/ in a fixed
// order (each pass reads what the earlier ones made: elevation → roads → forest → shores → colours → rock faces → placement →
// walk grid). Random numbers come from DERIVED streams: the placement passes draw per chunk (worldgen/placement.js), and every
// hand-built site or builder below runs in its own stream, inStream(['site', 'radim'], …), so what one makes does not depend on
// which ran before it. Shared runtime objects travel in `ctx` / are passed explicitly.
const tick = () => new Promise(r => setTimeout(r, 0));   // yield to the browser so the loading text can paint

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
instrumentRenderer(renderer, 'main', true);   // render event log (debug/eventLog.js, F3)
renderer.setPixelRatio(Math.min(devicePixelRatio, CONFIG.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // r187 removed PCFSoftShadowMap; PCF + shadow.radius gives the soft edge
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(CONFIG.colors.page, 1);   // dark neutral; the scene background (the sky backdrop, camera.js) covers it every frame
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();

const loading = document.getElementById('loading'), step = async msg => { loading.textContent = msg; await tick(); };
const sun = setupLighting(scene), rig = createCameraRig(renderer, scene), camera = rig.camera;
const entities = new EntityManager(); registerEntityTypes(entities);
const ctx = { renderer, scene, camera, entities };
await step('Shaping the land…'); buildHeightmap();
await step('Treading the paths…'); planPaths(); computeForest();
await step('Smoothing the shores…'); computeShore();
await step('Painting the terrain…'); computeTerrainColors(); computeRockFaces();
  tagSystem(scene, 'terrain', () => buildTerrain(scene)); tagSystem(scene, 'rocks', () => buildRockFaces(scene)); tagSystem(scene, 'water', () => buildWater(scene));
  bakeShoreTextures(renderer); bakeRockTexture(renderer);   // shader noise → textures, once (GPU, no rand)
await step('Raising the rocks…'); tagSystem(scene, 'rocks', () => buildRocks(scene)); tagSystem(scene, 'village', () => inStream(['site', 'radim'], () => buildVillage(scene)));
const bridgeMesh = tagSystem(scene, 'village', () => inStream(['site', 'bridge'], () => buildBridge(scene))), fordMesh = tagSystem(scene, 'water', () => inStream(['site', 'ford'], () => buildFord(scene)));
tagSystem(scene, 'vegetation', () => inStream(['site', 'reeds'], () => buildReeds(scene)));
tagSystem(scene, 'village', () => inStream(['site', 'lhota'], () => buildLhota(scene)));   // the town of Lhota on the hill south of the river (before the forests: its footprints keep them out)
await step('Planting the forests…'); tagSystem(scene, 'vegetation', () => inStream(['vegetation'], () => buildVegetation(scene))); finalizeGrid();
tagSystem(scene, 'village', () => buildHitching(scene));   // the hitching post in Radim (no rand; blocks its cells)
sortDrawOrder(scene);   // static meshes front to back along the fixed view direction: less overdraw, same image
tagSystem(scene, 'clouds', () => inStream(['sky'], () => buildSkyLife(scene))); const player = inStream(['player'], () => new Player(scene)); tagSystem(scene, 'combat', () => scene.add(strawMesh, splinterMesh, marker));   // the Player builds the hero model
const pickTargets = [...terrainChunks, ...rockChunks, bridgeMesh, fordMesh];
{ const s = nearestFree(cellOf(VX + VIL.heroStart[0]), cellOf(VZ + VIL.heroStart[1])); player.teleport(cellCenter(s[0]), cellCenter(s[1]), Math.PI / 4); player.setSpawn(); }
entities.add(player); player.applyAppearance();   // the hero's sex and looks (rebuilt again when a save is loaded)
dummySpawns.forEach((d, i) => entities.add(new Dummy('dummy-' + i, d)));   // world entities: ids follow the config order
createNpcs(scene, entities);                                               // friendly villagers (CONFIG.npcs): the merchant Bořek in Radim
const mounts = createMounts(scene, entities);                              // riding animals (data/mounts.csv), tied at the hitching post
const spawners = createSpawners(ctx); spawners.sync();                      // spawn points (CONFIG.spawners): the bandit camp at the forest edge

await step('Drawing the map…'); const mapImage = buildMapImage(), mapRenderer = createMapRenderer(mapImage);   // the map image, painted once from the world data

// UI, save system, debug mode. Loading a save replaces gameState; entities re-bind to it and the camera snaps to the hero.
const focus = new THREE.Vector3();
const snapCamera = () => { focus.set(player.x, player.y, player.z); updateCamera(rig, 0, focus, true); marker.material.opacity = 0; };
const notify = createMessages(), riding = createRiding(ctx, { notify: (t, k) => notify(t, k), isPaused: () => paused() }), skillGain = createSkillLog(), placeName = createPlaceName(), deathScreen = createDeathScreen(player);
// items: the pack and equipment (items/inventory.js); a thrown-away item lands in a bag just behind the hero
const dropToGround = inst => { const a = player.rot + Math.PI; dropIntoBag(scene, entities, player.x + Math.sin(a) * .5, player.z + Math.cos(a) * .5, [inst]); };
const inventory = createInventory({ entities, notify, dropToGround });
logEvent('icons', `rendering ${Object.keys(ITEMS).length} item icons (own renderer)`); const itemArt = createItemRenderer(); logEvent('icons', 'icons done'); instrumentRenderer(itemArt.renderer, 'portrait');   // item icons (rendered once now); its renderer then draws the hero portrait
const portraitModel = createPortraitModel(createHeroTextures()), portrait = createPortraitView(itemArt, portraitModel);   // high-detail hero: character window + creation
const charWin = createCharWindow({ player, inventory, icons: itemArt.icons, preview: portrait, onToggle: open => { if (open) closeWindows(charWin); updateAiPause(); } });   // enemy AI pauses while it is open (the Postava button opens it too)
const fullMap = createFullMap(mapRenderer, { player, entities, onToggle: () => updateAiPause() });   // M: the full map (the AI pauses too)
const tradeWin = createTradeWindow({ player, inventory, notify, icons: itemArt.icons, onToggle: () => updateAiPause() });   // a merchant's goods (the AI pauses too)
const quests = createQuestSystem({ player, inventory, notify });   // quest states and progress (gameState.quests), kills, rewards
const dialogueWin = createDialogueWindow({ player, quests, onToggle: () => updateAiPause() });   // NPC dialogues from quests/dialogues.js (the AI pauses too)
const journal = createJournal({ quests, icons: itemArt.icons, onToggle: () => updateAiPause() });   // Q: the quest journal (the AI pauses too)
// every game window but the one asked for (only one of them is open at a time; the loot panel belongs to the character window)
const closeWindows = keep => { for (const w of [charWin, fullMap, tradeWin, dialogueWin, journal]) if (w !== keep) w.close(); };
const healthHud = createHealthHud({ player, icons: itemArt.icons });   // bottom left: the vertical health bar and the food effects above it
const minimap = createMinimap(mapRenderer, { player, entities, onClick: () => toggleMap() });
function updateAiPause() { entities.aiPaused = charWin.isOpen || fullMap.isOpen || tradeWin.isOpen || dialogueWin.isOpen || journal.isOpen; }
let creation = null;   // the character creation dialog (below); nothing is saved while it is open
const saves = createSaveSystem({ scene, entities, notify, canSave: () => !creation?.isOpen, beforeSave: () => syncExploration(0, true), onStateApplied: () => { resolution.hold(); loadExploration(); revealAround(player.x, player.z); spawners.sync(); entities.syncMeshes(); snapCamera(); resetSkillMessages(); pendingLoot = pendingTalk = pendingFire = null; charWin.closeFire(); nameLabels?.reset(); tradeWin.close(); dialogueWin.close(); journal.close(); healthHud.reset(); deathScreen.reset(); inventory.events.emit('changed'); } });
const profiler = createProfiler(renderer, scene);   // debug mode: CPU / GPU time per system (measures only)
const resolution = createDynamicResolution(renderer, profiler);   // ~85% resolution only while frames run over budget
creation = createCreation({ view: portrait, onStart: hero => saves.newGame(hero) });   // new game: choose sex, name and looks first
const menu = setupMenu(saves, () => { closeWindows(); creation.open({ cancellable: true }); }), hitches = createHitchWatch(), debug = createDebug(ctx, { profiler, resolution, hitches }),   // hitches: frames over CONFIG.debug.hitchMs → the render event log
  fx = tagSystem(scene, 'combat', () => createCombatFx(ctx));
const paused = () => menu.isOpen || creation.isOpen;
const nameLabels = createNameLabels(ctx, { isPaused: paused });   // names over enemies, animals and NPCs coming onto the screen
// loot bags: a left click opens one within reach, or walks to it and opens it on arrival
let pendingLoot = null;
const inLootRange = b => Math.hypot(b.x - player.x, b.z - player.z) <= CONFIG.inventory.lootRange;
// friendly NPCs: a right click talks to one within CONFIG.npc.talkRange (a merchant opens his trade window), or walks there first
let pendingTalk = null;
const inTalkRange = n => Math.hypot(n.x - player.x, n.z - player.z) <= CONFIG.npc.talkRange;
function talkTo(n) {
  pendingLoot = pendingFire = null;
  if (!inTalkRange(n)) { pendingTalk = updateInput.walkTo(n, true) ? n : null; return; }
  pendingTalk = null; player.path.length = 0; player.rot = Math.atan2(n.x - player.x, n.z - player.z);
  if (n.isMerchant) { closeWindows(tradeWin); tradeWin.open(n); }
  else if (n.dialogue) { closeWindows(dialogueWin); dialogueWin.open(n); }   // quests/dialogues.js
  else n.interact(player);
}
// fire pits: a right click opens the Ohniště panel within CONFIG.cooking.range, or walks there and opens it on arrival
let pendingFire = null;
const inFireRange = p => Math.hypot(p.x - player.x, p.z - player.z) <= CONFIG.cooking.range;
function useFire(p) {
  pendingLoot = pendingTalk = pendingFire = null;
  if (!inFireRange(p)) { pendingFire = updateInput.walkTo(p, true) ? p : null; return; }
  pendingFire = null; player.path.length = 0; player.rot = Math.atan2(p.x - player.x, p.z - player.z);
  closeWindows(charWin); charWin.openFire(p);
}
const updateInput = setupInput(ctx, pickTargets, { isPaused: paused, canTeleport: () => debug.enabled, onTeleport: (x, z) => { player.teleport(x, z); entities.syncMeshes(); snapCamera(); },
  onTalk: talkTo, firePits, onFire: useFire,
  onLoot: bag => { pendingTalk = pendingFire = null; if (inLootRange(bag)) { pendingLoot = null; charWin.openLoot(bag); } else if (updateInput.walkTo(bag, true)) pendingLoot = bag; },
  onWalk: () => { pendingLoot = pendingTalk = pendingFire = null; } });
inventory.events.on('lootChanged', bag => { if (bag.empty) entities.remove(bag); });   // an emptied bag disappears
const quickEquip = cls => { if (inventory.quickEquip(cls)) notify(`${player.weapon.name}: švih ${player.weapon.swingTime} s · dosah ${player.weapon.reach}`); };
const giveAll = () => { for (const id of Object.keys(ITEMS)) inventory.addToPack(makeItem(id, ITEMS[id].stackable ? 10 : 1)); notify('Debug: one of every item added to the pack'); };
const clearanceCheck = async () => {   // debug: the shield clearance check (debug/clearance.js), report in the console
  const { runClearanceCheck } = await import('./debug/clearance.js');
  const r = runClearanceCheck({ portraitModel, hero: player.hero, equipment: gameState.player.equipment });
  console.table(r.rows); console.table(r.grips);
  notify(`Shield clearance: ${r.ok ? 'OK' : 'FAIL'} · min gap ${r.minGap.toFixed(3)} · portrait grip ${r.gripOk ? 'OK' : 'FAIL'} (${r.rows.length + r.grips.length} checks, see console)`, r.ok ? 'ok' : 'error');
  return r;
};
const toggleChar = () => { if (!menu.isOpen && !creation.isOpen) { closeWindows(charWin); charWin.toggle(); } };
function toggleMap() { if (!menu.isOpen && !creation.isOpen) { closeWindows(fullMap); fullMap.toggle(); } }
function toggleJournal() { if (!menu.isOpen && !creation.isOpen) { closeWindows(journal); journal.toggle(); } }
document.getElementById('questbtn').addEventListener('click', e => { toggleJournal(); e.currentTarget.blur(); });
// debug mode: warn about a fire pit the default camera cannot see (world/firePits.js firePitOcclusion)
function checkFirePits() {
  for (const p of firePits) {
    const r = firePitOcclusion(scene, p);
    if (r.occluded) { console.warn(`Fire pit of ${p.name} is occluded from the camera (${Math.round(r.share * 100)} % of the rays):`, r.hits); notify(`Debug: the fire pit of ${p.name} is hidden from the camera (${r.hits.join(', ')})`, 'error'); }
  }
}
cookingEvents.on('cooked', ({ item }) => notify(`Upečeno: ${ITEMS[item.id]?.name ?? item.id} × ${item.n}`));
const markFlash = () => { logEvent('mark', 'FLASH SEEN', true); notify('FLASH SEEN – written to the render event log (F3, console)'); };
const debugReveal = () => { if (debug.enabled) { revealAll(); notify('Debug: the whole map revealed'); } };
setupHotkeys({ F5: () => { if (!creation.isOpen) saves.save(); }, F9: () => { if (!creation.isOpen) saves.load(); }, F3: () => { debug.toggle(); if (debug.enabled) checkFirePits(); },
  Escape: () => { if (creation.isOpen) { if (creation.cancellable) creation.close(); } else if (fullMap.isOpen) fullMap.close(); else if (dialogueWin.isOpen) dialogueWin.close(); else if (journal.isOpen) journal.close(); else if (tradeWin.isOpen) tradeWin.close(); else if (charWin.isOpen) charWin.close(); else if (!menu.isOpen && player.target) player.setTarget(null); else menu.toggle(); },   // Esc closes the window, then clears the target
  e: () => riding.toggle(), E: () => riding.toggle(),   // climb on a riding animal in reach / step down
  c: toggleChar, C: toggleChar, i: toggleChar, I: toggleChar, m: toggleMap, M: toggleMap, q: toggleJournal, Q: toggleJournal,
  g: () => { if (debug.enabled) giveAll(); }, G: () => { if (debug.enabled) giveAll(); },
  h: () => debug.toggleHalfRes(), H: () => debug.toggleHalfRes(),   // debug mode: half resolution (CPU / GPU test)
  p: () => markFlash(), P: () => markFlash(),   // writes "FLASH SEEN" into the render event log (any time)
  k: () => { if (debug.enabled) clearanceCheck(); }, K: () => { if (debug.enabled) clearanceCheck(); },   // debug mode: shield clearance check
  r: debugReveal, R: debugReveal,   // debug mode: reveal the whole map
  ...Object.fromEntries(CONFIG.combat.quickEquipKeys.map((cls, i) => [String(i + 1), () => quickEquip(cls)])) });   // 1 / 2 / 3 / 4: equip a dagger / sword / axe / mace from the pack
combatEvents.on('death', ({ entity, killer }) => {
  if (entity === player) {   // the death screen fades in (ui/deathScreen.js); every enemy forgets the hero
    closeWindows(); pendingLoot = pendingTalk = pendingFire = null;
    for (const e of entities.byType('enemy')) if (e.combat.target === player) e.loseTarget();
  } else if (entity.type === 'enemy') {
    if (killer === player) gameState.stats.kills++;
    const items = rollEnemyLoot(entity), a = Math.random() * Math.PI * 2;   // a loot bag beside the body, gone with it
    if (items.length) dropIntoBag(scene, entities, entity.x + Math.cos(a) * .7, entity.z + Math.sin(a) * .7, items, { expiresAt: entity.state.diedAt + CONFIG.loot.corpseTime });
  }
});
combatEvents.on('skill', skillGain);
combatEvents.on('respawn', ({ entity }) => { if (entity === player) { entities.syncMeshes(); snapCamera(); } });   // woke up at the nearest settlement
entities.syncMeshes(); snapCamera();
loadExploration(); resetSkillMessages(); if (!saves.loadOnStart()) creation.open();   // no save: create the hero before the world shows
// Compile every material's shader now, behind the loading screen, and render one frame (the shadow-map programs and the
// shadow map itself), so no program compiles in the first frames of play (log: "programs").
await step('Preparing the shaders…'); await renderer.compileAsync(scene, camera); renderer.render(scene, camera);
// ?regress=<label>[&against=<label>]: fingerprint and photograph the world before the first frame of play (debug/regress.js, DESIGN.md §19.8)
{ const q = new URLSearchParams(location.search); if (q.has('regress')) { await step('Regression check…'); const { runRegression } = await import('./debug/regress.js');
  await runRegression(ctx, { label: q.get('regress') || 'run', against: q.get('against'), sun, groundY, mapImage }).catch(e => console.error('[regress]', e)); } }
watchOverlays({ hidden: ['creation', 'menu', 'deathfade', 'fullmap', 'trade', 'dialog', 'journal', 'windows'], opacity: ['placename', 'deathfade'], removed: ['loading'] });
loading.remove();
const gpuWatch = createGpuWatch(renderer, scene);
Object.assign(window, { renderer, scene, camera, hero: player, dummies: entities.byType('dummy'), findPath, groundY, PATHS, GATES, FORD, TOWN, ringInfo, heightAt, isFree, cellOf,
  game: { gameState, entities, player, saves, menu, debug, fx, inventory, charWin, tradeWin, dialogueWin, journal, quests, healthHud, creation, portrait, portraitModel, profiler, hitches, resolution, spawners, clearanceCheck, minimap, fullMap, mapRenderer, mounts, riding } });   // console debugging & smoke checks

const timer = new THREE.Timer(); timer.connect(document);
const statsEl = document.getElementById('stats'), perfEl = document.getElementById('perf'); let fpsAcc = 0, fpsN = 0;
renderer.setAnimationLoop(ts => {
  hitches.begin(ts); frameStart(); profiler.frameStart();   // debug mode only: per-system timing (pBegin / pEnd do nothing while it is off)
  timer.update(); const dt = Math.min(Math.max(timer.getDelta(), 0), .1), t = timer.getElapsed();
  waveTime.value = t;
  if (!paused()) { gameState.time += dt; updateFood(player, dt); updateCooking(); pBegin('input'); updateInput(); pEnd(); pBegin('entities'); entities.update(dt, t); spawners.update(); pEnd(); placeName.update(player, dt); }
  pBegin('entities'); entities.syncMeshes(); pEnd(); pBegin('combat'); updateEffects(paused() ? 0 : dt); pEnd();
  pBegin('clouds'); updateSkyLife(dt, t, focus); pEnd(); pBegin('water'); updateFord(dt, t); pEnd();
  pBegin('village');
  for (const v of vanes) v.rotation.y = .6 + Math.sin(t * .3 + v.userData.ph) * .8;
  updateSmoke(t);
  for (const f of banners) { f.rotation.y = Math.sin(t * 1.3) * .3; f.rotation.z = Math.sin(t * 2.1) * .05; }
  updateFirePits(dt, t);
  pEnd();
  pBegin('camera'); focus.set(player.x, player.y, player.z); updateCamera(rig, dt, focus); updateShadowCamera(sun, focus); pEnd();
  nextAnchorFrame();
  pBegin('combat'); fx.update(dt); pEnd();   // fx adds the shake after the camera is placed
  pBegin('ui'); nameLabels.update(dt); pEnd();
  beforeRender(); profiler.renderBegin(); resolution.renderBegin(); hitches.renderBegin(); renderer.render(scene, camera); hitches.renderEnd(); resolution.renderEnd(); profiler.renderEnd(); afterRender(); gpuWatch();
  pBegin('ui');
  charWin.update(dt, t); creation.update(dt, t); deathScreen.update(paused() ? 0 : dt);
  if (pendingLoot && (!pendingLoot.manager || !player.alive)) pendingLoot = null;
  if (pendingLoot && inLootRange(pendingLoot)) { charWin.openLoot(pendingLoot); pendingLoot = null; }
  else if (pendingLoot && !player.path.length) pendingLoot = null;   // stopped short of it (blocked)
  if (pendingTalk && (!pendingTalk.manager || !player.alive || paused())) pendingTalk = null;
  if (pendingTalk && inTalkRange(pendingTalk)) talkTo(pendingTalk);
  else if (pendingTalk && !player.path.length) pendingTalk = null;
  if (pendingFire && (!player.alive || paused())) pendingFire = null;
  if (pendingFire && inFireRange(pendingFire)) useFire(pendingFire);
  else if (pendingFire && !player.path.length) pendingFire = null;
  tradeWin.update(); dialogueWin.update(); healthHud.update(dt); riding.update();
  revealAround(player.x, player.z); syncExploration(dt);   // fog of war on the maps (only re-checked after moving)
  minimap.update(dt); fullMap.update(dt);
  saves.update(dt);
  debug.update(dt);
  statsEl.textContent = `${player.weapon.name} · Kills ${gameState.stats.kills} · Dummy hits ${gameState.stats.dummyHits}`;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { const r = renderer.info.render; perfEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · ${r.calls} draws · ${(r.triangles / 1000).toFixed(0)}k tris`; fpsAcc = 0; fpsN = 0; }
  resolution.update(dt);
  pEnd(); profiler.frameEnd(dt); frameEnd(); hitches.end();
});
