# Bohemian Diorama: Design Document

The state of the game as currently implemented (`index.html` + the ES modules in `src/`). Every number below comes from the `CONFIG` object in `src/config.js`, or from the code that uses it. "Measured" marks a value read from the running game.

---

## 1. Concept and setting

- **What it is:** an isometric, low-poly exploration prototype set in the **early medieval Czech countryside (9th–10th century)**: mixed forests, meadows, a wooded sandstone upland, a winding river with a bridge and a ford, a small lake, and one fortified village with a princely court.
- **Look:** a flat-shaded **"toy diorama"**. The world is a square tile with earthy sides and floats over a sky gradient.
- **What the player does:** a single hero (an early medieval warrior with an axe and a round shield) explores the world, walks by clicking and fights on the move with a **swing timer** (§20): a group of bandits camps at a forest edge east of the village, and straw training dummies stand outside the ditch. The game can be saved and loaded (§19). There are no quests or items yet, but the architecture for them is in place: a central game state, an entity system with an NPC placeholder, and a versioned save format (§19).

---

## 2. Technical constraints

| Constraint | Implementation |
|---|---|
| ES modules | `index.html` holds only the import map, the HUD/loading markup, the CSS and one `<script type="module" src="src/main.js">`. All code lives in native ES modules under `src/` (§2.1), loaded directly by the browser. |
| No build, no npm | three.js **r187** (`three@0.187.0`) from jsDelivr via an import map. The only addon is `BufferGeometryUtils.mergeGeometries`. |
| No assets | No image files, models or fonts. All geometry is built in code and colours are vertex colours. The only texture is the **shoreline distance field**, a `DataTexture` computed in code at startup (§5.1). Procedural GLSL adds detail on the rock faces, the shore zones and the reed sway. |
| Deterministic | A seeded `mulberry32` RNG (`seed: 9031`) and hash-based value noise, so the world is identical on every reload. Generation order matters: changing the order of the build calls changes the world. |
| Pixel ratio | `min(devicePixelRatio, 2)`. |
| Render loop | `renderer.setAnimationLoop` with `THREE.Timer`, connected to the document, and a delta clamped to [0, 0.1] s. |
| Shadows | `PCFShadowMap` with `shadow.radius = 3`. three r187 removed `PCFSoftShadowMap`. |
| Poly budgets | Tree ≤ 300 tris, rock ≤ 80, bush ≤ 60, house ≤ 800, princely long house ≤ 3,000, outbuilding ≤ 600, Scots pine ≤ 250, sandstone tower about 60–80 per layer (a 4-lobe massive block ≈ 2,500), reed tuft 18, cattail ≈ 50. |
| Target | 60 fps on a mid-range laptop. **Not verified:** the preview browser used during development throttles rendering. The HUD shows live fps, draw calls and triangles. |
| Debug | **F3** toggles debug mode (§19.5). `window.{renderer, scene, camera, hero, dummies, findPath, groundY, PATHS, GATES, FORD, TOWN, ringInfo, heightAt, isFree, cellOf}` and `window.game = { gameState, entities, player, saves, menu, debug, fx }` are exposed for console checks (`hero` is the Player entity, `dummies` the Dummy entities). |

Running it: serve the project folder over HTTP (`npx serve`, or any static server that sends `.js` as `text/javascript`) and open the printed localhost URL; internet access is needed for the CDN. Opening `index.html` straight from disk (`file://`) does **not** work, because browsers block ES-module imports from `file://`. During development a small PowerShell static server with JS MIME types was used (`.claude/launch.json`, port 8765). GitHub Pages serves the same files unchanged.

### 2.1 Code structure (ES modules in `src/`)

Every module exports plain functions/constants/classes and imports exactly what it uses; there are no globals besides the debug handles on `window`. World data (heightmap arrays, shore distance field, walk grid, layout objects) belongs to the module that computes it and is imported explicitly by its readers. Data that changes during play lives in the one `gameState` object (§19.1). Runtime handles are passed explicitly: builders that add meshes take `scene` as their first argument (`buildTerrain(scene)`, `buildVillage(scene)`, `ChunkedInstances.build(scene)` …), and input and debug mode get a small context object `ctx = { renderer, scene, camera, entities }` (`entities` is the EntityManager).

