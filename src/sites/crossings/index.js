// The crossings (ARCHITECTURE-WORLD.md §9.4): not sites, but every vectors.json crossing on a river gets its builder, each in its own
// random stream ['site', crossing id]; their meshes are pick targets for the click-to-walk.
import { inStream } from '../../utils/random.js';
import { CROSSING_LIST } from '../../world/layout.js';
import { buildBridge } from './bridge.js';
import { buildFord } from './ford.js';
import { buildStoneBridge } from './stoneBridge.js';

export function buildCrossings(scene) {
  return CROSSING_LIST.map(c => inStream(['site', c.id], () => c.type === 'bridge' ? buildBridge(scene, c) : c.type === 'stoneBridge' ? buildStoneBridge(scene, c) : buildFord(scene, c)));
}
export { updateFord, spawnWadeSplash } from './ford.js';
