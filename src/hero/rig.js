// Character skeleton (hero and enemies): one THREE.Skeleton of 20 bones and ONE SkinnedMesh per character (plus its x-ray
// silhouette, a second SkinnedMesh sharing the geometry and the skeleton): 2 draw calls and 1 shadow draw per character.
//   root ─ hips ─┬ spine ─ chest ─┬ neck ─ head
//                │                ├ armR ─ foreR ─ handR      (shoulder → upper arm → ELBOW → forearm → hand)
//                │                └ armL ─ foreL ─ handL
//                ├ thighR ─ shinR ─ footR                     (hip → thigh → KNEE → shin → ankle → foot)
//                └ thighL ─ shinL ─ footL
//        └ ikFootR, ikFootL (foot-placement IK targets, not skinned)
// The low-poly primitives of the body and the worn equipment are built in "frames" placed at the bones' bind positions and
// baked into one geometry with vertex colours and skin weights (rigid per primitive for limbs, item pieces and the head; a
// smooth spread from the pelvis over the spine to the chest for the torso shells, so the torso twists instead of breaking).
// Geometries are cached by look + equipment, so identical characters share one. A template rig per body (male / female) is
// built once and each character is a SkeletonUtils.clone of it (own bones, own mixer).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const BONE_NAMES = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'armR', 'foreR', 'handR', 'armL', 'foreL', 'handL',
  'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL', 'ikFootR', 'ikFootL'];
export const BONE = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
const PARENT = { hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', armR: 'chest', foreR: 'armR', handR: 'foreR',
  armL: 'chest', foreL: 'armL', handL: 'foreL', thighR: 'hips', shinR: 'thighR', footR: 'shinR', thighL: 'hips', shinL: 'thighL', footL: 'shinL',
  ikFootR: 'root', ikFootL: 'root' };
// the animation layers: each clip animates only the bones of its layer, so upper and lower body play different clips at once
export const LAYER_BONES = {
  legs: ['hips', 'thighR', 'shinR', 'footR', 'thighL', 'shinL', 'footL'],
  torso: ['spine', 'chest', 'neck', 'head'],
  armR: ['armR', 'foreR', 'handR'],
  armL: ['armL', 'foreL', 'handL'],
};
// leg geometry shared by the clips and the foot IK: hip joint x offset, thigh and shin length, ankle height above the sole
export const LEG = { hipX: .12, hipY: .9, thigh: .41, shin: .39, ankleY: .1 };

// Bind positions in model space (feet on y = 0, facing +z; the character's right side is −x).
export function bonePositions(sex) {
  const ax = sex === 'female' ? .265 : .29, { hipX: hx, hipY: hy, thigh, shin } = LEG;
  return {
    root: [0, 0, 0], hips: [0, hy, 0], spine: [0, 1.0, 0], chest: [0, 1.3, 0], neck: [0, 1.6, 0], head: [0, 1.68, 0],
    armR: [-ax, 1.5, 0], foreR: [-ax, 1.2, 0], handR: [-ax, .94, 0], armL: [ax, 1.5, 0], foreL: [ax, 1.2, 0], handL: [ax, .94, 0],
    thighR: [-hx, hy, 0], shinR: [-hx, hy - thigh, 0], footR: [-hx, hy - thigh - shin, 0],
    thighL: [hx, hy, 0], shinL: [hx, hy - thigh, 0], footL: [hx, hy - thigh - shin, 0],
    ikFootR: [-hx, hy - thigh - shin, 0], ikFootL: [hx, hy - thigh - shin, 0],
  };
}

/* ---------- template rigs and clones ---------- */
const templates = {};
function emptyGeometry() {
  const g = new THREE.BufferGeometry();
  for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['shine', 1], ['skinWeight', 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute([], n));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([], 4));
  return g;
}
function template(sex) {
  if (templates[sex]) return templates[sex];
  const P = bonePositions(sex), group = new THREE.Group(), bones = {};
  for (const n of BONE_NAMES) { const b = new THREE.Bone(); b.name = n; bones[n] = b; }
  group.add(bones.root);
  for (const n of BONE_NAMES) if (n !== 'root') { const p = P[n], q = P[PARENT[n]]; bones[n].position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); bones[PARENT[n]].add(bones[n]); }
  const skeleton = new THREE.Skeleton(BONE_NAMES.map(n => bones[n])), geo = emptyGeometry(), mat = new THREE.MeshBasicMaterial();
  const body = new THREE.SkinnedMesh(geo, mat), sil = new THREE.SkinnedMesh(geo, mat); body.name = 'body'; sil.name = 'silhouette';
  group.add(body, sil); group.updateMatrixWorld(true); body.bind(skeleton); sil.bind(skeleton);
  return (templates[sex] = { group });
}