| Folder / file | Contents |
|---|---|
| `main.js` | Entry point: renderer and scene, the **boot sequence** (fixed order, see below), the player and dummy entities, save system, menu, debug mode, hotkeys, debug handles on `window`, the game loop. |
| `config.js` | `CONFIG`: every constant (sizes, colours, counts, layout, seed). |
| `utils/random.js` | `mulberry32`, the single world stream `rand`, `rr`, `pickR`. |
| `utils/noise.js`, `utils/math.js` | `hash2`, `vnoise`, `fbm`; `clamp`, `lerp`, `smooth`, `angDiff`. |
| `utils/geometry.js` | `M4`, `paint()` (one colour per face baked into vertex colours), `merge`, `jitter()`. |
| `world/constants.js` | Palette `C` (THREE.Color per `CONFIG.colors` entry) and world aliases (`W`, `TER`, `HALF`, `LAY`, `VIL`, `WL`, `NX`, `VX/VZ`, `polar`). |
| `world/materials.js`, `world/chunks.js` | Shared vertex-colour material `matVC`; **chunks** (`ChunkedInstances`, `chunkOf`). |
| `world/layout.js` | River polyline, lake and reed-bed frame (`reedInfo`), ridge, crossings (`BRIDGE`, `FORD`), rock town, houses, court, fortification ring (`ringInfo`, `GATES`). |
| `world/heightmap.js` | Heightmap, faceted `heightAt`, refined shore cells, path/river/forest masks. |
| `world/paths.js` | Path planning (slope-aware A*) with cut & fill. |
| `world/shoreline.js` | Shore distance field (`computeShore`, DataTexture) and the CPU mirror of the bank-edge noise (`bankEdge`). |
| `world/terrain.js` | Terrain colours and chunked terrain mesh; diorama skirt. |
| `world/rockFaces.js` | Large rock faces: masks, Voronoi features, displaced meshes, decoration. |
| `world/water.js` | Water planes and the wave-time uniform. |
| `world/rocks.js`, `world/sandstone.js` | Grey boulders, outcrops, fallen blocks (`buildRocks`); the sandstone rock town (oval-lobed towers). |
| `world/village.js`, `world/court.js`, `world/bridge.js` | Houses, smoke, palisade and gate towers, props, fire, dummy meshes (`buildVillage`, `dummySpawns`); princely court and banners; the bridge. |
| `world/ford.js`, `world/reeds.js` | Ford (stones, foam rings, wading splashes); lake reed bed. |
| `world/vegetation.js` | Forest mask (`computeForest`) and all instanced vegetation. |
| `world/sky.js`, `world/lighting.js` | Birds and clouds (they feed the cloud-shadow uniform); sun + hemisphere light, `SUN_DIR`, shadow-frustum follow. |
| `shaders/` | Shader injections: `cloudShadow.js` (all lit materials), `shore.js` (terrain shore zones), `rock.js` (rock faces), `water.js` (waves, ford/reed shallows). The reed sway shader stays next to the reeds in `world/reeds.js`. |
| `nav/grid.js`, `nav/ground.js` | Walk grid (`blocked`/`occupied`, `markRect`, `finalizeGrid`, `nearestFree`); walkable height (`groundY`, bridge deck, ford zone). |
| `nav/astar.js`, `nav/pathfinding.js` | Generic grid A* with a min-heap; hero `findPath` with string pulling. |
| `hero/` | `model.js` (the character model for the hero and enemies: `buildCharacterModel`, weapon meshes `setWeaponModel`, silhouette, hit flash, `animateCharacter` with the upper / lower body split), `movement.js` (`updateHeroMovement`: walking, wading, slowed while swinging), `effects.js` (straw bursts, click marker). |
| `combat/` | `swing.js` (swing-timer rules, reach, hit chance, hit resolution, free swings, weapon lookup), `fx.js` (target ring, swing-timer ring, whoosh, damage numbers, health bar, camera shake). |
| `state/` | `gameState.js` (the central state, `replaceGameState`), `save.js` (save format, version, migrations, localStorage, file export/import), `session.js` (`createSaveSystem`: save, load, new game, autosave, load on start). |
| `entities/` | `Entity.js` (base class), `EntityManager.js`, `Fighter.js` (base of the hero and enemies), `Player.js`, `Enemy.js`, `Dummy.js`, `NPC.js` (placeholder), `spawns.js` (`spawnEncounters`), `types.js` (factories for entities recreated from a save). |
| `utils/events.js` | `createEmitter`, `combatEvents`. |
| `ui/` | `messages.js` (short on-screen messages), `menu.js` (the Esc menu). |
| `debug/debug.js` | Debug mode (F3): panel, walk-grid overlay, hero path line. |
| `camera/camera.js` | Isometric camera rig (`createCameraRig`, `updateCamera`): follow, zoom, resize, fog. |
| `input/input.js`, `input/keys.js` | Mouse handling and picking (`setupInput(ctx, pickTargets, opts)` returns the per-frame update; debug teleport); keyboard shortcuts (`setupHotkeys`). |

**Boot order (must not change — every step draws from the one seeded `rand` stream):** lighting, camera → `buildHeightmap` → `planPaths`, `computeForest` → `computeShore` → `computeTerrainColors`, `computeRockFaces`, `buildTerrain`, `buildRockFaces`, `buildWater` → `buildRocks`, `buildVillage` → `buildBridge`, `buildFord`, `buildReeds` → `buildVegetation`, `finalizeGrid` → `buildSkyLife`, `new Player(scene)` (builds the hero model). After that, nothing draws from the world stream during generation: the player, dummy and bandit entities are created (`spawnEncounters` finds the camp without `rand`), the save system starts and a stored save is loaded (§19). Module top-level code never draws random numbers, so import order does not affect the world. Runtime effects (straw bursts) still draw from `rand` after generation, which cannot change the world; hit rolls, damage rolls and enemy AI use `Math.random`.

---

## 3. World size and coordinates

- **World:** `256 × 256` world units, centred on the origin (x and z from −128 to 128). At the default zoom it is about 5.5 × 5.5 screens.
- **Map positions in `layout`** are **fractions of half the world size**, so changing `world.size` rescales the whole map. Object sizes (houses, trees, ring radii) are in world units.
- **Grids:**
  - Terrain mesh: 1.0 units per cell (256 × 256 cells). Cells within 2.2 units of a shoreline are **4 × 4 finer** (0.25 units); steep rock cells are swapped for rock faces. Measured: about 215k terrain triangles in total.
  - Shoreline distance field: 0.5 units per sample (513 × 513).
  - Walk grid: 1.0 units per cell.
  - Path-planning grid: 2.0 units per cell.
  - Chunks: 32 units (8 × 8 chunks).
- **Height range:** 0–18.5. Water level is fixed at **2.0**.
- **Edges:** the skirt walls go down to y = −5. Where water meets the edge, a turquoise "glass" band shows in the skirt.

---

## 4. Topography

The heightmap is 5-octave fBm (`noiseScale 0.011`), with **hand-placed landforms** from `CONFIG.layout` applied in this order:

| Landform | Rule |
|---|---|
| **Meadow plains** | `4.6 ± 2.5` from fBm, plus fine detail noise (about 3–7). |
| **Upland ridge (north)** | Boundary line at z ≈ −0.46 · half, with a sine wave. The slope width alternates between **cliffs (5 units)** and **gentle slopes (24 units)**. The top is 12–18.5, and the ridge is wooded. |
| **Three rounded hills** | Cosine-bell profile with a small flat top: (0.31, 0.48) 9 high, **with a hilltop clearing**; (−0.2, 0.69) 7 high; (0.72, 0.55) 6.5 high. |
| **River valley** | Within 34 units of the river, the valley floor drops from 4.0 (east, upstream) to 2.6 (at the lake). The channel is half-width 3.2 with sloped banks and a bed at 0.6. |
| **Lake basin** | At the lowest point (−0.64, 0.406), radius 0.133 · half with an irregular shoreline. The surroundings slope down to 2.6 and the bed is at 0.2. |
| **Reed shelf** | On the meadow side of the lake (`reeds.angle` 215°, toward the north-west), a shallow shelf about 10 units along the shore (`length` 13 including the fades at both ends). It reaches 3–5 units into the lake (the reach varies along the shore with noise and shortens toward the ends). Its depth grows from 0.15 at the shore to 0.55 at its outer edge, then it drops to the normal lake bed. On land it forms a gentle, low mudflat bank. |
| **Village terrace** | Flat at 6.4 within a radius of 30, tilted 0.02 toward the river, and blended out over 16 units. |
| **Ring earthworks** | The rampart and ditch are dug into the heightmap (see §8.2). |
| **Ford** | The river is 2.4 wider there, the bed is raised to 1.6 (water 0.4 deep), and the banks are widened by 2.5 so they slope gently into the water. |
| **Levelled pads** | Every house, the garden, the court (raised +0.35), its courtyard and its outbuildings are flattened. |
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
7. **Slopes:** bare dirt `#8A7558` from slope 0.42, then rock from 0.62. Rock is **grey** (`#8E949B`/`#A9AEB3`) everywhere except the rock-town forest, where it is **sandstone** `#B5AC9A`. Path cuttings and river banks stay earthy, never rock.
8. **Rocky patches** on ridge tops above height 14.5.
9. **River and lake beds** (vertex colours under water): gravel `#9A968A` → `#6C685F` by depth, lighter and pebbly at the ford. Near the shore, the shader redraws the bed per pixel (§5.1).
10. Only **±4.5% low-frequency brightness** noise, and slightly wavy borders.

