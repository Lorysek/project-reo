// Terrain colours (ARCHITECTURE-WORLD.md §2.2 pass 6): smoothly weighted material layers per VERTEX (no per-face noise) driven by
// the height, the slope, the forest density, the paths and the ground classes of ground.png: grass ↔ meadow, drier upland, heath,
// marsh, fields, sand, snow, forest floor, paths, bare dirt and rock on slopes (the rock takes the colour of its class: grey,
// sandstone, red, volcanic), the gravel bed under water. Sites paint their own ground through hooks.
import { clamp, lerp, smooth } from '../utils/math.js';
import { GROUND } from './layers.js';
import { fordDist } from './crossings.js';

// A minimal linear RGB colour (three.js Colors work as inputs: only .r .g .b are read).
export class RGB {
  constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; }
  copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
  lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
  setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
}

// C: the palette (CONFIG.colors as linear colours); P: { dryHeight, rockyHeight, snowLine }; water: worldgen/water.js;
// hooks: paintSite(c, x, z) after the forest floor (village ground, gardens, a market); earthworks(c, x, z) → weight 0…1 after the
// paths (it paints ramparts and ditches; no bare dirt or rock is drawn on them).
export function computeTerrainColors(Wd, L, P, noise, C, water, hooks = {}, [j0, j1] = [0, Wd.VNZ]) {   // rows j0 … j1: the part to do
  const { TH, TFM, TPM, TRD, TRH, TCUT, VCOL, VNX, vx, vz } = Wd;
  const c = new RGB(), rock = new RGB(), bed = new RGB(), fords = water.crossings.filter(f => f.type === 'ford');
  const cw = (cls, x, z) => L.classWeight('ground', cls, x, z);
  for (let j = j0; j < j1; j++) for (let i = 0; i < VNX; i++) {
    const k = j * VNX + i, x = vx(i), z = vz(j), h = TH[k], wl = Wd.waterLevelAt(x, z);
    const n1 = noise.fbm(x * .045 + 7, z * .045, 3), wob = noise.vnoise(x * .22 + 3, z * .22 - 5) - .5;
    const slope = Wd.vertexSlope(k, i, j) + wob * .08;
    const gStone = cw(GROUND.greyRock, x, z), gSand = cw(GROUND.sandstone, x, z), gRed = cw(GROUND.redRock, x, z), gVolc = cw(GROUND.volcanic, x, z);
    c.copy(C.grass).lerp(C.meadow, smooth(.52, .68, n1) * (1 - TFM[k]) * .7);                         // grass ↔ meadow highlights
    c.lerp(C.dry, smooth(P.dryHeight, P.dryHeight + 5, h + wob * 2) * .7);                             // drier, yellower upland
    { const w = cw(GROUND.heath, x, z); if (w > 0) c.lerp(C.heath, w * (.75 + .25 * smooth(.3, .7, n1))); }
    { const w = cw(GROUND.marsh, x, z); if (w > 0) c.lerp(C.marsh, w * .8).lerp(C.mud, w * smooth(.55, .75, noise.fbm(x * .2, z * .2 + 4, 2)) * .5); }
    { const w = cw(GROUND.field, x, z); if (w > 0) c.lerp(C.field, w * (.55 + .35 * (Math.sin((x * .7 + z * .7) * 2.2) * .5 + .5))); }   // tilled strips
    { const w = cw(GROUND.sand, x, z); if (w > 0) c.lerp(C.sandLight, w * .85); }
    if (gStone > 0) c.lerp(C.greyC, gStone * .18 * smooth(.35, .7, noise.fbm(x * .3 + 9, z * .3, 2) + .1));   // stony ground
    c.lerp(C.forestFloor, smooth(.15, .55, TFM[k] + wob * .15));                                       // olive forest floor at forest edges
    hooks.paintSite?.(c, x, z);
    c.lerp(C.path, smooth(.08, .75, TPM[k] + wob * .12));                                              // paths fade softly into the grass
    const earthworks = hooks.earthworks ? hooks.earthworks(c, x, z) : 0;
    rock.copy(C.greyA).lerp(C.greyC, smooth(.4, .6, n1)).lerp(C.ssB, gSand).lerp(C.rockRed, gRed).lerp(C.rockVolcanic, gVolc);   // the rock of the ground class
    c.lerp(C.dirt, smooth(.42, .62, slope) * (1 - earthworks));                                        // grass → bare dirt/gravel → rock on steep slopes
    c.lerp(rock, smooth(.62, .86, slope) * (1 - earthworks) * (1 - smooth(.04, .25, TCUT[k])) * smooth(TRH[k] + 3, TRH[k] + 7, TRD[k]));   // path cuttings & river banks stay earthy
    c.lerp(rock, smooth(P.rockyHeight, P.rockyHeight + 2, h + wob * 2) * smooth(.5, .62, noise.fbm(x * .09, z * .09, 2)));   // rocky patches on high tops
    { const w = cw(GROUND.snow, x, z); if (w > 0) c.lerp(C.snow, w * smooth(P.snowLine - 1, P.snowLine + 1.5, h + wob * 3)); }   // snow above the snow line
    // the shore zones (wet mud, muddy bank, damp green) are drawn per pixel by the shore shader from the distance field
    if (h < wl) { let fk = 0; for (const f of fords) fk = Math.max(fk, 1 - smooth(4, 10, fordDist(f, x, z)));   // gravel bed (light & pebbly at a ford)
      bed.copy(C.bedLight).lerp(C.bedDark, clamp((wl - h) / 1.4, 0, 1) * (1 - fk * .8)).lerp(C.gravel, fk * .45); c.lerp(bed, smooth(wl - .05, wl - .4, h)); }
    const b = 1 + (noise.fbm(x * .03 + 90, z * .03, 2) - .5) * .09;
    VCOL[k * 3] = c.r * b; VCOL[k * 3 + 1] = c.g * b; VCOL[k * 3 + 2] = c.b * b;
  }
}
// bilinear terrain vertex colour → out[0..2]
export function vcolAt(Wd, x, z, out) {
  const { VCOL, VNX, NX, NZ, ox, oz, cell } = Wd, fx = clamp((x - ox) / cell, 0, NX - 1e-4), fz = clamp((z - oz) / cell, 0, NZ - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VNX + i;
  for (let c = 0; c < 3; c++) out[c] = lerp(lerp(VCOL[a * 3 + c], VCOL[(a + 1) * 3 + c], u), lerp(VCOL[(a + VNX) * 3 + c], VCOL[(a + VNX + 1) * 3 + c], u), v);
}
