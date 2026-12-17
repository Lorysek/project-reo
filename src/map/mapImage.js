// The map image: painted once at startup from the world data (no 3D rendering), world-aligned: pixel (px, py) shows the
// world point (x, z) = (px, py) / pxPerUnit − HALF. Terrain colours (the terrain's own vertex colours: grass, meadow, upland,
// paths, slope rock), forest canopy, the sandstone rock town (tower footprints among pines), grey rock faces, water (darker
// with depth), the ford, the bridge, the palisade with its gates, building footprints, and subtle hillshading from the
// heightmap; everything leans a little toward the parchment colour. Plus the parchment texture used for the frame and for
// the unexplored areas. Deterministic: hash noise only, no `rand`.
import { CONFIG } from '../config.js';
import { HALF, W, WL } from '../world/constants.js';
import { TH, TC, forestAt, sampleV } from '../world/heightmap.js';
import { vcolAt } from '../world/terrain.js';
import { WV } from '../world/rockFaces.js';
import { TOWN_LOBES, lobeGapAt } from '../world/sandstone.js';
import { COURT_RECTS, GARDEN, GATES, HOUSES, RING, TOWN, inRockTown, ringInfo } from '../world/layout.js';
import { inFordZone, onBridge } from '../nav/ground.js';
import { LGATES, LR, lhotaDeckAt, lhotaInfo, waterLevelAt } from '../world/lhotaLayout.js';
import { LCOURT_GATE_IN, LCOURT_RECTS, LGARDENS, LHOUSES, LSTALLS, LWORKSHOPS, courtFenceAt } from '../world/lhotaTown.js';
import { hash2, vnoise } from '../utils/noise.js';
import { clamp, lerp, smooth } from '../utils/math.js';

const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const toSRGB = v => v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055;   // the terrain's vertex colours are linear
const mix = (o, c, t) => { o[0] += (c[0] - o[0]) * t; o[1] += (c[1] - o[1]) * t; o[2] += (c[2] - o[2]) * t; };

// parchment: a warm base with soft blotches and fine fibres (size × size px, tiles roughly)
export function makeParchment(size, scale = 1) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d'), img = g.createImageData(size, size), d = img.data, M = CONFIG.map.colors;
  const a = hex(M.parchment), b = hex(M.parchmentDark);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = vnoise(x * .02 * scale, y * .02 * scale) * .6 + vnoise(x * .07 * scale + 9, y * .07 * scale) * .3 + hash2(x * 7 + 3, y * 13) * .1;
    const fib = Math.max(0, vnoise(x * .9 * scale, y * .05 * scale) - .82) * 2;   // faint fibres
    const t = clamp(n * .55 + fib * .4 - .15, 0, 1), k = (y * size + x) * 4;
    d[k] = (a[0] + (b[0] - a[0]) * t) * 255; d[k + 1] = (a[1] + (b[1] - a[1]) * t) * 255; d[k + 2] = (a[2] + (b[2] - a[2]) * t) * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0); return cv;
}