### 5.1 Shorelines: one fixed rule, by distance
Every shoreline (river, lake, ford) uses the same zones, in this order away from the water. The order never changes or mixes:

| Zone | Distance from the water edge | Colour |
|---|---|---|
| 1. Water | < 0 | bed under the water plane |
| 2. Wet dark mud | 0–0.5 (continues 0.25–0.75 under the water, then the bed) | `#4F3E2E` |
| 3. Muddy bank | 0.5–1.5 | `#6E5640` |
| 4. Damp dark green | 1.5–3 | `#5E8F35` |
| 5. Grass / meadow | > 3 | vertex colours |

- **Distance field:** at startup, the faceted surface is traced at the water level with marching squares on a 0.5-unit grid. Each sample gets its distance to the nearest contour segment (signed: positive on land), clamped at 6 and blurred twice with a 5-tap binomial kernel. The result goes into a 513 × 513 RGBA `DataTexture` (R = distance mapped from [−4, 5], G = reed-shallows mask, B = path mask).
- **Shader:** the terrain material (`matTerrain`, `shoreShader`) samples the texture **per pixel**, so zone borders are smooth curves, not triangle zig-zags. Neighbouring zones blend with `smoothstep` over 0.4 units (±0.2).
- **Width variation (water side):** only one very low-frequency noise (scale 0.025) scales all zone widths together by at most ±20%. Zone borders are also forced at least 0.7 and 1.0 apart, so the order holds and no isolated patches appear. The mud zone is up to 1.9× wider next to the reeds. Paths show through the damp-green zone a little.
- **Brown bank ↔ green border** (`terrain.shore.edge`), the only irregular border. The water → wet-mud edge stays the plain distance rule.
  - **Offset:** the border is moved by noise in a domain-warped space (warp ±2.2, scale 0.11) at two scales: **medium** (wavelength about 6, ±0.6) for bays and tongues, and **fine** (wavelength about 0.8, ±0.15) for a ragged edge. It no longer runs parallel to the water. The border always stays at least 0.1 + its blend half-width outside the wet-mud blend, and the damp-green outer border is pushed out beyond it, so the zone order holds.
  - **Variable blend width:** a low-frequency noise (scale 0.07) sets the transition from crisp (about 0.2 total) to a soft gradient (about 1.5).
  - **Inside the transition band only** (its blend width + 0.5 on each side, never touching the wet mud): small grass patches reaching into the bank and bare-mud patches reaching into the green, from noise thresholds (0.68–0.74, scale 1.6). In soft places the middle of the gradient turns olive-brown `#6F6A3E`.
  - All of this is per pixel in `shoreShader`. `bankEdge(x, z)` mirrors the same maths on the CPU (the value noise hash with float32 emulation), so vegetation follows the drawn border.
  - **Vegetation:** grass density scales with the green fraction (35% on grass patches, ramping to full beyond the transition), so it is zero on the bare bank. Flowers start only beyond the transition. 260 single small grass tufts and 320 small grey pebbles are scattered on the brown bank within 0.9 of the border (never on wet mud, paths or the reed bed).
- **Smooth water edge:** terrain cells within 2.2 units of the shore are rebuilt 4 × 4 finer. Within 1.0 of the edge their heights follow `WL + distance × local slope`, blending back to the coarse surface by 1.8. Every vertex that touches a normal cell keeps its coarse height, so the joins have no cracks. The water plane meets the terrain exactly on the smooth zero line of the field. Waves fade to zero toward the shore (§9).
- **Under the water near the shore:** the shader draws the gravel bed by depth, the light pebbly ford, and the muddy, pebbly bottom of the reed shallows (`#7D6B52` with `#A29B8C` pebble specks).

---

## 6. Paths

- **Planned, not drawn by hand:** A* runs on a 2-unit grid with **16 move directions** and **slope awareness**. Moves steeper than a **0.24 grade** (about 13°) are forbidden, and cost grows with grade² (×16). This produces paths that wind around steep ground and climb hills and the ridge in switchbacks.
- **Merging:** cells already used by an earlier path cost ×0.55, so paths merge into shared trunks.
- **Forbidden areas:** water, house, court and garden footprints, and the rampart and ditch band. Paths can only pass the fortification through the gates.
- **Routes** (`layout.routes`), each a chain of points of interest:
  - Village → Gate A → bridge → hilltop clearing.
  - Village → Gate B → rock town.
  - Village → Gate B → lake shore.
  - Village → Gate B → ford → second hill.
  - Village → Gate A → east map edge.
  - Village → Gate A → east ridge rocks.
  - Hilltop clearing → third hill.
- **Crossings** (gate passages, bridge, ford) are straight segments that are not planned. Their dry approaches are still coloured as path.
- **Smoothing and cut & fill:** paths are Chaikin-smoothed (3 passes). The centreline heights are smoothed, then the terrain is **cut and filled** so each path is level from side to side (blend radius about 4.9, sunk 0.12). Cut and fill is suppressed on the rampart and ditch.

---

## 7. Rocks

