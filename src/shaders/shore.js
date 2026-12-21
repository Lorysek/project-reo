// Terrain fragment shader: per-pixel shore zones from the distance texture and two noise textures baked at startup.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { C, HALF } from '../world/constants.js';
import { WATER_BASE } from '../world/waterLevel.js';
import { FORD } from '../world/layout.js';
import { SHO, SNN, shoreTex } from '../world/shoreline.js';
import { bakeTexture } from './bake.js';

const f = v => v.toFixed(4);
// the same value noise as the CPU mirror in world/shoreline.js (shH / shN), so vegetation follows the drawn bank border
const SH_NOISE = `float shH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float shN(vec2 p) { vec2 i = floor(p), q = fract(p); q = q * q * (3. - 2. * q);
  return mix(mix(shH(i), shH(i + vec2(1., 0.)), q.x), mix(shH(i + vec2(0., 1.)), shH(i + vec2(1., 1.)), q.x), q.y); }`;

// Noise fields of the shore shader, evaluated once instead of per pixel (raw noise values 0 … 1, thresholds stay per pixel):
//  coarse (on the shore distance grid, SNN², 0.5 units): R width noise, G crisp ↔ soft, B brightness, A medium border offset (warped)
//  fine (whole map, `bake.shoreTexels` per unit):        R fine border offset (warped), G grass patches, B mud patches (warped), A pebble mask
const NF = Math.round(CONFIG.world.size * CONFIG.bake.shoreTexels);
export const shoreNoiseU = { coarse: { value: null }, fine: { value: null } };
export function bakeShoreTextures(renderer) {
  const S = SHO, E = S.edge, warp = `vec2 warpQ(vec2 p) { return p + (vec2(shN(p * ${f(E.warpScale)} + 21.), shN(p * ${f(E.warpScale)} + 47.)) * 2. - 1.) * ${f(E.warp)}; }`;
  shoreNoiseU.coarse.value = bakeTexture(renderer, { width: SNN, fragment: `${SH_NOISE}\n${warp}
vec4 bake(vec2 px) { vec2 p = (px - .5) * ${f(S.res)} - ${f(HALF)}, q = warpQ(p);
  return vec4(shN(p * ${f(S.noiseScale)} + 3.7), shN(p * ${f(E.widthScale)} + 31.), shN(p * .09 + 17.),
              shN(q * ${f(E.medScale)} + 5.) * .65 + shN(q * ${f(E.medScale * 2.06)} + 9.) * .35); }` });
  shoreNoiseU.fine.value = bakeTexture(renderer, { width: NF, fragment: `${SH_NOISE}\n${warp}
vec4 bake(vec2 px) { vec2 p = px * ${(CONFIG.world.size / NF).toFixed(6)} - ${f(HALF)}, q = warpQ(p);
  return vec4(shN(q * ${f(E.fineScale)} + 13.), shN(q * ${f(E.patchScale)} + 61.), shN(q * ${f(E.patchScale)} + 83.), shN(p * .8 + 5.)); }` });
}

