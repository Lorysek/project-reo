// Rock face shader: triplanar procedural grain, crack lines, strata bands, lichen.

export function rockShader(sh) {   // triplanar procedural rock surface: fine grain, Voronoi crack lines, strata bands, lichen specks
  sh.vertexShader = 'attribute float aRock;\nvarying float vRock;\nvarying vec3 vRW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    vRock = aRock; vRW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
  sh.fragmentShader = `varying float vRock;
varying vec3 vRW;
float rh21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rvn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(rh21(i), rh21(i + vec2(1., 0.)), f.x), mix(rh21(i + vec2(0., 1.)), rh21(i + vec2(1., 1.)), f.x), f.y); }
vec3 rvor(vec2 p) { vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), o = vec2(rh21(i + g), rh21(i + g + 17.3)), r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = rh21(i + g + 3.1); } else if (d < d2) d2 = d; }
  return vec3(sqrt(d2) - sqrt(d1), id, sqrt(d1)); }
vec2 rockTex(vec2 p) { float grain = rvn(p * 5.) * .6 + rvn(p * 11.) * .4; vec3 v = rvor(p * .6);
  float crack = (1. - smoothstep(.008, .035, v.x)) * smoothstep(.35, .6, rvn(p * .4)), lich = step(.92, v.y) * (1. - smoothstep(.03, .09, v.z));   // sparse, broken crack lines
  return vec2((1. - .16 * (1. - grain)) * (1. - .25 * crack), lich); }
` + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 nW = normalize(cross(dFdx(vRW), dFdy(vRW))), bw = pow(abs(nW), vec3(4.)); bw /= bw.x + bw.y + bw.z;
    vec2 tx = rockTex(vRW.zy) * bw.x + rockTex(vRW.xz) * bw.y + rockTex(vRW.xy) * bw.z;
    float band = smoothstep(.82, 1., fract(vRW.y / (1.1 + rvn(vRW.xz * .05) * 1.5) + rvn(vRW.xz * .2) * 1.7 + rvn(vRW.xz * .9) * .3))
               * smoothstep(.45, .75, rvn(vRW.xz * .07 + vRW.y * .06));   // very subtle, broken, irregular banding
    diffuseColor.rgb *= mix(1., tx.x * (1. - .035 * band), vRock);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.48, .485, .254), tx.y * vRock * .85); }`);
}
