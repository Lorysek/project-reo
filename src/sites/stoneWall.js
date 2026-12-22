// The line of a town's dry-stone wall (params.wall "stone"; DESIGN.md §8.0.8) on the finished ground: where the stone face runs, how deep its foot
// lies and how high it stands. The builder (build/stoneWall.js) and the check (tools/sitesGround.js checkWall) read the same line.
// The face follows the ring; its top follows the rampart's crest (the terrain's own, evened out), so the wall climbs with a slope and
// sinks with the rampart toward a river bank. It leaves out the gates (their stone cheeks close the gap) and the corner towers.
// Pure: no three.js, no CONFIG.
import { clamp, lerp } from '../utils/math.js';

const TAU = Math.PI * 2;

// T: a town's plan with wall "stone"; H(x, z): the finished ground → { samples: [{ a, F, u, foot, top, crown, on, walk, stakes }], runs: [[sample, …]], length }
// on: the stone face stands here; walk: with the wall-walk; stakes: only posts in the river's shallows; u: the way along the ring
export function stoneLine(T, H) {
  const K = T.K.stone, KR = T.K.ring, KF = K.face, corner = T.K.bothBanks.corner, n = Math.max(480, Math.ceil(TAU * T.ring.reach / .45)), S = [];
  for (let i = 0, u = 0; i < n; i++) { const a = i / n * TAU, F = T.ring.frame(a), P = F.P; if (i) u += Math.hypot(P.x - S[i - 1].F.P.x, P.z - S[i - 1].F.P.z);
    const lat = T.ring.info(P.x, P.z).lat, clear = T.river ? T.river.clear(P.x, P.z) : 99, wall = T.sideAt(a).wall > .5, h = s => { const q = F.at(s); return H(q.x, q.z); };
    const tower = (T.corners || []).some(q => Math.hypot(q.x - P.x, q.z - P.z) < corner.half + .1);
    S.push({ a, F, u, lat, foot: Math.min(h(KF.foot - .2), h(KF.foot + .2), h(KF.foot + .6)) - KF.bury, crest: Math.max(h(-1.5), h(-1.1), h(-.7)), raw: wall && lat > KR.cut[1] + .7,
      on: wall && lat > K.gate.outer - .35 && !tower && clear > K.riverEnd, walk: clear > corner.at, stakes: wall && clear <= K.riverEnd && lat > K.gate.outer }); }
  const length = S[n - 1].u + Math.hypot(S[0].F.P.x - S[n - 1].F.P.x, S[0].F.P.z - S[n - 1].F.P.z);
  for (let i = 0; i < n; i++) { let v = 0, w = 0;   // the crest's line without its bumps (the gates' cuts left out)
    for (const dir of [1, -1]) for (let k = dir > 0 ? 0 : 1; k < n / 4; k++) { const q = S[(i + dir * k + n) % n], d = Math.hypot(q.F.P.x - S[i].F.P.x, q.F.P.z - S[i].F.P.z); if (d > KF.smooth) break; if (!q.raw) continue; const g = 1.05 - d / KF.smooth; v += q.crest * g; w += g; }
    S[i].crown = w > 0 ? v / w : S[i].crest; S[i].top = Math.max(S[i].crown + KF.rise, S[i].foot + KF.bury + KF.minHeight); }
  // the unbroken stretches
  const runs = [], i0 = S.findIndex(q => !q.on); let cur = null;
  if (i0 < 0) runs.push([...S, { ...S[0], u: length }]);
  else for (let k = 1; k <= n; k++) { const i = (i0 + k) % n, q = S[i], wrap = i0 + k >= n ? length : 0; if (q.on) { if (!cur) runs.push(cur = []); cur.push(wrap ? { ...q, u: q.u + wrap } : q); } else cur = null; }
  return { samples: S, runs: runs.filter(r => r.length > 2), length };
}

// one stretch as a face: at(u, y, out) → [x, y, z] on it (u from its start, y a height, out: how far it stands out of the batter), y0(u), y1(u)
export function runFace(run, KF) {
  const u0 = run[0].u, L = run[run.length - 1].u - u0; let j = 0;
  const find = u => { const v = clamp(u, 0, L) + u0; while (j > 0 && run[j].u > v) j--; while (j < run.length - 2 && run[j + 1].u < v) j++; const a = run[j], b = run[j + 1]; return { a, b, t: clamp((v - a.u) / (b.u - a.u || 1), 0, 1) }; };
  const val = k => u => { const { a, b, t } = find(u); return lerp(a[k], b[k], t); }, y0 = val('foot'), y1 = val('top');
  const point = (u, s) => { const { a, b, t } = find(u), p = a.F.at(s), q = b.F.at(s); return { x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t) }; };
  return { L, y0, y1, crown: val('crown'), point, walk: u => { const { a, b, t } = find(u); return t < .5 ? a.walk : b.walk; }, angle: u => { const { a, b, t } = find(u); return t < .5 ? a.a : b.a; },
    at: (u, y, out) => { const f = y0(u), g = y1(u), s = lerp(KF.foot, KF.top, clamp((y - f) / (g - f || 1), 0, 1.1)) + out, p = point(u, s); return [p.x, y, p.z]; } };
}