export function shoreShader(sh) {   // per-pixel shore zones from the distance texture (smoothstep blends; very low-frequency width noise ±20%)
  const S = SHO, E = SHO.edge, [d0, d1] = S.range;
  Object.assign(sh.uniforms, { uShore: { value: shoreTex }, uShoreN1: shoreNoiseU.coarse, uShoreN2: shoreNoiseU.fine, uFord: { value: FORD ? new THREE.Vector2(FORD.cx, FORD.cz) : new THREE.Vector2(1e5, 1e5) },
    uZMud: { value: C.mudWet }, uZBank: { value: C.bank }, uZDamp: { value: C.damp }, uOlive: { value: C.bankOlive }, uBedL: { value: C.bedLight }, uBedD: { value: C.bedDark },
    uGravel: { value: C.gravel }, uShelf: { value: C.shelfBed }, uPebble: { value: C.pebble } });
  sh.vertexShader = 'varying vec3 vShoreW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vShoreW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
  sh.fragmentShader = `uniform sampler2D uShore, uShoreN1, uShoreN2;
uniform vec2 uFord;
uniform vec3 uZMud, uZBank, uZDamp, uOlive, uBedL, uBedD, uGravel, uShelf, uPebble;
varying vec3 vShoreW;
${SH_NOISE}
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec2 uvS = ((vShoreW.xz + ${f(HALF)}) / ${f(S.res)} + .5) / ${f(SNN)};
    vec4 S = texture2D(uShore, uvS);
    float d = S.r * ${f(d1 - d0)} + ${f(d0)}, reed = S.g, pm = S.b;
    if (d < ${f(d1 - .3)}) {
      vec4 N1 = textureLod(uShoreN1, uvS, 0.), N2 = textureLod(uShoreN2, (vShoreW.xz + ${f(HALF)}) / ${f(2 * HALF)}, 0.);   // shore pixels only (no mipmaps: explicit LOD)
      float m = 1. + ${f(S.widthNoise)} * (N1.r * 2. - 1.);                                                    // zone widths vary ±20%, order never changes
      float b1 = ${f(S.zones[0])} * m * (1. + ${f(S.reedMudBoost)} * reed), b2 = max(${f(S.zones[1])} * m, b1 + .7), bw = ${f(S.blend)};
      // brown bank ↔ green border: domain-warped offset at two scales, varying blend width, patches + olive tone inside the transition only
      float med = clamp((N1.a * 2. - 1.) * 1.5, -1., 1.) * ${f(E.medAmp)};                                     // bays & tongues
      float fin = clamp((N2.r * 2. - 1.) * 1.4, -1., 1.) * ${f(E.fineAmp)};                                    // ragged edge
      float ws = smoothstep(.35, .65, N1.g), w = mix(${f(E.halfWidth[0])}, ${f(E.halfWidth[1])}, ws);          // crisp ↔ soft
      float be = max(b2 + med + fin, b1 + bw + .1 + w), b3 = max(${f(S.zones[2])} * m, be + w + .5);
      float lum = 1. + (N1.b - .5) * .08;
      vec3 c = diffuseColor.rgb;
      c = mix(c, uZDamp * lum, (1. - smoothstep(b3 - bw, b3 + bw, d)) * (1. - .6 * pm));   // damp dark green (paths show through a little)
      float t = smoothstep(be - w, be + w, d), band = (1. - smoothstep(w, w + ${f(E.patchReach)}, abs(d - be))) * smoothstep(b1 + bw, b1 + bw + .3, d);
      t = max(t, smoothstep(${f(E.patchThr[0])}, ${f(E.patchThr[1])}, N2.g) * band);         // grass patches reaching into the mud
      t = min(t, 1. - smoothstep(${f(E.patchThr[0])}, ${f(E.patchThr[1])}, N2.b) * band);    // bare-mud patches reaching into the grass
      c = mix(mix(uZBank * lum, c, t), uOlive * lum, ws * 4. * t * (1. - t) * ${f(E.olive)});                          // muddy brown bank, olive-brown where soft
      c = mix(c, uZMud * lum, 1. - smoothstep(b1 - bw, b1 + bw, d));                      // wet dark mud at the waterline (unchanged)
      float wb = 1. - smoothstep(-.75, -.25, d);
      if (wb > 0.) {                                                                         // under water only
        float fk = 1. - smoothstep(4., 10., distance(vShoreW.xz, uFord));
        vec3 bed = mix(uBedL, uBedD, clamp((${f(WATER_BASE)} - vShoreW.y) / 1.4, 0., 1.) * (1. - fk * .8));   // gravel bed, light & pebbly at the ford
        bed = mix(bed, uGravel, fk * .45);
        float peb = smoothstep(.62, .78, shN(vShoreW.xz * 4.5)) * smoothstep(.35, .65, N2.a);
        bed = mix(bed, mix(uShelf, uPebble, peb * .55) * lum, reed);                               // muddy, pebbly bottom of the reed shallows
        c = mix(c, bed, wb); }
      diffuseColor.rgb = c; } }`);
}
