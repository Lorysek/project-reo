// The fords for the water and shore shaders: how far a pixel is from the nearest one's shallows (as worldgen/crossings.js fordDist: from its middle, or,
// for a ford as wide as its river, from the line across it), so the water over it is light and its bed pebbly. The list is read when a
// shader is compiled, after the sites and the roads have laid theirs.
import * as THREE from 'three';
import { FORDS } from '../world/layout.js';

const MAX = 12;   // more than that near one another: the first ones only
export function fordUniform(sh) {   // → the GLSL that declares them and fordDist(p)
  const v = FORDS.slice(0, MAX).map(F => new THREE.Vector4(F.cx, F.cz, F.ax * (F.wide || 0), F.az * (F.wide || 0))); if (!v.length) v.push(new THREE.Vector4(1e5, 1e5, 0, 0));
  sh.uniforms.uFords = { value: v };
  return `uniform vec4 uFords[${v.length}];
float fordDist(vec2 p) { float d = 1e6; for (int i = 0; i < ${v.length}; i++) { vec4 F = uFords[i]; vec2 q = p - F.xy; float l = dot(F.zw, F.zw); if (l > 0.) q -= F.zw * clamp(dot(q, F.zw) / l, -1., 1.); d = min(d, length(q)); } return d; }
`;
}