### 7.1 Sandstone: one rock town only
Sandstone appears **only** in the rock town at (−0.47, −0.74), radius 0.12 · half. It sits on the upland inside one large forest (the forest mask is boosted to 0.92 out to 22 units beyond the town radius). Nowhere else uses sandstone colours.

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
- **Where they go:**
  - outcrop areas on the ridge (two) and in a meadow
  - 16 cliff-edge outcrops and 14 ridge-top outcrops
  - 10 boulder groups in meadows
  - 26 river-bank rocks, partly in the water
  - 50 loose boulders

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
- **Shader:** procedural and **triplanar** (`onBeforeCompile`, no textures). It adds fine grain, sparse broken Voronoi crack lines, **very faint (3.5%), broken, irregular bands** (their period and phase vary with noise), and lichen specks `#B8B98A`. Its strength is scaled by a per-vertex `aRock` weight.
- **Decoration:** 45 half-buried outcrops and slabs, 420 scree stones (at the foot of the faces and on ledges), and 260 grass tufts and bushes on ledges.

---

## 8. Village of the fortified hillfort type

The village centre is at (0.156, −0.22) · half, on the terrace (§4). The **30°/210° gate axis** through the centre is kept clear of buildings. The southern half holds the houses; the **northern half belongs to the princely court**.

### 8.1 Houses
- **Six houses**, each facing the village centre on a levelled pad:
  - 2 **log houses**: round log walls with interlocking corners.
  - 1 **wattle-and-daub** house: daub walls with timber posts.
  - 2 **half-sunken pit houses**: low walls, the roof almost to the ground, and a thatched porch over the entrance.
  - 1 **small long house**, 7 × 4.2.
- **Roofs:** all are **thick straw thatch**, 0.38 thick, pitched 52–54°, with 0.6–0.7 eaves, ragged drooping eave and gable edges, and a **rounded bundled ridge**.
  - Colours: golden `#C9A65A`, weathered toward the ridge `#A88A4A`, dark underside `#7E6534`.
- **No chimneys anywhere.** Two houses, plus the court's gable smoke hole, release faint smoke wisps.
- **Props:** a well (grey stone ring, thatched roof), a fire pit with flickering cone flames and a warm point light, two log stacks, and a 6 × 4 fenced garden with vegetable rows.
- **Training dummies:** three, outside the ditch (§11.3). They are entities (§19.2).

### 8.2 Palisade, rampart and ditch
- **Ring:** a closed, rounded, slightly irregular oval (rx 26, rz 24, wobble ±5%). `s` is the signed distance outward from the palisade line.
- **Rampart:** a grassy bank about 1.0 high. The palisade stands on its crest (s from −0.8 to 0.8), and its inner slope runs out to s = −3.2.
- **Palisade:** sharpened vertical logs every 0.42, with uneven heights and tilts, in weathered grey-brown `#7A6A58`, `#5E5044` and `#8C7D6A`.
- **Ditch:** dug into the heightmap. The inner wall drops steeply from the crest; the bottom is a rounded U, **1.25 deep**, at s ≈ 2.0–2.5; the outer side slopes gently back to the ground at s = 4.4 (about 3 wide at the top).
  - Mostly dry: grassy sides, a muddy bottom, and **six small puddles** in the lowest spots.

### 8.3 Gates and gate towers
- **Two gates**, at **30° (Gate A, south-east)** and **210° (Gate B, north-west)**, where the main paths enter.
- **Causeways:** at each gate the ditch becomes an earthen causeway (half-width 1.25). Four wooden **steps** lead from the causeway up the bank to the gate.
- **Gate towers:**
  - a 3.4 × 3.4 tower of horizontal logs on a grey stone footing sunk into the rampart
  - a gate passage (1.8 wide, 2.3 high) with two **open door leaves**
  - an **open lookout gallery**, wider than the base, with posts, parapet boards, a railing and window openings
  - a **steep four-sided roof** of dark shingles `#4A4540`, with a finial and a slowly turning **weather vane**
- **Seamless join:** the palisade runs right up to both sides of each tower.
- **Walkability:** the rampart band (s from −3.2 to 4.4) is blocked, except the two gate corridors (half-width 1.0). The **only way in or out** is over the causeways and through the gates.

### 8.4 Princely court
- **Placement:** north side of the village (angle 300°, 12.5 from the centre), facing the centre, on a pad **raised 0.35**, with open space in front of it.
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

### 8.5 Bridge
- A wooden plank bridge with an arched deck, railings and piles. It crosses the river at the `bridgeHint` point, perpendicular to the flow.
- The deck is walkable. `groundY()` follows the deck height.

---

## 9. Water: river, ford and lake

- **Water surfaces:** one translucent plane per chunk that actually contains water (`#7FE3D0`, opacity 0.72, flat-shaded, 32 × 32 segments, about 1 unit). Vertex waves (amplitude ±0.06 per term) are computed from **world** coordinates, so the waves are seamless across chunks.
  - **Calm at the shore:** the vertex shader samples the shoreline distance texture, and the wave amplitude fades to zero within 2.5 units of the edge (and to 10% among the reeds). The water line on the terrain is therefore the smooth zero line of the distance field.
- **River:** a Catmull-Rom line from the east map edge to the lake. Half-width 3.2, bed at 0.6. **Not walkable** except at the bridge and the ford.
- **Ford** (at `fordHint`, on the route Gate B → second hill):
  - **Shape:** wider and shallower (bed 1.6, 0.4 deep), with gentle walkable banks.
  - **Water:** the shader blends to lighter, clearer water `#A6EDE0` (opacity about 0.4) within about 11 units, over a light, pebbly gravel bed with 200 pebbles.
  - **Stones:** a natural scatter of **14–20 grey stones** strongly varied in size, height and shape, clustered and isolated, with up to three **just under the surface**. Each has a **darker wet band** at the waterline, two **foam rings**, and **splash particles** on its upstream face.
  - **Wading:** the whole shallow zone (across the full width × ±4.5 along the flow) is walkable. **Stones larger than 0.45** are obstacles; small and submerged ones are ignored.
  - **The hero wading:** he walks on the riverbed (water to the calves) at **60% speed**, and each footstep spawns an expanding **ripple ring** and a few splashes.
- **Lake:** a basin at the lowest point, bed at 0.2, shared water plane.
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

- **Counts:** 3,800 trees, 1,100 bushes, 11,000 grass tufts and 3,000 flowers are attempted. Placement follows the forest mask (clusters, the wooded upland, the rock-town forest, the hilltop clearing).
- **Exclusions:** no vegetation in the village, on water, on paths, on steep slopes or on the earthworks.
- **Thinning:** tree density is reduced by 60% inside the rock town so the towers stay readable.
- **Collision:** tree trunks block one cell; bushes, grass and flowers are not obstacles.

