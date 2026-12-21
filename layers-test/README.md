# layers-test/: the layer set of the 256 test world

The game generates its 256 × 256 test world from these files in the browser (migration step 3, ARCHITECTURE-WORLD.md §10.2;
DESIGN.md §3–§10); since step 4 the settlements on it are the generic prefabs (DESIGN.md §8). They were written by `node tools/bake/fromLayout.js` from the landforms the game placed by hand before step 3,
and the hand-placed layout is gone from `src/config.js`. Re-running that script overwrites this folder. It never writes into
`layers/` (the novel's map).

The format is the one in `layers/README.md` (the editor's format), with the extensions below. The editor itself still opens only
`layers/`.

## Files
| File | Content here |
|---|---|
| `project.json` | `world` [256, 256], **`origin` [-128, -128]**, `pxPerUnit` 0.5 (1 px = 2 × 2 units, 128 × 128 px), `maxHeight` 18.5, `elevationBase` 0, `elevationBlur` 0, `snowLine` 30 (no snow in the test world) |
| `elevation.png` | The guide height, 0…255 → `elevationBase`…`maxHeight`: the meadow plains (4.6), the wooded upland in the north (15.25) with its cliffs and gentle slopes, the hill in the south-east and the river valley, Radim's knoll and Lhota's hill (step 4: the prefabs only terrace them). Noise, the river channel, the lake basin and the sites' terraces are added by the generator, not painted |
| `relief.png` | How rugged the detail noise is: a little rougher on the upland |
| `forest.png` | RGBA = deciduous, spruce, Scots pine, birch: the old forest formula (clusters, the wooded upland, the rock town's pine forest with birch edges) |
| `ground.png` | Class 4 (sandstone) round the rock town, class 5 (grey rock) on the grey rock areas; the rest is meadow (0) |
| `clear.png` | All zero (the sites clear their own ground) |
| `vectors.json` | The river `reka` (class major, points `[x, z, 6.4, 1.4]`), the lake `jezero` (72-point polygon, `level` 2, one reed bed), 8 roads, the crossings `bridge` and `ford`, the sites `radim` (`village`), `lhota` (`town`), `rocktown` with their params (below), a label |

## Extensions to the layers/ format
- **`project.json` `origin`** `[x, z]`: the world position of the layer's top-left corner. Layer coordinates (pixels × 2, and every
  vector coordinate) map to the world as `world = layer + origin`. The test world is centred on (0, 0), so its origin is
  `[-128, -128]`; `layers/` has no origin (its world starts at 0, 0).
- **`elevationBase`, `maxHeight`, `elevationBlur`**: the elevation mapping (`layers/` maps 0…255 to 3…40 with a blur of 12 units).
- **Road `via` anchors** (strings among the points; `layers/` allows only points in `roads` and site ids in `mainRoads`): `crossing:<id>` (over that bridge or ford, entered from the side the road comes
  from), `<site>` (the site's centre), `<site>/gate-a`, `<site>/gate-b` (straight through the gate passage, in the order of `gateAt`), `<site>/market`,
  `<site>/court`. Each prefab resolves its own anchors (`src/sites/`, `SITES.anchor`).
- **Crossing `id`**: a crossing that a road names (`crossing:<id>`); its `at` is snapped to the nearest point of the river.
- **Lake `reeds`** `[[x, z, angle]]` (as in layers/): the bed is centred on the lake's shore point nearest to (x, z); the angle is
  only informational here.
- **Site `params`**: the prefab params of ARCHITECTURE-WORLD.md §9.2 (DESIGN.md §8.0.1). Radim: `size` large, `court`,
  `palisade`, `dummies`, `hitching`; Lhota: `size` large, `moat` dug, `court`, `market`; the rock town: `r`, the radius of
  its sandstone ground. Two art-direction params keep the test world's old look: **`gateAt`** `[deg…]` pins the gates (its length
  is the gate count) and **`courtAt`** `deg` pins the court's direction from the centre; a painted site does not need them.
