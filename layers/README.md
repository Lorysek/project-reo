# Map layers (`layers/`)

The authored input of the world baker (ARCHITECTURE-WORLD.md §3): coarse intentions that the baker turns into terrain, water,
forests, roads and sites. Edited with the map editor (`editor.bat` → http://localhost:3000/tools/mapeditor.html); any paint program
can also edit the PNGs. These files are committed (they are authored data, not game graphics). `layers/backup/` holds the dev
server's backups (the last 10 saves per file) and is not committed.

World coordinates: origin at the top-left corner of the novel's map (`reference/mapa.jpg`, local only), **x east, z south**,
**2048 × 1472 units** (32 × 23 screens of 64 units). The map image covers exactly the whole world.

## Raster layers: 1024 × 736 px, 1 px = 2 × 2 units, 8 bits per channel

A missing file means "all zero". The editor writes 8-bit PNGs, grey (colour type 0) or RGBA (colour type 6), with its own encoder
(`tools/mapeditor/png.js`), because a canvas would premultiply the alpha channel of `forest.png`. It reads 8-bit grey, grey + alpha,
RGB, RGBA and palette PNGs; a grey layer takes the red channel of a colour file.

| File | Channels | Meaning |
|---|---|---|
| `elevation.png` | grey | Guide height: 0 = the lake shore and the lowest plains (3 units), 255 = `maxHeight` (40). Blurred by the baker (σ 12 units); crests come from `ridges`. |
| `relief.png` | grey | Terrain character: 0 smooth meadow, 128 rolling hills, 255 rugged / rocky. |
| `forest.png` | RGBA | Density per forest type: **R** deciduous, **G** spruce / conifer, **B** Scots pine, **A** birch. |
| `ground.png` | grey | Ground class: 0 meadow, 1 field, 2 dry heath, 3 marsh / wet meadow, 4 sandstone, 5 grey rock, 6 sand / gravel shore, 7 red rock, 8 volcanic rock, 9 snow zone. |
| `clear.png` | grey | Keep clear: no trees, bushes or rocks. |

## `vectors.json`

Lines, areas and points in world units (ARCHITECTURE-WORLD.md §3.3). Ids are stable strings: saves refer to sites and spawn
points by them.

| Key | Shape |
|---|---|
| `rivers[]` | `{ id, name, class: "major" \| "stream", points: [[x, z, width, depth], …] }`, listed in the **flow direction** (the last point is the mouth); optional `gorge: { from, to }` (point range) |
| `lakes[]` | `{ id, name, polygon: [[x, z], …], level, islands: [{ id, name, polygon, height }], reeds: [[x, z, angle]] }` |
| `ridges[]` | `{ id, name?, points: [[x, z, height, width], …], profile: "ridge" \| "plateau", cliffs }` |
| `roads[]` | `{ id, class: "road" \| "path" \| "track", via: [[x, z], …] }` (only the main roads; village links are generated) |
| `autoRoads` | `{ linksPerVillage, maxLength, class }` |
| `crossings[]` | `{ at: [x, z], type: "ford" \| "bridge" \| "stoneBridge" \| "none" }`: overrides of the automatic crossings. `stoneBridge` is the one crossing of a town on both banks (site params `riverMode: "bothBanks"`), at the river in its middle; without an entry the baker adds it. A village on both banks is always joined by a ford: a `ford` entry in it sets the place, a bridge entry there is left out (its place and id go to the ford) and reported. Within 16 units of a gate that faces the river an entry decides that gate's bridge: its type, or with `ford` / `none` no bridge (the gate moves to a land side; DESIGN.md §8.0.10) |
| `mainRoads[]` | `{ id, class, via: [siteId or [x, z], …] }` |
| `navRules[]` | `{ id, type: "barrier", polygon, minHeight?, toWater?, gates: [] }`, `{ type: "mustConnect", a, b }`, `{ type: "separate", a, b, unless: [] }` |
| `peaks[]` | `{ name, x, z, height }` |
| `sites[]` | `{ id, prefab: "village" \| "town" \| "rocktown", name, x, z, rot, params }` (params: ARCHITECTURE-WORLD.md §9.2) |
| `spawnZones[]` | `{ id, polygon, fauna: { enemyId: groupsPerChunk } }` |
| `spawners[]` | `{ id, type, count, x, z }` or `{ id, type, count, site, at: [dx, dz] }` |
| `labels[]` | `{ text, x, z, kind: "region" \| "mountains" \| "forest" \| "river" \| "lake" \| "place" }` |

Unknown keys are kept by the editor.

## `project.json`

`{ version, world, pxPerUnit, background, backgroundOpacity, region: [x0, z0, x1, z1] (the first region, baked by default),
snowLine, maxHeight, bakeDefaults }`.
