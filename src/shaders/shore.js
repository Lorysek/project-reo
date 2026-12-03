// Terrain fragment shader: per-pixel shore zones from the distance texture.
import * as THREE from 'three';
import { C, HALF, WL } from '../world/constants.js';
import { FORD } from '../world/layout.js';
import { SHO, SNN, shoreTex } from '../world/shoreline.js';

export function shoreShader(sh) {   // per-pixel shore zones from the distance texture (smoothstep blends; very low-frequency width noise ±20%)
  const S = SHO, E = SHO.edge, f = v => v.toFixed(4), [d0, d1] = S.range;
  Object.assign(sh.uniforms, { uShore: { value: shoreTex }, uFord: { value: new THREE.Vector2(FORD.cx, FORD.cz) },
    uZMud: { value: C.mudWet }, uZBank: { value: C.bank }, uZDamp: { value: C.damp }, uOlive: { value: C.bankOlive }, uBedL: { value: C.bedLight }, uBedD: { value: C.bedDark },
    uGravel: { value: C.gravel }, uShelf: { value: C.shelfBed }, uPebble: { value: C.pebble } });
  sh.vertexShader = 'varying vec3 vShoreW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vShoreW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
  sh.fragmentShader = `uniform sampler2D uShore;
uniform vec2 uFord;
uniform vec3 uZMud, uZBank, uZDamp, uOlive, uBedL, uBedD, uGravel, uShelf, uPebble;
varying vec3 vShoreW;
float shH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float shN(vec2 p) { vec2 i = floor(p), q = fract(p); q = q * q * (3. - 2. * q);
  return mix(mix(shH(i), shH(i + vec2(1., 0.)), q.x), mix(shH(i + vec2(0., 1.)), shH(i + vec2(1., 1.)), q.x), q.y); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec4 S = texture2D(uShore, ((vShoreW.xz + ${f(HALF)}) / ${f(S.res)} + .5) / ${f(SNN)});
    float d = S.r * ${f(d1 - d0)} + ${f(d0)}, reed = S.g, pm = S.b;
    if (d < ${f(d1 - .3)}) {
      float m = 1. + ${f(S.widthNoise)} * (shN(vShoreW.xz * ${f(S.noiseScale)} + 3.7) * 2. - 1.);            // zone widths vary ±20%, order never changes
      float b1 = ${f(S.zones[0])} * m * (1. + ${f(S.reedMudBoost)} * reed), b2 = max(${f(S.zones[1])} * m, b1 + .7), bw = ${f(S.blend)};
      // brown bank ↔ green border: domain-warped offset at two scales, varying blend width, patches + olive tone inside the transition only
      vec2 p = vShoreW.xz, q = p + (vec2(shN(p * ${f(E.warpScale)} + 21.), shN(p * ${f(E.warpScale)} + 47.)) * 2. - 1.) * ${f(E.warp)};
      float med = clamp(((shN(q * ${f(E.medScale)} + 5.) * .65 + shN(q * ${f(E.medScale * 2.06)} + 9.) * .35) * 2. - 1.) * 1.5, -1., 1.) * ${f(E.medAmp)};   // bays & tongues
      float fin = clamp((shN(q * ${f(E.fineScale)} + 13.) * 2. - 1.) * 1.4, -1., 1.) * ${f(E.fineAmp)};                                                 // ragged edge
      float ws = smoothstep(.35, .65, shN(p * ${f(E.widthScale)} + 31.)), w = mix(${f(E.halfWidth[0])}, ${f(E.halfWidth[1])}, ws);                      // crisp ↔ soft
      float be = max(b2 + med + fin, b1 + bw + .1 + w), b3 = max(${f(S.zones[2])} * m, be + w + .5);
      float lum = 1. + (shN(vShoreW.xz * .09 + 17.) - .5) * .08;
      vec3 c = diffuseColor.rgb;
      c = mix(c, uZDamp * lum, (1. - smoothstep(b3 - bw, b3 + bw, d)) * (1. - .6 * pm));   // damp dark green (paths show through a little)
      float t = smoothstep(be - w, be + w, d), band = (1. - smoothstep(w, w + ${f(E.patchReach)}, abs(d - be))) * smoothstep(b1 + bw, b1 + bw + .3, d);
      t = max(t, smoothstep(${f(E.patchThr[0])}, ${f(E.patchThr[1])}, shN(q * ${f(E.patchScale)} + 61.)) * band);         // grass patches reaching into the mud
      t = min(t, 1. - smoothstep(${f(E.patchThr[0])}, ${f(E.patchThr[1])}, shN(q * ${f(E.patchScale)} + 83.)) * band);    // bare-mud patches reaching into the grass
      c = mix(mix(uZBank * lum, c, t), uOlive * lum, ws * 4. * t * (1. - t) * ${f(E.olive)});                          // muddy brown bank, olive-brown where soft
      c = mix(c, uZMud * lum, 1. - smoothstep(b1 - bw, b1 + bw, d));                      // wet dark mud at the waterline (unchanged)
      float fk = 1. - smoothstep(4., 10., distance(vShoreW.xz, uFord));
      vec3 bed = mix(uBedL, uBedD, clamp((${f(WL)} - vShoreW.y) / 1.4, 0., 1.) * (1. - fk * .8));   // gravel bed, light & pebbly at the ford
      bed = mix(bed, uGravel, fk * .45);
      float peb = smoothstep(.62, .78, shN(vShoreW.xz * 4.5)) * smoothstep(.35, .65, shN(vShoreW.xz * .8 + 5.));
      bed = mix(bed, mix(uShelf, uPebble, peb * .55) * lum, reed);                               // muddy, pebbly bottom of the reed shallows
      c = mix(c, bed, 1. - smoothstep(-.75, -.25, d));
      diffuseColor.rgb = c; } }`);
}
