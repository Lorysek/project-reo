// A layer set for the baker's tests: 512 × 448 units (four regions, the lower two cut by the world's edge) with everything the generator knows: every prefab
// and its larger params (a village on both banks with its ford, a town on both banks with a stone bridge and a stone wall, a moat joined to the river, landmarks,
// styles, anchors, both camps, the rock town), a major river, a stream and a lake, drawn, main and automatic roads, a ridge, spawn zones, and all three nav rules.
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from '../../src/worldgen/png.js';
import { makeNoise } from '../../src/worldgen/noise.js';
import { pngDeflate } from './node.js';

const W = 512, H = 448, PPU = .5;
export const VECTORS = {
  version: 1, world: [W, H],
  rivers: [{ id: 'velka', name: 'Velká', class: 'major', points: [[262, 0, 8, 2], [256, 80, 8, 2], [262, 160, 8, 2], [254, 250, 8, 2], [258, 340, 8, 2], [256, 448, 8, 2]] },
    { id: 'potok', class: 'stream', points: [[512, 236, 3, .8], [430, 240, 3, .8], [340, 246, 4, 1], [256, 262, 4, 1]] }],
  lakes: [{ id: 'jezero', name: 'Jezero', level: 5, polygon: [[60, 300], [90, 284], [126, 296], [132, 330], [104, 352], [66, 340]], reeds: [[126, 312, 0]] }],
  ridges: [{ id: 'hreben', points: [[330, 400, 24, 22], [400, 412, 27, 24], [500, 396, 25, 22]], profile: 'ridge', cliffs: .7 }],
  mainRoads: [{ id: 'hlavni', class: 'road', via: ['mesto', 'dvojmesti', 'ves-court'] }],
  roads: [{ id: 'cesta-tabor', class: 'path', via: ['drevorubci', 'ves-court'] }, { id: 'cesta-milire', class: 'path', via: ['milire', 'mesto'] }, { id: 'cesta-brod', class: 'path', via: ['ves-brod', 'mesto'] }, { id: 'cesta-prime', class: 'path', via: [[400, 330], [470, 300], 'drevorubci'] }],
  autoRoads: { linksPerVillage: 1, maxLength: 220, class: 'path' },
  crossings: [{ id: 'lavka', at: [340, 246], type: 'bridge' }],
  sites: [
    { id: 'mesto', prefab: 'town', name: 'Město', x: 110, z: 130, params: { size: 'large', court: true, wall: 'stone', market: true, gates: 3, moat: 'dug', landmarks: [{ kind: 'stoneTower', name: 'Hláska', at: 'gate' }], style: 'highland' } },
    { id: 'dvojmesti', prefab: 'town', name: 'Dvojměstí', x: 258, z: 120, params: { size: 'medium', court: true, urbanCore: true, riverMode: 'bothBanks', moat: 'river', gates: 3, wall: 'stone' } },
    { id: 'ves-court', prefab: 'village', name: 'Dvorec', x: 410, z: 130, params: { size: 'large', court: true, hitching: true, dummies: true, waterfront: false } },
    { id: 'ves-brod', prefab: 'village', name: 'Brod', x: 258, z: 372, params: { size: 'small', palisade: true, riverMode: 'bothBanks' } },
    { id: 'ves-mala', prefab: 'village', name: 'Malá', x: 160, z: 270, params: { size: 'small', palisade: false, style: 'quarry' } },
    { id: 'drevorubci', prefab: 'lumbercamp', name: 'Dřevorubci', x: 440, z: 270, params: {} }, { id: 'milire', prefab: 'charcoal', name: 'Milíře', x: 40, z: 230, params: {} },
    { id: 'skaly', prefab: 'rocktown', name: 'Skály', x: 350, z: 320, params: { r: 18 } }],
  spawnZones: [{ id: 'z-les', polygon: [[300, 180], [500, 180], [500, 230], [300, 230]], fauna: { wolf: 1, boar: 1, doe: 1 } }, { id: 'z-skaly', polygon: [[310, 290], [390, 290], [390, 350], [310, 350]], fauna: { spider: 1, centipede: 1 } }],
  navRules: [{ id: 'hreben', type: 'barrier', polygon: [[310, 380], [512, 380], [512, 430], [310, 430]], minHeight: 20 }, { type: 'mustConnect', a: 'mesto', b: 'ves-court' }, { type: 'separate', a: 'mesto', b: 'ves-court', unless: ['dvojmesti', 'ves-brod', 'lavka'] }],
  labels: [{ text: 'Temný hvozd', x: 400, z: 205, kind: 'forest' }], peaks: [],
};
export const PROJECT = { version: 1, world: [W, H], origin: [0, 0], pxPerUnit: PPU, maxHeight: 30, elevationBase: 0, elevationBlur: 3, snowLine: 40 };
// writes the set; change(vectors, rasters): what a test alters first
export async function writeTestLayers(dir, change = () => {}) {
  const N = makeNoise(7), w = W * PPU, h = H * PPU, px = (ch, f) => { const d = new Uint8Array(w * h * ch); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = [].concat(f((i + .5) / PPU, (j + .5) / PPU)); for (let c = 0; c < ch; c++) d[(j * w + i) * ch + c] = Math.max(0, Math.min(255, Math.round(v[c]))); } return { w, h, ch, d }; };
  const hill = (x, z, cx, cz, r) => Math.max(0, 1 - Math.hypot(x - cx, z - cz) / r), R = {
    elevation: px(1, (x, z) => 64 + 26 * (N.fbm(x * .006, z * .006, 3) - .5) + 110 * hill(x, z, 470, 40, 60)), relief: px(1, (x, z) => 30 + 90 * hill(x, z, 470, 40, 110) + 40 * hill(x, z, 400, 400, 120)),
    forest: px(4, (x, z) => { const f = 255 * Math.max(0, Math.min(1, (N.fbm(x * .015 + 9, z * .015, 3) - .45) * 5)); return [f * .4, f * .5, x > 300 ? f * .3 : 0, z > 250 ? f * .3 : 0]; }),
    ground: px(1, (x, z) => Math.hypot(x - 350, z - 320) < 24 ? 4 : z > 400 && x < 200 ? 1 : x > 430 && z < 70 ? 5 : x < 70 && z > 380 ? 8 : 0), clear: px(1, (x, z) => x > 480 && z > 200 && z < 230 ? 255 : 0) };
  const V = JSON.parse(JSON.stringify(VECTORS)); change(V, R); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(PROJECT)); fs.writeFileSync(path.join(dir, 'vectors.json'), JSON.stringify(V));
  for (const [id, r] of Object.entries(R)) fs.writeFileSync(path.join(dir, `${id}.png`), await encodePng({ width: r.w, height: r.h, channels: r.ch, data: r.d }, pngDeflate));
}
