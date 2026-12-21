// A settlement's look and building set from its params (DESIGN.md §8.0.5), driven by data: no code per town.
//   params.style: a preset's name in K.styles, or { base: name, …the fields to change } (palette, roof, palisade, house, shields)
//   params.buildingSet: a name in K.buildingSets, or the weights themselves ({ log: 3, wattle: 2, … })
// resolveStyle → the look the planner (house proportions) and the builders (colours, roofs, palisade, shields) use; the default
// look (no style) changes nothing, so a site without params.style is built exactly as before.
// Pure: no three.js, no CONFIG (K = CONFIG.sites is passed in).

const LEGACY = new Set(['inland', 'lake']);   // the old params.style values (a lake waterfront is now params.waterfront)

// spec: params.style; K: { styles, roofs } → { look, problems }
export function resolveStyle(spec, K) {
  const problems = [], styles = K.styles || {}, roofs = K.roofs || {};
  let name = 'default', over = {};
  if (typeof spec === 'string' && !LEGACY.has(spec)) name = spec;
  else if (spec && typeof spec === 'object') { ({ base: name = 'default', ...over } = spec); }
  if (!styles[name]) { problems.push(`style "${name}": no such preset (${Object.keys(styles).join(', ')}): the default look`); name = 'default'; }
  const B = styles[name] || {}, pick = k => ({ ...(B[k] || {}), ...(over[k] || {}) });
  const roofKind = over.roof ?? B.roof ?? 'thatch';
  if (!roofs[roofKind]) problems.push(`style "${name}": no roof "${roofKind}" (${Object.keys(roofs).join(', ')}): thatch`);
  const R = roofs[roofs[roofKind] ? roofKind : 'thatch'] || {}, pal = pick('palisade'), hs = pick('house');
  const post = ['pointed', 'flat', 'square'].includes(pal.post) ? pal.post : 'pointed';
  if (pal.post && pal.post !== post) problems.push(`style "${name}": no palisade post "${pal.post}" (pointed, flat, square)`);
  const look = {
    name, palette: { ...(R.colors || {}), ...pick('palette') },
    roof: { kind: roofs[roofKind] ? roofKind : 'thatch', th: R.th ?? .38, rag: R.rag ?? 1, ridge: R.ridge ?? .34 },
    palisade: { height: pal.height ?? 1, post },
    house: { w: hs.w ?? 1, d: hs.d ?? 1, wall: hs.wall ?? 1, pitch: hs.pitch ?? 0 },
    shields: !!(over.shields ?? B.shields),
  };
  // the default look: nothing to change (the builders skip it entirely)
  look.isDefault = !Object.keys(look.palette).length && look.roof.kind === 'thatch' && look.roof.th === .38 && look.roof.rag === 1 && look.roof.ridge === .34
    && look.palisade.height === 1 && post === 'pointed' && Object.values(look.house).every((v, i) => v === [1, 1, 1, 0][i]) && !look.shields;
  return { look, problems };
}

// spec: params.buildingSet; sets: K.buildingSets → { set: { type: weight } | null, problems }
export function resolveBuildingSet(spec, sets = {}) {
  if (spec == null) return { set: null, problems: [] };
  if (typeof spec === 'string') return sets[spec] ? { set: sets[spec], problems: [] } : { set: null, problems: [`building set "${spec}": no such set (${Object.keys(sets).join(', ')})`] };
  if (typeof spec === 'object' && Object.values(spec).some(w => w > 0)) return { set: spec, problems: [] };
  return { set: null, problems: ['building set: give a name or the weights of the building types'] };
}
// the weights a set gives the types a prefab knows (types: its K.types keys); null: none of them
export function setFor(set, types) {
  if (!set) return null; const out = {}; for (const t of types) if (set[t] > 0) out[t] = set[t];
  return Object.keys(out).length ? out : null;
}
