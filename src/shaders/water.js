// Water vertex/fragment injection: waves, calm shoreline, lighter ford & reed shallows.
import * as THREE from 'three';
import { C, HALF, TER } from '../world/constants.js';
import { injectCloudShadow } from './cloudShadow.js';
import { FORD } from '../world/layout.js';
import { SNN, shoreTex } from '../world/shoreline.js';
import { waveTime } from '../world/water.js';

export function waterShader(sh) {   // gentle waves (calm at the shoreline and among the reeds), lighter water over the (first) ford
  const S = TER.shore, f = v => v.toFixed(4);
  sh.uniforms.uTime = waveTime; sh.uniforms.uFord = { value: FORD ? new THREE.Vector2(FORD.cx, FORD.cz) : new THREE.Vector2(1e5, 1e5) }; sh.uniforms.uFordColor = { value: C.fordWater }; sh.uniforms.uShore = { value: shoreTex };
  sh.vertexShader = 'uniform float uTime;\nuniform sampler2D uShore;\nvarying vec3 vWPos;\nvarying float vShallow;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
       vec4 wpos = modelMatrix * vec4(transformed, 1.0);   // world coords: waves stay seamless across chunks
       vec4 S = texture2D(uShore, ((wpos.xz + ${f(HALF)}) / ${f(S.res)} + .5) / ${f(SNN)});
       float calm = smoothstep(0., ${f(S.calm)}, -(S.r * ${f(S.range[1] - S.range[0])} + ${f(S.range[0])})) * (1. - .9 * smoothstep(0., .35, S.g));   // flat at the shoreline → smooth water edge; calm among the reeds
       transformed.y += (sin(wpos.x * .55 + uTime * 1.6) * .06 + cos(wpos.z * .47 - uTime * 1.3) * .06) * calm;
       vWPos = wpos.xyz; vShallow = S.g;`);
  sh.fragmentShader = 'uniform vec2 uFord;\nuniform vec3 uFordColor;\nvarying vec3 vWPos;\nvarying float vShallow;\n' + sh.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );',
      `float fordK = max(1.0 - smoothstep(4.0, 11.0, distance(vWPos.xz, uFord)), vShallow);   // lighter, clearer water over the ford and the reed shallows
       vec4 diffuseColor = vec4(mix(diffuse, uFordColor, fordK), mix(opacity, .4, fordK));`);
  injectCloudShadow(sh);
}
