// The roadway of a stone bridge (crossing type "stoneBridge"): one gentle arch from bank to bank, high enough in the middle for the
// arches under it. Shared by its builder (stoneBridge.js) and the walkable ground (nav/ground.js). Pure.
// B: { hl (half its length), hNear, hFar (the banks' heights at its ends, lx = +hl, −hl), rise }
export const stoneRise = (B, level, K) => Math.max(K.crown, level + K.clearance - (B.hNear + B.hFar) / 2);
export const stoneDeckY = (B, lx) => { const t = Math.min(1, Math.max(0, lx / (2 * B.hl) + .5)); return B.hFar + (B.hNear - B.hFar) * t + B.rise * Math.sin(Math.PI * t); };
// the arches: how many, their half span, their piers' width, their centres along the bridge. hw: the water's half-width, off: its middle
export function stoneArches(hw, K, off = 0) { const n = 2 * hw > K.twoArches ? Math.max(3, Math.ceil((2 * hw + 1.2) / 6.6)) : 2, W = 2 * hw + 1.2, a = (W - (n - 1) * K.pier) / n / 2; return { n, a, xs: Array.from({ length: n }, (_, i) => off + (i - (n - 1) / 2) * (2 * a + K.pier)) }; }
