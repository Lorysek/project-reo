// The point above an enemy's, animal's or NPC's head where its health bar (combat/fx.js) and its name label (ui/nameLabels.js)
// sit: the head bone's height above the entity's feet plus a per-type lift (CONFIG.nameLabels.lift: people, quadrupeds, the
// spider, the centipede; species overrides such as antlers). The bone follows the animation (a rearing animal lifts it), so
// the height is smoothed; both users share it, so the label is always just above the bar.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const _v = new THREE.Vector3(), cache = new WeakMap();   // entity → { h, t }
let frame = 0;
export const nextAnchorFrame = () => ++frame;   // once per frame (main.js), before the bar and the labels are placed

// which bone is the head, and which lift applies (by the model: the hero's rig, a quadruped's, the spider's, the centipede's)
function kindOf(e) {
  const sp = e.def?.species, body = e.def?.animal?.body;
  return { kind: !sp ? 'human' : body === 'spider' ? 'spider' : body === 'centipede' ? 'centipede' : 'quad', species: sp };
}
const HEAD = { human: 'head', quad: 'head', spider: 'body', centipede: 'head' };

// height of the anchor above e.y (world units); the bar and the label read it in the same frame, so it moves once per frame
export function anchorHeight(e) {
  const now = frame;
  let c = cache.get(e);
  if (c && c.t === now) return c.h;
  const L = CONFIG.nameLabels, { kind, species } = kindOf(e), bone = e.parts?.bones?.[HEAD[kind]];
  const lift = L.lift[species] ?? L.lift[kind] ?? L.lift.human;
  let h = L.fallbackTop;
  if (bone) { bone.getWorldPosition(_v); h = _v.y - e.y + lift; }
  if (!Number.isFinite(h)) h = L.fallbackTop;
  if (!c) { c = { h, t: now }; cache.set(e, c); }
  else { c.h += (h - c.h) * L.smooth; c.t = now; }
  return c.h;
}
