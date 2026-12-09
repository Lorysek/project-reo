// Rock face shader: triplanar grain, crack lines and lichen from a texture baked once at startup, plus procedural strata bands.
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { bakeTexture } from './bake.js';

const RH21 = 'float rh21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }';
const RVN = `float rvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(rh21(i), rh21(i + vec2(1., 0.)), f.x), mix(rh21(i + vec2(0., 1.)), rh21(i + vec2(1., 1.)), f.x), f.y); }`;

// The rock surface pattern (fine grain, sparse Voronoi crack lines, lichen specks) as a tile that repeats every
// `rockPeriod` world units: every noise lattice wraps after period × frequency cells, so the tile has no seams. Inside one
// period it is exactly the former per-pixel pattern. R = brightness (0.6 … 1 stored as 0 … 1), G = lichen.
export const rockTexU = { value: null };
export function bakeRockTexture(renderer) {
  const B = CONFIG.bake, P = B.rockPeriod.toFixed(1);
  rockTexU.value = bakeTexture(renderer, { width: B.rockSize, format: THREE.RGFormat, mipmaps: true, repeat: true,
    anisotropy: Math.min(B.rockAnisotropy, renderer.capabilities.getMaxAnisotropy()), fragment: `${RH21}
float rhw(vec2 i, float n) { return rh21(mod(i, n)); }
float rvnw(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(rhw(i, n), rhw(i + vec2(1., 0.), n), f.x), mix(rhw(i + vec2(0., 1.), n), rhw(i + vec2(1., 1.), n), f.x), f.y); }
vec3 rvorw(vec2 p, float n) { vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), c = mod(i + g, n), o = vec2(rh21(c), rh21(c + 17.3)), r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = rh21(c + 3.1); } else if (d < d2) d2 = d; }
  return vec3(sqrt(d2) - sqrt(d1), id, sqrt(d1)); }
vec4 bake(vec2 px) {
  float P = ${P}; vec2 p = px / ${B.rockSize.toFixed(1)} * P;
  float grain = rvnw(p * 5., 5. * P) * .6 + rvnw(p * 11., 11. * P) * .4; vec3 v = rvorw(p * .6, .6 * P);
  float crack = (1. - smoothstep(.008, .035, v.x)) * smoothstep(.35, .6, rvnw(p * .4, .4 * P)), lich = step(.92, v.y) * (1. - smoothstep(.03, .09, v.z));
  return vec4(((1. - .16 * (1. - grain)) * (1. - .25 * crack) - .6) / .4, lich, 0., 1.); }` });
}

export function rockShader(sh) {   // triplanar rock surface from the baked tile; very subtle irregular strata bands stay procedural
  sh.uniforms.uRockTex = rockTexU;
  sh.vertexShader = 'attribute float aRock;\nvarying float vRock;\nvarying vec3 vRW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vRock = aRock; vRW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
  sh.fragmentShader = `uniform sampler2D uRockTex;
varying float vRock;
varying vec3 vRW;
${RH21}
${RVN}
vec2 rockTex(vec2 p) { vec2 t = texture2D(uRockTex, p * ${(1 / CONFIG.bake.rockPeriod).toFixed(6)}).rg; return vec2(t.r * .4 + .6, t.g); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 nW = normalize(cross(dFdx(vRW), dFdy(vRW))), bw = pow(abs(nW), vec3(4.)); bw /= bw.x + bw.y + bw.z;
    vec2 tx = rockTex(vRW.zy) * bw.x + rockTex(vRW.xz) * bw.y + rockTex(vRW.xy) * bw.z;
    float band = smoothstep(.82, 1., fract(vRW.y / (1.1 + rvn(vRW.xz * .05) * 1.5) + rvn(vRW.xz * .2) * 1.7 + rvn(vRW.xz * .9) * .3))
               * smoothstep(.45, .75, rvn(vRW.xz * .07 + vRW.y * .06));   // very subtle, broken, irregular banding
    diffuseColor.rgb *= mix(1., tx.x * (1. - .035 * band), vRock);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.48, .485, .254), tx.y * vRock * .85); }`);
}
