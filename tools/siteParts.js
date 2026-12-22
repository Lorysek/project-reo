// The parts check of a built site (tools/sites.html, tools/bake/verify.js): every building the game's builders made stands on the
// footprint its plan gave it, turned with it. A recorder takes what the builders add to the scene (single meshes, and the pieces that
// go into the towns' merged chunk meshes); checkParts takes each piece's vertices into the frame of its footprint (its place and its turn ry)
// and allows only the eaves its kind has beyond it. A roof, a porch or a fence turned another way than its walls reaches past that at
// its corners. No imports of three.js or the game: they are handed in.

// ChunkedMerge: the game's class (world/chunks.js); target: the scene or group the builders really add to
// → { scene: hand this to the builders, pieces: [{ x, z, pos: Float32Array, m: matrix | null, name }], stop() }
export function recordBuild(target, ChunkedMerge) {
  const pieces = [], proto = ChunkedMerge.prototype, add = proto.add;
  proto.add = function (geo, x, z, matrix) { add.call(this, geo, x, z, matrix);
    if (matrix) pieces.push({ x: matrix.elements[12], z: matrix.elements[14], pos: geo.attributes.position.array, m: null }); };   // already in world space
  const scene = { isRecorder: true, add(...list) { target.add(...list);
    for (const o of list) { if (!o.isMesh && !o.isGroup || o.isInstancedMesh) continue; o.updateMatrixWorld(true);
      o.traverse(c => { if (c.isMesh && !c.isInstancedMesh && !(c.material.transparent || c.material.isMeshBasicMaterial)) pieces.push({ x: o.position.x, z: o.position.z, pos: c.geometry.attributes.position.array, m: c.matrixWorld.elements }); }); } } };
  return { scene, pieces, stop() { proto.add = add; } };
}