---

## 11. Hero

### 11.1 Model
A low-poly early medieval warrior, about 1.9 tall, built from primitives with flat-shaded Lambert materials. The same character model (`buildCharacterModel(scene, look)`, colours and head gear from a `look` in the config) is used for the bandits.
- red tunic `#A8442E`, belt with a buckle, trousers with leg wraps, boots
- bearded head with a conical helmet and a nose guard
- the equipped weapon in the right hand: **bearded axe** (default), **sword** (leather grip, crossguard, 0.72 blade) or **dagger** (0.3 blade)
- **round wooden shield** (`#8E5A32`, red stripe) on the left arm

### 11.2 Animation
- **Walk:** leg and arm swing with a slight body bob.
- **Idle:** breathing and a slow look-around.
- **Swing:** wind-up, strike and follow-through on the upper body only, while the legs keep walking (§20.4).
- **Death:** tips over sideways.

### 11.3 Combat and effects
- Swing-timer combat while moving, targeting, weapons, health and death: see **§20**.
- **Three straw training dummies** (Dummy entities `dummy-0` … `dummy-2`) outside the ditch, east of Gate A. When hit they flash, **wobble** (a damped spring tilt away from the hero) and throw a **straw burst**. They never break: each counts its own hits (saved), and the HUD shows the total (`gameState.stats.dummyHits`). They can be targeted or hit by free swings, and never dodge (defense 0).

### 11.4 Movement
- Base speed 5.5, turn rate 12.
- **Slopes:** slower uphill and faster downhill (×0.6 to ×1.25).
- **Wading:** ×0.6 in the ford.
- **Swinging:** ×0.85 during a wind-up and strike (§20.2).
- The hero always stands exactly on the surface.

### 11.5 Occlusion
An **x-ray silhouette** (`#5A9AFF`, 55%) is drawn wherever hills, rocks, trees or buildings are in front of the hero. Clouds between the camera and the hero fade out separately (§13).

---

## 12. Controls and camera

| Input | Action |
|---|---|
| **Right mouse** | Raycast to the terrain, rock faces, bridge or ford stones, then A* path to that point. A small fading hexagonal marker shows the target. **Hold** to keep steering: it re-paths every 0.2 s. |
| **Left mouse** | On a bandit or dummy: select it as the combat target (red ring); another one switches. On the ground: clear the target, or with no target, a free swing toward the cursor (§20.3). |
| **Wheel** | Zoom, clamped to 0.5–2.4 and smoothed. |
| **F5** | Save the game (§19.3). |
| **F9** | Load the saved game. |
| **Esc** | Clear the combat target; with no target, open / close the menu: Resume, Save game, Load game, Export save, Import save, New game. The game pauses while it is open. |
| **1 / 2 / 3** | Switch to dagger / sword / axe (temporary, for testing). |
| **F3** | Toggle debug mode (§19.5). |
| **Shift + right mouse** | In debug mode only: teleport the hero to the clicked point (or the nearest free cell). |
| Context menu | Disabled on the canvas. |

The bound keys skip their browser default (F5 reload, F3 find). The left HUD lists these keys and shows health, weapon, kills and dummy hits.

**Camera:**
- `OrthographicCamera` in **true isometric**: direction (1, 1, 1), which is 45° around Y and 35.264° down.
- View height 36 at zoom 1, distance 130.
- Smooth exponential follow (×6), with a softer follow of the **hero's height** (×3.5).
- The target is clamped 8 units inside the map edge. Window resize is handled.

---

## 13. Sky, clouds and atmosphere

- **Sky:** a CSS gradient `#5BB4F0` → `#CDE6F5` behind a transparent canvas. **Linear fog** in `#CDE6F5`, starting at the camera distance and fully fogged 130 units beyond it.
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
- **Fill:** a strong `HemisphereLight` (sky `#CDE6F5`, ground `#7A9A4A`, intensity 1.9), so shadows are tinted, never black.
- **Fire light:** a warm point light at the fire pit (`#FF9A48`) that flickers.

---

## 15. Walkability and pathfinding (hero)

**Walk grid:** 256 × 256 cells of 1 unit. A cell is **blocked** if it is:
- on the map border
- water (height below 2.1), **except the ford zone** (riverbed above 1.4)
- on a slope **steeper than 35°** (`tan 35° ≈ 0.70`)
- in the rampart and ditch band, **except the two gate corridors**
- occupied by house, court, outbuilding, well, fire pit or log-stack footprints, palisade posts, fences (except the gateways), tree trunks, rocks (oval sandstone tower footprints plus their chasms, grey boulders and outcrops), **big ford stones**, **reed tufts** or dummies

Water is tested with `heightAt`, which includes the finer shore cells, so the walkable edge follows the smoothed shoreline.

The bridge deck is always walkable.

**Hero A\*:**
- 8 directions, no corner cutting, octile heuristic, up to 150,000 iterations.
- The start and target snap to the nearest free cell.
- **String pulling** smooths the path, with a 0.32 side clearance.
- Measured: about 7–30 ms for a long cross-map route.

**Separate path-planning A\*:** the 16-direction, slope-aware planner from §6 is used **only at generation time** to lay out the paths.

---

## 16. Art style rules

- **Flat-shaded "toy diorama" low poly:** `MeshLambertMaterial` with `flatShading: true` and vertex colours. Almost everything shares **one material** (`matVC`).
- **Separate materials:** the terrain (shore-zone shader), the water, the rock faces (procedural shader), the reeds (sway shader, double-sided), the hero parts, the clouds, smoke and foam, the flames, the dummies (cloned so they can flash), and the debug-only grid overlay and path line.
- **Smooth vertex colours** on the terrain, rock faces, sandstone towers and thatch. Small props use **one colour per face** with slight brightness variation.
- **No image files anywhere.** All detail comes from geometry, vertex colours, procedural shaders and the code-generated shoreline `DataTexture`.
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
| Hero | tunic `#A8442E`, pants `#5A4A3A`, wraps `#CDB88E`, skin `#E8B58E`, hair `#6A4428`, metal `#BAC1C9`, shield `#8E5A32`, shieldPaint `#B8402A`, silhouette `#5A9AFF` |
| Bandit | banditTunic `#6B6048`, banditPants `#4A4038`, banditHood `#4F5A3C`, banditHair `#3E2C1E`, leather `#7A5A3A` (also sword and dagger grips), enemySilhouette `#E0563A` |
| Sky and light | skyTop `#5BB4F0`, skyBottom `#CDE6F5`, cloud top `#E8EEF4`, cloud underside `#C9D3DD`, sun `#FFE4BC`, hemiGround `#7A9A4A`, fire `#FF7F24` / `#FFD45A` / `#FF9A48`, bird `#33404A` |
| Flowers | `#E8433A`, `#FFFFFF`, `#F5CF2E`, `#5C7CE8`, `#B266D6` |

