// All tunable constants: sizes, colours, counts, layout and the world seed, plus the game balance data loaded from /data.
import { DATA, dataError } from './data/gameData.js';

/* =====================================================================
   CONFIG — every tunable constant of the code lives here; the game balance (items, enemies, loot, merchants, quests,
   dialogues, spawn points, settlements, NPCs and the general rules: health, combat formulas, skills, carrying, timers)
   lives in /data and is merged in at the end of this file (see data/README.md).
   The landforms (elevation, relief, forest, ground classes, rivers, lakes, crossings, roads and where the sites stand) are
   not here: they are the layer set world.layers (layers-test/ for the 256 test world; ARCHITECTURE-WORLD.md §3), generated
   by src/worldgen/ with the parameters of `terrain` and the densities of `worldgen`. Object sizes are world units.
   ===================================================================== */
const CODE = {
  seed: 9031,
  world: { size: 256, chunkSize: 32, terrainCell: 1.0, gridCell: 1, pathGridCell: 2, waterLevel: 2, skirtBottom: -5,
           layers: 'layers-test/',   // the layer set the world is made from (relative to index.html)
           baked: 'world/',          // the baked world the game loads (made from it by tools/bake/bake.js; never committed)
           start: { site: 'radim', at: [3, 2] } },   // where a new hero starts: units from that site's centre
  terrain: {
    // the generator (worldgen/elevation.js): guide height from elevation.png + detail noise whose amplitude follows relief.png
    // (0 → reliefAmp[0], 128 → [1], 255 → [2]), the river valleys, channels and fords, the lake basins and beds
    noiseScale: .011, octaves: 5, reliefAmp: [1, 5, 13], fineAmp: .35,
    upland: [11, 14.5],                                                 // guide height → 0 lowland … 1 upland (conifers, high-top rocks, spawn habitats)
    valleyWidth: 34, riverDrop: 2, fordDepth: .4,                       // a river's water lies at most riverDrop under its valley floor; a ford is fordDepth deep
    lakeShoreRise: .6, lakeDepth: 1.8, basinWidth: 30,                  // the lake basin rises lakeShoreRise above the water; the bed lakeDepth under it
    terraceBlend: 16, maxHeight: 18.5,
    maxWalkSlopeDeg: 35, steepFaceDeg: 35, wetBand: 1.6, dryHeight: 8, rockyHeight: 14.5,
    // shorelines: zones by DISTANCE to the water edge (signed distance field → DataTexture → per-pixel in the terrain shader)
    shore: { res: .5, range: [-4, 5], blur: 2,                        // field grid (world units), stored distance range, blur passes
             zones: [.5, 1.5, 3], blend: .2, widthNoise: .2, noiseScale: .025, reedMudBoost: .9,   // wet mud | muddy bank | damp green | grass
             refine: 4, band: 2.2, flatten: [1.0, 1.8], calm: 2.5,    // finer terrain (4×4 per cell) within `band` of the shore; waves calm near it
             // brown bank ↔ green border: warped offset (medium ±0.6 / fine ±0.15), blend half-width 0.1–0.75, patches & olive tone in the transition
             edge: { warp: 2.2, warpScale: .11, medScale: .16, medAmp: .6, fineScale: 1.3, fineAmp: .15, widthScale: .07, halfWidth: [.1, .75],
                     patchScale: 1.6, patchThr: [.68, .74], patchReach: .5, olive: .85 } },
  },
  view: { height: 36, zoom: 1, zoomMin: 0.5, zoomMax: 2.4, distance: 130, followSharpness: 6, heightSharpness: 3.5 },
  maxPixelRatio: 2,
  colors: {
    grass: '#8DC63F', grassShade: '#6BAA2E', meadow: '#A8D65A', lush: '#5E9E32', dry: '#B6C65C',
    canopyLight: '#7CC242', canopyDark: '#4E8F2A', conifer: '#3F7D3A',
    sandLight: '#D9B98A', sandMid: '#C49A6C', sandDark: '#A87E55',
    path: '#9C7A54', wood: '#6B4A2F', woodLight: '#8A6440', thatch: '#C9A65A', rock: '#9AA3B0',
    water: '#7FE3D0', skyTop: '#5BB4F0', skyBottom: '#CDE6F5', page: '#1D1F1C',   // page = behind the canvas, never seen in play
    daub: '#E4D5B0', straw: '#DCC06E', metal: '#BAC1C9', tunic: '#A8442E', pants: '#5A4A3A', wraps: '#CDB88E',
    skin: '#E8B58E', hair: '#6A4428', shield: '#8E5A32', shieldPaint: '#B8402A', cloud: '#FFFFFF', bird: '#33404A',
    flameOuter: '#FF7F24', flameInner: '#FFD45A', fireLight: '#FF9A48', sun: '#FFE4BC', hemiGround: '#7A9A4A', silhouette: '#5A9AFF',
    stoneWall: ['#A08E74', '#8B7A62', '#AC9B80', '#7A6B58', '#957F62', '#9F907A'], stoneWallJoint: '#463A2D',   // a town's dry-stone wall: grey-brown field stones, the dark joints
    bark: '#5B4634', cutWood: '#D9B27E', woodChip: '#CDA670', hideTent: '#B99C74', charGround: '#2E2925', charcoal: '#1F1C1B', ash: '#8C867E', kilnEarth: '#5A4634', turf: '#6F8A3C',   // the work camps: bark, fresh cuts and chips, hides, the kilns
    greyA: '#8E949B', greyB: '#6F757C', greyC: '#A9AEB3', moss: '#6E8B4E', mud: '#7A5E40', pitHole: '#2A1D12',          // grey rock (everywhere but the rock town)
    gravel: '#B3AEA2', bedLight: '#9A968A', bedDark: '#6C685F', fordWater: '#A6EDE0', foam: '#FFFFFF', shingle: '#4A4540',
    palisade: ['#7A6A58', '#5E5044', '#8C7D6A'],
    rkB: '#7A8087', rkWarm: '#8A8278', rkDark: '#5F656B',                                               // rock faces
    courtWood: ['#7A5A3C', '#6B4A2F', '#8C6A48'], courtShingle: ['#5A5048', '#6B5F55', '#4A4540'], banner: '#9E2B25',   // princely court
    bannerTrim: '#E3B341', siteShield: '#9E2B25', siteShieldRim: '#E3B341',                                    // the banners' stripe; shields (a site's style)
    moatWater: '#6FA89A', stallCloth: ['#B8954A', '#9C5A44', '#6E7F8C', '#7D7F4E', '#CDBF9C'], ember: '#E2622A', emberHot: '#FFB04A',   // Lhota
    iron: '#4A4E54', clay: '#A8714A', apple: ['#B8402A', '#8FB040', '#D9A43A'],
    forestFloor: '#5C7F35', damp: '#5E8F35', mudWet: '#4F3E2E', bank: '#6E5640', bankOlive: '#6F6A3E', dirt: '#8A7558',   // terrain layers + shore zones
    heath: '#A9A35C', marsh: '#6F8F4A', field: '#8E6B45', snow: '#F0F3F5', rockRed: '#9A5A44', rockVolcanic: '#4A4648',   // ground classes (ground.png, worldgen/colors.js)
    shelfBed: '#7D6B52', pebble: '#A29B8C',                                                             // muddy, pebbly bottom of the reed shallows
    reed: '#6F8F3A', reedDry: '#B5A65A', cattail: '#5A3E2A', lily: '#4F7D36', lilyFlower: '#F2EEE4',   // reed bed
    thatchTop: '#A88A4A', thatchUnder: '#7E6534', smoke: '#D8D4CC',                                     // thatch roofs
    ssA: '#C8BFAE', ssB: '#B5AC9A', ssMid: '#9E9584', ssJoint: '#847B6C', ssCrevice: '#5A544A',        // sandstone towers
    pineBark: '#B5653A', pineBarkLow: '#6B5A4A', pineA: '#3E6B3A', pineB: '#2F5530', birchBark: '#E6E2D6', birchMark: '#2E2C2A', birchLeaf: '#9BC24A',
    flowers: ['#E8433A', '#FFFFFF', '#F5CF2E', '#5C7CE8', '#B266D6'],
    gambeson: '#CDBB8C', gambesonSeam: '#A8956A', leatherArmor: '#7A5233', leatherDark: '#553823', mail: '#9DA4AC', mailDark: '#767D85',   // armour
    coin: '#E2B53E', coinEdge: '#A8781E', cabbage: '#7FA84A', cabbageLight: '#B4D37A', cabbageDark: '#5C8236', meat: '#94502A', sausage: '#8E3A22', sausageDark: '#6A2716', sausageFat: '#E8C9A8', meatCrust: '#6A3417', meatFat: '#D9A272', bone: '#EDE3CC',
    tooth: '#F2EADA', toothRoot: '#D9CBAE', antlerTrophy: '#BFA27A', antlerTip: '#EEE5D0', silk: '#F3F1EC', silkShade: '#D6D2CA', claw: '#2E2620', clawBase: '#5A4636',   // trophies
    centipedeChitin: '#2A2F36', centipedeSheen: '#4E5E76', centipedeBelly: '#C9772E',   // the Chřestinoh's plate (článek krunýře)
    meatRaw: '#B8473E', meatRawDark: '#8E3029', meatRawFat: '#EED8C4', hide: '#9A7048', hideDark: '#74522F', hideInner: '#D8C2A0', pouch: '#A0703F', pouchDark: '#6E4A2C', glint: '#FFF6CF', bread: '#B9824A', breadTop: '#D9A464', sack: '#B59A6A', sackTie: '#6B4A2F', linen: '#E9E0CB', splinter: '#B08050', boots: '#3E2C1E',   // items, loot bag
    banditTunic: '#6B6048', banditPants: '#4A4038', banditHood: '#4F5A3C', banditHair: '#3E2C1E', leather: '#7A5A3A', enemySilhouette: '#E0563A',   // bandit
    animalSilhouette: '#E0B43A',   // the x-ray silhouette of the animals that only fight back (livestock, deer)
    // item materials (CODE.materials): the main colour of the metal / wooden parts and a darker one for fittings, rims, rivets
    matWood: '#8B6A45', matWoodDark: '#6A4E31', matBronze: '#B08D57', matBronzeDark: '#86693D', matIron: '#6E7276', matIronDark: '#4E5256',
    matSteel: '#C9D1D9', matSteelDark: '#98A3AE', woodDark: '#5A3E28',
    steelShieldBoard: '#4A3424', steelShieldPaint: '#2E4560',   // the darker painted board of Štít s ocelovou puklicí
  },
  /* ---------- item materials (data/weapons.csv, armor.csv `material`) ----------
     An item's model is built with its material's colours (items/models.js materialPart): a metal material recolours the
     model's metal parts (colour keys metal, mail → main; mailDark → dark), wood recolours its wooden parts (wood,
     woodLight → main; woodDark → dark). shine = specular strength on the world model and the icons (steel the strongest);
     metalness / roughness = the portrait's metal (hero/portraitGear.js). cloth and leather keep the model's own colours. */
  materials: {
    wood: { main: 'matWood', dark: 'matWoodDark', parts: 'wood' },
    bronze: { main: 'matBronze', dark: 'matBronzeDark', parts: 'metal', shine: .3, metalness: .9, roughness: .5 },
    iron: { main: 'matIron', dark: 'matIronDark', parts: 'metal', shine: .12, metalness: .7, roughness: .85 },
    steel: { main: 'matSteel', dark: 'matSteelDark', parts: 'metal', shine: .85, metalness: .95, roughness: .4 },
  },
  layout: {
    // a lake's reed bed (vectors.json lakes[].reeds marks where): a shallow shelf along the shore, sizes in world units
    lake: { reeds: { length: 13, reach: [3, 5], depth: [.15, .55], clumps: 1600, cattails: 55, lilyPads: 28,
                     height: [1, 2.5], dryShare: .3, sway: .09 } },
    // the roads themselves are vectors.json roads; their anchors: '<site>' (its centre), '<site>/gate-a' … 'gate-d', '<site>/market',
    // '<site>/court', 'crossing:<id>' (world/paths.js; every prefab resolves its own)
    pathHalfWidth: 1.1, pathMaxGrade: .24, pathGradeCost: 16, pathReuse: .55,
    // the ONLY sandstone: a rock town inside one upland forest (pillar sizes in world units)
    // towers have OVAL (noisy elliptical) footprints; shapes: taper (needles/cones), column, massive (merged ovals)
    rockTown: { towers: 18,   // vectors.json site "rocktown" places it (params.r: its radius)
                shapes: { taper: .4, column: .4, massive: .2 },
                radius: [.95, 1.55], aspect: [1.3, 2.2], outline: .055, taperTop: [.4, .7], capChance: .2, lobes: [2, 4],
                heightBins: [[3, 5, .22], [6, 10, .45], [10.5, 13.5, .16], [14, 18, .17]],   // [min, max, share]: stumps, many medium, some tall, a few dominant
                neighborDiff: 2.6, neighborRadius: 7, clusterChance: .55, layerThick: [1.0, 1.6],
                chasm: [.25, .5], groupGap: 1.9, lean: .05, leanChance: .3, fallenBlocks: 14, topPlants: .45, ledgePlants: .3 },
    bridge: { halfWidth: 1.25 },   // a bridge deck's half-width (src/sites/crossings/bridge.js)
    // a crossing laid where a road needs one (worldgen/roads.js): tried every step units along the river, tries times to each side; a ford's banks at most fordBank high;
    // detour: a way round the water this many times longer than the straight line gives way to one over a crossing, if that is as many times shorter
    roadCrossing: { step: 4, tries: 10, fordBank: 3, detour: 2.5 },
    // a stone bridge (crossing type "stoneBridge", src/sites/crossings/stoneBridge.js): the roadway's half-width (a cart passes), how far
    // each end reaches beyond the water, the roadway's height over the water in the middle, 2 arches up to twoArches wide water, then 3
    stoneBridge: { halfWidth: 1.7, reach: 5, clearance: 2.5, twoArches: 9, parapet: { width: .42, height: .85 }, crown: .5, rib: .34, springing: .1, pier: 1.3 },
    ford: { widen: 2.4, stones: [14, 20], zone: 3.5, submerged: 3, pebbles: 200, wadeSpeed: .6, bigStone: .45, bankWiden: 2.5 },   // zone = half-width along the flow
    // large grey rock faces: finer displaced patches on steep slopes, assembled from irregular Voronoi blocks and slabs
    rockFaces: { slope: [.5, .75], subdiv: 3, jitter: .35,
                 cells: [3.4, 1.2], warp: 2.4, protrude: [-.45, .6], tilt: .32, groove: .26, slabs: .5, ridged: .3,   // block sizes, domain warp, block offsets
                 ledges: .035, ledgeLen: [2.5, 7], ledgeStep: [1.0, 2.2],                                               // per rock cell: rare, short, tilted ledges
                 bulges: .02, bulgeR: [1.3, 2.8], bulgeAmp: [.5, 1.1], gullies: .012, cracks: .05 },
  },
  // The settlement prefabs (src/sites/, ARCHITECTURE-WORLD.md §9.2): the generator's constants. A site's own params (vectors.json
  // sites[].params) choose among them; the seed varies the rest. World units unless said otherwise.
  sites: {
    // the level pad under every building (worldgen/elevation.js flattenPads): its bank back to the ground at most bankSlope (35°),
    // at least minBank wide; on sloped sites two pads at different heights stay gapBase + their banks' run apart (sites/terrace.js
    // padGap), and the lanes are eased to rampGrade (≈ 11°) over rampHalf each side of their line, rampRounds times over
    pads: { bankSlope: .7, minBank: 2.2, rampGrade: .19, rampHalf: 1.4, rampRounds: 6, gapBase: 1 },
    // a gate by a river (sites/riverGates.js, DESIGN.md §8.0.10): ahead: water this near beyond a gate's own way out: it faces the water; its bridge: length at
    // most, turn (deg) it may turn from its road's direction, override: a crossing of the layer set this near says its type, stoneHalf and
    // timberHalf: the deck's half-width (a town's timber one: its passage's), stoneFrom: the stone one starts beyond the gate's cheeks;
    // past: its road starts this far beyond the deck; land: firm ground at its end (dry: over the water, side: to both sides, grade: at most, reach: searched this far)
    riverGate: { ahead: 6, length: 44, turn: 50, override: 16, stoneHalf: 1.7, timberHalf: 1.25, stoneFrom: .5, past: 1.2, land: { dry: .7, side: 1.6, grade: .36, reach: 26 } },
    // the work camps in the forest (sites/camp.js, sites/lumbercamp.js, sites/charcoal.js, DESIGN.md §8.0.9): a clearing without a wall. sizes: the clearing's radius r (seeded
    // within it) and how many of the optional things; maxR, grow: where they do not fit it grows by step up to maxR, tries layouts at
    // each size; things: their footprints (w along local x, d along z, or a radius r; [a, b]: seeded); fire: the fire's radius, the room kept
    // round it (level: on a slope, the level ground round it with the seats); lane: the half width kept free on the way in; gap: between two things; bank: from a level pad on a slope (slopePads: what gets a pad of its own there; padBank: the steepest ground between two pads, sets their distance); shore: how far the clearing keeps from water; back:
    // the side (deg, x → z) the shelter likes: away from the isometric camera; terrace: the ground evened out (as the villages'), blended
    // out over blend; forest: how far past its edge the trees start and are dense again; map: the things drawn on the map
    campSmoke: 6,   // puffs in each of a camp's columns of smoke
    lumbercamp: {
      sizes: { small: { r: [12, 13.5], stacks: 2, felled: 2, wood: 1, stumps: 7 }, medium: { r: [15, 16.5], stacks: 3, felled: 3, wood: 2, stumps: 11 } }, maxR: 18, grow: { step: 1.08, tries: 3 },
      things: { hut: { w: 3.8, d: 3 }, tent: { w: 2.8, d: 3.4 }, seat: { w: 1.6, d: .5 }, block: { r: .5 }, sawhorse: { w: 2.3, d: 1.1 }, stack: { w: [3.8, 5], d: 2 }, felled: { w: [6, 7.6], d: 2.6 }, wood: { w: 2, d: .9 }, cart: { w: 1.5, d: 3 }, stump: { r: [.28, .45] } },
      fire: { r: .8, room: 1.7, level: 1.8 }, lane: 1.1, gap: .75, bank: 1.9, shore: 6, back: -135, forest: [1.5, 8], chips: { block: 2.6, sawhorse: 2.2, felled: .9, stump: .8 },
      terrace: { blend: 7, maxTilt: .114, flatSlope: .114, maxGrade: .16, smoothR: 4 }, padBank: .55, slopePads: ['wood', 'sawhorse'], map: { hut: 'building', tent: 'tent', stack: 'wood', felled: 'wood', cart: 'wood' },
    },
    // kilns: how many (params.kilns), kilnGap: the way kept round each; soot: how far the black ground reaches from them
    charcoal: {
      sizes: { small: { r: [12, 13], kilns: [3, 4], wood: 2, stumps: 4 }, medium: { r: [14, 15.2], kilns: [4, 5], wood: 3, stumps: 6 } }, maxR: 16, grow: { step: 1.07, tries: 4 }, kilns: [3, 5], kilnGap: 1.1, soot: 3.4,
      things: { hut: { w: 3.6, d: 3 }, seat: { w: 1.6, d: .5 }, kiln: { r: [1.95, 2.35] }, sacks: { w: 2.2, d: 1.3 }, wood: { w: 2.6, d: 1.1 }, tools: { w: 1.7, d: .7 }, barrel: { r: .42 }, stump: { r: [.28, .42] } },
      fire: { r: .8, room: 1.5, level: 1.8 }, lane: 1.1, gap: .7, bank: 2.3, shore: 6, back: -135, forest: [1.5, 8],
      terrace: { blend: 7, maxTilt: .114, flatSlope: .114, maxGrade: .16, smoothR: 4 }, padBank: .55, slopePads: ['wood', 'sacks', 'tools'], map: { hut: 'building', kiln: 'kiln', wood: 'wood' },
    },
    // a settlement's look (params.style; sites/style.js, DESIGN.md §8.0.5): a preset's name, or { "base": name, …the fields to change }.
    // palette: CONFIG.colors keys its builders use instead (wood, woodLight, palisade, courtWood, daub, banner, bannerTrim, siteShield,
    // siteShieldRim …); roof: a key of roofs; palisade: its posts' height (× the prefab's) and shape (pointed | flat | square); house:
    // × the footprint (w along the ridge, d), × the walls' height, + the roofs' pitch (deg); shields: round shields on the gate
    // towers. 'default' is the look without a style: the palette's own colours, thatch
    styles: {
      default: {},
      highland: { palette: { wood: '#4E3A2A', woodLight: '#6A5038', palisade: ['#5C5046', '#4A4038', '#6E6254'], courtWood: ['#5A4434', '#4E3A2A', '#6A5038'],
                             banner: '#2E4A7A', bannerTrim: '#D8D2C0', siteShield: '#2E4A7A', siteShieldRim: '#D8D2C0' },
                  roof: 'shingle', palisade: { height: 1.25, post: 'pointed' }, house: { w: .92, d: .95, wall: 1.15, pitch: 6 }, shields: true },
      quarry: { palette: { wood: '#7E6E5C', woodLight: '#9C8B74', palisade: ['#8A7E70', '#766A5E', '#9A8E7E'], daub: '#D8D2C4',
                           banner: '#3D6B3A', bannerTrim: '#E3B341', siteShield: '#7A2420', siteShieldRim: '#E8E0CC' },
                roof: 'slab', palisade: { height: .85, post: 'flat' }, house: { w: 1.1, d: 1.08, wall: .9, pitch: -14 } },
    },
    // roof materials: their colours (in place of the palette's thatch, thatchTop toward the ridge, thatchUnder), the roof's thickness,
    // how ragged its eaves are (1: straw), the ridge's radius; thatch keeps the palette's own colours
    roofs: { thatch: { th: .38, rag: 1, ridge: .34 },
             shingle: { colors: { thatch: '#5E5248', thatchTop: '#4A4038', thatchUnder: '#3A3029' }, th: .16, rag: .12, ridge: .17 },
             slab: { colors: { thatch: '#8E9296', thatchTop: '#767A7E', thatchUnder: '#55595D' }, th: .24, rag: .3, ridge: .2 } },
    // params.buildingSet: which buildings a settlement has, by weight (a name here, or the weights themselves; 0 or missing: none). A
    // village draws each house's type from it (log, wattle, pit, long, workshop, granary, barn), a town its houses' types (log, wattle,
    // pit, long; workshop 0: no workshops). Without it: the prefab's houseMix and houseShare
    buildingSets: {
      farmstead: { log: 3, wattle: 2, pit: 3, barn: 2, granary: 1.2, long: .4, workshop: .3 },
      crafts: { log: 3, wattle: 3, long: .8, workshop: 3, pit: .5 },
      chieftain: { log: 3, long: 2.5, wattle: 1.5, granary: 1, workshop: .8 },
    },
    // params.landmarks: [{ kind, name, at: 'hilltop' | 'riverbank' | 'centre' | 'gate', gate: 'a' … }] (sites/slots.js): a slot the plan
    // reserves before the houses (w × d, gap round it), built by the kind's module in sites/landmarks/; at: the kind's default rule
    landmarks: { stoneTower: { w: 4.6, d: 4.6, h: 9, gap: 1.6, at: 'gate' } },
    village: {
      sizes: { small: { houses: [4, 7], ring: 0, reach: 15, fields: [1, 2] }, medium: { houses: [8, 13], ring: 22, reach: 20, fields: [2, 4] },
               large: { houses: [14, 20], ring: 30, reach: 24, fields: [4, 6] } },   // ring: the palisade's mean radius; reach: an open village's
      palisadeChance: { small: 0, medium: .5, large: 1 },
      // when the houses, the court or the well do not fit: the ring grows by step (a share of its radius) up to max[size]; only there
      // are houses left out, the lowest priority first (DESIGN.md §8.0)
      // medium: up to a large ring for a court with 3 gates by water; slope: × max on sloped ground (the pads need room between them)
      // and by a lake (the ring keeps off the shore's fade, terrace.shore)
      grow: { step: .04, max: { small: 1.3, medium: 1.6, large: 1.35 }, slope: 1.25 },
      priority: { long: 7, log: 6, wattle: 5, workshop: 4, barn: 3, pit: 2, granary: 1 },
      houseMix: { house: .74, longhouse: .1, workshop: .07, granary: .05, barn: .04 },   // params.houseMix overrides these weights
      houseShare: { log: .45, wattle: .3, pit: .25 },                                    // a 'house' is one of these
      types: { log: { w: [4.6, 5.2], d: [3.8, 4.2] }, wattle: { w: [4.2, 4.8], d: [3.4, 3.8] }, pit: { w: [3.6, 4.1], d: [3.6, 4.1] },
               long: { w: [6.6, 7.6], d: [4.0, 4.4] }, workshop: { w: [4.2, 4.6], d: [3.2, 3.4] }, granary: { w: [2.6, 2.6], d: [2.6, 2.6] }, barn: { w: [5.6, 6.4], d: [3.8, 4.2] } },
      smoke: .35,                 // share of the log, long and wattle houses with smoke seeping through the thatch
      green: 7,                   // the open green round the centre (the fire pit and the well stand there)
      houseGap: 1.4, waterGap: 4, gateLane: 3,   // between buildings; from the water; the lanes from the gates to the centre
      // the ground (sites/terrace.js): up to flatSlope (≈ 6.5°) one terrace tilted at most maxTilt; steeper, the natural slope smoothed
      // over smoothR and eased to at most maxGrade (≈ 10°: a lane straight up stays under 12°), a level pad per building
      terrace: { blend: 16, maxTilt: .02, flatSlope: .114, maxGrade: .18, smoothR: 6, shore: { river: 7, lake: 8 } },   // shore: where the terrace has faded into the natural bank, from the water (a lakeside ring, an open village by any water, keeps off that band)
      ring: { aspect: [1, 1.15], wobble: .05, crest: 1.0, ditchDepth: 1.25, towerHalf: 1.7, passageHalf: .9, causewayHalf: 1.25,
              innerReach: -3.9, outerReach: 5.4, postSpacing: .42, puddles: 6, steps: 4, stepRun: .4, minGateGap: 70, footing: 2.2,   // footing: the gate tower's, sunk into the rampart (its ditch side)
              bankGap: 4, shoreGap: 1.5 },   // the palisade's distance from a river's water (no ditch there) and from a lake's (no wall there)
      // princely court (params.court): long house (len × wid), porch on the front long side, fenced courtyard in front of it;
      // r = its distance from the centre as a share of the ring's radius; granary and shed: angle offset (deg) and share
      court: { r: .5, len: 21, wid: 7.5, porch: 2.4, porchLen: .7, yardDepth: 4.1, yardHalf: 7, yardGate: 1.3, raise: .35,
               granary: { da: -60, r: .48 }, shed: { da: 65, r: .52 } },
      well: { r: 5 }, logStacks: 2, gardens: [1, 2], garden: { w: 6, d: 4 },
      dummies: { count: 3, da: -41, r: 12, spread: 3.6 },   // params.dummies: outside, beside gate A (deg from its axis, units beyond the ring)
      hitching: { da: -28, r: .76, w: 6, d: 3 },            // params.hitching: inside, beside gate A (deg, share of the ring's radius)
      fields: { length: [14, 24], width: [4, 6], gap: 1.2, from: 7, to: 30, maxSlope: .16, furrow: 1.1, crops: ['tilled', 'green', 'ripe'] },
      jetty: { count: [1, 3], length: [6, 10], width: 1.6, deck: .45 },   // style 'lake': jetties into the lake
      // params.riverMode "bothBanks" (sites/villageBanks.js, DESIGN.md §8.0.11): the river through the middle, joined by a ford. reach: how far the
      // river may be from the site; margin: no stamp takes the ground lower than this over the water (but the way down to the ford: foot, its
      // height at the water's edge); grade: that way's, approach: half its width, side: the slope of its cutting, maxCut: its greatest length;
      // hub: the least distance of a bank's hub from the water, behind: the room behind the hubs; court: the ring's radius with one ×; from the water: house, gate, field, sideLane (a lane along the
      // river), lane (any), shore: where the terrace begins and is full; roadside: a field from a road's way; minGap: deg between two ways out;
      // corner.stakes: how far the palisade runs into the water; ditch: from the water, where it begins and is full
      bothBanks: { reach: 45, margin: .5, foot: .02, grade: .172, approach: 2.4, side: .42, maxCut: 24, hub: 9, behind: 11, court: 1.2, house: 6.5, gate: 9, field: 7, sideLane: 9, lane: 5, shore: [3, 8.5], roadside: 3.5, minGap: 45,
        laneHalf: { main: 1.3, side: .95 }, corner: { at: 0, stakes: 1.6 }, ditch: [6, 11], terrace: { maxGrade: .05 } },
    },
    town: {
      sizes: { medium: { ring: 34, stalls: 3, market: 7 }, large: { ring: 46, stalls: 4, market: 8.5 } },   // ring: the mean radius
      aspect: [1.25, 1.75], wobble: .055, minGateGap: 60,
      density: { houses: 410, workshops: 1650, pits: 1250, woodpiles: 820, gardens: 1650 },   // one per so many square units inside the ring
      // the counts come from the ring's own area; when the houses, workshops or the court do not fit, the ring grows as a village's
      grow: { step: .04, max: { medium: 1.45, large: 1.3 }, slope: 1.15 },
      priority: { long: 6, log: 5, workshop: 4, wattle: 3, pit: 2 },
      houseShare: { log: .45, wattle: .3, pit: .25 }, longShare: .17, smoke: .1,
      types: { log: { w: [4.8, 5.2], d: [3.8, 4.2] }, wattle: { w: [4.4, 4.6], d: [3.6, 3.6] }, pit: { w: [3.6, 4], d: [3.6, 4] }, long: { w: [7, 7.5], d: [4.2, 4.4] } },
      street: 3.2, houseGap: 1.6, waterGap: 4,
      terrace: { maxTilt: .01, flatSlope: .114, maxGrade: .18, smoothR: 6, shore: { river: 8, lake: 12 } },   // as the village's; a wet moat only on the terrace
      flank: { slope: [17, 27], gentle: { width: 34, spread: 26 } },   // the terrace's edge down to the natural ground: wider round the gates
      dome: { h: .8, flat: 11, R: 18 },                                 // a gentle rise under the princely court
      ring: { crest: 1.8, rampart: [-6, -1.2],                          // rampart: rises from s = -6 to its crest (−1.2 … 1.0), 1.8 above the town
              moat: { inner: [1, 2.6], outer: [6.8, 8.8], depth: 2.9, dryDepth: 1.6, water: 1.1, silt: { share: .3, depth: 1.45, scale: 2.2 },
                      // a moat joined to a river or lake (sites/moat.js): its banks (inner, outer: as above, a little gentler, for the deeper cut),
                      // depth, siltDepth: its bed under the water; deep: a river bed this deep ends the moat's own; berm: the ground kept
                      // for a corner tower beside a mouth; siltFree: no silt this near a mouth; causeway: none before a gate that faces the
                      // water; the channel out of an end by a lake: turn (its bend), search (how far the water may be), into (how far it
                      // runs into it), half (its bed's half-width, its banks'), flare (wider at the mouth); gap: a strip of land
                      // narrower than this between the moat and the water is cut through; blend: the levels meet over this distance from the water
                      join: { inner: [1, 3], outer: [6.1, 8.9], depth: 1.8, siltDepth: .4, deep: 1, berm: 1.7, siltFree: [9, 20], causeway: [3.2, 5.2],
                              turn: 6, search: 30, into: 4, half: [1.9, 4.7], flare: .9, gap: 3, blend: 14 } },
              lip: 11,                                                  // flat counterscarp beyond the moat
              towerHalf: 2.6, passageHalf: 1.8, passH: 3.3, wallH: 4.4, bankGap: 4, shoreGap: 1.5, footing: 2.4,
              bridge: { from: .8, to: 9.8, rise: .25 },                 // over the moat: from the tower's outer face to the counterscarp
              posts: { spacing: .5, height: 1.3, girth: 1.15, steep: 1.8 },   // steep: where the ring turns in more sharply than this (its way per unit of turn), the posts keep their spacing along it
              walkway: { y: 2.35, width: 1.05, inset: .75, postStep: 2.2, railH: .85, stairs: 6 } },
      // princely court (params.court): court-local granary / stable (x along the long house, z toward its front), the enclosure
      court: { r: .62, len: 19, wid: 7, porch: 2.2, porchLen: .7, yardDepth: 3.6, yardHalf: 6.5, yardGate: 1.3, raise: .3,
               granary: [6.5, -5.8], stable: [-11.8, 3.9],
               fence: { cz: 1.2, rx: 15.5, rz: 10.5, gateHalf: 1.6, posts: { spacing: .5, height: .8, girth: .9 } } },
      // params.wall "stone" (sites/stoneWall.js, sites/build/stoneWall.js): an earth-and-timber rampart behind a dry-stone front wall, a log
      // breastwork and a wall-walk on it, gates cut through the rampart under a timber tower. ring: what replaces the ring's values above
      // (crest: the rampart's height; front: where its earth falls to the berm behind the stone face; cut: lat over which the rampart
      // rises beside a gate's passage). Distances s from the ring's line (+ outward), heights from the crest
      stone: {
        ring: { crest: 3, rampart: [-6, -1.6], front: [-.4, .8], cut: [2.9, 3.7], passH: 3 },
        face: { foot: 1.25, top: .74, bury: .4, rise: .22, minHeight: 1.9, smooth: 3 },   // the stone face: s at its foot and its top (the batter), how deep its foot is buried, its top above the crest, its least height, the crest's line smoothed over ± this
        courses: { height: .33, length: [.55, 1.5], depth: [.02, .13], moss: .1 },       // the dry stones: a course's height, their lengths, how far they stand out, the share with moss
        coping: { depth: .95, height: .15 }, ties: { step: 2.6, out: .16 },               // the flat stones on top; the ends of the rampart's cross timbers in the face
        parapet: { s: .3, height: 1.2, logs: 5, step: 2.1 },                               // the breastwork of horizontal logs between posts
        walk: { from: .12, to: -1.5, stairs: 6, run: 4.4 },                                // the wall-walk's planks, the log steps up the rampart's inner side
        gate: { inner: 2.02, outer: 3.95, from: -4.6, to: 1.25, height: 3.16, storey: 1.55 },   // the passage's stone cheeks: lat inner … outer, s from … to; the tower's log storey over them
        riverEnd: .9, tower: { stone: 2.5, storey: 1.25 },                                 // the face goes this near the water beyond a corner tower (stakes from there); a corner tower's stone base and log storey
      },
      cart: { at: 3.5, side: 4.2 },   // outside the last gate, beside its road
      // params.riverMode "bothBanks" (sites/bothBanks.js): the river runs through the middle, a stone bridge at the centre joins the
      // halves. reach: how far the bridge may lie from the site's point; ring: × the size's radius; corner: the towers where the wall meets the river (at: from the water, half: half their
      // side, stakes: how far the last posts wade in); ditch: the moat fades out between these distances from the water; gate: the
      // least distance of a gate from the water; court, house: of the court and of a building; flatSlope: a half steeper than this keeps
      // its natural slope; square: the open place at the bridge's other end; aspect: the ring's (rounder: both halves deep enough)
      bothBanks: { reach: 45, ring: 1.24, aspect: [1, 1.18], corner: { at: 4.9, half: 1.35, wallH: 3.6, footing: 1.6, stakes: 1.8 }, ditch: [11, 17], gate: 17, court: 7, house: 5, market: 7,
                   flatSlope: .07, square: 4.2 },
      // params.urbanCore (sites/streets.js, sites/rows.js): a street network with rows of houses along it
      urban: {
        ring: 1.1,                                             // × the size's radius (a town on both banks has its own, bothBanks.ring)
        // half-widths of the streets (× 1 ± vary along them), how far they bow and wander, where side streets leave and end
        street: { main: 2.1, gate: 1.75, side: 1.4, court: 1.5, vary: .2, bow: .34, wander: 1.7,
                  every: [16, 26], length: [18, 56], minLength: 13, apart: 17, turn: .045, reach: .88, depth: 2, fill: { from: 11.5, count: 12 }, squares: 2, squareR: [3.2, 4.2] },
        market: { padGap: 1.5, scale: 1.2, sides: [5, 6], vary: [1.05, 1.3] },          // the square's corners and how far out they lie (× its radius)
        core: [.6, .93],                                      // the rows' density: full up to this share of the ring's radius, loose from the second
        wall: 1.6,                                             // from the rampart's foot to a building
        gap: [.02, .22], passage: { chance: .12, w: [1.1, 1.6] }, looseGap: [.6, 3],   // between neighbours in the core; a passage to the yards; at the edge
        closer: { gap: [.3, 3.4], chance: .85 },               // a plank fence with a wicket closes a gap between two fronts of a row
        setback: { core: [.12, .4], edge: [.4, 1.6] }, recede: 3.6,   // the fronts from the street's edge; how far a house may stand back round a square
        // the two-storey town houses: w: the front along the street, d: the depth, ground and upper: the storeys' heights
        town: [{ v: 'narrow', w: [3.7, 4.3], d: [5.8, 7], ground: [2.15, 2.35], upper: [1.75, 1.95], pitch: [54, 60], gable: .95, share: .36 },
               { v: 'middle', w: [4.6, 5.4], d: [5.6, 6.8], ground: [2.2, 2.45], upper: [1.85, 2.1], pitch: [50, 57], gable: .6, share: .4 },
               { v: 'broad', w: [6.0, 7.2], d: [5.2, 6], ground: [2.3, 2.5], upper: [1.9, 2.2], pitch: [47, 53], gable: .08, share: .24 }],
        workshops: .3,                                         // the chance of a workshop among the loose rows, until the town has its share
        overhang: [.22, .4], shingle: .45, logGround: .6, smoke: .1,   // the upper floor's overhang at the front; the shares of shingled roofs, of log ground floors
        behind: { yard: .8, shed: .34, garden: .3, woodpile: .2, pit: .08, d: [2.6, 4.4] },   // what stands in the yards behind (weights; the rest: bare yard)
        edge: { houses: 300, workshops: 1150, gardens: 700, pits: 1700, woodpiles: 1300, from: .4 },   // the loose edge (outside this share of the radius): one per so many square units of the ring
        minHouses: { medium: 24, large: 42 },                  // fewer: the ring grows
        foot: 1.9, bury: 1.6,                                  // on a slope: how deep a row house's stone footing may reach, how far its back may sit in the ground
      },
    },
  },
  clouds: { clearance: 18, minY: 30, lookAhead: 12, rise: .6, opacity: .7, wind: [1, .35], speed: [.8, 1.5], top: '#E8EEF4', under: '#C9D3DD', shadow: .13, shadowRadius: 1.1 },
  counts: { birds: 10, clouds: 12 },
  // placement densities (worldgen/placement.js): per unit of qualifying weight (≈ per square unit where it fits fully), per
  // rock cell, per river point or per shore sample; every pass draws per 64-unit chunk from its own derived stream
  worldgen: {
    areaOutcrops: .014, areaBoulders: .018,            // on grey-rock ground (ground.png class 5)
    cliffOutcrops: .008, topOutcrops: .0011,           // at cliffs (slope ≥ .8); on high tops (upland ≥ .95), each with 2 boulders
    meadowGroups: .00046, riverRocks: .08, looseBoulders: .00086,   // groups of 3–5 boulders in open meadows; per river point; anywhere dry
    faceOutcrops: .0112, faceScree: .104, facePlants: .0645,        // per rock-face cell
    trees: .196, bushes: .148, grass: .30, flowers: .133,            // trees by the forest layer (deciduous, conifer, pine, birch)
    coniferLow: .3, coniferUp: .75,                    // conifer share where the forest layer is empty: lowland → upland
    bankTufts: .038, bankPebbles: .046 },              // per shore sample 0.5–3 units from the water
  hero: { turnSpeed: 12, repathInterval: 0.2, clearance: 0.32,
          uphillSlow: .9, downhillFast: .55, minSpeedFactor: .6, maxSpeedFactor: 1.25 },
  // the hero's look (colour keys); health, regeneration, starting equipment, money and pack: data/config.json `player`
  player: { look: { tunic: 'tunic', pants: 'pants', skin: 'skin', hair: 'hair', head: 'bare', silhouette: 'silhouette' } },
  // the hero's sex, name and looks, chosen in the character creation dialog (ui/creation.js) and saved in gameState.player.
  // Gameplay stats are identical for both sexes. hairStyles: [id, Czech label]; male beard on / off; hair colours (hex).
  character: {
    sexes: {
      male:   { label: 'Muž',  name: 'Radim',   hairStyles: [['short', 'Krátké'], ['tied', 'Dlouhé, stažené dozadu']], beard: true },
      female: { label: 'Žena', name: 'Dobrava', hairStyles: [['braid', 'Dlouhý cop'], ['braids', 'Dva copy'], ['covered', 'Lněný šátek']], beard: false },
    },
    hairColors: [['#6A4428', 'Hnědé'], ['#2E2119', 'Tmavé'], ['#8E5A2E', 'Kaštanové'], ['#C8A266', 'Plavé']],
    nameMax: 20,
  },
  // high-detail hero portrait (character window and creation dialog only; hero/portrait.js, ui/portraitView.js)
  portrait: { pixelRatio: 2.5, maxPixels: 1.6e6, fov: 22, yaw: -.62, spin: .45, zoomSpeed: .0015, shadowSize: 1024,
              full: { y: .9, dist: 6.1 }, upper: { y: 1.42, dist: 2.6 },   // camera target height and distance: full body … upper body
              // the guard (chest frame: x = the body's left, y up, z forward): right upper arm / forearm rotations, the weapon's
              // direction from the fist; the shield arm, solved by IK (hero/portrait.js shieldArmIK): `grip` = where the left fist
              // (the shield's handgrip) goes, from the left shoulder (scaled by the arm length), `face` = the shield's facing,
              // `pole` = where the elbow points, `wrist` = how far the hand follows the forearm (0) or the shield's facing (1),
              // `breathe` = the shoulder's breathing swing (rad); chosen so the right arm and the weapon keep ≥ debug.minShieldGap
              // from the shield (K in debug mode checks it)
              // carry = a two-handed weapon rested on the right shoulder (the arm rotations and the weapon's head direction from the
              // fist: up, back and a little out, over the shoulder); a second dagger in the left hand takes the right arm's guard mirrored
              guard: { armR: [-.22, 0, -.32], foreR: [-1.3, 0, .12], weaponDir: [-.46, 1, .3],
                       carry: { armR: [-.55, 0, -.1], foreR: [-2.35, 0, .35], dir: [-.35, .6, -.72] },
                       shieldArm: { grip: [.165, -.3, .48], face: [0, .06, 1], pole: [.8, -1, -.1], wrist: .5, breathe: .008 } },
              // the round shield (hero/portraitGear.js; shield frame: y = out of the face, x = along the handgrip): board radius,
              // face profile [radius, height], board thickness, the central hole, the iron boss (base height, outer / inner radius)
              // and the wooden handgrip across the hole on the back (axis height, radius, half length)
              shield: { radius: .38, profile: [[.06, .028], [.16, .022], [.27, .012], [.36, .003], [.38, 0]], thick: .012, hole: .06,
                        bossY: .026, bossR: .068, bossIn: .064, gripY: .004, gripR: .011, gripHalf: .125 },
              colors: { tunic: '#A8442E', trousers: '#5A4A3A', linen: '#E9E0CB', wraps: '#CDB88E', gambeson: '#CDBB8C', boots: '#3E2C1E', belt: '#4A3020',
                        leather: '#7A5233', leatherDark: '#553823', strap: '#4A3020', metal: '#C9CED4', iron: '#8E959C', brass: '#B8924A', mail: '#A9B0B8',
                        wood: '#8A6440', woodDark: '#5A3E28', skin: '#E8B58E', lips: '#B9706A', eyeWhite: '#E2D8C8', iris: '#5F7480', hair: '#6A4428' },
              light: { key: ['#FFD9B0', 3.1], fill: ['#B8CCF0', .9], rim: ['#FFF1DC', 2.6], ambient: .35, env: .45, exposure: 1.05 } },

  /* ---------- combat (swing timer, Ultima Online style) ----------
     A weapon's timer recharges over `swingTime` seconds, also while moving, but with a target only while it is within
     `rechargeRange` × reach (farther away it pauses, never resets). The wind-up is the recharge: the weapon rises with it.
     A full timer is a HELD swing that stays ready at any distance; the moment the target is within `reach` (units from the
     attacker's centre to the target's edge) the strike happens at once: the hit is decided at its start, then the strike
     animation plays. Only a swing that happened resets the timer. Weapons are items: their stats live in data/weapons.csv.
     The rules (hit chance, skill damage bonus, hit locations, armour, recharge range, stance time, fists, knockback time,
     separation …) live in data/config.json `combat`; here only the animation and the effects. */
  combat: {
    strikeTime: .17, followTime: .3,           // strike animation after the instant hit decision, then the arm settles back (s)
    blockTime: .38,                            // shield-raise animation after a block (s)
    raiseSharpness: 9,                         // how fast the visible wind-up follows the charge (shown only within rechargeRange)
    maxTwist: 1.5, twistSharpness: 10,         // upper body turns up to ±1.5 rad toward the target
    flashTime: .18,                                         // hit-flash time (s)
    quickEquipKeys: ['dagger', 'sword', 'axe', 'mace'],     // keys 1 / 2 / 3 / 4 equip the first weapon of that class from the pack
    fx: { targetColor: '#E8533A', whooshColor: '#FFFFFF', thunkColor: '#E8C898', throughColor: '#FF8A3A', parryColor: '#EEF2F6',   // block rings: shield, broken through, parried
          throughShake: .22,                                // extra camera trauma when a blow breaks through a block
          ringOpacity: .85, numberTime: .9, numberRise: 1.1, missTrail: .3,
          shakeDecay: 1.6, shakeOffset: .45, shakeStrength: 1 },   // shake = trauma², decays per second; strength 0 turns it off
  },
  /* ---------- character animation (hero/clips.js, hero/animator.js) ----------
     Gait: stride = distance per full cycle (two steps), beta = share of the cycle a foot is on the ground, forward = shift of
     the stance range ahead of the hips, footX = feet apart, lift = swing-foot lift, heelLift = heel rise at toe-off, hipY /
     bob = pelvis height and bounce, sway / yaw / roll = pelvis side shift, turn and tilt, lean = upper body forward,
     armSwing / armBias = arm swing and its centre, elbow / elbowFwd = elbow bend and the extra bend on the forward swing,
     weapon = the weapon's pitch held by the wrist through the swing.
     The playback follows the speed (phase += distance / stride), so the planted foot does not slide. */
  animation: {
    gait: {
      walk: { stride: 1.15, beta: .6, forward: -.045, footX: .11, lift: .1, heelLift: .07, hipY: .855, bob: .02, sway: .026, yaw: .09, roll: .035, lean: .05,
              armSwing: .32, armBias: -.04, elbow: .22, elbowFwd: .3, weapon: -1.0, run: false },
      run: { stride: 2.6, beta: .3, forward: -.02, footX: .085, lift: .26, heelLift: .1, hipY: .77, bob: .04, sway: .016, yaw: .13, roll: .03, lean: .2,
             armSwing: .55, armBias: -.22, elbow: 1.25, elbowFwd: .35, weapon: -1.55, run: true },
    },
    moveBlend: [.08, .6], runBlend: [2.9, 4.3],   // speeds: standing → walking, walking → running
    fade: .07, fastFade: .025,                    // cross-fade time constants (s): ≈ 0.2 s to settle; strike and death snap in faster
    twist: { windup: .4, strike: .35, aimSpine: .5 },   // chest twist of the wind-up / chop (rad); share of the aim turn in the spine
    hitStop: { hit: .045, heavy: .05, block: .035 },    // animation-only hold on impact: hit + heavy × weapon shake, block (s)
    // heavy weapons (data/weapons.csv holdLimit, recovery): the strain of a held swing (the arm trembles over the last
    // `from` share of the holdLimit, up to `shake` rad, the chest arches back by `lean`), the lowering at the limit (the raise
    // follows at `sharpness` for `time` s and dips by `depth` of itself, the chest bows by `bow`), the follow-through of the recovery (the upper body
    // follows the chop forward by up to `lean` rad for a recovery of `full` s or more; the strike's settle is slowed to last it)
    strain: { from: .45, shake: .055, freq: 41, lean: .07 },
    lower: { time: .7, sharpness: 5, depth: .6, bow: .2 },
    recovery: { lean: .3, full: .6 },
    // two-handed weapons (hero/animator.js): both arms by IK onto the grip, the left fist gripGap m toward the pommel; the
    // chest's wind-up / chop twist × twist (a wider wind-up, a heavier chop); the grip's keys are TWO_HAND in hero/clips.js
    twoHand: { gripGap: .1, twist: 1.6, carryRate: 12 },   // carryRate: how fast (1/s) the shoulder rest blends into the fight keys and back
    ik: { maxStep: .35, iterations: 24 },          // foot IK: the largest ground height difference a foot follows, CCD iterations
  },
  /* ---------- riding animals (src/mount/; the table data/mounts.csv, the rules data/config.json `mount`) ----------
     Gaits (mount/clips.js) at scale 1 (they scale with the animal): stride = distance per full cycle, duty = share of the cycle
     a hoof is on the ground, order = each leg's touch-down phase (walk: a lateral 4-beat; run: a transverse gallop, right lead),
     reachF / reachH = the stance range shifted ahead of the shoulder / hip, tilt = how far the lower leg follows the stance,
     sink = the fetlock's give under load, liftF / liftH = knee / hock lift in the swing, foldF / foldH = the cannon folding back,
     fetFold = the hoof folding under, scap = the shoulder blade's swing, bob / pitch = body bounce (units) and see-saw (rad),
     nod = head nod, neck = neck lowered, tail = tail raised, flex = the back's flexing. The playback follows the speed
     (phase += distance / (stride × scale)), so the planted hooves do not slide. moveBlend / runBlend: speeds (units/s at scale
     1) standing → walking and walking → galloping; fade = cross-fade time constant (s); graze: every `every` s of standing
     (± jitter) the idle animal grazes for `time` s; slopePitch = how far the body pitches with the ground (share of the slope).
     rider (hero/animator.js): the hero's seat above the saddle (the hips bone), how far the knees point out and forward, the
     lean back at a gallop, the bounce following the animal's spine. */
  mountAnim: {
    walk: { stride: 1.5, duty: .62, order: { hl: 0, fl: .25, hr: .5, fr: .75 }, reachF: .03, reachH: -.02, tilt: 1, sink: .1,
            liftF: .1, liftH: .08, foldF: .8, foldH: .45, fetFold: 1.1, scap: .36, bob: .025, pitch: .012, nod: .08, neck: .1, tail: .05 },
    run: { stride: 3.0, duty: .34, order: { hl: 0, hr: .11, fl: .32, fr: .42 }, reachF: .05, reachH: 0, tilt: 1.1, sink: .18,
           liftF: .2, liftH: .14, foldF: 1.5, foldH: .9, fetFold: 1.4, scap: .42, bob: .06, pitch: .06, nod: .14, neck: .28, tail: .35, flex: .05 },
    moveBlend: [.08, .5], runBlend: [2.2, 4.2], fade: .12, graze: { every: 14, jitter: 6, time: 6 }, slopePitch: .8,
    rider: { seat: .09, knee: [.55, .55], lean: .12, bounce: 1 },
  },
  // looks of the riding animals by the `model` column of data/mounts.csv: coat, light belly / muzzle, darker lower legs
  // (points), mane and tail, hooves, ear length, the mane's style (flowing | upright), the tail (long | tuft), the build
  // (girth = barrel width, neck = neck thickness, head = head size) and the tack (pad | saddle | war) with its colours
  mountLooks: {
    donkey: { coat: '#8C8274', belly: '#D9D0C1', muzzle: '#D9D0C1', mane: '#4A4038', stripe: '#5A5046', earTip: '#3A322C', hoof: '#3A322C', eye: '#1E1814',
              ears: .3, maneStyle: 'upright', tail: 'tuft', girth: 1, neck: .92, head: 1.12,
              tack: 'pad', pad: '#7A6A4A', padTop: '#A8443A', strap: '#B59A6A', metal: '#8E959C' },
    gelding: { coat: '#8A5634', points: '#3A2A20', muzzle: '#6E4630', mane: '#2E2119', hoof: '#2E2824', eye: '#1E1814', forelock: true,
               ears: .16, maneStyle: 'flowing', tail: 'long', girth: 1, neck: 1, head: 1,
               tack: 'saddle', pad: '#5E6A48', saddle: '#6A4426', strap: '#4A3020', metal: '#8E959C' },
    warhorse: { coat: '#3A2820', points: '#1C1612', muzzle: '#4A3428', mane: '#16120F', hoof: '#26221F', eye: '#120E0C', forelock: true, feather: '#1C1612',
                ears: .16, maneStyle: 'flowing', tail: 'long', girth: 1.1, neck: 1.14, head: 1.05,
                tack: 'war', saddle: '#4E3020', strap: '#3A2618', metal: '#C9B27A', cloth: '#8A3A2E', clothDark: '#6A2A22', trim: '#C9A24A', trimDark: '#2E2620' },
  },
  // the hitching post (a village's params.hitching; sites/build/hitching.js; its place: CONFIG.sites.village.hitching): the rail's length and
  // height, the posts, the slots for the tied animals (along the rail, units from its centre; how far out from it they
  // stand), the hay pile and the water trough beside it, the rope's sag; colours: CONFIG.colors (wood, woodLight, straw)
  hitching: { facing: 0, length: 5.2, height: 1.05, posts: 3, slots: [-1.7, 0, 1.7], stand: 1.3,
              hay: [-3.5, -.1], trough: [3.3, .15], ropeSag: .35, rope: '#B59A6A', hayColor: '#D9BE6A', hayDark: '#B89A4E', water: '#6FC7C0' },
  // riding (entities/Mount.js, mount/riding.js): the rider's body radius on a mount (× its scale; enemies keep off it), how long
  // mounting and dismounting take (s), how far beside the animal the rider lands, the hop of the mount-up arc, the prompt's height
  // above the ground (× scale), how hard an animal pushes a hero on foot out of its body, and a riderless walk's turn speed
  // fire pits (sites/build/firePits.js): the debug check calls a pit occluded when more than this share of its rays to the camera is blocked
  firePit: { occludedShare: .25 },
  // name labels over enemies, animals and NPCs (ui/nameLabels.js): neutral and hostile ones shown showTime s after coming onto
  // the screen, then a fadeTime fade (friendly NPCs always); fontSize px at 1080 rows (scaled with the window height between
  // scaleMin and scaleMax). The anchor of the health bar and the label (ui/labelAnchor.js): the head bone + lift (units, by model
  // type or species), smoothed per frame by smooth, fallbackTop without a head bone; the label sits barGap px above the bar
  nameLabels: { showTime: 5, fadeTime: .5, fontSize: 15, scaleMin: .7, scaleMax: 2, barGap: 7, smooth: .25, fallbackTop: 2.2,
                lift: { human: .55, quad: .4, spider: .35, centipede: .45, stag: .75, moose: .75 },
                colors: { neutral: '#CFCFCF', friendly: '#6FA8FF', hostile: '#FF5A4F' } },
  riding: { radius: .75, mountTime: .55, dismountTime: .45, side: 1.05, hop: .35, promptHeight: 2.1, push: 6, turnSpeed: 5 },
  // enemy looks (colour keys from `colors`), named by the `look` column of data/enemies.csv; every other enemy value
  // (health, gear, skills, speeds, ranges, respawn, loot) lives in data/enemies.csv and data/config.json `enemy`
  enemyLooks: {
    bandit: { tunic: 'banditTunic', pants: 'banditPants', skin: 'skin', hair: 'banditHair', head: 'hood', hood: 'banditHood', silhouette: 'enemySilhouette' },
  },
  // Wild and farm animals (animals/), named by the `look` column of data/enemies.csv (their stats, attacks and AI live there):
  //   body: 'quad' (the riding animals' skeleton, mount/rig.js, with other proportions) | 'spider' (8 legs, animals/spider.js) |
  //     'centipede' (13 segments with a pair of legs each, animals/centipede.js; its colours: chitin (the back plates, with
  //     chitinShine specular), sheen (their bluish ridges, sheenShine), belly, glow (the joints between the plates), leg, legDark, legTip
  //     (the hooked tips), mandible, eye, eyeGlint)
  //   build: the proportions of the quadruped skeleton (mount/rig.js: the horse's joints × wide, len, leg (below the belly
  //     line), body (above it), neck (its length), head (its size)); scale: the model's size at enemies.csv size 1 (a horse
  //     of scale 1 is 1.55 at the withers); radius: the body radius at size 1 (collisions, reach); carry: [neck, head] tilt
  //     (rad, + = lower) added to every pose; attack: the attack clip (butt | swipe | rear | thrust | charge | lunge | maul);
  //     gait: walk / run values over CONFIG.mountAnim's (the strides scale with the leg length)
  //   shape: girth (barrel width), depth (barrel height), neckW (neck thickness), limb (leg thickness), hump (withers hump
  //     height), sag (belly), head: { skull, snout, tip: [width, height] of the head's rings at the poll, the snout and the
  //     muzzle tip, len / drop: the muzzle's distance and fall from the head bone (× the horse's) }
  //   colours (hex): coat, belly, points (lower legs), face, muzzle, nose, hoof, eye, and the features: ears { len, w, set:
  //     'up' | 'side' | 'round' }, tail ('stub' | 'tuft' | 'bushy' | 'thin' | 'flag'), feet ('hoof' | 'cloven' | 'paw'),
  //     horns ('goat' | 'cow'), antlers ('stag' | 'moose'), tusks, snoutDisc, beard, wool, patches (piebald spots), rump
  //     (a white rump patch), saddle (a darker back), crest (bristles / a neck mane; crestTop: false = only the throat mane),
  //     dewlap, udder
  //   silhouette: the x-ray silhouette colour key (CONFIG.colors)
  animalLooks: {
    sheep: { body: 'quad', scale: .55, radius: .38, carry: [.37, -.19], attack: 'butt', silhouette: 'animalSilhouette',
      build: { wide: 1.3, len: 1.0, leg: .74, body: 1.0, neck: .68, head: .85 },
      shape: { girth: 1.55, depth: 1.3, neckW: 1.5, limb: .95, head: { skull: [.13, .14], snout: [.08, .1], tip: [.065, .07], len: .8, drop: 1.1 } },
      coat: '#EDE5D0', belly: '#E2D8C0', wool: '#F2EBD9', woolDark: '#D9CFB8', points: '#2E2824', face: '#2E2824', muzzle: '#3A322C', nose: '#1A1614', hoof: '#1E1A18', eye: '#0E0C0A',
      ears: { len: .13, w: .05, set: 'side' }, tail: 'stub', feet: 'cloven' },
    goat: { body: 'quad', scale: .55, radius: .36, carry: [.19, -.07], attack: 'butt', silhouette: 'animalSilhouette',
      build: { wide: 1.1, len: .98, leg: .76, body: .95, neck: .66, head: .8 },
      shape: { girth: 1.1, depth: 1.1, neckW: 1.05, limb: .95, head: { skull: [.12, .13], snout: [.075, .09], tip: [.06, .06], len: .75, drop: 1.05 } },
      coat: '#F0EBE0', patchColor: '#6E4A30', belly: '#F0EBE0', points: '#E6E0D2', face: '#F0EBE0', muzzle: '#D9CFC0', nose: '#3A2E28', hoof: '#3A322C', eye: '#2A1E10',
      horns: 'goat', hornColor: '#8C7A62', beard: '#E6E0D2', patches: [[-.6, .9, .22], [-.2, 1.5, .26], [.3, .6, .2], [.1, 2.4, .24], [-.45, 2.9, .18], [.45, 1.9, .16]],
      ears: { len: .16, w: .05, set: 'side' }, tail: 'flag', feet: 'cloven' },
    cow: { body: 'quad', scale: .9, radius: .6, carry: [.63, -.28], attack: 'swipe', silhouette: 'animalSilhouette',
      build: { wide: 1.35, len: 1.22, leg: .8, body: 1.1, neck: .55, head: .85 },
      shape: { girth: 1.35, depth: 1.18, neckW: 1.45, limb: 1.25, sag: .06, head: { skull: [.13, .14], snout: [.1, .1], tip: [.1, .08], len: .85, drop: 1 } },
      coat: '#8A5232', patchColor: '#F2ECE0', belly: '#E8DECC', points: '#7A4A2E', face: '#F2ECE0', muzzle: '#E3B5A0', nose: '#C98A7A', hoof: '#2A2420', eye: '#120E0C',
      horns: 'cow', hornColor: '#E6DCC4', hornTip: '#3A3028', udder: '#E3A898', patches: [[-.5, 1.1, .2], [0, .35, .22], [.42, 1.45, .17], [-.2, 2.3, .2], [.25, 2.85, .15], [-.68, 2.6, .13]],
      ears: { len: .16, w: .07, set: 'side' }, tail: 'tuft', tuft: '#3A2418', feet: 'cloven' },
    doe: { body: 'quad', scale: .55, radius: .36, carry: [0, .14], attack: 'rear', silhouette: 'animalSilhouette',
      build: { wide: .95, len: .95, leg: 1.06, body: .85, neck: .85, head: .72 },
      shape: { girth: .92, depth: .95, neckW: .82, limb: .7, head: { skull: [.11, .12], snout: [.07, .08], tip: [.05, .055], len: .95, drop: 1 } },
      coat: '#A8754A', belly: '#D8C2A0', points: '#8E6240', face: '#9A6A42', muzzle: '#2A221E', nose: '#1A1412', hoof: '#26201C', eye: '#0E0A08', rump: '#F2EBDD',
      ears: { len: .2, w: .065, set: 'up' }, tail: 'stub', feet: 'cloven' },
    stag: { body: 'quad', scale: .85, radius: .5, carry: [.1, -.05], attack: 'thrust', silhouette: 'animalSilhouette',
      build: { wide: 1.0, len: 1.0, leg: 1.0, body: .9, neck: .85, head: .8 },
      shape: { girth: 1.0, depth: 1.0, neckW: 1.08, limb: .78, head: { skull: [.11, .12], snout: [.075, .085], tip: [.055, .06], len: .95, drop: 1 } },
      coat: '#8A4E2C', belly: '#C9A47A', points: '#6A3E24', face: '#7E4A2A', muzzle: '#2A221E', nose: '#1A1412', hoof: '#26201C', eye: '#0E0A08', rump: '#E8D8BC',
      crest: '#4E3020', crestTop: false, antlers: 'stag', antlerColor: '#CDBB98', antlerTip: '#F0E8D4',
      ears: { len: .17, w: .065, set: 'up' }, tail: 'stub', feet: 'cloven' },
    moose: { body: 'quad', scale: 1.1, radius: .7, carry: [.54, -.12], attack: 'rear', silhouette: 'animalSilhouette',
      build: { wide: 1.05, len: 1.0, leg: 1.2, body: 1.0, neck: .62, head: 1.08 },
      shape: { girth: 1.12, depth: 1.08, neckW: 1.3, limb: .9, hump: .16, head: { skull: [.12, .14], snout: [.11, .12], tip: [.1, .1], len: 1.05, drop: 1.25 } },
      coat: '#3A2A20', belly: '#4E3A2C', points: '#9A8E7E', face: '#33241A', muzzle: '#2A1E16', nose: '#1A1210', hoof: '#26201C', eye: '#0E0A08',
      antlers: 'moose', antlerColor: '#C2AE88', antlerTip: '#E0D2B4', dewlap: '#2E2018', crest: '#241A12',
      ears: { len: .2, w: .08, set: 'side' }, tail: 'stub', feet: 'cloven' },
    boar: { body: 'quad', scale: .6, radius: .45, carry: [.98, -.66], attack: 'charge', silhouette: 'enemySilhouette',
      build: { wide: 1.22, len: 1.22, leg: .6, body: 1.22, neck: .42, head: 1.15 },
      shape: { girth: 1.2, depth: 1.25, neckW: 1.7, limb: 1.05, head: { skull: [.13, .16], snout: [.085, .1], tip: [.07, .075], len: 1.0, drop: .7 } },
      coat: '#3A3028', belly: '#4A3E34', points: '#2A2420', face: '#3A3028', muzzle: '#4A3E36', nose: '#8A6A5A', hoof: '#1A1614', eye: '#0E0A08',
      crest: '#1E1A16', tusks: '#EDE5D0', snoutDisc: '#9A7464',
      ears: { len: .12, w: .055, set: 'up' }, tail: 'thin', tuft: '#1E1A16', feet: 'cloven' },
    wolf: { body: 'quad', scale: .55, radius: .38, carry: [.45, -.46], attack: 'lunge', silhouette: 'enemySilhouette',
      build: { wide: .92, len: 1.1, leg: .95, body: .95, neck: .62, head: .9 },
      shape: { girth: .9, depth: 1.0, neckW: 1.35, limb: .8, head: { skull: [.13, .13], snout: [.06, .07], tip: [.045, .05], len: 1.05, drop: .7 } },
      coat: '#7E7A72', belly: '#C8C2B6', points: '#A8A296', face: '#8A857C', muzzle: '#C8C2B6', nose: '#141210', hoof: '#2A2622', eye: '#C9A040', saddle: '#4E4A44',
      ears: { len: .15, w: .07, set: 'up' }, tail: 'bushy', feet: 'paw' },
    bear: { body: 'quad', scale: .8, radius: .65, carry: [.8, -.8], attack: 'maul', silhouette: 'enemySilhouette',
      build: { wide: 1.4, len: 1.2, leg: .72, body: 1.2, neck: .5, head: 1.0 },
      shape: { girth: 1.5, depth: 1.3, neckW: 1.8, limb: 1.65, hump: .14, head: { skull: [.16, .16], snout: [.085, .09], tip: [.065, .065], len: .78, drop: .75 } },
      coat: '#5A3C26', belly: '#4E3420', points: '#3E2A1C', face: '#5A3C26', muzzle: '#8A6A4C', nose: '#141010', hoof: '#2A2622', eye: '#0E0A08', claws: '#D9CFB8',
      ears: { len: .07, w: .07, set: 'round' }, tail: 'stub', feet: 'paw' },
    spider: { body: 'spider', scale: .62, radius: .55, attack: 'pounce', silhouette: 'enemySilhouette',
      chitin: '#2A2420', chitinDark: '#16120F', joint: '#4A3A2C', pattern: '#7A5A30', fang: '#1A1210', fangTip: '#C9B89A', eye: '#E03A2A', hair: '#3A3028' },
    centipede: { body: 'centipede', scale: 1, radius: .75, attack: 'rear', silhouette: 'enemySilhouette',
      chitin: '#2A2F36', chitinShine: .18, sheen: '#46566E', sheenShine: .12, belly: '#C9772E', glow: '#F4A64C', leg: '#9A4E22', legDark: '#6A3416', legTip: '#2A170D',
      mandible: '#7A3A18', eye: '#0C0F14', eyeGlint: '#D6E8FF' },
  },
  // animal animation (animals/animator.js): cross-fade time (s), the wind-up / strike / death clip lengths (s), the hit
  // reaction's length (s) and strength, the stride lengths and gait blend speeds of the spider (at scale 1)
  animalAnim: { fade: .14, strike: .75, death: 1.3, hit: { time: .35, jerk: .35 },
    spider: { walk: { stride: 1.1 }, run: { stride: 1.9 }, moveBlend: [.08, .4], runBlend: [1.6, 3.4] },
    // the centipede (animals/centipede.js): per gait the legs' swing (rad each way), duty (share of the cycle on the ground), lift
    // and fold (rad, in the air), the body's undulation (rad per segment) and bob; wave = the delay (share of a cycle) of each leg
    // after the one in front of it, wavelength = the undulation's length in segments; halfLength = front / back of the body
    // for the slope; rattle: plate and leg shiver (rad), freq (rad/s), fade (per s), speed (above it the rattle starts)
    centipede: { walk: { swing: .3, duty: .62, lift: .45, fold: .35, undulate: .04, bob: .006 }, run: { swing: .42, duty: .5, lift: .55, fold: .4, undulate: .065, bob: .01 },
      wave: .14, wavelength: 9, moveBlend: [.08, .4], runBlend: [1.6, 3.2], halfLength: 1.9,
      rattle: { plate: .07, leg: .08, freq: 52, fade: 6, speed: 2.5 } } },
  // spawn points, settlements, NPCs and merchants' goods: data/spawners.json, settlements.json, npcs.json, merchants.csv
  // npc (entities/NPC.js): turning toward the hero (within faceRange, rad/s), the screen-space pick radius (px) and the
  // merchant's floating coin pouch (height above the feet, bob amplitude (units) and speed (rad/s), spin (rad/s), size);
  // talkRange / leaveRange: data/config.json `npc`
  npc: { faceRange: 5, turnSpeed: 4, pickPx: 34,
         pouch: { height: 2.45, bob: .07, bobSpeed: 1.8, spin: .9, scale: 1.4 },
         // the walking staff: length, held this far out to the side and ahead of the hand, leaning outward (rad)
         staff: { length: 1.75, out: .06, ahead: .05, lean: .06 },
         // the quest giver's "?": colours (available / ready = gold, in progress = grey), height above the feet, size, bob, sway
         // toward the camera (rad), and the pulse when a quest is ready to turn in (scale amplitude, rad/s)
         marker: { gold: '#F2C230', grey: '#9C978D', height: 2.6, scale: 1.25, bob: .06, bobSpeed: 1.6, sway: .35, pulse: .14, pulseSpeed: 4.5 } },
  // the hero's vertical health bar (bottom left, ui/healthHud.js): height = max health × pxPerHp within [minHeight, maxHeight] px,
  // a tick every `tick` HP; the fill drains at `drain` (1/s, exponential), the white damage trail waits trailDelay s then follows
  // at trailSpeed; a hit flashes for flashTime s; below `low` × max health the frame pulses red
  healthBar: { pxPerHp: 1.68, minHeight: 63, maxHeight: 231, tick: 25, drain: 10, trailDelay: .35, trailSpeed: 3, flashTime: .22, low: .2 },
  // food effects, death, trade, loot, skills and carrying: data/config.json
  placeName: { time: 3.2 },   // the settlement name on entering its radius (s on screen, fades included)
  /* ---------- maps (map/, ui/minimap.js, ui/fullMap.js) ----------
     The map image is painted once at startup from the world data (pxPerUnit pixels per world unit, world-aligned) and drawn
     turned 45° like the isometric camera, so "up" on the screen is "up" on the map. Fixed constants (they never follow the camera
     zoom or the window size), from the camera on the 1920 × 1080 reference viewport (CONFIG.view: height 36, orthographic,
     35.26° down):
     - minimap worldW × worldH = the ground visible at the maximum zoom-out (zoomMin 0.5): 36 × 16/9 / 0.5 = 128 across,
       36 / 0.5 / sin 35.26° = 124.7 deep;
     - explore.revealRadius = half the screen width at 6× zoomed out from the maximum zoom-in (zoomMax 2.4 / 6 = 0.4):
       36 × 16/9 / 0.4 / 2 = 80. */
  map: {
    pxPerUnit: 4,
    minimap: { worldW: 128, worldH: 124.7, size: 200, enemyRange: 20 },   // size = the width in CSS px (the height follows worldH / worldW)
    full: { screen: .8, detailUnits: 36, zoomSpeed: .0016 },   // overlay share of the window; the most zoomed-in view shows detailUnits across its smaller side
    explore: { cell: 2, revealRadius: 80, feather: 5, syncInterval: .5 },   // fog grid (world units per cell), reveal radius, soft edge (units), state sync (s)
    hillshade: .6, tint: .1,   // hillshading strength; how far the colours lean toward the parchment
    colors: { parchment: '#EFE4C8', parchmentDark: '#D9C9A2', ink: '#4A3520', water: '#6FB7C4', waterDeep: '#4E8FA6', ford: '#A9D8D0',
              forest: '#4C7F36', pine: '#3D6638', sandstone: '#CDBB98', sandstoneEdge: '#8F7C5E', rock: '#8E949B', path: '#A8875C',
              palisade: '#5A4532', stoneWall: '#8B8375', tent: '#C4A67C', wood: '#7E5A36', kiln: '#3B332C', fire: '#D9622A', building: '#9A6B3E', buildingEdge: '#4E3522', yard: '#B79E74', bridge: '#7A5636',
              hero: '#C8321E', enemy: '#D9311E', loot: '#E3B23C', label: '#3E2B18' },
  },
  loot: { sinkDepth: .7 },   // how deep a body sinks before it is removed (corpse and sink times: data/config.json `loot`)
  inventory: { iconSize: 96 },   // icon render size (px); the pack size, capacity and load factors: data/config.json `inventory`
  audio: { volume: .45 },   // synthesized sound effects (the shield thunk); 0 = silent
  // procedural patterns rendered once into textures at startup (shaders/bake.js): the rock-face grain / cracks / lichen as a
  // tile repeating every `rockPeriod` units (rockSize² texels, mipmapped), the shore noise fields over the whole map at
  // `shoreTexels` per unit (plus a coarse one on the shore distance grid)
  bake: { rockSize: 2048, rockPeriod: 40, rockAnisotropy: 4, shoreTexels: 8 },
  // dynamic resolution (camera/resolution.js): drop to `scale` of the pixel ratio after `downAfter` s averaging over `budgetMs`
  // × `over`; go back up when the GPU time predicts full resolution fits in `budgetMs` × `under` for `upAfter` s (`pixelShare` =
  // measured share of GPU time that scales with the pixel count; `upAfter` doubles, up to `upMax`, when it has to drop again
  // soon after; without a GPU timer: retry full resolution after `probeAfter` s, doubling up to `probeMax` s after each failed try);
  // `cooldown`: at least this many s between two steps; `startHold`: no steps for this many s after the game starts or a save loads
  resolution: { budgetMs: 1000 / 60, over: 1.08, under: .8, scale: .85, downAfter: 1.5, upAfter: 4, upMax: 60, pixelShare: .6, probeAfter: 15, probeMax: 120, cooldown: 2, startHold: 5 },
  // save / load: localStorage key, autosave period (s), on-screen message time (s), export file name prefix
  save: { storageKey: 'bohemian-diorama.save', autosaveInterval: 60, messageTime: 2.2, exportName: 'bohemian-diorama-save' },
  // debug mode (F3): walk-grid overlay colours and opacity, hero path line colour, panel refresh (s)
  debug: { minShieldGap: .1,   // K in debug mode: the shield clearance check passes when nothing comes closer to the shield than this
           knuckleGap: [.02, .05],   // … and when the portrait's left fist keeps this clearance (min, max) to the inside of the boss
           blockedColor: '#E0463A', freeColor: '#5BD16A', overlayOpacity: .32, overlayLift: .07, pathColor: '#FFE14D', refresh: .25,
           logLines: 14,   // render events listed in the panel (debug/eventLog.js)
           hitchMs: 50, hitchMaxMs: 2000, hitchKeep: 100,   // debug/hitches.js: a frame longer than hitchMs is logged; longer than hitchMaxMs is a pause, not a hitch
           halfResScale: .5 },   // H in debug mode: render at this fraction of the resolution (CPU / GPU bottleneck test)
  light: { elevationDeg: 45, azimuthDeg: 200, sunIntensity: 2.3, hemiIntensity: 1.9, shadowSize: 36, shadowMapSize: 2048 },
  fog: { near: 0, far: 130 },   // measured beyond the camera follow distance
};

