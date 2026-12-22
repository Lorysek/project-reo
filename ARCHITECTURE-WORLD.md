# Large streamed world: architecture plan

Status: **revision 4** (your answers Q1–Q12, N1–N8, the world facts X1–X7 and K1–K8 are worked in, §11.1 and §11.3).
Step 0 is done (DESIGN.md §19.7). Step 1 is done (DESIGN.md §2.2, the regression check §19.8). Step 2 is done (DESIGN.md §37:
`layers/`, `tools/mapeditor.html`, `editor.bat`). Step 3 is done (DESIGN.md §3.1: `src/worldgen/`, `layers-test/`, derived seeds). Step 4 is done (DESIGN.md §8: `src/sites/`,
the prefabs `village`, `town`, `rocktown`, `lumbercamp`, `charcoal`, the crossings, `tools/sites.html`) and waits for your review.
Branch `world-streaming`. Target: the novel's map (`reference/mapa.jpg`, local only) as one continuous world of **2048 × 1472 units**
(32 × 23 screens of 64 units).

**While the migration runs, `main` gets only critical fixes, no new content features.**

---

## 0. Starting point: what the benchmark measured

From `tools/results/worldbench_2026-12-20-16-45_chrome.json` (Chrome 159, Intel UHD 0xA78B, 1536 × 864 at DPR 1.25):

| | 1× (256², today) | 4× (512²) | 16× (1024²) | 25× (1280²) |
|---|---|---|---|---|
| Mode A (all at startup): load / FPS / JS heap | 3.5 s / 39 / 159 MB | 10 s / 33 / 357 MB | — | — (9× fails: 19 FPS) |
| Mode B (chunked meshes, whole-world data): load / FPS / heap peak | 2.9 s / 38 / — | 5.3 s / 43 / 288 MB | 40 s / 48 / 1.07 GB | fails: heap > 1.5 GB |
| Map canvases (mode B) | 5 MB | 21 MB | 84 MB | 131 MB |
| "Textures & shadow map" (GPU est., mode B) | 58 MB | 115 MB | 341 MB | 511 MB |
| Walk grid | 1.6 MB | 6.6 MB | 26 MB | 41 MB, A* hits its 150 k cap |
| Gameplay save (`gameState` JSON) | 31 KB | 92 KB | 325 KB | 501 KB |

What this tells the design:

- **Drawing is already view-bound.** With chunked meshes the triangles (~0.8–0.9 M) and draw calls (~420) stay flat from 1× to 25×. So the
  frame rate is not the problem of a big world. The GPU time (~17–19 ms on this laptop) is the cost of one view, and that is a separate
  optimisation topic (§1.5).
- **Everything that is world-sized fails**: generating the world at startup (40 s at 16×), the map image, the fine shore-noise texture,
  the walk grid, A* with a node cap, and entity updates (1 000 entities at 25×). The target world is **46×** today's area.
- **Existing hitches.** Even at 1× there are 16–18 frames over 50 ms per minute (max 340–480 ms, 1 % low 5–8 FPS). Streaming must
  not add hitches, and step 0 of the migration finds the existing ones.

So the plan has three parts. Bake every world-sized computation **offline** into per-chunk files. At runtime, keep only a small ring
of chunks **resident**. Make every remaining world-wide structure **sparse or coarse**: map tiles, nav graph, exploration, saves and
entities.

---

## 1. Chunking

### 1.1 Grid

| | Value | Why |
|---|---|---|
| Chunk | **64 × 64 units** = one screen at zoom 1 (36 × 16/9) | Same as the streaming prototype. A 23-row grid fits 1472 exactly. |
| Grid | **32 × 23 = 736 chunks** | Chunk `(cx, cz)`, index `cz · 32 + cx`, world origin at the −x −z corner (no longer centred). |
| Region (file unit) | **4 × 4 chunks** = 256 units | 8 × 6 = 48 region files (§2.4). |
| Terrain cells | 1 unit (64 × 64 per chunk), shore cells 4 × 4 finer, rock faces 3 × 3 finer | Unchanged look. |
| Walk grid | 1 unit (64 × 64 per chunk) | Unchanged rules (§15 of DESIGN.md). |
| Exploration | 2 units (32 × 32 per chunk = 128 bytes) | Unchanged reveal rule. |
| Map tile (level 0) | 256 × 256 px per chunk = 4 px / unit | Same detail as today's map image. |

**World coordinates and the map image.** Origin (0, 0) = the top-left corner of `mapa.jpg`, **x east, z south** (north is up on the map
and toward the top-left of the screen in the isometric view, as today). The image is 3392 × 2438 px, exactly the world's aspect ratio:
**1 unit = 1.65625 px** of the image on both axes, so the whole image is the whole world and needs no alignment. The scale bar
measures about 430 px of the original image for 50 miles (the 273 px figure is probably from a scaled-down view): the map is
**~393 miles** across. So 1 unit ≈ 0.19 mile (≈ 310 m) and one screen ≈ 12 miles. The game world is a strongly compressed version of
the novel's land: neighbouring villages are 100–200 units (2–3 screens, 20–40 s on foot) apart, Loučná → Dvojhradí is ~700 units.

The 32-unit `ChunkedInstances` / `ChunkedMerge` buckets stay inside a chunk as **culling sub-cells** (2 × 2 per chunk). Frustum
culling stays as fine as today.

### 1.2 Rings around the hero

The camera is **orthographic with a fixed direction**, so nothing beyond the view rectangle is ever drawn. At the maximum zoom-out
(0.5) the visible ground is 128 × 124.7 units, turned 45°. Its world-aligned bounding box reaches about ±90 units from the camera
target, and the sun's shadow box is only ±36 units. So "distance LOD" does not exist in the main view. The rings decide **what is
resident**, not how detailed it is:

| Ring | Radius (chunks) | Chunks | Holds | Built when the chunk enters |
|---|---|---|---|---|
| **R0 render** | 2 (5 × 5) | 25 | Meshes (terrain, water, rocks, vegetation, sites), full scatter, active entities | Mesh from the decoded data, ≤ 1 terrain chunk per frame |
| **R1 sim** | 3 (7 × 7) | 49 | Decoded data: heights, colours, shore field, nav tile, instances; sites built (time-sliced, §9.3); coarse-tier entities | Decode in the worker |
| **R2 near** | 6 (13 × 13) | 169 | The region's compressed bytes in the cache; entity records exist (coarse tier at 1 Hz) | Region fetch |
| frozen | beyond | rest | Only the spawner state and chunk deltas in `gameState` | — |

- **Hysteresis.** A chunk leaves a ring only at radius + 1, so walking along a chunk border never loads and unloads the same chunk
  over and over.
- **Ring centre** = the camera target, not the hero, so zooming out and panning (the debug free camera) also work.
- **Time budget.** Riding at 8.25 u/s, the hero crosses a chunk in ≥ 7.8 s. Crossing a border makes 5 chunks enter R0 and 7 enter R1.
  At ~10 ms of worker decode each and one terrain mesh per frame, the R0 meshes are ready about 100 ms later, long before the new
  chunks reach the screen (R0 reaches ±128 units, the view only ±90).
- **Teleport and respawn after death** show the existing fade to black (§24.3) and wait for R0 (about 0.3–0.8 s, §4.5).

### 1.3 LOD by zoom (instead of distance rings)

Because the view direction never changes, LOD follows **the zoom level**:

| Zoom | Trees | Grass / flowers / scree | Terrain |
|---|---|---|---|
| ≥ 0.8 | Full meshes (54–252 tris) | Full | Full |
| 0.6–0.8 | Full meshes | Grass and flowers at 50 % density (every other instance, `count` halved) | Full |
| < 0.6 | **Impostors** | Hidden (they are < 2 px tall) | Full (a 2-unit coarse mesh is optional, only if the measurements show the terrain vertex stage matters) |

### 1.4 Tree impostors (`src/stream/impostors.js`)

- The camera direction is fixed, so an impostor is **exact**: one view per tree variant from the camera's own direction. No
  multi-angle atlas is needed.
- At boot, each of the 11 tree variants is rendered from the camera direction at 4 yaw angles (0/90/180/270°; an instance picks the
  angle nearest its rotation) into a **1024 × 1024 RGBA atlas** (44 cells of 128², about 5.3 MB with mipmaps), in code, without image
  files. Albedo is baked with the sun's lambert term; the hemisphere and cloud shadow are applied in the shader.
- Drawn as one `InstancedMesh` of quads per chunk, with alpha-test (no sorting). Tint and scale per instance as today.
- **Shadows.** An impostor quad does not cast a correct shadow. Trees inside the shadow box (±36 units around the hero) always stay
  full meshes; at zoom < 0.6 that box is only a small part of the view. Beyond it, a low-poly shadow proxy (a 12-tri cone/blob in the
  depth pass only) or no shadow; I'd pick the shadow proxy.
