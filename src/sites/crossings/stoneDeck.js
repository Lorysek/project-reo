// The bridges' roadways, for their builders (bridge.js, stoneBridge.js), the walkable ground (nav/ground.js) and the check of a baked world (tools/bake/verify.js). Pure.
// The roadway of a stone bridge (crossing type "stoneBridge"): one gentle arch from bank to bank, high enough in the middle for the
// arches under it. Shared by its builder (stoneBridge.js) and the walkable ground (nav/ground.js). Pure.
// B: { hl (half its length), hNear, hFar (the banks' heights at its ends, lx = +hl, −hl), rise }
export const stoneRise = (B, level, K) => Math.max(K.crown, level + K.clearance - (B.hNear + B.hFar) / 2);
export const stoneDeckY = (B, lx) => { const t = Math.min(1, Math.max(0, lx / (2 * B.hl) + .5)); return B.hFar + (B.hNear - B.hFar) * t + B.rise * Math.sin(Math.PI * t); };
// the arches: how many, their half span, their piers' width, their centres along the bridge. hw: the water's half-width, off: its middle
export function stoneArches(hw, K, off = 0) { const n = 2 * hw > K.twoArches ? Math.max(3, Math.ceil((2 * hw + 1.2) / 6.6)) : 2, W = 2 * hw + 1.2, a = (W - (n - 1) * K.pier) / n / 2; return { n, a, xs: Array.from({ length: n }, (_, i) => off + (i - (n - 1) / 2) * (2 * a + K.pier)) }; }

// a bridge's ends on its banks (a gate's bridge starts at the gate's floor, yNear), and a stone one's rise: hNear, hFar, rise are put into B
export function setBridgeEnds(B, heightAt, K) {
  const up = B.type === 'stoneBridge' ? .1 : .12; B.hNear = B.yNear ?? heightAt(B.near.x, B.near.z) + up; B.hFar = heightAt(B.far.x, B.far.z) + up;
  if (B.type === 'stoneBridge') B.rise = stoneRise(B, B.level, K);
}
// the deck's height at lx along bridge B (its ends set): a wooden one bends up a little and stays at least 0.9 above the water under that point
export function bridgeDeckY(B, lx, waterLevelAt) { if (B.rise != null) return stoneDeckY(B, lx);
  const t = Math.min(1, Math.max(0, lx / (2 * B.hl) + .5)); return Math.max(B.hFar + (B.hNear - B.hFar) * t + .55 * Math.sin(Math.PI * t), waterLevelAt(B.cx + B.ax * lx, B.cz + B.az * lx) + .9); }
