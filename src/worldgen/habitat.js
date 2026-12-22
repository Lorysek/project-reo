// Where an animal or a band likes to be: scores (lower fits better) of a place, for the spawn points of data/spawners.json (entities/spawners.js) and of
// the layer set's spawn zones (spawnZones.js). F: { forestAt (0…1), slopeAt, uplandAt (0 lowland … 1 on the ridge), pathMaskAt, heightAt, riverDistAt, inRockTown }.
const ringMin = (fn, x, z, r) => { let m = fn(x, z); for (let a = 0; a < 8; a++) m = Math.min(m, fn(x + Math.cos(a * .785) * r, z + Math.sin(a * .785) * r)); return m; };
const ringMax = (fn, x, z, r) => -ringMin((a, b) => -fn(a, b), x, z, r);
const ringMean = (fn, x, z, r) => { let s = 0; for (let a = 0; a < 8; a++) s += fn(x + Math.cos(a * .785) * r, z + Math.sin(a * .785) * r); return s / 8; };
export const HABITATS = ['edge', 'meadow', 'forest', 'deepForest', 'upland', 'rocks', 'ravine'];
export const habitatScores = F => ({
  edge:       (x, z) => Math.abs(F.forestAt(x, z) - .45),                                                // half forest, half open
  meadow:     (x, z) => ringMin((a, b) => 1 - F.forestAt(a, b), x, z, 5) < .8 ? 9 : F.forestAt(x, z) + F.slopeAt(x, z) * .6 + F.uplandAt(x, z),   // open, flat lowland
  forest:     (x, z) => Math.abs(F.forestAt(x, z) - .75),
  deepForest: (x, z) => 1 - ringMin(F.forestAt, x, z, 6) + F.uplandAt(x, z) * .1,                        // forest all round
  upland:     (x, z) => (1 - F.uplandAt(x, z)) * 3 + Math.abs(F.forestAt(x, z) - .6) * .5,
  rocks:      (x, z) => F.inRockTown(x, z) ? 0 : 9,
  // a dark, damp hollow in deep forest: forest all round, lower than its surroundings, near water, far from any path
  ravine:     (x, z) => Math.max(ringMax(F.pathMaskAt, x, z, 4), ringMax(F.pathMaskAt, x, z, 8), F.pathMaskAt(x, z)) > .02 ? 9
    : (1 - ringMin(F.forestAt, x, z, 6)) * 2 + (F.heightAt(x, z) - ringMean(F.heightAt, x, z, 8)) * .6 + Math.min(F.riverDistAt(x, z), 40) / 40 * .3,
});