- **Payoff estimate.** About 930 trees are visible at zoom 0.5 (today's density 0.058 / u²), roughly 140 k tris → 2 k tris. Worth it
  only if the measurements show vertex cost; the step is last in the migration (§10, step 12) and gated by a worldbench run.

### 1.5 Memory budget (laptop: Intel UHD, shared RAM, 1.5 GB JS heap ceiling)

Targets: **JS heap ≤ 300 MB steady, ≤ 500 MB peak** (a 3× margin to the 1.5 GB ceiling for GC peaks and long sessions). **GPU
estimate ≤ 250 MB.** Today's 1× game is at 159 MB heap and 126 MB GPU estimate.

| JS heap (main thread) | Size | Notes |
|---|---|---|
| Engine, three.js, data tables, UI, icons, portrait | ~60 MB | Today's non-world part |
| Active entities (≤ 120) with mixers | ~25 MB | Today: 70 entities |
| Always resident: coarse height grid (513 × 369 int16, 4-unit cells) | 0.4 MB | Far queries: map, coarse-tier entities |
| Always resident: HPA* graphs, walking and mounted (§6) | ~5 MB | |
| Always resident: all nav tiles compressed | 0.5 MB | Decoded on demand, LRU of 256 tiles = 1 MB |
| Always resident: world index, sites, spawners | 0.5 MB | |
| Always resident: exploration bitset (sparse, ≤ 94 KB) | 0.1 MB | |
| Region cache, compressed (all 48 regions) | ~15 MB | The whole world's chunk data fits; fetched lazily anyway |
| Decoded R1 chunk data, 49 × ~160 KB | ~8 MB | Heights f32, colours, shore field, nav, instances |
| Mesh arrays before upload (transient) | ~8 MB peak | Released after upload (§4.3) |
| Map tile bitmaps, LRU of 96 × 256² | ~24 MB | `ImageBitmap`, mostly outside the JS heap |
| **Sum** | **~150 MB** | → target 300 MB with GC headroom |

The 2 chunk workers (§4.1) have their own heaps, about 30–40 MB each.

| GPU (shared system RAM) | Size |
|---|---|
| Shadow map 2048² depth | 16 MB |
| Rock grain tile 2048² RG + mips | 11 MB |
| Fine shore noise: **a 1024² periodic tile** (period 64 units, like the rock tile) instead of today's world-sized 8 texel/unit texture | 5.3 MB (today 16 MB at 1×; it would be 770 MB at the target size) |
| Shore distance **clipmap** 7 × 7 chunks × 128² RGBA8, toroidal (§4.4) | 3.2 MB |
| Impostor atlas | 5.3 MB |
| R0 terrain, 25 chunks × ~0.4 MB (indexed, §4.3) | 10 MB (prototype: 41–46 MB non-indexed) |
| R0 instances, 25 × ~1 200 × 76 B | 2.3 MB |
| Sites (Radim + Lhota sized) in R0 | ≤ 20 MB |
| Entities, effects, UI, other | ~25 MB |
| **Sum** | **~100 MB** (target 250 MB) |

---

## 2. Offline world baking (`tools/bake/`)

**Built in step 5** (DESIGN.md §38 describes it as it is). Where it differs from the plan below, the difference is marked **Built:**.

### 2.1 What it is

`node tools/bake/bake.js [--layers layers/] [--out world/] [--region rx,rz] [--workers N] [--only terrain,nav,map,…]`

- A Node tool on worker threads with no npm, like `tools/balance.js`.
- It reads the authored layers (§3), generates the **whole** world in memory (Node has no 1.5 GB limit; the largest array, the
  0.5-unit shore field, is 4097 × 2945 float32 = 48 MB), then slices the result into chunk files, an index, the HPA* graph and the
  map tiles.
- **Shared code.** The generation code lives in **`src/worldgen/`**: pure functions on typed arrays, without `three`. The baker and
  the game import the same modules (the game, for example, for the debug "rebake this region in the browser" and for scatter at load).
- **Determinism.**
  - The single `rand` stream becomes **derived seeds**: `seedOf(worldSeed, 'trees', cx, cz)`, `seedOf(worldSeed, 'site', siteId)` (an
    FNV hash, mulberry32 per stream).
  - Each chunk, site and pass is reproducible on its own. A **partial rebake** of one region gives bit-identical results to a full
    bake, and the bake order and worker count do not matter.
  - CLAUDE.md now states this rule (decided, Q7).
- **Run time estimate.** Mode B generated a 1024² world in ~35 s of single-threaded browser JS (heightmap, rivers, paths, shores,
  colours, rock faces, vegetation). Scaled to 46× today's area and split over 8 workers: **about 40–90 s for a full bake, 3–8 s for
  one region**. The rock faces (8.5 s of the 16× load) are the largest single pass.
- **Incremental.** `world/bake-cache.json` keeps a hash of the layer pixels and vectors per region, plus a 1-region margin for
  blurs, shores and paths. `bake.js` with no `--region` rebakes only the regions whose inputs changed. A road crossing many regions
  dirties all of them.
- **Built:** the whole world is always generated (the 2048 × 1472 map: about 3 s on 8 workers while its layers are still empty) and the cache keeps a key per
  region of what **comes out** (its fields with a 16-unit margin, objects, crossings, rock, the code): a change that reaches a region by
  any way is caught, and one that does not leaves its file alone. No `--only`; `--exact`, `--compact`, `--force`, `--status` instead.
  `tools/bake/test.js` proves partial = full and that the worker count does not matter.

### 2.2 Passes (in order)

1. **Elevation** from `elevation.png` + `relief.png` + the `ridges` vectors (§3.2, §3.3), **`maxHeight` 40**: a guide height, smoothed
   by a Gaussian (σ 12 units), plus fBm whose amplitude and octaves follow the relief. Mountains are built mostly from the **ridge
   polylines** (a crest with a flat or rounded top, flanks whose steep parts become rock faces) and **plateaus** (flat tops with
   cliff edges), not as tall cones. The occlusion silhouette (§11.5 of DESIGN.md) stays.
2. **Water.** Lakes (polygon + level) are flattened to their bed. Rivers are carved along polylines: today's valley / channel / bank
   profile, with width and depth per point. The **water surface** is produced as its own field (§2.5), descending monotonically
   downstream.
3. **Site stamps** (§9): Radim's terrace, Lhota's hill and earthworks, the rock town's forest boost, fords, bridges.
4. **Roads** (§3.3): the map has none, so the road network is generated. Main roads you draw (between towns, through passes) and
   automatic village links are routed by today's slope-aware planner (`paths.js`), then smoothed, cut and filled. **Crossings**
   are placed where a road meets a river: a **bridge** on a major river (drawn with a double line, width ≥ 6), a **ford** on a stream
   or a shallow stretch (a bridge where its banks are too high for a ford); a road never dams the water, and one with no dry way is left out and reported (DESIGN.md §8.0.10); an override in `vectors.json` (`crossings[]`) forces bridge / ford / stoneBridge / none at a point.
5. **Shores**: marching squares against the **local** water surface; signed distance at 0.5 units, clamped, blurred (as today); the
   reed / path masks.
6. **Terrain colours**: today's 10 layers (`computeTerrainColors`) driven by the `ground.png` classes plus the forest mask, and the
   rock-face data.
7. **Rock faces**: today's Voronoi rock meshes, baked as displaced vertex grids.
8. **Placement**:
   - Trees by forest type and density (`forest.png`), lone trees, bushes, rocks, scree.
   - Gameplay-relevant objects are baked as instances.
   - Decorative scatter (grass, flowers, tufts, pebbles) is **not** baked as instances, only as density masks + a chunk seed, and
     regenerated in the worker at load (§2.3).
9. **Nav**: blocked flags per 1-unit cell (water against the local surface, slope, footprints, trunks, rocks, site obstacles),
   `groundY` overrides (bridge decks, ford zone), "roomy" flags for mounts (`mountFree`, today computed lazily).
   - **Barriers** (`navRules`, §3.3): inside a barrier polygon every cell steeper than 0.5 (≈ 27°) or above the barrier's
     `minHeight` is blocked, and the ridge flanks are pushed to rock-face slopes, so the range is closed on foot and mounted.
     Gates (the Taldrim pass) are carved as a 6-unit road corridor and stay open.
   - **Major rivers** are deeper than the wading depth along their whole length, except at fords; so a river is a barrier as well.
   - **Connectivity checks** (`verify.js`): a flood fill over the walk grid (walking, and mounted with the mount clearance)
     proves every `mustConnect` pair is connected, and every `separate` pair is disconnected once its listed gates are closed
     (e.g. vrchovina ↔ Ketensko only through the bridge north of Loučná and the Šumná ford). The bake fails if a rule breaks, and
     the editor draws the offending cells.
10. **HPA*** graph (§6).
11. **Spawners**: spawn zones expanded to concrete spawn points with stable ids (§5.2).
12. **Map tiles** (§7): today's `mapImage.js` per-pixel rules, ported to `worldgen/mapPaint.js` (it only reads world data and hash
    noise), written as PNG.

### 2.3 Chunk file format (`src/worldgen/chunkFormat.js`, shared by the baker and the chunk worker)

One chunk = one record, deflate-compressed (Node `zlib.deflateRawSync`; browser `DecompressionStream('deflate-raw')` in the worker).
Inside: little-endian binary.

```
header  'BDCH' u32 magic · u16 version · u16 cx · u16 cz · u32 flags (HAS_WATER, HAS_SHORE, HAS_ROCKFACE, HAS_SITE, …) · u16 nSections
table   nSections × { u8 type · u8 reserved · u32 offset · u32 length }
sections:
  HEIGHT     65 × 65 int16, 1/64 unit (range −512…+511), row-major from the chunk's −x −z corner (edge vertices duplicated)
  COLOR      65 × 65 × RGB565 u16 + 65 × 65 u8 material id (grass, forest floor, path, dirt, rock, sandstone, bed …; for shader
             weights, footstep sound, map)
  REFINE     n × { u8 cellX · u8 cellZ · 25 × int16 heights }         shore cells rebuilt 4 × 4 (today's 2.2-unit band)
  ROCKFACE   n × { u8 cellX · u8 cellZ · 16 × (int16 dy, int8 dx, int8 dz, RGB565) }   3 × 3 sub-quads per steep cell
  SHORE      129 × 129 × 3 u8 (signed distance −4…5, reed mask, path mask), only with HAS_SHORE
  WATER      33 × 33 int16 water-surface height at 2-unit spacing, or one int16 if flat; only with HAS_WATER
  NAV        64 × 64 u8 flags (blocked, water, ford, roomy, bridge, noSpawn, …) + n × { u16 cell · int16 groundY } overrides
  INSTANCES  n × { u16 x · u16 z (1/1024 unit in the chunk) · int16 y · u8 kind · u8 variant · u8 rot · u8 scale · u8 tint } = 11 B
             (trees, bushes, boulders, outcrops, scree, lone props; kinds come from a table in the index)
  SCATTER    u32 seed + 16 × 16 u8 density masks for grass, flowers, tufts, pebbles (generated in the worker)
  SITES      n × u16 site index (the sites overlapping this chunk)
  SPAWNS     n × u16 spawn-point index
```

**Built** (`FORMAT` 1), so that the baked test world equals the generated one bit for bit and the game's builders stay as they are:
- A section is one array with its encoding (as is, 8 or 16 bits with a scale, or one number all over), predicted from its neighbours and split into byte planes before deflate.
- Two precisions: `exact` (floats as generated, the test world) and `compact` (heights 1/256 unit in int16, masks 8 bits, colours 8-bit sRGB per channel instead of RGB565).
- No material ids and no scatter masks: the scatter is drawn at load from the chunk's streams on the baked fields. If step 6 needs them in the worker, they are new sections.
- Rock faces are stored as the displaced vertices of the 32-unit meshes; the sites are planned again at load (index.json `plan` checks the plans), so no `groundY` overrides are needed: the decks come from the crossings.

### 2.4 Files and index

```
world/
  index.json            { version, seed, size: [2048, 1472], chunk: 64, region: 4, waterBase, kinds: [...],
                          regions: [{ rx, rz, file, bytes, hash }], chunks: [[cx, cz, flags, region, offset, length]],
                          sites: [{ id, prefab, x, z, rot, params, chunks }], spawners: [{ id, type, x, z, count, … }],
                          settlements, labels: [{ text, x, z, kind }] }
  regions/r_{rx}_{rz}.bin   'BDRG' header · 16 × { u32 offset · u32 length } · 16 compressed chunk records
  hpa.bin                   §6.2
  coarse.bin                the 4-unit coarse height grid (513 × 369 int16) + the coarse water mask, compressed
  map/{level}/{x}_{y}.png   §7.1
  bake-cache.json           input hashes per region (§2.1)
```

