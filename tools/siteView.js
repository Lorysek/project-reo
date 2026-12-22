// The 3D view of the site prefabs' page (tools/sites.html): the planned site as the game builds it. This document runs the game's own
// boot passes (src/main.js, in its order) on the test ground: terrain and its colours, shores, water, roads, rocks, the sites' builders,
// crossings, plants, the walk grid, with the game's materials, lights, sky and isometric camera. There is no geometry of its own here.
// The game's modules keep the world in module state, so every plan gets a fresh document: sites.js loads this page in a new
// iframe and swaps it in when it is ready. window.parent.siteHost = { R (planOn's result), pose, plants, ready(view), failed(error) }.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { installPlan, layRoads, openTestWorld } from './siteWorld.js';
import { checkRoads } from './roadChecks.js';
import { checkParts, recordBuild } from './siteParts.js';

const DIST = 260;   // the camera's distance from its target (the projection is parallel: only the fog and the clipping know it)

async function boot(host) {
  const { R } = host, t0 = performance.now(), game = await openTestWorld(R.seed); installPlan(game, R);   // before the modules below: some read the water when they load
  const { CONFIG } = game, src = p => import('../src/' + p);
  const [{ inStream }, pathsMod, shoreline, terrain, rockFaces, water, { bakeRockTexture }, { bakeShoreTextures }, grid, { buildRocks }, village, fires, { buildHitchingPost, buildSites }, { banners }, { buildCrossings, updateFord },
    { buildReeds }, { buildVegetation, computeForest }, { ChunkedMerge }, { createCameraRig, ISO_DIR }, { setupLighting, SUN_DIR }] = await Promise.all(['utils/random.js', 'world/paths.js', 'world/shoreline.js', 'world/terrain.js', 'world/rockFaces.js', 'world/water.js',
    'shaders/rock.js', 'shaders/shore.js', 'nav/grid.js', 'world/rocks.js', 'sites/build/village.js', 'sites/build/firePits.js', 'sites/build/index.js', 'sites/build/court.js', 'sites/crossings/index.js', 'world/reeds.js', 'world/vegetation.js',
    'world/chunks.js', 'camera/camera.js', 'world/lighting.js'].map(src));

  // the renderer, the lights and the camera as in main.js
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, CONFIG.maxPixelRatio)); renderer.setSize(innerWidth, innerHeight); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene(), sun = setupLighting(scene), { camera } = createCameraRig(renderer, scene), reach = Math.min(120, (R.P?.reach || R.P?.R || 30) + 8);
  // the game's sun shadow follows the hero; here it covers the whole site, the fog starts behind it
  { const c = sun.shadow.camera; Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, far: 480 }); c.updateProjectionMatrix(); sun.shadow.mapSize.set(4096, 4096); sun.position.copy(SUN_DIR).multiplyScalar(220); }
  scene.fog.near = DIST + reach + CONFIG.fog.near; scene.fog.far = DIST + reach + CONFIG.fog.far;

  const { bed } = layRoads(game, pathsMod); computeForest(); shoreline.computeShore(); terrain.computeTerrainColors(); rockFaces.computeRockFaces();
  terrain.buildTerrain(scene); rockFaces.buildRockFaces(scene); water.buildWater(scene); bakeShoreTextures(renderer); bakeRockTexture(renderer);
  buildRocks(scene);
  const rec = recordBuild(scene, ChunkedMerge), plants = new THREE.Group(); scene.add(plants);
  try { buildSites(rec.scene); buildCrossings(rec.scene);
    inStream(['site', 'reeds'], () => buildReeds(plants)); inStream(['vegetation'], () => buildVegetation(plants)); grid.finalizeGrid(); buildHitchingPost(rec.scene); } finally { rec.stop(); }
  const parts = R.P ? checkParts(R.P, rec.pieces, CONFIG) : null, { groundY } = await src('nav/ground.js'), { SMALL_PREFABS } = await src('sites/index.js');
  // roads, water and gates, on the walk grid as the game has it (tools/roadChecks.js)
  const roads = checkRoads({ Wd: game.LF.Wd, water: game.LF.WATER, S: R.S, paths: pathsMod.PATHS, report: pathsMod.ROAD_REPORT, small: R.S.sites.filter(P => SMALL_PREFABS.includes(P.prefab)).map(P => P.id), bed, grid: { ...grid.NAV, mountFree: grid.mountFree }, groundY });

  const controls = new OrbitControls(camera, renderer.domElement); camera.zoom = CONFIG.view.height / (1.36 * (R.P?.R || R.P?.r || 30) + 14); controls.minZoom = .1; controls.maxZoom = 8;
  const home = { pos: ISO_DIR.clone().multiplyScalar(DIST).toArray(), target: [0, R.Wd.coarseHeightAt(0, 0), 0], zoom: camera.zoom };
  const setPose = p => { controls.target.fromArray(p.target); camera.position.fromArray(p.pos); if (p === home) camera.position.add(controls.target); camera.zoom = p.zoom; camera.updateProjectionMatrix(); controls.update(); };
  setPose(host.pose || home);
  await renderer.compileAsync(scene, camera);
  const timer = new THREE.Timer(); timer.connect(document);
  const frame = () => { timer.update(); const dt = Math.min(Math.max(timer.getDelta(), 0), .1), t = timer.getElapsed(); water.waveTime.value = t;
    updateFord(dt, t); for (const v of village.vanes) v.rotation.y = .6 + Math.sin(t * .3 + v.userData.ph) * .8; village.updateSmoke(t);
    for (const f of banners) { f.rotation.y = Math.sin(t * 1.3) * .3; f.rotation.z = Math.sin(t * 2.1) * .05; } fires.updateFirePits(dt, t);
    controls.update(); renderer.render(scene, camera); };
  frame(); renderer.setAnimationLoop(frame);
  host.ready({ window, renderer, scene, camera, controls, plants, parts, roads, paths: pathsMod.PATHS, crossings: game.LF.WATER.crossings, ms: performance.now() - t0, home: () => setPose(home),
    pose: () => ({ pos: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom }), close() { renderer.setAnimationLoop(null); renderer.dispose(); renderer.forceContextLoss(); } });
}
const host = window.parent !== window && window.parent.siteHost;
if (host) boot(host).catch(e => { console.error(e); host.failed(e); });
else document.body.textContent = 'This is the 3D view of tools/sites.html; open that page.';
