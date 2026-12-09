// Render a procedural pattern once into a texture (at startup, on the GPU). The pattern is GLSL code, so the texture is
// generated in code like everything else (no image files); shaders then sample it instead of recomputing the noise per pixel.
import * as THREE from 'three';

// fragment: GLSL body defining `vec4 bake(vec2 px)`, px = pixel centre in texels (0.5 … size − 0.5). → the render target's texture
export function bakeTexture(renderer, { width, height = width, fragment, format = THREE.RGBAFormat, mipmaps = false, repeat = false, anisotropy = 1 }) {
  const wrap = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const rt = new THREE.WebGLRenderTarget(width, height, { format, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: mipmaps,
    minFilter: mipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: wrap, wrapT: wrap, anisotropy });
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));   // one full-screen triangle
  const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: 'precision highp float;\nin vec3 position;\nvoid main() { gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float;\nout vec4 bakeOut;\n${fragment}\nvoid main() { bakeOut = bake(gl_FragCoord.xy); }` });
  const quad = new THREE.Mesh(geo, mat); quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(prev);   // mipmaps are generated after the render
  geo.dispose(); mat.dispose();
  return rt.texture;
}
