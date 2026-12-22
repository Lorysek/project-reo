// The terrain probe a prefab plans with (ARCHITECTURE-WORLD.md §9.1): the ground as the layers made it, before any site stamped it
// (heights, water, the world's edge). Taken once, right after the elevation pass and before the sites' stamps; the same in the
// game and (step 5) in the baker. Pure: no three.js, no CONFIG.
import { clamp, lerp } from '../utils/math.js';

// Wd: the world data (worldgen/world.js) right after computeElevation; water: worldgen/water.js
// touch: a Uint8Array with one byte per PROBE_TILE² vertices: which of them the plans read (the baker stores those, chunkFormat.js, so that the game
// plans the same sites on the same ground without the layers' whole elevation)
export const PROBE_TILE = 16, probeTiles = Wd => ({ w: Math.ceil(Wd.VNX / PROBE_TILE), h: Math.ceil(Wd.VNZ / PROBE_TILE) });
// kept: { H, WL } the ground of before, from a baked world, in place of the world's own arrays
export function makeProbe(Wd, water, touch = null, kept = null) {
  const { VNX, NX, NZ, ox, oz, cell, sx, sz } = Wd, H0 = kept ? kept.H : Wd.TH.slice(), WL0 = kept ? kept.WL : Wd.WLV.slice();
  const tw = probeTiles(Wd).w, touched = (i, j) => { touch[(j / PROBE_TILE | 0) * tw + (i / PROBE_TILE | 0)] = 1; };
  const bil = (A, x, z) => { const fx = clamp((x - ox) / cell, 0, NX - 1e-4), fz = clamp((z - oz) / cell, 0, NZ - 1e-4), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = j * VNX + i; if (touch) { touched(i, j); touched(i + 1, j); touched(i, j + 1); touched(i + 1, j + 1); }
    return lerp(lerp(A[a], A[a + 1], u), lerp(A[a + VNX], A[a + VNX + 1], u), v); };
  const h = (x, z) => bil(H0, x, z), wl = (x, z) => bil(WL0, x, z);
  const edge = (x, z) => Math.min(x - ox, ox + sx - x, z - oz, oz + sz - z);   // distance to the world's border (− outside)
  const wet = (x, z, lift = .25) => h(x, z) < wl(x, z) + lift;
  // what stops a site at (x, z): 1 river water, 2 lake, 3 the world's edge, 0 nothing
  const obstacle = (x, z) => edge(x, z) < 3 ? 3 : !wet(x, z) ? 0 : water.lakeAt(x, z, 1.5) ? 2 : 1;
  return {
    kept: { H: H0, WL: WL0 },   // the ground the plans see (kept beside a baked world: worldgen/baked.js)
    h, wl, edge, wet, obstacle,
    // march from (cx, cz) along angle a: the first obstacle within maxR → { d, kind } or null
    ray(cx, cz, a, maxR, step = .75) {
      const dx = Math.cos(a), dz = Math.sin(a);
      for (let d = step; d <= maxR; d += step) { const k = obstacle(cx + dx * d, cz + dz * d); if (k) return { d, kind: k }; }
      return null;
    },
    // distance from (x, z) to the nearest wet or edge point within maxR (rings of samples), Infinity if none
    clearance(x, z, maxR = 8) {
      if (obstacle(x, z)) return 0;
      for (let r = .75; r <= maxR; r += .75) { const n = Math.max(8, Math.round(r * 5));
        for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; if (obstacle(x + Math.cos(a) * r, z + Math.sin(a) * r)) return r; } }
      return Infinity;
    },
    // a plane fitted to the natural heights within radius R (dry samples only): { h0, gx, gz, slope }
    plane: (cx, cz, R, n = 160) => fitPlane(h, obstacle, cx, cz, R, n),
  };
}
// the plane under a footprint: see makeProbe plane (also over a part of the ground: obstacle(x, z) leaves samples out)
export function fitPlane(h, obstacle, cx, cz, R, n) {
  let S = 0, Sx = 0, Sz = 0, Sxx = 0, Szz = 0, Sxz = 0, Sh = 0, Sxh = 0, Szh = 0;
  for (let k = 0; k < n; k++) { const a = k * 2.39996, r = R * Math.sqrt((k + .5) / n), x = r * Math.cos(a), z = r * Math.sin(a);
    if (obstacle(cx + x, cz + z)) continue; const hv = h(cx + x, cz + z);
    S++; Sx += x; Sz += z; Sxx += x * x; Szz += z * z; Sxz += x * z; Sh += hv; Sxh += x * hv; Szh += z * hv; }
  if (S < 6) return { h0: h(cx, cz), gx: 0, gz: 0, slope: 0 };
  const mx = Sx / S, mz = Sz / S, mh = Sh / S, cxx = Sxx / S - mx * mx, czz = Szz / S - mz * mz, cxz = Sxz / S - mx * mz, cxh = Sxh / S - mx * mh, czh = Szh / S - mz * mh;
  const det = cxx * czz - cxz * cxz || 1e-9, gx = (cxh * czz - czh * cxz) / det, gz = (czh * cxx - cxh * cxz) / det;
  return { h0: mh - gx * mx - gz * mz, gx, gz, slope: Math.hypot(gx, gz) };
}