// → { canvas, ppu } (call after the world is built: terrain colours, forest, rock town, walk grid)
export function buildMapImage() {
  const ppu = CONFIG.map.pxPerUnit, N = W.size * ppu, M = CONFIG.map, K = {};
  for (const [k, v] of Object.entries(M.colors)) K[k] = hex(v);
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N), d = img.data, c = [0, 0, 0], tmp = [0, 0, 0];
  // light from the upper left of the screen (world −x) and above, for the hillshading
  const L = [-.62, .75, -.22], Ln = Math.hypot(...L); L[0] /= Ln; L[1] /= Ln; L[2] /= Ln;
  const hAt = (x, z) => sampleV(TH, x, z);
  for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
    const x = (px + .5) / ppu - HALF, z = (py + .5) / ppu - HALF, h = hAt(x, z);
    vcolAt(x, z, tmp); c[0] = toSRGB(tmp[0]); c[1] = toSRGB(tmp[1]); c[2] = toSRGB(tmp[2]);
    // forest canopy, dappled; the rock town: sandstone towers among pines
    const fm = forestAt(x, z);
    if (inRockTown(x, z, 4)) {
      const inTown = 1 - smooth(TOWN.r - 2, TOWN.r + 4, Math.hypot(x - TOWN.x, z - TOWN.z));
      mix(c, K.pine, smooth(.25, .6, fm + .35) * inTown * (.75 + .25 * vnoise(x * .9, z * .9)));
      let gap = 9; for (const Lb of TOWN_LOBES) { const dd = Math.abs(Lb.x - x) + Math.abs(Lb.z - z); if (dd < 14) gap = Math.min(gap, lobeGapAt(Lb, x, z, Lb.baseEnv)); }
      if (gap < .35) mix(c, gap > -.35 ? K.sandstoneEdge : K.sandstone, 1);
    } else if (fm > .2) mix(c, K.forest, smooth(.3, .65, fm) * (.7 + .3 * vnoise(x * .7 + 3, z * .7)));
    const rw = sampleV(WV, x, z); if (rw > .05) mix(c, K.rock, smooth(.1, .6, rw) * .8);   // grey rock faces
    // water (by depth), the ford (light, pebbly), the bridge (planks)
    const wl = waterLevelAt(x, z);   // the river's and lake's level, or Lhota's moat's
    if (h < wl - .02) {
      const deep = clamp((wl - h) / 2.2, 0, 1); tmp[0] = lerp(K.water[0], K.waterDeep[0], deep); tmp[1] = lerp(K.water[1], K.waterDeep[1], deep); tmp[2] = lerp(K.water[2], K.waterDeep[2], deep);
      mix(c, tmp, 1);
      if (inFordZone(x, z)) { mix(c, K.ford, .8); if (hash2(Math.floor(x * 2.5), Math.floor(z * 2.5)) > .8) mix(c, K.rock, .5); }
    }
    if (onBridge(x, z) || lhotaDeckAt(x, z) !== null) { mix(c, K.bridge, 1); if ((Math.floor(px / ppu * 2.2) & 1) === 0) mix(c, K.buildingEdge, .25); }
    // the palisade (a dark line along the ring, open at the gates)
    const ri = ringInfo(x, z); if (Math.abs(ri.s) < .45 && ri.lat > RING.passageHalf + .2) mix(c, K.palisade, 1);
    const li = lhotaInfo(x, z); if (Math.abs(li.s) < .55 && li.lat > LR.passageHalf + .2) mix(c, K.palisade, 1);   // Lhota's town wall
    // hillshading: the slope's light against flat ground, kept subtle
    const gx = (hAt(x + TC * .5, z) - hAt(x - TC * .5, z)) / TC, gz = (hAt(x, z + TC * .5) - hAt(x, z - TC * .5)) / TC;
    const nl = Math.hypot(gx, 1, gz), lit = (-gx * L[0] + L[1] - gz * L[2]) / nl / L[1];
    const sh = 1 + clamp(lit - 1, -.6, .4) * M.hillshade;
    const k = (py * N + px) * 4, tint = M.tint;
    d[k] = clamp(lerp(c[0] * sh, K.parchment[0], tint), 0, 1) * 255;
    d[k + 1] = clamp(lerp(c[1] * sh, K.parchment[1], tint), 0, 1) * 255;
    d[k + 2] = clamp(lerp(c[2] * sh, K.parchment[2], tint), 0, 1) * 255; d[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // building footprints (vector, crisp): houses, the princely court, granary and shed; the court yard and the garden lighter
  g.setTransform(ppu, 0, 0, ppu, HALF * ppu, HALF * ppu);   // world units from here on
  const rect = (x, z, w, dd, rot, fill, edge) => {
    g.save(); g.translate(x, z); g.rotate(-rot); g.fillStyle = fill; g.fillRect(-w / 2, -dd / 2, w, dd);
    if (edge) { g.strokeStyle = edge; g.lineWidth = .35; g.strokeRect(-w / 2, -dd / 2, w, dd); } g.restore();
  };
  rect(GARDEN.x, GARDEN.z, GARDEN.w, GARDEN.d, GARDEN.rot, 'rgba(110, 84, 52, .45)');
  rect(COURT_RECTS[1].x, COURT_RECTS[1].z, COURT_RECTS[1].hw * 2, COURT_RECTS[1].hd * 2, COURT_RECTS[1].rot, M.colors.yard, 'rgba(78, 53, 34, .5)');
  for (const r of [COURT_RECTS[0], COURT_RECTS[2], COURT_RECTS[3]]) rect(r.x, r.z, (r.hw - .4) * 2, (r.hd - .3) * 2, r.rot, M.colors.building, M.colors.buildingEdge);
  for (const H of HOUSES) rect(H.x, H.z, H.w, H.d, H.ry, M.colors.building, M.colors.buildingEdge);
  for (const G of GATES) rect(G.crest.x, G.crest.z, RING.towerHalf * 2, RING.towerHalf * 2, Math.atan2(G.dz, G.dx), M.colors.palisade, M.colors.buildingEdge);   // gate towers
  // Lhota: gardens, the court's yard and enclosure (open at its gate), houses, workshops, stalls, the court's buildings, gate towers
  for (const G of LGARDENS) rect(G.x, G.z, G.w, G.d, G.rot, 'rgba(110, 84, 52, .45)');
  rect(LCOURT_RECTS[1].x, LCOURT_RECTS[1].z, LCOURT_RECTS[1].hw * 2, LCOURT_RECTS[1].hd * 2, LCOURT_RECTS[1].rot, M.colors.yard, 'rgba(78, 53, 34, .5)');
  g.strokeStyle = M.colors.palisade; g.lineWidth = .45; g.beginPath(); let pen = false;
  for (let i = 0; i <= 160; i++) { const p = courtFenceAt(i / 160 * Math.PI * 2), gap = Math.hypot(p.x - LCOURT_GATE_IN.x, p.z - LCOURT_GATE_IN.z) < 1.8;
    if (gap) { pen = false; continue; } if (pen) g.lineTo(p.x, p.z); else g.moveTo(p.x, p.z); pen = true; }
  g.stroke();
  for (const r of [LCOURT_RECTS[0], LCOURT_RECTS[2], LCOURT_RECTS[3]]) rect(r.x, r.z, (r.hw - .4) * 2, (r.hd - .3) * 2, r.rot, M.colors.building, M.colors.buildingEdge);
  for (const H of [...LHOUSES, ...LWORKSHOPS]) rect(H.x, H.z, H.w, H.d, H.ry, M.colors.building, M.colors.buildingEdge);
  for (const S of LSTALLS) rect(S.x, S.z, S.w, S.d, S.ry, M.colors.yard, M.colors.buildingEdge);
  for (const G of LGATES) rect(G.tower.x, G.tower.z, LR.towerHalf * 2, LR.towerHalf * 2, Math.atan2(G.dz, G.dx), M.colors.palisade, M.colors.buildingEdge);

  g.setTransform(1, 0, 0, 1, 0, 0);
  return { canvas: cv, ppu };
}
