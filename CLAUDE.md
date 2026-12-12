# Early medieval Czech isometric game

Isometric low-poly exploration game set in the early medieval Czech
countryside (9th-10th century).

## Tech
- Plain HTML + JavaScript ES modules, three.js loaded from a CDN via an
  import map in index.html. No build step, no npm.
- index.html holds only the import map, the HUD/loading markup, CSS and
  `<script type="module" src="src/main.js">`. All code is in `src/`:
  `main.js` (boot + loop), `config.js`, `utils/`, `world/`, `shaders/`,
  `nav/`, `hero/`, `camera/`, `input/`, `state/`, `entities/`, `items/`, `quests/`, `ui/`, `debug/`, `data/`
  (see DESIGN.md §2.1 for the module map, §19 for state / entities / saves).
- Game data lives in `/data` (DESIGN.md §28, data/README.md): CSV tables for Excel
  (weapons, armor, enemies, foods, items, loot, merchants) and JSON (config.json rules,
  quests, dialogues, spawners, settlements, npcs). `tables.html` shows them as tables
  and edits the CSV files (saved into /data by the local dev server `tools/devserver.js`).
- Everything is generated in code: no image files, no textures from disk,
  no external models.
- Run locally with `spustit.bat` / `tabulky.bat` (they start `node tools/devserver.js`
  on http://localhost:3000; `npx serve` also runs the game, but cannot save data).
  Opening index.html from disk (file://) does not work with ES modules.

## Rules
- Read DESIGN.md for the full design spec before making changes.
- After every significant change, update DESIGN.md so it matches the code.
- Keep all constants (sizes, colors, counts, seed) in the config object
  (`src/config.js`). Game balance and content do NOT go in the code: new items,
  weapons, armor, foods, enemies, loot, merchant goods, quests, dialogues, spawn points,
  settlements and NPCs are added in the files in `/data`, and the general gameplay rules
  (health, combat formulas, skills, carrying, timers) live in `data/config.json`.
- Keep the CSV files UTF-8 with BOM, ";" separated, with a decimal comma (Czech Excel).
  A new column or rule needs its entry in `src/data/schema.js` (validation) and a line
  in `data/README.md`.
- Keep the world deterministic (seeded random). All generation draws from the
  single `rand` stream in `src/utils/random.js`, so keep the boot order in
  `src/main.js` and never call `rand()` in module top-level code.
- Modules export clear functions and import what they use; no globals.
  Builders that add meshes take `scene` as their first argument; runtime
  handles go through the small `ctx = { renderer, scene, camera, entities }` object.
- Data that changes during play belongs in `gameState` (`src/state/gameState.js`)
  as plain JSON; meshes are synced from it. Never save the world, only state.
  Changing the save format means bumping `SAVE_VERSION` and adding a migration
  in `src/state/save.js`.
- Preserve the flat-shaded low-poly style and the color palette.
- When changing terrain, objects or water, also update the walkability grid
  (`src/nav/grid.js`) and A* pathfinding (`src/nav/`).

## Git workflow
- Commit and push to main after I confirm a change works.
- Create a separate branch only when I ask for it or for large refactors;
  in that case tell me before creating it.
