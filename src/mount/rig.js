// Riding-animal skeleton (Osel, Valach, Válečný oř): one THREE.Skeleton of 39 bones and ONE SkinnedMesh per animal, built
// like the characters' (hero/rig.js): the low-poly primitives are baked into one skinned geometry with vertex colours.
//   root ─ spine ─┬ hips ─┬ tail1 ─ tail2 ─ tail3
//                 │       ├ hlHip ─ hlUpper ─ hlGaskin ─ hlCannon ─ hlFetlock ─ hlHoof   (hip → upper leg (femur) → stifle →
//                 │       └ hrHip ─ …                                                     HOCK → cannon → fetlock → hoof)
//                 └ chest ─┬ neck1 ─ neck2 ─ head ─┬ jaw
//                          │                       ├ earL, earR
//                          ├ flShoulder ─ flUpper ─ flForearm ─ flCannon ─ flFetlock ─ flHoof   (shoulder blade → upper leg
//                          └ frShoulder ─ …                                                     (humerus) → elbow → KNEE →
//                                                                                                cannon → fetlock → hoof)
// A bone sits at its joint; its segment runs to the next joint. Bind pose: standing square, facing +z, hooves on y = 0, the
// animal's left side at +x (as the characters: their right side is −x). One skeleton for every model (the models differ in
// their shapes and in `scale`), so one set of clips (mount/clips.js) serves them all. The rider sits on `spine` (SADDLE).
// The wild and farm animals (animals/) use the same bones with other proportions (QUAD_BUILD: the horse's joints stretched),
// each proportion set with its own template and clips.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const LEGS = ['fl', 'fr', 'hl', 'hr'];                         // front / hind, left / right
const SEG = { f: ['Shoulder', 'Upper', 'Forearm', 'Cannon', 'Fetlock', 'Hoof'], h: ['Hip', 'Upper', 'Gaskin', 'Cannon', 'Fetlock', 'Hoof'] };
export const legBones = leg => SEG[leg[0]].map(s => leg + s);         // the six bones of a leg, top down
export const MOUNT_BONES = ['root', 'spine', 'hips', 'chest', 'neck1', 'neck2', 'head', 'jaw', 'earL', 'earR', 'tail1', 'tail2', 'tail3', ...LEGS.flatMap(legBones)];
export const MBONE = Object.fromEntries(MOUNT_BONES.map((n, i) => [n, i]));

// Joint positions in model space (a riding horse of scale 1: 1.55 at the withers). x of the left legs; the right ones mirrored.
const LEG_JOINTS = {
  f: [[.15, 1.45, .5], [.2, 1.13, .78], [.19, .93, .53], [.18, .52, .6], [.18, .2, .6], [.18, .09, .645]],     // scapula top, point of shoulder, elbow, knee, fetlock, coronet
  h: [[.15, 1.42, -.46], [.2, 1.18, -.66], [.22, .86, -.44], [.18, .53, -.73], [.18, .2, -.67], [.18, .09, -.62]],   // point of hip, hip joint, stifle, hock, fetlock, coronet
};
export const HOOF_SOLE = [0, -.09, .035];   // the hoof's sole (ground contact) from the coronet (hoof bone), bind pose
// Proportions of another quadruped: the horse's joints stretched across (wide, x), along (len, z), in height below the belly
// line BELLY_Y (leg) and above it (body); neck = the neck's length from neck1, head = the head's size (where the jaw and the
// ears sit). HORSE = the riding animals.
export const BELLY_Y = .9;
export const HORSE = Object.freeze({ wide: 1, len: 1, leg: 1, body: 1, neck: 1, head: 1 });
export const buildKey = B => B === HORSE ? 'horse' : ['wide', 'len', 'leg', 'body', 'neck', 'head'].map(k => B[k] ?? 1).join(',');
export const mapY = (y, B) => y <= BELLY_Y ? y * (B.leg ?? 1) : BELLY_Y * (B.leg ?? 1) + (y - BELLY_Y) * (B.body ?? 1);
export const mapPoint = (p, B) => [p[0] * (B.wide ?? 1), mapY(p[1], B), p[2] * (B.len ?? 1)];
export const hoofSole = (B = HORSE) => [0, HOOF_SOLE[1] * (B.leg ?? 1), HOOF_SOLE[2] * (B.len ?? 1)];
const PARENT = { spine: 'root', hips: 'spine', chest: 'spine', neck1: 'chest', neck2: 'neck1', head: 'neck2', jaw: 'head', earL: 'head', earR: 'head',
  tail1: 'hips', tail2: 'tail1', tail3: 'tail2' };
