# Early medieval Czech isometric game

Isometric low-poly exploration game set in the early medieval Czech
countryside (9th-10th century).

## Tech
- Plain HTML + JavaScript, three.js loaded from a CDN via an import map.
  No build step, no npm.
- Everything is generated in code: no image files, no textures from disk,
  no external models.
- Run locally with `npx serve` and open the printed localhost URL.

## Rules
- Read DESIGN.md for the full design spec before making changes.
- After every significant change, update DESIGN.md so it matches the code.
- Keep all constants (sizes, colors, counts, seed) in the config object.
- Keep the world deterministic (seeded random).
- Preserve the flat-shaded low-poly style and the color palette.
- When changing terrain, objects or water, also update the walkability grid
  and A* pathfinding.