**Built:** the chunks' offsets are in the head of each region file, not in the index; `index.json` has the hashes of the inputs (layers, configuration, code)
and no date; `preview/r_{rx}_{rz}.png` (hillshade, for the editor). `hpa.bin` comes with step 8, `map/` with step 9. **Measured:** the test world
2.77 MB exact, 0.75 MB compact (47 KB per chunk); the 2048 × 1472 map with its layers still empty 4.4 MB. At the test world's density 736 chunks are ≈ 34 MB, about twice the
estimate below: the rock faces' vertices are the largest part (205 of 747 KB compact), then the refined shore cells, the objects and the colours: to be looked at in step 6.

**Size on disk (estimate):**

| Data | Per chunk (compressed) | × 736 |
|---|---|---|
| HEIGHT + REFINE | ~4.5 KB | 3.3 MB |
| COLOR + material ids | ~5 KB | 3.7 MB |
| SHORE (≈ 35 % of chunks have water) | 8 KB × 0.35 | 2.1 MB |
| ROCKFACE (≈ 25 % of chunks, more if the map is mountainous) | 12 KB × 0.25 | 2.2 MB |
| WATER | ~1 KB × 0.35 | 0.3 MB |
| NAV | ~0.8 KB | 0.6 MB |
| INSTANCES (≈ 400 trees, bushes, rocks × 11 B, compressing poorly) | ~3.5 KB | 2.6 MB |
| SCATTER + SITES + SPAWNS | ~0.5 KB | 0.4 MB |
| **Chunks** | **~21 KB** | **~15 MB** |
| HPA* (walking + mounted) | | ~2.4 MB |
| Map tiles: 992 PNG-8 tiles of 256² (§7.1) at ~18 KB | | ~18 MB |
| index.json, coarse.bin | | ~0.8 MB |
| **Total** | | **≈ 37 MB** (the first region: ≈ 8 MB) |

Decorative scatter generated at load saves another ~880 instances per chunk (~7 MB).

### 2.5 Water with more than one level

Today the whole world has **one water level (2.0)**, except Lhota's moat (`waterLevelAt`). The novel's map has **no sea**; the main
water body is **Kamencové jezero** in the south (level 2.0, with the Hjorteseys islands), every river flows into it or off a map
edge, and smaller lakes (Temné jezero) sit higher. So:

- **The water surface is a field.** It is flat over each lake (the lake's `level`) and descends along each river. The river's centre
  line gets a monotonic level, `min(upstream level, bed + depth)`, smoothed. Short steeper stretches become "rapids" (more foam,
  stones) instead of a slope on the plane.
- **Everything that compared with `WL`** (56 places in 20 files) now goes through **`waterLevelAt(x, z)`** (step 1, `world/waterLevel.js`).
  The water planes and the skirt use `waterBodyLevelAt` (lakes, rivers and the town moats joined to them, whose level the town's stamp writes into the field; not a moat of its own, which its site draws).
  Left for step 6: the shore shader's bed shading still compares with the constant `WATER_BASE`; it needs the local level from the WATER
  field (a vertex attribute or the clipmap).
- **Rendering.** A water chunk mesh takes its vertex height from the WATER field (33 × 33). The waves stay a vertex offset in world
  coordinates (seamless). The shore field is computed against the local surface, so the shore shader does not change.
- **The ford** stays a river feature: a wider, raised bed at a point on a river (§9).

### 2.6 Build and deploy: GitHub Actions → GitHub Pages (decided, Q6)

**Built:** as below, but without the cache step (a bake takes seconds) and with the default number of workers.

`world/` is **not committed** (`.gitignore`). `.github/workflows/pages.yml` bakes it and deploys the game on **every push to `main`**:

```yaml
on: { push: { branches: [main] }, workflow_dispatch: {} }
permissions: { contents: read, pages: write, id-token: write }
concurrency: { group: pages, cancel-in-progress: true }
jobs:
  build:
    runs-on: ubuntu-latest                    # 4 cores
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4           # Node 24 LTS; the baker uses only node: built-ins
        with: { node-version: 24 }
      - uses: actions/cache@v4                # world/ + bake-cache.json, keyed by the inputs
        with: { path: world, key: "world-${{ hashFiles('layers/**', 'src/worldgen/**', 'src/sites/**', 'tools/bake/**') }}",
                restore-keys: world- }
      - run: node tools/bake/bake.js --workers 4          # incremental: only changed regions
      - run: node tools/bake/verify.js                    # index ↔ files, chunk checksums, every site placed
      - run: node tools/pages.js _site                     # copies index.html, tables.html, src/, data/, world/ (no tools/, no layers/)
      - uses: actions/upload-pages-artifact@v3
        with: { path: _site }
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment: { name: github-pages, url: "${{ steps.d.outputs.page_url }}" }
    steps: [{ id: d, uses: actions/deploy-pages@v4 }]
```

- **Time**: a full bake on 4 runner cores ≈ 2–4 min (the first region alone < 1 min); an unchanged world is restored from the cache.
- **Size**: ~37 MB per deploy; Pages allows 1 GB per site.
- **Paths**: the game is served from `https://lorysek.github.io/project-reo/`, a sub-path. All game fetches are already relative
  (checked: no `fetch('/…')`); `world/` is fetched relative to `index.html` as well.
- **Saving data**: the map editor and "Bake region" need the local dev server, so they stay local tools. `tables.html` is deployed
  as a read-only viewer (it enables editing only when the dev server answers).
- **Your one-time setup**: in GitHub → Settings → Pages, set the source to "GitHub Actions".
- **Before the baker exists** (steps 0–4), the same workflow deploys today's game without a bake step, so Pages is live from step 0.

---

## 3. Authored map layers (`layers/`)

### 3.1 Principles

- **Paint guidance, not geometry.** The baker turns coarse intentions into terrain. Painting is at **1 px = 2 units**: 1024 × 736
  px per layer.
- **Raster for areas, vectors for lines and points.**
- **The layer PNGs are committed** (they are authored data, not game graphics; decided, Q5). The rule "no image files" stays for
  everything the game draws.
- **The novel's map** (`reference/mapa.jpg`) is only a background in the editor. `reference/` is in `.gitignore`. The dev server
  serves it locally, and because it covers exactly the whole world (§1.1), the editor needs no alignment. It is never baked into the
  game.
- **Today's 256 test world** (decided, Q8) gets its own layer set, `layers-test/`, written once by `tools/bake/fromLayout.js` from
  today's `CONFIG.layout`. The worldbench and the regression screenshots use it; `tools/simulate.js` and the balance test do not
  depend on the world at all.

### 3.2 Raster layers (8-bit greyscale or RGBA PNG, 1024 × 736)

| File | Channels | Meaning |
|---|---|---|
| `elevation.png` | grey | Broad guide height. 0 = the lake shore and the lowest plains (≈ 3), 255 = `maxHeight` 40. Blurred and detailed by the baker, so a soft brush is enough; sharp mountain crests come from the `ridges` vectors. |
| `relief.png` | grey | Terrain character. 0 = smooth meadow, 128 = rolling hills, 255 = rugged / rocky (fBm amplitude and octaves, cliff tendency → rock faces). |
| `forest.png` | RGBA | Density per forest type: **R deciduous**, **G spruce / conifer**, **B Scots pine**, **A birch**. Mixed forest = two channels painted. |
| `ground.png` | grey, palette index | Ground class: 0 meadow, 1 field (tilled strips), 2 dry heath, 3 marsh / wet meadow (reeds, soft ground), 4 sandstone, 5 grey rock (as today), 6 sand / gravel shore, 7 red rock, 8 volcanic rock (dark to near-black faces and scree), 9 snow zone. **Rock faces and scree take their colour from the class under them** (grey / red / volcanic / sandstone). In a snow zone the ground, rock faces and conifers above `snowLine` (`project.json`, default 30) are snow-covered; below it the zone is ordinary rock and forest. |
| `clear.png` | grey | Keep-clear mask: no trees, bushes or rocks. Sites stamp their own clearings and fields too. |

Painting in the editor (§3.5) is the main workflow; any paint program can also edit these files.

### 3.3 Vector layer (`layers/vectors.json`)

```jsonc
{ "version": 1, "world": [2048, 1472],
  "rivers":  [{ "id": "bystra", "name": "Bystrá", "class": "major" /* double line on the map | "stream" */,
                "points": [[x, z, width, depth], …] /* listed in the flow direction: the last point is the mouth */,
                "gorge": { "from": 4, "to": 19 } /* optional point range: cliffs to the water, fast deep water, rapids and waterfalls */ }],
  "lakes":   [{ "id": "kamencove", "name": "Kamencové jezero", "polygon": [[x, z], …], "level": 2.0,
                "islands": [{ "id": "hadesey", "name": "Hadesey", "polygon": [[x, z], …], "height": 6 }], "reeds": [[x, z, angle]] }],
  "ridges":  [{ "id": "suche-skaly", "points": [[x, z, height, width], …], "profile": "ridge" /* | "plateau" */, "cliffs": 0.6 }],
  "roads":   [{ "id": "cesta-bystra", "class": "road" /* road 4 u | path 2.5 u | track 1.8 u */, "via": [[x, z], …] }],   // an end inside a site's radius belongs to that site
  "autoRoads": { "linksPerVillage": 2, "maxLength": 260, "class": "path" },   // village links generated by the baker
  "crossings": [{ "at": [x, z], "type": "ford" /* | "bridge" | "stoneBridge" | "none" */ }],   // overrides of the automatic placement; stoneBridge: the one crossing of a town on both banks
  "mainRoads": [{ "id": "mr-west", "class": "road", "via": ["dvojhradi", "brod-nad-sumnou", "loucna", "kamenny-brod"] }],  // site ids or [x, z]
  "navRules": [
    { "id": "zelezne-hory", "type": "barrier", "polygon": [[x, z], …], "minHeight": 14, "gates": ["taldrim"] },   // the Šumná gorge stays closed (K1)
    { "id": "suche-skaly",  "type": "barrier", "polygon": [[x, z], …], "toWater": true },          // closed down to the Bystrá
    { "type": "mustConnect", "a": "loucna", "b": "dvojhradi" },
    { "type": "separate", "a": [x, z] /* vrchovina */, "b": [x, z] /* Ketensko */, "unless": ["bridge-loucna", "ford-sumna-brod", "lake-shore-cernohori"] } ],
  "peaks":   [{ "name": "Vichr", "x": 0, "z": 0, "height": 40 }],                  // a label + an elevation target
  "sites":   [{ "id": "brod-nad-sumnou", "prefab": "village", "name": "Brod nad Šumnou", "x": 959, "z": 671, "rot": 0,
                "params": { "size": "large", "court": true } }],             // §9
  "spawnZones": [{ "id": "z-suche-skaly", "polygon": [[x, z], …], "fauna": { "wolf": 1, "boar": 1 } /* groups per 64² chunk */ }],
  "spawners": [{ "id": "bandit-camp", "type": "bandit", "site": "brod-nad-sumnou", "at": [dx, dz], "count": 4 }],
  "labels":  [{ "text": "Ketensko", "x": 0, "z": 0, "kind": "region" /* | "mountains" | "forest" | "river" | "lake" */ }] }
```

- **Ids are stable strings.** Saves refer to sites, spawn points and objects by these ids, so moving a site in the editor does not
  break saves.
- **Settlements** (`data/settlements.json`) keep their gameplay data (name, type, radius, respawn point, fire pit) but are created
  from the sites: every `village` / `town` site is a settlement. Positions of NPCs, spawners and quest targets in `data/` become
  **site-relative** (`{ "site": "brod-nad-sumnou", "at": [dx, dz] }`), which is almost what they are today (relative to Radim).

### 3.4 Project file (`layers/project.json`)

`{ world: [2048, 1472], pxPerUnit: 0.5, background: "/reference/mapa.jpg", backgroundOpacity, region: [x0, z0, x1, z1] /* the
area baked by default, §10 */, bakeDefaults }`.

### 3.5 The editor (`tools/mapeditor.html`, code in `tools/mapeditor/`)

Opened through the dev server (`http://localhost:3000/tools/mapeditor.html`), in the parchment style of `tables.html`.

- **View**: Canvas 2D, pan (drag) and zoom (wheel), a 64-unit screen grid with screen coordinates, the first region's frame, a ruler in
  world units and in miles.
- **Background**: `reference/mapa.jpg`, adjustable opacity (a file picker as a fallback when it is missing).
- **Layers panel**: visibility, opacity and colour ramp per layer; the active layer.
- **Raster tools**: brush (size 2–200 units, hardness, strength, add / subtract / set / smooth), fill, eyedropper. Forest painting
  picks the type (channel); ground painting picks the class. Undo / redo is a stroke-level diff stack, 100 steps.
- **Vector tools**:
  - Polyline (rivers with width handles and a flow arrow, ridges with height and width handles, roads).
  - Polygon (lakes, islands, spawn zones).
  - Point (sites with a prefab picker (village, town, rock town, lumber camp, charcoal burners' camp), a name field and the params form; spawners; labels; crossing overrides).
  - Snap: a road end snaps to a site's gate.
- **Trace helpers** for the first pass over the novel's map: click along a river on the background to lay its polyline; click a
  settlement's circle or dot to place a `village` / `town` site with the name typed in.
- **Checks**:
  - Rivers must fall along their flow direction (warning arrows where the guide height rises).
  - Every river ends in a lake, another river or a map edge.
  - Islands lie inside their lake; sites do not overlap.
  - Roads reach their sites, and the automatic crossings are listed for review.
- **Preview**:
  - Live hillshade of `elevation` + `relief` + ridges, an approximation of the baker's formula.
  - **"Bake region"** → `POST /api/bake` on the dev server, which runs `bake.js --region` into `world-map/`. The editor then shows the real
    baked ground with hillshade (`preview/`), the generated roads and crossings (built in step 5).
  - **"Play here"** opens `index.html?at=x,z`.
- **Saving**: `PUT /api/layers/<file>` on the dev server (whitelisted names: the 5 PNGs, `vectors.json`, `project.json`). PNGs are
  encoded by the browser (`canvas.toBlob`).
- **Dev server additions** (`tools/devserver.js`): `GET/PUT /api/layers/*`, `POST /api/bake` (spawns the baker and streams its
  progress lines).

### 3.6 What the layers must express: reading `mapa.jpg`

How the map is drawn: double lines labelled in red are **rivers**; single lines are **streams**. Drawn peaks are mountains; mounds are
hills. Pointed trees are conifer forest, round trees deciduous. A **black dot** is a town; a **small circle** is a village. The label
size seems to grade the villages (Loučná, Stříbro and Jívohrad are lettered larger than Sedlo or Pařezov). **The map shows no roads**,
but the names mark the crossings: Brod nad Šumnou is a ford, Dubový most is a bridge. Kamenný Brod ("stone ford") has kept its name, but the
ford is gone: a **stone bridge** in the middle of the town replaced it (§9.2).

| Layer | Features from the map |
|---|---|
| `rivers` (major) | **Bystrá**: west edge → Kamenný Brod → Loučná → Brod nad Šumnou → Dvojhradí → Velenov → east edge (flows east). **Šumná**: from the north (Vichr, Králův Dvůr) through Zvonotoky, Karhany and Ostromeč into the Bystrá at Brod nad Šumnou. **Šerá**: north-west (Temné jezero) past Dubový most into the Bystrá. All of them, and the Vydra, flow into the Bystrá; the Bystrá flows **east** and leaves the map past Velenov (N1). The land falls from the Osnotská vrchovina into the Ketensko lowland. The Šumná runs through Železné hory in an **impassable gorge** (cliffs down to fast deep water, rapids and waterfalls) from below Králův Dvůr to Zvonotoky at its southern mouth (K1). **Skalice**: west edge → Hamr → Smolná → Kamencové jezero at Leinela. **Vrchlice** → Krasínov → **Vydra** → Velenov. **Bouřlivá**: east, into the lake's east end. The lake's outflow at **Ústí** to the west edge. |
| `rivers` (streams) | The single lines: the Osnotská vrchovina and Ketensko streams (around Jívohrad, Duběje, Sekeřice, Meziluží, Nové Údolí), the streams off Železné hory (Taldrim, Zvonotoky) and Černohoří. |
| `lakes` | **Kamencové jezero** (≈ 1 750 × 300 units, from Ústí to Bouřlivá, level 2.0) with the **Hjorteseys** islands (Hadesey, Vyrmasey, Lundesey, Alstasey and smaller), the Govik island; **Temné jezero** in the north-west: a long narrow lake on the upper Šerá, higher than Kamencové jezero, with a ruined village on its bank (a unique site, later). |
| `ridges` + `elevation` | **Železné hory**: the main chain, Oloví / Skalná → Taldrim, with its north-south spine east of Kamenice (high: 30–40, rugged). **Černohoří**: east-west along the lake's north shore, Vysoká the highest (30–40, cliffs toward the lake). **Suché skály**: a narrow north-south rock ridge between Brod nad Šumnou and Dvojhradí (25–32, very rocky). **Pomezní hory**: the south-east corner (25–35). **Peaks** (labels + elevation, N7): **Vichr** (the highest summit of Železné hory, at the north edge, ≈ 40), **Strážnice** (north-east, in Chmurný Hvozd, ≈ 25), **Stínový pahorek** (by Kamenný Brod, ≈ 15), **Přilba** (north of Šestipsy, ≈ 25), **Vysoká** (Černohoří). **Taldrim**: the only pass through Železné hory (X3). |
| `elevation` + `relief` (areas) | **Osnotská vrchovina**: a highland band from Kozinec / Smolná north-east to Karhany (rolling plateau 12–20). The western hills around Trhleny, Březová and Milíře (rolling 8–14). **Ketensko**: a broad lowland basin (4–10, smooth). The Bystrá valley and the lake shore: lowest (3–5). |
| `forest` | **Mrazivý Hvozd** (north-west, mostly deciduous, conifers along the west edge). **Chmurný Hvozd** (north-east, dense deciduous). **Zářivý Hvozd** (east edge). **Jižní Hvozd** (south-west and south-east corners, spruce). The conifer belt along the whole west edge. Spruce on the mountain flanks up to ~30, bare rock above. Scattered small woods everywhere else (the map leaves them out; the game needs them): low density over Ketensko and the vrchovina, a real wood near Starý les. |
| `ground` | Rock by area (X4): **grey** on Železné hory and Suché skály, **volcanic** (dark, near black) on Černohoří, **red** at Červené skály (a bare clearing of radius ≈ 40 in Chmurný Hvozd, almost no vegetation, K6), **sandstone** only at the rock town between Jívohrad and Hluboká. **Snow** zone on the summits around Vichr (X6); heath on the vrchovina; fields around the villages (stamped by the sites); marsh at the river mouths and around Močopád; sand / gravel along the lake. |
| `navRules` | **Železné hory** closed on foot and mounted except the Taldrim pass (X3); **Suché skály** closed down to the Bystrá's south bank (X5); checks: Loučná ↔ Dvojhradí connected, vrchovina ↔ Ketensko separate unless the bridge north of Loučná, the Šumná ford and the **lake-shore route under Černohoří** (K4: Suché skály join Černohoří, and the only other way round is a long, narrow, dangerous shore path from Leinela past Erkendela and Feala to Skandela; a `gate` corridor in the Černohoří barrier, with its own dangerous spawn zones). |
| `fauna` (later) | **Chřestinoh** only in the Hvozdy and at the rock town (X1); the rest is decided later. |
| `labels` | Regions: Ketensko, Osnotská vrchovina; mountains: Železné hory, Černohoří, Suché skály, Pomezní hory; forests: the four Hvozdy; rivers and lakes by name; the island group Hjorteseys (Bělostné ostrovy). |
| `sites` | 5 towns + the island town on Vyrmasey, ~85 villages + the island villages (§9.2), the rock town (N4); the unique places later (§9.4). |

---

## 4. Runtime streaming (`src/stream/`)

### 4.1 Modules

| Module | Thread | Job |
|---|---|---|
| `streamer.js` | main | Rings around the camera target, the request queue (priority: R0 in view > R0 > R1 > R2, nearest first), per-frame budgets, unload with hysteresis |
| `chunkWorker.js` | **2 workers** | fetch the region (or take it from the shared cache) → `DecompressionStream` → `chunkFormat.decode` → **build mesh arrays** (indexed terrain positions + RGBA8 colours, refined shore cells, rock faces, water grid, instance matrices + colours, scatter from seed and masks) → transfer `ArrayBuffer`s |
| `chunkStore.js` | main | Resident decoded data per chunk: heights (`heightAt`, exact including refined cells), water surface, nav tile, shore field; falls back to `coarse.bin` outside R1 |
| `chunkMeshes.js` | main | Wraps transferred arrays in `BufferGeometry` / pooled `InstancedMesh`es, adds and removes them |
| `uploadQueue.js` | main | GPU upload pacing (§4.3) |
| `pools.js` | main | `InstancedMesh` pools by capacity class (256 / 512 / 1 024 / 2 048) and kind; typed-array pools |
| `shoreClipmap.js` | main | The toroidal shore texture (§4.4) |
| `impostors.js` | main | Atlas and impostor instances (§1.4) |

`world/constants.js` and every module that reads world arrays today (`heightAt`, `groundY`, `isBlocked`, forest mask, `vcolAt`) go
through **one facade, `world/worldData.js`**. Step 1 of the migration introduces it on today's world.

### 4.2 Per-frame budget (main thread)

- At most **4 ms** of streaming work per frame, measured with `performance.now()`. The queue stops when the budget is spent.
- At most **1 terrain chunk** (geometry + water) and **2 instance batches** per frame; site building time-sliced at ≤ 4 ms (§9.3).
- Workers never touch three.js objects; the main thread does no decoding.

### 4.3 GPU uploads

- **Indexed terrain.** Today's terrain is non-indexed, flat-shaded geometry: ~0.9 MB per 64² chunk, 41–46 MB for 25 chunks in the
  prototype. Its vertex colours are continuous (one colour per position), so an **indexed** mesh with `flatShading: true` (normals from
  screen derivatives, WebGL2) looks the same at **~0.12 MB** per chunk: 4 225 vertices × 16 B + 24 576 indices × 2 B. Refined shore
  cells and rock faces stay separate small meshes.
- **Controlled upload.** three.js uploads buffers on the first render that draws them. A new chunk mesh is rendered once into a
  1 × 1 off-screen target with a dummy camera on the frame it is created (`renderer.render(uploadScene, uploadCam)`), so the upload
  happens inside the 4 ms budget and not in the middle of the main pass. Chunks enter R0 ≥ 38 units outside the visible area, so no
  popping is visible.
- **Freeing CPU copies.** After the upload, the attribute arrays are released (`attribute.onUploadCallback` → drop the reference) to
  free the CPU copy. Picking does not raycast the terrain; it already uses `heightAt` along the ray.
- **No runtime shader compiles.** Every material (terrain + shore injection, water, vegetation, rock, impostor, site materials) is
  created once at boot and compiled with `renderer.compileAsync(warmupScene, camera)` behind the loading screen. Chunks only share
  these materials (no per-chunk materials or textures).
- **Unload.** Leaving R0 + 1: `geometry.dispose()` for terrain, water and rock faces; `InstancedMesh`es go back to their pool
  (`count = 0`, kept on the GPU, no reallocation); site meshes are disposed by the site. Leaving R1 + 1 drops the decoded data; leaving
  R2 + 1 drops nothing more (the compressed cache is LRU, 32 MB cap).

### 4.4 Shore textures without world-sized textures

- **Fine noise** (today: one 2048² texture over the whole 256-unit map): baked once at boot as a **periodic 1024² tile**, period 64
  units, sampled by world position with `RepeatWrapping`. The same technique as the rock grain tile. Its noise lattices wrap at the
  period.
- **Distance / reed / path field** (today: 513 × 513 over the whole map): a **7 × 7-chunk toroidal clipmap**, 896 × 896 RGBA8
  (3.2 MB). A chunk entering R1 writes its 128 × 128 block with `texSubImage2D` at `(cx mod 7, cz mod 7)` (64 KB upload, < 1 ms).
  The shader samples `fract(worldPos / 448)`. The clipmap covers all of R1 ⊃ R0, so every drawn pixel has data.

### 4.5 Hitch target < 50 ms

| Source of a long frame | Counter-measure |
|---|---|
| Decode, decompress, scatter generation | Worker (~5–15 ms each, off the main thread) |
| Geometry creation | Arrays prebuilt in the worker; main thread only wraps them (≤ 1 ms) |
| GPU upload | Paced, ≤ 1 terrain chunk per frame (~0.2 MB), §4.3 |
| Shader compile | None at runtime (§4.3) |
| Site building (Radim ~40 ms, Lhota ~100 ms today) | Time-sliced generator ≤ 4 ms per frame, started at R1 entry (§9.3) |
| GC of large arrays | Pools for typed arrays and `InstancedMesh`es; no per-frame allocations in the streamer |
| Entity creation (skinned models) | Entities appear at R1 (coarse, no mesh); their meshes are built one per frame when they reach R0; models cloned from cached templates |
| Saving | IndexedDB, async, the JSON built in slices (§8) |

- **Instrumentation.** `streamMaxMs`, chunk loads and uploads per frame go into the F3 panel and the render event log (§19.6). The
  worldbench gets a **mode C "baked"** that replays the same corner loop on the baked world.
- **Fast travel later** (carts along roads, ferries across Kamencové jezero; not now): `streamer.prefetch(x, z)` loads a target
  ahead of time, and a vehicle moving the hero at up to ~25 u/s (3× riding) still streams in time (one chunk border every 2.5 s against
  a decode capacity of ~10 chunks/s). Nothing in this plan assumes the hero only walks.
- **Initial load and teleport.** Fetch the 4–9 regions around the start (~3 MB), decode R0 (25 chunks over 2 workers ≈ 150–250 ms),
  upload, build the start site. **Target < 3 s** from "data loaded" to playable, against 40 s for 16× today.

---

## 5. Entities

### 5.1 Simulation tiers (`src/entities/tiers.js`)

| Tier | Where | Update | Has |
|---|---|---|---|
| **Active** | Chunk in R0, or targeting / targeted by the hero anywhere | Every frame, as today | Mesh, animator, fine A* (local grid), combat |
| **Coarse** | Chunk in R1 or R2 | **2 Hz in R1, 0.5 Hz in R2**, staggered across frames | Record only, no mesh. Wanders inside its leash with straight moves on the coarse height grid; respawn and despawn timers; no combat (the hero is never there) |
| **Frozen** | Beyond R2 | None | Only the spawner state and the chunk delta |

- **Promotion.** Coarse → active builds the mesh, one per frame, as the chunk enters R0. Frozen → coarse re-creates the spawner's
  members from the spawner state (§5.3).
- **Demotion.** Active → coarse disposes the mesh but keeps the record. Coarse → frozen drops the members of spawners that are at full
  strength. Damaged members heal by regeneration anyway, so a member that is still alive is re-created at full health.
- **Exception.** An enemy chasing the hero stays active wherever it is. Its leash (`loseRange` 14–16) ends the chase long before R0's
  edge (±128).
- **Spatial index** (`entities/spatial.js`): entity ids bucketed per chunk. `near()` scans only the chunks it overlaps instead of
  every entity: about 2 800 enemies exist at today's spawn density.

### 5.2 Spawners per chunk

- **Sources**: hand-placed spawners (`vectors.json` / `data/spawners.json`), **spawn zones** expanded by the baker (fauna groups per
  chunk, placed on matching habitat with today's rules: meadow, forest, water edge…), and site-owned spawners (the bandit camp,
  the rock town's spiders).
- **Chřestinoh** (X1) spawns only in spawn zones over the Hvozdy and at the rock town; the baker rejects it in any other zone.
- **Stable ids**: `<sourceId>` for hand-placed ones, `<zoneId>#<n>` for zone spawners. The n-th placement uses the zone's own seed,
  so rebaking an unchanged zone keeps the ids.
- **Location**: each spawn point belongs to the chunk it sits in (`SPAWNS` section). The index lists them all for the map and quests.

### 5.3 Respawn rules (lazy evaluation)

- Spawner state stays as today: `{ slots: [{ enemy, respawnAt }] }`, game-time stamps. **Nothing ticks while frozen.**
- **On thaw** (chunk enters R2), for each slot with `respawnAt ≤ now`, the member is re-created at its spawn point.
  - **Not in sight**: if the hero is within 40 units of the spawn point when a respawn falls due, it waits until the hero is
    farther away. Today's respawn has no such rule.
  - **Bodies**: a body past `loot.corpseTime` is not re-created. Its loot bag is created only if its `expiresAt` is still in the
    future.
- **Saved state**: only spawners that **differ from "full strength, no timers"** are stored (§8).
- **Wildlife wander**: a frozen animal that thaws is placed at `hash(id, floor(now / 300 s))` within its leash, so herds are not
  always where the hero left them, with no simulation cost.

### 5.4 NPCs, mounts, loot bags

- **NPCs** belong to their site and are created when the site is built (R1). Their saved state (conversation counts, quest flags)
  lives in `gameState` as today, independent of residency.
- **Mounts**: the hero's ridden mount travels with the hero. A riderless mount left far away is frozen with its chunk (its record
  keeps `x, z`). "Send to the hitching post" over a long distance is resolved when it thaws: it is at the post.
- **Loot bags** are stored in the delta of the chunk they lie in while that chunk is frozen; expired ones are dropped on thaw.

---

## 6. Pathfinding: HPA* across chunks (`src/nav/hpa.js`, baked by `worldgen/hpaGen.js`)

### 6.1 Structure

- **Level 0**: the 1-unit walk grid, one 64 × 64 tile per chunk (the `NAV` section), the same rules as today.
- **Clusters = chunks.** On each shared border, maximal runs of cell pairs walkable on both sides form **entrances**. A run ≤ 6 cells
  gets one transition node in its middle; a longer run gets two, at its ends (Botea et al.). Typically 2–8 per side, shared by two
  chunks: ~20–28 nodes per chunk, **~18 k nodes** in total.
- **Intra-cluster edges**: the baker runs Dijkstra from each node inside its chunk (64 × 64 = 4 096 cells, < 1 ms each) and stores
  the cost (u16, 1/8 unit) for every connected pair.
- **Mounted graph**: the same with the mount clearance (cells that are `roomy` for c = 1.5, §15). Graphs are only for walking and
  riding; the cost is about 2× the graph size.

### 6.2 `hpa.bin`

```
'BHPA' · u16 version · u32 nNodes · u32 nEdges
nodes  nNodes × { u16 chunk · u8 x · u8 z · u8 flags }                   (5 B)
edges  CSR: u32 firstEdge[nNodes + 1] · nEdges × { u32 to · u16 cost }   (6 B)
```

About 18 k nodes, ~400 k directed intra-edges (≈ 280 pairs per chunk) + ~40 k inter-edges per graph: **≈ 2.7 MB raw, ~1.2 MB
compressed per graph.** Loaded once; both graphs ≈ 5 MB in memory.

### 6.3 Query

1. If the start and goal are within the 3 × 3 chunks around the start, run plain A* on the decoded tiles, as today (37 k cells,
   today's 7–30 ms class).
2. Otherwise, insert the start and goal: a local Dijkstra from each to the entrances of its chunk. Nav tiles are tiny and all are
   kept compressed in memory (0.5 MB), so even far chunks decode in ~0.1 ms.
3. Run A* on the abstract graph, about 18 k nodes: **≤ 5 ms** for a corner-to-corner path.
4. **Refine lazily.** The walker refines only the next 2 abstract edges into level-0 paths (A* inside one chunk), then string
   pulling as today. A cross-world click never costs more than a local path at a time.

- **Dynamic obstacles** (NPCs, dummies, mounts, occupied cells) are handled at level 0 only. They are small and never cut a chunk
  in two.
- **Who uses it**: the hero (clicks, also on the full map, later "travel to"), quest NPCs walking between sites (if added). Enemies
  keep using local A* (leashed). Coarse-tier entities do not pathfind.

---

## 7. Minimap and full map

### 7.1 Baked tiles

- **Pyramid**: 256 × 256 px PNG-8 (indexed, ≤ 128 colours: the parchment palette with shades; the baker quantises).

  | Level | px / unit | Grid | Tiles |
  |---|---|---|---|
  | L0 | 4 | 32 × 23 (one per chunk) | 736 |
  | L1 | 2 | 16 × 12 | 192 |
  | L2 | 1 | 8 × 6 | 48 |
  | L3 | 0.5 | 4 × 3 | 12 |
  | L4 | 0.25 | 2 × 2 | 4 |

  **992 tiles, ~18 MB.**
- **Content**: exactly today's `mapImage.js` rules (vertex colours, forest canopy, rock town, rock faces, water by depth, ford,
  bridges, palisades, hillshade, parchment tint, building footprints), ported to `worldgen/mapPaint.js` on typed arrays. The PNG
  encoder (`tools/bake/png.js`, zlib + CRC, ~120 lines) is our own.
- **Runtime** (`map/tiles.js`):
  - Tiles are fetched and decoded with `createImageBitmap` in the chunk worker and kept in an LRU of 96 bitmaps (~24 MB).
  - `mapView.js` draws the tiles of the level matching the zoom, turned 45° as today (one `ctx.setTransform`, a `drawImage` per tile),
    then fog, edge and markers.
  - The minimap needs ~3 × 3 L0 tiles. The full map at "whole world" needs L3–L4.
  - Settlement and region names come from `index.json` labels.
- **The world-sized map canvas goes away**: 131 MB at 25×, and it would be 193 MB at the target size.

### 7.2 Fog of war per tile

- The exploration cell stays 2 units. A chunk has 32 × 32 cells = **128 bytes**.
- **In memory**: `Map<chunkIndex, Uint8Array(128) | FULL>`. A chunk becomes `FULL` when all its bits are set. Untouched chunks are
  absent.
- **Drawing**: one global **fog canvas of 1024 × 736 px** (one px per cell, 3 MB), updated incrementally for the cells revealed since
  the last draw. It is scaled with smoothing and the feather blur, as today's 128 × 128 one.
- **Saved** sparsely (§8): `FULL` chunks as a list of indices, partial chunks as base64 (172 chars each). Worst case, every chunk
  partial: 736 × 172 ≈ 127 KB; realistic ≤ 40 KB. Today's whole-map base64 grows to 126 KB at the target size.

---

## 8. Saves

### 8.1 Storage: IndexedDB (`src/state/db.js`)

- Database `bohemian-diorama`, stores:
  - `saves` (key: slot): `{ format, version, savedAt, core }`, where `core` is today's `gameState` without `entities` and
    `spawners`.
  - `chunks` (key: [slot, chunkIndex]): the chunk delta.
  - `explore` (key: slot): the sparse exploration mask.
- **One transaction per save.** Only chunks whose delta changed since the last save are written. Autosave every 60 s and on page hide
  stay as they are.
- `navigator.storage.persist()` is requested on first save, so the browser does not evict it.
- **Export / Import** still produce one JSON file: core + all deltas + exploration, typically 50–200 KB.
- **Old saves** are not carried over (§8.2).

### 8.2 Chunk delta (only differences from the baked world)

```jsonc
{ "v": 1,
  "spawners": { "z-wolves-n#3": { "slots": [{ "enemy": "enemy-…", "respawnAt": 5123.4 }] } },   // only non-default
  "entities": { "enemy-17": { …record… }, "loot-4": { …bag… } },     // dynamic entities that were in this chunk when it froze or was saved
  "world":    { "radim/door-3": { "open": true }, "f-12/chest": { "looted": true } } }        // stable object ids (site id / object id)
```

- **Size estimate**: core 30–40 KB (pack, skills, quests, food, equipment); spawner deltas a few KB; ≤ 100 touched chunks × ≤ 1 KB;
  exploration ≤ 40 KB. **Typically 100–200 KB, worst case well under 1 MB.** That would fit localStorage too, but its synchronous
  `setItem` of a growing JSON on the main thread is a hitch source, hence IndexedDB.
- **`SAVE_VERSION` 12, no migration** (decided, Q12): an older save is rejected with a message ("Uložená hra je ze starého světa") and
  the game starts fresh with the character creation. `MIGRATIONS` up to 11 stay for the 256 test world's saves, which use a separate
  key.

---

## 9. Sites (placed prefabs, `src/sites/`)

### 9.1 What a site is

A placed instance (`vectors.json` `sites[]`: `id, prefab, name, x, z, rot, params`) of a **prefab module** `src/sites/<prefab>.js`:

```js
export default {
  id: 'village', footprint(S) { … },                          // radius or polygon from the params: chunk overlap, no-scatter mask, editor
  plan(S) { … },         // BAKE + RUNTIME: the layout from seed + params + terrain (houses, ring, gates, court, fields) → plain data
  stamp(S, plan) { … },  // BAKE: height targets & blends (terraces, pads, earthworks), masks (no forest, fields, path, moat level),
                         // nav obstacles (footprints, palisade posts, gate corridors), road anchors (the gates)
  mapPaint(S, plan, P) { … },  // BAKE: footprints on the map tiles
  build(scene, S, plan) { … }, // RUNTIME: a generator that yields between parts → meshes
  entities(S, plan) { … },     // RUNTIME: NPCs, dummies, mounts, site-owned spawners, the settlement record, the fire pit
  dispose(S) { … },
};
```

- **`S`** is the site context: origin, rotation, `rng(pass) = mulberry32(seedOf(worldSeed, 'site', id, pass))`, the params and a
  terrain probe (heights, slopes, water distance and direction under the footprint, from the layer-generated terrain before stamps).
- **`plan()`** is deterministic and cheap. The baker runs it to stamp the terrain and paint the map; the game runs it again at
  runtime to build the meshes, and gets the same plan from the same seed.
- **All positions are site-local**, so a site can be placed anywhere.

### 9.2 Two generic settlement prefabs (decided, Q9)

The names Radim and Lhota are retired. Their code becomes two **parametric generators**:

| Prefab | From today's code | Used for |
|---|---|---|
| `village` | `village.js`, `court.js`, `hitching.js`, Radim's part of `layout.js`, `firePits.js` | **Every small circle** on the map (~85) |
| `town` | `lhotaLayout.js`, `lhotaTown.js`, `lhota.js` | **The five black dots**: Kamenný Brod, Dvojhradí, Velenov, Králův Dvůr, Erkendela |

**`village` params** (all optional; missing ones come from the seed):

| Param | Values | Effect |
|---|---|---|
| `size` | `small` / `medium` / `large` | Houses 4–7 / 8–13 / 14–20; ring radius — / 22 / 30; fields 1–2 / 2–4 / 4–6 strips |
| `palisade` | true / false | Default: false for small (open hamlets), true for large, 50 % for medium |
| `gates` | 1–3 | Only with a palisade; the first gate faces the main road (from the baked road network), the others spread |
| `court` | true / false | The princely court; **only where the params say so** (default false). Villages with a court: Brod nad Šumnou (N2) |
| `riverMode` | `oneBank` (default) / `bothBanks` | `bothBanks`: the river flows through the middle, **a ford joins the banks, never a bridge** (a `ford` in `crossings[]` may set its place; a bridge there is left out and reported). Each bank is planned on its own: at least a third of the houses, its lanes, its part of the palisade with a gate; the green, well and fire pit on one bank (DESIGN.md §8.0.11). The site's point must lie within 45 units of a river |
| `houseMix` | weights | `house`, `longhouse`, `workshop`, `granary`, `barn` |
| `waterfront`, `style` | `waterfront` (was `style: 'lake'`, still read); `style`: a look preset (DESIGN.md §8.0.5) | waterfront: the shore villages with Nordic names (Leinela, Hoydal, Feala, Skandela, Orskinde, Elvegen, Ardsjende, Ravelby, Naergra, Akkarde, Lyasne, Govik, Breines). The same houses now, with jetties; a separate building style may come later (N5). Also the island villages of the Hjorteseys (X7). |

**`town` params**:

| Param | Values | Effect |
|---|---|---|
| `size` | `medium` / `large` | Ring radius 34 / 46; houses, workshops, market stalls in proportion |
| `gates` | 2–4 | The first one faces the main road (with `urbanCore` or `bothBanks`: every road that reaches the town gets one, as far as they go round; `bothBanks`: at least one on each bank) |
| `moat` | `none` / `dug` / `river` / `lake` | `dug` = Lhota's moat; `river` / `lake` = the water itself guards that side, the moat only where there is no water. Where it reaches the river or lake it opens into it and carries its level (DESIGN.md §8.0.7) |
| `riverMode` | `oneBank` (default) / `bothBanks` | `bothBanks`: the river flows through the middle, the wall encloses both halves and ends at a small corner tower on each bank where it meets the river; the only crossing is one **stone bridge** in the centre (a `stoneBridge` in `crossings[]`; without an entry the baker adds it). The site's point must lie within 45 units of a river |
| `urbanCore` | true / false (default) | A dense centre: an irregular street network between the gates and the market, closed rows of two-storey timber houses along it, yards, sheds and gardens behind them, looser single-storey houses and workshops toward the wall (DESIGN.md §8.0.6). Without it the looser layout |
| `court` | true / false | A princely court inside the ring |
| `wall` | `palisade` (default) / `stone` | `stone`: an early medieval hillfort wall, a dry-stone front on an earth-and-timber rampart with a log breastwork, gates under timber towers (DESIGN.md §8.0.8). Works with every other param |
| `market` | true / false | Default true |
| `twin` | true / false | Dvojhradí (N6): a **barracks** like a small castle with one stone tower on the bank of the Bystrá, and a **larger castle** on the hilltop inside the town. Needs new stone building types (stone tower, curtain wall, keep, hall). **Built after the first region is playable** (step 13); until then Dvojhradí is a normal large town |
| `style` | a look preset (DESIGN.md §8.0.5) | a lake look for the town on Vyrmasey (X7), once designed |

**Variation and adapting to the terrain** (in `plan()`):
- No two settlements look the same: the seed varies the rotation (beyond `rot`), house positions on their rings, house variants,
  roof materials (thatch, shingle), palisade wood tones, the green and the fields.
- **Slope**: the terrain probe measures the slope under the footprint. Up to ~6.5° the site gets one flat terrace (as Radim today);
  steeper ground keeps its **natural slope**, smoothed and eased to at most 10°, with a level pad cut into the slope under every
  building (soft banks, never vertical), the lanes eased to under 12°, the court along the contour (Králův Dvůr in Železné hory;
  DESIGN.md §8.0).
- **River**: the ring keeps out of the channel and its banks. On the river side the palisade runs along the bank (the river is the
  moat; the dug moat on the other sides opens into it at both ends, at its level), and no houses stand within 4 units of the water. A gate with a road from the far bank gets its own bridge there (stone for `wall: "stone"`, else timber; `crossings[]` overrides it); without such a road no gate faces the river (DESIGN.md §8.0.10).
- **Lake**: the ring becomes a half ring anchored on the shore (Erkendela), with a waterfront of jetties instead of a wall on the
  lake side.
- **Clearing**: every settlement stamps a clearing (`clear` mask) and fields around itself, so forests stay out.

**The towns** (courts per N2: Kamenný Brod, Dvojhradí, Králův Dvůr; Brod nad Šumnou is the only village with one):

| Town | Place on the map | Params |
|---|---|---|
| **Kamenný Brod** | In the west, on **both banks** of the Bystrá, which flows through the middle of the town; the peak Stínový pahorek beside it. The only crossing is the **stone bridge** in the town centre (no ford); the main road from Loučná comes in through a gate and crosses it where it needs to | large, gates 3 (at least one on each bank), moat river, court true, **riverMode bothBanks**, **urbanCore true**; crossing override `stoneBridge` at the town |
| **Dvojhradí** | On the **south bank** of the Bystrá east of Suché skály (K3), the end of the first region; a **bridge** over the Bystrá at the town carries both main roads to the north bank, the barracks (N6) guards its bridgehead | large, gates 4, moat river, court true, **urbanCore true**; twin true from step 13 |
| **Velenov** | Where the Vydra joins the Bystrá, east | medium, gates 3, moat river, **urbanCore true** |
| **Králův Dvůr** | In Železné hory on the Šumná | large, gates 2, moat none, court true (the king's court), **urbanCore true**, on the natural slope with pads |
| **Erkendela** | On the north shore of Kamencové jezero under Černohoří | medium, gates 2, moat lake, half ring with jetties; the looser layout |
| **(Vyrmasey)** | The only town on the islands (X7); no black dot on the map | medium, style lake, moat lake; the looser layout |

The entry of Kamenný Brod in `vectors.json` (the point on the Bystrá, the crossing at the same place):

```json
"sites": [{ "id": "kamenny-brod", "prefab": "town", "name": "Kamenný Brod", "x": 0, "z": 0, "rot": 0, "params": { "size": "large", "gates": 3, "moat": "river", "court": true, "urbanCore": true, "riverMode": "bothBanks" } }],
"crossings": [{ "at": [0, 0], "type": "stoneBridge" }]
```

**Village sizes**: the villages lettered larger on the map are `large`: Stříbro, Vížka, Loučná, Železná, Brod nad Šumnou, Jívohrad,
Štíty, Lípovec, Jíloviště, Žleb, Sněžná. The rest are `medium` or `small` by seed, except places whose names say it (Sedmidomí
"seven houses": small).

### 9.3 Today's content moves to Brod nad Šumnou

Stařešina Vlastimil, Kupec Bořek, the test merchant, the bandit quest (and its bandit camp), the hitching post with the mounts, the
training dummies and the fire pit move to **Brod nad Šumnou**:

- `village`, large, court true, palisade, 2 gates.
- **Why Brod nad Šumnou:**
  - It sits in the middle of the first region, where the Šumná joins the Bystrá.
  - The road needs a ford and a bridge right there: the same situation as Radim's ford and bridge today.
  - Dvojhradí, the region's town, is ~550 units east along the valley: the first journey.
  - Loučná is ~190 units west.
  - The rocky Suché skály ridge (rock faces, wolves, the bandit camp in its foothills ~100–130 units south-east) is next
    door.
- **Data.** NPC, spawner and quest positions in `data/` become relative to the `brod-nad-sumnou` site. The dummies and the hitching
  post become optional parts of the village prefab (`params.dummies`, `params.hitching`).
- **Dvojhradí** gets the market and a fire pit, like Lhota today.

### 9.4 Crossings and unique places

- **Crossings** are not sites. Today's `bridge.js` and `ford.js` become crossing builders (`src/sites/crossings/`). The baker places
  them where a road meets a river (§2.2 pass 4), with overrides in `crossings[]`. A crossing stamps its terrain (a ford raises and
  widens the bed, a bridge sets its deck and abutments) and is built at runtime like a small site. A site on both banks brings its own:
  a town a stone bridge, a village a ford as wide as the river (`siteCrossings`, DESIGN.md §8.0.11).
- **The rock town** prefab (`rocktown`, from `sandstone.js`) goes **between Jívohrad and Hluboká** in the first region (N4): sandstone
  towers, Scots pine forest, the spiders and the Chřestinoh. It is the only sandstone on the map. It also stays in the test world.
- **Work camps** (DESIGN.md §8.0.9), placed by hand in the forests, with named anchors for quests (`npc`, `npc2`, `questItem`, `campfire`, `entrance`; `npcs.json` and
  `spawners.json` refer to them with `{ "site": "<id>", "anchor": "npc" }`):
  - `lumbercamp` (Dřevorubecký tábor), radius 12–18: `size` small / medium, `shelter` hut / tent / both.
  - `charcoal` (Milířiště), radius 12–16: `size` small / medium, `kilns` 3–5.
  Leave them out of the automatic village roads; draw a path to one, or leave it hidden in the forest. That path stays on the camp's own bank of a major river: it joins the
  nearest road or settlement there; with none the editor and `verify.js` report it.
- **Islands** (X7): the Hjorteseys villages and the Vyrmasey town are not reachable on foot; they wait for boats or ferries. Automatic
  roads skip them.
- **Unique places for later** (each its own prefab; not in the first region):
  - **Taldrim** (X3): the fortress in the middle of the pass, two large stone towers, the road leads through its gates; the pass is
    the only way through Železné hory.
  - **The ruined village at Temné jezero** (N3).
  - Ledové sluje, Červené skály (the site at the centre of the red-rock clearing, K6), Královské doly.
  - Also on the map, to decide: Bramův mlýn (a mill), Dubový most (a bridge village).
  - Vichr, Strážnice, Stínový pahorek, Přilba and Vysoká are **peaks** (labels + elevation), not sites (N7; Stínový pahorek only a label for now, K5).

---

## 10. Migration plan

**Rules while it runs:**
- Everything happens on `world-streaming`.
- **`main` gets only critical fixes**, no new content features. A fix on `main` is merged into `world-streaming` right away.
- `world-streaming` is merged into `main` when the first region is playable (end of step 11) and you accept it; from then on every
  push to `main` deploys the region world to Pages.

Each step ends with the game playable and checked: the game itself, `tools/worldbench.html` (on the 256 test world), the
regression screenshots, and from step 5 `bake.js` + `verify.js`. Sizes: **S** ≈ 1 session, **M** ≈ 2–4 sessions, **L** ≈ 1–2 weeks
of sessions; lines are a rough count of new or changed code.

### 10.1 The first region

**Screens x 11–24, z 8–14 (14 × 7 = 98 screens, 896 × 448 units, 13 % of the map): world x 704–1600, z 512–960.**

In it (positions from `mapa.jpg`, in world units):

| | Sites |
|---|---|
| Town | **Dvojhradí** (1476, 872) |
| Large villages | **Brod nad Šumnou** (959, 671, today's content), **Loučná** (784, 761), **Jívohrad** (1245, 659), **Štíty** (on the western foot of Suché skály, ≈ (965, 830), reached from Hliniště and Loučná, K2) |
| Villages | Olšina, Karhany, Ostromeč, Žernoseky, Hliniště, Šestipsy, Vrbice, Pařezov, Osek, Sedlo, Nové Údolí, Hluboká, Sekeřice, Mrcholovy, Černava, Bukovany, Hůrka (17) |
| Rock town | Between Jívohrad and Hluboká (N4), about (1290, 715) |
| Terrain | Suché skály (grey rock ridge, closed down to the Bystrá), the peak Přilba, the edge of the Osnotská vrchovina, the Ketensko lowland |
| Main roads | Dvojhradí – Brod nad Šumnou – Loučná (– Kamenný Brod, beyond the region) and Dvojhradí – Hluboká – Osek (– Taldrim, beyond) (X2) |
| Crossings | A **bridge over the Bystrá north of Loučná**, east of the Šerá's mouth (K7); along the **north bank** east; a **ford over the Šumná** into Brod nad Šumnou; fords over the Jívohrad stream; a **bridge over the Bystrá at Dvojhradí** (the town is on the south bank, K3) (X5) |

- Distances: Loučná → Brod nad Šumnou ≈ 200 units, Brod → Dvojhradí ≈ 550, Loučná → Dvojhradí ≈ 700 (≈ 90 s walking, 85 s riding).
- **Baked area**: the regions covering it plus a margin, rx 2–6 × rz 2–3 = 20 × 8 = 160 chunks (x 512–1792, z 512–1024), so the
  terrain does not end at the edge of what is walkable.
- **Boundary**: the hero is held inside the rectangle by today's world-edge rule (an invisible wall, the map shows the land beyond
  under fog). The layers of the rest of the map can be painted at any time and are simply not baked yet.

### 10.2 Steps

| # | Step | Leaves | Size |
|---|---|---|---|
| 0 | **Baseline, hitch hunt, Pages**: find today's 16–18 frames over 50 ms per minute (§19.6 event log, worldbench) and fix the cheap ones; `.github/workflows/pages.yml` deploying today's game (no bake yet), `tools/pages.js`. (Worldbench mode C moves to step 5, where a baked world exists.) **Result:** the hitch recorder (DESIGN.md §19.7); the game's own frame work has no hitches (max 20 ms), the benchmark's long frames are outside it and need a visible-window run | Same game, hitch recorder, live on Pages | S (~150) |
| 1 | **World facade** `world/worldData.js`: every reader of world arrays (`heightAt`, `groundY`, `waterLevelAt`, `isBlocked`, forest, `vcolAt`, shore) goes through it; `WL` replaced by `waterLevelAt` (~50 places). **Result:** `world/worldData.js`, `world/waterLevel.js`, 56 places; the regression check (DESIGN.md §19.8) proves the same world, scene, shaders and views | Same world, same look | M (~700 changed) |
| 2 | **Layer format + editor MVP**: `layers/` format, `tools/mapeditor.html` with `mapa.jpg` as the background, raster brushes, vector tools, trace helpers, save via the dev server. No game change, so **you can trace the novel's map here** (rivers, the lake and islands, ridges, all ~90 settlements with names) while the engine work continues. **Result:** `layers/` (format in `layers/README.md`), the editor in `tools/mapeditor/` (DESIGN.md §37), `PUT /api/layers/*`; "Bake region" and "Play here" wait for the baker (step 5); the regression check is ok against step 1 | Game unchanged; editor usable | L (~2 200) |
| 3 | **Pure worldgen + derived seeds**: `src/worldgen/` without `three` (elevation from layers and ridges, rivers / lakes with the water-surface field, shores against the local surface, colours, placement, nav, generated roads + crossing points); `tools/bake/fromLayout.js` writes `layers-test/`; the game generates the **256 test world from those layers in the browser**. **Result:** 14 pure modules in `src/worldgen/` (the whole pipeline also runs in Node, 0.5 s), `world/landform.js` and `world/placing.js` as the game's side, placement per 64-unit chunk with densities instead of counts, the hand-built sites plugged in through hooks (stamps, ground colours, earthworks, site water, exclusions, road anchors) until step 4; regression check against step 2: every world hash differs, shaders identical; measured the same way, height, water, upland, slopes, walkable area, roads and object counts agree within a few per cent (DESIGN.md §3.1). Also: the dev server reports its version and the .bat files, the editor and the tables warn about an outdated one | The test world, rebuilt from layers (the same in kind, not tree for tree) | L (~2 500, mostly moved code) |
| 4 | **Generic prefabs**: `village` (from Radim) and `town` (from Lhota) with the params of §9.2, terrain adaptation (terraces, river, lake), crossings (`bridge`, `ford`), `rocktown`, later also the work camps `lumbercamp` and `charcoal` and a town's stone wall; content in `data/` made site-relative. In the test world, Radim becomes "a large village with a court" and Lhota "a large town with a dug moat"; a debug page `tools/sites.html` shows a prefab with any seed and params. **Result:** `src/sites/` (pure plans: ring, probe, terraces, placement, `village`, `town`, `rocktown`; builders in `sites/build/`, crossings in `sites/crossings/`), `world/sites.js` (the `SITES` aggregator that replaced the step 3 hooks), `data/` positions as `site` + `at`; two art-direction params `gateAt` and `courtAt` keep Radim's and Lhota's gates and court where they were; the regression check against step 3: shaders identical, every world hash differs, heights change only inside the two sites' footprints and on the road corridors (0 vertices elsewhere); per-chunk hashes added for the next steps (DESIGN.md §8.0, §19.8) | The test world with prefab settlements | L+ (~2 500) |
| 5 | **Baker + chunk format**: `tools/bake/bake.js`, `verify.js` (with the nav connectivity checks), `chunkFormat.js`, regions, index, PNG writer; the game loads the baked test world (all 16 chunks at start, no streaming yet); the Pages workflow bakes; worldbench mode C. **Result:** DESIGN.md §38; one pipeline for the baker, the game and the checks (`worldgen/pipeline.js`), the walk-grid marks taken out of the mesh builders; regression check against step 4: every data, scene and shader hash identical, baked and generated; bake 1.3–2.3 s, 2.77 MB, load 2.8 → 2.25 s; the editor's main road, nav check and Bake tools; `layers/` baked as a dry run | Baked world, no world generation at startup | M (~1 600) |
| 6 | **Streaming**: `src/stream/` (workers, rings, indexed terrain, upload pacing, pools, shore clipmap, periodic shore tile, materials compiled at boot); tested on the **first region** as traced in step 2 (rough layers are enough), worldbench mode C | The first region walkable; 1.5 GB never approached | L (~2 000) |
| 7 | **Entities**: tiers, spatial index, per-chunk and zone spawners, lazy respawn, bags in deltas | Living region at stable FPS | M (~900) |
| 8 | **HPA\***: `hpaGen` in the baker, `nav/hpa.js`, lazy refinement; the 150 k cap goes away | Clicks across the region | M (~700) |
| 9 | **Map tiles + sparse fog**: `mapPaint` in the baker, `map/tiles.js`, the fog canvas, labels; `buildMapImage` stays only for the test world | Maps of the region | M (~800) |
| 10 | **Saves**: IndexedDB, chunk deltas, sparse exploration, `SAVE_VERSION` 12 (old saves rejected) | Saves of the region | S–M (~450) |
| 11 | **The first region, playable**: your painted layers for screens 11–24 × 8–14, Brod nad Šumnou with today's NPCs and quests, Dvojhradí with the market, the zone spawners, bake → play loop; editor polish from real use → **merge to `main`** | The real first region on Pages | **L for painting (you)**, M of tooling and fixes |
| 12 | **Performance pass on the laptop**: impostors, zoom LOD, grass halving, optional coarse terrain; each behind a flag, kept only if worldbench mode C shows a gain | Final frame rate | M (~600) |
| 13 | **Growing the world**: Dvojhradí as `twin` with stone buildings (N6); more regions in the order you paint them; the unique sites (§9.4) as their own prefabs, Taldrim first (it opens the way to Králův Dvůr) | The whole map | Per region: painting + S |

- **Order rationale.** Steps 1–5 work on the 256 test world, so every change can be compared with the game as it is now. Step 2 is
  early because painting is the long pole and can run in parallel with steps 3–6. Steps 7–10 are independent of each other after
  step 6.
- **DESIGN.md** is updated at every step: §3, §4, §15, §19, §25 change substantially; new sections for sites, baking and streaming.

---

## 11. Decisions, risks and open questions

### 11.1 Your decisions

| # | Decision | Where it is in the plan |
|---|---|---|
| Q1 | World 2048 × 1472 (the map's aspect ratio) | §1.1 |
| Q2 | The map is `reference/mapa.jpg`, not committed; ~400 miles across | §1.1, §3.6 |
| Q3 | `maxHeight` ≈ 40; mountains as ridges and plateaus with rock faces; the occlusion silhouette stays | §2.2, §3.2, §3.3 |
| Q4 | No sea; Kamencové jezero (with islands) is the main water body; rivers end in it or at the map edge; fords and bridges placed automatically at road × river, with an override | §2.2, §2.5, §3.3, §9.4 |
| Q5 | Layer PNGs are committed; "no image files" stays for game graphics | §3.1, CLAUDE.md |
| Q6 | `world/` is not committed; GitHub Actions bakes and deploys to Pages on every push to `main` | §2.6, `.gitignore` |
| Q7 | Derived seeds per chunk / site / pass | §2.1, CLAUDE.md |
| Q8 | The 256 world stays as the test world | §3.1, §10.2 |
| Q9 | Two generic prefabs, `village` and `town`; Radim and Lhota retired; today's content to Brod nad Šumnou; unique places later | §9.2–§9.4 |
| Q10 | No fast travel yet, not blocked | §4.5 |
| Q11 | Region first: screens 11–24 × 8–14 | §10.1 |
| Q12 | Old saves: fresh start | §8.2 |
| N1 | The Bystrá flows east; the Šerá, Šumná and Vydra flow into it; the land falls from the vrchovina into Ketensko | §3.6 |
| N2 | Princely courts: Brod nad Šumnou, Kamenný Brod, Dvojhradí, Králův Dvůr | §9.2 |
| N3 | Temné jezero is a long narrow lake; a ruined village on its bank (unique site, later) | §3.6, §9.4 |
| N4 | The rock town between Hluboká and Jívohrad, in the first region; no sandstone elsewhere | §9.4, §10.1 |
| N5 | Lake villages: the `village` prefab, `lake` style | §9.2 |
| N6 | Dvojhradí `twin` (barracks with a stone tower on the river, castle on the hilltop), after the first region | §9.2, step 13 |
| N7 | Vichr, Strážnice, Stínový pahorek are peaks | §3.3, §3.6 |
| N8 | First region x 11–24, z 8–14 | §10.1 |
| X1 | Chřestinoh only in the Hvozdy and at the rock town | §3.6, §5.2 |
| X2 | Main roads Dvojhradí – Brod – Loučná – Kamenný Brod and Dvojhradí – Hluboká – Osek – Taldrim – Králův Dvůr | §3.3, §10.1 |
| X3 | Taldrim is the only pass through Železné hory; a fortress with two stone towers; the rest impassable (checked on the nav grid) | §2.2, §3.3, §9.4 |
| X4 | Rock types: red (Červené skály), volcanic (Černohoří), grey (Suché skály, Železné hory), sandstone (rock town) | §3.2, §3.6 |
| X5 | Suché skály closed down to the Bystrá; the route is a bridge north of Loučná, the north bank, the Šumná ford | §2.2, §10.1 |
| X6 | Snow on the summits around Vichr | §3.2 |
| X7 | Island villages (lake style) and a town on Vyrmasey | §9.2, §9.4 |
| — | `main`: only critical fixes during the migration | §10, CLAUDE.md |

### 11.2 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| **Water at many levels** (today one `WL` everywhere) | Touches terrain, shore shader, waves, wading, walk grid, map, paths | Step 1 routes everything through `waterLevelAt`; rapids instead of sloped planes |
| **Generic prefabs vs. today's look**: Radim and Lhota were hand-tuned to one spot; a generator must work for ~90 places | Odd layouts on slopes and banks | `tools/sites.html` (step 4) shows any seed and params; a check in `verify.js` that every site fits (slope, water, overlap) and a list of the failures to fix by params (the site part exists since step 4: the prefabs grow their ring and place the court first, `verify.js --sweep` / `--real`, DESIGN.md §8.0, §8.0.4) |
| **Mountains up to 40 in an orthographic iso view** (today 18.5 at view height 36) | Occlusion, unreadable ground | Ridges and plateaus instead of cones; the occlusion silhouette; the camera does not change |
| **Painting 736 screens** | The long pole | Region first; ridges and rivers as vectors (few clicks); forests, ground and spawn zones as coarse paint; villages, fields, roads and crossings generated |
| **The map has no roads** | Roads must be drawn or generated | `autoRoads` links every village to its nearest neighbours and the towns; you draw only the main roads |
| **GPU time is per view** (17–19 ms on the laptop even at 1×) | Streaming will not raise the frame rate above today's ~40–48 FPS | Step 12 (impostors, LOD) and the existing dynamic resolution |
| **Determinism across Node and browser** (float maths, `Math.fround`) | Baked data and runtime scatter disagree at chunk borders | Scatter is generated from baked masks only; shared `worldgen` code; a bake-vs-browser checksum test in `verify.js` |
| **Workers and import maps**: module workers do not see the page's import map | `three` cannot be imported in the worker by name | Workers stay three-free |
| **IndexedDB eviction / private mode** | Lost saves | `navigator.storage.persist()`, an export reminder, a localStorage fallback for the core state |
| **Pages is public** | Every push to `main` publishes the game | The repository is already public; `reference/` and the local tools are never deployed |

### 11.3 Conflicts with the map, resolved

| # | Decision | Where |
|---|---|---|
| K1 | The Šumná runs through Železné hory in an impassable gorge (cliffs, fast deep water, rapids, waterfalls); Zvonotoky at its southern mouth; Taldrim stays the only way through | §3.3, §3.6 |
| K2 | Štíty on the western foot of Suché skály, reached from Hliniště and Loučná | §10.1 |
| K3 | Dvojhradí on the south bank of the Bystrá; a bridge at the town carries both main roads north | §9.2, §10.1 |
| K4 | Suché skály join Černohoří; the lake shore under Černohoří is a second, long and dangerous route between the vrchovina and Ketensko (a narrow shore path, a gate of the Černohoří barrier, dangerous spawn zones); otherwise the Bystrá's north bank is the only connection | §3.6 |
| K5 | Stínový pahorek only a peak label for now | §9.4 |
| K6 | Červené skály: a bare red-rock clearing (radius ≈ 40) in Chmurný Hvozd, the site at its centre | §3.6, §9.4 |
| K7 | The bridge north of Loučná is east of the Šerá's mouth | §10.1 |
| K8 | The islands unreachable until boats or ferries exist; Vyrmasey is the sixth town | §9.2, §9.4 |