for (const l of LEGS) legBones(l).forEach((b, i, a) => { PARENT[b] = i ? a[i - 1] : l[0] === 'f' ? 'chest' : 'hips'; });

export function mountBonePositions(B = HORSE) {
  const P = { root: [0, 0, 0], spine: [0, 1.3, 0], hips: [0, 1.32, -.46], chest: [0, 1.32, .44], neck1: [0, 1.42, .7], neck2: [0, 1.7, .9],
    head: [0, 1.97, 1.05], jaw: [0, 1.86, 1.1], earL: [.075, 2.04, 1.02], earR: [-.075, 2.04, 1.02], tail1: [0, 1.4, -.86], tail2: [0, 1.22, -.97], tail3: [0, .98, -1.02] };
  for (const l of LEGS) { const s = l[1] === 'l' ? 1 : -1; legBones(l).forEach((b, i) => { const j = LEG_JOINTS[l[0]][i]; P[b] = [j[0] * s, j[1], j[2]]; }); }
  if (B === HORSE) return P;
  const rel = (n, o, k) => { P[n] = P[n].map((v, i) => o[i] + (v - o[i]) * k); };
  for (const n of ['neck2', 'head', 'jaw', 'earL', 'earR']) rel(n, P.neck1, B.neck ?? 1);
  for (const n of ['jaw', 'earL', 'earR']) rel(n, P.head, B.head ?? 1);
  for (const n of MOUNT_BONES) P[n] = mapPoint(P[n], B);
  return P;
}
// Where the rider sits, in the spine bone's frame (bind: the spine at y 1.3): the top of the saddle's seat, a little behind
// the withers; the stirrups hang from it. Scaled with the animal like everything else.
export const SADDLE = { seat: [0, .26, .05], stirrupY: -.38, stirrupX: .37 };

/* ---------- the template rig and its clones ---------- */
const templates = new Map();
function emptyGeometry() {
  const g = new THREE.BufferGeometry();
  for (const [k, n] of [['position', 3], ['normal', 3], ['color', 3], ['shine', 1], ['skinWeight', 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute([], n));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([], 4));
  return g;
}
// bones by name at the bind positions (also used, unskinned, to sample the clips)
export function buildMountBones(B = HORSE) {
  const P = mountBonePositions(B), bones = {};
  for (const n of MOUNT_BONES) { const b = new THREE.Bone(); b.name = n; bones[n] = b; }
  for (const n of MOUNT_BONES) if (n !== 'root') { const p = P[n], q = P[PARENT[n]]; bones[n].position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); bones[PARENT[n]].add(bones[n]); }
  return bones;
}
export function createMountRig(B = HORSE) {
  const key = buildKey(B);
  if (!templates.has(key)) {
    const bones = buildMountBones(B), group = new THREE.Group(); group.add(bones.root);
    const skeleton = new THREE.Skeleton(MOUNT_BONES.map(n => bones[n])), body = new THREE.SkinnedMesh(emptyGeometry(), new THREE.MeshBasicMaterial());
    body.name = 'body'; group.add(body); group.updateMatrixWorld(true); body.bind(skeleton);
    templates.set(key, group);
  }
  const root = cloneSkinned(templates.get(key)), body = root.getObjectByName('body'), skeleton = body.skeleton;
  return { root, body, skeleton, bones: Object.fromEntries(skeleton.bones.map(b => [b.name, b])) };
}