// A new rig for one character: { root, body, sil, skeleton, bones { name → Bone } } (SkeletonUtils.clone of the template).
export function createRig(sex) {
  const root = cloneSkinned(template(sex === 'female' ? 'female' : 'male').group);
  const body = root.getObjectByName('body'), sil = root.getObjectByName('silhouette'), skeleton = body.skeleton;
  const bones = Object.fromEntries(skeleton.bones.map(b => [b.name, b]));
  // bind-pose geometry: give the culling and the picking a sphere that also holds a body lying on the ground
  for (const m of [body, sil]) m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 2.2);
  return { root, body, sil, skeleton, bones };
}

/* ---------- skinned geometry from frames of primitives ----------
   frame = an Object3D at a bone's bind position (under one root at the origin) holding Lambert meshes; frame.userData.skin =
   (vertex in frame space, the primitive's centroid in frame space) → [[bone name, weight], …] (weights sum to 1). Each vertex
   keeps its part's colour (`color`) and specular strength (`shine`, material.userData.shine: polished metal, hero/model.js). */
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _v = new THREE.Vector3(), _c = new THREE.Vector3();
function bakeMesh(mesh, frame, index) {
  const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  _inv.copy(frame.matrixWorld).invert(); g.applyMatrix4(_m.multiplyMatrices(_inv, mesh.matrixWorld));   // into frame space
  const p = g.attributes.position, n = p.count;
  if (_m.determinant() < 0) for (const a of [p, g.attributes.normal]) if (a) for (let i = 0; i < n; i += 3) {   // mirrored part: keep the winding
    for (let k = 0; k < 3; k++) { const t = a.array[(i + 1) * 3 + k]; a.array[(i + 1) * 3 + k] = a.array[(i + 2) * 3 + k]; a.array[(i + 2) * 3 + k] = t; } }
  _c.set(0, 0, 0); for (let i = 0; i < n; i++) _c.add(_v.fromBufferAttribute(p, i)); _c.divideScalar(n || 1);
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), col = new Float32Array(n * 3), c = mesh.material.color, skin = frame.userData.skin;
  for (let i = 0; i < n; i++) {
    const w = skin(_v.fromBufferAttribute(p, i), _c);
    for (let k = 0; k < Math.min(4, w.length); k++) { si[i * 4 + k] = index[w[k][0]]; sw[i * 4 + k] = w[k][1]; }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.applyMatrix4(frame.matrixWorld);   // frame space → model (bind) space
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('shine', new THREE.BufferAttribute(new Float32Array(n).fill(mesh.material.userData?.shine || 0), 1));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}
// index: bone name → skeleton index (the character's BONE by default; the mounts pass their own, src/mount/rig.js)
export function bakeFrames(root, frames, index = BONE, sphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 2.2)) {
  root.updateMatrixWorld(true);
  const geos = [], ranges = {}; let n = 0;   // ranges: frame.userData.tag → [first vertex, count] (debug checks)
  for (const f of frames) { const start = n; f.traverse(o => { if (o.isMesh) { const g = bakeMesh(o, f, index); geos.push(g); n += g.attributes.position.count; } });
    const tag = f.userData.tag; if (tag) ranges[tag] = ranges[tag] ? [ranges[tag][0], n - ranges[tag][0]] : [start, n - start]; }
  const merged = mergeGeometries(geos); geos.forEach(g => g.dispose());
  merged.userData.ranges = ranges;
  merged.boundingSphere = sphere;
  return merged;
}

// skin rules for the frames
export const rigid = bone => () => [[bone, 1]];
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// limb frame (origin at the upper joint, the limb hanging along −y): each primitive goes to the segment its centre lies in
export const limb = (upper, lower, end, joint, endY) => (v, c) => [[c.y > joint ? upper : c.y > endY ? lower : end, 1]];
// torso frame (origin at the waist / hip height): pelvis below the belt, spreading over the spine to the chest at the shoulders
export const torsoSkin = v => {
  const hips = 1 - sstep(.02, .2, v.y), chest = sstep(.25, .55, v.y), spine = Math.max(0, 1 - hips - chest);
  return [['hips', hips], ['spine', spine], ['chest', chest]];
};
// head frame: the head, except a cape or collar hanging below the neck, which follows the chest
export const headSkin = v => { const ch = sstep(-.06, -.16, v.y); return [['head', 1 - ch], ['chest', ch]]; };