/* ---------- the data from /data merged in ----------
   data/config.json is merged key by key over CODE (keys starting with "_" are comments). The tables become:
   - CONFIG.enemies { id: enemy definition }, CONFIG.enemyKinds { kind: [ids in file order] } (data/enemies.csv; spawn point
     member i of a kind uses the i-th row of that kind, repeating)
   - CONFIG.lootTables { id: [{ id, chance, min, max }] } (data/loot.csv)
   - CONFIG.merchants { shop: { stock: [{ id, price, stock }] } } (data/merchants.csv; empty price = the item's price, empty stock
     = unlimited)
   - CONFIG.mounts [{ id, name, speedMult, damageReduction, model, scale, clearance }] (data/mounts.csv, in file order: the
     riding animals, tied at the hitching post in that order)
   - CONFIG.spawners, CONFIG.settlements, CONFIG.npcs as in their JSON files. Items: src/items/items.js, quests and dialogues:
     src/quests/. */
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(target, src) {
  for (const [k, v] of Object.entries(src)) {
    if (k.startsWith('_')) continue;
    if (isObj(v)) merge(isObj(target[k]) ? target[k] : (target[k] = {}), v); else target[k] = v;
  }
  return target;
}

export const CONFIG = merge(CODE, DATA.json.config);
const T = DATA.tables;
CONFIG.enemies = {}; CONFIG.enemyKinds = {};
const naturalIds = new Set(T.weapons.filter(w => w.natural).map(w => w.id));   // animals' natural attacks (never items)
for (const r of T.enemies) {
  // a person's look (enemyLooks) or an animal's (animalLooks: then `animal` holds it and the model is an animal's)
  const animal = CONFIG.animalLooks[r.look] || null;
  let look = animal ? { silhouette: animal.silhouette } : CONFIG.enemyLooks[r.look];
  if (!look) { dataError('enemies.csv', `row ${r._line}, column look`, `unknown look "${r.look}" (CONFIG.enemyLooks / animalLooks in src/config.js: ${[...Object.keys(CONFIG.enemyLooks), ...Object.keys(CONFIG.animalLooks)].join(', ')}) – the first one is used`); look = Object.values(CONFIG.enemyLooks)[0]; }
  const natural = naturalIds.has(r.weapon) ? r.weapon : null, size = r.size ?? 1;
  CONFIG.enemies[r.id] = {
    id: r.id, kind: r.kind, name: r.name, maxHealth: r.health, damageScale: r.damageScale, radius: animal ? animal.radius * size : CONFIG.enemy.radius,
    skills: { dagger: r.skill, sword: r.skill, axe: r.skill, mace: r.skill, natural: r.skill, blocking: r.blocking },
    walkSpeed: r.walkSpeed, runSpeed: r.runSpeedMult != null ? CONFIG.hero.speed * r.runSpeedMult : r.runSpeed,
    sightRange: r.aggroRange, loseRange: r.loseRange, idleTime: animal ? CONFIG.animal.idleTime : CONFIG.enemy.idleTime,
    regen: r.regen, regenDelay: r.regenDelay, repathInterval: CONFIG.enemy.repathInterval, respawnTime: r.respawnTime, behavior: r.behavior,
    naturalAR: r.naturalAR || 0, toughness: r.toughness || 0, size, animal, species: animal ? r.look : null, natural,
    loadout: { weapon: natural ? null : r.weapon, head: r.head, chest: r.chest, legs: r.legs, shield: r.shield }, lootTable: r.lootTable, look,
  };
  (CONFIG.enemyKinds[r.kind] ||= []).push(r.id);
}
CONFIG.lootTables = {};
for (const r of T.loot) (CONFIG.lootTables[r.lootTableId] ||= []).push({ id: r.itemId, chance: r.chance, min: r.minCount, max: r.maxCount });
const basePrice = id => ['weapons', 'armor', 'foods', 'items'].map(k => T[k].find(o => o.id === id)).find(Boolean)?.price ?? 0;
CONFIG.merchants = {};
for (const r of T.merchants) (CONFIG.merchants[r.merchantId] ||= { stock: [] }).stock.push({ id: r.itemId, price: r.price ?? basePrice(r.itemId), stock: r.stock });
CONFIG.spawners = DATA.json.spawners; CONFIG.settlements = DATA.json.settlements; CONFIG.npcs = DATA.json.npcs;
CONFIG.mounts = T.mounts.map(r => ({ id: r.id, name: r.name, speedMult: r.speedMult, damageReduction: r.damageReduction, model: r.model, scale: r.scale, clearance: r.clearance }));

// The enemy definition of a spawn point member: the member-th row of its kind (repeating); an unknown kind (an old save,
// a renamed kind) falls back to the first kind; a row id works too.
export function enemyDef(kind, member = 0) {
  if (CONFIG.enemies[kind]) return CONFIG.enemies[kind];
  const ids = CONFIG.enemyKinds[kind] || Object.values(CONFIG.enemyKinds)[0] || [];
  return CONFIG.enemies[ids[member % ids.length]] || null;
}
