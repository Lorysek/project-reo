// The world's state (ARCHITECTURE-WORLD.md §10.2), made once at boot: WORLD (worldgen/pipeline.js createWorld) with the generator's parameters, the guide height
// and the upland measure, the water bodies (rivers with their levels, lakes with reed beds, crossings), the world-data object Wd with every field, the walk grid
// (nav/grid.js). The game's world modules re-export Wd's arrays under their old names (heightmap.js …). It comes from one of two sources:
//   baked     the game's page (index.html <html data-world="baked">): the files of world/ (CONFIG.world.baked, world/bakedWorld.js), every field filled
//             already; the modules that generate (heightmap.js, paths.js …) then only put the plans and the lists in place. ?world=<folder>/ loads another one;
//             tools set CONFIG.world.fromBaked (a folder, or a file: URL) before they import this module
//   generate  the tools, the benchmark, Node, and the game with ?generate: from the layer set CONFIG.world.layers, by the passes main.js runs in order
// No three.js and no random numbers here.
import { CONFIG } from '../config.js';
import { fetchReader, readLayerSet } from '../worldgen/layers.js';
import { browserInflate } from '../worldgen/png.js';
import { genConfig } from '../worldgen/params.js';
import { createWorld } from '../worldgen/pipeline.js';
import { loadBakedWorld } from './bakedWorld.js';

const ask = new URLSearchParams(globalThis.location?.search || ''), wanted = (CONFIG.world.fromBaked || globalThis.document?.documentElement.dataset.world === 'baked') && !ask.has('generate');
const other = /^[\w-]+(\/[\w-]+)*\/$/.test(ask.get('world') || '') ? ask.get('world') : null;   // a folder of this server, for a try
const loaded = wanted ? await loadBakedWorld(CONFIG, CONFIG.world.fromBaked || other || CONFIG.world.baked, !CONFIG.world.fromBaked && !other) : null;
export const BAKED = loaded?.index || null;   // index.json of the baked world, or null: the world is generated

// the layer set; relative to the game's root (index.html), also from the Node tools (their fetch reads file: URLs)
export const LAYERS = loaded?.world.L || await readLayerSet(fetchReader(new URL('../../' + CONFIG.world.layers, import.meta.url)), browserInflate, { worldSize: CONFIG.world.size });
if (LAYERS.problems.length) console.warn('[layers]', LAYERS.problems.join('; '));

export const WORLD = loaded?.world || createWorld({ L: LAYERS, cfg: genConfig(CONFIG) });
// GEN: the generator's parameters; guide(x, z): the blurred elevation layer in world units; uplandAt(x, z): 0 lowland … 1 upland (by the guide height)
export const { GEN, guide, up: uplandAt, water: WATER, Wd } = WORLD;

// the crossings on a river (bridges and fords; world/layout.js turns them into the builders' lines, src/sites/crossings/ builds them)
export const CROSSINGS = WATER.crossings.filter(c => c.river);
for (const c of WATER.crossings) if (!c.river) console.warn(`[layers] crossing "${c.id}" is not on a river`);
