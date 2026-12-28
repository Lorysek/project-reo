# Bohemian Diorama: Design Document

The state of the game as currently implemented (`index.html` + the ES modules in `src/`). Every number below comes from the `CONFIG` object in `src/config.js`, or from the code that uses it. "Measured" marks a value read from the running game.

---

## 1. Concept and setting

- **What it is:** an isometric, low-poly exploration prototype set in the **early medieval Czech countryside (9th–10th century)**: mixed forests, meadows, a wooded sandstone upland, a winding river with a bridge and a ford, a small lake, and one fortified village with a princely court.
- **Look:** a flat-shaded **"toy diorama"**. The world is a square tile with earthy sides and floats over a sky gradient.
- **What the player does:** a single hero (an early medieval warrior with a sword, a round shield and a quilted gambeson) explores the world, walks by clicking and fights on the move with a **swing timer** (§20): a group of armoured bandits camps at a forest edge east of the village (they come back a while after being killed), and straw training dummies stand outside the ditch. Weapon and blocking **skills grow with use** (§22). Defeated bandits leave **loot bags** (bodies and bags vanish after 2 minutes); a fallen hero wakes up in the **nearest settlement** (§24). The **character window** (C / I) shows the hero, the hero's equipment, stats and a 10 × 20 pack, with weight and carry capacity (§21). Health is a vertical bar at the bottom left; in Radim the merchant **Kupec Bořek** sells food for zlaťáky (and, for development, the purple **Zkušební kupec** sells every item for 1 zlaťák); eaten food raises max health for a while, one food per category (maso, ovoce/zelenina, ostatní) (§26). The game can be saved and loaded (§19). **Stařešina Vlastimil** at the princely court gives the first quest, **Bandité u Radimi** (kill 4 bandits for 10 klobás); quests and dialogues are plain data, followed in the quest journal (Q) (§27). Under it: a central game state, an entity system with friendly NPCs, and a versioned save format (§19).

---

## 2. Technical constraints

| Constraint | Implementation |
|---|---|
| ES modules | `index.html` holds only the import map, the HUD/loading markup, the CSS and one `<script type="module" src="src/main.js">`. All code lives in native ES modules under `src/` (§2.1), loaded directly by the browser. |
| No build, no npm | three.js **r187** (`three@0.187.0`) from jsDelivr via an import map. Addons (from the same CDN folder, `three/addons/`): `BufferGeometryUtils.mergeGeometries`, `SkeletonUtils.clone` (one skeleton per character) and `CCDIKSolver` (foot placement on slopes). |
| No assets | No image files, models or fonts. All geometry is built in code and colours are vertex colours. The only texture is the **shoreline distance field**, a `DataTexture` computed in code at startup (§5.1). Procedural GLSL adds detail on the rock faces, the shore zones and the reed sway. |
| Data files | All game balance lives in `/data`: CSV tables (weapons, armour, enemies, foods, other items, loot, merchants) for Excel, JSON for structured data (rules in `config.json`, quests, dialogues, spawn points, settlements, NPCs). They are fetched and checked at startup (§28); `tables.html` shows them as tables and edits the CSV files. |
| Deterministic | Seeded **derived streams** (`seed: 9031`): every generation pass, chunk and site draws from its own `mulberry32` stream `seedOf(seed, pass, ...keys)` (`worldgen/rng.js`), and the noise is hash-based, so the world is identical on every reload and what a pass makes does not depend on what ran before it, on the order of the chunks or on the order of the builders (§3.1). |
| Pixel ratio | `min(devicePixelRatio, 2)`. |
| Render loop | `renderer.setAnimationLoop` with `THREE.Timer`, connected to the document, and a delta clamped to [0, 0.1] s. |
| Shadows | `PCFShadowMap` with `shadow.radius = 3`. three r187 removed `PCFSoftShadowMap`. Only trees, buildings, rocks and characters cast shadows (§14). |
| Resolution | Dynamic: ~85% of the pixel ratio only while frames run over budget (`camera/resolution.js`, `CONFIG.resolution`). |
| Poly budgets | Tree ≤ 300 tris, rock ≤ 80, bush ≤ 60, house ≤ 800, princely long house ≤ 3,000, outbuilding ≤ 600, Scots pine ≤ 250, sandstone tower about 60–80 per layer (a 4-lobe massive block ≈ 2,500), reed tuft 18, cattail ≈ 50. |
| Target | 60 fps on a mid-range laptop. **Not verified:** the preview browser used during development throttles rendering. The HUD shows live fps, draw calls and triangles. |
| Debug | **F3** toggles debug mode (§19.5). `window.{renderer, scene, camera, hero, dummies, findPath, groundY, PATHS, GATES, FORD, TOWN, ringInfo, heightAt, isFree, cellOf}` and `window.game = { gameState, entities, player, saves, menu, debug, fx, inventory, charWin, creation, portrait, portraitModel, profiler, resolution, spawners, clearanceCheck, minimap, fullMap, mapRenderer }` are exposed for console checks (`hero` is the Player entity, `dummies` the Dummy entities). In debug mode **G** adds one of every item (10 of each stackable) to the pack, **H** toggles half resolution, **K** runs the shield clearance check and **R** reveals the whole map. **P** (any time) writes "FLASH SEEN" into the render event log (§19.6). |

Running it: double-click `spustit.bat` (the game), `tabulky.bat` (the data tables) or `editor.bat` (the map editor, §37): they start the local dev server `node tools/devserver.js` on http://localhost:3000 (§28.5) and open the browser. Any static server that sends `.js` as `text/javascript` also runs the game (`npx serve`, a static host), but only the dev server can save the edited data tables; internet access is needed for the CDN. Opening `index.html` straight from disk (`file://`) does **not** work, because browsers block ES-module imports from `file://`. During development a small PowerShell static server with JS MIME types was used (`.claude/launch.json`, port 8765). GitHub Pages serves the same files unchanged.

### 2.1 Code structure (ES modules in `src/`)

Every module exports plain functions/constants/classes and imports exactly what it uses; there are no globals besides the debug handles on `window`. World data (heightmap arrays, shore distance field, walk grid, layout objects) belongs to the module that computes it; the generation passes import each other directly, everything else reads the world through the facade `world/worldData.js` (§2.2). Data that changes during play lives in the one `gameState` object (§19.1). Runtime handles are passed explicitly: builders that add meshes take `scene` as their first argument (`buildTerrain(scene)`, `buildVillage(scene)`, `ChunkedInstances.build(scene)` …), and input and debug mode get a small context object `ctx = { renderer, scene, camera, entities }` (`entities` is the EntityManager).

| Folder / file | Contents |
|---|---|
| `main.js` | Entry point: renderer and scene, the **boot sequence** (fixed order, see below), the player and dummy entities, inventory, item icons and the character window, the map image, minimap, full map and exploration (§25), the spawn points, loot drops and walking to a clicked bag, the hero's death (enemies forget the hero) and wake-up, the place name and death screen, save system, menu, debug mode, hotkeys, debug handles on `window`, the game loop. |
| `config.js` | `CONFIG`: every constant of the code (sizes, colours, counts, layout, seed, animation, effects, UI), with `data/config.json` merged over it and the data tables turned into `CONFIG.enemies` / `enemyKinds` / `lootTables` / `merchants` / `mounts` / `spawners` / `settlements` / `npcs`; `enemyDef(kind, member)`. |
| `data/` | Loading the data files (§28): `csv.js` (Excel-compatible CSV parser and writer), `schema.js` (the columns of every table, the shape of `config.json`), `load.js` (`loadGameData`, `readGameData`: parse, check, references; pure, also used by `tables.html`), `tablesApp.js` (the `tables.html` viewer and editor, §28.4; saves through `tools/devserver.js`, §28.5), `gameData.js` (`DATA`, loaded with top-level await before any module that imports `config.js`; `dataProblems`, `dataError`). |
| `utils/random.js` | `rand`, `rr`, `pickR` draw from the **current derived stream**; `inStream(keys, fn)` runs a builder in the stream `seedOf(CONFIG.seed, ...keys)` and restores the previous one; outside every builder the `'runtime'` stream (effects). `mulberry32`, `seedOf` re-exported from `worldgen/rng.js`. |
| `utils/noise.js`, `utils/math.js` | `hash2`, `vnoise`, `fbm` for `CONFIG.seed` (the code is `worldgen/noise.js`), also as one object `NOISE` for the passes; `clamp`, `lerp`, `smooth`, `angDiff`. |
| `utils/devserverCheck.js` | `devServerStatus()` (does the local dev server answer, and is it the current version of `tools/devserver.js`?) and `showRestartBanner(how)`; used by the map editor and `tables.html` (§28.5). |
| `worldgen/` | **Pure world generation** (no three.js, no `CONFIG`, no DOM; the same code runs in the browser and in Node, §3.1): `rng.js` (`mulberry32`, `seedOf`, `streamOf`), `noise.js` (`makeNoise(seed)`), `geom.js` (Catmull-Rom lines with per-point width and depth, nearest points, polygons), `png.js` (the PNG codec, shared with the map editor), `layers.js` (`readLayerSet`: project, vectors and rasters sampled in world coordinates; `fetchReader`), `world.js` (`createWorldData`: the object `Wd` with every world array and its lookups), `water.js` (rivers with levels, lakes, reed beds, crossings), `elevation.js` (`makeGuide`, `computeElevation`, `flattenPads`), `roads.js` (`planRoads`), `crossings.js` (which rivers lie between two points, the bridge from bank to bank, a ford's bed; §8.0.10), `shore.js` (`computeShore`, `makeBankEdge`), `colors.js` (`computeTerrainColors`, `vcolAt`), `rockFaces.js` (`createRockFaces`), `placement.js` (`computeForest`, `createPlacement`: rocks, rock-face details, vegetation as instance records), `walk.js` (`markStaticWalk`).; `pipeline.js` (all passes in order, `createWorld`), `chunkFormat.js`, `baked.js`, `hash.js` (the baked files, §38), `params.js` (`genConfig`: what the generator reads of `CONFIG`), `nav.js`, `navRules.js`, `autoRoads.js`, `habitat.js`, `spawnZones.js`, `reeds.js`. |
| `utils/geometry.js` | `M4`, `paint()` (one colour per face baked into vertex colours), `merge`, `jitter()`. |
| `world/constants.js` | Palette `C` (THREE.Color per `CONFIG.colors` entry) and world aliases (`W`, `TER`, `HALF`, `LAY`). There is no water-level constant: the level is asked per point (`world/waterLevel.js`). |
| `world/worldData.js` | **The world-data facade** (§2.2): `heightAt`, `coarseHeightAt`, `smoothHeightAt`, `slopeAt`, `groundY`, `onBridge`, `inFordZone`, `waterLevelAt`, `waterBodyLevelAt`, `waterDepthAt`, `WATER_BASE`, `shoreDistAt`, `forestAt`, `pathMaskAt`, `riverDistAt`, `vcolAt`, `rockFaceAt`, `isBlocked`, the world's extent. |
| `world/landform.js`, `world/bakedWorld.js` | The world's state, once at boot (top-level await): the **baked world** (`bakedWorld.js`: `world/`, §38; the message when it is missing or outdated; `BAKED` is its index) or, with `?generate` and in the tools, generated from the layer set `CONFIG.world.layers`. `WORLD`, the generator's parameters, `guide` and `uplandAt` (0 lowland … 1 upland), the water bodies (`WATER`), the world-data object `Wd`, the river crossings (`CROSSINGS`) (§3.1). |
| `world/sites.js` | The game's side of the sites (§8): `planWorldSites()` (the probe, then every site's plan: `SITES`, `PROBE`), `siteXZ(id, at)` (a site-relative data position in the world), `sitePlace({ site, at \| anchor })` (the same for an entry that may name a work camp's anchor, §8.0.9), `sitesOf(prefab)`, `inRockTown`; the points the data reserves at each site; `Wd.hooks.siteWater`. |
| `sites/` | **The prefabs** (§8, pure): `index.js` (`PREFABS`, `planSites`, `combine`: the hooks of all sites, `roadsAt`, `accessRoads`), `village.js`, `town.js`, `rocktown.js` (the plans), the work camps (§8.0.9): `lumbercamp.js`, `charcoal.js` and what they share, `camp.js`; `stoneWall.js` (the line of a town's stone wall, §8.0.8), `probe.js`, `ring.js`, `terrace.js`, `moat.js` (a moat joined to a river or lake, §8.0.7), `riverGates.js` (gates that face a river and their bridges, §8.0.10), `siteRadius.js` (a site's footprint radius, shared with the map editor), `place.js` (rects, picking), a town on streets (§8.0.6): `streets.js` (the network), `urban.js` (the market, the court's street), `rows.js` (the rows and yards), `bothBanks.js` (a river through the middle); `villageBanks.js` (a village on both banks of a river, joined by a ford, §8.0.11); `style.js` (`resolveStyle`, `resolveBuildingSet`), `slots.js` (the landmark slots); `build/` the meshes (`index.js` `buildSites`, `buildHitchingPost`; `village.js`, `town.js`, `townHouse.js` (the two-storey house, the yard shed and fences, the corner tower), `houseParts.js`, `look.js` (`withLook`, `LOOK`), `court.js`, `hitching.js`, `rocktown.js`, `firePits.js`, `stoneWall.js` with `dryStone.js` (the wall, its gates and towers; the stones), `camps.js` with `campSmoke.js` (the work camps; their smoke)); `landmarks/` (`index.js` `buildLandmarks`, `geo.js` `LANDMARK_GEO`, `stoneTower.js`); `crossings/` (`bridge.js`, `ford.js`, `stoneBridge.js` with `stoneDeck.js` (its curve, pure) and `stoneBridgeGeo.js`, `index.js` `buildCrossings`). |
| `world/waterLevel.js` | The water surface per point (§9): `waterLevelAt(x, z)` (site water such as a town's moat, else the lakes' and rivers'), `waterBodyLevelAt(x, z)` (lakes and rivers only: what the water planes draw), `WATER_BASE` (the lake's level, for the shader constants). |
| `world/materials.js`, `world/chunks.js` | Shared vertex-colour material `matVC`; **chunks** (`ChunkedInstances` (optional own material), `ChunkedMerge`: static geometries merged into one mesh per chunk, `chunkOf`). |
| `world/layout.js` | The water and the sites from the layer set in the shapes the builders use: the river line (`RIVER`, `RH`), the lake (`LAKE`, `lakeEdgeDist`) and its reed bed (`reedInfo`, `reedPos`), the crossings (`CROSSING_LIST`, `BRIDGES`, `FORDS`, `FORD` = the first ford; `refreshCrossings()` adds the ones the sites and the roads have laid). The sites are in `world/sites.js`. |
| `world/heightmap.js` | `buildHeightmap()`: the elevation pass, the sites' plans (§8.0), their stamps, then the levelled pads; the world arrays (`TH`, `FH`, `TPM` …) and lookups (`heightAt`, `coarseHeightAt`, `slopeAt`, the masks) re-exported from `Wd`. |
| `world/paths.js` | `planPaths()`: the roads of the layer set (`worldgen/roads.js`) with the sites' anchors (`SITES.anchor`: gates, a town's market and court), the cells roads must avoid and the earthworks they must not cut; `PATHS`, `ROAD_REPORT` (§6). |
| `world/shoreline.js` | `computeShore()`: the shore pass (`worldgen/shore.js`) and its `DataTexture`; `bankEdge`, the CPU mirror of the bank-edge noise. |
| `world/terrain.js` | `computeTerrainColors()`: the colour pass (`worldgen/colors.js`) with the sites' own ground (`SITES.paintSite`, `paintEarthworks`: trampled dirt, gardens, fields, a town's ground and market, the earthworks); the chunked terrain mesh; diorama skirt. |
| `world/rockFaces.js` | Large rock faces: the rock-face pass (`worldgen/rockFaces.js`: masks, Voronoi features, sparse features) and the displaced meshes. |
| `world/water.js` | Water planes and the wave-time uniform. |
| `world/rocks.js`, `sites/build/rocktown.js` | Grey boulders and outcrops and the rock-face decoration from the placement records, the rock town's fallen blocks (`buildRocks`: every `rocktown` site); the sandstone rock town (oval-lobed towers; `TOWN_LOBES`: every tower's base ovals, for the map). |
| `sites/build/firePits.js` | One fire pit per settlement (§32): `buildFirePits(scene)` (stones, logs, spit posts, flames, light, the spit with its meat, sparks and smoke), `firePits` (their places), `updateFirePits(dt, t)` (flames, light and the cooking look), `firePitOcclusion(scene, pit)` (the debug check that the camera sees it). |
| `world/reeds.js` | Lake reed bed. |
| `world/vegetation.js`, `world/placing.js` | Every instanced plant from the placement records (`place('plants')`, `place('scatter')`) plus the rock town's plants; `placing.js`: the forest mask with the sites' clearings (`computeForest`), the groups of placed objects (`place`: from the baked files, or placed now), records → chunked instances (`addRecords`). |
| `world/settlements.js` | Settlements: every village and town site, with what `data/settlements.json` adds (§24): `getSettlements()`, `nearestSettlement(x, z)`, `settlementAt(x, z)`. |
| `world/sky.js`, `world/lighting.js` | Birds and clouds (they feed the cloud-shadow uniform); sun + hemisphere light, `SUN_DIR`, shadow-frustum follow. |
| `shaders/` | Shader injections: `cloudShadow.js` (all lit materials), `shore.js` (terrain shore zones; `bakeShoreTextures`), `rock.js` (rock faces; `bakeRockTexture`), `water.js` (waves, ford/reed shallows), `fords.js` (the distance to the nearest ford for both); `bake.js` (`bakeTexture`: renders a GLSL pattern once into a texture at startup). The reed sway shader stays next to the reeds in `world/reeds.js`. |
| `world/drawOrder.js` | `sortDrawOrder(scene)`: stores the triangles of static meshes front to back along the fixed view direction (instanced ones top down), so hidden pixels are rejected before shading. |
| `nav/grid.js`, `nav/ground.js` | Walk grid (`blocked`/`occupied`, `markRect`, `finalizeGrid` (starts from the static walk pass `worldgen/walk.js`, then the sites' own cells), `nearestFree`, `mountFree`: room for a riding animal, §15); walkable height (`groundY`, bridge deck, ford zone). |
| `nav/astar.js`, `nav/pathfinding.js` | Generic grid A* with a min-heap; hero `findPath` with string pulling. |
| `hero/` | `model.js` (the character model for the hero and enemies: `buildCharacterModel`, worn equipment `setEquipmentModel` (bakes body + equipment into one cached skinned geometry), silhouette, hit flash, `animateCharacter`), `rig.js` (the skeleton: `BONE_NAMES`, bind positions, the per-sex template cloned with `SkeletonUtils.clone`, `bakeFrames` and the skin rules), `clips.js` (`getClips`: every AnimationClip generated in code: gait with analytic leg IK, idle, stance, guard, wind-up, strike, death, additive hit and block), `animator.js` (`createAnimator`: AnimationMixer layers by bone group, cross-fades, stride sync, aim twist, hit-stop, CCD foot IK), `movement.js` (`updateHeroMovement`: walking, wading, slowed while swinging and by the load), `effects.js` (straw bursts, shield splinters, click marker); the **high-detail portrait** (§11.6): `portrait.js` (`createPortraitModel`: body, head, hair, clothing on named bones; the pose as mixer clips with breathing), `portraitGear.js` (the detailed equipment, by item `model`), `portraitGeo.js` (`ringBody` lofted shells, `tube` strands, small shape helpers), `textures.js` (`createHeroTextures`: canvas fabric, leather, wood, metal, mail, hair and trim textures with normal and roughness maps; the contact-shadow gradient). |
| `animals/` | Wildlife models and animation (§31): `index.js` (`buildAnimalModel`: picks the quadruped or the spider, attaches the animator), `model.js` (`buildQuadModel`: the species' lofted body, head, legs and features on the mount skeleton with the species' proportions), `clips.js` (`getAnimalClips`: idle, graze, walk, run, wind-up, strike and death per species, built on the mount gait kit), `spider.js` (its own 45-bone rig, model, IK tetrapod gait and clips), `centipede.js` (the Chřestinoh: its own 84-bone segmented rig, model, metachronal gait, clips and the plate rattle), `animator.js` (`createAnimalAnimator`: the enemy animator interface on an AnimationMixer, with a per-frame `post` hook). |
| `mount/` | The riding animals (§30): `rig.js` (the quadruped skeleton: `MOUNT_BONES`, bind positions, `SADDLE`, `HOOF_SOLE`, `createMountRig(build)`; the proportions object `build` lets the wildlife reuse it), `model.js` (`buildMountModel`: the lofted low-poly body, head, legs and tack of each look baked into one SkinnedMesh), `clips.js` (`quadKit(build)`: the gait kit for any proportions; `getMountClips`: idle, graze, walk and run AnimationClips generated with analytic leg IK), `animator.js` (`createMountAnimator`: mixer weights, stride-synced gait, grazing, slope pitch), `riding.js` (`createRiding`: the E prompt, mounting and dismounting, the free side, hitching). |
| `combat/` | `swing.js` (swing-timer rules, reach, hit chance, hit resolution, free swings, weapon lookup by item id), `defense.js` (block chance, hit location, armour reduction), `skills.js` (skill values, effects, training, skill-gain events), `fx.js` (target ring, weapon trail, damage numbers, shield thunk, health bar, camera shake). |
| `items/` | `items.js` (the items built from the data tables, lookups), `models.js` (low-poly item models for characters, icons and the loot bag), `icons.js` (offscreen renderer: item icons at startup; its renderer and canvas then draw the hero portrait), `inventory.js` (weight, carry capacity, every item move, eating, buying), `food.js` (food effects: max health bonus, timers, `eatFood`, `updateFood`), `shops.js` (a merchant's shop: `merchants.csv` goods or the test shop generated from every item, `getShop`; selling: `sellPrice`, `merchantBuys`), `cooking.js` (the fire pits' cooking slots in `gameState.firePits`: `pitState`, `startCooking`, `updateCooking`, `cookingEvents`, §32). |
| `audio/sfx.js` | Synthesized sound effects (Web Audio): the shield thunk. |
| `state/` | `gameState.js` (the central state, `replaceGameState`), `save.js` (save format, version, migrations, localStorage, file export/import), `session.js` (`createSaveSystem`: save, load, new game, autosave, load on start). |
| `entities/` | `Entity.js` (base class), `EntityManager.js`, `Fighter.js` (base of the hero and enemies), `Player.js`, `Enemy.js`, `Dummy.js`, `LootBag.js` (loot bags, `dropIntoBag`, `rollEnemyLoot`), `NPC.js` (friendly villagers: the merchant, `createNpcs`), `Mount.js` (riding animals, `createMounts`), `spawners.js` (`createSpawners`: spawn points and enemy respawn), `types.js` (factories for entities recreated from a save). |
| `utils/events.js` | `createEmitter`, `combatEvents`. |
| `map/` | The maps (§25): `mapImage.js` (`buildMapImage`: the map image painted once from the world data; `makeParchment`), `mapView.js` (`createMapRenderer`: draws a turned map view with fog and markers; `toScreen` / `toWorld`), `exploration.js` (the explored-cells bitset: `revealAround`, `revealAll`, `isExplored`, `loadExploration`, `syncExploration`). |
| `quests/` | `quests.js` and `dialogues.js` (the quest and dialogue data from `data/quests.json` / `dialogues.json`; their formats), `questSystem.js` (quest states and progress in `gameState.quests`, kill counting, rewards, the giver marker). |
| `ui/` | `minimap.js` (the minimap, top right), `fullMap.js` (the full map, M), `messages.js` (short on-screen messages, the skill-gain log), `menu.js` (the Esc menu), `charWindow.js` (character, pack and loot windows, tooltip, drag & drop), `tradeWindow.js` (a merchant's goods and the pack), `dialogueWindow.js` (NPC dialogues), `journal.js` (the quest journal, Q), `healthHud.js` (the vertical health bar and the food effects above it, bottom left), `itemText.js` (item tooltip text shared by the windows), `portraitView.js` (the portrait viewport: studio lights, orbit, zoom), `creation.js` (character creation before a new game), `placeName.js` (the settlement name on entering it), `deathScreen.js` (the fade to black and back on the hero's death), `nameLabels.js` (names over enemies, animals and NPCs, §33), `labelAnchor.js` (`anchorHeight`: the point above the head where the health bar and the name sit, §33). |
| `debug/debug.js` | Debug mode (F3): panel, data problems panel, walk-grid overlay, hero path line, half-resolution test, the last render events. |
| `debug/eventLog.js` | The render event log (§19.6): `logEvent`, `instrumentRenderer` (canvas resizes, render targets, compiles), `createGpuWatch` (new shader programs, shadow maps), `watchOverlays`, the frame phases. |
| `debug/clearance.js` | `runClearanceCheck`: the shield clearance check (K in debug mode, §19.5). |
| `debug/hitches.js` | The hitch recorder (§19.7): `createHitchWatch` logs every frame over `CONFIG.debug.hitchMs` to the render event log with where its time went. |
| `debug/regress.js`, `debug/regressSeed.js` | The regression check (§19.8): `?regress=<label>[&against=<label>]` fingerprints the world, the scene and the shaders and photographs 12 fixed views before the first frame of play; `regressSeed.js` (imported first by `main.js`) seeds `Math.random` and switches to an empty save slot in that mode. |
| `debug/profiler.js` | Frame profiler for debug mode: `pBegin` / `pEnd` / `pWrap` (CPU time per system), `tagSystem` (marks what a builder adds), `createProfiler` (draw-time and GPU-time hooks, per-second averages). |
| `camera/camera.js` | Isometric camera rig (`createCameraRig`, `updateCamera`): follow, zoom, resize, fog. |
| `camera/resolution.js` | Dynamic resolution (`createDynamicResolution`): frame-time and GPU-time based, ~85% only while over budget; a new pixel ratio is applied right before the render (§19.6). |
| `input/input.js`, `input/keys.js` | Mouse handling and picking (`setupInput(ctx, pickTargets, opts)` returns the per-frame update; debug teleport); keyboard shortcuts (`setupHotkeys`). |

### 2.2 The world-data facade (`world/worldData.js`, ARCHITECTURE-WORLD.md §4.1, migration step 1)
Everything outside world generation reads the world through one module, so the large streamed world (ARCHITECTURE-WORLD.md) can later
swap what is behind it (the resident chunks, a coarse grid further out) without touching its callers.
- **Below the facade** (they compute and own the world's arrays and import each other directly): the pure passes `src/worldgen/`,
  `world/landform.js`, `heightmap.js`, `shoreline.js`, `terrain.js`, `rockFaces.js`, `paths.js`, `placing.js` and `vegetation.js`,
  `water.js`, `waterLevel.js`, `layout.js`, `sites.js`, `nav/grid.js`, `nav/ground.js`; and the world-size benchmark's case module, which reshapes the heightmap itself.
- **Through the facade**: entities and spawn points, the hero (movement, animation, effects), the riding animals and wildlife animators,
  input, the map image, debug mode, and the builders that only ask about the ground (village, court, bridge, ford, reeds, rocks, rock
  town, Lhota's meshes, fire pits, hitching post, sky). They never touch `TH`, `FH`, `VCOL`, `WV` or the walk grid's arrays.
- **What it answers** (all by world position): the faceted height (`heightAt`; `coarseHeightAt` without the refined shore cells;
  `smoothHeightAt` bilinear over the vertices, for the map's hillshade), `slopeAt`, the feet's height `groundY` (bridge decks
  included) and the bridge and ford zones, the water (`waterLevelAt`, `waterBodyLevelAt`, `waterDepthAt`, `shoreDistAt`), the masks
  (`forestAt`, `pathMaskAt`, `riverDistAt`, `rockFaceAt`), the terrain colour (`vcolAt`), the upland measure (`uplandAt`) and the
  static walk grid (`isBlocked`).
  The walk grid's *runtime* API (`cellOf`, `isFree`, `nearestFree`, `markBlocked`, `findPath`) stays in `nav/`.
- **The water level is asked per point** everywhere (the former constant `WL` is gone): every comparison with "the water" uses
  `waterLevelAt` at the place it is about (a ford stone, a reed tuft, a terrain vertex, the hero's feet …), so lakes and rivers at
  different levels need no further code changes. Only the shore shader's bed shading (a constant in GLSL) uses `WATER_BASE`; it gets the
  local level with the chunk WATER field (step 6). Since step 3 the levels come from the layer set: each lake's `level`, and each river's
  level falling toward its mouth (never rising downstream), stored per vertex (`Wd.WLV`).
- **Proved unchanged** (2026-12-21) with the regression check (§19.8) against the code before the facade: identical world arrays, walk
  grid, mount room, ford stones, map image, entities, number of `rand` and `Math.random` draws, all 1 490 scene objects and every shader;
  the 12 views within the ±1 GPU noise that two runs of the same code also show.

**Boot order** (with the baked world the generating steps do nothing: the fields are there already, §38.3). The passes run in a fixed order because each reads what the earlier ones made: lighting, camera → (`world/landform.js` has read the layer set and built the water bodies at import) → `buildHeightmap` (elevation, the sites' stamps, the pads) → `planPaths` (roads, cut & fill), `computeForest` → `computeShore` → `computeTerrainColors`, `computeRockFaces`, `buildTerrain`, `buildRockFaces`, `buildWater`, the shore and rock textures baked on the GPU → `buildRocks` (grey rocks and rock-face details placed per chunk; the rock town in its own stream) → Radim, the bridge, the ford, the reeds and Lhota, each in its own stream (`inStream(['site', id], …)`) → `buildVegetation` (placed per chunk), `finalizeGrid`, `buildHitching`, `sortDrawOrder` → `buildSkyLife` (`['sky']`), `new Player(scene)` (`['player']`). **Random numbers come from derived streams** (§3.1): placement draws per 64-unit chunk (`seedOf(seed, pass, cx, cz)`), each hand-built site and builder from its own stream, so moving a builder in the order changes nothing it makes; only what one pass *reads* from an earlier one (heights, occupied cells) ties them together. After that the entities, NPCs, riding animals and spawn points are created (no world randomness), the item icons and the portrait are rendered, the map image is painted (hash noise only), the save system starts and a stored save is loaded (§19), or the character creation opens (§11.7). Module top-level code never draws random numbers. Runtime effects (straw bursts) draw from the `'runtime'` stream; hit, block, location and damage rolls, loot rolls, shield splinters and enemy AI use `Math.random`; enemy respawns use no randomness at all.

---

## 3. World size and coordinates

- **World:** `256 × 256` world units, centred on the origin (x and z from −128 to 128). At the default zoom it is about 5.5 × 5.5 screens.
- **Where things are** comes from the **layer set** `CONFIG.world.layers` = `layers-test/` (§3.1): the elevation, relief, forest and ground
  rasters (1 px = 2 units) and the vectors (the river, the lake, the roads, the crossings, the sites). `CONFIG.layout` keeps only the sizes
  and shapes of what the builders make (houses, ring radii, the rock town's towers, the reed bed's length). The layer set stretches to
  another `world.size` (the world-size benchmark, §35).
- **Grids:**
  - Terrain mesh: 1.0 units per cell (256 × 256 cells). Cells within 2.2 units of a shoreline are **4 × 4 finer** (0.25 units); steep rock cells are swapped for rock faces. Measured: about 215k terrain triangles in total.
  - Shoreline distance field: 0.5 units per sample (513 × 513).
  - Walk grid: 1.0 units per cell.
  - Path-planning grid: 2.0 units per cell.
  - Chunks: 32 units (8 × 8 chunks).
- **Height range:** 0–18.5 (`project.json` `maxHeight`). Water: the lake at **2.0**, the river from about 2.04 at the east edge down to
  the lake's 2.0 (asked per point, `waterLevelAt`, §2.2).
- **Edges:** the skirt walls go down to y = −5. Where water meets the edge, a turquoise "glass" band shows in the skirt.

### 3.1 The world from layers (migration step 3, ARCHITECTURE-WORLD.md §10.2)
- **The layer set** `layers-test/` (format and extensions in `layers-test/README.md`) was written once by `node tools/bake/fromLayout.js`
  from the hand-placed landforms the game had before step 3 (frozen in that script). The game reads it at boot (`world/landform.js`,
  `fetch`, `worldgen/png.js` with `DecompressionStream`) and generates the world from it in the browser; the Node tools read the same
  files with `fs` and `zlib`. **Since step 5 the baker does this and the game loads the result (§38)**; in the browser only `?generate` and the
  tools' pages still generate. `layers/` (the novel's map) can be baked into `world-map/`, the game does not load it yet.
- **The passes** (`src/worldgen/`, pure, in this order; each fills its arrays in `Wd`): water bodies (river lines with width, depth and a
  level that never rises downstream, lakes with reed beds, crossings snapped to the river) → elevation (§4) → roads (§6) → forest mask →
  shores (§5.1, against the local water level) → terrain colours (§5) → rock faces (§7.3) → placement (§7.2, §10) → the static walk flags
  (§15). Since step 4 the sites are prefabs (§8): planned after the elevation from the probe, they plug into the passes through hooks:
  terrain stamps and pads, their own ground colours, earthworks, site water (a town's moat), exclusion zones for rocks and plants,
  forest clearings, road anchors and the cells roads avoid.
- **Derived seeds:** `seedOf(worldSeed, pass, ...keys)` (FNV-1a + an avalanche) seeds a `mulberry32` stream per pass and key. Placement
  runs per 64-unit chunk: each pass draws its target count (density × the chunk's qualifying weight, `CONFIG.worldgen`) from
  `seedOf(seed, pass, cx, cz)`. So a chunk's content does not depend on the order of the chunks, a rebaked region equals the same region
  of a full bake, and the counts follow the area: there are no fixed counts any more (`CONFIG.counts` keeps only birds and clouds).
- **Result** (2026-12-21, the regression check §19.8, `?regress=step3&against=step2`): **the same in kind, not tree for tree.** Every
  world array, the walk grid and the entities' places differ by hash, 1 433 of 1 435 scene objects differ, the shaders are identical,
  and all 12 views differ (0.36–0.91 M pixels, as expected when every tree moves). Measured on both worlds the same way: mean height
  7.97 / 7.97, highest point 16.23 / 16.11, water 3.5 % / 3.7 % of the area, above the upland line (height 11) 35.7 % / 35.8 %, steeper
  than 0.62 8.4 % / 8.2 %, walkable 75.6 % / 75.1 %; 28 / 28 path pieces, 967 / 995 units; trees 3 224 / 3 177 (meshes over 60 tris),
  bushes and small plants 1 792 / 1 819, grass 11 470 / 11 552, flowers 4 628 / 4 622 (small meshes), pebbles 320 / 323, grey rocks
  632 / 622; the buildings, the ford's stones and the entities unchanged in number (step 2 / step 3). The same code twice: identical.
  Generation takes about 0.5 s in Node for the whole pipeline (no meshes).

---

## 4. Topography

The heightmap is the **guide height** from `elevation.png` plus 5-octave fBm (`noiseScale 0.011`) whose amplitude follows `relief.png`, then the water and the sites' landforms (`worldgen/elevation.js`, §3.1), in this order:

| Landform | Rule |
|---|---|
| **Guide height** | `elevation.png` (0…255 → 0…18.5, `elevationBlur` 0 in the test world): the meadow plains at 4.6, the wooded upland in the north at 15.25 behind its boundary line (cliffs of about 5 units alternating with gentle slopes of about 24), the rounded hill in the south-east (6.5 high), the river valley. |
| **Detail noise** | fBm × `reliefAmp` [1, 5, 13] (`relief.png` 0 / 0.5 / 1; the test world uses 0.5 on the plains and 0.59 on the upland, so about ±2.5 and ±3) plus fine noise ±0.17 (`fineAmp`). |
| **Ridges and peaks** | From `vectors.json` (crest lines with a height and width, `profile` ridge / plateau, `cliffs`; rounded cones): none in the test world. |
| **Lhota's hill** | One broad hill south of the river, opposite Radim (centre (0.117, 0.625) ≈ world (15, 80)): a flat top at 12 inside the town ring, a low flat mound (+0.8) under the princely court, natural noisy flanks 17–27 wide, gentler (34 wide) round the two gate approaches; the river and the lake are protected. The rampart, moat and outer lip are dug into it (§34.2). Since step 4 in the test world's layers (§8.0.2); the town levels its top. |
| **River valley** | Within `valleyWidth` 34 of every river, the noise flattens onto the valley floor (the guide height smoothed along the river, never rising downstream; the river's level is the floor minus `riverDrop` 2, never below the level downstream); the channel has the river's half-width (3.2) with sloped banks and a bed `depth` 1.4 below its level. |
| **Lake basin** | Every lake's polygon (the test world's lake is an irregular ring at (−82, 52), level 2): the surroundings within `basinWidth` 30 sink toward 0.6 above the level, the bed is 1.8 below it, islands rise from it (none here). |
| **Reed shelf** | On the lake's shore point nearest to its `reeds` entry (the meadow side, toward the north-west), a shallow shelf about 10 units along the shore (`length` 13 including the fades at both ends). It reaches 3–5 units into the lake (the reach varies along the shore with noise and shortens toward the ends). Its depth grows from 0.15 at the shore to 0.55 at its outer edge, then it drops to the normal lake bed. On land it forms a gentle, low mudflat bank. |
| **Village terrace** | Flat at 6.4 within a radius of 30, tilted 0.02 toward the river, and blended out over 16 units. |
| **Ring earthworks** | The rampart and ditch are dug into the heightmap (see §8.2). |
| **Ford** | At a `ford` crossing the river is 2.4 wider, the bed is raised to 0.4 under its level, and the banks are widened by 2.5 so they slope gently into the water. |
| **Levelled pads** | Every house, the garden, the court (raised +0.35), its courtyard and its outbuildings are flattened; the same for Lhota's houses, workshops, stalls, gardens and court (`LPADS`). |
| **Paths** | Cut and fill (see §6). |

`heightAt(x, z)` returns the **exact height of the triangulated surface**, including the finer shore cells, so the hero, trees and objects sit exactly on the faceted ground. `coarseHeightAt()` samples only the 1-unit grid. `groundY()` also includes the bridge deck.

---

## 5. Terrain colouring

Colours are **per vertex**, blended from smooth material layers (smoothstep weights, transitions over about 1.5–3 units). Neighbouring vertices get similar colours, and there is **no per-face random noise**. The mesh is still flat-shaded, so slopes read clearly. Layers are applied in order:

1. **Grass** `#8DC63F` ↔ **meadow highlights** `#A8D65A` (low-frequency noise, outside forests).
2. **Drier upland** `#B6C65C` above height 8.
3. **Forest floor** `#5C7F35` from the forest mask.
4. **Trampled village ground** `#8A7558` in noisy patches near the village centre; **tilled garden soil** `#7A5E40`.
5. **Paths** `#9C7A54`, with soft edges.
6. **Earthworks:** grassy ditch sides `#6BAA2E`, muddy ditch bottom `#7A5E40`, dirt causeways and gate passages.
7. **Slopes:** bare dirt `#8A7558` from slope 0.42, then rock from 0.62. Rock is **grey** (`#8E949B`/`#A9AEB3`) everywhere except where `ground.png` says sandstone (the rock-town forest): **sandstone** `#B5AC9A`. Path cuttings and river banks stay earthy, never rock.
8. **Rocky patches** on ridge tops above height 14.5.
   The ground classes of `ground.png` add heath, marsh, fields, sand and snow above `snowLine`, and give the rock on slopes its colour
   (grey, sandstone, red, volcanic); the test world uses only sandstone (round the rock town) and grey rock.
9. **River and lake beds** (vertex colours under water): gravel `#9A968A` → `#6C685F` by depth, lighter and pebbly at the ford. Near the shore, the shader redraws the bed per pixel (§5.1).
10. Only **±4.5% low-frequency brightness** noise, and slightly wavy borders.

### 5.1 Shorelines: one fixed rule, by distance
Every shoreline (river, lake, ford, **Lhota's moat**) uses the same zones, in this order away from the water. The order never changes or mixes:

| Zone | Distance from the water edge | Colour |
|---|---|---|
| 1. Water | < 0 | bed under the water plane |
| 2. Wet dark mud | 0–0.5 (continues 0.25–0.75 under the water, then the bed) | `#4F3E2E` |
| 3. Muddy bank | 0.5–1.5 | `#6E5640` |
| 4. Damp dark green | 1.5–3 | `#5E8F35` |
| 5. Grass / meadow | > 3 | vertex colours |

- **Distance field:** at startup, the faceted surface is traced at the water level with marching squares on a 0.5-unit grid. Each sample gets its distance to the nearest contour segment (signed: positive on land), clamped at 6 and blurred twice with a 5-tap binomial kernel. The result goes into a 513 × 513 RGBA `DataTexture` (R = distance mapped from [−4, 5], G = reed-shallows mask, B = path mask).
- **Shader:** the terrain material (`matTerrain`, `shoreShader`) samples the texture **per pixel**, so zone borders are smooth curves, not triangle zig-zags. Its noise fields are **baked once at startup** on the GPU from the same GLSL (`bakeShoreTextures`): a coarse RGBA texture on the distance grid (width noise, crisp ↔ soft, brightness, the warped medium border offset) and a fine one over the whole map at 8 texels per unit (warped fine border offset, grass and mud patch noise, pebble mask), 2048², 16 MB. The shader reads them (only on shore pixels) and keeps every threshold per pixel, so edges stay sharp; only the pebble grain (4.5 per unit) is still computed per pixel, under water. At the lake this halved the terrain's GPU time (6.1 → 3.7 ms). Neighbouring zones blend with `smoothstep` over 0.4 units (±0.2).
- **Width variation (water side):** only one very low-frequency noise (scale 0.025) scales all zone widths together by at most ±20%. Zone borders are also forced at least 0.7 and 1.0 apart, so the order holds and no isolated patches appear. The mud zone is up to 1.9× wider next to the reeds. Paths show through the damp-green zone a little.
- **Brown bank ↔ green border** (`terrain.shore.edge`), the only irregular border. The water → wet-mud edge stays the plain distance rule.
  - **Offset:** the border is moved by noise in a domain-warped space (warp ±2.2, scale 0.11) at two scales: **medium** (wavelength about 6, ±0.6) for bays and tongues, and **fine** (wavelength about 0.8, ±0.15) for a ragged edge. It no longer runs parallel to the water. The border always stays at least 0.1 + its blend half-width outside the wet-mud blend, and the damp-green outer border is pushed out beyond it, so the zone order holds.
  - **Variable blend width:** a low-frequency noise (scale 0.07) sets the transition from crisp (about 0.2 total) to a soft gradient (about 1.5).
  - **Inside the transition band only** (its blend width + 0.5 on each side, never touching the wet mud): small grass patches reaching into the bank and bare-mud patches reaching into the green, from noise thresholds (0.68–0.74, scale 1.6). In soft places the middle of the gradient turns olive-brown `#6F6A3E`.
  - All of this is per pixel in `shoreShader` (from the baked noise). `bankEdge(x, z)` mirrors the same maths on the CPU (the value noise hash with float32 emulation), so vegetation follows the drawn border.
  - **Vegetation:** grass density scales with the green fraction (35% on grass patches, ramping to full beyond the transition), so it is zero on the bare bank. Flowers start only beyond the transition. Single small grass tufts and small grey pebbles (`worldgen` `bankTufts` 0.038 and `bankPebbles` 0.046 per bank cell, about 260 and 320 in the test world) are scattered on the brown bank within 0.9 of the border (never on wet mud, paths or the reed bed).
- **Smooth water edge:** terrain cells within 2.2 units of the shore are rebuilt 4 × 4 finer. Within 1.0 of the edge their heights follow `WL + distance × local slope`, blending back to the coarse surface by 1.8. Every vertex that touches a normal cell keeps its coarse height, so the joins have no cracks. The water plane meets the terrain exactly on the smooth zero line of the field. Waves fade to zero toward the shore (§9).
- **Under the water near the shore:** the shader draws the gravel bed by depth, the light pebbly ford, and the muddy, pebbly bottom of the reed shallows (`#7D6B52` with `#A29B8C` pebble specks).

---

## 6. Paths

- **Planned, not drawn by hand:** A* runs on a 2-unit grid with **16 move directions** and **slope awareness**. Moves steeper than a **0.24 grade** (about 13°) are forbidden, and cost grows with grade² (×16). This produces paths that wind around steep ground and climb hills and the ridge in switchbacks.
- **Merging:** cells already used by an earlier path cost ×0.55, so paths merge into shared trunks.
- **Forbidden areas:** water (the moat's at its own level), house, court and garden footprints (Radim's and Lhota's, plus Lhota's stalls, workshops, pits, woodpiles, well and the court enclosure), and the rampart and ditch band (Lhota's rampart, moat and lip too). Paths can only pass a fortification through its gates.
- **Roads** (`vectors.json` `roads`, each a `via` chain of world points and anchors: a site's centre, its gates, Lhota's market and court,
  `crossing:<id>`; layers-test/README.md). The test world's 8 roads are today's routes:
  - Village → Gate A → bridge → the hill in the south-east (0.72, 0.55).
  - Village → Gate B → rock town.
  - Village → Gate B → lake shore.
  - Village → Gate A → east map edge.
  - Village → Gate A → east ridge rocks.
  - Village → Gate B → ford → **Lhota's gate A → Lhota's market**.
  - Lhota's market → Lhota's gate B → the hill in the south-east; Lhota's market → the princely court's gate.
  - Gate anchors (`radim/gate-a`, `lhota/gate-b` …) run straight through the gate passage (and over Lhota's moat bridge); which side is
    inside is decided by the anchor before it.
- **Water:** a road never goes through water and never dams it. It passes a river over a crossing that is there, or over one laid for it
  (`ROAD_REPORT.placed`); a leg with no dry way is left out and reported (`ROAD_REPORT.problems`). The rules are in §8.0.10.
- **Crossings** (gate passages, bridge, ford) are straight segments that are not planned. Their dry approaches are still coloured as path.
- **Smoothing and cut & fill:** paths are Chaikin-smoothed (3 passes). The centreline heights are smoothed, then the terrain is **cut and filled** so each path is level from side to side (blend radius about 4.9, sunk 0.12). Cut and fill is suppressed on the rampart and ditch, on Lhota's rampart, moat and lip, and on a work camp's clearing (`roadKeep`). **Ground under water is never raised.**

---

## 7. Rocks

### 7.1 Sandstone: one rock town only
Sandstone appears **only** in the rock town (the site `rocktown` of the layer set, at (−60, −95), `params.r` 15.4). It sits on the upland inside one large forest (the forest mask is boosted to 0.92 out to 22 units beyond the town radius). Nowhere else uses sandstone colours.

- **18 towers**, placed either alone or in small **clusters of 2–3** separated by **chasms 0.25–0.5** wide (cluster chance 55%).
- **Oval footprints:** every tower (and every lobe of a massive tower) is an **ellipse with aspect 1.3–2.2** and a random orientation. Its outline carries low-harmonic noise (3rd–5th harmonics, ±5.5% each), so it is irregular, not a perfect ellipse. The same oval runs through all layers, and each layer varies slightly in size, offset (±7% of the minor axis) and rotation (±0.11 rad). Base semi-major axis 0.95–1.55, scaled with height by (0.8 + 0.025 · h).
- **Shapes** (dealt from a shuffled deck, so the shares are exact; measured 7 / 7 / 4):
  - **Taper, 40%:** needles and cones. The top layer is **40–70%** of the base width.
  - **Column, 40%:** roughly columnar, with slight bulges and narrowings between layers.
  - **Massive, 20%:** 2–4 **merged ovals** (overlapping by 40–60% of their radii) forming a block or a wall, with heights within −20%/+4% of each other. Their seams are darkened.
  - **Cap layer, 20% chance** (not for extra lobes): a slightly wider (×1.14–1.26) weathered cap layer on top. Measured: 5 towers.
- **Heights, 3–18:** drawn from bins: stumps 3–5 (22%), medium 6–10 (45%), tall 10.5–13.5 (16%), dominant 14–18 (17%). Measured: 4 / 8 / 3 / 3. **Neighbouring towers** (centres within 7 units) must differ by at least **2.6**. If the deck has no such height, fresh heights are drawn from the bins, and if none fits, the tower is tried at another spot.
- **Layers:** each tower is a stack of **2–12 bevelled bedding layers** 1.0–1.6 thick (12-sided oval prisms; the middle ring at 1.05, the joints inset to 0.92). Ledges have top caps and overhangs have undersides. Every tower ends in a **rounded, weathered dome**. About 30% of clusters lean slightly (up to 0.05 per unit of height, the whole cluster together).
- **Vertex colours (smooth):**
  - a vertical gradient from `#9E9584` through `#B5AC9A` to `#C8BFAE`
  - darker **joint bands** `#847B6C`
  - **chasm walls and crevices** `#5A544A` (fake ambient occlusion toward neighbouring towers, using the elliptical distance at each height; weaker at the seams of merged ovals)
  - a darker base
  - **moss** `#6E8B4E` on ledges and tops
- **Fallen blocks:** 14 at the bases.
- **Plants:** small Scots pines and bushes grow on about 45% of the tower tops, and on some wide ledges (30% chance per ledge wider than 0.3, at most 2 per tower).
- **Walkability:** each oval base footprint is blocked (+0.2), and the chasms inside a cluster are blocked. Lanes of at least 1.9 between clusters stay walkable (measured: 73% of the town area is walkable, and A* crosses the town).

### 7.2 Grey rock: everywhere else
Palette: `#8E949B`, `#6F757C`, `#A9AEB3`, with moss `#6E8B4E` on top faces.

- **Boulders:** jittered dodecahedra, 36 tris.
- **Outcrops:** jittered 7-sided prisms, 42 tris.
- **Where they go** (`worldgen/placement.js`, per 64-unit chunk, densities in `CONFIG.worldgen`):
  - grey-rock areas of `ground.png` (class 5): outcrops 0.014 and boulders 0.018 per unit²
  - cliff edges (0.008) and upland tops (0.0011 per unit²)
  - boulder groups of 3–5 in meadows (0.00046 per unit²)
  - river-bank rocks, partly in the water (8 % of the river line's points)
  - loose boulders (0.00086 per unit²)
  - in the test world: 77 outcrops and about 545 boulders (step 2 placed them by fixed counts: 632 in all, step 3 622)

### 7.3 Large rock faces
Steep slopes (terrain slope 0.5–0.75 and up) are **rebuilt as finer meshes**: 3 × 3 sub-quads per terrain cell, replacing those terrain cells. They are excluded from the rock town, the earthworks, near water, paths, path cuttings and river banks.

- **Geometry: irregularly assembled rock, no periodic strata.** The vertical displacement is built from:
  - **Voronoi blocks:** a 3D cellular pattern (cells about 3.4 units, slightly squashed vertically), evaluated in a **domain-warped** space (2-octave fBm, ±2.4). Each block gets its own offset (−0.45 recessed to +0.6 protruding) and its own **tilt** (±0.32 per unit), with **grooves** (−0.26) between blocks.
  - **Smaller slabs** (cells about 1.2, each region flat or tall) only in some regions, so block sizes vary strongly.
  - **Ridged multi-frequency noise** (±0.15) plus fine noise.
  - **Sparse features** from a separate seeded RNG, bucketed in 8-unit squares: rare **ledges** (0.035 per rock cell) at random heights, 2.5–7 long, with random tilts, fading out at their ends; **embedded bulges and slabs** (0.02 per cell, radius 1.3–2.8, +0.5–1.1); **gullies** (0.012 per cell, 3–9 long, 0.45–1 wide) and **cracks** (0.05 per cell, thin) running vertically down the face or diagonally (up to ±50°).
  - small sideways jitter (±0.35)
  - the displacement weight is zero on every vertex that touches a normal terrain cell, so the joins have **no cracks**
- **Colours:** greys `#8E949B`/`#7A8087`, warmer patches `#8A8278`, each block ±7% in tone, light ledge tops `#A9AEB3`, dark risers, crevices and block grooves `#5F656B`, and moss on the few flatter spots. All of this blends into the surrounding ground colour.
- **Shader:** **triplanar** (`onBeforeCompile`). Grain, cracks and lichen come from a texture **baked once at startup** (`bakeRockTexture`, from GLSL, no files): a 2048² RG tile (mipmapped, anisotropic ×4) that repeats every 40 units; every noise lattice wraps after period × frequency cells, so the tile is seamless and inside one period equals the former per-pixel pattern. Only the faint bands stay procedural. GPU time in the rock town 5.8 → 2.6 ms. It adds fine grain, sparse broken Voronoi crack lines, **very faint (3.5%), broken, irregular bands** (their period and phase vary with noise), and lichen specks `#B8B98A`. Its strength is scaled by a per-vertex `aRock` weight.
- **Decoration** (per rock cell: `faceOutcrops` 0.0112, `faceScree` 0.104, `facePlants` 0.0645; about 45, 420 and 260 in the test world): half-buried outcrops and slabs, scree stones (at the foot of the faces and on ledges), grass tufts and bushes on ledges.

---

## 8. Sites: the settlement and work-camp prefabs (`src/sites/`, `CONFIG.sites`, migration step 4, ARCHITECTURE-WORLD.md §9)

Every village, town, rock town and work camp is a **site** of the layer set (`vectors.json` `sites`: `id`, `prefab`, `name`, `x`, `z`, `rot`,
`params`), planned by its **prefab**. No settlement is code any more: Radim and Lhota are two sites of the test world's layer set,
and a new village is a new site entry.

### 8.0 How a site is made
- **The plan** (`sites/village.js`, `sites/town.js`, `sites/rocktown.js`; pure: no three.js, no CONFIG): `plan(S, K)` gets the site
  (position, params, its own random streams `S.rng(pass)` = `seedOf(seed, 'site', id, pass)`, the roads that reach it, the points the
  data reserves there: fire pit, respawn point, NPCs, the hero's start) and the prefab's constants (`CONFIG.sites.village` / `.town`),
  and asks the **terrain probe** (`sites/probe.js`: the ground as the layers made it, before any site stamped it: heights, the water
  level, river / lake / world edge, rays, clearance, a fitted plane). It returns a plain plan (ring, gates, terrace, houses, court,
  well, gardens, fields, jetties, moat, market …) and its **problems**. The same site, params and seed give the same plan, wherever
  and in whatever order it is planned.
- **Ring** (`sites/ring.js`): an ellipse with the size's **mean radius** (`√(area / π)`), fitted to the ground (8 rotations × the
  prefab's aspects: the least clipped and the flattest wins, the seed breaks ties), clipped by the water and the world's edge
  (`ringLimits`); `s(x, z)` is the signed distance from the wall line, `side(a)` says which arcs face a river or a lake. By a
  lake the margin is kept to every shore point the rays found, not only the one straight out, so it holds along an oblique shore.
- **Gates:** the first faces the road that reaches the site (a gate that several roads name faces their mean direction; roads name
  gates by the `<site>/gate-a` … tokens, §6), the others spread round the ring at least `minGateGap` apart. `params.gateAt`
  [deg, …] pins them (art direction, world angles `atan2(z, x)`).
- **Terrain adaptation** (`sites/terrace.js`, `worldgen/elevation.js` `flattenPads`; `CONFIG.sites.<prefab>.terrace`,
  `CONFIG.sites.pads`): a plane is fitted to the natural ground under the site.
  - **Gentle ground** (up to `flatSlope` .114, ≈ 6.5°): one terrace, tilted at most `maxTilt` (village .02, town .01), blended out
    to the natural ground over `blend` beyond the wall. A town's moat holds water only here; by a river or lake it joins it (§8.0.7).
  - **Steeper ground: the natural slope, no terraces.** Inside the ring the ground keeps its own shape, smoothed (its difference
    from the fitted plane blurred over `smoothR` 6: the small bumps go, a ridge or a hollow stays) and eased to at most `maxGrade`
    .18 (≈ 10°), so a lane straight up the slope stays under 12°; the difference blends out beyond the wall like the terrace.
    There are no steps or banks across the footprint, so nothing can run along a lane or through a gate.
  - **Every building on its own pad** (`flattenPads`, also on a terrace): the pad's level is the ground at its centre before any pad
    (a court: one level for all its pads, read at the hall on a terrace, at the yard's front on a slope; `raise` on top). Uphill
    it is cut into the slope, downhill filled. Round it a soft bank: `minBank` 2.2 wide, wider as the cut or fill at its edge
    grows (1.5 × depth / (`bankSlope` − .3)), so the bank stays under ≈ 35° (`bankSlope` .7) and is never vertical. Where one
    pad's bank reaches another pad at another level, that pad's bank reaches back and the two levels mix by inverse distance: the
    ground runs evenly from one edge to the other. Inside overlapping pads the one the point lies deepest in wins. On level ground
    with no pad close this is the old 2.2 blend exactly. On a slope the well gets a pad too.
  - **Room for the banks** (sloped sites): two buildings at different heights stay apart edge to edge by `padGap` = `gapBase` (1)
    + 1.5 × Δh / `bankSlope`, so neither bank reaches the other's footprint. A building keeps its bank's run from the rampart (an
    open village: from the ring's edge) and, past 1.5, from the gate lanes and streets. For that room the ring may grow
    `grow.slope` × further (village 1.25, town 1.15).
  - **Lanes** (`SITES.ramps`, sloped sites): the lane from each gate to the centre (an open village: from each road's end; a town:
    each gate street and the court's street to the market's edge) is eased after the pads to at most `rampGrade` .19 (≈ 11°).
    The new profile is the one nearest the ground that keeps the grade, fixed at the gate; all lanes are eased `rampRounds` (6)
    times over, where they meet. The change fades out sideways over a soft bank, and toward a pad over the run its depth needs,
    never into a pad.
  - **The court on a slope** lies above or below the centre, so its long side, tangent to the ring, runs along the contour (the
    least cut and fill). A town's court gets no mound there.
  - **The palisade** follows the ground: every post stands on the local height (`heightAt − .25`). The gate towers stand on
    footings `ring.footing` deep (village 2.2, town 2.4), because the ditch side drops up to 2 there.
  - **Water:** next to a **river** the wall runs on the bank without a ditch and no house stands within `bankGap` (4) of the water;
    on a **lake shore** the wall stays open on the water side and jetties go out. The site's ground fades into the natural bank
    within `terrace.shore` of the water (village: river 7, lake 8; town: 8, 12). **The footprint keeps off that band:**
    - by a lake, the ring keeps `shore.lake` + 1 from the water (not only `shoreGap`), so no house, gate or lane inside it stands
      on the bank;
    - an open village keeps `shore` + 4 from any water, so its road ends, just outside the ring (`ring.frame(a).at(2)`, no longer
      the nominal radius + 2), lie on the level clearing, not down on the bank.

    By a lake the ring grows up to `grow.slope` × further for that room. Every settlement stamps its clearing and its fields.
- **Hooks** (`sites/index.js` `combine`): the plans of all sites as one object, `SITES` (`world/sites.js`), which the later passes
  ask: terrain stamps and pads (elevation, `worldgen/elevation.js` `applyStamps`, `flattenPads`), road anchors and the cells roads
  avoid (§6), ground colours and earthworks (§5, §7.3), site water (a town's moat, through `Wd.hooks.siteWater`), forest clearings and
  the exclusion rules for rocks and plants (§10), the walk grid (`walk`, `roomy`, §15), the decks (`deckAt`, `groundY`) and the
  map (`mapShapes`, `wallAt`, `stoneAt`: where that wall is stone, §25.1). Each hook asks only the sites whose box holds the point.
- **Boot order** (`world/heightmap.js`): elevation without sites → probe → `planWorldSites()` → the sites' stamps → the pads and the eased lanes → the later
  passes with the hooks.
- **Meshes** (`sites/build/`), each site in its own random stream `inStream(['site', id])` and its own look (`build/look.js`
  `withLook`, §8.0.5): `buildSites(scene)` (villages: `build/village.js` with `houseParts.js`, `court.js` and `hitching.js`;
  towns: `build/town.js`; both with their landmarks, `sites/landmarks/`; the work camps: `build/camps.js`), the rock town (`build/rocktown.js`, from
  `world/rocks.js`), the fire pits (`build/firePits.js`, §32). The crossings are not sites (§8.5).
- **Fitting** (`planVillage` / `planTown` around `layoutVillage` / `layoutTown`, `CONFIG.sites.<prefab>.grow` and `.priority`):
  - **The court first.** With `params.court` the court's space is reserved before any house. Without `courtAt` it goes where it fits
    best, away from the ways in (the gates, in an open village the roads) and the gate lanes, on higher ground (on a slope: above or
    below the centre, along the contour), away from the water
    (village: 48 directions scored by the clearance from the ways, the height and the water, radii from the outermost that fits
    inward, the granary and shed round the ring or, where the ring is tight, beside the yard; town: the same directions × a few
    radii, the fence clear of the wall, the gate streets and the market). The ring also turns to put its long
    axis toward the widest arc between the gates (`fitRing`'s `roomFor`). `gateAt` and `courtAt` stay as overrides; a pinned
    court tries the directions nearest its angle first.
  - **The landmarks next** (`params.landmarks`, §8.0.5): their slots right after the court, by their position rules.
  - **A small village with a court becomes medium** (a note says so): a court needs at least a medium ring.
  - **The ring grows** when the planned buildings or the court do not fit: the whole layout is planned again with the mean radius
    × 1.04, 1.08 … up to `grow.max` per size (village small 1.3, medium 1.6, large 1.35; town medium 1.45, large 1.3; on a slope
    or by a lake × `grow.slope`, village 1.25, town 1.15). Each
    try is a fresh layout from the site's own streams, so the result is still deterministic.
  - **Only at the largest ring are buildings left out**, the lowest priority first (village: granary, pit house, barn, workshop,
    wattle, log, long house; town: pit, wattle, workshop, log, long house), and a **problem** names them.
  - **The market** (town): a stall the streets push off its place tries round the whole square, then a ring nearer its middle; if
    stalls are still missing the square widens (+1.5, +3) as long as the court's fence stays clear of it.
  - The plan carries `grow` (the factor), `sizeAsked` and `dropped`; the notes go to `SITES.notes`.
- **Problems** (`SITES.problems`, one console warning at boot, listed by the debug page and `tools/bake/verify.js`): buildings left
  out at the largest ring, a court that does not fit even then (with the reasons counted: "fence outside the ring ×…", "over a gate
  street ×…"), a hitching post or stalls that do not fit, a moat that became a dry ditch on sloping ground. **Notes**
  (`SITES.notes`, `console.info`): what the plan changed to make everything fit (the size raised, the ring grown, and why).

### 8.0.1 Params (ARCHITECTURE-WORLD.md §9.2)
| Prefab | Param | Values (default) |
|---|---|---|
| village | `size` | `small` / `medium` / `large` (seeded, 45 % small): houses 4–7 / 8–13 / 14–20, ring mean radius — / 22 / 30, fields 1–2 / 2–4 / 4–6 |
| | `palisade` | small no, large yes, medium 50 % (seeded) |
| | `gates`, `gateAt` | 1–3 (seeded); `gateAt` pins them (an override); by a river see §8.0.10 |
| | `court`, `courtAt` | no; placed first, away from the ways in and the water (§8.0 Fitting); `courtAt` (deg) pins its direction; a small village with a court is planned medium |
| | `riverMode` | `oneBank`; `bothBanks`: the river through the middle, the banks joined by a ford (§8.0.11) |
| | `houseMix`, `houses` | the weights of the house kinds (log, wattle, pit, long, workshop, granary, barn); an exact count |
| | `dummies`, `hitching` | the training dummies outside gate A (§11.3), the hitching post inside beside it (§8.6) |
| | `waterfront` | a lake waterfront with jetties even where the lake does not reach the ring (the old `style: 'lake'` still works) |
| village, town | `style` | the look: a preset in `CONFIG.sites.styles` (`highland`, `quarry`) or `{ "base": …, …changes }` (§8.0.5) |
| | `buildingSet` | the building types by weight: a preset in `CONFIG.sites.buildingSets` or the weights (§8.0.5) |
| | `landmarks` | `[{ kind, name, at, gate }]`: unique structures in reserved slots (`stoneTower`; at `hilltop` / `riverbank` / `centre` / `gate`, §8.0.5) |
| town | `size` | `medium` / `large` (seeded, 60 % medium): ring mean radius 34 / 46, market stalls 3 / 4, market radius 7 / 8.5 |
| | `gates`, `gateAt` | 2–4; `gateAt` pins them (an override); by a river see §8.0.10 |
| | `moat` | `none` / `dug` / `river` / `lake` (default: river near a river, lake near a lake, else dug); a dry ditch on sloping ground (over ≈ 6.5°) |
| | `court`, `courtAt` | no; placed first, on high ground (on a slope: above or below the centre, no mound) away from the gates, the streets and the water, on a low mound; `courtAt` pins its direction |
| | `market` | yes |
| | `urbanCore` | no; a dense centre on a street network (§8.0.6) |
| | `riverMode` | `oneBank`; `bothBanks`: the river through the middle, one stone bridge (§8.0.6) |
| | `wall` | `palisade`; `stone`: a dry-stone front wall on an earth-and-timber rampart (§8.0.8) |
| rocktown | `r` | its radius (15) |
| lumbercamp, charcoal | `size` | `small` / `medium` (seeded): the clearing's radius 12–13.5 / 15–16.5 and 12–13 / 14–15.2 (§8.0.9) |
| lumbercamp | `shelter` | `hut` / `tent` / `both` (seeded) |
| charcoal | `kilns` | 3–5 (seeded: small 3–4, medium 4–5) |

### 8.0.2 Radim and Lhota in the test world (`tools/bake/fromLayout.js` writes their entries)
- **Radim**: `village`, `size: large, court, palisade, gateAt [30, 210], courtAt 300, dummies, hitching`: the old village's gate axis
  and court side; all 14 houses (at radius 30 three did not fit beside the court: the ring grows ×1.08 to a mean radius of 33.1, a
  note), the court, the well, gardens, log stacks, fields outside, the dummies and the hitching post.
- **Lhota**: `town`, `size: large, moat: dug, gateAt [243, 50], court, courtAt 354, market`, `rot` −10: the old gates (A faces the
  ford), the court in the east, 17 houses, workshops, 4 stalls (the 4th found room beside the fire pit), the wet moat with its bridges.
- Their ground is now in the layers: the test world's guide elevation holds Radim's knoll (a terrace 6.4 high, r 30 × 1.23) and Lhota's
  hill (plateau 12, the old oval × 1.144, lip 14, flanks 17–27, wider at the gates), grown to the prefabs' larger rings (the means
  were 25 and 39.5).
- The data at a site is site-relative (`site` + `at`, §24.1, §28): `settlements.json`, `npcs.json`, `spawners.json`,
  `CONFIG.world.start`.

### 8.0.3 The debug page (`tools/sites.html`, `tools/sites.js`)
One site on test ground (flat, a 6° slope, a 14° slope, a river bank, a river bank whose river falls 2 % toward +x, a stream with low banks, a lake shore, a hill top; `tools/sitesGround.js`, shared with
`tools/bake/verify.js`) with a road from any direction: the prefab, the seed and the params on the left; the 2D plan (the ground after
the stamps and pads, water, the wall, the shapes the map draws, gates, the storage pits, the reach), a **3D view that is the game's own build**,
and the plan's numbers (the size asked for if it was raised, the ring's growth, the buildings left out, the ground: one terrace
with its tilt or the natural slope eased to its grade, and the ground check of §8.0.4: the steepest lane, the steepest slope inside,
the buildings not level, its flags listed with the problems), problems and notes. The prefabs run unchanged, as at boot.
**The 3D view** (`tools/siteView.html`, `tools/siteView.js`) has no geometry of its own: it runs the boot passes of `src/main.js` in
their order (terrain and its colours, shores, water, roads, rocks, `buildSites`, `buildCrossings`, reeds, plants, the walk grid, the
hitching post) with the game's materials, lights, fog, sky and isometric camera ("Game camera" returns to it), and the moving parts
(water, smoke, flames, vanes, banners). Only the shadow camera differs: it covers the whole site. `tools/siteWorld.js` puts the plan into the game's
world: `openTestWorld` opens an empty 256-unit meadow in place of the painted layers, `installPlan` fills in the plan's ground, water,
roads and sites before the world modules load. The modules keep the world in module state, so every plan gets a fresh iframe, swapped in when it is
ready (the camera stays while only the seed changes). "plants" hides the vegetation. Not shown, and said so in Result: people,
animals, and what comes from the painted layers (the forest and the sandstone floor of the rock town). "forest round it" covers the whole
test ground with forest instead, to see a site clear its own place in it (switched on with a work camp).
**Stone walls** (§8.0.8): "wall"; Result gives the wall's length and height and the flags of the wall check. **Work camps** (§8.0.9): "shelter" and
"kilns"; the plan shows every thing and the anchors with the way they face, Result the camp check.
**Roads and crossings** (§8.0.10): the roads are the real planner's, with the crossings it lays; the plan draws both. A road from the far bank starts there. With a work camp a
"country road" passes on the camp's own bank (switch it off to see a camp that has nothing to join). Result: the roads line (gates and camps reached, crossings) and its flags.
**Look** (§8.0.5): the style, the building set and a stone tower by each position rule. Result lists the look, the house types and
where the landmark went (by which rule), and the **parts check** of §8.0.4.
**Towns on streets** (§8.0.6): `urban core` and `river mode`; "Real town" fills in the planned params of Kamenný Brod, Velenov, Dvojhradí,
Králův Dvůr, Erkendela and Vyrmasey (`REAL_TOWNS` in `tools/realTowns.js`, the one list, also for the map editor's Site tool, §37.2, and `verify.js`) with the test ground nearest their place; the road field takes several directions ("205, 330, 95"). The plan shows the
streets, the market's polygon, each house's door side, the yards and the main roads' way in; Result the street checks of §8.0.4.
**A village on both banks** (§8.0.11): "river mode"; the plan draws its lanes, Result the houses on each bank and the layout check (`checkVillage`, for every village).
The plan draws **water by the level at the spot** (`waterOf`: a river falls along its way; it used the constant 2 and showed most of a falling river as dry) and a **ford's shallows in their own colour**.
**Water moats** (§8.0.7): Result says where the moat joins the river or lake, the largest level step and the levels, and lists the flags of the moat check.
`window.siteResult`, `window.siteErrors` and `window.siteView` (camera, controls and parts of the shown view, for fixed screenshots) are
there for checks. The plan of the rock town is its sandstone disk only (the builder places the pillars). A failing stage (plan, report, 2D, 3D) does not blank the others; its
full error and stack show in Result. The 2D canvas is sized in whole device pixels (with a fractional `devicePixelRatio` such as
1.25, CSS size × ratio is fractional and the pixel loop overran the buffer: "offset is out of bounds").

### 8.0.4 The site check (`tools/bake/verify.js`)
Node, no browser (the game's modules with a `fetch` for `file:` URLs); exit code 1 on a failure: a court asked for and not placed,
a building left out, an error, or a flag of the **ground check** (`tools/sitesGround.js` `checkGround`, on the finished terrain
after the stamps, pads and lanes):
- a **lane steeper than 12°** over any 2 units: from each gate's inner end (an open village: each road's end) to the centre, a town's
  gate streets and its court's street to the market's edge;
- a **step** inside the footprint (inside the rampart; an open village: inside the ring): a slope over 40° (the banks are made for
  35°);
- a **building not level on its pad**: houses, workshops, stalls and the court's buildings, the ground under the footprint (a grid
  cell in from its edge) varying by more than 0.15;
- a **gap under a gate tower**: the ground below the bottom of its footing;
- a **hole**: a ground vertex with no height. (Found and fixed in 2026-12: a vertex exactly on a pad's bank edge, as with a court at
  exactly 90°, divided 0 by 0 in `flattenPads`: 9 of 240 test plans had one.)

The **parts check** (`tools/siteParts.js`, the same code in the debug page): the plan's sites are built by the game's own builders (in Node
with three.js of the version in `index.html`, fetched from the CDN into memory by `tools/bake/three.js`; `tools/bake/parts.js`), a
recorder takes every mesh and every piece of the towns' merged chunk meshes, and each piece is measured in the frame of its footprint
(place, turn). A failure:
- a **part outside its footprint**: roof, porch, fence, awning, steps or gate leaf reaching beyond the plan's w × d by more than the eaves
  of its kind (`EAVES`: just over the measured ones, from 0.03 to 1.9). So a part turned another way than its building is caught: of 125
  buildings of a test town with their upper part turned on purpose, 45 are flagged at 3°, 83 at 5°, 115 at 20° (round and
  square things cannot show a small turn);
- a planned building or prop that was **not built**;
- a town court's hall, granary or shed through the court's enclosure.

Checked: houses of every type, workshops, stalls, sheds, yard and row fences, gardens, the court's hall with its porch and yard, granary, shed
and gate, gate and corner towers, moat bridges, jetties, the stone bridge, landmarks, wells, storage pits, log stacks, woodpiles, the cart. It found one
real fault: the logs of the **log stacks and woodpiles** lay across their stack (end to end in one thin row, sticking 0.39 out of their
footprint); they now lie side by side along it. If three.js cannot be fetched, the run says "parts check NOT DONE" and
exits with 1; `--no-parts` leaves it out.

The **roads check** (`tools/roadChecks.js`, the same code in the debug page; in every mode and on the layer set's own world) is in §8.0.10.

A town on streets also has the **street check** (`checkTown`, §8.0.6); a flag of it is a failure:
- no building **overlaps a street** or a square, and none another building;
- every **row house faces its street**: walking out of its door one comes to a street (or the market) before any other building, and the
  front stands within 30° of that street's direction;
- **every gate** (its inner and outer end) and the court can be **walked to from the market** on a 0.5-unit grid; with the gates shut
  nothing gets in;
- **the bridge joins the halves**: with it the other bank's gates are reached, without it none of them is;
- the **roads** from outside come in through a gate and reach the market.

A village also has the **layout check** (`checkVillage`, §8.0.11), on the finished ground against the ground before the site's stamps:
- **water**: no building, yard, garden, field, pit, well, fire pit or lane lower than 0.4 over the water *there* (a lane in the ford and on the foot of its ways up may); nothing that
  was dry lies under water now; the bed of the water is as it was;
- **overlaps**: none among those things, and no lane through one;
- on both banks: the houses' shares, the green with its well and fire pit on one bank by the ford, a lane from the ford on each, no house far from a lane, the ford as the only crossing.
A village on one bank fails by what stands too low or is flooded; its overlaps and a changed bed are only counted (open villages on a lake shore have always touched the shore's bed by up to 0.7).

A town with a water moat also has the **moat check** (`checkMoat`, on the finished ground and water, 0.5-unit grid; not the planner's own data):
- **connected**: walking round outside the wall every direction crosses water (a gate that faces the water and an open lake waterfront are
  let off), and no part of the moat lies within 3 units of the river or lake without flowing into it. A moat of its own far from any water
  may have dry, silted stretches where a town's terrace tilts on a slope: counted, not a failure;
- **level**: no two neighbouring places of the water (moat, river, lake) differ by 0.05 or more;
- **walking**: with the gates shut there is no way out of the town, and every gate leads out over the moat.
The planner as it was before §8.0.7 fails it: Kamenný Brod with four dry gaps of 11.5, Dvojhradí with a step of 3.24.

A town with a stone wall also has the **wall check** (`checkWall`, on the finished ground): all along it the face's foot lies in the
ground, at least 1.1 of it stands clear (less only where it runs out at a lake's open waterfront), the rampart's earth does not come through it and the wall-walk's posts reach the rampart; every direction meets the
face, a gate's cheeks, a corner tower, the stakes in the shallows or a waterfront; every gate's passage is level enough for a cart and as wide as planned.

A work camp has the **camp check** (`checkCamp`) in place of the ground check, independent of the planner's own tests: everything stands on dry
ground in its clearing and no two things overlap; what has a level pad is level, what has none lies on even ground up to 20° steep (round things
that stand upright: 35°); the clearing is nowhere steeper than 40°; all five anchors are there, dry, clear of every thing and can be walked to
from the way in, which leads on out of the clearing (the same is asked of the real walk grid after the build); the shelter and the kilns are
those the params asked for; the forest keeps out of the clearing and is left alone beyond it.

Growth, raised sizes and the other problems are listed, not failures.
- `node tools/bake/verify.js`: the **baked world**, its files, roads and nav rules (§38.5), then its sites.
- `--generate`: the sites and roads of the layer set the game uses, generated, without a bake.
- `--sweep [n]`: every prefab on every test ground × seeds 1…n (10) × size × (open, 1–3 gates) × court on / off for villages,
  size × 2–4 gates × court for towns, the rock town and one of each work camp: 2 340 plans.
- `--slopes [n]`: villages and towns only, every size, gate count and court on / off on the 6° and the 14° slope × seeds 1…n:
  720 plans, about 75 s.
- `--real [n]`: the planned real sites: Brod nad Šumnou (village, large, court, palisade, 2 gates; river, flat and slope ground),
  Kamenný Brod, Velenov, Dvojhradí, Králův Dvůr, Erkendela and Vyrmasey with their planned params and roads (`REAL_TOWNS` in `tools/realTowns.js`,
  ARCHITECTURE-WORLD.md §9.2).
- `--urban [n]`: towns on streets (§8.0.6): flat, river and both slopes × seeds 1…n × one bank / both banks × size × court; and both
  banks without `urbanCore`.
- `--moats [n]`: towns with a water moat by a river (level, and falling 2 %) and by a lake (§8.0.7): Kamenný Brod, Dvojhradí, Velenov and
  Erkendela with their planned params, every size, looser and on streets, both banks, moat river / lake / dug: 310 plans for 10 seeds.
- `--banks [n]`: villages on both banks (§8.0.11): river level and falling × size × palisade or none × road from 0, 90, 180, 270° × seeds 1…n, and variants on the
  other grounds, with a court, more gates, three roads, none, and a bridge in `crossings[]`: 660 plans for 10 seeds.
- `--walls [n]`: towns with `wall: "stone"` on every ground: both sizes, 2–4 gates, with and without a court, a moat, streets and both banks.
- `--camps [n]`: both work camps in a forest: 7 grounds × seeds 1…n × size × shelter or number of kilns, half of them with a road: 840 plans for 10 seeds.
- `--no-parts`: without the parts check. `--part i/k`: only every k-th case, to run the parts side by side.
- `--json <file>`: every plan's result.

**Result** (2026-12-21, the natural slope, the ground check and the water sites kept off their banks): `--sweep 10`, 2 220
plans in 177 s: no court missing, no building left out, no error. The ground check per test ground (the steepest lane, the
steepest slope inside, buildings not level):

| ground | plans | lanes ≤ | inside ≤ | not level | flagged | ground mode |
|---|---|---|---|---|---|---|
| flat | 360 | 10.2° | 22° | 0 | 0 | terrace |
| slope (6°) | 360 | 11.6° | 26° | 0 | 0 | terrace |
| steep (14°) | 360 | 13.0° | 41° | 0 | 2 | natural slope, all 360 |
| hill top | 360 | 10.2° | 22° | 0 | 0 | terrace |
| river bank | 360 | 10.3° | 33° | 0 | 0 | terrace |
| lake shore | 360 | 10.7° | 34° | 0 | 0 | terrace |

- On the 14° slope 2 plans are flagged, both towns: a gate street at 13.0° where it passes between a market stall and the well
  (seed 5, medium, 4 gates), and one 41° spot at a court's corner (seed 4, large, court, 4 gates).
- **The water sites** were flagged before (with the slope change: 156 of the 720 river and lake plans; the code before it: 419):
  - an open village's road end lay on the bank below the clearing, so the road climbed up to 55° (110 plans);
  - inside a lakeside ring the shore dropped to the water at up to 49° (60 plans).

  Both are gone: the footprints and road ends now keep off the shore's fade into the natural bank (§8.0 Water). The terrain
  stamps are unchanged; only the rings by a lake and the open villages' rings by any water are drawn back. That costs room: by a
  lake the ring may grow `grow.slope` × further, and no building is left out. The jetties are the same (138 on the 60 lakeside
  test villages, all reaching the water).
- **With the parts check** (2026-12-22): `--sweep 10` the same 2 flags, `--slopes 10` the same 2, `--urban 10` and `--real 10` none; in all of
  them (3 390 plans) every planned building and prop was built and none has a part outside its footprint. In the game itself, with
  Radim's and Lhota's `courtAt` taken away or set to ten odd directions (27 boots, courts at 19 different angles): none either.
- **Stone walls and work camps** (2026-12-22): `--walls 3`, 216 towns: one flag, the ground's 40° spot at a court on the 14° slope (seed 2, medium, 2 gates), which the
  palisade has too. `--camps 10`, 840 plans: none. The older modes with 4 seeds (1 484 plans) give the same numbers plan by plan as before these prefabs.
- `--slopes 10` (720 plans): the same 2 flags. `--real 10` (then 60 plans, before the towns had streets): no failure. Králův Dvůr (14°): lanes ≤ 11.3°, nothing
  steeper than 36° inside. Brod nad Šumnou grows ×1.04–1.28 (15–20 houses); every town has its 4 stalls.

Ring growth, plans grown / all, mean and largest factor of those grown (on the 14° slope and by a lake the rings grow more):

| | grown | mean | max |
|---|---|---|---|
| village small (with a court: planned medium, 240 / 240) | 37 / 240 · with a court 232 / 240 | 1.11 · 1.36 | 1.48 · 1.84 |
| village medium | 183 / 240 · with a court 232 / 240 | 1.19 · 1.36 | 1.52 · 1.84 |
| village large | 88 / 240 · with a court 224 / 240 | 1.12 · 1.18 | 1.36 · 1.64 |
| town medium | 17 / 180 · with a court 180 / 180 | 1.07 · 1.15 | 1.16 · 1.60 |
| town large | 2 / 180 · with a court 27 / 180 | 1.04 · 1.06 | 1.04 · 1.20 |

The only other problem is the dry ditch on sloping ground (120 towns on the 14° slope).

### 8.0.5 A settlement's own look: style, building set, landmarks (`sites/style.js`, `sites/slots.js`, `sites/build/look.js`, `sites/landmarks/`)
Each settlement can look like itself without code of its own: three params choose among presets in `CONFIG.sites`, and the same
prefabs plan and build it. Without them a site is planned and built exactly as before; the regression check is bit-identical.
The real towns are not designed yet: the presets below are examples of the mechanism.

- **`params.style`**: a preset's name in `CONFIG.sites.styles`, or `{ "base": name, …the fields to change }`. `resolveStyle`
  (`sites/style.js`, pure; called by `planSites`) gives the plan its `look`. Its fields:
  - `palette`: `CONFIG.colors` keys that stand in for the game's colours while the site is built: wood tones (`wood`, `woodLight`,
    `palisade`, `courtWood`), `daub`, the banners (`banner`, `bannerTrim`, the court's stripe) and the shields (`siteShield`,
    `siteShieldRim`).
  - `roof`: a material in `CONFIG.sites.roofs` (`thatch`, `shingle`, `slab`): its colours in place of the thatch's, the roof's
    thickness, how ragged the eaves are, the ridge's radius.
  - `palisade`: `height` (× the posts' height) and `post` (`pointed`, `flat`, `square`), for a village's ring, a town's ring and the
    court's enclosure.
  - `house`: `w` and `d` scale the house footprints in the plan (along the ridge, across it); `wall` scales the walls' height;
    `pitch` is added to the roofs' pitch (degrees).
  - `shields`: round shields on the gate towers' outer parapet.

  The examples:

  | style | look |
  |---|---|
  | `default` | today's look (no `params.style`) |
  | `highland` | dark weathered wood, shingle roofs, palisade ×1.25, narrower and taller houses with steeper roofs, blue and white banners, shields on the gate towers |
  | `quarry` | pale grey wood, stone-slab roofs at a low pitch, a lower palisade of flat-cut posts, wider and lower houses, green banners, red shields |

  The builders build in the look through `withLook(look, fn)` (`sites/build/look.js`, around each site's build in
  `build/index.js`). For the length of the build the palette's colours stand in for `C`'s and `LOOK` holds the shapes, which the
  shared builders read: `build/houseParts.js` (the houses and roofs, moved out of `build/village.js` so the debug page can use
  them), the palisade posts (`palisadePostGeo`), the gate towers' shields (`shieldGeo`), the court's banner, the landmarks. Both are
  restored afterwards, and the default look skips all of it. The old `params.style: 'lake'` is now `params.waterfront` (still read).
- **`params.buildingSet`**: a name in `CONFIG.sites.buildingSets` (`farmstead`, `crafts`, `chieftain`), or the weights themselves.
  A village draws each house's type from it (log, wattle, pit, long, workshop, granary, barn) instead of `houseMix` and
  `houseShare`. A town draws its houses' types from it (log, wattle, pit, long); `workshop` 0 leaves the workshops out. The counts
  stay the prefab's.
- **`params.landmarks`**: `[{ kind, name, at, gate }]`, unique structures in named slots, each with a position rule:
  - `hilltop`: the highest natural ground inside;
  - `riverbank`: inside, as near the river side of the ring as it fits (a lake's side without a river);
  - `centre`: beside the green or the market;
  - `gate`: just inside the gate, beside its lane, its door toward the lane.

  `at` defaults to the kind's rule in `CONFIG.sites.landmarks`; `gate` is `'a'`… or an index. `sites/slots.js` (pure) reserves
  the slot right after the court and before everything else (village: before the hitching post, the well and the houses; town:
  after the market's stalls, before the houses). The slot is `w × d` with `gap` round it, inside the ring, off the lanes, the
  reserved points and the water. When the rule finds no free place it tries the other gates (rule `gate`), then beside the centre,
  then anywhere inside; a note names the rule that placed it. Only when nothing is free does the ring grow (`fit.why` names it),
  and a landmark that does not fit even then is a problem.

  The plan carries `landmarks` (`{ kind, name, at, rule, x, z, ry, w, d, h }`), each with a level pad, kept off the roads
  (`roadBad`) and drawn by the map as a tower. Each kind is built by its own small module in `sites/landmarks/`, which makes its
  geometry in the slot's frame (`geo.js` `LANDMARK_GEO`, no world imports). `landmarks/index.js` `buildLandmarks` places it on the
  pad in its own stream `['site', id, 'landmark', i]` and blocks its footprint in the walk grid. A new kind needs a module, its
  entry in `LANDMARK_GEO`, and its size and default rule in `CONFIG.sites.landmarks`.

  The one kind so far, `stoneTower`, is a placeholder (4.6 × 4.6, 9 high): rough grey courses tapering a little, corner quoins, a
  door and slit windows, a wooden hoarding, a shingled pyramid roof, the site's banner on a pole and its shield over the door.
- **Checks**: a sweep of 480 plans (village and town, every test ground, 10 seeds, each rule, with the example styles and building
  sets mixed in) places every tower: 120 / 120 by `hilltop` and `centre`, 101 of 120 by `gate` (16 more at another gate, 19 beside
  the centre). By `riverbank`, 19 of the 20 river plans and 3 of the 20 lake plans; the rest went beside the centre. No ground
  flags, one building left out. `tools/sitesGround.js` `checkGround` also checks the landmarks are level.
- **The map editor** (`tools/mapeditor/props.js`): Waterfront (a village), Style and Buildings (the presets) for a village or a
  town; the landmarks go in the Params JSON.

The village builder's look (`sites/build/village.js`; in the default look: a style changes its colours and shapes, §8.0.5):

### 8.0.6 Towns on streets: `urbanCore` and `riverMode: "bothBanks"` (`CONFIG.sites.town.urban`, `.bothBanks`)
Both are off by default; a town without them is planned exactly as before (its random streams are untouched). The new passes have
their own streams.
- **Streets** (`sites/streets.js`): the **main street** runs from gate to gate through the **market**, an irregular polygon of 5–6 sides;
  the other gates and the court join it by their own streets. **Side streets** grow from them (every 16–26 units, 18–56 long, at least
  17 apart), slightly curved and of varying width (half-widths: main 2.1, gate 1.75, court 1.5, side 1.4), and end or join where they
  meet another; ground no street reaches gets one more (`street.fill`). Two junctions widen into small squares. A street keeps off the
  court, the landmark slots, the wall and the water.
- **Rows** (`sites/rows.js`): along both sides of every street and round the market the houses stand side by side, their doors to the
  street, 0.12–0.4 behind its edge, with narrow gaps, now and then a passage to the yards; a plank fence with a wicket closes many of
  the gaps. How dense: `core` (1 to 0.6 of the way to the wall, 0 at 0.93) sets the chance of a **two-storey town house**; toward the
  wall single-storey houses, workshops, gardens and pits take over and the gaps widen. Behind the houses small yards with a shed, a
  garden, a woodpile or a pit.
- **No pads under the rows**: a row house, a shed, a yard's garden and a market stall are `soft`. They stand on the ground as it is, on a stone footing with
  the floor at the door (`footing`), so a row climbs a slope without gaps. A garden lies on the slope, a stall's posts
  reach down to it. Workshops, the well, the court and the landmarks keep their pads.
  The streets are eased along their whole length on a slope (bent ramps in `flattenPads`).
- **The town house** (`build/townHouse.js`): a log or timber-framed daub ground floor, a plank-clad upper floor overhanging by 0.22–0.4 on
  joist ends, a steep shingle or thatch roof, shuttered windows, the door to the street; three variants (`narrow`, `middle`, `broad`)
  with their own widths and heights, gable or eave side to the street.
- **The market** keeps its well, stalls and fire pit (free of the streets). Without a position in `settlements.json` (or with one in the river)
  the fire pit and the respawn point are there (`P.firePit`, `net.centre`).
- **Both banks** (`sites/bothBanks.js`): the site moves to the nearest river within 45 units; the ring (×1.24) encloses both halves, the
  palisade ends at the water in a **corner tower** (log, on a stone footing) on each bank, four in all, with a
  row of posts from it down the bank into the shallows. The towers stand on the bank's shoulder (`corner.at` 4.9 from the water) beside the moat's
  mouths, which open into the river (§8.0.7). By a lake such a town has no open waterfront: the palisade runs along the shore too. Each half has its own terrace and at least one gate. The market lies at one bridgehead,
  a small square at the other. It works without `urbanCore` too (streets, but the looser houses).
- **Gates**: every road that reaches the town gets one, the rest spread round, none where the wall stands in the water.
- **Checked** (`tools/bake/verify.js --urban 10`: 340 plans: flat, river, 6° and 14° slope × seeds 1–10 × both river modes × size × court,
  2–4 gates): no failure; every row house faces its street (13 900 of them), 20–55 two-storey houses a town, the fronts of the core's
  streets closed to about 65 %, streets under 12° on every slope. `--real 10` (110 plans): no failure. Landmarks in all four slots with
  streets (48 plans): all placed. The runs can be split: `--part i/k`.

### 8.0.7 A moat joined to a river or lake (`sites/moat.js`, `CONFIG.sites.town.ring.moat.join`)
A town's water moat that reaches a river or lake is **one water with it**. (Before, the moat had a level of its own 1.1 under the town's
ground, up to 3.2 above the river, and its ends faded out 11 units before the river of a town on both banks.)
- **Where it joins.** Round the ring the moat goes on until its bed lies in the river's channel (`deep`); it cuts through the bank, there is no
  dry strip. By a lake the ring stops at the open waterfront: a short curved **channel** leads from the moat's end there out into the lake
  (`turn`, `search`, `into`, `half`, `flare`). Where a strip of land narrower than `gap` (3) lies between the moat and the water, one channel cuts it.
  A **gate that faces the water** is a landing: the ground before it stays (`causeway`), and the moat opens into the water on both sides of it.
- **The level** is the river's own (`Wd.WLV`) at every mouth. Between two mouths it falls evenly along the moat, as the river does beside it, so
  there is no step anywhere; near the water the two blend over `blend` units. By a lake it is the lake's level.
- **The shape**: the banks run down from the town's plateau to that level (`inner`, `outer`), the bed 1.8 under the water, .4 on the silted
  stretches, no silt near a mouth. The moat keeps its true distance to the wall's line (`ring.s` is no distance where the ring turns in sharply).
- **One surface.** The town writes the level into `WLV` with its terrain stamp (`P.level`, before the ground is cut: `applyStamps`), so the river's water planes draw the moat as well
  (`world/water.js`: a plane whose level changes has its vertices at the level), with the same waves, shore field and bank
  zones; walking, the map and the plants ask `waterLevelAt` as everywhere. `sites/build/town.js` adds only reeds, cattails and lily pads.
- A moat that touches no water (**Lhota's**, `dug`) is untouched: its own level and its own water mesh (§34.2). `dug` by a river joins it only where
  it breaks into it.
- **Walking**: the moat is water, so the town is reached only over the gates' bridges, and in a town on both banks over the stone bridge between the halves.
- **Checked** by the moat check (§8.0.4): `--moats 10`, 310 plans, all joined, no dry gap, the largest difference between neighbouring places .5 apart
  0.02 (a river that falls 2 %). In the test world only the river's two eastern water planes changed: they now follow its fall (2.04 → 2.0).
- Where the ring turns in sharply (toward a shore) the **palisade's posts** keep their spacing along the wall (`posts.steep`); before, they stood up to
  several units apart there.

### 8.0.8 A town's stone wall: `wall: "stone"` (`sites/stoneWall.js`, `sites/build/stoneWall.js`, `sites/build/dryStone.js`, `CONFIG.sites.town.stone`)
An early medieval hillfort's wall (9th–10th century), not a later castle's: an earth-and-timber rampart whose front is a dry-stone wall.
- **Rampart**: 3 high (`stone.ring` replaces these values of the palisade's ring), its earth falling to a narrow berm behind the stone; the outer foot
  meets the ditch or moat as with the palisade, and everything else of the town (moat, streets, court, both banks, slopes) stays the same.
- **Stone face**: laid without mortar: courses about 0.33 high that wander, flat stones of odd lengths standing out a little each, dark joints,
  grey-brown with a tenth of the stones mossy, leaning back 0.5 from its foot to its top (`face`), flat stones on top. The ends of the rampart's cross timbers show in it. Its top
  follows the rampart's crest, evened out over ±3 units, so it climbs with a slope. `stoneLine` (pure) is the wall's line; the builder and the check read the same one.
- **On top**: a breastwork of horizontal logs between posts, behind it a plank wall-walk with log steps down the rampart's inner side.
- **Gates**: a passage cut through the rampart, its cheeks lined with dry stone, heavy wooden doors, over it a timber tower: a log storey with a lookout under a
  shingled roof. As wide as the palisade's gates (a cart passes).
- **Corner and river-end towers** (towns on both banks): a stone base with the timber top. From there into the shallows the wall goes on as stakes.
- **Nearest point**: a stone town measures the distance from its wall as the true distance from the ring's line (`town.js` `onLine`); the ring's own quick
  estimate is off where a shore pulls the ring in, which showed as a low ridge inside the town. Palisade towns keep the estimate (they stay as they were).
- **Map**: a broader grey line (`map.colors.stoneWall`).

### 8.0.9 The work camps: `lumbercamp` and `charcoal` (`sites/camp.js`, `sites/lumbercamp.js`, `sites/charcoal.js`, `sites/build/camps.js`)
Small clearings in the forest for quests. Not settlements: no name on the ground, no fire pit for cooking, no respawn point, no safe distance for spawners.
- **Lumber camp** (Dřevorubecký tábor, radius 12–18): 2–3 stacks of logs between stakes, 7–11 stumps, 2–3 felled spruces with their crowns on, a sawhorse with a log and a
  saw, a chopping block with the axe in it, chips on the ground, split wood, a handcart, seats round the fire; `shelter`: an open lean-to of logs under a bark roof, a tent of sewn hides, or both.
- **Charcoal burners' camp** (Milířiště, radius 12–16): 3–5 kilns (`milíře`): one being built (upright wood in two tiers round a pole), one opened (a black heap, its
  earth raked aside), **the rest burning** (a mound under earth and turf, four vents and the top smoking); a hut of logs or under turf, split wood, sacks and baskets of charcoal, rakes and
  shovels on a rail, a water barrel, black ground round the kilns.
- **Plan** (`planCamp`): an irregular clearing drawn back from water; the fire near its middle with a tripod and a pot; each thing is dropped where it likes to stand until it overlaps
  nothing, stands dry and leaves the way in free. What finds no room makes the clearing grow (`grow`, up to `maxR`). The ground is evened out as a village's; on
  a slope the shelters, the kilns, the wood and the fire get level pads (`padBank` keeps them apart), logs and trees lie along the contour and tilt with it.
- **Anchors**: `npc` (by the fire), `npc2` (at the workplace), `questItem` (beside the shelter), `campfire`, `entrance`: `{ x, z, ry }` in the plan (`P.anchors`), always free
  and reachable. `npcs.json` and `spawners.json` name one with `{ "site": "<id>", "anchor": "npc" }` in place of `at` (`world/sites.js` `sitePlace`; an NPC then faces the
  way the anchor does). Quests hold no place of their own: they reach a camp through their giver and their targets' spawner.
- **Forest**: the trees start 1.5 beyond the edge and are dense again at 8; no bush or grass on the things, the trodden ground and the soot. Every thing blocks the walk grid.
- **Cost**: a camp is one merged mesh per chunk, four small flames and one instanced mesh of smoke (`campSmoke.js`) that its shader moves by the shared clock `smokeTime`; no light.
- **Map**: the clearing with the huts, tents, stacks and kilns to scale and the fire as a dot.

### 8.0.10 Roads, rivers and gates (`worldgen/roads.js`, `worldgen/crossings.js`, `sites/riverGates.js`, `CONFIG.sites.riverGate`, `CONFIG.layout.roadCrossing`)
**A road never dams a river or a stream.** Before 2026-12-22 the planner waded where a road named no crossing, and its cut and fill then raised the bed: an earth dam, with
only a warning in the console. The gates of villages and of towns without streets were not checked against the water at all.
- **Crossings a road takes.** Every crossing of the map is a link the A* may use. A leg goes on foot first; over a crossing where nothing else leads there, or where the way round the
  water is over 2.5 × the straight line and the one over the crossing that many times shorter (`detour`). Where neither exists, a crossing is **laid**: a wading way shows the
  place, then points every 4 units to both sides along the river are tried. **Major** river (class major, or 6 or wider there): a wooden bridge. Smaller: a ford, or a bridge
  where the banks are too high for one (`fordBank`). `none` in `crossings[]` forbids it within 16 units. No way at all: the leg is left out and reported, never drawn through the water.
- **The bed stays.** Cut and fill never raises ground that is under water. Only a ford changes the bed (its own shallow one, still under water).
- **A gate that faces a river** (village with a palisade, town; not a town on both banks, §8.0.6):
  - a road comes to it from the far bank → **a bridge from the gate**: in line with it, at its level, wide enough for a cart, to the first dry and even ground of the far bank, where
    the road starts. Stone for `wall: "stone"`, timber for a palisade; an entry of `crossings[]` within 16 units decides the type instead (`ford` or `none`: no bridge there, the gate moves away). The gate turns up to 50°
    to where the river can be spanned (at most 44 long). The ground under the bridge's near end is made up on the bank (`abutment`), never in the water;
  - no road from there, or no bridge fits → the gate **moves to the nearest land side** (a note says from where to where).
  - In a town on streets the bridge may take the court's place; then other gates are tried (a gate no road names keeps off the middle of the land side, the bridge's gate moves up to 36°).
  - A road that names the place without a gate goes in and out by the gate on its way: from the far bank over the bridge, any other by a gate on land.
- **The access road of a small site** (`accessRoads`: a road that ends at a `lumbercamp` or `charcoal`) is planned last, from the site outward, and **never crosses a major river**. It follows the
  way drawn as long as that stays on its bank; otherwise it joins the nearest road or settlement of its own bank. The entrance faces that way (round the nearer side of a lake). With
  nothing to join the camp gets no road and is reported (`ROAD_REPORT.stranded`). A camp no road is drawn to stays hidden in the forest, as before.
- **A drawn road's end** given as coordinates inside a settlement's or camp's radius belongs to that site (`worldgen/layers.js`).
- **The roads check** (`tools/roadChecks.js`; flags start with "road:"): no road cell on water outside a crossing; no river interrupted and no bed raised; every gate and camp with a
  road reached from it on the walk grid; no gate onto water without a bridge; a gate's bridge in line, at its level, a cart wide, without a step, landing dry; every crossing walkable;
  a small site's road on its own bank and its entrance facing it.
- **Modes**: `--roads [n]`: village and town, palisade and stone, 2–4 gates, both camps, on a river (level and falling), a stream and a lake, roads from 0, 90, 180 and 270°, seeds 1…n, and the
  `crossings[]` overrides, `none` and camps with nothing to join.
- **Result** (2026-12-22): `--roads 10`, 1 990 plans: all 1 795 gates and camps with a road reached, 350 crossings, 300 of them gate bridges, no road on water, no bed raised. 53 plans have a finding
  that is not about roads, all by a lake and as frequent before: 48 dense towns without a moat whose wall leaves a gap at the shore, 5 streets of 12.1–12.9° (limit 12°).
  Plans without a gate toward water, without a road from the far bank and not on a lake are identical to those before. Of 600 waterside towns with a court 3 find no room for it (1 before): reported as a problem.
- **In the test world** all 8 roads run exactly as before. Two places changed: the road along the rampart of Radim and the one at the ford had pushed their banks into the river; now it keeps its width.

### 8.0.11 A village on both banks: `riverMode: "bothBanks"` (`sites/villageBanks.js`, `CONFIG.sites.village.bothBanks`)
The river flows through the middle; **a ford joins the banks, never a bridge** (a town keeps its stone bridge, §8.0.6). Every other village is planned as before, by the same random streams.
- **The ford** (`worldgen/water.js` `siteCrossings`): at the river nearest the site (within 45), as **wide as the river** (`wide`: the bed, its colours and the light water follow the line across,
  `fordDist`; a round one leaves a wide river too deep at its edges). A `ford` in `crossings[]` near the site sets its place. A **bridge** set inside such a village is left out, its place and id go to
  the ford, and the plan, `verify.js` and the map editor warn. The ford lies in the bed: the river goes on through it.
- **The site moves to the ford**; the ring grows so the land is that of a village of its size without the river's bed (with a court ×1.2). Points of the data files keep the site's own place; a fire
  pit or respawn point of `settlements.json` in the river, the ford or on a lane moves to the green.
- **Each bank on its own**: its ground is fitted to that bank (`bankTerraces`, one plane for both would be fitted to the steep river banks), its **hub** lies where the way up from the ford has reached
  it, and from the hub lanes lead to the bank's ways out and along the river to both sides. The **way to the ford** is cut into the bank, at most ≈ 10° steep, with soft sides; no house, fence or field
  stands on it.
- **Water**: a stamp never takes the ground lower than `margin` (0.5) over the water at the spot (or leaves it, where it was lower), and leaves the river's bed alone; the only exception is the way to the ford,
  which ends just over the water. Pads take their height from the bank they stand on.
- **Houses** stand along the lanes and face them; the smaller side gets **at least a third** (two in a village of four and more), else the ring grows. The **green** with the well and the **fire pit** is the hub of the
  bank with more room.
- **Fields** lie outside, clear of the buildings, lanes and the ways roads come, and dry; roads go round them.
- **Palisade**: each bank has its part of the ring with a gate at least (so there may be more gates than asked for: a note), its ditch ends before the water, a few stakes run into it; the
  river side is open.
- **Roads** come in on the bank they come from and lead by the hub over the ford to the other bank; a road through the village goes out on its side.
- **Checked**: `checkVillage` (§8.0.4) and in `tools/roadChecks.js` on the walk grid: the banks joined over the ford **on foot and mounted** (the clearance of the largest mount), and only there; the ford
  free and without a step across its whole width; every house reachable; no road over a building, garden or field. `--banks 10`: 660 plans, no failure (2026-12-22).
- **What was wrong before**: the planner did not know the param for villages. One plane was fitted to the ground round a centre in the river, that is to the two river banks (35° "slope"): its eased terrace ran well below
  the water on one side, and the stamp dug a bay there. No check saw it: no mode planned such a village, the ground check does not look at the water, and overlaps were tested in towns only.

### 8.1 Houses
- **Houses** (the count by size, §8.0.1), each facing the village centre on a levelled pad; besides the kinds below, workshops (§34.4), granaries and barns:
  - 2 **log houses**: round log walls with interlocking corners.
  - 1 **wattle-and-daub** house: daub walls with timber posts.
  - 2 **half-sunken pit houses**: low walls, the roof almost to the ground, and a thatched porch over the entrance.
  - 1 **small long house**, 7 × 4.2.
- **Roofs:** all are **thick straw thatch**, 0.38 thick, pitched 52–54°, with 0.6–0.7 eaves, ragged drooping eave and gable edges, and a **rounded bundled ridge**.
  - Colours: golden `#C9A65A`, weathered toward the ridge `#A88A4A`, dark underside `#7E6534`.
- **No chimneys anywhere.** Two houses, plus the court's gable smoke hole, release faint smoke wisps.
- **Props:** a well (grey stone ring, thatched roof), log stacks and fenced gardens with vegetable rows; fields outside the ring (tilled, green or ripe), jetties on a lake shore. The **fire pit** is no longer a village prop: every settlement has one at its data position (§32), built at the same point of the build so the `rand` stream is unchanged.
- **Training dummies** (`params.dummies`): three, outside gate A (§11.3). They are entities (§19.2).

### 8.2 Palisade, rampart and ditch
- **Ring:** a closed, rounded, slightly irregular oval (§8.0; wobble ±5%). `s` is the signed distance outward from the palisade line.
- **Rampart:** a grassy bank about 1.0 high. The palisade stands on its crest (s from −0.8 to 0.8), and its inner slope runs out to s = −3.2.
- **Palisade:** sharpened vertical logs every 0.42, with uneven heights and tilts, in weathered grey-brown `#7A6A58`, `#5E5044` and `#8C7D6A`.
- **Ditch:** dug into the heightmap. The inner wall drops steeply from the crest; the bottom is a rounded U, **1.25 deep**, at s ≈ 2.0–2.5; the outer side slopes gently back to the ground at s = 4.4 (about 3 wide at the top).
  - Mostly dry: grassy sides, a muddy bottom, and **six small puddles** in the lowest spots.

### 8.3 Gates and gate towers
- **Gates** where the roads enter (§8.0); Radim's at **30° (Gate A, south-east)** and **210° (Gate B, north-west)**.
- The tower's stone footing goes `ring.footing` deep (village 2.2, town 2.4): beside the causeway the ditch side drops up to 2.
- **Causeways:** at each gate the ditch becomes an earthen causeway (half-width 1.25). Four wooden **steps** lead from the causeway up the bank to the gate.
- **Gate towers:**
  - a 3.4 × 3.4 tower of horizontal logs on a grey stone footing sunk into the rampart (`T.footing` deep)
  - a gate passage (1.8 wide, 2.3 high) with two **open door leaves**
  - an **open lookout gallery**, wider than the base, with posts, parapet boards, a railing and window openings
  - a **steep four-sided roof** of dark shingles `#4A4540`, with a finial and a slowly turning **weather vane**
- **Seamless join:** the palisade runs right up to both sides of each tower.
- **Walkability:** the rampart band (s from −3.2 to 4.4) is blocked, except the two gate corridors (half-width 1.0). The **only way in or out** is over the causeways and through the gates.
- `buildGateTower(scene, g, T)` takes optional sizes `T = { B, P, wallH, passH, steps, footing }`; Radim's towers use the defaults above, Lhota's are larger (§34.3).

### 8.4 Princely court
- **Placement** (`params.court`): reserved before the houses, away from the gates, the roads and the water, or toward `courtAt` (Radim: 300°), as far out as it fits (§8.0 Fitting), facing the centre, on a pad **raised 0.35**, with open space in front of it.
- **Long house:** **21 × 7.5** (measured **2,876 tris**).
  - Walls: horizontal logs (`#7A5A3C`, `#6B4A2F`, `#8C6A48`) with **notched, overlapping corners**, darker gaps between the logs, and a low grey stone sill.
  - Front: a **covered porch** along 70% of the front long side, on carved posts, with a shingled lean-to roof; a **wide double main door** in the middle; small windows with open **shutters** front and back.
  - Roof: **steep (55°) gable roof of overlapping wooden shingle rows** in weathered grey-browns `#5A5048`, `#6B5F55` and `#4A4540`, with lighter weathered patches.
  - Top and gables: a ridge board, and **crossed carved boards** at both gables protruding above the ridge with carved knobs.
  - **No chimney:** a small **smoke hole** under one gable gives off a faint wisp.
- **Courtyard:** in front of the court, 14 × 4.1, with a low fence and its own **gateway**, a bench on the porch, and a tall **banner pole** with a red banner (`#9E2B25`, ochre stripe) that sways.
- **Outbuildings:**
  - **Raised granary** on posts with mushroom stones, a shingle roof and a ladder (measured 580 tris).
  - **Open stable or shed** with a lean-to roof, hay and a manger (measured 368 tris).
- **Collision:** walls, fences, outbuildings and the porch posts are blocked. The courtyard is reached through its gateway (checked with A*).
- `buildCourt(scene, K)` builds the plan's court (a village's or a town's, §34.5).

### 8.5 Crossings: bridge, stone bridge and ford (`sites/crossings/`)
The crossings (of the layer set: `vectors.json` `crossings`, snapped to the river; laid by a gate or a road: §8.0.10) are not sites: `buildCrossings(scene)` builds every one, each in its own stream `['site', id]` (the ford's stones and foam, §9; `world/layout.js` `BRIDGES`, `FORDS`; the near end faces the nearest village or town).
- A wooden plank bridge with an arched deck, railings and piles. It crosses the river at the crossing `bridge` of the layer set (snapped to the river), perpendicular to the flow; a gate's bridge runs in line with its gate, its near end at the gate's level, with piles about every 4 units.
- The deck is walkable. `groundY()` follows the deck height.
- **`stoneBridge`** (`CONFIG.layout.stoneBridge`): the bridge of a stone-walled town's gate (§8.0.10; more arches over a longer span) and the one crossing of a town on both banks (§8.0.6); where the vectors name none within 45
  units of such a town, `worldgen/water.js` adds it. 2 arches over a river up to 9 wide, 3 over a wider one, with voussoirs, piers with
  cutwaters, stone parapets with end posts and a paved roadway 3.4 wide (a cart), gently humped and level with the street at both ends.
  `stoneDeck.js` (pure) has its curve for the meshes, `groundY()` and the page; the map draws it grey.

### 8.6 Hitching post (`sites/build/hitching.js`, `CONFIG.hitching`, `params.hitching`)
An úvazník inside the palisade beside gate A (`CONFIG.sites.village.hitching`: 28° from the gate, at 0.76 of the ring's radius), facing the village: a wooden rail (`length` 5.2, `height` 1.05) on three posts with a lower rail between them, a rope ring at each of the three slots (`slots`, along the rail), a heap of hay at one end and a wooden water trough with water at the other. The riding animals stand in the slots `stand` (1.3) in front of the rail, heads to it, each tied by a rope from its halter to its ring (§30.6). The rail, the hay and the trough block their cells on the walk grid. Built after `finalizeGrid` without `rand` (the hay tufts come from a hash), so the world is unchanged. Neither the post nor the animals can be targeted or attacked.

---

## 9. Water: river, ford and lake

- **Water levels** (`world/waterLevel.js`, §2.2): `waterLevelAt(x, z)` gives the surface at a point: Lhota's moat (`moatLevelAt`, 1.1 below the hilltop; a moat of its own) inside its banks, else the lakes' and rivers' level (`waterBodyLevelAt`, today `CONFIG.world.waterLevel` 2.0 everywhere). The water planes below and the skirt's glass band draw the lakes and rivers, and a town's moat joined to one (§8.0.7: its level is written into `WLV`); a moat of its own draws its own water (§34).
- **Water surfaces:** one translucent plane per chunk that actually contains water (`#7FE3D0`, opacity 0.72, flat-shaded, 32 × 32 segments, about 1 unit). Vertex waves (amplitude ±0.06 per term) are computed from **world** coordinates, so the waves are seamless across chunks. Where the level changes across a chunk (a falling river, a joined moat) the vertices follow it.
  - **Calm at the shore:** the vertex shader samples the shoreline distance texture, and the wave amplitude fades to zero within 2.5 units of the edge (and to 10% among the reeds). The water line on the terrain is therefore the smooth zero line of the distance field.
- **River:** the river `reka` of the layer set, a centripetal Catmull-Rom line from the east map edge to the lake with a width and depth per point (6.4 wide, 1.4 deep). Its level falls from about 2.04 to the lake's 2.0. **Not walkable** except at the bridge and the ford.
- **Ford** (the crossing `ford` of the layer set, on the road Gate B → Lhota):
  - **Shape:** wider and shallower (bed 1.6, 0.4 deep), with gentle walkable banks. All fords look so (the shaders take a list of up to 12, `shaders/fords.js`); one in a village on both banks is as wide as its river (§8.0.11).
  - **Water:** the shader blends to lighter, clearer water `#A6EDE0` (opacity about 0.4) within about 11 units, over a light, pebbly gravel bed with 200 pebbles.
  - **Stones:** a natural scatter of **14–20 grey stones** strongly varied in size, height and shape, clustered and isolated, with up to three **just under the surface**. Each has a **darker wet band** at the waterline, two **foam rings**, and **splash particles** on its upstream face.
  - **Wading:** the whole shallow zone (across the full width × ±4.5 along the flow) is walkable. **Stones larger than 0.45** are obstacles; small and submerged ones are ignored.
  - **The hero wading:** the hero walks on the riverbed (water to the calves) at **60% speed**, and each footstep spawns an expanding **ripple ring** and a few splashes.
- **Lake:** the lake `jezero` of the layer set (a polygon, level 2), bed 1.8 below the level, shared water plane.
- **Reed shallows** (§4 reed shelf): the water turns **lighter and more transparent** (`#A6EDE0`, opacity about 0.4) over the shelf, following the G channel of the distance texture, and gradually turns back into the deeper lake colour toward open water. The muddy, pebbly bottom shows through.
- **Reed bed** (built after the ford, before the vegetation):
  - **Reed tufts:** 1,600 instances in one `InstancedMesh`. Each tuft is 3 thin, tapering, slightly bent blades (18 tris), 1–2.5 tall (shorter toward open water), with a random rotation, lean (±0.13 rad) and width. Colour: green `#6F8F3A`, with 30% dry yellowish `#B5A65A`. Densest at the shore, thinning from 55% to 108% of the local reach, so the outer edge is irregular.
  - **Cattails:** 55 instances: a stem, two leaves and a brown head `#5A3E2A`, 1.5–2.3 tall.
  - **Wind sway:** a vertex shader bends the blades by height² (amplitude 0.09), with gusts and a slight downwind lean. The phase is varied per instance from its position. The shadows don't sway.
  - **Lily pads:** 28 notched pads `#4F7D36` on the water at the outer edge of the bed (70% of the reach to 0.5 beyond it), 20% with a small white flower `#F2EEE4`.
  - **Not walkable:** the shelf is water, and every cell holding a reed tuft is blocked as well, including the wet mud at the bank.

---

## 10. Vegetation

All vegetation uses **chunked `InstancedMesh`** with random rotation, about ±20% scale and slight per-instance colour variation.

| Type | Build | Tris | Where |
|---|---|---|---|
| Deciduous (3 variants) | Tapered trunk plus 2–4 jittered icosphere clusters, canopy `#7CC242`/`#4E8F2A` | 92–252 (measured) | Forests and lone meadow trees |
| Conifer / spruce (3 variants) | Trunk plus 3–4 stacked, slightly rotated cones `#3F7D3A` | 54–68 (measured) | Mixed in; mostly on the upland (30% lowland → 75% upland) |
| **Scots pine** (3 variants) | Crooked trunk, grey-brown `#6B5A4A` lower to orange-red `#B5653A` upper, bare lower 2/3, short branches, 3–6 **flat umbrella clusters** `#3E6B3A`/`#2F5530` | ≤ 250 (design) | **Dominant in the sandstone forest** (about 88% in the core), 3% elsewhere; ±25% height, slight lean; small pines on tower tops |
| Birch (2 variants) | Slender white trunk `#E6E2D6` with dark marks, small light crown `#9BC24A` | about 130 | Edges of the sandstone forest |
| Bush (2 variants) | 2–3 icospheres | ≤ 60 | Forest edges, meadows, rock ledges, tower tops |
| Grass tufts | 3 thin leaning open cones | 9 | Meadows (11,000), rock ledges |
| Flowers | Tiny octahedron on a stem, red, white, yellow, blue or purple | 14 | Meadows (3,000) |
| Reeds, cattails, lily pads | See §9 (reed bed) | 18 / ≈ 50 / ≈ 20 | Lake reed shelf only |

- **Densities** (`CONFIG.worldgen`, per unit² of qualifying ground, drawn per 64-unit chunk, §3.1): trees 0.196 × the forest density, bushes 0.148, grass 0.30 and flowers 0.133 on open ground; the tree type follows `forest.png` (RGBA = deciduous, spruce, Scots pine, birch), with spruce 30 % in the lowland and 75 % on the upland. In the test world that is about 3,800 trees, 1,130 bushes, 11,500 grass tufts and 3,000 flowers (step 2 placed 3,800 / 1,100 / 11,000 / 3,000 by count). The forest mask: `forest.png`, cleared along the water and the roads, on steep slopes, round Radim and on Lhota's hill.
- **Exclusions:** no vegetation in the village, on water, on paths, on steep slopes or on the earthworks.
- **Thinning:** tree density is reduced by 60% inside the rock town so the towers stay readable.
- **Collision:** tree trunks block one cell; bushes, grass and flowers are not obstacles.

---

## 11. Hero

### 11.1 Model
A low-poly early medieval warrior, about 1.9 tall, built from primitives with a flat-shaded material and vertex colours (a Phong material whose specular strength is a per-vertex `shine` attribute: 0 for cloth, skin and wood, so they light like Lambert; polished metal glints, steel the most, §11.8). The same character model (`buildCharacterModel(scene, look)`, base colours from a `look` in the config) is used for the bandits. **Everything worn comes from the equipment** (§21); the models are in `items/models.js`.
- **Skeleton** (`hero/rig.js`, 20 bones, facing +z, the character's right side at −x): `root` → `hips` (pelvis, y 0.9) → `spine` (1.0) → `chest` (1.3) → `neck` (1.6) → `head` (1.68); per side the arm chain `armR` (shoulder, x ∓0.29, y 1.5; the woman 0.265) → `foreR` (**elbow**, 1.2) → `handR` (wrist, 0.94), and the leg chain `thighR` (hip, x ∓0.12, 0.9) → `shinR` (**knee**, 0.49) → `footR` (ankle, 0.1); plus two IK target bones `ikFootR` / `ikFootL` under the root (§11.2). Bone names contain no dots (three's track paths would misread them). One template per sex; every character gets its own copy with `SkeletonUtils.clone`.
- **One SkinnedMesh per character** (+ its x-ray silhouette, a second SkinnedMesh on the same skeleton and geometry): **2 draw calls and 1 shadow draw per character** (before: 7 + 7 and 7). `setEquipmentModel(parts, equipment)` builds the body primitives and every worn piece in frames at the bones' bind positions, then bakes them into one geometry (`bakeFrames`) with skin weights: **rigid per primitive** for the limbs (a primitive belongs to the segment its centre lies in: thigh, shin or foot; upper arm, forearm or hand), **blended** across the torso (pelvis → spine → chest by height) and from the head down to the chest for the hood's cape. The legs and arms are split at the joints (thigh, knee ball, shin; upper arm, elbow ball, forearm), the sleeves of the quilted coat too, and the knee cop of the greaves rides on the shin. Geometries are **cached** by look + equipment ids and shared by equal characters (never disposed per character). Picking raycasts the skinned body (a fixed bounding sphere of 2.2 around the hips).
- **Equipment on its bones:** head gear and hair on `head`, chest armour on the torso bones and the arm segments, leg armour on thighs and shins, the **weapon rigidly on `handR`** (at the fist), the **shield rigidly on `foreL`** (its face along the forearm's +x; a marker object on the forearm is where a block thunks, §20.5), or a **second dagger rigidly on `handL`** (dual wield, §20.10). Every piece is built in its item's **material** (§11.8).
- base body: red tunic `#A8442E`, belt with a buckle, trousers, boots `#3E2C1E`, the head with the chosen hair (§11.7)
- **two bodies** (`look.sex`): the woman has slightly narrower shoulders and arms set closer, a slightly wider skirt at the hips, a smaller head and no beard. **Gameplay stats are identical.** All equipment models fit both bodies unchanged (the female torso stays inside every armour shell).
- **hair by `look.hairStyle`:** `short` (a crown), `tied` (a crown and a tail at the nape), `braid` (one braid down the back), `braids` (two braids in front of the shoulders), `covered` (a linen cap with a cloth over the back); a beard for men unless `beard` is false. The hair stays under any head gear; braids, tails and the beard hang below it.
- the hero's look is `CONFIG.player.look` with the sex and appearance from `gameState.player`; when they change (new game, load) `Player.applyAppearance()` rebuilds the model (`Fighter.rebuildModel`) and re-dresses it
- **head:** Kožená čepice (a leather dome with a rim band), Bronzová přilba (a rounded bowl, brow band, crest ridge, cheek guards), Železný špangenhelm (conical, four darker riveted strips leaning with the cone, rim band, nose guard), Ocelová přilba (a one-piece cone with a nose guard and a mail aventail at the back); with nothing on the head the look's default shows: bare for the hero, a pointed hood with a short cape for bandits
- **chest** (a slightly larger shell over the tunic): Prošívanice (cream quilted coat `#CDBB8C` with seams `#A8956A`, high collar, sleeves), Kožená zbroj (brown cuirass `#7A5233`, darker shoulder guards and crossed straps `#553823`, a skirt of alternating strips), Železná kroužková košile (mail to the knees with short sleeves and darker hem and collar), Bronzová šupinová zbroj (staggered rows of scales in two shades to mid-thigh, short scale sleeves), Ocelová kroužková zbroj (a knee-long hauberk, its skirt in the darker shade, long sleeves, a high collar); each with its own belt
- **legs:** Ovinky (linen wraps on the shins with crossed garters), Kožené chrániče (leather shin guards with a knee cop), Bronzové chrániče (smooth greaves with a front ridge), Železné chrániče (iron splints on leather with straps), Ocelové chrániče (closed plate greaves, a domed knee cop)
- the equipped weapon in the right hand: **sax** (dagger, 0.3 blade), **sword** (leather grip, crossguard, 0.72 blade), **axe**, **bearded axe** (longer haft, wide blade with a hooked beard), **club** (Dřevěný kyj: a knotty club swelling to a heavy head), **mace** (palcát: a haft, six flanges round a metal core, a knob); two-handed: **greatsword** (a grip for both fists, wide crossguard, 1 m fullered blade), **greataxe** (a 1.4 m haft, **double-bitted**: two symmetrical wide blades, one each side of the haft; the icon too), **warhammer** (a long haft, a square head with a back spike); bare hands with no weapon
- **shields** strapped to the left forearm, their painted face turned forward: Dřevěný štít (`#8E5A32`, red stripe, dark rim, iron boss), Okovaný štít (the same board with an iron rim band, a bigger iron boss on a flange with rivets), Štít s ocelovou puklicí (a darker board painted `#2E4560` with a cross band, a bright steel rim and boss, three riveted strips across the face)

### 11.2 Animation (`hero/clips.js`, `hero/animator.js`, `CONFIG.animation`)
Every animation is an **AnimationClip generated in code** (keyframe tracks on the bones: a quaternion track per bone, plus `hips.position`), played by **one AnimationMixer per character**. The clips are split into **bone layers that only contain tracks for their own bones**: `legs` (hips + both legs), `torso` (spine, chest, neck, head), `armR` and `armL`. Each layer blends its own clips, so the legs can walk or run while the arms take the guard, wind up or strike, and the torso turns to the aim.
- **Cross-fades:** every layer's clip weights ease toward their targets (time constant `fade` 0.07 s, so a change settles in about 0.2 s; `fastFade` 0.025 s for the strike and death) and are normalized per layer, so interrupted fades never blend with the bind pose. Idle, stance and guard loop on the mixer's clock; walk, run, wind-up, strike and death are **scrubbed** (the animator sets the clip time).
- **Walk and run cycle:** generated from a foot trajectory per phase and an **analytic two-bone leg IK** (thigh, knee, ankle). In stance the foot is flat on the ground and moves back in a straight line, the heel lifts toward toe-off; in swing the **knee bends**, the foot lifts and swings forward and **straightens at heel strike** with the toes up. The pelvis **bobs** (twice per cycle), **sways** over the stance foot, turns (yaw) and tilts; the torso **counter-rotates** (spine and chest against the hips, the head corrected), leans forward (more when running). The **arms swing opposite to the legs** with the elbow bent (walk 0.22 rad, run 1.25) and more on the forward swing; the right wrist keeps the weapon at a steady angle.
- **No sliding feet:** the stride phase advances by the distance actually moved (`phase += speed × dt / stride`), so the planted foot moves back exactly as fast as the body moves forward. This includes the slow-downs (slopes, wading, overweight, the strike). Walk (stride 1.15) blends into run (stride 2.6) between speed 2.9 and 4.3, the stride length blending with it. Measured: a planted foot slides 0.2–1.5 mm per frame against 16–96 mm of body movement, about 7% in the walk / run blend.
- **Idle:** weight shift, breathing and a slow look-around. **Fight stance** (§20.2): the legs in a staggered guard stance (left foot forward, knees bent), the torso turned a little, the right fist at waist-to-chest height with the blade up, slightly forward and **outward** (`armR` z −0.36), the left upper arm forward and out with the forearm across behind the shield, so the shield faces forward in front of the left side. Hero and enemies use the same stance. **No clipping:** the right arm and every weapon keep ≥ 0.15 from the shield in the guard, the wind-up, the strike and the block (checked with K, §19.5). The idle and guard arm clips override single bones with a spread of the pose (`{ ...ARM_L.guard, armL: … }`), since `mixPose` sets keys missing from either pose to zero and would straighten the elbow and wrist.
- **Swing** (right-arm layer, the legs keep walking): the **wind-up** follows the recharge (only within 2× reach): from the guard over a mid pose (elbow bent 1.55) to the raised weapon behind the head (elbow 1.4), the chest turning back by 0.4 rad. The **strike** (0.17 s) has a short anticipation (higher, more bent), then chops with an ease-in through the target to a low finish with the elbow nearly straight, overshoots a little and settles back to the guard in 0.3 s; the chest twists forward with it.
- **Two-handed weapons** (`hands` 2): **out of combat** (no target, no wind-up, strike or recovery) the hero **rests the weapon on the right shoulder**: the right fist holds the haft or grip in front of the shoulder, the head or blade lies back over the shoulder behind it (`TWO_HAND.carry` in `hero/clips.js`: grip, direction and elbow pole, chosen to clear the head, the body and the gear), the left arm swings with the gait. A target, a wind-up or a strike blends it into the guard over about 0.25 s (`carryKey`: carry → mid → guard, `animation.twoHand.carryRate`), and back after the fight; mounted the same (the left hand then holds the reins, §30.5). In the stance both arms are solved **by analytic two-bone IK every frame** (`twoHanded` in `hero/animator.js`): the grip follows keys in the chest's frame (`TWO_HAND` in `hero/clips.js`: the right fist's grip centre, the blade's direction and an elbow pole), the right wrist goes .04 behind the grip, the left fist `animation.twoHand.gripGap` (0.1) further toward the pommel, both hands turn with the weapon (its edge leading). Guard: the weapon up and forward across the body, both fists in front of the chest. Wind-up (by the raise, as for one hand): over the right shoulder until it hangs back behind the head. Strike: a **wider** anticipation down the back, an apex upright over the head, the chop to low in front and an overshoot; the chest's wind-up and chop twist × `twoHand.twist` (1.6, a heavier swing). A block (the parry, §20.9) lifts the weapon across in front of the face for the block time. The strain of a held swing trembles the grip instead of the arm. The result is blended over the clip pose by the stance weight.
- **Two daggers** (dual wield, §20.10): the left arm gets its own scrubbed clips `windupL` / `strikeL` (`ARM_LD` in `hero/clips.js`): its guard is the weapon arm's guard mirrored, its wind-up draws the fist back to the hip with the point forward, its strike is a **stab** straight forward (the right hand keeps its slash). Only the hand whose strike comes next (`combat.hand`) winds up, the other holds its guard; each strike plays on the arm that made it (`combat.lastHand`), with the chest's twist mirrored for the left. Both daggers are always visible.
- **Hit reaction:** an additive clip (0.36 s) jolts the hips, spine, chest, neck and head back and dips the pelvis, stronger for harder hits. **Block:** an additive clip snaps the shield up in front and a little to the left (0.38 s; `armL` +1 about z, `foreL` (−0.2, 0.4, 0)), clear of the weapon arm along its whole path.
- **Hit-stop** (game feel): on a landed hit both the attacker's and the target's **poses** hold for 0.045 s + 0.05 s × the weapon's shake, on a block for 0.035 s. Only the animation holds; movement, timers and AI go on.
- **Aim:** the spine and the chest turn toward the aim (§20.4) on top of the clips.
- **Feet on slopes** (`CCDIKSolver` from the three.js addons): after the clips, each ankle's target is moved by the ground height under it relative to the ground under the body (up to ±0.35), the pelvis drops for the lower foot, CCD solves the thigh + knee chain (the knee bends only on its hinge, 0.02–2.6 rad; hip limits; 24 iterations, it stops early once it reaches) and the foot tilts with the ground normal. Skipped on flat ground, for the dead and for sinking bodies. Because the mixer writes a bone only when its blended value changed, the animator restores the clean clip pose of the bones it edits (spine, chest, both arms, legs, pelvis height) before each mixer update, so held poses never accumulate twist or IK.
- **Death:** the knees buckle, the body topples onto its side, bounces and settles (0.95 s), lying on the ground with the lower arm forward and the upper arm over the chest. Enemy bodies sink into the ground and fade 2 minutes later (§20.7); the hero's death fades the screen to black (§24). After a load or a respawn the pose snaps (no fade from the old state).
- Cost: about 0.04 ms CPU per character per frame (mixer + IK).

### 11.3 Combat and effects
- Swing-timer combat while moving, targeting, weapons, health and death: see **§20**.
- **Three straw training dummies** (Dummy entities `dummy-0` … `dummy-2`) outside the ditch, east of Gate A. When hit they flash, **wobble** (a damped spring tilt away from the hero) and throw a **straw burst**. They never break: each counts its own hits (saved), and the HUD shows the total (`gameState.stats.dummyHits`). They can be targeted or hit by free swings, and never block. Landed hits train the weapon skill only **up to 30** (§22).

### 11.4 Movement
- Base speed 5.5, turn rate 12.
- **Slopes:** slower uphill and faster downhill (×0.6 to ×1.25).
- **Wading:** ×0.6 in the ford.
- **Swinging:** ×0.85 during a strike (§20.2).
- **Load** (§21.4): ×1 up to 75% of the carry capacity, ×0.9 up to 100%, ×0.5 above it.
- The hero always stands exactly on the surface.

### 11.5 Occlusion
An **x-ray silhouette** (`#5A9AFF`, 55%; a second skinned mesh on the character's skeleton, sharing its geometry) is drawn wherever hills, rocks, trees or buildings are in front of the hero. Clouds between the camera and the hero fade out separately (§13).

---

### 11.6 High-detail portrait (character window and creation dialog only)
A separate, **smooth-shaded** version of the hero, drawn only in the character window's viewport and the creation dialog's preview; the hero in the world stays low-poly. Both are dressed from the **same equipment record**, so they always show the same gear: equipping or unequipping updates both at once.
- **Modelling** (`hero/portrait.js`, `portraitGeo.js`): the torso is two lofted shells of elliptical rings (pelvis to the waist, waist to the neck; the belt covers the seam) with displacement for the shoulders, chest, shoulder blades and the cloth gathered under the belt. Limbs are lofted capsules with joint spheres; hands are rounded mittens with a separate thumb, or a fist closed round a grip (a torus with a core and a thumb); boots are lofted with an extruded, bevelled sole. Male height about 1.78, female 0.945 × with narrower shoulders, wider hips, a softer jaw and fuller lips.
- **Face** (natural proportions, not caricatured): a shaped head with displacement for recessed **eye sockets**, a **brow ridge**, the **nose bridge**, **cheekbones** with a slight hollow below, the lip groove, a defined **jaw and chin** and the temples. **Eyes** sit at mid-height of the head, each about 1/5 to 1/6 of the head width: an off-white eyeball (`#E2D8C8`, clear-coated) mostly covered by the lids, a small iris with a dark pupil and a tiny specular highlight; the **upper lid** overlaps the top of the iris with a dark lash line, a subtle **lower lid** below; the eyes look slightly outward-forward. Eyebrows follow the brow ridge. **Skin tone varies** subtly by vertex colour: warmer cheeks, nose and lips, slightly darker sockets. A lofted nose with alae, ears (a flattened shell with a rim) and two lips. The **woman** has a softer jaw and chin, slightly fuller lips, finer eyebrows and no beard.
- **Hair and beard** are layered strand clumps (tapered tubes along the scalp, a few hundred per style) over a scalp layer, merged into a few meshes: `short`, `tied` (a tail with a leather tie), `braid` / `braids` (three-strand braids with a tie and a tuft), `covered` (a linen cap, a woven band and a drape over the nape). The beard is a shell along the jaw, sunk under the skin round the mouth, covered with short dense clumps, and a moustache. Clump placement uses a local seeded generator (not `rand`), so a style always looks the same. Under head gear the crown is hidden.
- **Clothing with thickness and folds:** the tunic skirt flares to the hem with folds growing toward it (vertex displacement) and a rolled hem; **embroidered trims** (a procedural band of early Slavic geometric motifs: lozenges, crosses and zigzags between border lines) at the hem, the cuffs and the neckline; folded trousers; a leather belt with a brass buckle and a hanging strap end, and a pouch with a flap and a toggle at the right hip.
- **Equipment** (`hero/portraitGear.js`, keyed by the item's `model`): armour shells are built **from the body's own torso rings**, offset outward, so each piece fits the male and the female body without separate data. Prošívanice (quilted coat with a standing collar, skirt and sleeves), Kožená zbroj (cuirass, layered shoulder guards, a skirt of strips with rivets), Železná kroužková košile (knee-long mail with short sleeves and a collar), Kožená čepice (four panels, stitched seams, rolled rim, knob), Železný špangenhelm (conical, four riveted segments on a brow band, nose guard), Ovinky (linen wraps with crossed garters following the shin), Kožené chrániče (shin guards, knee cop, straps with buckles); the material tiers: Bronzová přilba (a rounded bowl, brow band, crest ridge, hinged cheek guards), Ocelová přilba (a raised cone, nose guard, mail aventail over neck and nape), Bronzová šupinová zbroj (rows of rounded, staggered, overlapping scales by displacement, leather-edged, short scale sleeves), Ocelová kroužková zbroj (knee-long, long sleeves to the wrists, a high collar, dark trims), Bronzové chrániče (smooth greaves with a ridge, rolled edges, a knee cop), Železné chrániče (riveted splints on leather, straps), Ocelové chrániče (front and back plates, a knee cop with a side wing, buckled straps); weapons Dřevěný kyj (a knotty club with a wrapped grip), palcát (seven bevelled flanges, a collar and a knob), obouruční meč (a long wrapped grip and a wide guard), obouruční sekera (double-bitted: two mirrored wide blades), válečné kladivo (long hafts, the fist higher up them); the shields Okovaný štít (an iron band nailed round the rim, a bigger boss) and Štít s ocelovou puklicí (a darker painted face, a steel rim band, a large steel boss, four riveted strips following the dished face), all built on one round-shield base (`roundShieldBase`). **Materials of the gear:** `buildGear(R, slot, model, worn, material)` swaps in recoloured copies of the metal, mail and iron materials (metal / mail → the material's colour, iron → its darker one; metalness and roughness from `CONFIG.materials`: bronze 0.9 / 0.5, iron 0.7 / 0.85, steel 0.95 / 0.4, so steel shows the brightest highlights) or of the wood materials, while the item's builder runs. **A second dagger** in the left hand: the left fist closes round a weapon grip and the left arm takes the weapon arm's guard mirrored (`portrait:armL:dagger`), the dagger oriented like the right one, mirrored. **A two-handed weapon** rests on the right shoulder (`portrait:armR:carry`, `guard.carry`: the forearm raised, the fist in front of the shoulder, the head or blade back over it, `carry.dir`), the left arm relaxed. With a weapon the portrait stands in the **combat guard** (§11.2): the right fist at waist-to-chest height, the **sword** blade (or the **axe** head, the haft held low) pointing up, slightly forward and outward; the **round shield** is held, as early medieval round shields were, by a **central handgrip**, not by forearm straps: a dished plank board with a painted band and a rawhide rim, a **hole in the middle** covered by the **hollow iron boss** (its inside shows from the back), and a **horizontal wooden handgrip bar** across the hole on the back (rounded where the fist closes round it, flattened ends against the board, nailed through; the nail heads show on the face). The left fist grips the bar inside the hollow behind the boss, palm down, the fingers round the bar and the thumb wrapped under it; the shield is held in front of the left side of the torso with its painted face toward the viewer. Its dimensions are `CONFIG.portrait.shield` (shield frame: y out of the face, x along the handgrip).
- **Materials:** MeshStandard / MeshPhysical (sheen for cloth, skin and hair; clear coat for the eyes) with textures generated on canvas at startup (`hero/textures.js`): wool and linen weave, quilting, leather grain, wood grain, scratched metal, a real ring pattern for mail, hair strands, wrapping cloth, the trim band and the painted shield; each with a normal map and a roughness map from the same pattern. No image files.
- **Skeleton and pose:** the portrait's joints are named `THREE.Bone`s in a `THREE.Skeleton` (`hips`, `spine`, `chest`, `neck`, `head`, `armR` / `foreR` / `handR`, `thighR` / `shinR` / `footR` …, the same names as the world rig), with the smooth parts and the gear attached rigidly to them. It is **not** one SkinnedMesh: its few hundred meshes use many textured materials, and the portrait is drawn alone in a small viewport. An AnimationMixer plays code-generated clips on the bones: a relaxed contrapposto (weight on the right leg, the left knee bent, pelvis and chest counter-tilted, the head turned slightly) with idle breathing (an 8.6 s loop: breath every 4.3 s with chest scale, a slower sway), and per arm a relaxed and a guard clip. The arm takes the guard when a weapon (right) or a shield (left) is worn, otherwise it hangs relaxed; equipping cross-fades between them (≈ 0.25 s). The weapon's grip is then oriented in the chest frame (the weapon upright). The guard is set by `CONFIG.portrait.guard`: the weapon arm out to the right (`armR`, `foreR`) and the grip direction (`weaponDir`); the **shield arm** (`shieldArm`) is solved by a small IK once per body (`shieldArmIK` in `hero/portrait.js`): the arm reaches **forward and a little to the left, the elbow slightly bent** (≈ 145°), the fist's grip centre at `grip` (from the left shoulder, scaled by the arm length, so the shield stays where it was, in front of the left side), the hand turned palm down so its grip axis lies along the handgrip, horizontal across the face (`face`: the shield's facing, tilted a touch up), the wrist bent partway (`wrist`, ≈ 15°) from the forearm's line toward that facing, the elbow a hinge whose bend plane holds the `pole`. The guard clip plays those bone rotations (with `breathe` on the shoulder). The shield hangs on the fist's grip group (`R.shieldMount` turns it so its handgrip lies on the grip axis), so the handgrip is always exactly in the fist, and the hand, fingers and forearm stay behind the board. This keeps a visible **gap of 0.12–0.17** between the shield and the right arm, hand and weapon for every weapon, male and female, and **0.027–0.032** between the knuckles and the inside of the boss (measured with K, §19.5). The hero in the world is unchanged (its shield stays on the forearm, §11.2).
- **Viewport** (`ui/portraitView.js`): it reuses the item-icon renderer and canvas (one extra WebGL context for icons, the character window and the creation preview). Warm key light with soft shadows, cool fill, rim light, a code-generated room environment for metal reflections, ACES tone mapping, sRGB output, antialiasing, and a pixel ratio of up to 2.5 (capped at 1.6 Mpx) for this small viewport only. The canvas is transparent over the container's parchment radial gradient; a ShadowMaterial ground and a soft contact-shadow gradient sit under the feet. Default three-quarter view; **drag to turn, wheel to zoom** between full body and upper body, **double-click resets**. It renders only while the character window or the creation dialog is open.

### 11.8 Item materials (`CONFIG.materials`, `items/models.js` `materialPart`, `hero/portraitGear.js`)
Weapons, armour and shields have a `material` (§28.1). It recolours the model's parts by colour key: a metal material (bronze
`#B08D57`, iron `#6E7276`, steel `#C9D1D9`) turns `metal` and `mail` into its main colour and `mailDark` into its dark one;
wood (`#8B6A45`) turns `wood` and `woodLight` into its main colour and `woodDark` into its dark one; cloth and leather keep the
model's own colours, and so do the parts of other colours (leather grips, painted boards, the wooden shield's iron boss). The
same recolouring is used by the world model, the icons (§21.6) and, with matching PBR materials, the portrait (§11.6).
**Shine:** the part factory (`makePartFn`) gives a polished metal's colours a Phong material with a specular highlight (`shine`:
bronze 0.3, iron 0.12, steel 0.85; the dark shade 0.7 of it) and keeps the rest Lambert; `hero/rig.js` bakes that strength into
each vertex (`shine` attribute) and the characters' Phong material reads it as its specular strength (`bodyMaterial` in
`hero/model.js`, injected into `specularmap_fragment`). So only metal parts glint, steel the most, on one material per character.

### 11.7 Character creation (`ui/creation.js`, markup and CSS in `index.html`)
Shown before the world on the **first start without a save**, and from **New game** in the Esc menu. The game is paused, nothing is saved while it is open, and the character window cannot open.
- **Muž / Žena** with a live, slowly rotating preview of the high-detail portrait (drag and zoom work as in the window), wearing the starter set.
- **Name** (up to 20 characters), defaulting to **Radim** or **Dobrava** until edited.
- **Hair colour** (hnědé, tmavé, kaštanové, plavé), **hairstyle** (men: krátké, dlouhé stažené dozadu; women: dlouhý cop, dva copy, lněný šátek) and, for men, **with or without a beard**.
- **Začít hru** (or Enter in the name field) starts a new game with that hero; **Zpět** (only from the menu) or Esc returns to the running game unchanged.
- Sex, name and appearance are stored in `gameState.player` and saved (§19); both the in-world model and the portrait use them, and the character window's title shows the name ("Postava – Radim").

## 12. Controls and camera

| Input | Action |
|---|---|
| **Right mouse** | Raycast to the terrain, rock faces, bridge or ford stones, then A* path to that point. A small fading hexagonal marker shows the target. **Hold** to keep steering: it re-paths every 0.2 s. |
| **Left mouse** | On a loot bag: open it within 2.2 units, otherwise walk to it and open it on arrival (§21.3). On a bandit or dummy: select it as the combat target (red ring); another one switches. On the ground: clear the target, or with no target, a free swing toward the cursor (§20.3). |
| **Right mouse on a villager** | Talk to a friendly NPC: the merchant's trade window (§26.3) or the dialogue window (§27.3) opens. Farther than 2.5 units the hero walks there first. A left click on a villager does nothing (friendly NPCs cannot be targeted or attacked). |
| **Q** or the **Úkoly** button (bottom right, left of Postava) | Open / close the quest journal (§27.4). Enemy AI pauses while it is open. |
| **C / I** or the **Postava** button (bottom right) | Open / close the character window (§21.5). Enemy AI pauses while it is open. |
| **M** or a click on the minimap | Open / close the full map (§25.3); M or Esc closes it. Enemy AI pauses while it is open. |
| **Wheel** | Zoom, clamped to 0.5–2.4 and smoothed. |
| **F5** | Save the game (§19.3). |
| **F9** | Load the saved game. |
| **Esc** | Close the full map, the dialogue, the journal, the trade window or the character window; else clear the combat target; with no target, open / close the menu: Resume, Save game, Load game, Export save, Import save, Data tables, World benchmark (Debug), New game. The game pauses while it is open. |
| **E** | Near a riderless animal (within `mount.range` 2): mount it (the prompt "E – nasednout" floats over it); mounted: dismount (§30.2). |
| **1 / 2 / 3 / 4** | Equip the first dagger / sword / axe / mace-class weapon from the pack (swapping with the one in hand). |
| **F3** | Toggle debug mode (§19.5). **G** in debug mode: one of every item into the pack; **H**: half resolution (CPU / GPU test); **K**: shield clearance check; **R**: reveal the whole map. **P** (any time): mark "FLASH SEEN" in the render event log (§19.6). |
| **Shift + right mouse** | In debug mode only: teleport the hero to the clicked point (or the nearest free cell). |
| Context menu | Disabled on the canvas. |

The bound keys skip their browser default (F5 reload, F3 find). The left HUD lists these keys (including M for the map) and shows health, weapon, kills and dummy hits.

**Camera:**
- `OrthographicCamera` in **true isometric**: direction (1, 1, 1), which is 45° around Y and 35.264° down.
- View height 36 at zoom 1, distance 130.
- Smooth exponential follow (×6), with a softer follow of the **hero's height** (×3.5).
- The target is clamped 8 units inside the map edge. Window resize is handled.

---

## 13. Sky, clouds and atmosphere

- **Sky:** the vertical gradient `#5BB4F0` → `#CDE6F5` (`colors.skyTop` → `skyBottom`), drawn by the renderer as `scene.background` (a 2 × 256 canvas texture, `camera.js`), so the canvas is always opaque; the page behind it is a dark neutral `#1D1F1C` (`colors.page`, also the clear colour) that is never seen in play (§19.6). The loading screen has the same gradient as its own background. **Linear fog** in `#CDE6F5`, starting at the camera distance and fully fogged 130 units beyond it.
- **Clouds:** 12 soft clusters of 3–5 flattened icospheres, white `#E8EEF4` with blue-grey undersides `#C9D3DD`, opacity 0.7, `depthWrite: false`.
  - **Height:** always at least **18 above the highest terrain** under them and 12 units ahead along the wind, with a minimum of y = 30. They rise early over hills and towers and sink slowly (measured clearance 18–27).
  - **Movement:** one constant **wind direction** (1, 0.35) at 0.8–1.5 units/s, wrapping at the map edges.
  - **Hero visibility:** they **fade out** when they pass between the camera and the hero.
  - **Ground shadows:** soft and **13% darker**, projected along the sunlight. They are injected into every lit material (terrain, rock faces, buildings, vegetation, water), so they cover everything.
- **Birds:** 10 animated V shapes (two flapping wing triangles) flying in loops at heights of 24–30.

---

## 14. Lighting

- **Sun:** a warm `DirectionalLight` `#FFE4BC`, intensity 2.3, **45° elevation**, azimuth 200°. Shadows fall toward the lower right of the screen.
- **Shadow map:** 2048², frustum ±36 units, **following the hero** and texel-snapped against shimmer. Bias −0.0006, normal bias 0.03.
- **Shadow casters:** only **trees, buildings (houses, hall, towers, palisade, props, bridge), rocks (rock faces, sandstone towers, boulders, ford stones) and characters**. The terrain, bushes, grass, flowers, reeds, lily pads, pebbles and loot bags only receive shadows (the terrain hardly shades itself under a 45° sun). This halved the shadow draw calls (about 345 → 170 at the village) and cut the pass by 0.6–0.8 ms GPU.
- **Fill:** a strong `HemisphereLight` (sky `#CDE6F5`, ground `#7A9A4A`, intensity 1.9), so shadows are tinted, never black.
- **Fire light:** a warm point light at the fire pit (`#FF9A48`) that flickers.

---

## 15. Walkability and pathfinding (hero)

**Walk grid:** 256 × 256 cells of 1 unit. A cell is **blocked** if it is:
- on the map border
- water (height below 2.1; in Lhota's moat below its own level + 0.1, `waterLevelAt`), **except the ford zone** (riverbed above 1.4)
- on a slope **steeper than 35°** (`tan 35° ≈ 0.70`)
- in the rampart and ditch band, **except the two gate corridors**; Lhota's rampart band likewise, except its two wide gate passages
- occupied by house, court, outbuilding, well, fire pit or log-stack footprints, palisade posts, fences (except the gateways), tree trunks, rocks (oval sandstone tower footprints plus their chasms, grey boulders and outcrops), **big ford stones**, **reed tufts** or dummies

Water is tested with `heightAt`, which includes the finer shore cells, so the walkable edge follows the smoothed shoreline.

The bridge decks (wooden and stone) and Lhota's two moat bridges are always walkable (`groundY` stands on their decks).

**Hero A\*:**
- 8 directions, no corner cutting, octile heuristic, up to 150,000 iterations.
- The start and target snap to the nearest free cell.
- **String pulling** smooths the path, with a 0.32 side clearance.
- Measured: about 7–30 ms for a long cross-map route.

**Room for a riding animal** (`mountFree`, used by `findPath(…, clearance)` while mounted and by a riderless animal walking to the hitching post): a free cell counts for an animal of clearance *c* (`mounts.csv`, 1.2–1.5) when the gap across it is at least *c* wide: the runs of free cells through it along x and along z are both ≥ *c* (or the nearest blocked cell's edge is at least *c* / 2 away). A lone tree or a wall beside the way does not stop a horse, but a one-cell squeeze between two trees or rocks and the chasms of the sandstone town do. The gate corridors (with their approaches), the bridge, the ford and the footpaths always count as roomy. Computed lazily (any change to the blocked cells marks it stale). The string pulling keeps the centre line on room cells.

**Separate path-planning A\*:** the 16-direction, slope-aware planner from §6 is used **only at generation time** to lay out the paths.

---

## 16. Art style rules

- **Flat-shaded "toy diorama" low poly:** `MeshLambertMaterial` with `flatShading: true` and vertex colours. Almost everything shares **one material** (`matVC`). Characters use a flat-shaded Phong material whose specular strength is per vertex, so only polished metal glints (§11.8).
- **Separate materials:** the terrain (shore-zone shader), the water, the rock faces (shader on the baked rock tile), the reeds (sway shader, double-sided), the merged character meshes (one shared vertex-coloured material; the hit flash tints it per character), the clouds, smoke and foam, the flames, the dummies (cloned so they can flash), the loot bags (one shared set), the item-icon / preview renderer's own copies, and the debug-only grid overlay and path line.
- **Item icons are 3D renders, not images:** a second small WebGL renderer draws each item's model into an offscreen canvas at startup and keeps it as a PNG data URL (§21.6).
- **Smooth vertex colours** on the terrain, rock faces, sandstone towers and thatch. Small props use **one colour per face** with slight brightness variation.
- **No image files anywhere.** All detail comes from geometry, vertex colours, procedural shaders, the code-generated shoreline `DataTexture` and the textures baked from GLSL at startup (rock tile, shore noise).
- **Dynamic resolution** (`camera/resolution.js`): the canvas renders at the full pixel ratio. Only after frames average over the budget (`budgetMs` 16.7 ms × 1.08) for 1.5 s, and only when the GPU is the limit (a CPU-bound frame does not get faster with fewer pixels), it drops to **85%** of the pixel ratio. It goes back to full when the measured GPU time predicts full resolution fits in 80% of the budget for 4 s (only `pixelShare` 60% of the GPU time is assumed to scale with pixels, as measured with **H**); if it has to drop again within 10 s, the wait doubles (up to 60 s), so it does not flicker between the two. GPU time comes from its own timer query (from the profiler's while F3 is on); without the extension it retries full resolution after 15 s, doubling after each failed try up to 120 s. The F3 panel shows the current scale as `res N%`. A step is only **queued** by the decision at the end of a frame and applied in `renderBegin`, right before the next `renderer.render`, so the reallocated (cleared) canvas buffer is drawn before it is shown (§19.6). Steps are at least **2 s** apart (`cooldown`), and there are none in the first **5 s** after the game starts or a save is loaded (`startHold`; `hold()` from the save system), when shader compiles and uploads make frames slow for reasons the pixel count does not change.
- **Draw order:** static meshes (village, rocks) store their triangles front to back along the fixed view direction and instanced vegetation / posts top down (`sortDrawOrder`, about 25 ms at startup), so walls under roofs and the far sides of rocks are rejected by the depth test before shading. Same image; the village's GPU time at the start view 2.0 → 1.4 ms.
- **Scenery chunked:** all scenery is split into chunks so off-screen chunks are culled, including in the shadow pass.

---

## 17. Colour palette (from `CONFIG.colors`)

| Group | Colours |
|---|---|
| Grass and terrain | grass `#8DC63F`, grassShade `#6BAA2E`, meadow `#A8D65A`, dry `#B6C65C`, forestFloor `#5C7F35`, dirt `#8A7558`, path `#9C7A54`, mud `#7A5E40` |
| Shore zones | mudWet `#4F3E2E` (wet mud at the waterline), bank `#6E5640` (muddy bank), bankOlive `#6F6A3E` (soft bank ↔ green transition), damp `#5E8F35` (damp green) |
| Water and beds | water `#7FE3D0`, fordWater `#A6EDE0` (ford and reed shallows), gravel `#B3AEA2`, bedLight `#9A968A`, bedDark `#6C685F`, shelfBed `#7D6B52`, pebble `#A29B8C`, foam `#FFFFFF` |
| Reed bed | reed `#6F8F3A`, reedDry `#B5A65A`, cattail `#5A3E2A`, lily `#4F7D36`, lilyFlower `#F2EEE4` |
| Grey rock | greyA `#8E949B`, greyB `#6F757C`, greyC `#A9AEB3`, rkB `#7A8087`, rkWarm `#8A8278`, rkDark `#5F656B`, moss `#6E8B4E`, lichen `#B8B98A` (in the shader), rock `#9AA3B0` (well and fire stones) |
| Sandstone (rock town only) | ssA `#C8BFAE`, ssB `#B5AC9A`, ssMid `#9E9584`, ssJoint `#847B6C`, ssCrevice `#5A544A` |
| Trees | canopyLight `#7CC242`, canopyDark `#4E8F2A`, conifer `#3F7D3A`, pineBark `#B5653A`, pineBarkLow `#6B5A4A`, pineA `#3E6B3A`, pineB `#2F5530`, birchBark `#E6E2D6`, birchMark `#2E2C2A`, birchLeaf `#9BC24A` |
| Wood and buildings | wood `#6B4A2F`, woodLight `#8A6440`, daub `#E4D5B0`, thatch `#C9A65A`, thatchTop `#A88A4A`, thatchUnder `#7E6534`, palisade `#7A6A58` / `#5E5044` / `#8C7D6A`, shingle (towers) `#4A4540`, courtWood `#7A5A3C` / `#6B4A2F` / `#8C6A48`, courtShingle `#5A5048` / `#6B5F55` / `#4A4540`, banner `#9E2B25`, smoke `#D8D4CC` |
| Hero | tunic `#A8442E`, pants `#5A4A3A`, wraps `#CDB88E` (Ovinky), skin `#E8B58E`, hair `#6A4428`, boots `#3E2C1E`, metal `#BAC1C9`, shield `#8E5A32`, shieldPaint `#B8402A`, silhouette `#5A9AFF` |
| Armour and items | gambeson `#CDBB8C`, gambesonSeam `#A8956A`, leatherArmor `#7A5233`, leatherDark `#553823`, mail `#9DA4AC`, mailDark `#767D85`, coin `#E2B53E` (gold), coinEdge `#A8781E`, meat `#94502A`, meatCrust `#6A3417`, meatFat `#D9A272`, bone `#EDE3CC`, pouch `#A0703F`, pouchDark `#6E4A2C`, glint `#FFF6CF`, bread `#B9824A`, breadTop `#D9A464`, sack `#B59A6A`, sackTie `#6B4A2F`, splinter `#B08050`; shield thunk ring `#E8C898` (`combat.fx.thunkColor`) |
| Item materials (`CONFIG.materials`, §11.8) | matWood `#8B6A45` / matWoodDark `#6A4E31`, matBronze `#B08D57` / matBronzeDark `#86693D`, matIron `#6E7276` / matIronDark `#4E5256`, matSteel `#C9D1D9` / matSteelDark `#98A3AE`, woodDark `#5A3E28`; the steel-bossed shield's board steelShieldBoard `#4A3424` and paint steelShieldPaint `#2E4560` |
| Bandit | banditTunic `#6B6048`, banditPants `#4A4038`, banditHood `#4F5A3C`, banditHair `#3E2C1E`, leather `#7A5A3A` (also sword and dagger grips), enemySilhouette `#E0563A` |
| Sky and light | skyTop `#5BB4F0`, skyBottom `#CDE6F5`, cloud top `#E8EEF4`, cloud underside `#C9D3DD`, sun `#FFE4BC`, hemiGround `#7A9A4A`, fire `#FF7F24` / `#FFD45A` / `#FF9A48`, bird `#33404A` |
| Flowers | `#E8433A`, `#FFFFFF`, `#F5CF2E`, `#5C7CE8`, `#B266D6` |

**Leftovers:** `sandLight` / `sandMid` / `sandDark`, `lush` and `cloud`, and the config keys `terrain.wetBand`, `terrain.steepFaceDeg`, `counts.townTreeBoost` and `counts.looseBoulders`, are still in `CONFIG` from earlier iterations but are no longer used.

**New config groups:** `terrain.shore` (distance field, zones, refinement, wave calm), `layout.lake.reeds` (reed bed), the reworked `layout.rockTown` (towers, shapes, height bins, oval parameters) and `layout.rockFaces` (Voronoi blocks, warp, sparse features); `player` (max health, regeneration, starting equipment and pack, look), `save` (storage key, autosave period, message time, export file name), `debug` (overlay colours, opacity, path colour, panel refresh, half-resolution scale), `bake` (rock tile size, period and anisotropy; shore noise texels per unit), `resolution` (dynamic resolution budget, thresholds, 85% scale, timings), `combat` (swing animation, hit chance (base and full-hit skill), raise catch-up, skill effects, hit locations and armour, block animation, bare hands, twist, knockback, feedback colours and shake), `enemyTypes` (with skills, loadouts, loot and respawn time; since §28 `data/enemies.csv` and `loot.csv`), `spawners` and `spawning` (spawn points, respawn distance and screen margin), `settlements`, `death` (fade timings, wake-up health, message), `placeName`, `loot` (equipment drop chance, corpse / bag lifetime, sinking), `skills` (growth rates, dummy cap, message step, names), `inventory` (pack grid, carry capacity and speed factors, refusal limit, loot range, bag merge distance, icon size) and `audio` (volume); `animation` (gait parameters for walk and run, walk / run blend speeds, cross-fade times, chest twist, hit-stop times, foot IK step and iterations), `character` (the sexes with their labels, default names and hairstyles, hair colours, name length), `portrait` (pixel ratio and pixel cap, field of view, default yaw, creation spin, zoom speed, full-body and upper-body framing, shadow size, material colours, the studio lights and exposure), and `colors.linen`. Weapon stats moved from `CONFIG.weapons` into the item data (`items/items.js`); the old `hero` attack keys, the placeholder `enemy` group and the attack / defense numbers are gone.

---

## 18. Design decisions and their reasons

- **Characters as one skinned mesh with code-generated clips:** 2 draw calls per character instead of 14, real knees and elbows, and an AnimationMixer for cross-fades and layered upper / lower body clips. Clips are sampled from pose functions (the gait from foot trajectories through leg IK), so no animation data files are needed and stride length can be matched to speed exactly.
- **Orthographic true-isometric camera:** gives the diorama look and makes clicking in screen space predictable.
- **Chunked scenery:** a 32-unit grid keeps draw cost roughly independent of map size. Map positions as fractions of half the world size let the map scale.
- **Exact triangle height sampling:** objects never float or sink on the faceted terrain.
- **Paths planned with a slope-aware A\*,** instead of drawn polylines, so they follow the terrain naturally and climb in switchbacks.
- **Earthworks dug into the heightmap,** not built as separate meshes, so collision, colouring and walkability come from one source.
- **One sandstone forest; grey rock elsewhere:** keeps the Bohemian "rock town" special and readable.
- **Rock faces as separate fine patches, with zero displacement at their borders:** adds detail locally without raising resolution everywhere, and without seams.
- **Ford changed from stepping stones to wading:** wading is clearer to play. The stones stay as decoration and obstacles.
- **Hero silhouette instead of transparent occluders:** works with shared, instanced materials and costs little.
- **Cloud shadows in the shader** (sun-projected positions in a uniform array) instead of decals: they fall softly on all surfaces in one pass.
- **`PCFShadowMap`:** three r187 removed `PCFSoftShadowMap`.
- **Garden furrows:** shown by plant rows rather than ground stripes, because 1-unit terrain resolution can't draw 0.8-unit stripes in vertex colours.
- **Shore zones from a distance field, drawn per pixel:** zones keyed on vertex height zig-zagged along triangle edges and changed width with the bank slope. A blurred signed distance in a code-generated `DataTexture` gives smooth curves and one rule for every shore.
- **Finer mesh only near the water:** a 0.25-unit grid within 2.2 units of the shore makes the water edge a smooth curve without raising the resolution everywhere (about +85k triangles in total, culled per chunk).
- **Oval towers from a deck of shapes and heights:** dealing shapes and height bins from shuffled decks gives the requested shares exactly, and the neighbour rule prevents a uniform rhythm.
- **State as plain data, meshes as views of it:** entity records live inside `gameState` and meshes are synced from them each frame, so saving is just JSON and loading is just replacing the records. The world stays out of the save because it is fully determined by the seed.
- **Save only what changed:** world entities are compared with the record they were generated with; untouched ones are left out, so saves stay small and a world change in a later version does not fight stale records.
- **Dummy meshes stay in the world builder:** building them draws from the seeded `rand` stream, so moving that into the entity would shift every later random draw. The entity adopts the mesh instead.
- **Rock faces from warped Voronoi blocks instead of strata steps:** periodic strata read as stairs. Cellular blocks with their own offsets and tilts, plus rare features, read as assembled rock.
- **Items as data, separate from the code:** item stats live in the data tables (`data/*.csv`, §28) and their meshes in `items/models.js`, so weapons, armour, food and enemy gear are added by data alone; the save stores only `{ id, n }` instances.
- **Balance in spreadsheets:** every number a designer tunes is in `/data`, in files Excel opens (CSV with BOM, `;`, decimal comma); the code keeps only what belongs to the engine (geometry, colours, animation, effects). Validation names the file, row and column, so a typo never fails silently.
- **Icons rendered from the 3D models:** keeps the "everything generated in code" rule and guarantees an icon always matches the item seen in the world. The same small renderer then serves the hero preview, so only one extra WebGL context exists.
- **A separate high-detail portrait instead of a better world model:** the world shows tens of characters from far above, where low-poly reads best and stays cheap; the window shows one figure up close. Building both from the same equipment record and the item's `model` id keeps them in sync without shared geometry. Armour shells derived from the body's torso rings let one item definition fit both sexes.
- **Hero creation before the world, nothing saved meanwhile:** the first save then already holds the chosen hero, and an abandoned creation (reload) simply opens it again.
- **Gear holders on the character model:** each slot has a fixed holder on the body (head, torso, arms, legs, left forearm), and only changed slots are rebuilt, so equipping is cheap and the hero, the bandits and the preview share one builder.
- **Loot bags as dynamic entities:** they reuse the entity save path (rebuilt from their records on load) instead of a separate ground-items system.
- **Patterns baked into textures at startup, not image files:** the rock grain / cracks / lichen and the shore noise were the most expensive per-pixel work (rock faces 5.8 ms GPU in the rock town, shore 6.1 ms at the lake). Rendering the same GLSL once into render targets keeps the "everything generated in code" rule and the look, while edges that must stay crisp (zone thresholds) are still decided per pixel.
- **Only trees, buildings, rocks and characters cast shadows:** the terrain, bushes and small ground cover gave half of the shadow draw calls but hardly any visible shadow under a high sun and the soft PCF filter.
- **Merged character meshes:** one mesh per rigid body-part group keeps the joint animation (each group still hangs on its own pivot) and cuts a character from about 90 to 12 draw calls; a skinned mesh would need bone weights for the same result.
- **Triangles sorted along the fixed view direction:** with one camera direction for the whole game, a one-time sort gives front-to-back order inside each static mesh for free, cutting overdraw without changing any pixel.
- **Dynamic resolution only when over budget:** a fixed lower resolution would blur every frame; dropping to 85% only while the GPU cannot keep up keeps the full-resolution look whenever it fits.
- **Held swing with proximity-based recharge:** the old wind-up played after reaching the target, so a target stepping back during it turned the swing into a distance miss. Making the wind-up the recharge and deciding the hit at the strike's first frame removes distance misses; pausing the recharge beyond 2× reach stops a fighter from charging far away and arriving with a free hit every time, and never resetting it keeps kiting fair.
- **No miss text:** "whiff" labels cluttered fights; a faint trail is enough to read a swing, and only hits and blocks get strong feedback.

---

## 19. Game architecture: state, entities, save / load, debug

The foundation for gameplay features. It adds nothing to the world: the generated scene, walk grid, heights and paths are identical to before (checked with a fingerprint of every scene object, the grid, a height sample grid and A* routes).

### 19.1 Game state (`state/gameState.js`)
One central object, `gameState`, holds **all data that changes during play**, as plain JSON-serializable data. three.js objects never live in it.

| Key | Contents |
|---|---|
| `seed` | The world seed (`CONFIG.seed`). The world is regenerated from it and is never saved. |
| `time` | Game time in seconds. It advances only while the game is not paused (the menu pauses it). |
| `player` | The hero's record: `x, y, z, rot, health, maxHealth` (base 50 + active food bonuses, §26.2), `food` (active food effects `[{ id, left }]`, seconds of game time left), `equipment` (`{ head, chest, legs, weapon, shield }`, item instances or `null`), `sex` (`'male'` / `'female'`), `name`, `appearance` (`{ hairColor, hairStyle, beard }`), `mount` (the id of the ridden animal, or `null`), plus `type`, `dead`. |
| `inventory` | The pack: an array of `cols × rows` = 200 cells, each an item instance `{ id, n }` or `null` (§21). |
| `skills` | The hero's skill counters `n` (successful uses): `dagger`, `sword`, `axe`, `mace`, `blocking` (§22). |
| `quests` | Quest records by quest id: `{ state: 'active' \| 'readyToTurnIn' \| 'completed', progress: [count per objective] }`; a quest without a record is available (§27). |
| `entities` | Records of the other entities by id (dummies, bandits, loot bags, NPCs: only their conversation count; riding animals: `x, z, rot, tied` (slot at the hitching post or `null`), `walkTo` (the slot it is walking to), only once moved from the post). A defeated enemy keeps its record with `dead: true` and `diedAt` until its body despawns (§20.7). |
| `firePits` | Per settlement id (one fire pit each, §32): `{ item: { id, n } \| null, endsAt: game time \| null }`: what lies on the spit and when it is done (`null` = not cooking). |
| `spawners` | Per spawn point id: `{ slots: [{ enemy, respawnAt }] }`: the entity id of each member (alive or a body) and, for a dead one, the game time its respawn is due (§20.7). |
| `stats` | Counters: `dummyHits`, `kills`. |
| `map` | The explored part of the maps (§25.4): `{ cell, size, explored }`, `explored` a base64 bitset of `size × size` cells (one bit per cell, row by row from the world's −x −z corner; `''` = nothing explored). |

- **State and rendering are separate:** each entity's `state` *is* its record inside `gameState` (the player's is `gameState.player`, the others are `gameState.entities[id]`). Logic writes into the record, and every frame `syncMesh()` copies it onto the mesh (position, rotation, visibility).
- `replaceGameState(data)` swaps in new contents **in place** (every module keeps the same object), filling missing keys from the defaults; the pack is padded or cut to the grid size. The defaults are the starter set (`CONFIG.player.equipment`, `CONFIG.player.inventory`) and zero skills.

### 19.2 Entities (`entities/`)
- **`Entity`** (base): `id`, `type`, `state` (`x, y, z, rot, health, maxHealth, dead` + subclass fields), getters for `position`, `rotation`, `health`, `alive`, a `mesh` reference, and `update(dt, t)`, `syncMesh()`, `onHit(hit)`, `die()`, `serialize()` (a copy of the record), `deserialize(data)` (spawn record overlaid with the data; then `onStateLoaded()` resets transient fields). Flags: `hittable`, `radius`, `persistent`, `dynamic`. `spawn` is a copy of the record as generated with the world (`setSpawn()`), so a save can store only differences. Meshes carry `userData.entity`, and `entityOfObject()` maps a raycast hit back to its entity.
- **`EntityManager`**: `add`, `remove`, `get(id)`, `all()`, `count`, `byType(type)`, `newId(type)`, `near(x, z, r, { type, alive, exclude, filter })` (sorted by distance, the entity radius counts), `update(dt, t)` and `syncMeshes()` each frame, the `aiPaused` flag (set while the character window is open), and the save binding: `applyState(scene)` after a load and `serializeEntities()` for a save. Queries are linear scans, which is fine for tens of entities.
- **`Fighter`** (base of `Player` and `Enemy`): the character model dressed from `state.equipment` (`buildCharacterModel`, `setEquipmentModel`), getters `equipment`, `weaponId`, `weapon` (stats of the weapon in hand, or bare hands), `skill(key)`; `setVanish(k)` (sinks and fades the body) and `dispose()` (frees its geometries and materials when removed); `refreshEquipment()` after the equipment changed (swing timer weapon, meshes); the swing-timer state (`combat`, transient), `onHit` (health, hit flash, knockback, death), `onBlock` (shield raise), regeneration, separation, walk-grid-safe `tryMove`, and the per-frame `updateFighter` (swing timer, knockback, regen, flash, block timer, ground height, animation). See §20.6.
- **`Player`** (`type 'player'`, id `player`): the hero, a `Fighter` with team `hero`, starting with `CONFIG.player.equipment`. `skill(key)` reads `gameState.skills` (§22). Its `update` runs walking and wading (`hero/movement.js`, slowed by the load), then `updateFighter`. `target` / `setTarget(e)` hold the combat target; path, speed, swing timer and walk phase are transient and reset on load or teleport. `teleport(x, z)` moves it straight to a point (and the ridden animal with it). Riding (§30): `riding` (the ridden `Mount`), `startMount(m)` / `startDismount(x, z)`, `mounting` (a mount-up or step-down is playing), `damageReduction` (the animal's). At 0 health it dies and, 3.8 s later (`death.fadeDelay + fadeTime + holdTime`), `respawn()`s at the respawn point of the **settlement nearest the place of death** with **50%** health (`death.health`), keeping equipment and pack (§24). The equipment is saved (`equipment`).
- **`Dummy`** (`type 'dummy'`, ids `dummy-0` … `dummy-2` in config order): adopts the mesh that `sites/build/village.js` builds during generation (that builder draws from `rand`, so it stays in the boot order). Flash and wobble are transient; `hits` is saved. Indestructible.
- **`Enemy`** (`type 'enemy'`): a **dynamic** `Fighter` with team `enemies`, spawned by a spawn point (`spawners.js`), whose behaviour comes from its row in `data/enemies.csv` (`CONFIG.enemies`, via `enemyDef(kind, member)`: look, skills, gear, speeds, ranges, respawn time, loot table). `state.enemyType` is its **kind**; member `i` of a spawn point uses the `i`-th row of the kind (repeating; saved as `member`, older saves use the slot). `loseTarget()` drops the hero as target (used when the hero dies). A dead enemy records `diedAt` (game time); its body sinks and fades during the last `loot.sinkTime` (1.5 s) before `loot.corpseTime` (120 s) and is then removed. `skill(key)` returns the type's fixed value. State machine `idle / patrol / chase / attack / dead`, each state with optional `enter` / `exit` and `update` (§20.7). Movement follows an A* path re-planned every 0.4 s. While `aiPaused`, it stands still (no AI, no swing timer) and only breathes. Saved: `enemyType`, `ai`, `homeX`, `homeZ`, `wander`, `spawner`, `slot`, `diedAt`, `equipment`, plus the base fields.
- **`LootBag`** (`type 'loot'`, ids `loot-N`): a **dynamic** entity (§21.3): a small sack mesh and `state.items` (item instances). Not hittable. `dropIntoBag(scene, entities, x, z, items, { expiresAt })` adds items to a bag of the same kind (expiring or not) within 1.2 units or spawns a new one (stackables join a stack); `rollEnemyLoot(enemy)` rolls a dead enemy's drops. An emptied bag is removed. A bag with `expiresAt` (an enemy's drop) sinks during its last 1.5 s and is removed with its contents at that game time; bags the hero drops never expire.
- **`spawners.js`**: `createSpawners(ctx)` finds the spawn points of `CONFIG.spawners` (`data/spawners.json`, no `rand`); `sync()` spawns all members of a spawn point that has no state yet (new game, old save), `update()` runs the respawn timers (§20.7).
- **`NPC`** (`type 'npc'`, world entities from `CONFIG.npcs` (`data/npcs.json`), placed by `createNpcs` after the world is generated, no `rand`): a villager with the shared character model (no weapon, never in a fight stance), standing idle with the idle clips (breathing, weight shift, head look-around). **Not hittable**: it cannot be targeted, swung at or hurt. It turns toward the hero within `npc.faceRange` (5 units) and back to its own facing afterwards. Its cell is blocked on the walk grid. `interact(player)` counts the conversation (`talks`, the only saved field: place, facing, name and role always come from the config) and calls `onInteract(npc, player)` if set, otherwise returns `{ name, role, shop, dialogue }`. Role `merchant`: a floating coin pouch above its head (`look.pouch`: another colour for it) and a trade window (§26.3). `flag`: the name of a true / false key of `data/config.json`; the NPC is created only while it is true and is **never saved** (`persistent = false`), so turning it off leaves nothing in a save (the test merchant, §26.3).
- **`Mount`** (`type 'mount'`, ids `mount-<id>` from `data/mounts.csv`, world entities created by `createMounts` after the NPCs, each tied at its slot of the hitching post): a riding animal (§30). **Not hittable** and never damaged. Ridden, it copies the hero's place, facing and speed (`drive`); riderless it stands idle (grazing now and then), walks to a free slot of the post when sent there and is tied (a rope to the rail), and gently pushes the hero out of its body. Saved: `x, z, rot, tied, walkTo`.
- **`types.js`**: factories for `enemy` (`new Enemy(scene, id, record)`), `npc` and `loot`, so **dynamic** entities (spawned at runtime, not with the world) are recreated from their saved records.

### 19.3 Save / load (`state/save.js`, `state/session.js`)
- **Format (version 11):** `{ format: 'bohemian-diorama-save', version: 11, savedAt, state }`, where `state` is `gameState` (including the exploration mask `map`, synced from the bitset right before every save and export) with `entities` reduced to **changed world entities and all dynamic entities** (bandits and their bodies, loot bags), plus the spawn point state `spawners` (members and pending respawn timers). Untouched dummies are not stored. The world is never saved.
- **Reading a save** checks the format tag, then the version: newer than the game → rejected; older → upgraded step by step through `MIGRATIONS[v]`, or rejected if a step is missing. A different seed, a missing player position, malformed entities or a pack that is not an array are rejected too. A rejected save leaves the running game untouched and shows the reason.
- **Migrations:** 1 → 2 adds `player.weapon` (the axe), `stats.kills` (0), and gives old enemy records `enemyType: 'bandit'`. 2 → 3 (items): the hero gets the starter equipment with the weapon he carried (dagger → Sax, sword → Meč, axe → Sekera), the starter pack and zero skill counters; `player.weapon` and enemy `weapon` fields are dropped (enemies wear their loadout from the spawn record), and a saved `flee` AI state becomes `idle`. 3 → 4 (character creation): the hero gets `sex`, `name` and `appearance`, defaulting to the man with the old look (Radim, brown short hair, a beard). 4 → 5 (spawn points): the old world-entity bandit records and any `spawners` are dropped, so the spawn points start fresh and spawn their full groups on load. 5 → 6 (maps): `map` with nothing explored; the hero's surroundings are revealed at once after loading. 6 → 7 (food, money): max health becomes the base 50 and the current health is clamped to it; `player.food` is empty; every `coins` stack (Stříbrné mince) in the pack, the equipment and the loot bags becomes `zlatak` (Zlaťák) with the same count. 7 → 8 (quests): `quests` becomes `{}` (the old, never used quest flags are dropped), so every quest starts available. 8 → 9 (material tiers): renamed item ids (`RENAMED_ITEMS`: sax → bronze_sax, sword → bronze_sword, axe → bronze_axe, bearded_axe → bronze_bearded_axe, spangenhelm → iron_helm, mail_shirt → iron_mail) are rewritten in the equipment, the pack, loot bags and enemy equipment, and `skills.mace` (Palcáty) starts at 0. 9 → 10 (riding animals): `player.mount` is `null` (on foot); the animals take their spawn records (tied at the post). 10 → 11 (cooking): `firePits` is `{}` (every fire pit empty). The 2 → 3 step maps the old weapon kinds straight to the bronze ids. The left hand slot keeps its key `shield` (it may now hold a second dagger), so the format of the equipment did not change.
- **Applying a save:** `replaceGameState(state)`, then `entities.applyState()`: dynamic entities are removed and rebuilt from their records, `spawners.sync()` fills spawn points that have no state, the death screen resets, world entities take their record or go back to their spawn record, fighters re-dress from their equipment, the player is placed on the ground with a fresh transient state, the camera snaps to the hero, the skill-message baseline is reset, the exploration mask is read back (`loadExploration`) and the hero's surroundings revealed, and the windows re-render.
- **Storage:** `localStorage` key `bohemian-diorama.save`.
- **When:** **F5** saves; **autosave every 60 s** (real time, counted from the last save) and **whenever the page is hidden** (tab switch, minimise, reload, close). **F9** loads; on start, a stored save is **loaded automatically** (with none, the character creation opens first). Nothing is saved while the creation dialog is open. A message appears at the bottom of the screen for 2.2 s (errors for about 4 s): "Game saved", "Game saved (auto)", "Game loaded", "No saved game", "Could not load the save: …".
- **Menu (Esc):** Resume, Save game, Load game, **Export save** (downloads `bohemian-diorama-save-YYYYMMDD-HHMM.json`, pretty-printed), **Import save** (reads a `.json` file, applies it and stores it), **Data tables ↗** (`tables.html` in a new tab, §28.4), under **Debug** the **World benchmark ↗** (`tools/worldbench.html` in a new tab, §35), **New game** (asks again on the first click, then opens the character creation; **Začít hru** deletes the stored save and resets the state with the new hero: the hero back at the start with the starter set and zero skills, bandits respawned by their spawn points, loot bags gone; the world is not rebuilt). The game pauses while the menu is open; ambient animation (water, smoke, birds) keeps running.

### 19.4 Frame order
food effect timers (`updateFood`) → `updateInput` → `entities.update`, `spawners.update` and the place name (all skipped while paused, and `gameState.time` advances) → `entities.syncMeshes` → effects (straw, splinters, marker), sky, ford, village animation → camera and shadow follow → combat effects (`fx.update`: target ring, thunks, whooshes, numbers, health bar, then the camera shake offset) → render → character window (`charWin.update`: portrait render, stats, closing a loot panel that is out of reach) → creation dialog (`creation.update`: preview render while open) → death screen (frozen while paused) → walking to a clicked loot bag (opens it within reach) → walking to a right-clicked NPC (talks within reach) → trade window and dialogue window (close out of range) → health bar and food effects (`healthHud.update`) → exploration (`revealAround`, `syncExploration`) → minimap and full map → autosave timer → debug panel → HUD → the dynamic resolution decision (queued; applied right before the next render). The render event log marks the phases (`frameStart`, `beforeRender`, `afterRender`, `frameEnd`; §19.6). In debug mode the profiler wraps the frame (`frameStart` / `frameEnd`), each step above (`pBegin` / `pEnd`) and the render (`renderBegin` / `renderEnd`).

### 19.5 Debug mode (F3)
- A panel at the top right, below the minimap: the performance block (below), hero position and walk-grid cell, health, path length, and the entity count by type.
- When the data files have problems (§28.3), a second panel at the top centre lists them (errors red, warnings amber) with file, row and column.
- **Performance block** (`debug/profiler.js`, measures only, draws nothing): FPS and frame time (average, 95th percentile, max), CPU time of the whole frame, GPU time of the whole render, canvas size, the dynamic resolution scale (`res N%`), and `renderer.info` (draw calls, triangles, geometries, textures, shader programs). Below it a table per system, sorted by cost, in ms per frame averaged over 1 s:
  - **update:** CPU time of the system's per-frame code, measured as exclusive sections (`pBegin` / `pEnd`): `input` (input and picking raycasts), `entities` (AI, movement, animation, mesh sync), `pathfinding` (every `findPath`, also inside the AI), `combat` (swing timers and hit resolution in the fighters, effect particles, `fx.update`), `clouds` (clouds and birds, including the "never hide the hero" check), `water` (ford), `village` (vanes, smoke, banners, fire), `camera`, `ui` (character window, HUD, saves, panel).
  - **draw:** CPU time inside `renderer.render` charged to the system whose objects were being drawn (a hook on every drawable's `onBeforeRender` / `onBeforeShadow`); `scene prep` is culling and sorting before the first draw, `shadows` the whole shadow-map pass.
  - **GPU:** GPU time of the same spans, from `EXT_disjoint_timer_query_webgl2` queries switched whenever the system changes (n/a without the extension).
  - **calls:** draw calls per frame.
  - Systems come from `userData.sys`, set at build time by `tagSystem` in `main.js` (terrain, rocks: rock faces and boulders, village: village and bridge, water: lake, river and ford, vegetation: trees, ground cover and reeds, clouds: clouds and birds, combat: effects); entity meshes count as `entities`, the x-ray silhouettes as `occlusion` (the only occlusion work: there are no CPU occlusion checks), the grid overlay and path line as `debug`. Tagging changes nothing in the generation or the `rand` stream.
  - The hooks are installed only while debug mode is on (re-scanned every 0.5 s for new objects) and removed when it is turned off. Chrome rounds `performance.now()` to 0.1 ms without cross-origin isolation, so single draw times are noisy; the 1 s averages are reliable to about ±0.05 ms. The walk-grid overlay costs about 2.3 ms GPU and shows as `debug`.
- **Fire pit check:** turning debug mode on runs `firePitOcclusion` for every settlement's fire pit (§32); one the default camera cannot see (more than `CONFIG.firePit.occludedShare` of its rays blocked) gets a console warning and an on-screen message naming what hides it.
- **H** (debug mode): **half resolution** (`debug.halfResScale` × the pixel ratio) until pressed again or debug mode is turned off (dynamic resolution pauses meanwhile). If the frame gets much faster, the GPU's pixel work is the limit; if not, the CPU or vertex work is.
- **Walk-grid overlay:** one quad per walk-grid cell draped on the ground (never below the water surface), red `#E0463A` blocked, green `#5BD16A` free, opacity 0.32, built on first use (measured about 160 ms, 131k triangles) and hidden when debug mode is off.
- **Path line:** the hero's remaining A* waypoints in yellow `#FFE14D`, drawn on top.
- **Teleport:** Shift + right mouse moves the hero to the clicked ground point (the nearest free cell if it is blocked) and snaps the camera.
- **G:** one of every item (10 of each stackable) into the pack, for testing.
- **K: shield clearance check** (`debug/clearance.js`, `game.clearanceCheck()`): for the male and the female body, with every weapon (Sax, Meč, Sekera, Bradatice) and the round shield, it measures the distance from the right arm, hand and weapon to the shield. **World:** on a temporary off-scene model, the skinned vertices of the right arm and the weapon (tagged ranges of the baked geometry, `userData.ranges`) against the shield's bounding box in the left forearm's frame, in the guard, along the wind-up and the strike (25 samples each) and with the block raised at 9 points of its path (at 3 wind-up stages). **Portrait:** the right arm's meshes against the shield face's box in its own frame, at 8 times of the guard loop. **Portrait shield grip** (every sex × weapon × chest armour, none included, 8 times of the loop; a second console table), in the shield's frame: every left-arm vertex (hand, sleeves, armour) over the board must be behind its back face, every one in the opening inside the hole and the boss's hollow (none through the face or the boss); the **bounding box** of the hand's part in front of the board must lie wholly inside the hollow (no intersection); the knuckles' clearance to the inside of the boss must be within `debug.knuckleGap` (0.02–0.05); the fist's grip axis must lie on the handgrip's axis. The message says OK when nothing is inside, the smallest gap is ≥ `debug.minShieldGap` (0.1) and the grip passes. Measured: portrait 0.119–0.166 (grip: nothing through, the hand box inside the hollow, knuckles 0.027–0.032, the hole's wall ≥ 0.009, the forearm ≥ 0.06 behind the board, grip offset 0), world guard 0.18, wind-up 0.18, strike 0.16, block 0.16.
- **R:** reveal the whole map (§25.4).
- **Render events** (§19.6): the last `debug.logLines` (14) at the bottom of the panel; all of them in the console. **P** marks "FLASH SEEN" (also outside debug mode).

### 19.6 The white flash and the render event log
- **Symptom:** now and then the whole screen flashed white for one frame, mostly right after the game started in the village; not with the browser's dev tools docked (a smaller canvas), no console errors, no lost WebGL context.
- **Cause (found with the render event log and a magenta page background):** dynamic resolution (§16, `camera/resolution.js`). Its decision ran at the end of the frame, **after** `renderer.render`, and changed the pixel ratio there. `setPixelRatio` reallocates the canvas's drawing buffer, which clears it to transparent, and nothing was drawn into it again before the browser showed the frame: the page background behind the canvas showed for that one frame. The page background was the pale sky gradient (`#5BB4F0` → `#CDE6F5`), so it looked like a white flash. With the page magenta, a forced step on every frame turned the whole screen magenta; the same step made before the render showed the scene normally. It happened right after the start because the first frames are slow (shader compiles, the shadow map, uploads): the frames ran over budget for 1.5 s, the resolution stepped down (flash), and a few seconds later stepped back up (flash). A docked dev tools panel made the canvas small enough to stay within budget, so it never stepped.
- **Not the cause** (checked in the log): the item icons and the hero portrait use their own WebGL renderer and canvas (`items/icons.js`) and never touch the game's canvas; the startup texture bakes (`shaders/bake.js`) render into targets before the first frame and restore the previous target; the minimap and full map are 2D canvases; the settlement name is only a text overlay fading in and out; there are no quality presets.
- **Fixes:**
  - Dynamic resolution only queues a new pixel ratio; `renderBegin` applies it right before the render in the same frame, so the cleared buffer is redrawn before it is shown (verified: a step on every frame shows no blank frame). The canvas element keeps its CSS size; only its drawing buffer changes. At least 2 s between steps, none in the first 5 s after the start or a load.
  - **Shader warm-up:** after the world is built and before the loop starts, behind the loading screen ("Preparing the shaders…"), `renderer.compileAsync(scene, camera)` compiles every material in the scene (hidden ones too) and one frame is rendered (the shadow-map depth programs and the shadow map). The first frame of play now compiles 1 program instead of 21.
  - The sky gradient is drawn by the renderer (`scene.background`), the page background and the renderer's clear colour are a **dark neutral** `#1D1F1C`: even if a blank frame ever happened, it would be dark, not bright.
- **Render event log** (`debug/eventLog.js`): recording from the page load, every event printed to the console as `[render] <s since load> · frame <n> · <kind>: <message>` and the last ones listed in the F3 panel; repeats within one frame are counted (×N). Events:
  - `main` / `portrait`: `setSize` / `setPixelRatio` with the old and new drawing-buffer size and the frame phase (`boot`, `update`, `render`, `after`, `event`); a resize of the game canvas in the `after` phase is flagged **"BLANK FRAME"** (a warning); `setRenderTarget` and `compile` / `compileAsync` outside a frame's render; any change of the canvas `width` / `height` attributes (a MutationObserver, whoever made it); the portrait renderer's first render and every resumption after a pause.
  - `resolution`: each dynamic resolution step. `icons`: the icon pass at startup.
  - `programs`: new shader programs (`renderer.info.programs` growing), by type ("lambert ×12, depth ×3"). `shadow`: a shadow map allocated or replaced.
  - `overlay`: the loading screen removed; creation, menu, death fade, full map and the windows shown / hidden; the death fade and the settlement name fading in and gone.
  - `mark`: **P** writes "FLASH SEEN" (any time, also outside debug mode), to line up a seen flash with the events around it.
  - `hitch`: a frame longer than `CONFIG.debug.hitchMs` (§19.7).

### 19.7 Hitches (frames over 50 ms)
- **Hitch recorder** (`debug/hitches.js`, always on from the start, reads only timestamps): a frame whose interval (rAF timestamp to rAF timestamp) exceeds `CONFIG.debug.hitchMs` (50) is written to the render event log as a warning, e.g. `hitch: 96 ms frame (loop 95.5, render 3.5, outside 0) – in the frame: update / UI`. **loop** is the CPU time of the frame callback before the gap, **render** its `renderer.render` part, **outside** the rest of the interval (GPU / compositor waiting, garbage collection, an event handler, another tab). The verdict: *in the frame: render* / *in the frame: update / UI* (the loop took more than 60 % of the interval) or *outside the frame*. In Chrome a long animation frame entry (LoAF) adds the three longest scripts that ran in it. Skipped: hidden tabs and gaps over `hitchMaxMs` (2 s: a pause, not a hitch). The F3 panel shows the count in the last minute; `game.hitches.list()` gives the last `hitchKeep` (100).
- **Findings (step 0 of ARCHITECTURE-WORLD.md, 2026-12-21, 1× world):** CPU work per frame was measured with a harness that drives the game loop without vsync: 113 s of walking a route through Radim, the ford and the fields and of 12 provoked enemies chasing gave **no frame over 30 ms** (median 4.8 ms, p99 13 ms, max 20 ms); teleports to the four corners max 15 ms; death and respawn max 12 ms. One 46 ms render frame was seen once right after a load and did not repeat. So the 16–18 frames over 50 ms per minute that the world-size benchmark (§35) measured in a visible window happen **outside the game's frame code** (the GPU on the integrated graphics, the compositor, garbage collection, or the benchmark's own scripted pack placement), and need a run in a visible window with the recorder to be explained. No code change was justified yet.

### 19.8 Regression check (`debug/regress.js`, `?regress`)
- **What for:** proving that a refactor leaves the world as it was (ARCHITECTURE-WORLD.md §10: every migration step ends "same world,
  same look" on the 256 test world).
- **Run:** open the game through the dev server with `?regress=<label>`, e.g. `http://localhost:3000/?regress=before`, then after the
  change `?regress=after&against=before`. Before the first frame of play (time 0, nothing animated yet) it records:
  - **data**: a hash of every world array (`TH`, `FH`, `shoreCell`, `TPM`, `TRD`, `TRS`, `TFM`, `SDF`, `SREED`, `VCOL`, `RW`, `WV`,
    `TCUT`, `rockCell`), the walk grid (`blocked`, `occupied`, `mountFree` for clearances 1, 1.5 and 2), the ford stones, the map
    image's pixels, every entity's id and position, and the next number of the world's `rand` stream (the same count of draws);
  - **scene**: per drawable object, a hash of its geometry attributes and index, instance matrices and colours, world matrix,
    material and flags;
  - **programs**: a hash of the source of every compiled shader;
  - **chunks** (since step 4): per 32-unit chunk a hash of the heights, colours, path and forest masks and the walk grid, so a report
    lists which chunks a change touched;
  - **views**: 12 screenshots at 1280 × 720 (Radim, the ford, the bridge, Lhota, its moat, the reeds, the rock town, the lake, and the
    four quarters at the minimum zoom; the sites' views from the layer set's sites, the moat view at the step-3 spot).
- **Deterministic runs:** `debug/regressSeed.js`, imported first by `main.js`, seeds `Math.random` (AI, animation phases, three.js ids)
  and switches the game to its own save slot (`<storageKey>.regress`, emptied first), so every run starts as a new game and the
  player's save is never touched. Two runs of the same code then agree in every hash; the screenshots differ only by ±1 of a colour
  channel on a few hundred water pixels (GPU noise).
- **Result:** `tools/results/regress_<label>.json` and `regress_<label>_<view>.png`; with `against`,
  `regress_<label>_vs_<against>.json` lists every differing hash and, per view, the differing pixels and the largest channel
  difference. `identical` = bit for bit; `ok` = every hash equal and every view within ±1. The report is also printed to the console
  (`[regress] …`) and kept in `window.regressResult`; the game then starts as usual.
- **Close-ups for before/after pictures:** `&shots=<site>:dx,dz,zoom;…` (offsets from a site of the layer set) adds
  `regress_<label>_shot<i>.png` at those targets; they are not hashed or compared, so the report does not change.
- **Step 3** changed the world on purpose; its comparison with step 2 is in §3.1.
- **Step 4** (2026-12-21, `?regress=step4&against=step3`) changed the sites on purpose. Shaders identical; every data hash and view
  differs. Of the 66 049 height vertices 37 315 are identical, 28 232 changed inside the two sites' footprints (Lhota's hill within 105
  of its centre, Radim within its reach of 67 with the fields) and 502 along the roads that now leave from the generated gates;
  **none elsewhere**. Trees and rocks moved only in the 64-unit placement chunks those touch (the rock-town view: Radim's chunk);
  the reeds view differs by 539 pixels, the ford's stones by their new stream. Before/after of Radim, Lhota and the moat:
  `tools/results/step4_before_after_*.png`.
- **Storage pits redrawn** (2026-12-21, `?regress=pits_after&against=pits_before`): shaders, every data hash (the world arrays, the
  walk grid, the entities, `rand`) and every chunk identical; 17 scene objects (the static meshes that hold the pits) and 4 views
  differ (Lhota 46 020 pixels, its moat 4 276, the south-west and south-east quarters 3 091 and 18 783), the other 8 views
  identical. `tools/results/pits_before_after_*.png`, `pits_closeup.png`.
- **Robust prefabs** (2026-12-21, `?regress=robust&against=pits_after`, the code of the last commit): shaders identical; Lhota's plan
  is the same (ring, court, market, the 21 houses and workshops at the same places) plus a 4th stall that now fits beside the fire
  pit; Radim's ring grows ×1.08 (mean radius 30.7 → 33.1) for all 14 houses. All six of Radim's roads start at its gates, which now
  stand further out, so the roads are routed again: heights, path masks, forest and the walk grid differ in the chunks along them
  (the rock-town and ford views by their trees and road edges), the ford's stones and the entities (Radim's NPCs and animals)
  with them; the reeds view is identical.
- **Sites on slopes** (2026-12-21, `?regress=slopes&against=slopes_head`, the code of the last commit served from a `git archive`
  on another port): shaders identical. Radim (3.0°) and Lhota (4.1°) stay on one terrace each, with every house at the same place;
  their ground differs a little because the pads are new: levels read before any pad, the inverse-distance mix where banks meet,
  banks widened for deeper cuts, the court read as one level. Gate towers' footings are deeper. In Lhota the well moved off the gate
  street (it was retried there), and the market stalls shifted around it. Heights changed in 17 of the 64 chunks (all at the two
  sites), the vertex colours, the walk grid, the map image and the entities with them; 96 scene objects; views: Radim 68 589 pixels,
  Lhota 31 947, its moat 1 596, the bridge 1 187, the four quarters 4 365–16 610. The ford, reeds, rock-town and lake views are
  identical. `tools/results/cmp_slopes_<view>.png` (before | after), `diff_slopes_<view>.png`; the debug page before | after of
  a large village on the 14° slope, seed 10: `tools/results/slopes_before_v10_large_steep.jpg`, `slopes_after_v10_large_steep.jpg`.
- **Water sites kept off their banks** (2026-12-21, `?regress=water&against=slopes`, the code of the last commit): **identical**,
  bit for bit (every hash, every chunk, the 12 views): Radim's and Lhota's rings are not limited by a lake, and neither is open.
- **Settlement looks** (2026-12-21, `?regress=looks&against=water`, the code of the last commit): **identical**, bit for bit (every
  hash, every chunk, the 12 views): no site of the test world has a style, a building set or landmarks.
- **Comparing with older code:** run the old commit from a git worktree with the check copied in (the same 3 lines in `main.js`) on
  another port, and copy its `regress_<label>*` files into `tools/results/`.

---

## 20. Combat: swing timer in motion

Inspired by the swing timer of classic isometric online RPGs: **fighting never stops the hero**. Each weapon's timer recharges also while walking, but with a target only while it is within 2× reach. A full timer is a **held swing**: it stays ready at any distance (the weapon is shown raised only within 2× reach), and the moment the target is within reach the strike happens instantly. The player can run in, strike on arrival and run away again ("hit and run"). Code: `combat/swing.js` (rules, shared by the hero and the enemies), `combat/defense.js` (block, hit location, armour), `combat/skills.js` (§22), `combat/fx.js` (feedback), `entities/Fighter.js` (health, knockback, flash, death), `hero/model.js` (animation). All numbers come from the item data, `CONFIG.combat` and `CONFIG.enemyTypes`, so new weapons and enemy types need no code.

### 20.1 Weapons (items, `data/weapons.csv`)
**Material tiers** (`material`, `tier`: wood 0, bronze 2, iron 3, steel 4; cloth 0 and leather 1 are armour only). Every weapon
type exists in bronze, iron and steel; a higher tier deals more damage, pierces more armour and weighs less, the timing stays.
The bronze tier (iron / steel: damage about × 1.25 / × 1.5, armorPen +5 / +10 points, lighter):

| Weapon | Class | Hands | Swing | Reach | Damage | Weight | Held move | Hold limit | Recovery | Průraz | Through block | Parry |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Dřevěný kyj (wood, tier 0) | mace | 1 | 1.6 s | 1.6 | 3–6 | 1.5 kg | × 1 | — | 0.25 s | 10% | 10% | — |
| Bronzový sax | dagger | 1, dual | 1.2 s | 1.4 | 4–7 | 0.9 kg | × 1 | — | 0.1 s | — | — | — |
| Bronzový meč | sword | 1 | 1.8 s | 2.0 | 7–11 | 1.7 kg | × 1 | — | 0.2 s | — | — | +8% |
| Bronzová sekera | axe | 1 | 2.6 s | 1.6 | 9–14 | 2 kg | × 0.85 | 2.0 s | 0.45 s | 30% | 35% | — |
| Bronzová bradatice | axe | 1 | 3.0 s | 1.7 | 12–18 | 2.8 kg | × 0.8 | 1.5 s | 0.6 s | 40% | 50% | — |
| Bronzový palcát | mace | 1 | 2.2 s | 1.5 | 8–13 | 2.4 kg | × 0.9 | 2.5 s | 0.35 s | 55% | 25% | — |
| Bronzový obouruční meč | sword | 2 | 2.6 s | 2.4 | 13–19 | 3.3 kg | × 0.9 | — | 0.4 s | 10% | 30% | +12% |
| Bronzová obouruční sekera | axe | 2 | 3.4 s | 2.0 | 17–26 | 3.9 kg | × 0.75 | 1.5 s | 0.75 s | 45% | 60% | — |
| Bronzové válečné kladivo | mace | 2 | 3.4 s | 1.9 | 16–24 | 4.4 kg | × 0.75 | 1.5 s | 0.75 s | 70% | 50% | — |
| (bare hands) | — | — | 1.0 s | 1.1 | 1–3 | — | × 1 | — | — | — | — | — |

**Niches:** every weapon has about the same damage per second on paper; heavy weapons pay for their burst (held-move slowdown,
hold limit, recovery), and each weapon type has a niche (measured in §29):
- **Meč**: a long reach, a parry (+8% block, also without a shield), a short recovery: hit-and-run and two bandits.
- **Sekera, Bradatice**: armour piercing and damage through a block (blockedDamage), for armoured, shield-carrying enemies.
- **Palcát**: the most armour piercing of the one-handed weapons (55–65%), less through a block than the axes.
- **Sax**: the fastest swing, almost no recovery, the shortest reach; two of them can be wielded at once (§20.10).
- **Two-handed** (§20.10): the most damage per hit and reach for their class, no shield: the greatsword parries (+12%),
  the greataxe goes through blocks, the warhammer pierces armour (70–80%).
- **Dřevěný kyj**: the starting weapon, weak (3–6), a little piercing.

The wind-up is no longer a weapon stat: it is the whole recharge (§20.2). Weapons have no accuracy stat: the hit chance depends only on the skill (§20.2).

- **New columns** (data/weapons.csv, defaults = the old behaviour): `heldMoveMult` (movement × this while a charged swing is
  held in the fight stance), `holdLimit` (s a charged swing can be held, 0 = unlimited), `recovery` (s after each strike),
  `armorPen` (share of the target's AR ignored), `blockedDamage` (share of the damage that goes through a block), `parryBonus`
  (block chance added while wielding it, also without a shield). Rules in data/config.json `combat`: `holdDropCharge` 0.6,
  `recoverySlow` 0.7, `maxBlock` 0.9.
- **Reach** is measured from the attacker's centre to the target's **edge** (its body radius: hero 0.35, bandit 0.4, dummy 0.45).
- **New columns** of the material tiers: `material`, `tier`, `hands` (1 / 2), `dualWield` (1 = it may go into the left hand); the class `mace` (skill Palcáty, §22). A two-handed weapon uses the skill of its class.
- `model` picks the mesh (`dagger`, `sword`, `axe`, `beardedAxe`, `club`, `mace`, `greatsword`, `greataxe`, `warhammer`). The weapon in hand is `equipment.weapon`; with none the fighter fights with bare hands (`combat.unarmed`, no skill). Changing the weapon keeps the current recharge, capped at the new swing time (the dual cycle with two daggers). **Keys 1 / 2 / 3 / 4** equip the first dagger / sword / axe / mace-class weapon from the pack.

### 20.2 The swing
1. **Timer (recharge):** a swing that happened (a hit, a miss by the hit roll, a block, or a free swing) sets the cooldown to the swing time. It counts down every frame, also while walking. **With a target, it recharges only while the target is within `combat.rechargeRange` (2) × the weapon's reach** (same edge distance as the reach); farther away it **pauses** where it is and continues when the fighter comes close again. With no target it recharges normally. Moving away, losing reach or switching targets never resets or restarts it.
2. **Wind-up = recharge:** while the timer recharges, the fighter gradually raises the weapon (upper body only, the legs keep running), eased over the recharge progress. When the timer is full the weapon is held raised: the **held swing**. It stays ready at any distance. **The raise is shown only within the recharge range** (2× reach, or with no target): farther away the weapon stays lowered in the guard (§11.2) even when charged. Coming into range, the visible raise catches up smoothly with the charge (`combat.raiseSharpness` 9), so a fully charged weapon rises quickly and strikes on contact. Hero and enemies alike. The raised weapon is the only cue of the timer; there is no ring or bar.
3. **Strike:** with a held swing ready, the first frame the target is within reach the strike happens **instantly**. The hit is decided at that moment (steps 4–6), the timer resets, and then the short strike animation (`strikeTime` 0.17 s) and follow-through (0.3 s) play. Leaving reach during the animation changes nothing. **A miss comes only from the hit roll, never from distance.**
4. **Hit roll:** the **hit chance** = 90% (`combat.baseHit`) at skill 0 for **every weapon class**, rising linearly with that class's skill to **100% at skill 50** (`combat.fullHitSkill`) and staying 100% above: min(1, 0.9 + 0.1 × skill / 50). Bare hands use skill 0 (90%). The target has no defense modifier: **block and armour are the only defences** (steps 5–6). Enemies use the same formula with their own skills (bandit 20 → 94%).
5. **Block:** if the hit roll succeeded, the target rolls its block chance (shield and/or the parry of its weapon, §20.9). A blocked hit deals **blockedDamage × (1 − the shield's breakResist) × the damage** (0 for most weapons; a parry without a shield has no breakResist): the target raises its shield and a wooden thunk and splinters show. When some damage goes through (the axes), it is rolled as in step 6 from the reduced raw damage, with half the knockback, and the block shows as a crack (§20.5).
6. **Hit:** damage is rolled in the weapon's range × the enemy type's `damageScale` (bandits 0.6) × the **skill multiplier** 1 + skill / 200 (up to +50%). A **hit location** is rolled (chest 50%, legs 30%, head 20%); head hits × 1.25; then the armour of **that location only**, less the weapon's `armorPen` share (AR × (1 − armorPen)), reduces it by AR / (AR + 10), rounded, at least 1 (§21.2). `target.onHit({ source, damage, dirX, dirZ, weapon, knockback, location, blocked })` goes through the entity system (health, flash, knockback, death). A landed hit by the hero trains the hero's weapon skill (§22).

- **Free swing:** a left click on the ground with no target uses the same timer: if a swing is ready, it strikes toward the cursor at once (also while walking) and hits every living hittable entity of another team in reach and within ±1.15 rad of that direction (the dummies included); with nobody there it is a swing at the air (`miss` reason `air`), which still resets the timer. If no swing is ready the click is **ignored**.
- **Fight stance:** while the fighter has a target or swung within the last `combat.stanceTime` (3 s), it takes the **guard** (§11.2, blended in smoothly) and the weapon rises with the recharge (within range, step 2); otherwise (walking around in peace) the arms hang relaxed and the weapon stays lowered even when ready, and a free swing from a lowered weapon snaps up into the strike.
- **Movement while fighting** (`moveFactor`, the strongest slowdown counts): during the strike × 0.85 (`combat.moveSlow`); during the weapon's **recovery** after a strike × 0.7 (`combat.recoverySlow`); while a **charged swing is held** in the fight stance × the weapon's `heldMoveMult` (axes 0.85 / 0.8). Movement never stops. Standing still with a target, the hero turns to face it.
- **Recovery:** for `recovery` s after each strike the fighter is slowed (above) and **cannot block** (block chance 0, the shield and the parry alike).
- **Hold limit:** a charged swing held in the fight stance (ready, with a target or a recent swing) for the weapon's `holdLimit` s is **lowered**: the charge drops to `combat.holdDropCharge` (60%) and the rest recharges by the normal rules (so only within the recharge range), the `lower` event fires and the lowering animation plays (§20.4). Out of the stance the held time resets. 0 = no limit (Sax, Meč).
- **Hit, block, location, damage and AI randomness** use `Math.random`, never the seeded world stream.

### 20.3 Targeting and controls
- **Left click on a fighter or a dummy** selects it as the target (another click switches). Picking uses the mesh under the cursor, or else the nearest fighter whose chest is within 30 px of the cursor, since characters are thin in the isometric view. A **loot bag** under the cursor or within 22 px of it is picked first (§21.3).
- **Left click on the ground** clears the target; with no target it makes a free swing.
- **Esc** closes the character window, else clears the target; with no target it opens the menu.
- **Right mouse:** walking only, unchanged.
- A target that dies or is removed is dropped automatically.

### 20.4 Upper / lower body split (`hero/animator.js`)
- The **legs** layer keeps the walk / run cycle from the actual movement speed (or the idle / fight stance when standing).
- The **torso** turns toward the aim (the swing in progress, else the selected target) by up to ±1.5 rad relative to the walking direction, smoothed (sharpness 10): half in the spine, half in the chest, on top of the torso clips.
- The **arm** layers blend into the **guard** in a fight stance; the right arm plays the **wind-up** (scrubbed by the raise, which follows the recharge within range and is held when ready) and the **strike** clip (its own clock, restarted with every swing, so the hit-stop can hold it) with the chest twist (§11.2).
- **Shield raise** on the left arm after a block, **hit reaction** on the upper body: additive clips (§11.2).
- **Death:** all four layers cross-fade fast into the death clip.
- **Heavy weapons** (`CONFIG.animation.strain`, `lower`, `recovery`; procedural, after the mixer, so `armR` is among the bones restored every frame):
  - **Strain:** over the last 45% of a weapon's hold limit the raised weapon arm trembles (up to 0.055 rad, ~41 rad/s) and the chest arches back a little.
  - **Lowering:** at the limit the raise dips to 40% of the kept charge and comes back up slowly (0.7 s), while the chest bows forward (0.2 rad).
  - **Follow-through:** during the recovery the upper body follows the chop forward (up to 0.3 rad for a recovery of 0.6 s or more, less for shorter ones), and the arm's settle after the strike is slowed to fill the recovery (followTime / recovery).

### 20.5 Feedback (`combat/fx.js`, visual only)
- **Target ring:** a red-orange ring (`#E8533A`) under the selected target, sized to its body and gently pulsing. A small **health bar** floats just above its head (46 × 3.6 px, `.fxbar`; the anchor of §33: the head bone + a per-type lift), with the target's name just above the bar.
- **No swing-timer indicator:** there is no ring or bar under the hero or the enemies; the raised weapon (§20.2) is the only cue.
- **Weapon trail:** a faint white slash band in front of the attacker at every strike (`combat.fx.missTrail` 0.3 opacity). **A missed swing shows no text at all**: only the normal swing animation and this trail.
- **Damage numbers:** DOM labels that pop (quick overshoot), rise 1.1 units and fade over 0.9 s: cream for damage dealt, red for damage taken. Hits only.
- **Shield thunk** on a block: a small wooden-coloured ring (`#E8C898`) pops at the shield, facing the camera (0.24 s), 10 small **splinters** (`#B08050`) fly off it, a synthesized wooden **thunk** sound plays (`audio/sfx.js`: a falling triangle tone plus a low-passed noise burst, quieter when the hero is not involved; it starts after the first click, as browsers require; `CONFIG.audio.volume` 0 mutes it), and a light camera shake when the hero is involved.
- **Through a block** (an axe's blockedDamage): the ring at the shield is **orange** (`combat.fx.throughColor`) and 1.5× larger, twice the splinters fly, a heavy **crack** sound plays (`playCrunch`: a sharp high-passed noise crack, a low noise thud and a deep falling tone), the camera shakes more (+0.22, `throughShake`), and the damage number is **orange and larger** (`.fxnum.thru`).
- **Parry** (blocked without a shield): a pale steel ring at chest height, no splinters, and a short metallic **clang** (`playClang`).
- **Armour pierced** (a hit whose armorPen lowered worn armour): the number is **steel blue with a ◆** (`.fxnum.pen`; red when the hero is hit) and a short rattle-and-thud sound plays (`playPierce`).
- **Hit flash** (0.18 s warm emissive on the whole body) and **knockback** (the weapon's knockback distance over 0.15 s, only onto walkable cells, sliding along walls).
- **Screen shake** for heavy weapons when the hero deals or takes the hit: trauma (+ the weapon's `shake`) → offset = trauma² × 0.45 units along the camera's screen axes, summed sines at unrelated rates, decaying 1.6 per second. Only the camera moves, never bodies, so aim and collision are untouched. `combat.fx.shakeStrength` 0 turns it off.
- Enemies have a red x-ray silhouette (`#E0563A`) so they stay visible behind trees; it is hidden on the dead.

### 20.6 Fighters (`entities/Fighter.js`)
The hero and the enemies share one base: character model dressed from the equipment, swing timer, `onHit` (health, flash, knockback, death, the hit reaction and the hit-stop on both fighters), `onBlock` (shield raise, a shorter hit-stop), **regeneration** after a delay without damage or blocks (hero 1.5/s after 5 s; bandits 2/s after 6 s, and only while idle or patrolling), and **separation** (living fighters keep 0.75 apart, moving only onto walkable cells). The dead stay as bodies; they are no longer hittable or targetable. Enemy bodies despawn after 2 minutes (§20.7).
- **Hero death:** the hero tips over, the screen fades to black with "Padl jsi…", and the hero wakes up at the nearest settlement with 50% health, keeping equipment and pack (§24). Every enemy targeting the hero drops the hero as target and goes back to patrolling.

### 20.7 Enemies (`entities/Enemy.js`, `data/enemies.csv`)
Enemies follow exactly the same swing rules (own weapon, recharge only within 2× reach of their target, the guard stance, raised wind-up shown only within 2× reach, held swing, instant strike in reach, the same hit chance formula), the same armour and block rules, and strike in motion. **They never flee:** they fight until they die or lose the target by distance. Behaviour (`behavior`): **aggressive** (chases the hero within `aggroRange`), **defensive** (never starts a fight; fights back when hit until the hero is farther than `loseRange`), **pack** (aggressive, and when one starts a chase every living member of its spawn point is provoked too). Every enemy is provoked by a hit (it chases until beyond loseRange). Animals (§31) use the same machine. State machine:

| State | Behaviour | Leaves to |
|---|---|---|
| `idle` | Waits 2–5 s. | `chase` if the hero is within sight; else `patrol`. |
| `patrol` | Walks to a random free point within its spawn point's `wander` radius (6) of home (also the way home after a fight). | `chase` (as above); `idle` on arrival. |
| `chase` | Runs at the hero (A* re-planned every 0.4 s); the held swing fires as soon as the hero is in reach. | `attack` when in reach; `patrol` when the hero is beyond `loseRange` or dead. |
| `attack` | Stays in reach: steps in (walk speed × 1.4) when the gap exceeds 75% of its reach, otherwise faces the hero. | `chase` when the gap exceeds reach + 1.2; `patrol` if the hero dies. |
| `dead` | Lies still; the body sinks and is removed 120 s after death. | — |

- **Armored test enemy** (kind `armored`, row `armored_bandit` Obrněný bandita): the bandit's stats with Bronzový meč, Železný špangenhelm, Železná kroužková košile, Kožené chrániče and Dřevěný štít (AR 6 / 13 / 4, block 23% with the sword's parry). No spawn point uses the kind: it is the armoured opponent of the combat simulation (§29) and of the tables viewer's "vs armored" columns.
- **Bandit** (kind `bandit`, the test kind; every row of `enemies.csv` has the same stats): health 45, damage × 0.6, fixed skills dagger 20 / sword 20 / axe 20 / blocking 20 (hit chance 94%), walk 2.2, run **4.4** (the hero walks 5.5, so the hero can always disengage), sight 9, lose 16, **respawn time 60 s**. Hood and cape (unless a head piece is worn), brown tunic.
- **Variants** (one row each in `enemies.csv`; member i of a spawn point uses the i-th row of its kind, `i % 4`): `bandit_axe` Bronzová sekera, Prošívanice, Ovinky · `bandit_sax` Bronzový sax, Kožená čepice, Kožená zbroj, Ovinky · `bandit_sword` Bronzový meč, Kožená čepice, Prošívanice, Kožené chrániče, Dřevěný štít (block chance 15%) · `bandit_bearded` Bronzová bradatice, Bronzová přilba, Bronzová šupinová zbroj, Ovinky. An enemy row with a two-handed weapon and a shield is an error (the shield is dropped). Enemies wield a single weapon (no second dagger).
- **Loot:** on death **each worn armour piece, shield and weapon has only a 10% chance** (`loot.equipmentChance`) to go into the bag, otherwise it is destroyed; plus its loot table `bandit` (`data/loot.csv`): 2–15 zlaťáků always and Chléb with 35% chance (§21.3).
- **Spawn points** (`data/spawners.json`, `entities/spawners.js`): each entry is plain data `{ id, type (enemy kind), count, site, at, search, spread, wander, habitat? }` (`at`: units from the centre of the site `site`, §8; at a work camp `anchor` can stand in its place, and `search` be left out, §8.0.9). The point is the free cell within `search` of `at` that best fits `habitat`: `edge` (default: forest density closest to 0.45), `meadow` (no forest within 5 units, flat, lowland), `forest` (density near 0.75), `deepForest` (forest all round within 6 units), `upland` (on the ridge), `rocks` (inside the sandstone rock town), `ravine` (a dark, damp hollow: forest all round within 6 units, lower than the ground 8 units round it, near water scores a little better, and no path within 8 units); water cells are skipped. **Aggressive and pack animals** never get a point closer than `spawning.safeDistance` (30) + their wander radius to a settlement's edge (a console warning if the whole search square is too close). The wildlife spawn points are listed in §31.4. `bandit-camp` places **4 bandits** near the village-relative point (28, −26): the free cell within 8 units whose forest density is closest to 0.45 (a forest edge) becomes the spawn point, and the members' places lie on a golden-angle spiral around it (2.2 units). Measured camp: about (48, −54), east of the village beyond the ring. This uses no `rand`, so the world is unchanged. Enemies are dynamic entities with ids `<spawner>-N` (e.g. `bandit-camp-5`); a respawned member gets a new id.
- **Respawn:** a member's timer starts at its death and lasts its row's `respawnTime`. When it is due, the member comes back at its place with full health only while the hero is **farther than 25 units** (`spawning.minHeroDistance`) from the spawn point **and** none of the members' places is on screen (projected through the camera, with a 0.15 margin); otherwise it **waits** until both hold. A body still lying there is removed at that moment. The state (`gameState.spawners`: each slot's enemy id and pending `respawnAt`) is saved, so timers survive save / load.
- Saved per bandit (always, as dynamic entities): position, health, AI state (a fight in progress loads as `idle`), home point, wander radius, spawn point and slot, equipment, `dead` and `diedAt`.
- **Paused AI:** while the character window, the full map or the trade window is open, enemies stand still (no AI, no swing timer, no regeneration).

### 20.8 Events (`utils/events.js`)
`combatEvents` announces `swing`, `hit` (with `location`, `armor` (after armorPen), `worn`, `pierced`, `blocked`), `block` (with `parry` and the `damage` that went through, 0 = stopped), `lower` (a swing lowered at its holdLimit), `miss` (reason `miss` from the hit roll / `air` for a free swing with nobody in the arc; no feedback beyond the trail), `death`, `respawn` and `skill` (§22). The effects and `main.js` (messages, the kill counter `gameState.stats.kills`, loot drops, the skill log) listen; the rules never call the UI directly.

### 20.9 Blocking (`combat/defense.js`)
A hit that landed is blocked with **blockChance = shield.baseBlock + Blocking / 100 × shield.skillBonus** (with a shield) **+ the wielded weapon's parryBonus** (also without a shield), at most `combat.maxBlock` (90%). Dřevěný štít: 10% + 25% × Blocking / 100 (10% at skill 0, 35% at 100); Okovaný štít 13% + 27%; Štít s ocelovou puklicí 16% + 30%; Meč adds 8%, the two-handed sword 12% (without a shield). **breakResist** ("odolnost", shields only): the share of the attacker's blockedDamage the shield stops: Dřevěný 0, Okovaný 20%, Štít s ocelovou puklicí 35%. During the fighter's own **recovery** after a strike the chance is 0. The hero's Blocking is the hero's skill (§22); enemies use their type's fixed value. A shield has no AR. A blocked hit still deals the attacker's weapon's `blockedDamage` share (§20.2 step 5). The character window shows the chance without the recovery, and the weapon's traits (průraz, přes blok, kryt).

### 20.10 Two-handed weapons and two daggers (`items/items.js`, `items/inventory.js`, `combat/swing.js`)
- **The left hand** is the equipment slot `shield` ("Štít / Levá ruka" in the character window): it holds a shield, or a second
  `dualWield` weapon while the right hand holds one too (`fitsSlot`, `offhandWeaponOf`). A shield and a second dagger exclude
  each other.
- **Two-handed** (`hands` 2): equipping it moves the left hand's shield (or dagger) into the pack ("X je obouruční: Y jde do
  batohu"); equipping a shield while holding one moves the weapon into the pack ("X jde do batohu: obouruční zbraň potřebuje obě
  ruce, levou teď drží Y"). A full pack drops it on the ground. Its parryBonus works without a shield. Animation: §11.2.
- **Two daggers:** a dualWield weapon goes into the left hand when the right holds one (double-click: into the left hand if it is
  free or holds a weapon); dropping a dagger onto the occupied left slot is refused with a message unless the right hand holds a
  dagger. Equipping a weapon that cannot be dual-wielded moves the left dagger into the pack; emptying the right hand moves the
  left dagger into it. The strikes **alternate** right, left, right… (`combat.hand` = the next one, `lastHand` = the last one),
  one every **`combat.dualWield.interval` (0.6) × the right weapon's swingTime** (`cycleTime`), each dealing
  **`combat.dualWield.damage` (75%) × its own weapon's damage** (each hand rolls its own weapon's range; its recovery and armorPen
  apply). The held swing works the same (the first strike as soon as the target is in reach, the next after the interval). Reach,
  recharge range and hold limit are the right weapon's; only the right weapon parries. Both hands train Dýky. Animation: §11.2.

---

## 21. Items, equipment, loot and the character window

### 21.1 Item data (`data/weapons.csv`, `armor.csv`, `foods.csv`, `items.csv`; built in `items/items.js`)
Every item is plain data with a Czech display name, one row in one of four tables (§28): `{ id, name, type: weapon | shield | armor | food | misc | trophy, slot: weapon | shield | head | chest | legs | null, weight (kg per piece), price (base value in zlaťáky), stackable, model, stats }`. Prices are in the tables (base values, used only as the default price of a merchant row). Weapons carry `weaponClass`, `hands`, `dualWield` and their swing stats (§20.1), shields `baseBlock`, `skillBonus` and `breakResist`, armour its `ar`; weapons, armour and shields also `material` and `tier` (top-level on the item; `MATERIAL_NAMES` gives the Czech names látka, dřevo, kůže, bronz, železo, ocel), food `food { hpBonus, duration, regenBonus? }` (§26.2). The currency has Czech count forms (`forms`: zlaťák / zlaťáky / zlaťáků, `countName`). In the pack, worn, or in a bag an item is an **instance** `{ id, n }` (`n` = count, 1 for non-stackables).

**Armour and shields by tier** (AR head / chest / legs; weight in kg):

| Tier | Head | Chest | Legs |
|---|---|---|---|
| 0 cloth | — | Prošívanice `gambeson` AR 5, 3 kg | Ovinky `leg_wraps` AR 2, 1 kg |
| 1 leather | Kožená čepice `leather_cap` 2, 0.5 kg | Kožená zbroj `leather_armor` 7, 5 kg | Kožené chrániče `leather_greaves` 4, 3 kg |
| 2 bronze | Bronzová přilba `bronze_helm` 4, 2.2 kg | Bronzová šupinová zbroj `bronze_scale` 10, 11 kg | Bronzové chrániče `bronze_greaves` 6, 6 kg |
| 3 iron | Železný špangenhelm `iron_helm` 6, 2 kg | Železná kroužková košile `iron_mail` 13, 10 kg | Železné chrániče `iron_greaves` 8, 5.5 kg |
| 4 steel | Ocelová přilba `steel_helm` 8, 1.8 kg | Ocelová kroužková zbroj `steel_mail` 17, 9 kg | Ocelové chrániče `steel_greaves` 10, 5 kg |

Shields: Dřevěný štít `round_shield` (wood, tier 1, 4 kg, block 10% + 25%, odolnost 0), Okovaný štít `iron_rim_shield` (iron, 3,
5 kg, 13% + 27%, 20%), Štít s ocelovou puklicí `steel_boss_shield` (steel, 4, 5.5 kg, 16% + 30%, 35%). Weapons: §20.1 (25 rows:
the club and eight types in bronze, iron and steel).

| Item | Id | Slot | Weight | Stats |
|---|---|---|---|---|
| Pečené maso | `roast_meat` | — | 0.3 kg each | stackable, food (maso): +25 max health for 10 min |
| Klobása | `klobasa` | — | 0.2 kg each | stackable, food (maso): +30 max health for 15 min (the reward of §27) |
| Zelí | `zeli` | — | 0.5 kg each | stackable, food (ovoce/zelenina): +10 max health for 20 min |
| Chléb | `bread` | — | 0.3 kg each | stackable, food (ostatní): +15 max health for 10 min |
| Zlaťák | `zlatak` | — | 0.01 kg each | stackable, the currency (`CURRENCY`), gold coins |

**Starter set** (`CONFIG.player`): Dřevěný kyj, Dřevěný štít, Prošívanice and Ovinky worn, **25 zlaťáků** (`CONFIG.player.startCoins`) in the pack.

- **Trophies** (`items.csv`, type `trophy`, "trofej"; only for selling, §26.3): **Vlčí zuby** `trophy_wolf_teeth` (0.1 kg, price 8; wolves 60 %, 1–2), **Jelení paroží** `trophy_stag_antler` (2 kg, 15; stags 100 %, 1), **Losí paroží** `trophy_moose_antler` (4 kg, 30; moose 100 %, 1), **Pavoučí hedvábí** `trophy_spider_silk` (0.2 kg, 40; spiders 70 %, 1–2), **Medvědí drápy** `trophy_bear_claws` (0.3 kg, 60; bears 100 %, 1). Models (icons only): `wolfTeeth` (curved fangs on a hanging cord), `stagAntler` (a shed antler with tines), `mooseAntler` (a flat palm with points), `silk` (a pale skein on a stick), `bearClaws` (three dark claws on a strip of hide); colours `tooth`, `toothRoot`, `antlerTrophy`, `antlerTip`, `silk`, `silkShade`, `claw`, `clawBase`.
- **Animal products** (`items.csv`): **Syrové maso** (`raw_meat`, stackable, 0.4 kg, price 1; not edible, roasted at a fire pit, §32) and **Kůže** (`hide`, stackable, 1.5 kg, price 3), models `meat` (a raw cut with a fat cap and marbling) and `hide` (a tied roll of skin with a loose flap). Animals' natural attacks are `weapons.csv` rows with `natural` 1 and are **not items** (`items.js` keeps them in `NATURAL_WEAPONS`; never in a shop, loot, the pack or an icon).

### 21.2 Armour
Slots **head, chest, legs, shield** (the shield blocks, §20.9, and has no AR). Each hit picks a location (chest 50%, legs 30%, head 20%) and only that location's AR counts: reduction = **effAR / (effAR + 10)** with **effAR = AR × (1 − the weapon's armorPen)** (AR 2 → 17%, 5 → 33%, 7 → 41%, 12 → 55%, 17 → 63%); head hits deal × 1.25 before the reduction. Enemies use the same rules with the armour from their loadout; an animal adds its **natural armour** (`naturalAR`) to every location and its **toughness** is subtracted after the reduction: damage = max(1, round(raw × (1 − reduction) − toughness)) (§31). The armour is **visible** on the models (§11.1).

### 21.3 Loot bags
- A dead enemy drops a **small sack** (`LootBag`, §19.2) 0.7 units beside its body with its rolled loot (equipment only 10% per piece, §20.7); drops within 1.2 units of an existing bag of the same kind join it.
- **Loot tables** (`data/loot.csv`, `CONFIG.lootTables`, `rollEnemyLoot`): every row of the enemy's table is rolled on its own: it drops with `chance` (1 = not rolled) and `minCount`–`maxCount` pieces (rolled only when they differ; 0 = nothing).
- **Despawn:** an enemy's bag expires together with the body, **2 minutes** (`loot.corpseTime` 120 s, game time) after the death: both sink 0.7 units and fade over the last 1.5 s, then disappear; an unlooted bag takes its contents with it. Bags the hero drops (dragging items out of the windows) never expire.
- **Left click on a bag** (or within 22 px of it on screen): within **2.2 units** the loot panel opens next to the character window; farther away the hero walks there and it opens on arrival (another walk or ground click cancels that). The panel closes when the hero moves 1.5 units beyond the range or the bag is gone.
- The **loot panel** shows the bag's items in a 4-wide grid; drag items into the pack or onto an equipment slot, double-click to take one, or **Vzít vše** ("Take all"). Items can also be dragged from the pack into the bag. An **emptied bag disappears**.
- Bags are dynamic entities: saved with their items and expiry time (`expiresAt`) and recreated on load.

### 21.4 Weight and carry capacity (`items/inventory.js`)
- **Carry capacity 50 kg** (`CONFIG.inventory.capacity`). The carried weight is the pack plus everything worn.
- **Speed:** up to 75% → normal; 75–100% → −10%; over 100% → **−50%**, and a small red **overweight icon** (a weight with an exclamation mark) shows at the bottom left of the screen, right of the health bar.
- **Picking up** (from a bag) an item that would take the load over **130%** (65 kg) is refused with the message "Příliš těžké: víc než 65 kg neuneseš"; Take all takes what fits and reports the rest.
- `carriedWeight()`, `loadRatio()` and `loadSpeedFactor()` are pure functions of `gameState`; `createInventory()` does every move (pack ↔ slot ↔ bag ↔ a fire pit's slot ↔ ground, stack merging, swaps, equip / unequip, take all, quick-equip, `takeFromFire`, `sell`) and emits `changed` / `lootChanged` / `fireChanged`.

### 21.5 Character window (`ui/charWindow.js`, markup and CSS in `index.html`)
Toggled with **C** or **I**, the **Postava** button at the bottom right, its × button or Esc. Its title shows the hero's name ("Postava – Dobrava"). **Enemy AI pauses while it is open** (the game itself keeps running).
- **Left panel, the character:** the **high-detail portrait of the hero** (§11.6: dressed like the hero in the world, breathing in a relaxed stance; drag to turn, wheel to zoom to the upper body, double-click to reset), with labelled equipment slots around it: **Hlava, Hruď, Nohy** on the left, **Zbraň, Štít / Levá ruka** on the right (the left hand: a shield or a second dagger, §20.10). Below it the stats: Zdraví as "aktuální / max (základ 50 + jídlo 25)", AR per location (with its reduction), the weapon in hand (damage, skill multiplier, swing time, průraz; with two daggers both, "střídavě po X s, úder za 75 %"), **Jízda** while mounted (the animal's name, rychlost ×speedMult, dosah +reachBonus, ochrana −damageReduction %), Šance zásahu (90% rising to 100% at skill 50 of the weapon's class, the same against every target), Šance bloku, and the five skill values (Dýky, Meče, Sekery, Palcáty, Blokování).
- **Right panel, the pack:** "aktuální / max kg" with a bar (green up to 75%, amber up to 100%, red over it; the bar spans 0–130% with a tick at 100%), and the **10 × 20 grid** (scrolls; 34 px cells). Each item takes exactly one cell; stackables show their count.
- **Drag & drop:** pack → slot equips (swapping with the worn item, which goes to the vacated cell); slot → pack unequips (onto that cell, swapping with a fitting item, else into the first free cell); pack ↔ pack moves, swaps or merges stacks; **dragging outside the windows drops the item on the ground** in a bag just behind the hero. A wrong slot is refused with a message. **Double-click** equips / unequips (or takes from a bag); on food in the pack it **eats** one piece (§26.2).
- **Tooltip** on hover: name, kind (with "obouruční" / "i do levé ruky"), stats (weapon damage, swing, reach, class and its skill, **průraz X %**, přes blok, kryt, the two-handed and dual-wield rules; AR and reduction; shield block chance now and **odolnost X %** with what of a weapon's blow still goes through), **Materiál: bronz · stupeň 2**, weight (and per piece), and a **comparison with the equipped item** of that slot (damage, damage per second, swing time, reach, průraz, AR, block, odolnost, weight; green better, red worse; a dagger against a shield in the left hand gets no number comparison).
- **Skill log** and messages are separate (§22).

### 21.6 Item icons (`items/icons.js`)
At startup a second small `WebGLRenderer` (offscreen canvas, transparent, its own lights) renders every item's model in its material's colours (§11.8), posed per kind (weapons diagonal with the tip up-right, armour and helmets in a three-quarter view, legwear as a pair, misc from above), fitted to a 96 px square, and keeps it as a PNG data URL. No image files. The same renderer and canvas then draw the hero portrait (§11.6), so only one extra WebGL context exists.

---

## 22. Skills (`combat/skills.js`)

- **Skills:** **Dýky, Meče, Sekery, Palcáty** (one per weapon class; a two-handed weapon trains its class, two daggers train Dýky with both hands) and **Blokování**. Each stores a counter **n** of successful uses in `gameState.skills` (saved) and derives its value: **skill = 100 × (1 − (1 − r)ⁿ)**, with r = 0.0015 for the weapon skills (n = landed hits on enemies; about 238 hits to reach 30) and r = 0.006 for Blocking (n = successful blocks). The rates and all effect constants are in `CONFIG.skills` / `CONFIG.combat`.
- **Training dummies** count only while the weapon skill is **below 30** (`skills.dummyCap`); above it hits on dummies don't count.
- **Weapon skill effects** (linear): damage × (1 + skill / 200) (max +50%); hit chance from 90% at skill 0 to 100% at skill 50, then 100% (`hitChanceAt`, §20.2). **Blocking** feeds the shield's block chance (§20.9).
- **Messages:** only when a skill **reaches a whole number** (its floor rises), a small line such as "Meče 6" fades in at the bottom right for 2.6 s (at most 4 lines; no messages for the decimal steps in between; the character window still shows one decimal; `combatEvents` `skill`).
- Enemies have fixed skill values in their type data and never train.

---

## 23. Known limitations and open points

- **Material tiers (2026-12-14):** the portrait holds a two-handed weapon in the right hand only (on the shoulder; the left
  arm relaxed), and its left-hand dagger pose is the mirrored guard; the world model holds both hands on the grip in the fight
  stance only (out of it the weapon rests on the right shoulder). Enemies never wield two daggers
  or two-handed weapons (none of the rows does; a two-handed row would work, without a shield). The shield clearance check (K)
  covers one-handed weapons only.

- **Performance (measured 2026-12-09** in the app preview, Intel UHD Graphics (D3D11), canvas 1000 × 750 at pixel ratio 1, dynamic resolution frozen at 100%, F3 profiler, grid overlay hidden; before = commit 09014b6 + profiler, after = this version):

  | View | FPS before → after | Frame | CPU | GPU | Draws | Triangles |
  |---|---|---|---|---|---|---|
  | Village (start) | 88 → 90 | 11.4 → 11.1 ms | 2.7 → 2.1 ms | 8.8 → 8.0 ms | 483 → 382 | 410k → 375k |
  | Rock town | 58 → 80 | 17.2 → 12.5 ms | 2.7 → 2.1 ms | 13.2 → 8.9 ms | 584 → 402 | 439k → 367k |
  | Lake shore | 62 → 82 | 16.0 → 12.3 ms | 2.3 → 1.6 ms | 13.1 → 9.5 ms | 402 → 262 | 423k → 308k |
  | Village, zoomed out | 45 → 57 | 22.2 → 17.5 ms | 3.9 → 2.7 ms | 16.4 → 11.9 ms | 1199 → 636 | 696k → 596k |
  | Fight with 4 bandits | 79 → 81 | 12.7 → 12.4 ms | 3.6 → 2.3 ms | 9.7 → 8.8 ms | 1015 → 458 | 430k → 448k |

  - Per system (GPU ms): rock faces 5.75 → 2.63 (rock town); terrain 6.12 → 3.72 (lake); shadow pass 1.7–2.3 → 0.9–1.7 with half the draw calls (village 345 → 169); village 2.11 → 1.40; entities + silhouettes in the fight 450 → 63 draw calls and 0.82 → 0.14 ms CPU.
  - The game is still **GPU-bound** by pixel work (half resolution cuts GPU time by 35–45%; CPU 1.6–2.7 ms, game logic under 0.3 ms). Remaining largest items: the terrain (2.1–4.1 ms: the shore shader and the cloud-shadow loop over every ground pixel), vegetation (1.0–3.0 ms: overlapping tree crowns), the shadow pass (0.9–1.7 ms) and scene prep (0.7 ms GPU, 0.8 ms CPU).
  - **Why the village cost 2.8 ms from 57 draw calls** (at the earlier 813 × 917 canvas; 2.1 ms at 1000 × 750): not the fire light (switching it off changed nothing measurable), not the cloud shadows (0), not transparency (all 24 smoke puffs 0.04 ms, puddles 0.02 ms) and no large shadow caster (the village's shadow draws are cheap). It was **overdraw inside the merged meshes**: each house, wall and roof is one merged mesh drawn in build order (walls, then roof), so most wall pixels were shaded and then overdrawn by the roof; the palisade posts likewise. Splitting it per mesh: the 23 merged house / prop meshes 0.86 ms, the palisade 0.55 ms, the hall 0.54 ms. Sorting the triangles front to back along the view direction (`sortDrawOrder`) took the village from 1.98 to 1.44 ms; the rest is real fill of roofs and walls close to the camera. Sorting the terrain changed nothing (a height field hardly covers itself); sorting the rocks saved 0.4 ms.
  - Dynamic resolution verified: with the budget forced low it went to 85% after 1.5 s, and back to 100% about 4 s after the frames fit again.
  - The display refresh caps nothing here; on a high-DPI screen the canvas has up to (pixel ratio)² more pixels, so GPU time rises accordingly (dynamic resolution then steps in).
- Reed shadows don't sway (the shadow pass uses the default depth material).
  - If draw calls become a problem, raising `world.chunkSize` to 64 reduces them.
- A long cross-map route takes about 30 ms to compute, which can cause a small hitch when holding right mouse toward a very distant point.
- The only NPCs are the merchant and the elder in Radim, and one quest. Kills are the only objective type. The only sound is the shield thunk. Items are equipped or eaten; only the merchant's goods can be bought, nothing can be sold.
- Combat and item balance (weapons, armour, bandit stats and loadouts, hit chance, skill rates) is a first pass for testing. Enemies do not path around each other, they only keep apart by separation.
- Bandit bodies still show the armour they wore after it was looted (until they despawn). Only one settlement (the village) and one spawn point exist so far.
- The respawn and despawn timers count game time, so they stop while the menu is open; the respawn's on-screen test checks the members' places, not their whole bodies.
- The character window is sized for desktop screens (about 760 × 520 px); it does not adapt to small screens.
- The New game confirmation is a second click on the button, then the creation dialog. The hero's sex and looks can only be chosen when a new game starts. The portrait renders at a high pixel ratio with a few hundred meshes while the character window is open; its cost was not measured. A broken stored save is reported at start and then overwritten by the next save.
- Character animation: the foot IK only follows the ground under each ankle (no toe / heel contact on very steep or stepped ground; steps over 0.35 are not followed). The walk / run blend zone (speed 2.9–4.3) mixes two strides, so the planted foot slides a little there. Turning on the spot has no stepping animation. The skin weights are rigid per primitive on the limbs, so joints bend with small gaps or overlaps between the segments (hidden by the joint balls).
- **Riding animals (2026-12-15):** a long mail skirt or caparison may touch the saddle a little; the walk / run blend zone mixes the
  two gaits' footfalls (the stance hooves still do not slide); the rider has no separate mounted strike clips (the upper-body
  swing plays over the riding legs); no foot IK on slopes (the body pitches with the ground under its front and hind feet
  instead); only the three animals at the post exist, and they cannot be bought, hurt or lost.
- Entity queries are linear scans; a spatial hash would be needed for hundreds of entities.
- Clicking a target inside an obstacle walks to the nearest free cell.

---

## 24. Settlements, death and respawn

### 24.1 Settlements (`world/settlements.js`, `CONFIG.settlements`)
Every village and town site (§8) is a settlement: `{ id, name, type (its prefab), x, z, radius, respawnAt, firePit }`. `data/settlements.json` adds to a site by its `site` id: `name` (default the site's), `radius` (default the ring's radius + 7), `respawnPoint` and `firePit` ([x, z] from the site's centre, default the centre); the prefab keeps its buildings clear of them. **A new settlement is a new site** in the layer set. `getSettlements()` resolves them on first use (after the walk grid exists; the respawn point snaps to the nearest free cell; no `rand`), `nearestSettlement(x, z)` and `settlementAt(x, z)` query them.

| Site | Name | Prefab | Radius | Respawn point | Fire pit |
|---|---|---|---|---|---|
| `radim` | Radim | village (large) | ring + 7 | (3, 2): the hero's start point (`CONFIG.world.start`) | (−4.5, 1): the open ground west of the centre |
| `lhota` | Lhota | town (large, dug moat) | ring + 7 | (−0.5, 3.5): beside the market | (2, −1.5): the market square |

### 24.2 Place name (`ui/placeName.js`, `#placename` in `index.html`)
Walking into a settlement's radius shows its **plain name** ("Radim"; the settlement type stays in the data but is not shown) at the top centre of the screen, in a serif face: it fades in, stays and fades out over `placeName.time` (3.2 s). Leaving and entering again shows it again; it also shows at the start of a game and after waking up in a settlement.

### 24.3 Hero death (`entities/Player.js`, `ui/deathScreen.js`, `CONFIG.death`)
1. At 0 health the hero tips over (the death animation, 0.5 s). Every enemy targeting the hero drops the target (§20.6); the character window and a pending loot walk close.
2. After `fadeDelay` (1.0 s) the screen fades to black over `fadeTime` (1.2 s) with the message **"Padl jsi…"** (`#deathfade`), and stays black for `holdTime` (1.6 s).
3. The hero wakes at the **respawn point of the settlement nearest the place of death** with **50%** of the base max health (`death.health`; death removes every food effect), keeping the whole inventory and equipment; the camera snaps there and the picture fades back in over `wakeFade` (1.2 s).

The death screen is visual only (it follows the player's `deadT` and the `respawn` event) and resets when a save is applied.

---

## 25. Maps: minimap, full map and exploration (`map/`, `ui/minimap.js`, `ui/fullMap.js`, `CONFIG.map`)

### 25.1 The map image (`map/mapImage.js`)
Painted **once at startup** from the world data, without rendering the 3D scene: a 1024 × 1024 canvas (`pxPerUnit` 4, world-aligned: pixel (px, py) is world (px, py) / 4 − 128). Per pixel:
- the terrain's own **vertex colours** (`vcolAt`, converted from linear to sRGB): grass, meadow, drier upland, forest floor, paths, earthworks, slope dirt and rock, river bed;
- **forest** canopy (from the forest mask, dappled), the **rock town**: pines and every sandstone tower's base oval (`TOWN_LOBES`, with a darker rim), **grey rock faces** (their weight `WV`);
- **water** below the water level (Lhota's moat below its own, `waterLevelAt`), darker with depth; the **ford** lighter with pebbles; the **bridge** planks and Lhota's two moat bridges; a town's **stone wall** as a broader grey line (§8.0.8); the **palisade** lines, Radim's and Lhota's (open at the gates);
- **hillshading** from the heightmap gradient (light from the screen's upper left, strength `hillshade` 0.6, subtle), and everything leans `tint` (10%) toward the parchment colour.
Then the **building footprints** are drawn as crisp rectangles: houses, the princely court, granary and shed, gate towers, the court yard and the garden; for Lhota: its houses and workshops, the market stalls, the court with its yard, granary and stable, the court enclosure (a line open at its gate), its gardens and gate towers. Deterministic (hash noise only, no `rand`). Measured: about 0.4–0.7 s during loading ("Drawing the map…").

### 25.2 Drawing a view (`map/mapView.js`)
Both maps draw through one renderer: the image **turned 45° like the isometric camera** (screen right = world (x − z)/√2, screen down = world (x + z)/√2), so "up" on the screen is "up" on the map; then the **fog** layer (§25.4), the world's edge, and the **markers**:
- **settlement names** (only where explored): a calligraphic book face on the minimap, a blackletter face on the full map ("Old English Text MT" → "Blackadder ITC" → Palatino → Georgia; installed fonts only, no font files);
- **loot bags** as small gold dots (only where explored); **enemies** as small red dots, alive and within 20 units of the hero only (`minimap.enemyRange`);
- **the hero** as a red arrow pointing along their facing.
Unexplored areas and the area outside the world show **parchment** (a code-generated texture: soft blotches and faint fibres).

### 25.3 Minimap and full map
- **Minimap** (`#minimap`, top right; the F3 panel moved below it): 200 × 195 px, rounded parchment frame like the windows, centred on the hero and scrolling with them. It always shows the **same fixed world area**, `minimap.worldW × worldH` = **128 × 124.7** units: the ground visible at the **maximum zoom-out** (zoom 0.5) on the 1920 × 1080 reference viewport (36 × 16/9 / 0.5 = 128 across; 36 / 0.5 / sin 35.26° = 124.7 deep along the ground). It does not depend on the current zoom or window size. A click opens the full map.
- **Full map** (`#fullmap`, **M**; M, Esc or a click beside it closes it): an overlay of 80% of the window with the title "Mapa kraje", a legend (Ty, Nepřítel, Kořist, Stavení, Palisáda, Cesta, Les, Pískovcové skály, Skála, Voda, Brod, Neprozkoumáno) and a hint line. It opens **centred on the hero**. **Drag** with the left button to pan; the **wheel zooms about the cursor** (the world point under it stays put), clamped between the **whole world** (the turned world fits the smaller side) and a close detail of **36 units** across (`full.detailUnits`). The **enemy AI pauses** while it is open, as with the character window (`entities.aiPaused = charWin.isOpen || fullMap.isOpen`); opening one window closes the other.

### 25.4 Exploration (fog of war on the maps only; `map/exploration.js`)
- A **grid of 128 × 128 cells** (`explore.cell` 2 units per cell) kept as a **bitset**. A cell is revealed **for good** once its centre has been within the **reveal radius** of the hero (re-checked whenever the hero has moved half a cell).
- **Reveal radius** `explore.revealRadius` = **80**: half the screen width at a zoom **6× zoomed out from the maximum zoom-in** (2.4 / 6 = 0.4) on the 1920 × 1080 reference viewport: 36 × 16/9 / 0.4 / 2 = 80. (Fixed constant; the camera itself stops at zoom 0.5.)
- **Drawing:** one pixel per cell, scaled up with smoothing and a blur (`explore.feather` 5 units) cutting the explored area out of a parchment layer: a **soft feathered edge**. The layer is rebuilt only when the explored area changed (at most every 0.25 s). Names and markers show only in explored cells. **The 3D view is never affected.**
- **Saved** in `gameState.map` as base64 (2,732 characters), synced every 0.5 s and right before each save. A **new game** starts with nothing explored, so only the area around the starting point (≈ 5,000 cells) is revealed at once. Save version 6 (§19.3).
- **R** in debug mode reveals the whole map.

### 25.5 Config (`CONFIG.map`)
`pxPerUnit` 4; `minimap { worldW 128, worldH 124.7, size 200, enemyRange 20 }`; `full { screen 0.8, detailUnits 36, zoomSpeed 0.0016 }`; `explore { cell 2, revealRadius 80, feather 5, syncInterval 0.5 }`; `hillshade` 0.6, `tint` 0.1; `colors` (parchment, ink, water, ford, forest, pine, sandstone, rock, path, palisade, building, yard, bridge, hero, enemy, loot, label). Related keys: `portrait.guard`, `portrait.shield` (§11.6), `debug.minShieldGap`, `debug.knuckleGap` (§19.5), `skills.messageTime` (§22).

## 26. Health bar, food and the merchant

### 26.1 Health bar (`ui/healthHud.js`, `#vitals` in `index.html`, `CONFIG.healthBar`)
- A **vertical bar at the bottom left** replaces the health text in the HUD line: a red fill (gradient `#B3262B` → `#E0453F`) on a dark translucent well with a light frame, a thin **tick every 25 HP**, and the current health as a white number (14 px, bold) with a dark outline centred on the bar. The bar is **24 px wide** (70% of the first version; the food icons above it keep their 34 px).
- **Height = max health × 1.68 px**, clamped to 63–231 px, so it grows (smoothly) when food raises the max health.
- **Damage:** the fill drains smoothly (exponential, `drain` 10/s); a **white trail** stays where the fill was for 0.35 s (`trailDelay`) and then follows it down; a hit **flashes** the bar white for 0.22 s. **Below 20%** of max health the frame **pulses red**.
- The HUD line keeps the weapon, kills and dummy hits. The overweight icon sits right of the bar.

### 26.2 Food (`items/food.js`, `CONFIG.food`)
- **Base max health 50** (`CONFIG.player.maxHealth`). Effective max health = base + the `hpBonus` of every active food effect (`applyMaxHealth`), stored in `player.maxHealth`.
- A food item carries `stats.food = { category, hpBonus, duration (s of game time), regenBonus? (health / s, added to the regeneration) }`, plus `gender` and `nameAcc` for Czech messages.
- **Categories** (`food.categories`, in display order): **maso** (Pečené maso +25 for 10 min, Klobása +30 for 15 min), **ovoce/zelenina** (Zelí +10 for 20 min), **ostatní** (Chléb +15 for 10 min). None has a regen bonus yet.
- **Eating:** double-click it in the pack (character or trade window): one piece is consumed. A new effect raises the max health and the **current health by the bonus at once** (clamped). The hero has **one slot per category**, so at most 3 active foods: the **same food** as the active one of its category **refreshes its timer** (no extra health); a **different food of the same category replaces it** (the rest of the old effect is lost; the old bonus leaves the max health, the new one is added to it and to the health) with a message such as "Klobása nahradila Pečené maso"; foods of **different categories stack** (Klobása + Zelí + Chléb = +55).
- Active effects are `player.food = [{ id, left }]` in category order, **saved** with the game (a loaded list keeps one food per category, the one with the most time left). They count down in **game time**, only while the game is not paused (menu, creation). When one expires the max health falls back and the health is clamped. **Death removes every food effect.**
- **Food stack above the health bar:** one small icon per active effect, always in the order maso / ovoce/zelenina / ostatní (empty slots are not shown), (the item's generated icon) with the time left under it: "10m", "9m" … (minutes rounded up) and under a minute "45s". It **blinks gently during the last 30 s** (`food.blinkAt`). Hovering it shows a tooltip: the food's name, the bonus and the time left (m:ss). The item tooltip names the food's category.
- **Character window:** under Zdraví a row of three slots (Maso, Ovoce/zelenina, Ostatní), each with the active food, its bonus and time left, or "—".

### 26.3 The merchant (`entities/NPC.js`, `ui/tradeWindow.js`, `data/npcs.json`, `CONFIG.npc`, `data/merchants.csv`)
- **Kupec Bořek** stands in Radim at the open space south-east of the old fire pit place (the fire pit itself moved west, §32), near the hero's start, facing the street; the spot was chosen so no roof hides him from the camera. He wears a blue tunic and has short dark hair and a beard.
- **Coin pouch** above his head: a low-poly leather bag (sagging, with a worn bottom), a ruffled gathered neck, a cinched drawstring with two knotted ends, gold coins peeking out, and a small unlit glint that sparkles now and then. It bobs (±0.07 units) and turns slowly (`npc.pouch`).
- **Right-click him** (his body, the pouch, or within 34 px of his chest on screen): within **2.5 units** (`npc.talkRange`) the trade window opens; farther away the hero walks there and it opens on arrival (another walk cancels that). It closes beyond **4 units** (`npc.leaveRange`), on death, with Esc or its × button; opening the character window or the map closes it. **Enemy AI pauses while it is open.**
- **Trade window** (styled like the character window): on the left **Zboží**, the merchant's goods as a grid with the **price under each item** (red when the hero cannot afford it); on the right **Batoh**, the hero's money ("25 zlaťáků"), the weight bar and the pack grid. The tooltip shows the price, the hero's money and the stats.
- **Buying:** double-click or **right-click** a ware (1 piece), with **Shift** 5 pieces (`trade.buyMany`), or **drag it into the pack** (into the cell it is dropped on, if free). The money and the carry limit (the same 130% as for pickups, minus the coins paid) are checked, and the room in the pack: if one is short a short message appears ("Nemáš dost zlaťáků", "Neuneseš víc", "Batoh je plný") and nothing happens. A successful buy shows "Koupeno: … za N zlaťáků". In the pack, double-click eats food (or equips) and items can be dragged between cells.
- **Selling** (both merchants: `npcs.json` `buys` "all"; a list of item types limits it, no `buys` = buys nothing): **right-click** an item in the pack sells 1 piece, **Shift + right-click** the whole stack, for **round(price × `trade.sellRatio` 0.4), at least 1 zlaťák** per piece (`shops.js` `sellPrice`). Merchants have unlimited money. The currency cannot be sold; worn items are not in the pack, so they cannot be sold. An item whose price is **≥ `trade.confirmValue` (50)** asks first over the window ("Prodat Medvědí drápy × 2 za 48 zlaťáků?", **Prodat** / Enter, **Zrušit** / Esc). The coins go onto the coin stack (or into the freed cell); the weight limit counts the coins. The pack tooltip shows "Prodej: N zlaťáků / ks" (and the whole stack's worth) with the right-click hints, or "… tohle nekupuje". A sale shows "Prodáno: … za N zlaťáků".
- **Zpětný odkup** (buyback): the last **5** sales to this merchant (`trade.buyback`; this session only, not saved) are a row under the goods, each with what the hero got for it; double-click, right-click or drag it into the pack buys it back for that price (all pieces of that sale).
- **Goods are data:** one row per item in `data/merchants.csv` (`merchantId`, `itemId`, `price` (empty = the item's price), `stock` (empty = unlimited; a limited stock counts down for the session only)), read into `CONFIG.merchants[shop].stock = [{ id, price, stock }]`. Bořek: Pečené maso 5, Chléb 3 and Zelí 2 zlaťáky, all unlimited. A new merchant = new rows in `merchants.csv` and an NPC in `data/npcs.json` with that `shop`.
- **Zkušební kupec** (test merchant, a development tool): stands in Radim a few steps from Bořek, across the street (`site` radim, `at` [2.5, −0.3], snapped to a free cell clear of the respawn point and of roofs), facing the same way. He is clearly not a villager: a **purple tunic**, dark purple trousers, dark hair, no beard and a **purple coin pouch** (`look.pouch` `#8A4FC2`, its worn bottom darker). He trades exactly like Bořek (right-click, walk there, the same window, buying, money, weight and room checks).
  - **Flag:** `data/config.json` `testMerchant` (default `true`); with `false` he is not created at all (his `npcs.json` entry has `"flag": "testMerchant"`). He is never saved.
  - **Stock generated from the item registry** (`items/shops.js` `buildTestShop`, once at startup): every item in `ITEMS` (weapons, shields, armour, foods, misc items, from every data table) **except the currency**, for `testShop.price` (1) zlaťák each, unlimited. His shop id is `testShop.id` (`test`, not in `merchants.csv`). A new item appears in his shop with no other change.
  - **Sections:** the goods are grouped by `testShop.sections` (in order): **Zbraně** (type weapon; by weapon class dagger → sword → axe, then by average damage), **Štíty** (type shield; by block chance), **Zbroj – hlava / hruď / nohy** (type armor and that slot; by AR), **Jídlo** (type food; by category maso → ovoce/zelenina → ostatní, then by HP bonus), **Trofeje** (type trophy; by price), **Ostatní** (no type: everything no other section took; by name). A section matches by `type` and optionally `slot`; the first match wins; ties sort by the Czech name. Sort keys: `weaponClass`, `damage`, `ar`, `block`, `foodCategory`, `hpBonus`, `price`, `weight`, `name`, a leading `-` for high to low. Without an Ostatní section the leftovers get one at the end, so a new item type is never lost; empty sections are not shown (Ostatní is empty now: the only misc item is the currency). A new section is a new entry in the list.
  - **Window:** each section starts on a new row with a small uppercase header and a thin rule; the goods column of a sectioned shop scrolls (at most 56% of the window height or 520 px). Bořek's window is unchanged.

### 26.4 Currency
- **Zlaťák** (`zlatak`, plural display "zlaťáků"), gold coins with a darker rim (icon and loot), 0.01 kg each. A new game starts with **25** (`CONFIG.player.startCoins`). Bandits drop 2–15. Old saves keep their coins, converted from Stříbrné mince (§19.3).

### 26.5 Config
Gameplay values in `data/config.json` (§28), the rest in `src/config.js`:
`player { maxHealth 50, startCoins 25, inventory [] }`; `healthBar { pxPerHp 1.68, minHeight 63, maxHeight 231, tick 25, drain 10, trailDelay 0.35, trailSpeed 3, flashTime 0.22, low 0.2 }`; `food { blinkAt 30, categories [{ id 'maso', name 'Maso' }, { id 'ovoce_zelenina', name 'Ovoce/zelenina' }, { id 'ostatni', name 'Ostatní' }] }`; `npcs [{ id, name, role, shop, flag?, site, at (units from that site's centre, snapped to the nearest free cell), face, look (+ pouch colour) }]`; `testMerchant true`; `testShop { id 'test', price 1, sections [{ title, type?, slot?, sort? } × 8] }`; `npc { talkRange 2.5, leaveRange 4, faceRange 5, turnSpeed 4, pickPx 34, pouch { height 2.45, bob 0.07, bobSpeed 1.8, spin 0.9, scale 1.4 } }`; `data/merchants.csv` borek: roast_meat 5, bread 3, zeli 2, all stock empty; colours `cabbage`, `cabbageLight`, `cabbageDark`; `trade { buyMany 5, sellRatio 0.4, confirmValue 50, buyback 5 }`; `npcs[].buys` ("all" or item types).

## 27. Quests and dialogue (`quests/`, `ui/dialogueWindow.js`, `ui/journal.js`)
Quests and dialogues are **data**: a new quest is a new entry in `data/quests.json`, a new conversation a new entry in `data/dialogues.json` (and the NPC that speaks it gets `"dialogue": "<id>"` in `data/npcs.json`); their formats are described in `quests/quests.js` and `quests/dialogues.js`. No code changes are needed for either.

### 27.1 Quest data and states (`data/quests.json`, `quests/questSystem.js`)
- A quest: `{ title, giver (NPC id), location, description, objectives: [{ type: 'kill', enemyType (an enemy kind), count, label }], reward: { items: [[id, n]] }, steps: { active, readyToTurnIn }, readyMessage, requires? }`.
- **States:** available → active (accepted) → readyToTurnIn (every objective done) → completed (turned in). Records live in `gameState.quests` and are saved; no record means available (or `locked` while a required quest is not completed).
- **Kill objectives** count deaths of that enemy type caused by the hero (`combatEvents 'death'` with the hero as killer) only while the quest is active, so kills before accepting never count. Progress stops at the count.
- **No on-screen counter.** When the last objective is done, one message shows: "Úkol splněn – vrať se za Stařešinou Vlastimilem" (`readyMessage`).
- **Reward:** turning in puts the items into the pack **whatever the weight** (the overweight rules then apply; an item with no free cell drops in a bag at the hero's feet, `inventory.give`) and shows "Získáno: 10× Klobása".
- **First quest, Bandité u Radimi** (`bandits_radim`): giver Stařešina Vlastimil, Radim; kill 4 bandits; reward 10× Klobása.

### 27.2 The quest giver (`entities/NPC.js`, `CONFIG.npcs`, `CONFIG.npc.marker` / `staff`)
- **Stařešina Vlastimil**, the village elder, stands in the fenced courtyard of the princely court, in front of its porch, facing the village. He is an older man with grey hair tied back, a **long grey beard** (`look.beard: 'long'`), a **long tunic** down to the shins (`look.robe`) and a **walking staff** (a knotted pole kept upright beside his right hand, its foot on the ground). He idles like the merchant and turns toward the hero nearby. He cannot be targeted or attacked.
- **Quest marker** above his head: a low-poly "?" (a thick hook, a stem and a dot) facing the camera, gently bobbing and swaying. **Golden** while he has a quest available, **grey** while it is in progress, **golden and pulsing** when it is ready to turn in, and **none** when he has nothing more to offer (`giverMarker`, from the quests whose `giver` is his NPC id).
- **Right-click him:** within 2.5 units the dialogue opens, otherwise the hero walks there first (as for the merchant).

### 27.3 Dialogue window (`ui/dialogueWindow.js`, `#dialog` in `index.html`)
- A parchment window at the bottom centre: the NPC's name at the top, the text (serif), the choice buttons at the bottom; × or Esc closes it, and so does walking 4 units away or dying. **Enemy AI pauses while it is open.**
- **Dialogue data:** `entry` rules (the first whose quest is in the given state picks the opening node; a rule without a quest always matches) and `nodes { id: { text, choices: [{ label, actions?, next? }] } }`. A choice runs its actions (`acceptQuest`, `turnInQuest`, `close`), then shows `next` or closes the window.
- **The elder:** quest available → "Zdravím poutníku, naši ves sužují bandité, zabij 4 a dostaneš ode mě 10 klobás. Pomůžeš nám?" with **ANO** (accepts, closes) and **NE** (closes, the quest stays available); in progress → "Ještě jsi nezabil dost banditů, poutníku. Les je jich plný." with **Rozumím**; ready → "Děkuji ti, poutníku. Ves ti je zavázána. Tady máš, co jsem slíbil." with **Převzít odměnu** (gives the reward, completes the quest); afterwards a short thank-you with **Sbohem**.

### 27.4 Quest journal (`ui/journal.js`, `#journal` in `index.html`)
- **Q** or the **Úkoly** button (left of Postava) opens and closes it; Esc and × close it. **Enemy AI pauses while it is open.** Opening a window closes the others.
- Tabs **Aktivní** (active and ready to turn in, the latter marked ✓) and **Dokončené**. The quest list on the left; the selected quest on the right: the title, "Stařešina Vlastimil, Radim", the description, the objectives with progress ("Zabití bandité: 2 / 4", a green checkmark when done), the reward with item icons ("10× Klobása"), and the next step ("Zabij 4 bandity v lese u Radimi", then "Vrať se za Stařešinou Vlastimilem"; "Dokončeno" when completed). It re-renders when a quest changes.

### 27.5 Config
NPC entries in `data/npcs.json`, the rest in `src/config.js`:
`npcs` entry `{ id 'elder-vlastimil', name, role 'elder', dialogue 'elder', staff true, pos [4, −4], face [12, 6], look { tunic '#6B5B3E', hair '#B8B3A8', hairStyle 'tied', beard 'long', robe true } }`; `npc.staff { length 1.75, out 0.06, ahead 0.05, lean 0.06 }`; `npc.marker { gold '#F2C230', grey '#9C978D', height 2.6, scale 1.25, bob 0.06, bobSpeed 1.6, sway 0.35, pulse 0.14, pulseSpeed 4.5 }`; colours `sausage`, `sausageDark`, `sausageFat`.

## 28. Game data files (`/data`, `src/data/`, `tables.html`)

All game balance lives in data files that the game fetches and checks at startup; `data/README.md` explains every file and column, the valid values and how to add a weapon, an enemy or a food.

### 28.1 Files
| File | Contents | In the game |
|---|---|---|
| `weapons.csv` | id, name, weaponClass, material, tier, hands, dualWield, damageMin, damageMax, swingTime, reach, weight, price, knockback, shake, model, heldMoveMult, holdLimit, recovery, armorPen, blockedDamage, parryBonus | items (`ITEMS`) |
| `armor.csv` | id, name, slot (head / chest / legs / shield), material, tier, AR, weight, price, baseBlock, skillBonus, breakResist (shields), model | items |
| `foods.csv` | id, name, category, hpBonus, duration (s), regenBonus, weight, price, model, gender, nameAcc | items |
| `items.csv` | id, name, type (misc), weight, stackable, price, model, forms | items |
| `enemies.csv` | id, kind, name, health, weapon, head, chest, legs, shield, skill, blocking, damageScale, walkSpeed, runSpeed, aggroRange, loseRange, regen, regenDelay, respawnTime, behavior (aggressive), lootTable, look | `CONFIG.enemies`, `CONFIG.enemyKinds` |
| `loot.csv` | lootTableId, itemId, chance, minCount, maxCount | `CONFIG.lootTables` |
| `merchants.csv` | merchantId, itemId, price, stock | `CONFIG.merchants` |
| `mounts.csv` | id, name, speedMult, damageReduction, model (donkey / gelding / warhorse), scale, clearance | `CONFIG.mounts` (§30) |
| `config.json` | general rules: `player` (base health, regen, starting gear, coins, pack), `hero.speed`, `combat` (hit chance, skill damage, hit locations, armorK, recharge range, stance time, fists …), `enemy` (radius, idle time, repath), `skills`, `inventory` (pack size, carry capacity, load factors), `loot` (equipment chance, corpse and sink time), `food` (blink time, categories), `trade`, `death`, `spawning`, `npc` (talk / leave range), `mount` (mount range, mounted reach bonus, hitching range, walk speed to the post), `testMerchant` (the dev test merchant on / off), `testShop` (its shop id, price and sections) | merged over `CONFIG` |
| `quests.json`, `dialogues.json` | quests and dialogue trees (formats in `quests/quests.js`, `quests/dialogues.js`) | `QUESTS`, `DIALOGUES` |
| `spawners.json`, `settlements.json`, `npcs.json` | spawn points, settlements, friendly NPCs | `CONFIG.spawners` / `settlements` / `npcs` |

Every column named `note` is ignored (designer comments); unknown columns give a warning. The files hold exactly the values the code had before (checked value by value when they were moved), so the game plays the same.

### 28.2 Excel compatibility (`data/csv.js`)
- Files are written as **UTF-8 with BOM**, `;` and a **decimal comma**, the form the Czech Excel opens and saves (*CSV UTF-8*).
- The parser drops a BOM, takes `;` or `,` as the separator (whichever the header row uses more), reads quoted cells with separators and line breaks, accepts a decimal comma or point (spaces ignored, "35 %" in chance columns), skips empty rows and matches column names without regard to case. Row numbers are the ones Excel shows (the header is row 1); column letters are given too.

### 28.3 Loading and validation (`data/load.js`, `data/schema.js`, `data/gameData.js`)
- `gameData.js` fetches every file (`cache: 'no-cache'`, so an edit shows after a reload) with **top-level await**: `config.js` imports it, so every module sees the finished data and the boot order does not change.
- Each cell is checked against its column (id format, text, number, whole number, range, yes/no, list of values, reference). An invalid cell **skips its row**; a reference to an unknown item, weapon, armour of that slot or loot table is **cleared** (or skips the row when required); duplicate ids skip the later row. Cross-checks: item ids unique across the four item tables, food categories from `config.json`, starting gear fits its slot, quest givers, kill kinds and rewards, dialogue nodes and quest actions, spawn point kinds, NPC shops (a `merchants.csv` shop or `testShop.id`), dialogues and flags (a true / false key of `config.json`), settlement fields. `config.json` is checked against `CONFIG_SHAPE` (missing keys and wrong types are errors, unknown keys warnings, `_…` keys are comments; hit-location shares must add up to 1; each `testShop.sections` entry needs a title, a known type and slot, and known sort keys). Enemy `look` keys are checked in `config.js`.
- Every problem is one line, `data/<file> – row R, column C (L): message`, printed to the console (errors / warnings) and listed in **debug mode (F3)** in the panel at the top centre (`#debugdata`). A missing or broken `config.json` is fatal: the loading screen shows the errors and the game stops.

### 28.4 Tables viewer and editor (`tables.html`, `src/data/tablesApp.js`)
- Opened from the Esc menu (**Data tables ↗**, a new tab), or with `tabulky.bat` in the project root (§28.5). The page holds only markup and CSS; the code is `src/data/tablesApp.js`. It fetches the files itself and checks them with the game's loader (`readGameData`); the computed columns use the game's own formula modules (`config.js` for the `config.json` constants, `combat/skills.js`, `combat/defense.js`). Parchment window style.
- A tab per file (with its problem count, ● while it has unsaved changes), the problem list on top, per table: a filter (every word must appear; diacritics ignored), for tables with `material` / `tier` columns (weapons, armour) a **material** and a **tier** filter and **group by** material or tier (a header row per group with its row count; the sort applies inside each group), sorting by any column (ascending, descending, file order; numbers numerically), "only rows with problems" (rows with a problem are marked red, the cell's message on hover), column meanings on hover, and **Download CSV**.
- **Editing (the seven CSV tables; the JSON files are read-only)** is enabled only when `GET /api/ping` answers, i.e. the page runs on the dev server (§28.5). Otherwise (`npx serve`, a static host such as GitHub Pages) the tables are read-only: no Save button, no cell editors or row buttons, and the note *"Úpravy fungují jen při spuštění přes spustit.bat / tabulky.bat"*; **Download CSV** still works. Each table is kept as text cells in the file's own column order (unknown and `note` columns kept; schema columns missing from the file appended, empty = default).
  - A click opens the cell: a list of the allowed values for enum columns (weaponClass, slot, behavior, gender, type), yes / no columns (1 / 0) and references (items from the four item tables, weapons, armour of the right slot, loot table ids, food categories from `config.json`; labels "id – name"; an empty choice when the column has a default or is optional; an unknown current value stays listed); a text box for the rest, turning red while the typed value is not a number, not whole, out of range or not a valid id. Enter commits and moves down, Tab / Shift + Tab right / left, Esc cancels. A number is stored with a decimal comma (`1.5` → `1,5`, `35 %` → `0,35`); line breaks are removed.
  - **+ Add row** (an empty row at the end, opened for editing), ⧉ duplicate (below, the id gets a free `_2`, `_3` suffix), ✕ delete (a saved row is struck through with ↺ to restore it, and is left out on save; a new row just goes), **Discard changes** (back to the file as last loaded or saved).
  - Changed cells are yellow (the old value on hover), new rows green, deleted rows struck through, until saved. New rows always show, whatever the filter.
  - **Live validation:** after every change every table is written to CSV text (deleted rows left out) and the whole data set is read again with `readGameData`, so the red cells, the problem list, the tab counts, the reference lists and the computed columns are exactly what the game would see (a deleted weapon at once shows the enemies that still use it). Enemy `look` keys are checked against `CONFIG.enemyLooks` as in `config.js`.
- **Save** (top bar, also Ctrl + S): every changed CSV file is sent as `PUT /api/data/<file>` with `{ text, mtime, force }` (the text from `csv.js` `toCsv`: `;`, CRLF, decimal comma). Files with errors are saved only after a confirmation (the game would skip those rows).
  - **Changed outside the editor:** `mtime` is the file's modification time for the version the page holds (`X-File-Mtime` of the response that loaded it, later of the last save or reload). The server answers 409 when the file on disk has another time; the editor then asks **"Soubor byl mezitím změněn"**: *Přepsat* (sent again with `force`), *Načíst znovu* (the file from disk becomes the table, dropping the unsaved changes in it) or *Zrušit*.
  - **After a successful save** the file is fetched again and the table rebuilt from it, so the highlights clear and the problem list and computed columns match the saved file; a message names the files (the previous version is in `data/backup/`). Leaving the page with unsaved changes asks first.
  - **Errors** show the server's real error message (and code): `EBUSY` / `EPERM` (Windows refuses to replace a file another program holds open) as *"Soubor je otevřený v jiném programu (Excel, LibreOffice), zavři ho a ulož znovu"*; no answer as *"Server pro ukládání neodpovídá (zavřené okno spustit.bat / tabulky.bat?)"*; anything else as is. Each error dialog offers **Stáhnout CSV** (the table as it would be saved); the table stays unsaved.
  - The File System Access API was dropped: on a Windows machine its writes kept failing with Chrome's generic *"InvalidStateError: An operation that depends on state cached in an interface object…"*.
- **Computed columns** (marked ƒ; expected values over the damage range, hit locations, armour and rounding):
  - weapons: average damage; damage per second at skill 0, 50 and 100 (average × skill bonus × hit chance / swing time, no armour); landed hits (skill 0) to kill each enemy row with its armour (less armorPen); **dmg vs armored** (expected damage of a swing that passes the hit roll against the `armored` enemy: its armour less armorPen, its block chance (shield + parry), a blocked swing dealing blockedDamage) and **DPS vs armored** (× hit chance / swing time); **průraz %**; **vs tier N** (expected damage of a landed hit at skill 0 against a full armour set of each tier: the first head, chest and legs piece of that tier); **through <shield>** (expected damage of a hit blocked by each shield, no armour: average × blockedDamage × (1 − breakResist)).
  - armour: damage reduction % (AR / (AR + armorK)); shields: block chance at Blocking 0 / 50 / 100 and **odolnost %** (breakResist). Every block calculation (the hero, the armored enemy) applies the shield's breakResist.
  - enemies: damage per second against the hero with the starting gear (hit chance × ((1 − the hero's block chance) × damage after armour + block chance × the damage of the weapon's blockedDamage share) / swing time; block = shield + the hero weapon's parry), damage per landed hit, landed hits the hero survives at base health (⌈50 / damage⌉ − 1), time to kill the hero, its armour by location.
  - foods: cost (the lowest merchant price, else its own price), HP per zlaťák, HP-minutes per zlaťák, minutes.

### 28.5 Local dev server (`tools/devserver.js`, `spustit.bat`, `tabulky.bat`)
- A small Node.js server with built-in modules only (no npm). `node tools/devserver.js [port]` (default 3000, or `PORT`). Listens on **127.0.0.1 only**; the API also answers only requests whose `Host` is localhost / 127.0.0.1 (no DNS rebinding).
- **Static files** from the project folder like `npx serve`: MIME types for .html / .js / .json / .csv / .css …, `index.html` for folders, `/tables` → `tables.html`, `Cache-Control: no-cache`, `Last-Modified` and **`X-File-Mtime`** (modification time in ms). Paths cannot leave the project folder.
- `GET /api/ping` → `{ ok: true, server: 'devserver', version, data }`. **`version`** is a short SHA-1 of `tools/devserver.js` as it was when the
  server started. A running server keeps that code, so after the file changes (a new API) an old server answers e.g. *unknown API PUT
  /api/layers/vectors.json* until it is restarted. `node tools/devserver.js --version` prints the file's version; `--check [port]` asks
  the server on that port and exits with 0 (this server, current), 1 (this server, **older**: it prints how to restart it), 2 (another
  program) or 3 (nothing listens). The map editor and `tables.html` hash `/tools/devserver.js` themselves (`crypto.subtle`), compare it
  with `version` and show a red bar asking to restart the server (`utils/devserverCheck.js`).
- `PUT /api/data/<file>` (body `{ text, mtime?, force? }`): only a bare file name with `.csv` / `.json` that **already exists directly in `/data`** (whitelist; no paths, no `..`); JSON must parse. When `mtime` differs from the file on disk and `force` is not set: 409 `{ ok: false, error: 'changed', mtime }`. Otherwise the current file is copied to **`data/backup/<file>.<local time>`** (e.g. `foods.csv.2026-12-12_22-27-28-299`; the last **10** per file are kept), the new text is written to a temp file in `/data` and **renamed over the original** (atomic replace); CSV always gets the UTF-8 BOM. Answer `{ ok: true, file, mtime, size, backup }`, or `{ ok: false, error: <the real error message>, code }` (e.g. `EPERM` while Excel holds the file); a failed write leaves no temp file. `data/backup/` is ignored by git.
- `GET /api/results[?prefix=balance_]` → `{ ok: true, files }` (the benchmark's saved runs, `tools/results/worldbench_*.json`, or with `prefix=balance_` the balance test's `balance_*.json` (§36), newest first); `PUT /api/results/<file>` (body `{ text }`) writes `tools/results/<file>`: only names `worldbench_*.json` / `worldbench_*.csv` and the regression check's `regress_*.json` / `regress_*.png` (§19.8; a PNG as `{ base64 }`) (JSON must parse); the folder is created when missing (§35).
- `GET /api/layers` → `{ ok: true, files: [{ file, size, mtime }] }` (the map layers that exist); `PUT /api/layers/<file>` saves a map layer (§37): only the 5 layer PNGs, `vectors.json` and `project.json` (whitelist); body `{ base64, mtime?, force? }` for a PNG (checked for the PNG signature) or `{ text, mtime?, force? }` for JSON (must parse); the same 409 conflict check, backup (**`layers/backup/`**, the last 10 per file) and atomic replace as `/api/data`; `layers/` is created when missing.
- `GET /api/bake[?target=game|map][&job=1]` → `{ ok, target, status: { state, why }, job }` (is `world/`, or the map's `world-map/`, up to date; the running or last bake); `POST /api/bake` (JSON `{ target?, regions?: [[rx, rz], …] }`) starts `tools/bake/bake.js` → 202, 409 while one runs. The page polls the job (`percent`, `text`, `done`, `ok`, `log`): `src/utils/bakeClient.js`.
- **`spustit.bat`** (bakes the world when it is missing or out of date, §38, then opens the game), **`tabulky.bat`** (opens `tables.html`) and **`editor.bat`** (opens the map editor, §37) check that Node.js is installed and run `node tools\devserver.js --check 3000`: when the current dev server already runs they only open the browser; when an **older** one runs they say so (close its window or press Ctrl+C in it, then run the file again) and wait for a key before opening the page anyway; when another program holds the port they say so; when nothing listens they start `node tools\devserver.js 3000` in their window and open the browser as soon as the port listens. Closing that window stops the server.

## 29. Combat simulation (`tools/simulate.js`)

`node tools/simulate.js [--runs 1000] [--skill 20] [--blocking 20] [--seed 1] [--detail] [--trace] [--json] [--proposal '<json>']`
runs fights on the game's own combat code (`combat/swing.js`, `defense.js`, `skills.js`, the items) with the data from `/data`, in Node
without a browser: a `fetch` shim reads the data files from disk, `Math.random` is replaced by a seeded generator, and every
loadout gets the same rolls.
For every weapon and armour tier against every enemy, with Monte Carlo statistics and proposals, see the balance test (§36).
- **The hero** (50 HP, the starting armour of config.json: Prošívanice + Ovinky, skill and Blocking 20 by default) with every weapon
  type at the **bronze tier** (sax, sword, axe, bearded axe, mace, and the two-handed greatsword, greataxe and warhammer), **two
  bronze saxes** (dual wield), the **Dřevěný kyj** and the **sword at all three metal tiers**; one-handed weapons with the starting
  Dřevěný štít, two-handed ones and the two saxes without a shield. Opponents: **one bandit** (the four rows of kind `bandit` in
  turn), **two bandits** (pairs of them) and the **armored** enemy (§20.7). A second table: the hero with the bronze sword and
  **each shield tier** against the bandit with the bronze bearded axe. The enemies follow Enemy.js (chase at runSpeed, attack at
  walkSpeed × 1.4, back to chase beyond reach + 1.2) and use the skill of their weapon's class.
- **Tactics:** **stand** (the hero walks up and stays in reach) and **hit&run** (in only with a charged swing, after a reaction delay of
  0.2–1.5 s, then back to just outside the enemies' reach but within his own recharge range). Fighters act in a random order every
  step. Simplified: flat open ground, no regeneration, no skill training, instant knockback; a draw after 90 s.
- **Reported** per scenario and loadout: win rate, mean fight length, mean health left (0 when lost), share of the enemies' health
  taken (`--trace`: hits taken / landed, blows through a block, lowered swings); the best loadout per scenario (win rate + ½
  health left + ¼ dealt); **flags**: a loadout that wins (≥ 90%) in every scenario and tactic, one that is best everywhere, and the
  loadouts that win every scenario of one tactic. `--proposal` simulates other weapon values as a second column (never written).
- **Wildlife** (`--animals`, 100 fights per cell by default): every weapon of every tier (wood = the club, bronze, iron, steel) against
  each animal with its natural attack, natural armour, toughness and **regeneration all the time**; livestock and forest game in the
  starting armour, the boar, two and three wolves, the bear and the spider in each armour set (start, leather, bronze, iron: helmet,
  body and legs of that material). A draw after 240 s. Reported per tier: mean win rate, mean kill time of the won fights, the
  fastest–slowest weapon (or the share of health taken when nothing wins: regeneration outpacing the damage). `--detail` lists every
  weapon, `--only bear,wolf` limits the scenarios, `--enemyProposal '{"bear":{"toughness":3}}'` and `--proposal` (also natural attacks,
  `{"bear_claws":{"damage":[10,16]}}`) simulate other values as a second column set. Results: §31.6.
- **Results (1000 fights per cell, 2026-12-14, the data as delivered with the material tiers):** win rate / health left:

  | Loadout | bandit stand | bandit h&r | 2 bandits stand | 2 bandits h&r | armored stand | armored h&r |
  |---|---|---|---|---|---|---|
  | Dřevěný kyj | 57% / 11% | 86% / 55% | 0% | 47% / 22% | 10% / 1% | 11% / 1% |
  | Bronzový sax | 95% / 35% | 88% / 38% | 0% | 26% / 7% | 67% / 15% | 28% / 4% |
  | 2× Bronzový sax | 99% / 42% | 57% / 23% | 0% | 8% / 1% | 79% / 16% | 3% / 0% |
  | Bronzový meč | 95% / 42% | 100% / 92% | 1% | 99% / 80% | 59% / 13% | 100% / 58% |
  | Bronzová sekera | 97% / 44% | 99% / 75% | 0% | 90% / 52% | 86% / 26% | 100% / 51% |
  | Bronzová bradatice | 100% / 52% | 100% / 86% | 5% / 1% | 99% / 68% | 98% / 42% | 100% / 61% |
  | Bronzový palcát | 99% / 51% | 99% / 64% | 2% | 75% / 37% | 96% / 37% | 100% / 53% |
  | Bronzový obouruční meč | 100% / 56% | 100% / 100% | 7% / 1% | 100% / 100% | 95% / 36% | 100% / 100% |
  | Bronzová obouruční sekera | 100% / 60% | 100% / 97% | 12% / 2% | 100% / 90% | 99% / 52% | 100% / 88% |
  | Bronzové válečné kladivo | 100% / 61% | 100% / 95% | 13% / 2% | 100% / 84% | 99% / 56% | 100% / 80% |
  | Železný meč | 99% / 55% | 100% / 93% | 12% / 1% | 100% / 83% | 89% / 30% | 100% / 68% |
  | Ocelový meč | 100% / 60% | 100% / 94% | 25% / 4% | 100% / 84% | 95% / 37% | 100% / 71% |

  Shield tiers (bronze sword vs the bronze bearded axe bandit, stand): Dřevěný 96% / 31%, Okovaný 97% / 32%, s ocelovou puklicí
  95% / 35% health left (hit&run: 100% / 100% with every shield). **Flags:** no loadout wins every scenario (two bandits toe to
  toe beat every loadout); in hit&run the bronze sword, axe, bearded axe, all three two-handed weapons and the iron and steel sword
  win every scenario. The **two-handed weapons** are the strongest bronze weapons in five of the six scenarios; the
  **obouruční meč** (reach 2.4, longer than every bandit weapon) takes no damage at all in hit&run. The two saxes are strong toe to
  toe against one bandit but weak in hit&run (the short reach); the club is a starter. The shield tiers barely change this fight:
  breakResist cuts only the blockedDamage share of the blocks, which happen 15–20% of the time at Blocking 20.

---

## 30. Riding animals (`mount/`, `entities/Mount.js`, `data/mounts.csv`, `CONFIG.mount` / `riding` / `mountAnim` / `mountLooks` / `hitching`)

### 30.1 The animals (`data/mounts.csv`)
Three animals, one row each: **Osel** (donkey: speedMult 1.2, no protection, scale 0.85, clearance 1.2), **Valach** (gelding: 1.4, 0, 1.0, 1.4) and **Válečný oř** (warhorse: 1.5, 10 %, 1.12, 1.5). `speedMult` multiplies the hero's on-foot run speed; `damageReduction` cuts every blow that reaches the rider after armour (damage × (1 − dr), at least 1); `model` picks the look (`CONFIG.mountLooks`), `scale` its size, `clearance` the gap it needs (§15). A new game starts with all three tied at the hitching post in Radim (§8.6), idle.

### 30.2 Mounting and dismounting (`mount/riding.js`, `entities/Player.js`)
- Within `mount.range` (2) of a riderless animal the prompt **"E – nasednout"** floats over the nearest one (`#mountprompt`). **E** mounts: the animal is untied, the hero climbs on over `riding.mountTime` (0.55 s: a short hop from where he stood into the saddle, turning to the animal's facing); no walking meanwhile.
- **E** again dismounts over `riding.dismountTime` (0.45 s) onto the animal's **left side** (`riding.side` 1.05 × scale), or the right if the left is blocked (walk grid or another animal); with neither free it is refused: "Tady nelze sesednout – vedle zvířete není volné místo."
- A dismounted animal stays where it is, idle. If it is left within `mount.hitchRange` (3) of where the tied animals stand at the post, it **walks to the nearest free slot** (`mount.walkSpeed` 1.5 × scale, A* with its clearance) and is **tied** (a rope from its halter to the rail's ring).
- Riderless animals push the hero gently out of their bodies (`riding.push`). If the hero dies mounted he falls off; the animal stays.

### 30.3 Moving mounted (`hero/movement.js`, `input/input.js`)
Right-click movement works as on foot. The speed is `hero.speed` × speedMult, with the load factor (overweight) and the wading slowdown; the swing's move factor does not apply. The path uses the animal's **clearance** (`findPath(…, clearance)`, §15): no narrow gaps or sandstone chasms, but the palisade gates, the paths, the bridge and the ford stay open. While mounted the hero's body radius is `riding.radius` × scale (0.75), so enemies keep off the animal, and blows do not knock him back.

### 30.4 Combat mounted (`combat/swing.js`, `entities/Fighter.js`)
Exactly as on foot: targeting, the held swing, the wind-up range, dual daggers, two-handed weapons, blocking. The weapon's reach grows by `mount.reachBonus` (0.3; `reachOf`): the rider strikes from above. The upper body plays the wind-up and strike clips while the legs keep the riding pose and the animal keeps running. Enemies attack the rider (their reach counts to his larger body); the animal **cannot be damaged** (not hittable), and `damageReduction` lowers what reaches the rider.

### 30.5 Models and animation (`mount/rig.js`, `model.js`, `clips.js`, `animator.js`)
- **One SkinnedMesh per animal** (the skeleton and gait kit take a proportions object `build` { wide, len, leg, body, neck, head }: the horse is `HORSE`, the wildlife pass their own, §31.5) on a quadruped skeleton of 37 bones: root, hips, spine, chest, neck ×2, head, jaw, ears, tail ×3, and per leg the shoulder blade / hip, upper leg, knee / hock, cannon, fetlock and hoof. The body is lofted from rings (barrel, neck, head with muzzle, eyes, nostrils and cheeks), the legs are tapered segments with joint balls and hooves; flat-shaded Lambert primitives baked into one geometry with per-bone skinning (as the hero, `bakeFrames`), in the game's palette.
- **Looks** (`CONFIG.mountLooks`): Osel grey-brown with a light muzzle and belly, long dark-tipped ears, a short upright mane, a dorsal stripe, a thin tufted tail, a rope halter and a saddle pad. Valach brown with a dark mane and tail, a leather saddle with stirrups and a bridle with reins. Válečný oř bigger, dark bay / near-black, a decorated saddle with brass studs, a muted red **caparison** with an early Slavic trim (ochre lozenges on a dark band), a peytral with metal plaques and a bridle with metal fittings.
- **Clips** generated in code (`getMountClips`) and played by one AnimationMixer: **Idle** (9 s loop: weight shift, breathing, head turns, tail swishes, ear flicks), **Graze** (the neck lowers until the muzzle reaches the grass, chewing; now and then while idle and riderless, `mountAnim.graze`), **Walk** (a four-beat lateral walk with a head nod) and **Run** (a transverse gallop: joints flexing, hooves folding, body bounce and neck rhythm). The legs are solved by an analytic two-bone IK from the shoulder / hip to the knee / hock with the cannon and fetlock following, from hoof targets: in stance the hoof stays planted and moves back by the stride; in swing it lifts and folds.
- **No sliding:** walk and run are scrubbed by the distance moved (`phase += speed × dt / stride`, stride 1.5 / 3.0 × scale), blended by speed (`moveBlend`, `runBlend`) with eased weights (`fade`). Measured: planted hooves do not move against the ground; every leg stays within its reach (no overstretch).
- **Slopes:** the body sits on the average ground under the front and the hind feet and pitches with it (`slopePitch`); no per-foot IK.
- **The rider** (`hero/animator.js` `placeRider`): the hips sit on the saddle (`SADDLE.seat` on the spine bone, so the rider bobs with the gait), a forward lean at the gallop, the legs bent by IK to the stirrups (the feet level), the left hand on the reins, the right holding the weapon upright (or the reins with no weapon); a two-handed weapon rests on the shoulder (§11.2) with only the left hand on the reins. The equipment stays on the hero's model.

### 30.6 The hitching post and saving
The post (§8.6) has three slots; a tied animal stands in its slot, head to the rail, with a sagging rope from its halter to the ring (two segments, visible only while tied). Every animal's state is in `gameState.entities` once it has moved (`x, z, rot, tied, walkTo`), the ridden one in `gameState.player.mount`; a save restores the hero in the saddle, the free animals where they were left and the tied ones at the post (save version 10, §19.3).

### 30.7 Config
`data/config.json` `mount`: `range` 2, `reachBonus` 0.3, `hitchRange` 3, `walkSpeed` 1.5. Code constants in `src/config.js`: `riding` (body radius, mount and dismount times, dismount side, hop, prompt height, push, turn speed), `mountAnim` (gait parameters per walk / run: stride, duty, footfall order, reach, lift, fold, shoulder swing, bob, pitch, nod, neck, tail; blends, fade, grazing, slope pitch, rider seat), `mountLooks` (colours and proportions per look), `hitching` (place, rail, slots, hay, trough, rope).

## 31. Wildlife (`animals/`, `data/enemies.csv`, `CONFIG.animalLooks` / `animalAnim` / `animal`)

Animals are enemies (`entities/Enemy.js`) whose `look` is an animal look: they use the enemy state machine, spawn points, respawn,
loot bags and saving, with a natural attack instead of gear.

### 31.1 The animals (`data/enemies.csv`, natural attacks in `data/weapons.csv`)

| kind | name | HP | natAR | tough | regen / s | natural attack (damage, swing, reach) | run × hero | aggro | respawn | behaviour |
|---|---|---|---|---|---|---|---|---|---|---|
| sheep | Ovce | 15 | 0 | 0 | 0 | Úder hlavou 1–2, 1.8 s, 1.2 | 0.70 | – | 180 s | defensive |
| goat | Koza | 18 | 0 | 0 | 0 | Rohy 1–2, 1.6 s, 1.3 | 0.80 | – | 180 s | defensive |
| cow | Kráva | 40 | 1 | 0 | 0 | Rohy 3–5, 2.2 s, 1.6 | 0.60 | – | 180 s | defensive |
| doe | Srnka | 40 | 3 | 3 | 0.5 | Kopyta 1–2, 1.5 s, 1.4 | 0.95 | – | 240 s | defensive |
| stag | Jelen | 80 | 4 | 4 | 0.5 | Paroží 7–12, 2.0 s, 1.8 | 0.95 | – | 240 s | defensive |
| moose | Los | 140 | 5 | 4 | 0.6 | Kopyta 10–16, 2.4 s, 1.9 | 0.90 | – | 300 s | defensive |
| boar | Divočák | 70 | 5 | 4 | 0.5 | Kly 8–13, 2.0 s, 1.6 | 0.95 | 3 | 240 s | aggressive |
| wolf | Vlk | 35 | 2 | 1 | 0.3 | Kousnutí 4–7, 1.3 s, 1.5 | 1.25 | 12 | 300 s | pack |
| bear | Medvěd | 160 | 6 | 4 | 1.0 | Drápy 12–20, 2.4 s, 2.0 | 0.90 | 7 | 600 s | aggressive |
| spider | Pavouk | 110 | 9 | 4 | 0.8 | Kusadla 9–14, 1.6 s, 1.8 | 0.95 | 10 | 400 s | aggressive |
| centipede | Chřestinoh | 180 | 11 | 5 | 1.0 | Kusadla 13–20, 2.0 s, 1.8 | 0.90 | 9 | 600 s | aggressive |

- Skill 20, no blocking, damage × 1; run speed = the hero's speed on foot × `runSpeedMult` (only the wolf outruns the hero), walk
  speed 0.7–1.6. loseRange: livestock 12, game and boar 14, centipede 15, bear and spider 16, wolf 22. The centipede has skill 25 and walks at 1.1.
- **Natural armour** counts on every hit location; **toughness** is subtracted after the percentage reduction (a hit still does at
  least 1), so light weapons suffer most (§21.2). **Regeneration runs also in a fight** (`regenDelay` 0, `Enemy.canRegen`).
- **Behaviour** (§20.7): defensive animals graze and wander until hit; aggressive ones attack within `aggroRange`; wolves rally
  their pack. Every animal fights back when hit; none flees. An animal idles `animal.idleTime` (5–14 s, config.json) between walks.

### 31.2 Loot (`data/loot.csv`, the same bag and despawn rules as bandits, §21.3)
Syrové maso / Kůže: sheep, goat, doe, wolf 1–2 / 1; boar, stag 2–3 / 1; cow 3–4 / 1–2; moose, bear 4–5 / 2; spider, centipede 1–2 / 1.
Trophies (§21.1): wolf Vlčí zuby 60 % 1–2, stag Jelení paroží, moose Losí paroží, bear Medvědí drápy (all 100 % 1), spider
Pavoučí hedvábí 70 % 1–2, centipede **Článek krunýře** (`trophy_carapace_plate`, 0.5 kg, price 80, model `carapacePlate`: a glossy
blue-black plate with bluish ridges and an amber underside) 70 % 1–2.

### 31.3 Combat
The natural attack is the enemy's weapon (`Enemy.weaponId` falls back to `stats.natural`; `getWeapon` finds it in
`NATURAL_WEAPONS`, weapon class `natural`): the same swing timer, wind-up, hit chance and strike as any weapon. Animals have no
gear, so they never drop equipment.

### 31.4 Placement (`data/spawners.json`, habitats §20.7)
| spawn point | kind × count | habitat | measured place (world) | wander |
|---|---|---|---|---|
| sheep-west, sheep-south | sheep × 3, × 2 | meadow | (−21, −17), (41, 21) | 3 |
| goat-west, goat-south | goat × 3, × 2 | meadow | (−50, −40), (60, 12) | 4 |
| cow-river, cow-east | cow × 2, × 3 | meadow | (−24, 0), (90, −40) | 3 |
| doe-south, doe-east | doe × 1, × 2 | forest | (−43, 38), (75, 32) | 12 |
| stag-east, stag-upland | stag × 1, × 1 | forest, upland | (100, 4), (−10, −100) | 14 |
| moose-southwest, moose-upland | moose × 1, × 1 | deepForest, upland | (−107, 87), (−94, −94) | 14 |
| boar-east, boar-south | boar × 2, × 1 | deepForest | (105, 59), (−90, 123) | 8 |
| wolves-upland, wolves-east | wolf × 3, × 2 | upland, deepForest | (40, −110), (115, 20) | 10 |
| bear-upland | bear × 1 | upland | (100, −111) | 8 |
| spiders-rocktown | spider × 3 | rocks | (−60, −95), the rock town | 6 |
| centipedes-ravine | centipede × 2 | ravine | (−41, −122), (−49, −119): a forest hollow on the upland, north-west of the rock town's edge, no path within 8 units | 6 |

Herds graze on the meadows round Radim (livestock may come close); every aggressive or pack animal is at least 30 units beyond
Radim's radius (the nearest: wolves-upland, 52; the centipedes about 113 from Radim's centre) and Lhota's: **boar-south moved** from (−55, 83) (8 units outside Lhota's edge) to the deep forest in the far south-west, `at` (−112, 144) from Radim, measured (−90, 123), about 113 from Lhota and 30 from the moose. The bandit camp's place is unchanged.

### 31.5 Models and animation (`animals/`, `CONFIG.animalLooks`, `CONFIG.animalAnim`)
- **Quadrupeds** reuse the mount system (§30.5): the same 37-bone skeleton and gait kit, built for each species' proportions
  (`build` { wide, len, leg, body, neck, head }) and carriage (`carry`: neck and head angles), one flat-shaded SkinnedMesh per animal
  (`buildQuadModel`): a lofted barrel (girth, depth, belly sag, hump), a neck of rings, a head lofted from skull to snout to tip, legs
  scaled by `limb` with paws, cloven hooves or hooves, and the species' features (`CONFIG.animalLooks`): **Ovce** a woolly fleece of
  tufts, dark face and legs; **Koza** horns, beard, piebald patches; **Kráva** brown with white patches (curved shells on the barrel),
  horns, udder, tufted tail; **Srnka** slender, light brown, white rump, big ears; **Jelen** bigger, antlers with brow tines and a
  crown, throat mane; **Los** dark, large, long pale legs, hump, dewlap, palmate antlers; **Divočák** dark, bristles along the spine,
  tusks, low head; **Vlk** grey, bushy tail, fangs; **Medvěd** big, brown, round ears, heavy gait, rears up to attack.
- **Pavouk** (`animals/spider.js`): its own 45-bone rig (body, abdomen, fangs, palps, 8 legs × 4 segments), about the size of a doe:
  a lofted cephalothorax with furrows, eight glinting eyes, a dark chitin abdomen with a subtle chevron pattern, fangs, banded legs;
  an alternating **tetrapod gait** solved by IK, the legs curling up in death.
- **Chřestinoh** (`animals/centipede.js`): a giant centipede about **4.5 units long** from the tail plate to the head (6 with the antennae and the trailing legs),
  low to the ground (the body at 0.34). Its own **84-bone rig**: 13 segment bones in a chain from the middle one out to the head and
  to the tail, a plate bone per segment, a hip and a knee bone per leg (26 legs), the head with two mandibles and two antennae. One
  SkinnedMesh: per segment a glossy **blue-black back plate** (`#2A2F36`, a low dome overlapping the next one, a bluish sheen ridge
  and rims, a little specular), an **amber underbelly** (`#C9772E`) and a **bright amber joint** between the plates (the faint warm
  glow); **orange-brown jointed legs** (`#9A4E22`) with darker hooked tips; a broad flat head with big curved **forcipules**, eight
  small glinting eyes and short segmented antennae; two long trailing legs at the tail.
  - **Gait:** a **metachronal wave** from the front legs to the back (each leg `wave` 0.14 of a cycle after the one in front, the
    sides half a cycle apart), each leg pushing back on the ground and swinging forward in the air; a slight **side-to-side
    undulation** travelling down the body. The stride follows from the legs' swing (walk 0.57, run 0.98 units per cycle), so the
    animator's phase keeps the feet from sliding at any speed.
  - **Idle:** the antennae twitch, the mandibles click (double and triple clicks), the body shifts slowly, a leg lifts now and then.
  - **Attack:** the wind-up **rears the front six segments up like a cobra** (about 1 unit high), the head poised, the mandibles
    spread, the raised legs pawing; the strike **lunges down and forward** and the mandibles snap shut at the impact.
  - **Hit** (the shared flinch on the middle segment, the fourth and the head) and **death** (it **curls up** and rolls onto its
    side, the legs folding in, a last twitch).
  - **Rattle:** when it has a target or moves faster than `rattle.speed` (2.5), its **plates shiver** (each its own fast small
    rotation) and the knees jitter, fading in and out (`rattle.fade`); added after the mixer (the animator's `post` hook).
- **Clips** (`getAnimalClips`, `getSpiderClips`, `getCentipedeClips`): idle, graze (head down; the boar roots), walk, run (scaled by leg length), wind-up
  and strike per species (`attack`: butt, thrust, swipe, charge, lunge, maul, rear; the bear rears up, the spider raises its front
  legs and pounces), and death (the legs buckle, the body rolls onto its side). A hit adds a short procedural flinch.
- **Animator** (`createAnimalAnimator`): walk and run scrubbed by the stride phase (no sliding), the wind-up by the swing's charge, the
  strike from the swing's start, death by the time since death; grazing now and then while standing out of a fight; the body
  pitches with the slope. Fades `animalAnim.fade`; strike and death blend in fast.

### 31.6 Balance (`node tools/simulate.js --animals`, 100 fights per cell, 2026-12-15)
Mean over the tier's weapons: win rate / mean kill time (fastest–slowest weapon); "d" = share of the health taken when nothing wins.

| scenario | club | bronze | iron | steel |
|---|---|---|---|---|
| sheep / goat / cow (stand) | 100% 5 / 6 / 14 s | 100% 2 / 3 / 7 s | 100% | 100% |
| doe (stand) | 0% (d 54%) | 100% 15 s (8–38) | 100% 9 s | 100% 7 s |
| stag (stand / hit&run) | 0% | 1% / 52% 46 s | 9% / 65% 29 s | 28% / 77% 21 s |
| moose (stand / hit&run) | 0% | 0% / 39% 92 s (42–225) | 0% / 53% 59 s | 0% / 58% 43 s |
| boar, starting armour (stand / h&r) | 0% | 1% / 54% 48 s | 7% / 71% | 29% / 81% |
| 2 wolves, leather (stand / h&r) | 0% | 14% / 50% 18 s | 31% / 72% | 57% / 82% |
| spider, bronze armour (stand / h&r) | 0% | 0% / 18% 79 s | 0% / 35% | 1% / 61% |
| spider, starting armour (h&r) | 0% | 17% | 22% | 47% |
| bear, iron armour (stand / h&r) | 0% | 0% / 35% 86 s | 0% / 37% 96 s | 0% / 50% |

Targets: livestock with the club **met**; doe, stag, moose and boar beyond the club **met** (regeneration outpaces it); doe with
bronze in 10–20 s **met** (15 s toe to toe); moose with bronze in 30–45 s **not met** (the moose kills the hero toe to toe, hit&run
takes 92 s); two wolves a fair fight for bronze + leather: **roughly** (14% toe to toe, 50% hit&run); spider needs iron or bronze +
bronze armour and bear needs iron + armour: **not met** (both are too strong: toughness 4 against a natural AR of 6–9 leaves a bronze
sword 1–2 damage a hit, and armour barely changes the outcome). The toe-to-toe fights against the big animals are lost by every tier:
the hero's 50 HP cannot trade blows with them; hit&run is the way to fight them.
**Proposed and declined** (2026-12-15: the values above stay as delivered; kept here for a later rebalance): moose HP 90, toughness 2, regen 0.4, Kopyta 5–9 at 2.6 s → bronze hit&run 80% in
39 s (22–66), club still 0%; Paroží 5–9 → stag bronze hit&run 62%; Kousnutí 3–6 → 2 wolves bronze + leather 27% / 64%; spider HP
90, toughness 3, regen 0.5, Kusadla 8–12 at 1.7 s → iron 54%, bronze + bronze armour 46%, bronze + starting armour 33% (hit&run);
bear toughness 3, regen 0.6 → iron + bronze / iron armour 48–50%, bronze 33–36% (hit&run).


**Chřestinoh** (`--animals --only centipede --runs 60`, 2026-12-16: HP 180, natural AR 11, toughness 5, regen 1.0, Kusadla
13–20 at 2.0 s, **reach 1.8**). Target: a steel weapon, or iron with full iron armour; maces and hammers clearly better than swords.
- The bite was specified with reach 2.2, longer than every one-handed weapon (1.4–2.0), so in hit&run the centipede always struck
  first and no one-handed weapon could win. It was shortened to 1.8 (2026-12-16): now the swords (2.0) and the greatsword (2.4)
  outreach it, the bearded axe (1.7) nearly matches it.
- **Toe to toe** every weapon loses in every armour (like the bear); the share of its health taken shows the armour penetration:
  steel sword 3 %, steel mace 16 %, steel bearded axe 19 %; steel greatsword 16 %, steel warhammer 34 %.
- **Hit&run**, iron armour (starting armour in brackets): bearded axe bronze 0 % (0 %), iron 85 % (52 %), steel 100 % (83 %);
  greataxe and warhammer bronze, iron and steel 98–100 % (bronze 90–97 %); greatsword bronze 0 %, iron and steel 100 %; every sword,
  mace and sax 0 %: a sword keeps out of the bite's reach (95–98 % of the hero's health left) but its hits lose 5 to the toughness
  and the regeneration outpaces them; a mace (1.5) is outreached and loses.
- **Kill time** (hit&run, iron armour): warhammer 53 s (iron) / 38 s (steel), greataxe 67 / 42 s, greatsword 118 / 70 s, bearded
  axe 170 / 95 s: the armour-piercing heavy weapons kill it about twice as fast as the greatsword.
- Target **partly met**: armour-piercing weapons are much better than swords; iron or steel bearded axes win, steel more surely; but
  bronze greataxes and warhammers win too (the shorter bite made them stronger: 45–62 % with reach 2.2), and one-handed swords and
  maces never win. Tested, not applied: toughness 3 with reach 1.8 → bronze 43 %, iron 50 %, steel 53 % (tier means); toughness 3,
  regen 0.6 with reach 1.4 → bronze 58 %, iron 87 %, steel 87 % (iron sword 100 %, iron mace 95 %, bronze bearded axe 100 %).
### 31.7 Config
`src/config.js`: `animalLooks` (per species: body, scale, radius, carry, attack, build, shape, colours and features),
`animalAnim` (fade, strike, death, hit flinch, the spider's strides and blends; `centipede`: walk / run { swing, duty, lift, fold,
undulate, bob }, wave, wavelength, moveBlend, runBlend, halfLength, rattle { plate, leg, freq, fade, speed }), `animalLooks.centipede`
(scale 1, radius 0.75, the colours), `colors.animalSilhouette`, the meat and hide colours and the trophy colours. `data/config.json`: `animal.idleTime`, `spawning.safeDistance`.

## 32. Fire pits and cooking (`sites/build/firePits.js`, `items/cooking.js`, the Ohniště panel in `ui/charWindow.js`)

### 32.1 The fire pit
- **Exactly one per settlement**, at `firePit` in `data/settlements.json` (units from the site's centre, like the NPCs; without it the pit is at the centre). It must stand in an **open central spot the isometric camera sees whole**: no building, palisade, tree or NPC in front of it. Radim's moved from behind a house to (−4.5, 1), west of the centre: flat, every cell within 2 units free, no NPC or animal within 3 units, nobody in front of it on screen, and none of its rays to the camera blocked.
- **Model:** 8 grey stones in a ring (r 0.7), 4 crossed logs, two forked **spit posts** (±0.88, fork at 1.02), 4 flickering flame cones and a warm point light (`fireLight`) and a thin smoke plume (3 puffs). Blocked on the walk grid within 0.9 units (`markBlocked`), kept clear of vegetation within 1.5.
- **Occlusion check** (`firePitOcclusion(scene, pit)`): 8 points of the pit (its centre at two heights, the stone ring, the spit ends) cast a ray toward the camera (`ISO_DIR`) against the village, vegetation and rocks (transparent parts skipped). More than `CONFIG.firePit.occludedShare` (25 %) blocked = occluded. Debug mode runs it on every pit when it is turned on (§19.5). Radim's old place: 50 % blocked by a house; the new one: 0 %.

### 32.2 Cooking (`data/config.json` `cooking`)
- **Right-click a fire pit** (its mesh, or within the NPC picking distance of it on screen): within **2.5 units** (`cooking.range`) the character window opens with the small **Ohniště** panel beside it (where the loot panel goes, the same parchment style); farther away the hero walks there and it opens on arrival (another walk, a loot bag or an NPC cancels that). It closes 1.5 units beyond the range, on death, or with its ×.
- **One slot**, the size of a pack cell (with its count corner) whether empty or full, that takes only **Syrové maso** (`cooking.input`), up to **5** pieces (`cooking.maxStack`; the rest of a bigger stack stays in the pack). Put meat in by **dragging** it from the pack or **double-clicking** raw meat in the pack while the panel is open.
- Putting meat in starts a **15 s countdown** (`cooking.time`, game time): the header reads "Peče se… 0:12" and a bar fills. While it cooks nothing can be added ("Maso se už peče"); **taking the meat out cancels it** and it comes back raw ("Pečení přerušeno: maso je zpět syrové").
- When the time is up every piece becomes **Pečené maso** (`cooking.output`, `roast_meat`, the same count), with the message "Upečeno: Pečené maso × 5"; the header reads "Upečeno". Take it by dragging it to the pack, double-clicking it, or **Vzít vše**. Nothing new can go in until it is taken.
- **Cooking goes on with the panel closed or the hero away** (it is game time, so it stops only while the game is paused). Each pit has its own state in `gameState.firePits` (§19.1), saved (format 11, §19.3).
- **Moving items:** the slot is an inventory place `{ kind: 'fire', pit }` (`items/inventory.js`): every rule of moves applies (the weight limit when taking, the pack's room).

### 32.3 The look while cooking
- **Meat on the spit:** one low-poly piece (with a fat cap) per piece in the slot (at most 5), on a rod between the spit posts; the spit turns slowly while cooking. Its colour goes from raw red (`meatRaw`) to **browned** (`meat`) with the progress; done meat stays browned.
- **Sizzle sparks** while cooking (up to 14 small embers popping up from the meat and fading) and **thicker smoke** (7 more, larger puffs fade in with the cooking).

### 32.4 Config
`data/config.json`: `cooking { time 15, maxStack 5, range 2.5, input 'raw_meat', output 'roast_meat' }`. `src/config.js`:
`firePit.occludedShare` 0.25; colours `meatRaw`, `meatRawFat`, `meat`, `meatCrust`, `smoke`, `flameOuter`, `flameInner`, `fireLight`.
`data/settlements.json`: `firePit` per settlement. Markup and CSS: `#firewin` in `index.html`.

## 33. Name labels (`ui/nameLabels.js`, `#names` in `index.html`, `CONFIG.nameLabels`)
- **Friendly NPCs** show their name **whenever they are on the screen**.
- When a **neutral or hostile enemy or animal comes onto the screen** (or is on it when the game starts or a save loads), its name shows above it for **5 s** (`showTime`), then fades out over **0.5 s** (`fadeTime`). It shows again only after the entity has **left the screen and come back**. Dead entities have none.
- **Names:** `enemies.csv` `name` (Bandit, Ovce, Vlk …), NPCs their `npcs.json` `name`.
- **Colours by disposition:** **neutral** `#CFCFCF` (behaviour `defensive`: sheep, goats, cows, does, stags, moose), **friendly** `#6FA8FF` (NPCs: Kupec Bořek, Stařešina Vlastimil, Zkušební kupec), **hostile** `#FF5A4F` (`aggressive` and `pack`: bandits, boars, wolves, bears, spiders).
- **Look:** bold, **15 px at 1080 window rows** (`fontSize`), scaled with the window height (× innerHeight / 1080, clamped to 0.7–2), a dark outline (four 1 px shadows) and a soft dark glow. **Placement** (`ui/labelAnchor.js` `anchorHeight`): every label sits `barGap` (7) px above the point where the health bar is drawn in a fight, so it is at the same height in and out of a fight. That point is the **head bone** (people and quadrupeds `head`, the spider its `body`, the centipede `head`) plus a per-type lift (`lift`: people 0.55, quadrupeds 0.4, spider 0.35, centipede 0.45, stag and moose 0.75 for the antlers), read every frame (a rearing animal lifts it) and smoothed (`smooth` 0.25 per frame). Before, the label used the model's bounding box, which for the skinned animals is a padded sphere: it floated far above them.
- **No overlaps:** labels are placed from the lowest on screen up; one that overlaps a placed label moves up just above it.
- **The current combat target** keeps its name visible (no timer) just above its health bar.
- Labels are hidden while the menu or the character creation is open (the timers stop too). Health bars of enemies, animals and NPCs are 60 % of their former height (3.6 px, the length unchanged, §20.5).
- **Config** (`src/config.js`): `nameLabels { showTime 5, fadeTime 0.5, fontSize 15, scaleMin 0.7, scaleMax 2, barGap 7, smooth 0.25, fallbackTop 2.2, lift { human, quad, spider, centipede, stag, moose }, colors { neutral, friendly, hostile } }`.

## 34. The town prefab: Lhota (`sites/town.js`, `sites/build/town.js`, `CONFIG.sites.town`)
A second, larger settlement on the far side of the river from Radim: a walled town on a hilltop, reached from Radim over the
ford. Since step 4 it is the `town` prefab (§8) on the site `lhota` (`size: large`, `moat: dug`, `gateAt [243, 50]`, `courtAt 354`);
the plan places the ring, gates, market, houses, workshops, gardens, pits, woodpiles and the court from the params and the seed, so
the numbers below are the look and the rules, and the counts and positions are the generator's. The settlement entry (name,
respawn point, fire pit) is data in `data/settlements.json` (§24.1).

### 34.1 The hill
- Where the two small hills south of the river were (§4), one **broad hill** centred at (0.117, 0.625) ≈ world (15, 80); since step 4
  it is part of the test world's layers (`tools/bake/fromLayout.js`, grown ×1.144 to the large town's ring), the town only levels its top.
- **Flat top at 12** inside the ring, with a **low flat mound** (+0.8, flat within 11 of the court, easing out by 18) under the
  princely court: the town's highest point.
- **Flanks** 17–27 wide (noise), widened to 34 round the two gate approaches so the paths climb gently; the river and the
  lake keep their banks (the hill fades out before them). `lhotaTerrain` runs in `rawHeight` after the reed shelf.

### 34.2 Ring, rampart and moat
- **Ring:** an irregular rounded oval fitted to the hill (§8.0; aspect 1.25–1.75, wobble 0.055), mean radius 46 for a large town
  (34 medium). `lhotaS(x, z)`: signed distance from the palisade line (− inside).
- **Rampart:** an earthen bank on the hilltop edge, crest +1.8 at the palisade, inner foot 6 units in, outer face down to the moat.
- **Moat:** water-filled, 5–6 wide at the water (inner bank 1–2.6, outer bank 6.8–8.8 from the palisade), bed 2.9 below the
  top, water at **10.9** (top − 1.1: `WM`; `waterLevelAt(x, z)` gives it inside the moat and the normal level `WL`
  elsewhere, so the shore distance field, the shore zones, the grid, the bed colour, the map and the scatter rules all work on
  it). The water is 1.8–2.05 deep; about 30 % of its length is **silted up** (by noise: the bed rises to 1.45 below the top,
  0.35 under the water), and there reeds cross most of the width. Beyond the moat a low lip, then the hill flank.
- **Water:** a still flat strip at `WM`, colour `#6FA89A` (slightly murky, translucent), one mesh per chunk; 46
  **lily pads** (some flowering) in small groups on the open water.
- **Reeds and cattails:** the lake's reed tuft and cattail models and sway material (`reedMaterial` in `reeds.js`), up to
  2,600 tufts and 120 cattails, in patches along both banks and across the silted stretches, instanced per chunk.
- **Banks** follow §5.1 (water, wet mud, muddy bank, damp green, grass) from the same distance field.

### 34.3 Palisade, wall-walk and gates
- **Palisade:** the sharpened, weathered logs of Radim (same model and colours), **1.3 × taller**, 1.15 × thicker, every
  0.5 on the rampart crest; open only at the gates. Instanced per chunk; each log blocks its cell.
- **Wall-walk (ochoz):** a plank walkway along the inner side near the top (deck 2.35 above the crest, 1.05 wide, 0.75 in
  from the logs) on two rows of posts every 2.2, cross beams, three plank runs and a two-rail railing on the inner edge;
  **stairs** (flights down the rampart's inner slope) and **leaning ladders** at six places. Decorative: not walkable.
- **Gates:** 2–4 (§8.0); Lhota's two on roughly opposite sides: **A** (243°) faces the ford, **B** (50°) faces the south-east countryside.
  Gate towers in Radim's style (`buildGateTower` with sizes): 5.2 wide, walls 4.4, a passage **3.6 wide and 3.3 high** (2 ×
  Radim's width, high enough for a wagon), two large open door leaves, gallery, shingled roof and vane.
- **Bridges:** at each gate a sturdy plank bridge (3.6 wide, slightly arched) crosses the moat from the gate to the outer
  bank, on two pile bents, with posts and two rails each side. Their decks are walkable (`lhotaDeckAt`, `groundY`).
- **Cart:** a two-wheeled wooden cart with a barrel and a sack stands beside the road just outside gate B, for scale.
- **Walkability:** the moat water is blocked (below `WM` + 0.1), the rampart band is blocked except the two gate passages
  (half-width 1.7), so the town can only be entered **over the two bridges and through the gates**. Riding animals fit
  (checked with A* for the donkey, gelding and warhorse, clearance 1.2–1.5, through both gates).

### 34.4 Inside the town (`CONFIG.sites.town`: densities and sizes; the plan places them)
- **12 houses** in Radim's style (`houseGeometry`: log, wattle-and-daub, long houses and sunken houses; thatched, no
  chimneys), two long houses with smoke through the thatch; doors face the market.
- **3 workshops:** open-sided sheds (corner posts, plank back wall, thatched gable roof), a workbench with a hammer, an axe
  and tools on the wall; two have a **forge hearth** (stone ring, embers, bellows) with an anvil on a stump and a quench
  trough, the third crates and staves.
- **Storage pits** (one per 1 250 square units, 5 in Lhota; `storagePitGeo`): grain pits that read as dug holes, not as roofs on the
  grass: a mound of dug earth (rim radius 1.25, open in the middle) round a dark mouth (`pitHole`), four short light posts with a plank
  frame, the thatched cone raised on the frame (base at 0.93, so a gap shows the posts and the mouth under it) and a ladder leaning
  out of the pit; 1.65 high. Their faces draw from their own stream (`['site', id, 'pit', i]`), their turn from the town's, so
  nothing after them in the build changes; the walk grid blocks radius 1.05 as before. Only towns have them (a village's "pit" is
  the half-sunken house, with walls, a door and a thatched porch). **6 woodpiles** (some with a chopping block and axe),
  **3 fenced gardens** (wattle fence with an entrance gap, vegetable rows, beans on sticks).
- **Market square** near the centre: bare trampled earth (radius 8.5), **4 stalls** (posts, counter with baskets of
  apples and grain, a sloping two-tone awning in muted colours `stallCloth`, a valance, barrels, sacks and clay pots),
  a **well** like Radim's, and the town's **fire pit** (§32; built from `settlements.json`, open toward the camera, the
  debug check finds it unhidden; cooking works there like in Radim).
- **Streets:** the paths (§6) connect gate A → market → gate B, and the market → the court's gate.

### 34.5 The princely court
- In the east of the town, on the mound (its highest point), facing the market: a court like Radim's (`buildCourt(scene,
  LCOURT)`): a **19 × 7 long house** with porch, its own fenced courtyard with gateway and banner pole, a raised granary
  and a stable.
- **Inner palisade:** its own enclosure, an oval (15.5 × 10.5 round the court) of sharpened logs **lower than the town
  wall** (0.8 × Radim's height), with **one gate** toward the market (posts, lintel, two door leaves open inward).

### 34.6 Data, map and spawners
- `data/settlements.json`: `lhota`, type `town` (§24.1). Its name shows on entering (radius 46: on the bridges), on the
  minimap and on the full map (explored only), and death respawn uses the nearest settlement as before.
- The map image (§25.1) paints the moat, the wall line, both bridges, the towers, houses, workshops, stalls, the court and
  its enclosure.
- **boar-south** moved away from Lhota (§31.4); every other dangerous spawner was already far enough.

### 34.7 Performance (measured 2026-12-17, same browser and window, both versions back to back)
An uncapped render loop (3 runs of 4 s each, frames timed in the page) and the F3 profiler:

| View | Before (last commit) | After |
|---|---|---|
| Radim start view (hero 22.5, −26.5) | **76 FPS** (75.5–76.2), 503 draws, 543k tris; F3: 58–62 FPS, 505 draws, 673k tris, CPU 4.6 ms, GPU 12.9–13.3 ms (85 %) | **72.5 FPS** (72.2–72.7, **−4.6 %**), 540 draws, 581k tris; F3: 540 draws, 710k tris, CPU 4.7 ms |
| Lhota (hero 13.5, 82; before: the bare hill) | 84 FPS, 262 draws, 415k tris; F3: 263 draws, 546k tris, GPU 13.6 ms | **77 FPS**, 248 draws, 555k tris; F3: 250 draws, 686k tris, CPU 4.65 ms, GPU 14.4 ms |

- How it stays cheap: palisade logs (town ring and court enclosure, about 630) and lily pads are `ChunkedInstances`; houses,
  workshops, stalls, props, gardens, the wall-walk, stairs, ladders, bridges and the cart are merged into **one mesh per
  chunk** (`ChunkedMerge`); reeds and cattails are instanced per chunk; the moat water is one mesh per chunk. Inside the
  town the whole of Lhota costs about 65 draw calls ("village" in F3).
- The first build had the moat water and the reeds as single meshes whose bounds spanned the whole ring: from Radim they
  passed the frustum test and drew every tuft (Radim −9.7 %). Chunking them fixed it.
- The remaining extra draws at Radim (+37) come from the **reshuffled scatter** (rocks +8, vegetation +4, their shadows),
  not from Lhota (one Lhota object falls in Radim's shadow box).
- **Reshuffle:** reshaping the hills and building the town change the terrain and draw from the one `rand` stream
  (deterministic), so trees, bushes and rocks across the map are placed differently from before (same rules, same
  density). Radim's buildings, fortification, NPCs and fixed objects are unchanged; the paths are re-planned (the routes
  south of the river changed), so their exact course may shift slightly.

## 35. World-size benchmark (`tools/worldbench.html`, `tools/worldbench.js`, `tools/worldbench-case.js`)

A standalone page (dev server: http://localhost:3000/tools/worldbench.html, or Esc menu → Debug → **World benchmark ↗**) that measures how the
game scales with the world's size. It changes nothing in the game: it imports the real modules and generates synthetic worlds. The user runs
it on their own machine (a normal, visible browser window, plugged in): the numbers depend entirely on that machine.

- **Sizes:** area multiples 1×, 2×, 4×, 9×, 16×, 25× of today's 256 × 256 world; the side is rounded to the 32-unit chunk: 256, **352
  (1.89×)**, 512, 768, 1024, 1280. **Spustit test** runs all six in modes A and B and the 1× in C (13 cases); **Rychlý test** only 1×, 4× and 16×. Run length 60 s
  (20 s and 8 s for checks). The modes can be chosen; mode C has only the 1× case.
- **One case per page load.** The queue lives in `localStorage['worldbench.plan']` (never the game's save key). The page
  `worldbench.html?case=N` waits up to 25 s for the previous case's memory to be freed (same-site reloads keep the process), scales
  `CONFIG` (`scaleConfig`) and only then imports `worldbench-case.js`: every game module reads the world size when it is first evaluated.
  It stores the result and reloads itself for the next case. A case found still "active" on load crashed (out of memory) or was reloaded:
  it is recorded as failed and the queue goes on. **Stop the benchmark** ends the queue (the results so far are kept).
- **Same density per area** (`scaleConfig` + the case module): the layer set stretches with the world (`world/landform.js` reads it at
  `CONFIG.world.size`), and the placement densities (§3.1) are per area already, so trees, bushes, grass, flowers, rocks, rock-face
  details and shore tufts follow by themselves; `scaleConfig` scales only the sandstone towers and fallen blocks × area and moves
  Lhota's settlement marker with the stretched map (the sites' places come from the layer set's `vectors.json`). **Rivers:** the missing river
  length is carved into the heightmap edge to edge (valleys widen with the height they cut through, a walkable ford every ~140 units).
  **Towns:** round(area) − 1 copies each of Lhota and Radim on dry, not too uneven sites: the heightmap patch (paths included) is copied
  at an integer offset and blended in, the objects are cloned (own geometry buffers; instanced meshes share their template; fire-pit
  lights left out), the walk-grid cells copied, the patch kept free of rocks and trees. **Spawn points:** offsets from Radim stretch with
  the map, plus round(area) − 1 copies of each at random places. The benchmark's own choices use their own seeded stream, so the game's
  derived streams are untouched. The content row counts the placed trees, bushes and grass (placement records). Paths are planned only between today's points.
- **Mode A "as now":** the whole world at startup in the game's boot order. **Mode B "chunked"** (prototype): the world data is still
  generated whole (heightmap, shores, walk grid, placement); meshes exist only in the **64 × 64 chunks within 2 chunks of the hero (5 × 5)**.
  Terrain chunks are built when their chunk loads and dropped on unload (the per-chunk copy of `buildTerrain`'s loop); all other world
  objects are added on load and removed on unload, disposing their GPU buffers (geometries and instance buffers by reference count, and
  materials no loaded object uses); at most 2 chunk loads per frame, one chunk of hysteresis. Entities outside loaded chunks are frozen
  (no update) and hidden. World-wide objects (the diorama edge) stay loaded. **Mode C "baked":** as A, but the world is loaded from `world/`
  (§38) instead of generated, the same content; bake it first. Reading the files (or in A and B the layers) is the group "World files".
- **Measured:** startup per step and per system (terrain, shoreline distance field, walk grid, map image + fog + minimap, vegetation and
  rocks, buildings, entities, shaders, first streamed chunks); JS heap (`performance.memory`, relative to the page start, approximate),
  a GPU-memory estimate (geometry and instance buffers in the scene, material and shader textures, the shadow map; the top consumers by
  system), the renderer's geometry / texture / program counts, the map canvases; a 60 s run after a 2 s warm-up: the hero glides along a
  loop through the world's four corners at 12 units/s (no path search), 20 provoked enemies are kept ahead of him (they chase with A*),
  everything else updates as in `main.js` (entities, spawners, smoke, vanes, banners, fire pits, ford, sky, camera, shadow camera,
  exploration, minimap); average FPS, 1 % low, CPU ms per frame (JS incl. render submission), GPU ms (`EXT_disjoint_timer_query_webgl2`),
  draw calls, triangles, max frame, frames over 50 ms, in mode B the longest streaming update and the chunk loads; one long A* path
  (¼ → ¾ of the world's width, to the reachable cell nearest the target) with the game's `findPath` (150 000-node cap) and uncapped,
  the walk-grid memory; the save: the explored mask after the run, fully explored, and the whole `gameState` as JSON.
- **Limits:** a case stops as **failed** when its load passes 60 s, the JS heap 1.5 GB, or the average FPS is under 25 (checked after
  10 s of the run, and at its end); the larger sizes of that mode are then skipped.
- **Results:** a table per mode (FPS cell green ≥ 55 / orange ≥ 30 / red, load cell green < 10 s / orange < 30 s / red; the size cell
  carries the worse), charts (FPS, load time, JS heap, GPU memory against the size, A and B), and a conclusion written from the numbers
  (largest playable size per mode, the first bottleneck and why, what would need to change). Saved through the dev server as
  `tools/results/worldbench_<date>_<browser>[_quick].json` + `.csv` (UTF-8 BOM, ";", decimal comma, CRLF) with the date, browser,
  GPU (`WEBGL_debug_renderer_info`), screen, refresh rate and power state; earlier runs can be shown again from the list.
- **Checks only:** a plan with `timerLoop: true` (set by hand in localStorage) drives the frames by a timer instead of
  requestAnimationFrame, so the page can be checked end to end in a hidden window; its FPS numbers mean nothing. `window.bench` holds the
  case's renderer, scene and entities for console debugging.
- **First observations (a hidden preview window, not meaningful as numbers):** the map image (world-sized canvas, 4 px per unit) and the
  shore-noise texture baked for the terrain shader (it grows with the area: about 0.4 GB at 25×) grow fastest; at 25× the game's A* hits
  its node cap on a half-world path; at 25× mode A updates ~1 000 entities every frame.

## 36. Balance test (`tools/balance.js`, `tools/balance-sim.js`, `tools/balance-worker.js`, `tools/balance.html`)

A Monte Carlo test of every weapon and armour against every enemy, on the game's own combat code (`combat/swing.js`, `defense.js`,
`skills.js`, `items/items.js`) and the data in `/data`, in Node without a browser (the same `fetch` shim as §29). It never writes
`/data`: proposed values are simulated next to the data as a second result set.

`node tools/balance.js [--n 500] [--sensN 150] [--workers N] [--seed 1] [--proposal [file]] [--reuse file] [--quick] [--no-extra] [--name x]`
- **Engine** (`balance-sim.js`, one copy per worker thread, `balance-worker.js`): the fight of §29 (Enemy.js AI, random order of
  the fighters every step, instant knockback, open ground, enemies start 9 units away and all attack) at **1/60 s**, a draw after
  **240 s**, plus: the hero's regeneration (`player.regen` after `player.regenDelay` s without a hit or a block), food (fed = the best
  food of every category: + its hpBonus to the max and current health, + regenBonus), animals' regeneration all the time, bandits none;
  armour sets, shields, dual wield; skill levels (every weapon skill and Blocking alike); **mounted** on the Válečný oř (speed ×
  speedMult, reach + `mount.reachBonus`, damage × (1 − damageReduction), the rider's radius, no knockback); **overrides** of any value
  of weapons / armor / enemies / foods / mounts / config.json (a number, or `*1.5`, `+1`, `-2`, `=0.3` relative to the data; row
  selectors `*`, `@natural`, `@animal`, `@human`). Every cell has its own random stream (a hash of its key and the seed), so a cell's
  numbers do not depend on the worker or the order, and the proposal set is simulated on the same rolls.
- **Matrix** (skill 25): armour sets starter (Prošívanice + Ovinky, no helmet), kožená, bronzová, železná, ocelová (head, chest, legs
  of one material) × the weapons of the armour's tier and one above (starter / kožená: Dřevěný kyj and bronze; ocelová: steel) ×
  every weapon type (sax, meč, sekera, bradatice, palcát, obouruční meč, obouruční sekera, válečné kladivo, 2× sax), one-handed
  with the shield of the armour's tier (Dřevěný up to bronze, Okovaný for iron, s ocelovou puklicí for steel) and without × hungry /
  fed × standing / hit&run (the hit&run of §29, backing off out of every enemy's reach measured to the hero's edge); the iron and
  steel sets also mounted. Against 20 scenarios: each bandit row, the armored bandit, 2 bandits (the pairs of §29 in turn), sheep,
  goat, cow, doe, stag, moose, boar, 1 / 2 / 3 wolves, bear, 1 / 2 spiders, Chřestinoh. 576 loadouts × 20 = 11 520 cells, up to
  `--n` fights each (**adaptive**: a cell stops after 40 fights when it won all or none).
- **Per cell:** win / draw / loss rate, mean fight length, kill time (± sd) of the won fights, health left when won (share and HP),
  damage taken per minute, landed hits and blocks per fight. **Class:** **zvládne** win ≥ 80 % and kill < 60 s; **nezvládne**
  win < 40 % or kill > 120 s or never won; **riskantní** otherwise. A cell's **score** for comparisons = 100 × win + 25 × win ×
  health left + 25 × win × (1 − kill / 120 s).
- **Analyses:** dominance within a tier (types best or tied within 5 points in the contested scenarios); tier steps (weapon, armour,
  both: median faster kill and less damage per minute, flagged < 15 % / > 60 %); shield vs two-handed vs two saxes; armour
  penetration (mace / warhammer against armoured and unarmoured targets); hit&run against standing per weapon; mounted against on
  foot; wildlife gating (the intended gear per animal, decided on the standing fight: yes ≥ 50 % of the types zvládne, no ≤ 25 %;
  hit&run is shown apart and marked "bypass" where it beats a no-gate, because an attacking enemy steps in only at walkSpeed × 1.4);
  food (fed vs hungry, and fed against the next gear tier); economy (loot sold at `trade.sellRatio`, bandits' gear at
  `loot.equipmentChance`, the best weapon type and tactic of the level, a farm cycle = kill + healing + 20 s, limited by the respawn of all of that kind in the world; minutes to
  afford the next gear level); skill progression (fights to weapon skill 25 / 50 and Blocking); analytic damage per second and
  damage per enemy hit (exact expectation of the formulas). **Sensitivity:** skill 0 and 50, and 32 one-parameter changes (heldMoveMult,
  holdLimit, armorPen, animal toughness / regen / naturalAR, armorK, hero regen and health, bandit damageScale, baseHit, recovery,
  blockedDamage, animal attack damage, reach, dual wield damage) on a subset of 1 440 cells.
- **Proposal file** (`tools/balance-proposal.json`): `{ findings: [{ severity, title, text }], changes: [{ table, id, column, to, why }] }`;
  `--proposal [file]` (the flag is needed also for the default file) simulates the whole matrix again with those values; the report compares the two (class changes, gating, tier steps,
  dominance, food, mounted, hit&run, economy). `--reuse` takes the data set from an earlier result file of the same `--n` / `--sensN` / `--seed`.
- **Output** in `tools/results/`: `balance_<date>[_name].json` (every cell of every set and every analysis), `.csv` (every cell of the
  data, proposal and skill sets; UTF-8 BOM, ";", decimal comma, CRLF), `.md` (the written summary). **`tools/balance.html`**
  (parchment style of tables.html, code in `balance-view.js`): the run list from the dev server (`GET /api/results?prefix=balance_`)
  or a file from disk; a heatmap of loadouts × enemies (green / orange / red, the win rate in the cell, details on hover; filters:
  armour, weapon tier, weapon, shield, tactic, food, skill, enemy group; Data / Proposal / Δ), and tabs with the analyses as tables and charts.

## 37. Map layers and the map editor (`layers/`, `tools/mapeditor.html`, `tools/mapeditor/`, ARCHITECTURE-WORLD.md §3)

Migration step 2 of the large world. The baker makes `layers/` into `world-map/` (§38), which the game does not load yet; its own 256
test world comes from `layers-test/`, a layer set in the same format (§3.1). (Step 2 left the test world unchanged: the regression check §19.8,
2026-12-21, every data, scene and shader hash identical to step 1, the 12 views within the ±1 GPU noise.)

### 37.1 The layer files (`layers/`, format in `layers/README.md`)
- **World coordinates of the large world**: origin at the top-left corner of the novel's map (`reference/mapa.jpg`, local only, not
  committed), x east, z south, **2048 × 1472 units** = 32 × 23 screens of 64 units. The map image covers exactly the whole world.
- **Raster layers**, 1024 × 736 px (1 px = 2 × 2 units), 8-bit PNG: `elevation.png` (grey, 0 = 3 units … 255 = 40), `relief.png`
  (grey, smooth … rugged), `forest.png` (RGBA = deciduous, spruce, Scots pine, birch), `ground.png` (grey palette index 0–9: meadow,
  field, heath, marsh, sandstone, grey rock, sand shore, red rock, volcanic rock, snow zone), `clear.png` (grey, keep clear). A missing
  file means all zero; the editor creates it on the first save.
- **`vectors.json`**: rivers (points `[x, z, width, depth]` in the flow direction, `class` major / stream, optional `gorge`), lakes
  (polygon, `level`, islands with `height`, reeds), ridges (points `[x, z, height, width]`, `profile` ridge / plateau, `cliffs`), roads
  (`via`, class road / path / track), `autoRoads`, crossing overrides (`ford`, `bridge`, `stoneBridge`, `none`), `mainRoads` by site ids, `navRules` (barrier polygons with
  `minHeight` / `toWater` / `gates`, `mustConnect`, `separate`), peaks, sites (`prefab` village / town / rocktown / lumbercamp / charcoal with a form for its params, `name`, `x, z`, `rot`,
  `params`), spawn zones, spawners, labels. Ids are stable strings. Written compactly (short objects and every point on one line) so
  git diffs stay readable; unknown keys are kept.
- **`project.json`**: world size, `pxPerUnit`, the background path, `region` (the first region, x 704–1600, z 512–960), `snowLine`,
  `maxHeight`, `bakeDefaults`. Optional for the baker: `elevationBase` (3), `elevationBlur` (12), `bake.precision` (§38.2).
- The PNGs are committed (authored data, not game graphics). `layers/backup/` (the dev server's backups) is ignored by git.

### 37.2 The editor (`editor.bat` → http://localhost:3000/tools/mapeditor.html)
- **Code** (`tools/mapeditor/`, ES modules, no three.js): `format.js` (the format: sizes, layers, ground classes, vector kinds,
  defaults, ids; no DOM, so the baker can import it), `png.js` (our own 8-bit grey / RGBA PNG encoder and decoder with the zlib passed
  in: `CompressionStream` in the browser, `zlib` in Node; a canvas would premultiply `forest.png`'s alpha and lose R / G / B where A is
  0), `raster.js` (layer data, colour ramps, brush, fill, stroke undo diffs); `png.js` now lives in `src/worldgen/png.js` (re-exported here), `model.js` (feature access, new features, compact JSON),
  `geom.js`, `view.js` (camera and Canvas 2D drawing), `preview.js` (height field + hillshade), `checks.js`, `props.js` (the Selection
  panel), `sliderField.js` (a slider with number fields), `io.js` (load / save), `main.js` (state, tools, input, panels). `window.mapEditor` is a debug handle.
- **View**: pan (right / middle drag, Space + drag, the Pan tool, or drag on empty ground with Select), zoom at the cursor (wheel,
  0.12–32 px per unit), the 64-unit screen grid with screen numbers (darker every 4 screens = a 256-unit bake region), the first
  region's frame, a scale bar in units and miles (393 miles / 2048 units). `0` = whole map, `1` = first region. The view, layer looks,
  brush and draw options are kept in `localStorage` (`mapeditor.ui`).
- **Layers panel**: the background (`project.background`, opacity; a file picker when it is missing), each raster layer (active =
  painted, visibility, opacity, colour ramp: hypsometric / bands every 16 / grey / heat for elevation), the hillshade preview, and the
  visibility of each vector kind, names, grid and region frame.
- **Raster tools** on the active layer: **brush** (size 2–200 units, hardness, strength; add / subtract / set / smooth; Shift = the
  opposite mode; one stroke covers a pixel at most once, so holding still does not pile up paint; on `ground` the brush paints the
  chosen class with a dithered soft edge, Erase = meadow, Smooth = majority filter), **fill** (4-connected flood fill with a tolerance),
  **pick** (eyedropper into the brush). Forest: one type (channel) or all. Undo / redo: 100 steps shared with the vectors; a raster
  step stores the changed rectangle before and after.
  Every slider of this panel (size, hardness, strength, value, the fill's tolerance) has a **number field** in sync with it: Enter or
  leaving the field confirms (so does a click on the map, before it paints), out-of-range numbers are clamped, "," and "." both work, ↑ / ↓ = one step, with Shift ten. On Elevation
  the value has a second, linked field, the height in the game (3–40 u; one raw step is 0.15 u, so a typed 16 becomes raw 90 = 16.1 u).
  The editor's shortcuts are off while a field has the focus (except Ctrl+S).
- **Vector tools** (Draw): river, ridge, road (line: click points or hold and trace; Enter / double-click / right-click finishes;
  Backspace removes the last point; road points snap to a site centre), **main road** (its points go through sites by id, or lie in the open; they
  follow a site that moves or is renamed), **nav check** (two ends: must connect, or separate unless by the ways named), lake, island (must start inside its lake), spawn zone,
  barrier (polygons), site, peak, label, crossing, spawner (one click places it and focuses the name field: the trace helper for the
  ~90 settlements). **Select**: click a point, vertex, line or area; drag vertices and points; Ctrl+click on a line inserts a vertex;
  Delete removes the vertex, or the feature when no vertex is selected; the selected river / ridge vertex has a **width handle**
  (dragged relatively; it keeps ≥ 16 px from the vertex). A renamed feature whose id was a placeholder or came from its old name gets
  the id of the new name (Brod nad Šumnou → `brod-nad-sumnou`).
- **Real towns** (the Site tool, `tools/realTowns.js`): picking one of the six towns sets prefab, name, id and the planned params (ARCHITECTURE-WORLD.md
  §9.2); only the click for its place is left, then the tool goes back to Select. A town on the map already (found by its id or its name) is marked ✓ and
  cannot be picked again until it is deleted. Vyrmasey's `style: "lake"` has no look of its own yet (§8.0.5), its gates are left to the seed.
- **W / H of rivers and ridges are per point** (`DIMS` in `model.js`: a river's width and depth, a ridge's height and width). The tool panel's
  values are only "Výchozí pro nové body": a point gets them **when it is placed** and later changes there do not touch it (until
  2026-12-28 they were read once at the end, so the last values overwrote the whole line). Continuing a line takes over the values of its
  end. With a point selected the panel edits only that point; with the whole line selected it has "Nastavit celé řece" / "Nastavit celému
  hřebeni" (an empty field = no change) and, for a river, "Plynule od pramene k ústí" (linear by the length along the line, rounded to 0.1),
  both only by their **Apply** button. The selected line, and one being drawn, shows W / H at its points (labels that would overlap are left out: zoom in).
  A click on the map and Ctrl+S confirm the field being typed first.
- **Selection panel**: a form per kind (river: name, class, gorge range, reverse flow, continue at the mouth / source, width and depth
  (above); ridge: profile, cliffs, height / width; site: prefab and its params from ARCHITECTURE-WORLD.md
  §9.2 plus the params as JSON; spawner: type, count, an optional owning site; spawn zone: the animals and how many groups of each; barrier:
  its gates, picked from the sites, roads and crossings or as a point on the map; …). The right column also has the village links (`autoRoads`) as a
  form, and them, `mainRoads` and the nav checks as JSON.
- **Preview**: a guide height field like the baker's pass 1 (elevation mapped to 3–40, a Gaussian of σ 12 units, fBm by relief,
  ridges and plateaus along their polylines, peaks as rounded cones, lakes flat with islands), shown as a hillshade lit from the
  north-west; recomputed 0.5 s after a change. The status bar shows every layer's value and the preview height under the cursor.
- **Checks** (after every change; click one to jump to it): duplicate / missing ids; a river that **climbs** more than 1 unit of guide
  height against its flow (arrow on the map); a river whose last point is not in a lake, on another river or at the map edge; a bad
  gorge range; islands outside their lake; sites outside the world, unnamed or overlapping (footprint radius by prefab and size); roads
  whose ends reach no site or road; every drawn road × river crossing with the automatic choice (bridge on a major river ≥ 6 wide,
  otherwise a ford; at a gate its bridge) or its override; a work camp's access road: "stays on its own bank and joins …", or an **error** when nothing can be reached there (§8.0.10); references to unknown site ids, roads or crossings; spawn zones without animals.
- **Bake** (`bakePanel.js`): **Bake region** (then click one of the 256-unit regions) and **Bake all** bake the saved map into `world-map/` through
  `POST /api/bake` with a progress bar (unsaved changes are saved first, after a question). The result lies over the map: the baked ground
  with hillshade (opacity; regions baked earlier than the rest are dimmed), the roads as they really run (violet) and the crossings (F ford, B
  bridge, S stone bridge), and the baker's remarks, which jump to their place. Whether it is up to date with the saved map is shown.
- **Saving** (Save / Ctrl+S, only the changed files; a warning before leaving with unsaved changes): `PUT /api/layers/<file>`
  (§28.5). A file changed on disk since it was loaded asks before overwriting. Without the dev server the editor is read-only; with
  an outdated one (started before `tools/devserver.js` changed) a red bar asks to restart it.
- **Not yet**: "Play here" (the game loads the large world from step 6 on).

---

## 38. The baked world (`tools/bake/`, `src/worldgen/chunkFormat.js`, `baked.js`, `src/world/bakedWorld.js`, ARCHITECTURE-WORLD.md §2)

Migration step 5. The game no longer generates its world: `node tools/bake/bake.js` makes it once from the layer set (`layers-test/`) and
writes it as files into `world/`, and the game loads them (all 16 chunks at start; streaming is step 6). `world/` is never committed:
`spustit.bat` bakes it when it is missing or out of date, GitHub Actions bakes it for the deployed game.

### 38.1 The baker (`tools/bake/bake.js`)
- `node tools/bake/bake.js [--layers <dir>] [--out <dir>] [--region rx,rz …] [--workers N] [--exact | --compact] [--force] [--status [--json]]`.
  Without options: `CONFIG.world.layers` → `CONFIG.world.baked`, nothing when it is up to date. `--status` only says so (exit code 0 / 1).
- **One pipeline** (`src/worldgen/pipeline.js`): the passes of §3.1 as functions of one state `W` (`createWorld`), run by the baker, by the game
  with `?generate`, and by the checks. What the site builders used to mark in the walk grid while building now comes from the plans
  (`sites/marks.js`, `rocktownLayout.js`, `fordStones.js`, `worldgen/reeds.js`): the baker needs no three.js. New passes: `autoRoads.js`
  (village links, §37), `navRules.js` (barriers), `spawnZones.js` with `habitat.js` (§38.4).
- **Worker threads** (`pool.js`, `worker.js`; default: cores − 1, at most 8): the arrays lie in shared memory; passes by rows, placement by
  chunks, the region files one by one. Marks are applied in a fixed order, so the number of workers changes nothing.
- **Incremental**: the whole world is always generated (a road or river may cross many regions; it is the quick part), and a region's file is
  written again only when what goes into it changed: `bake-cache.json` keeps a key per region, a hash of its fields with a margin of 16
  units, its objects, crossings, rock and the generator's code. `--region` writes only the named regions; the others are marked
  `stale` in the index when they would differ.
- **Up to date?** (`inputs.js`): the index holds hashes of the layer files, of the configuration the generator reads (`genConfig`: `src/config.js`
  and `data/`, without what only the game uses) and of the code (`codeFiles`), and the files' sizes; `verify.js` also compares the checksums.
- **Tests**: `node tools/bake/test.js` (about 25 s) on a layer set made by `testLayers.js` (512 × 448, four regions, every prefab and param,
  all nav rules, zones, a stream, a lake): 1, 2, 3 and 8 workers give the same bytes; a bake after a change = a full bake; region by region = a full
  bake; the files read back give the same world; `verify.js` finds what is broken on purpose.

### 38.2 The files
- `index.json`: format, precision, seed, the hashes, size, project and vectors, sites with their chunks, roads, crossings, labels, spawn points, the
  problems found, the regions (`file, bytes, hash, stale`), `plan` (the hash of the sites' plans). No date in it: the same inputs give the same bytes.
- `regions/r_<rx>_<rz>.bin`: 4 × 4 chunks of 64 units, each a deflated record of sections (`chunkFormat.js` has the exact layout): the heights,
  the water level, path / road / forest masks, colours, rock weights, the refined shore cells, shore distance and reeds, walk flags
  (blocked, occupied, water, ford, roomy, bridge), the rock faces' vertices, the placed objects, site and spawn indices.
- `coarse.bin`: heights and water every 4 units, the elevation layer, and the ground under the sites from before their stamps.
- `preview/r_<rx>_<rz>.png`: 1 px = 1 unit, the ground colours with hillshade, for the map editor; not deployed. Our own PNG writer (`worldgen/png.js`).
- **Precision** (`project.json` `bake.precision`, or the option): `exact` (the test world: every number as generated, 2.8 MB) or `compact` (the
  default: 8 / 16-bit; heights in 1/256 unit; the test world 0.75 MB). In compact a field is rounded as soon as it is final, so the later
  passes and the checks see the rounded world.
- **Not stored**: grass, flowers, tufts and pebbles (drawn at load from their streams); the sites' geometry. The sites are planned again at load by
  the same code on the kept ground; `plan` proves the plans are the baker's (a browser whose `Math.sin` rounds otherwise would
  be reported in the console).

### 38.3 Loading (`world/bakedWorld.js`, `world/landform.js`)
- `<html data-world="baked">` makes the game load `CONFIG.world.baked`. **`?generate`** makes the world from the layers as before, **`?world=<folder>/`**
  loads another folder. The tools' pages and Node generate, unless they set `CONFIG.world.fromBaked`.
- **Missing, outdated, partly baked or damaged**: the loading screen says which, why and what to do (`spustit.bat`, or `node tools/bake/bake.js`), and the
  boot stops. With the dev server there is a **Bake it now** button. The browser compares the configuration's hash itself; whether the
  layers or the generator's code changed only the dev server can tell (`GET /api/bake`).
- **The same world**: the regression check (§19.8), 2026-12-22, against the last commit: the baked and the `?generate` world have every data, scene
  and shader hash identical, the 12 views within the ±1 GPU noise.
- **Measured** (2026-12-22, 20 cores, app preview): bake 1.3–2.3 s with 8 workers (nothing to do: 0.2 s), 2.77 MB in `world/`; the game's load
  (page to `window.game`, 4 runs each) 2.72–2.91 s generated, 2.21–2.36 s baked.

### 38.4 Spawn zones and nav rules
- **Zones** (`vectors.json` `spawnZones`, groups per 64 × 64 units by enemy kind) become spawn points with stable ids per chunk; what a group is
  (count, habitat, spread, wander, whether it may stand near a settlement) is `spawning.groups` in `data/config.json`. The centipede is refused outside a
  Hvozd and the rock town. The points are in the index and checked; the game does not use them yet (step 7), its own come from `spawners.json`.
- **Barriers** block the cells steeper than 0.5 or above `minHeight` inside their polygon, but for their gates. **mustConnect** and **separate** are checked
  by `verify.js` on the walk grid, on foot and mounted.

### 38.5 The check (`tools/bake/verify.js`)
`node tools/bake/verify.js [--world <dir>] [--quiet]`: index against files, sizes and checksums, the read-back walk grid and objects; roads, gates and crossings; nav
rules; road-joined sites; spawn points; then every site as in §8.0.4, on the baked ground. Exit code 1 on a failure.

### 38.6 Deploy (`.github/workflows/pages.yml`, `tools/pages.js`)
On a push to `main`: parse check → bake → verify → `tools/pages.js` (refuses without `world/`; leaves out `preview/` and `bake-cache.json`) → Pages. No cache
between runs: a whole bake takes seconds.