**Leftovers:** `sandLight` / `sandMid` / `sandDark`, `lush` and `cloud`, and the config keys `terrain.wetBand`, `terrain.steepFaceDeg`, `counts.townTreeBoost` and `counts.looseBoulders`, are still in `CONFIG` from earlier iterations but are no longer used.

**New config groups:** `terrain.shore` (distance field, zones, refinement, wave calm), `layout.lake.reeds` (reed bed), the reworked `layout.rockTown` (towers, shapes, height bins, oval parameters) and `layout.rockFaces` (Voronoi blocks, warp, sparse features); `player` (max health), `enemy` (placeholder AI ranges and timings), `save` (storage key, autosave period, message time, export file name), `debug` (overlay colours, opacity, path colour, panel refresh), `weapons`, `combat` (swing animation, hit chance, twist, knockback, feedback colours and shake), `enemyTypes` and `encounters`. The old `hero` attack keys and the placeholder `enemy` group are gone.

---

## 18. Design decisions and their reasons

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

---

## 19. Game architecture: state, entities, save / load, debug

The foundation for gameplay features. It adds nothing to the world: the generated scene, walk grid, heights and paths are identical to before (checked with a fingerprint of every scene object, the grid, a height sample grid and A* routes).

### 19.1 Game state (`state/gameState.js`)
One central object, `gameState`, holds **all data that changes during play**, as plain JSON-serializable data. three.js objects never live in it.

| Key | Contents |
|---|---|
| `seed` | The world seed (`CONFIG.seed`). The world is regenerated from it and is never saved. |
| `time` | Game time in seconds. It advances only while the game is not paused (the menu pauses it). |
| `player` | The hero's record: `x, y, z, rot, health, maxHealth` (100), `weapon` (equipped weapon id), plus `type`, `dead`. |
| `inventory` | Items (empty array for now). |
| `quests` | Quest flags by id (empty object for now). |
| `entities` | Records of the other entities by id (dummies, bandits; NPCs later). A defeated entity keeps its record with `dead: true`. |
| `stats` | Counters: `dummyHits`, `kills`. |

- **State and rendering are separate:** each entity's `state` *is* its record inside `gameState` (the player's is `gameState.player`, the others are `gameState.entities[id]`). Logic writes into the record, and every frame `syncMesh()` copies it onto the mesh (position, rotation, visibility).
- `replaceGameState(data)` swaps in new contents **in place** (every module keeps the same object), filling missing keys from the defaults.

### 19.2 Entities (`entities/`)
- **`Entity`** (base): `id`, `type`, `state` (`x, y, z, rot, health, maxHealth, dead` + subclass fields), getters for `position`, `rotation`, `health`, `alive`, a `mesh` reference, and `update(dt, t)`, `syncMesh()`, `onHit(hit)`, `die()`, `serialize()` (a copy of the record), `deserialize(data)` (spawn record overlaid with the data; then `onStateLoaded()` resets transient fields). Flags: `hittable`, `radius`, `persistent`, `dynamic`. `spawn` is a copy of the record as generated with the world (`setSpawn()`), so a save can store only differences. Meshes carry `userData.entity`, and `entityOfObject()` maps a raycast hit back to its entity.
- **`EntityManager`**: `add`, `remove`, `get(id)`, `all()`, `count`, `byType(type)`, `near(x, z, r, { type, alive, exclude, filter })` (sorted by distance, the entity radius counts), `update(dt, t)` and `syncMeshes()` each frame, and the save binding: `applyState(scene)` after a load and `serializeEntities()` for a save. Queries are linear scans, which is fine for tens of entities.
- **`Fighter`** (base of `Player` and `Enemy`): the character model and weapon mesh (`buildCharacterModel`, `setWeaponModel`), the swing-timer state (`combat`, transient), `equip(id)`, `onHit` (health, hit flash, knockback, death), regeneration, separation, walk-grid-safe `tryMove`, and the per-frame `updateFighter` (swing timer, knockback, regen, flash, ground height, animation). See §20.6.
- **`Player`** (`type 'player'`, id `player`): the hero, a `Fighter` with team `hero`. Its `update` runs walking and wading (`hero/movement.js`), then `updateFighter`. `target` / `setTarget(e)` hold the combat target; path, speed, swing timer and walk phase are transient and reset on load or teleport. `teleport(x, z)` moves it straight to a point. At 0 health it dies and `respawn()`s at the start point after 3.5 s with full health. The equipped weapon is saved (`weapon`).
- **`Dummy`** (`type 'dummy'`, ids `dummy-0` … `dummy-2` in config order): adopts the mesh that `world/village.js` builds during generation (that builder draws from `rand`, so it stays in the boot order). Flash and wobble are transient; `hits` is saved. Indestructible.
- **`Enemy`** (`type 'enemy'`): a `Fighter` with team `enemies` whose behaviour comes from `CONFIG.enemyTypes[enemyType]` (look, weapon, stats, speeds, ranges). State machine `idle / patrol / chase / attack / flee / dead`, each state with optional `enter` / `exit` and `update` (§20.7). Movement follows an A* path re-planned every 0.4 s. Saved: `enemyType`, `ai`, `homeX`, `homeZ`, plus the base fields.
- **`spawns.js`**: `spawnEncounters(scene, entities)` places the groups from `CONFIG.encounters` (the 4 bandits) as world entities, so only their changes are saved.
- **`NPC`** (placeholder, `type 'npc'`): no model and none placed. `interact(player)` turns it toward the player, counts the conversation (`talks`, saved) and calls `onInteract(npc, player)` if set, otherwise returns `{ name, dialogue }`.
- **`types.js`**: factories for `enemy` (`new Enemy(scene, id, record)`) and `npc`, so **dynamic** entities (spawned at runtime, not with the world) are recreated from their saved records.