// How far a kind's parts may reach beyond its plan's w × d: [each side, the back, the front] (the eaves and what stands before the door)
const EAVES = {
  house: [.74, 1.05, 1.05], pit: [.74, .96, 1.2], townHouse: [.5, .9, 1.25], workshop: [.74, .9, .9], granary: [.38, .26, .86], stall: [.7, .32, .38], shed: [.24, .34, .34],
};
// the things of the work camps (their roofs, the shafts and branches that lean out; those without a pad tilt with the ground)
const CAMP = { hut: [.32, .35, .4], tent: [.2, .3, .3], stack: [.2, .3, .3], felled: [.25, .3, .3], cart: [.2, .2, .25], wood: [.25, .35, .35], sawhorse: [.2, .2, .2], kiln: [.45], stump: [.3], block: [.25], tools: [.2, .3, .25], barrel: [.2], sacks: [.15, .15, .15] };
// every footprint of a plan: { kind, name, x, z, ry, boxes: [[x0, x1, z0, z1]] in its own frame (door toward +z), or r: a round one }
export function footprints(P, K) {
  const F = [], box = (w, d, [s, b, f]) => [-w / 2 - s, w / 2 + s, -d / 2 - b, d / 2 + f], add = (kind, q, w, d, e, ry = q.ry) => F.push({ kind, x: q.x, z: q.z, ry, w, d, boxes: [box(w, d, e)] });
  for (const H of P.houses || []) add(H.type === 'granary' ? 'granary' : H.type === 'workshop' ? 'workshop' : `${H.type} house`, H, H.w, H.d, H.type === 'town' ? EAVES.townHouse : EAVES[H.type] || EAVES.house);
  for (const W of P.workshops || []) add('workshop', W, W.w, W.d, EAVES.workshop);
  for (const S of P.stalls || []) add('stall', S, S.w, S.d, EAVES.stall);
  for (const Q of P.sheds || []) add('yard shed', Q, Q.w, Q.d, EAVES.shed);
  for (const Y of P.yards || []) if (Y.what !== 'garden') add('yard fence', Y, Y.w, Y.d, [.15, .15, 0]);
  for (const G of P.gardens || []) add('garden', G, G.w, G.d, [.15, .15, .15], G.rot);
  for (const Q of P.closers || []) add('row fence', Q, Q.w, .1, [.1, .12, .1]);
  for (const L of P.landmarks || []) add('landmark', L, L.w, L.d, [.6, .6, .6]);
  if (P.court) { const C = P.court, L = C.len / 2, W = C.wid / 2, gate = P.K.court.fence;
    // the hall with its roof and porch, and the yard before it with its fence, gateway and banner: one origin, two boxes
    F.push({ kind: 'court hall', x: C.x, z: C.z, ry: C.ry, w: C.len, d: C.wid, boxes: [[-L - .86, L + .86, -W - 1.03, W + C.porch + .5], [-C.yardHalf - .15, C.yardHalf + .15, W + C.porch - 1.6, C.yard1 + .75]] });
    add('court granary', C.granaryP, 2.6, 2.6, EAVES.granary); add('court shed', C.shedP, 4, 2.8, [.34, .34, .32]);
    if (gate && C.gateIn) add('court gate', { ...C.gateIn, ry: C.ry }, 2 * gate.gateHalf + .6, .3, [.05, gate.gateHalf + .1, .1]); }
  // the gate towers, their gallery and roof, their open leaves and steps before them
  // a stone wall's gate: its cheeks of dry stone, the tower's roof over them
  if (P.wall === 'stone') { const KG = P.K.stone.gate, off = P.K.ring.towerHalf - P.K.ring.bridge.from; for (const g of P.gates) F.push({ kind: 'stone gate', x: g.tower.x, z: g.tower.z, ry: Math.atan2(g.dx, g.dz), w: 2 * KG.outer, d: KG.to - KG.from, boxes: [[-KG.outer - .2, KG.outer + .2, KG.from + off - .8, KG.to + off + .7]] }); }   // (.7 at the front: the battered foot goes down with the ground there)
  const R = P.K?.ring; if (P.wall !== 'stone') if (P.palisade || P.prefab === 'town') for (const g of P.gates || []) { const p = P.prefab === 'town' ? g.tower : g.crest, B = R.towerHalf, eave = .45 + .8 / Math.SQRT2 + .1;
    add('gate tower', { x: p.x, z: p.z }, 2 * B, 2 * B, [eave, eave, Math.max(eave, R.passageHalf + .3, (P.prefab === 'town' ? 0 : R.steps ?? K.sites.village.ring.steps) * K.sites.village.ring.stepRun + .25)], Math.atan2(g.dx, g.dz)); }
  for (const q of P.corners || []) { const e = P.wall === 'stone' ? .74 : .68; add('corner tower', q, 2 * P.K.bothBanks.corner.half, 2 * P.K.bothBanks.corner.half, [e, e, e]); }
  for (const B of P.bridges || []) F.push({ kind: 'moat bridge', x: B.x0, z: B.z0, ry: Math.atan2(-B.az, B.ax), w: B.len, d: 2 * B.hw, boxes: [[-.15, B.len + .15, -B.hw - .45, B.hw + .45]] });
  for (const J of P.jetties || []) F.push({ kind: 'jetty', x: J.x0, z: J.z0, ry: Math.atan2(-J.dz, J.dx), w: J.len, d: J.w, boxes: [[-.1, J.len + .3, -J.w / 2 - .15, J.w / 2 + .15]] });
  if (P.river && P.river.crossing.type === 'stoneBridge') { const c = P.river.crossing, S = K.layout.stoneBridge; F.push({ kind: 'stone bridge', x: c.cx, z: c.cz, ry: Math.atan2(-c.az, c.ax), w: 2 * c.hl, d: 2 * S.halfWidth, boxes: [[-c.hl - .6, c.hl + .6, -S.halfWidth - S.parapet.width - S.pier * 1.2, S.halfWidth + S.parapet.width + S.pier * 1.2]] }); }
  for (const w of P.logStacks || []) add('log stack', w, 1.8, 1.42, [.03, .03, .03]);
  for (const w of P.woodpiles || []) add('woodpile', w, 1.8, 1.42, [.88, .03, .03]);
  if (P.cart) add('cart', P.cart, 2, 3.6, [.15, .15, 1.6]);
  for (const q of P.pits || []) F.push({ kind: 'storage pit', x: q.x, z: q.z, r: 1.35 });
  if (P.camp) for (const q of [{ ...P.fire, r: P.fire.r + .15 }, ...P.items]) { const e = CAMP[q.kind] || [.15, .15, .15]; if (q.r) F.push({ kind: q.kind, x: q.x, z: q.z, r: q.r + e[0] }); else add(q.kind, q, q.w, q.d, e); }
  if (P.well) F.push({ kind: 'well', x: P.well.x, z: P.well.z, r: 1.45 });
  return F;
}

