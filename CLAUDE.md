# Early medieval Czech isometric game

Isometric low-poly exploration game set in the early medieval Czech
countryside (9th-10th century).

## Tech
- Plain HTML + JavaScript ES modules, three.js loaded from a CDN via an
  import map in index.html. No build step, no npm.
- index.html holds only the import map, the HUD/loading markup, CSS and
  `<script type="module" src="src/main.js">`. All code is in `src/`:
  `main.js` (boot + loop), `config.js`, `utils/`, `world/`, `shaders/`,
  `nav/`, `hero/`, `camera/`, `input/` (see DESIGN.md §2.1 for the module map).
- Everything is generated in code: no image files, no textures from disk,
  no external models.
- Run locally with `npx serve` and open the printed localhost URL. Opening
  index.html from disk (file://) does not work with ES modules.

## Rules
- Read DESIGN.md for the full design spec before making changes.
- After every significant change, update DESIGN.md so it matches the code.
- Keep all constants (sizes, colors, counts, seed) in the config object
  (`src/config.js`).
- Keep the world deterministic (seeded random). All generation draws from the
  single `rand` stream in `src/utils/random.js`, so keep the boot order in
  `src/main.js` and never call `rand()` in module top-level code.
- Modules export clear functions and import what they use; no globals.
  Builders that add meshes take `scene` as their first argument; runtime
  handles go through the small `ctx = { renderer, scene, camera }` object.
- Preserve the flat-shaded low-poly style and the color palette.
- When changing terrain, objects or water, also update the walkability grid
  (`src/nav/grid.js`) and A* pathfinding (`src/nav/`).