### 19.3 Save / load (`state/save.js`, `state/session.js`)
- **Format (version 2):** `{ format: 'bohemian-diorama-save', version: 2, savedAt, state }`, where `state` is `gameState` with `entities` reduced to **changed world entities and all dynamic entities**. Untouched dummies and bandits are not stored. The world is never saved.
- **Reading a save** checks the format tag, then the version: newer than the game → rejected; older → upgraded step by step through `MIGRATIONS[v]`, or rejected if a step is missing. A different seed, a missing player position or malformed entities are rejected too. A rejected save leaves the running game untouched and shows the reason.
- **Migrations:** 1 → 2 adds `player.weapon` (the default weapon), `stats.kills` (0), and gives old enemy records `enemyType: 'bandit'`.
- **Applying a save:** `replaceGameState(state)`, then `entities.applyState()`: dynamic entities are removed and rebuilt from their records, world entities take their record or go back to their spawn record, the player is placed on the ground with a fresh transient state, and the camera snaps to the hero.
- **Storage:** `localStorage` key `bohemian-diorama.save`.
- **When:** **F5** saves; **autosave every 60 s** (real time, counted from the last save) and **whenever the page is hidden** (tab switch, minimise, reload, close). **F9** loads; on start, a stored save is **loaded automatically**. A message appears at the bottom of the screen for 2.2 s (errors for about 4 s): "Game saved", "Game saved (auto)", "Game loaded", "No saved game", "Could not load the save: …".
- **Menu (Esc):** Resume, Save game, Load game, **Export save** (downloads `bohemian-diorama-save-YYYYMMDD-HHMM.json`, pretty-printed), **Import save** (reads a `.json` file, applies it and stores it), **New game** (asks again on the first click, then deletes the stored save and resets the state: the hero back at the start, dummies untouched; the world is not rebuilt). The game pauses while the menu is open; ambient animation (water, smoke, birds) keeps running.

### 19.4 Frame order
`updateInput` → `entities.update` (skipped while paused, and `gameState.time` advances) → `entities.syncMeshes` → effects, sky, ford, village animation → camera and shadow follow → combat effects (`fx.update`: rings, whooshes, numbers, health bar, then the camera shake offset) → render → autosave timer → debug panel → HUD.

### 19.5 Debug mode (F3)
- A panel at the top right: FPS, draw calls and triangles, hero position and walk-grid cell, health, path length, and the entity count by type.
- **Walk-grid overlay:** one quad per walk-grid cell draped on the ground (never below the water surface), red `#E0463A` blocked, green `#5BD16A` free, opacity 0.32, built on first use (measured about 160 ms, 131k triangles) and hidden when debug mode is off.
- **Path line:** the hero's remaining A* waypoints in yellow `#FFE14D`, drawn on top.
- **Teleport:** Shift + right mouse moves the hero to the clicked ground point (the nearest free cell if it is blocked) and snaps the camera.

---

## 20. Combat: swing timer in motion

Inspired by the swing timer of classic isometric online RPGs: **fighting never stops the hero**. Each weapon's timer recharges continuously, also while walking; a ready swing is **held** until the target is within reach and then fires at once, so the player can run in, strike on arrival and run away again ("hit and run"). Code: `combat/swing.js` (rules, shared by the hero and the enemies), `combat/fx.js` (feedback), `entities/Fighter.js` (health, knockback, flash, death), `hero/model.js` (animation). All numbers come from `CONFIG.weapons`, `CONFIG.combat` and `CONFIG.enemyTypes`, so new weapons and enemy types need no code.

### 20.1 Weapons (`CONFIG.weapons`)
| Weapon | Swing time | Reach | Damage | Wind-up | Accuracy | Knockback | Shake |
|---|---|---|---|---|---|---|---|
| Dagger | 1.2 s | 1.4 | 3–6 | 30% (0.36 s) | +5% | 0.2 | none |
| Sword | 1.8 s | 1.8 | 6–11 | 30% (0.54 s) | ±0 | 0.35 | 0.15 |
| Axe | 2.6 s | 2.0 | 10–18 | 30% (0.78 s) | −5% | 0.6 | 0.45 |

- **Reach** is measured from the attacker's centre to the target's **edge** (its body radius: hero 0.35, bandit 0.4, dummy 0.45).
- `model` picks the mesh (`axe`, `sword`, `dagger`), so a new weapon can reuse one. The hero starts with the axe (`CONFIG.player.weapon`); the equipped weapon is saved (`gameState.player.weapon`). **Keys 1 / 2 / 3** switch to dagger / sword / axe (temporary, for testing; `combat.debugWeaponKeys`); switching keeps the current recharge, capped at the new swing time.

### 20.2 The swing
1. **Timer:** starting a swing sets the cooldown to the swing time; it counts down every frame, while walking too. The swing is **ready** when the cooldown is 0 and no swing is playing.
2. **Held swing:** with a target selected, a ready swing waits until the target is within reach, then starts that same frame.
3. **Wind-up** (the visible backswing, `windup` × swing time). The swing tracks the target as it moves.
4. **Resolution at the end of the wind-up:** if the target has left the reach (or died), the swing **whiffs**: a whoosh and a "whiff" label. Otherwise it rolls the **hit chance** = 0.70 + (attack − defense) × 0.01 + weapon accuracy, clamped to 15–95%. A failed roll shows "miss". Hero: attack 60 / defense 40; bandit 45 / 30; dummies defense 0. (Hero vs bandit 85% with the sword; bandit vs hero 70% with the axe.)
5. **Hit:** damage is rolled in the weapon's range (× the enemy type's `damageScale`; bandits 0.6), then `target.onHit({ source, damage, dirX, dirZ, weapon, knockback })` goes through the entity system (health, flash, knockback, death).
6. **Strike** (0.14 s) and **follow-through** (0.3 s) play out; the rest of the swing time is recharge.

- **Free swing:** a left click on the ground with no target swings toward the cursor (also while walking). It hits every hittable entity of another team in reach and within ±1.15 rad of that direction (the dummies included). A click while the timer recharges is buffered for 0.4 s.
- **Movement while fighting:** during the wind-up and the strike, walking speed is multiplied by 0.85 (measured about 0.85–0.9 with the speed smoothing); movement never stops. Standing still with a target, the hero turns to face it.
- **Hit-chance and AI randomness** use `Math.random`, never the seeded world stream.

