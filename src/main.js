// Entry point: renderer & scene, world generation in a fixed order, game loop.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { VIL, VX, VZ } from './world/constants.js';
import { FORD, GATES, TOWN, ringInfo } from './world/layout.js';
import { buildHeightmap, heightAt } from './world/heightmap.js';
import { PATHS, planPaths } from './world/paths.js';
import { computeShore } from './world/shoreline.js';
import { buildTerrain, computeTerrainColors, terrainChunks } from './world/terrain.js';
import { buildRockFaces, computeRockFaces, rockChunks } from './world/rockFaces.js';
import { buildWater, waveTime } from './world/water.js';
import { cellCenter, cellOf, finalizeGrid, isFree, nearestFree } from './nav/grid.js';
import { groundY } from './nav/ground.js';
import { findPath } from './nav/pathfinding.js';
import { buildRocks } from './world/rocks.js';
import { buildVillage, dummies, fire, updateSmoke, vanes } from './world/village.js';
import { buildBridge } from './world/bridge.js';
import { banners } from './world/court.js';
import { buildFord, updateFord } from './world/ford.js';
import { buildReeds } from './world/reeds.js';
import { buildVegetation, computeForest } from './world/vegetation.js';
import { buildSkyLife, updateSkyLife } from './world/sky.js';
import { hero } from './hero/state.js';
import { buildHero } from './hero/model.js';
import { updateHero } from './hero/movement.js';
import { marker, strawMesh, updateEffects } from './hero/effects.js';
import { createCameraRig, updateCamera } from './camera/camera.js';
import { setupLighting, updateShadowCamera } from './world/lighting.js';
import { setupInput } from './input/input.js';

// The generation calls below run in a FIXED ORDER: every step draws from the single seeded `rand` stream,
// so reordering them changes the world. Shared runtime objects travel in `ctx` / are passed explicitly.
const tick = () => new Promise(r => setTimeout(r, 0));   // yield to the browser so the loading text can paint

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, CONFIG.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // r187 removed PCFSoftShadowMap; PCF + shadow.radius gives the soft edge
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();

const loading = document.getElementById('loading'), step = async msg => { loading.textContent = msg; await tick(); };
const sun = setupLighting(scene), rig = createCameraRig(renderer, scene), camera = rig.camera;
const ctx = { renderer, scene, camera };
await step('Shaping the land…'); buildHeightmap();
await step('Treading the paths…'); planPaths(); computeForest();
await step('Smoothing the shores…'); computeShore();
await step('Painting the terrain…'); computeTerrainColors(); computeRockFaces(); buildTerrain(scene); buildRockFaces(scene); buildWater(scene);
await step('Raising the rocks…'); buildRocks(scene); buildVillage(scene);
const bridgeMesh = buildBridge(scene), fordMesh = buildFord(scene); buildReeds(scene);
await step('Planting the forests…'); buildVegetation(scene); finalizeGrid();
buildSkyLife(scene); buildHero(scene); scene.add(strawMesh, marker);
const pickTargets = [...terrainChunks, ...rockChunks, bridgeMesh, fordMesh];
{ const s = nearestFree(cellOf(VX + VIL.heroStart[0]), cellOf(VZ + VIL.heroStart[1])); hero.x = cellCenter(s[0]); hero.z = cellCenter(s[1]); hero.rot = hero.targetRot = Math.PI / 4; hero.y = groundY(hero.x, hero.z); }
const updateInput = setupInput(ctx, pickTargets);
updateCamera(rig, 0, new THREE.Vector3(hero.x, groundY(hero.x, hero.z), hero.z), true);
loading.remove();
Object.assign(window, { renderer, scene, camera, hero, dummies, findPath, groundY, PATHS, GATES, FORD, TOWN, ringInfo, heightAt, isFree, cellOf });   // console debugging & smoke checks

const timer = new THREE.Timer(); timer.connect(document);
const statsEl = document.getElementById('stats'), perfEl = document.getElementById('perf'); let fpsAcc = 0, fpsN = 0;
const focus = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(Math.max(timer.getDelta(), 0), .1), t = timer.getElapsed();
  waveTime.value = t;
  updateInput(); updateHero(dt, t); updateEffects(dt); updateSkyLife(dt, t, focus); updateFord(dt, t);
  for (const v of vanes) v.rotation.y = .6 + Math.sin(t * .3 + v.userData.ph) * .8;
  updateSmoke(t);
  for (const f of banners) { f.rotation.y = Math.sin(t * 1.3) * .3; f.rotation.z = Math.sin(t * 2.1) * .05; }
  fire.flames.forEach((f, i) => { f.scale.set(1 + Math.sin(t * 13 + i) * .15, .75 + Math.abs(Math.sin(t * 9 + i * 2.1)) * .6, 1 + Math.cos(t * 11 + i) * .15); f.rotation.y += dt * (1 + i * .4); });
  fire.light.intensity = 16 + Math.sin(t * 17) * 3 + Math.sin(t * 7.3) * 3;
  focus.set(hero.x, hero.y, hero.z); updateCamera(rig, dt, focus); updateShadowCamera(sun, focus);
  renderer.render(scene, camera);
  statsEl.textContent = 'Dummy hits: ' + hero.hits;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 1) { const r = renderer.info.render; perfEl.textContent = `${Math.round(fpsN / fpsAcc)} fps · ${r.calls} draws · ${(r.triangles / 1000).toFixed(0)}k tris`; fpsAcc = 0; fpsN = 0; }
});
