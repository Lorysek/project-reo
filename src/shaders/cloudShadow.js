// Soft cloud shadows injected into every lit material (cloud positions arrive in a uniform).
import * as THREE from 'three';
import { CONFIG } from '../config.js';

// faint soft cloud shadows: every lit material darkens up to ~13% under the (sun-projected) cloud positions
export const CLOUD_N = 16, cloudU = { value: Array.from({ length: CLOUD_N }, () => new THREE.Vector3(0, 0, 0)) };   // (x, z, radius); radius 0 = unused
export function injectCloudShadow(sh) {
  sh.uniforms.uClouds = cloudU;
  sh.vertexShader = 'varying vec3 vCloudW;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    { vec4 cw = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      cw = instanceMatrix * cw;
    #endif
      vCloudW = (modelMatrix * cw).xyz; }`);
  sh.fragmentShader = `uniform vec3 uClouds[${CLOUD_N}];\nvarying vec3 vCloudW;\n` + sh.fragmentShader.replace('#include <fog_fragment>', `
    { float cs = 0.; for (int i = 0; i < ${CLOUD_N}; i++) { vec3 c = uClouds[i]; if (c.z > 0.) cs = max(cs, 1. - smoothstep(.2, 1., distance(vCloudW.xz, c.xy) / c.z)); }
      gl_FragColor.rgb *= 1. - ${CONFIG.clouds.shadow.toFixed(3)} * cs; }
    #include <fog_fragment>`);
}