// how far a piece reaches beyond a footprint: { worst, side, ext: [x0, x1, z0, z1] in the footprint's frame }
function measure(f, { pos, m }) {
  const c = Math.cos(f.ry || 0), s = Math.sin(f.ry || 0), ext = [Infinity, -Infinity, Infinity, -Infinity]; let worst = 0, side = '';
  for (let i = 0; i < pos.length; i += 3) { let x = pos[i], z = pos[i + 2]; const y = pos[i + 1];
    if (m) { const X = m[0] * x + m[4] * y + m[8] * z + m[12]; z = m[2] * x + m[6] * y + m[10] * z + m[14]; x = X; }
    const dx = x - f.x, dz = z - f.z; if (f.r) { const e = Math.hypot(dx, dz) - f.r; if (e > worst) { worst = e; side = 'outward'; } continue; }
    const lx = dx * c - dz * s, lz = dx * s + dz * c; ext[0] = Math.min(ext[0], lx); ext[1] = Math.max(ext[1], lx); ext[2] = Math.min(ext[2], lz); ext[3] = Math.max(ext[3], lz);
    let e = Infinity, w = ''; for (const [x0, x1, z0, z1] of f.boxes) { const o = [x0 - lx, lx - x1, z0 - lz, lz - z1], q = Math.max(...o); if (q < e) { e = q; w = ['at its side', 'at its side', 'at its back', 'at its front'][o.indexOf(q)]; } }
    if (e > worst) { worst = e; side = w; } }
  return { worst, side, ext };
}

// → { n: footprints, built, out: [{ kind, x, z, by, side }], flags: [text], reach: { kind: [side, back, front]: how far it reaches beyond w × d } }
export function checkParts(P, pieces, K, tol = .02) {
  const out = { n: 0, built: 0, out: [], flags: [], reach: {} }, F = footprints(P, K), at = q => `${(q.x - P.x).toFixed(0)}, ${(q.z - P.z).toFixed(0)}`, flag = t => { if (out.flags.length < 12) out.flags.push(t); };
  const key = (x, z) => Math.floor(x * 10) + ',' + Math.floor(z * 10), by = new Map(); for (const p of pieces) { const k = key(p.x, p.z); if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
  const at0 = f => { const mine = new Set(); for (const dx of [-.01, .01]) for (const dz of [-.01, .01]) for (const p of by.get(key(f.x + dx, f.z + dz)) || []) if (Math.hypot(p.x - f.x, p.z - f.z) < .01) mine.add(p); return [...mine]; };
  // two things on one spot (a pit or a woodpile in the middle of a fenced yard): each piece belongs to the smallest footprint it fits
  const spots = new Map(); for (const f of F) { const k = `${f.x.toFixed(3)},${f.z.toFixed(3)}`; if (!spots.has(k)) spots.set(k, []); spots.get(k).push(f); }
  const owner = new Map(); for (const fs of spots.values()) if (fs.length > 1) for (const p of at0(fs[0])) owner.set(p, fs.map(f => [f, Math.max(tol, measure(f, p).worst), f.r ? 4 * f.r * f.r : f.w * f.d]).sort((a, b) => a[1] - b[1] || a[2] - b[2])[0][0]);
  for (const f of F) { out.n++;
    const mine = at0(f).filter(p => (owner.get(p) ?? f) === f);
    if (!mine.length) { flag(`${f.kind} at ${at(f)}: planned, but not built`); continue; }
    out.built++; const ext = [Infinity, -Infinity, Infinity, -Infinity]; let worst = 0, side = '';
    for (const p of mine) { const M = measure(f, p); if (M.worst > worst) { worst = M.worst; side = M.side; } for (const i of [0, 2]) { ext[i] = Math.min(ext[i], M.ext[i]); ext[i + 1] = Math.max(ext[i + 1], M.ext[i + 1]); } }
    if (!f.r) { const R = out.reach[f.kind] ||= [-9, -9, -9]; R[0] = Math.max(R[0], ext[1] - f.w / 2, -ext[0] - f.w / 2); R[1] = Math.max(R[1], -ext[2] - f.d / 2); R[2] = Math.max(R[2], ext[3] - f.d / 2); }
    if (worst > tol) { out.out.push({ kind: f.kind, x: f.x, z: f.z, by: worst, side }); flag(`${f.kind} at ${at(f)}: a part sticks out ${worst.toFixed(2)} beyond its footprint ${side}`); } }
  // a town's court stands inside its own enclosure
  if (P.court?.fenceIn) for (const f of F) { if (!/^court (hall|granary|shed)$/.test(f.kind)) continue; const c = Math.cos(f.ry), s = Math.sin(f.ry);
    if ([[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, b]) => { const lx = a * f.w / 2, lz = b * f.d / 2; return !P.court.fenceIn(f.x + lx * c + lz * s, f.z - lx * s + lz * c); })) flag(`${f.kind} at ${at(f)} reaches through the court's enclosure`); }
  return out;
}