### 20.3 Targeting and controls
- **Left click on a fighter or a dummy** selects it as the target (another click switches). Picking uses the mesh under the cursor, or else the nearest fighter whose chest is within 30 px of the cursor, since characters are thin in the isometric view.
- **Left click on the ground** clears the target; with no target it makes a free swing.
- **Esc** clears the target; with no target it opens the menu.
- **Right mouse:** walking only, unchanged.
- A target that dies or is removed is dropped automatically.

### 20.4 Upper / lower body split (`hero/model.js`)
- The **legs** keep the walk cycle from the movement speed.
- The **torso** (with arms and head) turns toward the aim (the swing in progress, else the selected target) by up to ±1.5 rad relative to the walking direction, smoothed (sharpness 10). The swing pose is added on top: wind-up (arm raised to −3.2 rad, torso twist +0.55), strike (fast chop to −0.1, twist −0.5), follow-through (back to rest).
- **Death:** the body tips over sideways (0.5 s) and lies still.

### 20.5 Feedback (`combat/fx.js`, visual only)
- **Target ring:** a red-orange ring (`#E8533A`) under the selected target, sized to its body and gently pulsing. A small **health bar** floats above it.
- **Swing timer ring** around the hero's feet: a faint track plus a progress arc that fills as the timer recharges (shown only while recharging). When a ready swing is **held** for a target, the full ring **glows** gold (`#FFD45A`) and pulses.
- **Whoosh:** a white slash band in front of the attacker at every strike (faint), stronger on a whiff.
- **Damage numbers:** DOM labels that pop (quick overshoot), rise 1.1 units and fade over 0.9 s: cream for damage dealt, red for damage taken, grey italic for "miss" / "whiff".
- **Hit flash** (0.18 s warm emissive on the whole body) and **knockback** (the weapon's knockback distance over 0.15 s, only onto walkable cells, sliding along walls).
- **Screen shake** for heavy weapons when the hero deals or takes the hit: trauma (+ the weapon's `shake`) → offset = trauma² × 0.45 units along the camera's screen axes, summed sines at unrelated rates, decaying 1.6 per second. Only the camera moves, never bodies, so aim and collision are untouched. `combat.fx.shakeStrength` 0 turns it off.
- Enemies have a red x-ray silhouette (`#E0563A`) so they stay visible behind trees; it is hidden on the dead.

### 20.6 Fighters (`entities/Fighter.js`)
The hero and the enemies share one base: character model and weapon mesh, swing timer, `onHit` (health, flash, knockback, death), **regeneration** after a delay without damage (hero 1.5/s after 5 s; bandits 2/s after 6 s, and only while idle, patrolling or fleeing), and **separation** (living fighters keep 0.75 apart, moving only onto walkable cells). The dead stay as bodies; they are no longer hittable or targetable.
- **Hero death:** "You have fallen…"; after 3.5 s the hero stands up at the start point with full health ("You rise again"). Enemies lose a dead target.

### 20.7 Enemies (`entities/Enemy.js`, `CONFIG.enemyTypes`)
Enemies follow the same swing rules (own weapon, held swing, reach) and strike in motion. State machine:

| State | Behaviour | Leaves to |
|---|---|---|
| `idle` | Waits 2–5 s. | `chase` if the hero is within sight and its own health ≥ `recoverHealth`; else `patrol`. |
| `patrol` | Walks to a random free point within `patrolRadius` of home (also the way home after a fight). | `chase` (as above); `idle` on arrival. |
| `chase` | Runs at the hero (A* re-planned every 0.4 s); the held swing fires as soon as the hero is in reach. | `attack` when in reach; `flee` below `fleeHealth`; `patrol` when the hero is beyond `loseRange` or dead. |
| `attack` | Stays in reach: steps in (walk speed × 1.4) when the gap exceeds 75% of its reach, otherwise faces the hero. | `chase` when the gap exceeds reach + 1.2; `flee`; `patrol` if the hero dies. |
| `flee` | Runs about 10 units directly away (re-chosen now and then), target dropped. | `idle` when beyond `loseRange`. |
| `dead` | Lies still. | — |

- **Bandit** (the test type): health 45, **axe** (× 0.6 damage), attack 45 / defense 30, walk 2.2, run **4.4** (the hero walks 5.5, so he can always disengage), sight 9, lose 16, flee below 25%, re-engage from 60%. Hood and cape, brown tunic, no shield.
- **Placement** (`CONFIG.encounters`): **4 bandits** near the village-relative point (28, −26): the free cell within 8 units whose forest density is closest to 0.45 (a forest edge) becomes the camp, and the bandits stand on a golden-angle spiral around it (2.2 units). Measured camp: about (48, −54), 37 units from the hero's start, east of the village beyond the ring. This uses no `rand`, so the world is unchanged; ids are `bandit-0-0` … `bandit-0-3`.
- Saved per bandit (only when changed): position, health, AI state (a fight in progress loads as `idle`), home point, `dead`.

### 20.8 Events (`utils/events.js`)
`combatEvents` announces `swing`, `hit`, `miss` (reason `miss` / `whiff`), `death` and `respawn`. The effects and `main.js` (messages, the kill counter `gameState.stats.kills`) listen; the rules never call the UI directly.

---

## 21. Known limitations and open points

- Frame rate has not been measured on real hardware.
  - Measured in preview: about 320–490k triangles and about 350–600 draw calls depending on zoom (before the shoreline refinement; about 275k triangles measured at the lake at zoom 2).
- Reed shadows don't sway (the shadow pass uses the default depth material).
  - If draw calls are a problem, raising `world.chunkSize` to 64 reduces them.
- A long cross-map route takes about 30 ms to compute, which can cause a small hitch when holding right mouse toward a very distant point.
- NPCs exist only as a placeholder (no model, none placed). There is no sound (the whoosh is visual only), and no inventory, loot or quest content yet.
- Combat balance (weapons, bandit stats, hit chance) is a first pass for testing; keys 1 / 2 / 3 are a temporary debug feature. Enemies do not path around each other, they only keep apart by separation; a fleeing bandit runs in a straight line and can stall against an obstacle until it re-chooses a direction.
- Dead bandits stay dead for good (no respawn yet; New game brings them back).
- The New game confirmation is a second click on the button (no dialog). A broken stored save is reported at start and then overwritten by the next save.
- Entity queries are linear scans; a spatial hash would be needed for hundreds of entities.
- Clicking a target inside an obstacle walks to the nearest free cell.
