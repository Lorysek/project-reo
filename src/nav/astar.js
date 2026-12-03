// Generic grid A* (min-heap) used by the hero and by path planning.

/* =====================================================================
   GENERIC GRID A* (used for the hero and for planning the paths)
   ===================================================================== */
export class MinHeap {
  constructor() { this.k = []; this.f = []; }
  get size() { return this.k.length; }
  push(k, f) { const K = this.k, F = this.f; K.push(k); F.push(f); let i = K.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (F[p] <= F[i]) break; [K[p], K[i]] = [K[i], K[p]]; [F[p], F[i]] = [F[i], F[p]]; i = p; } }
  pop() { const K = this.k, F = this.f, top = K[0], lk = K.pop(), lf = F.pop();
    if (K.length) { K[0] = lk; F[0] = lf; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < K.length && F[l] < F[m]) m = l; if (r < K.length && F[r] < F[m]) m = r; if (m === i) break; [K[m], K[i]] = [K[i], K[m]]; [F[m], F[i]] = [F[i], F[m]]; i = m; } }
    return top; }
}
export const astarBuffers = new Map();
export function gridAStar(n, start, goal, neighbors, heuristic, maxIter = n * n) {
  let B = astarBuffers.get(n); if (!B) astarBuffers.set(n, B = { g: new Float32Array(n * n), from: new Int32Array(n * n), seen: new Uint32Array(n * n), closed: new Uint32Array(n * n), stamp: 0 });
  const st = ++B.stamp, open = new MinHeap();
  B.seen[start] = st; B.g[start] = 0; B.from[start] = -1; open.push(start, heuristic(start));
  let iter = 0;
  while (open.size && iter++ < maxIter) {
    const cur = open.pop(); if (B.closed[cur] === st) continue; B.closed[cur] = st;
    if (cur === goal) { const out = []; for (let k = goal; k !== -1; k = B.from[k]) out.push(k); return out.reverse(); }
    neighbors(cur, (nk, cost) => { if (B.closed[nk] === st) return; const g = B.g[cur] + cost;
      if (B.seen[nk] !== st || g < B.g[nk]) { B.seen[nk] = st; B.g[nk] = g; B.from[nk] = cur; open.push(nk, g + heuristic(nk)); } });
  }
  return null;
}
