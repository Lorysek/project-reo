// All tunable constants: sizes, colours, counts, layout and the world seed.

/* =====================================================================
   CONFIG — every tunable constant lives here.
   Map positions and radii in `layout` are FRACTIONS of half the world size,
   so changing world.size scales the whole map. Object sizes are world units.
   ===================================================================== */
export const CONFIG = {
  seed: 9031,
  world: { size: 256, chunkSize: 32, terrainCell: 1.0, gridCell: 1, pathGridCell: 2, waterLevel: 2, skirtBottom: -5 },
  terrain: {
    noiseScale: .011, octaves: 5, plainBase: 4.6, plainAmp: 5,          // meadow plains ≈ 3–7
    ridgeBase: 12, ridgeAmp: 6.5,                                       // upland top ≈ 12–18
    valleyStart: 4.0, valleyEnd: 2.6, valleyWidth: 34,                  // valley floor falls toward the lake
    riverBed: .6, fordBed: 1.6, lakeShore: 2.6, lakeBed: .2, basinWidth: 30,
    terraceBlend: 16, maxHeight: 18.5,
    maxWalkSlopeDeg: 35, steepFaceDeg: 35, wetBand: 1.6, dryHeight: 8, rockyHeight: 14.5,
    // shorelines: zones by DISTANCE to the water edge (signed distance field → DataTexture → per-pixel in the terrain shader)
    shore: { res: .5, range: [-4, 5], blur: 2,                        // field grid (world units), stored distance range, blur passes
             zones: [.5, 1.5, 3], blend: .2, widthNoise: .2, noiseScale: .025, reedMudBoost: .9,   // wet mud | muddy bank | damp green | grass
             refine: 4, band: 2.2, flatten: [1.0, 1.8], calm: 2.5,    // finer terrain (4×4 per cell) within `band` of the shore; waves calm near it
             // brown bank ↔ green border: warped offset (medium ±0.6 / fine ±0.15), blend half-width 0.1–0.75, patches & olive tone in the transition
             edge: { warp: 2.2, warpScale: .11, medScale: .16, medAmp: .6, fineScale: 1.3, fineAmp: .15, widthScale: .07, halfWidth: [.1, .75],
                     patchScale: 1.6, patchThr: [.68, .74], patchReach: .5, olive: .85, tufts: 260, pebbles: 320 } },
  },
  view: { height: 36, zoom: 1, zoomMin: 0.5, zoomMax: 2.4, distance: 130, followSharpness: 6, heightSharpness: 3.5 },
  maxPixelRatio: 2,
  colors: {
    grass: '#8DC63F', grassShade: '#6BAA2E', meadow: '#A8D65A', lush: '#5E9E32', dry: '#B6C65C',
    canopyLight: '#7CC242', canopyDark: '#4E8F2A', conifer: '#3F7D3A',
    sandLight: '#D9B98A', sandMid: '#C49A6C', sandDark: '#A87E55',
    path: '#9C7A54', wood: '#6B4A2F', woodLight: '#8A6440', thatch: '#C9A65A', rock: '#9AA3B0',
    water: '#7FE3D0', skyTop: '#5BB4F0', skyBottom: '#CDE6F5',
    daub: '#E4D5B0', straw: '#DCC06E', metal: '#BAC1C9', tunic: '#A8442E', pants: '#5A4A3A', wraps: '#CDB88E',
    skin: '#E8B58E', hair: '#6A4428', shield: '#8E5A32', shieldPaint: '#B8402A', cloud: '#FFFFFF', bird: '#33404A',
    flameOuter: '#FF7F24', flameInner: '#FFD45A', fireLight: '#FF9A48', sun: '#FFE4BC', hemiGround: '#7A9A4A', silhouette: '#5A9AFF',
    greyA: '#8E949B', greyB: '#6F757C', greyC: '#A9AEB3', moss: '#6E8B4E', mud: '#7A5E40',          // grey rock (everywhere but the rock town)
    gravel: '#B3AEA2', bedLight: '#9A968A', bedDark: '#6C685F', fordWater: '#A6EDE0', foam: '#FFFFFF', shingle: '#4A4540',
    palisade: ['#7A6A58', '#5E5044', '#8C7D6A'],
    rkB: '#7A8087', rkWarm: '#8A8278', rkDark: '#5F656B',                                               // rock faces
    courtWood: ['#7A5A3C', '#6B4A2F', '#8C6A48'], courtShingle: ['#5A5048', '#6B5F55', '#4A4540'], banner: '#9E2B25',   // princely court
    forestFloor: '#5C7F35', damp: '#5E8F35', mudWet: '#4F3E2E', bank: '#6E5640', bankOlive: '#6F6A3E', dirt: '#8A7558',   // terrain layers + shore zones
    shelfBed: '#7D6B52', pebble: '#A29B8C',                                                             // muddy, pebbly bottom of the reed shallows
    reed: '#6F8F3A', reedDry: '#B5A65A', cattail: '#5A3E2A', lily: '#4F7D36', lilyFlower: '#F2EEE4',   // reed bed
    thatchTop: '#A88A4A', thatchUnder: '#7E6534', smoke: '#D8D4CC',                                     // thatch roofs
    ssA: '#C8BFAE', ssB: '#B5AC9A', ssMid: '#9E9584', ssJoint: '#847B6C', ssCrevice: '#5A544A',        // sandstone towers
    pineBark: '#B5653A', pineBarkLow: '#6B5A4A', pineA: '#3E6B3A', pineB: '#2F5530', birchBark: '#E6E2D6', birchMark: '#2E2C2A', birchLeaf: '#9BC24A',
    flowers: ['#E8433A', '#FFFFFF', '#F5CF2E', '#5C7CE8', '#B266D6'],
    gambeson: '#CDBB8C', gambesonSeam: '#A8956A', leatherArmor: '#7A5233', leatherDark: '#553823', mail: '#9DA4AC', mailDark: '#767D85',   // armour
    coin: '#E2B53E', coinEdge: '#A8781E', cabbage: '#7FA84A', cabbageLight: '#B4D37A', cabbageDark: '#5C8236', meat: '#94502A', sausage: '#8E3A22', sausageDark: '#6A2716', sausageFat: '#E8C9A8', meatCrust: '#6A3417', meatFat: '#D9A272', bone: '#EDE3CC', pouch: '#A0703F', pouchDark: '#6E4A2C', glint: '#FFF6CF', bread: '#B9824A', breadTop: '#D9A464', sack: '#B59A6A', sackTie: '#6B4A2F', linen: '#E9E0CB', splinter: '#B08050', boots: '#3E2C1E',   // items, loot bag
    banditTunic: '#6B6048', banditPants: '#4A4038', banditHood: '#4F5A3C', banditHair: '#3E2C1E', leather: '#7A5A3A', enemySilhouette: '#E0563A',   // bandit
  },
  layout: {
    ridge: { z: -.46, wave: .07, waveFreq: 3.2, gentleFreq: 2.6, gentlePhase: 1, cliffWidth: 5, slopeWidth: 24 },
    hills: [
      { x: .31, z: .48, r: .23, h: 9, flat: .12, clearing: true },       // clearing on top, view over the valley
      { x: -.2, z: .69, r: .18, h: 7, flat: .08 },
      { x: .72, z: .55, r: .16, h: 6.5, flat: .08 },
    ],
    lake: { x: -.64, z: .406, r: .133,
            // shallow reed bed on the meadow side: `angle` = direction from the lake centre (deg), sizes in world units
            reeds: { angle: 215, length: 13, reach: [3, 5], depth: [.15, .55], clumps: 1600, cattails: 55, lilyPads: 28,
                     height: [1, 2.5], dryShare: .3, sway: .09 } },
    river: { halfWidth: 3.2, points: [[1.03, -.234], [.78, -.14], [.547, -.016], [.35, .06], [.156, .11], [-.04, .08], [-.234, .156], [-.43, .28], [-.64, .406]] },
    bridgeHint: [.297, .0625], fordHint: [-.117, .11],
    village: { x: .156, z: -.22, r: 30, terrace: 6.4, tilt: .02,
      houses: [   // a = angle around the village centre (deg), r = distance (world units); the 30°/210° gate axis stays clear,
                  // the northern half belongs to the princely court
        { type: 'log', a: 60, r: 11, w: 5, d: 4, smoke: true }, { type: 'wattle', a: 105, r: 10.5, w: 4.6, d: 3.6 },
        { type: 'pit', a: 150, r: 10, w: 4, d: 4 }, { type: 'log', a: 185, r: 12.5, w: 5, d: 4 },
        { type: 'long', a: 85, r: 17, w: 7, d: 4.2, smoke: true }, { type: 'pit', a: 125, r: 16.5, w: 3.6, d: 3.6 },
      ],
      // princely court: long house (len × wid), porch on the front long side, fenced courtyard in front of it (world units)
      court: { a: 300, r: 12.5, len: 21, wid: 7.5, porch: 2.4, porchLen: .7, yardDepth: 4.1, yardHalf: 7, yardGate: 1.3, raise: .35,
               granary: { a: 240, r: 12 }, shed: { a: 5, r: 13 } },
      // closed palisade ring on a rampart, ditch outside it, two gate towers (world units)
      ring: { rx: 26, rz: 24, wobble: .05, crest: 1.0, ditchDepth: 1.25, gates: [30, 210], towerHalf: 1.7, passageHalf: .9, causewayHalf: 1.25,
              innerReach: -3.9, outerReach: 5.4, postSpacing: .42, puddles: 6, steps: 4, stepRun: .4 },
      well: { a: 105, r: 5 }, fire: { a: 75, r: 5 },
      logStacks: [{ a: 45, r: 16.5 }, { a: 225, r: 17 }],
      garden: { a: 160, r: 16.8, w: 6, d: 4 },
      dummies: [[36, -4], [38.5, -7.5], [35.5, -11]],
      heroStart: [3, 2] },
    // routes between points of interest; 'VILLAGE', 'GATE_A' / 'GATE_B' (the two gate towers), 'BRIDGE', 'FORD' or [x, z]
    routes: [
      ['VILLAGE', 'GATE_A', 'BRIDGE', [.31, .48]],
      ['VILLAGE', 'GATE_B', [-.47, -.72]],
      ['VILLAGE', 'GATE_B', [-.55, .28]],
      ['VILLAGE', 'GATE_B', 'FORD', [-.2, .69]],
      ['VILLAGE', 'GATE_A', [.98, -.31]],
      ['VILLAGE', 'GATE_A', [.16, -.78]],
      [[.31, .48], [.72, .55]],
    ],
    pathHalfWidth: 1.1, pathMaxGrade: .24, pathGradeCost: 16, pathReuse: .55,
    // the ONLY sandstone: a rock town inside one upland forest (pillar sizes in world units)
    // towers have OVAL (noisy elliptical) footprints; shapes: taper (needles/cones), column, massive (merged ovals)
    rockTown: { x: -.47, z: -.74, r: .12, towers: 18, shapes: { taper: .4, column: .4, massive: .2 },
                radius: [.95, 1.55], aspect: [1.3, 2.2], outline: .055, taperTop: [.4, .7], capChance: .2, lobes: [2, 4],
                heightBins: [[3, 5, .22], [6, 10, .45], [10.5, 13.5, .16], [14, 18, .17]],   // [min, max, share]: stumps, many medium, some tall, a few dominant
                neighborDiff: 2.6, neighborRadius: 7, clusterChance: .55, layerThick: [1.0, 1.6],
                chasm: [.25, .5], groupGap: 1.9, lean: .05, leanChance: .3, fallenBlocks: 14, topPlants: .45, ledgePlants: .3 },
    // grey rock everywhere else
    greyRocks: {
      areas: [{ x: .16, z: -.8, r: .09, outcrops: 7, boulders: 10 }, { x: .66, z: -.7, r: .08, outcrops: 6, boulders: 8 }, { x: .8, z: .2, r: .05, outcrops: 2, boulders: 7 }],
      cliffOutcrops: 16, ridgeTopOutcrops: 14, meadowGroups: 10, riverRocks: 26, loose: 50 },
    ford: { widen: 2.4, stones: [14, 20], zone: 3.5, submerged: 3, pebbles: 200, wadeSpeed: .6, bigStone: .45, bankWiden: 2.5 },   // zone = half-width along the flow
    // large grey rock faces: finer displaced patches on steep slopes, assembled from irregular Voronoi blocks and slabs
    rockFaces: { slope: [.5, .75], subdiv: 3, jitter: .35, outcrops: 45, scree: 420, ledgePlants: 260,
                 cells: [3.4, 1.2], warp: 2.4, protrude: [-.45, .6], tilt: .32, groove: .26, slabs: .5, ridged: .3,   // block sizes, domain warp, block offsets
                 ledges: .035, ledgeLen: [2.5, 7], ledgeStep: [1.0, 2.2],                                               // per rock cell: rare, short, tilted ledges
                 bulges: .02, bulgeR: [1.3, 2.8], bulgeAmp: [.5, 1.1], gullies: .012, cracks: .05 },
  },
  clouds: { clearance: 18, minY: 30, lookAhead: 12, rise: .6, opacity: .7, wind: [1, .35], speed: [.8, 1.5], top: '#E8EEF4', under: '#C9D3DD', shadow: .13, shadowRadius: 1.1 },
  counts: { trees: 3800, coniferShareLow: .3, coniferShareUpland: .75, pineShareTown: .78, pineShareElsewhere: .03, townTreeBoost: 1.0, bushes: 1100, grass: 11000, flowers: 3000, looseBoulders: 70, birds: 10, clouds: 12 },
  hero: { speed: 5.5, turnSpeed: 12, repathInterval: 0.2, clearance: 0.32,
          uphillSlow: .9, downhillFast: .55, minSpeedFactor: .6, maxSpeedFactor: 1.25 },
  // the hero as a fighter: base max health (food adds to it, items/food.js), starting equipment, starting money (zlaťáky) and
  // the rest of the starting pack (item ids from src/items/items.js), health regeneration out of combat.
  // Head gear, armour and shield follow the equipment. Death: see `death` below.
  player: { maxHealth: 50, regen: 1.5, regenDelay: 5,
            equipment: { head: null, chest: 'gambeson', legs: 'leg_wraps', weapon: 'sword', shield: 'round_shield' },
            startCoins: 25, inventory: [],
            look: { tunic: 'tunic', pants: 'pants', skin: 'skin', hair: 'hair', head: 'bare', silhouette: 'silhouette' } },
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
              guard: { armR: [-.22, 0, -.32], foreR: [-1.3, 0, .12], weaponDir: [-.46, 1, .3],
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
     animation plays. Only a swing that happened resets the timer. Weapons are items: their stats (damage, swingTime, reach,
     knockback, shake, model, weaponClass) live in src/items/items.js. */
  combat: {
    strikeTime: .17, followTime: .3,           // strike animation after the instant hit decision, then the arm settles back (s)
    rechargeRange: 2,                          // with a target, the timer recharges only within rechargeRange × weapon reach
    stanceTime: 3,                             // the weapon stays raised this long after a swing even with no target (s)
    moveSlow: .85,                             // movement speed factor during the strike
    baseHit: .9, fullHitSkill: 50,             // hit chance = baseHit, rising linearly with the weapon skill to 100 % at fullHitSkill (every class)
    damagePerSkill: 1 / 200,                   // damage × (1 + skill × damagePerSkill): up to +50% at skill 100
    hitLocations: [['chest', .5], ['legs', .3], ['head', .2]], headDamage: 1.25, armorK: 10,   // reduction = AR / (AR + armorK), armour of the hit location only
    blockTime: .38,                            // shield-raise animation after a block (s)
    // with no weapon equipped
    unarmed: { id: null, name: 'Pěsti', model: 'none', weaponClass: null, swingTime: 1.0, reach: 1.1, damage: [1, 3], knockback: .1, shake: 0 },
    freeSwingArc: 1.15,                        // a free swing hits everything within ±arc (rad); a click while recharging is ignored
    raiseSharpness: 9,                         // how fast the visible wind-up follows the charge (shown only within rechargeRange)
    maxTwist: 1.5, twistSharpness: 10,         // upper body turns up to ±1.5 rad toward the target
    knockbackTime: .15, flashTime: .18, separation: .75,    // knockback duration, hit-flash time (s), min distance between fighters
    quickEquipKeys: ['dagger', 'sword', 'axe'],             // keys 1 / 2 / 3 equip the first weapon of that class from the pack
    fx: { targetColor: '#E8533A', whooshColor: '#FFFFFF', thunkColor: '#E8C898',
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
    ik: { maxStep: .35, iterations: 24 },          // foot IK: the largest ground height difference a foot follows, CCD iterations
  },
  // enemy types: health, damage × damageScale, fixed skill values (weapon classes and blocking, 0–100; the same hit and block
  // formulas as the hero), AI ranges (units), speeds, idle time [min, max] (s), respawnTime (s after death, see `spawners`),
  // model look (colour keys from `colors`).
  // loadouts: equipment per spawner member (member i wears loadouts[i % n]; item ids from src/items/items.js).
  // loot: coins [min, max] and extras [id, chance, count]; worn equipment drops by CONFIG.loot.equipmentChance.
  enemyTypes: {
    bandit: { name: 'Bandit', maxHealth: 45, damageScale: .6, radius: .4,
              skills: { dagger: 20, sword: 20, axe: 20, blocking: 20 },
              walkSpeed: 2.2, runSpeed: 4.4, sightRange: 9, loseRange: 16, idleTime: [2, 5],
              regen: 2, regenDelay: 6, repathInterval: .4, respawnTime: 60,
              loadouts: [
                { weapon: 'axe', chest: 'gambeson', legs: 'leg_wraps' },
                { weapon: 'sax', head: 'leather_cap', chest: 'leather_armor', legs: 'leg_wraps' },
                { weapon: 'sword', head: 'leather_cap', chest: 'gambeson', legs: 'leather_greaves', shield: 'round_shield' },
                { weapon: 'bearded_axe', head: 'spangenhelm', chest: 'mail_shirt', legs: 'leg_wraps' },
              ],
              loot: { coins: [2, 15], extra: [['bread', .35, 1]] },
              look: { tunic: 'banditTunic', pants: 'banditPants', skin: 'skin', hair: 'banditHair', head: 'hood', hood: 'banditHood', silhouette: 'enemySilhouette' } },
  },
  // spawn points (entities/spawners.js): `near` is relative to the village centre (like the dummies); the spawn point is the
  // most forest-edge-like free cell within `search` units of it; its `count` members stand on a golden-angle spiral (`spread`
  // units) and wander within `wander` units of their place. A dead member comes back after its type's respawnTime, but only
  // while the hero is farther than `spawning.minHeroDistance` from the spawn point and the spawn point is off-screen.
  spawners: [
    { id: 'bandit-camp', type: 'bandit', count: 4, near: [28, -26], search: 8, spread: 2.2, wander: 6 },
  ],
  spawning: { minHeroDistance: 25, screenMargin: .15 },   // the respawn waits for this distance and to be outside the view (+ NDC margin)
  // settlements (world/settlements.js): positions in world units relative to the village centre (like the dummies);
  // type 'village' | 'town'; entering the radius shows the name; after death the hero wakes at the nearest one's respawnPoint.
  // A new settlement needs only a new entry here.
  settlements: [
    { id: 'radim', name: 'Radim', type: 'village', center: [0, 0], radius: 32, respawnPoint: [3, 2] },
  ],
  // friendly NPCs (entities/NPC.js): world entities placed after generation (no rand) at `pos` (world units relative to the
  // village centre, like the dummies; snapped to the nearest free cell, which is then blocked), facing the point `face`;
  // role 'merchant' sells from merchants[shop]; look as for enemies (colour keys from `colors` or hex). They cannot be targeted
  // or attacked. Right-click one: the hero walks within npc.talkRange, then its window opens (trade, or the dialogue from
  // quests/dialogues.js[dialogue]); it closes beyond npc.leaveRange. staff: a walking staff; look.robe: a long tunic.
  npcs: [
    { id: 'merchant-borek', name: 'Kupec Bořek', role: 'merchant', shop: 'borek', pos: [.5, 2.7], face: [9, 11],
      look: { sex: 'male', tunic: '#2F6A86', pants: '#5E4E3C', skin: 'skin', hair: '#3A2A1E', head: 'bare', hairStyle: 'short', beard: true, silhouette: false } },
    { id: 'elder-vlastimil', name: 'Stařešina Vlastimil', role: 'elder', dialogue: 'elder', staff: true, pos: [4, -4], face: [12, 6],
      look: { sex: 'male', tunic: '#6B5B3E', pants: '#4E4436', skin: 'skin', hair: '#B8B3A8', head: 'bare', hairStyle: 'tied', beard: 'long', robe: true, silhouette: false } },
  ],
  // npc: interaction ranges (units), turning toward the hero (within faceRange, rad/s), and the merchant's floating coin pouch
  // (height above the feet, bob amplitude (units) and speed (rad/s), spin (rad/s), size)
  npc: { talkRange: 2.5, leaveRange: 4, faceRange: 5, turnSpeed: 4, pickPx: 34,
         pouch: { height: 2.45, bob: .07, bobSpeed: 1.8, spin: .9, scale: 1.4 },
         // the walking staff: length, held this far out to the side and ahead of the hand, leaning outward (rad)
         staff: { length: 1.75, out: .06, ahead: .05, lean: .06 },
         // the quest giver's "?": colours (available / ready = gold, in progress = grey), height above the feet, size, bob, sway
         // toward the camera (rad), and the pulse when a quest is ready to turn in (scale amplitude, rad/s)
         marker: { gold: '#F2C230', grey: '#9C978D', height: 2.6, scale: 1.25, bob: .06, bobSpeed: 1.6, sway: .35, pulse: .14, pulseSpeed: 4.5 } },
  // merchants' goods: per shop, items (id from src/items/items.js), price in zlaťáky per piece, stock (null = unlimited);
  // a new merchant = a new entry here + an NPC with that `shop`
  merchants: {
    borek: { stock: [{ id: 'roast_meat', price: 5, stock: null }, { id: 'bread', price: 3, stock: null }, { id: 'zeli', price: 2, stock: null }] },
  },
  trade: { buyMany: 5 },   // Shift + double-click buys this many
  // the hero's vertical health bar (bottom left, ui/healthHud.js): height = max health × pxPerHp within [minHeight, maxHeight] px,
  // a tick every `tick` HP; the fill drains at `drain` (1/s, exponential), the white damage trail waits trailDelay s then follows
  // at trailSpeed; a hit flashes for flashTime s; below `low` × max health the frame pulses red
  healthBar: { pxPerHp: 1.68, minHeight: 63, maxHeight: 231, tick: 25, drain: 10, trailDelay: .35, trailSpeed: 3, flashTime: .22, low: .2 },
  // food effects (items/food.js; each food item carries stats.food { hpBonus, duration (s, game time), regenBonus? }): the icon
  // above the health bar blinks for the last blinkAt s
  // categories: one active food per category (a food of the same category replaces it), in display order (the effect icons,
  // the character window)
  food: { blinkAt: 30, categories: [{ id: 'maso', name: 'Maso' }, { id: 'ovoce_zelenina', name: 'Ovoce/zelenina' }, { id: 'ostatni', name: 'Ostatní' }] },
  // death of the hero: the body falls, after fadeDelay s the screen fades to black (fadeTime) with the message, stays black
  // (holdTime), then the hero wakes at the nearest settlement with `health` × max health and the picture fades back (wakeFade)
  death: { fadeDelay: 1.0, fadeTime: 1.2, holdTime: 1.6, wakeFade: 1.2, health: .5, message: 'Padl jsi…' },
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
              palisade: '#5A4532', building: '#9A6B3E', buildingEdge: '#4E3522', yard: '#B79E74', bridge: '#7A5636',
              hero: '#C8321E', enemy: '#D9311E', loot: '#E3B23C', label: '#3E2B18' },
  },
  // loot and bodies: each worn equipment piece of a dead enemy drops with equipmentChance (otherwise it is destroyed); its
  // body and its loot bag disappear corpseTime s after death, sinking for the last sinkTime s (bags the hero drops stay)
  loot: { equipmentChance: .1, corpseTime: 120, sinkTime: 1.5, sinkDepth: .7 },
  /* ---------- skills (use-based, asymptotic): value = 100 × (1 − (1 − r)^n), n = successful uses ----------
     Weapon skills count landed hits on enemies (on training dummies only while the skill is below dummyCap);
     Blocking counts successful blocks. A small message shows when a skill reaches a whole number ("Meče 6"). */
  skills: { weaponRate: .0015, blockingRate: .006, dummyCap: 30, messageTime: 2.6,   // a message only when a skill reaches a whole number
            names: { dagger: 'Dýky', sword: 'Meče', axe: 'Sekery', blocking: 'Blokování' } },
  // items, pack and loot: pack grid (one item per cell), carry capacity (kg) with speed factors by load ratio; pickups are
  // refused above refuseAt × capacity; loot bags open within lootRange; a dropped item joins a bag within bagMerge
  inventory: { cols: 10, rows: 20, capacity: 50, slowAt: .75, slowFactor: .9, overFactor: .5, refuseAt: 1.3,
               lootRange: 2.2, bagMerge: 1.2, iconSize: 96 },
  audio: { volume: .45 },   // synthesized sound effects (the shield thunk); 0 = silent
  // procedural patterns rendered once into textures at startup (shaders/bake.js): the rock-face grain / cracks / lichen as a
  // tile repeating every `rockPeriod` units (rockSize² texels, mipmapped), the shore noise fields over the whole map at
  // `shoreTexels` per unit (plus a coarse one on the shore distance grid)
  bake: { rockSize: 2048, rockPeriod: 40, rockAnisotropy: 4, shoreTexels: 8 },
  // dynamic resolution (camera/resolution.js): drop to `scale` of the pixel ratio after `downAfter` s averaging over `budgetMs`
  // × `over`; go back up when the GPU time predicts full resolution fits in `budgetMs` × `under` for `upAfter` s (`pixelShare` =
  // measured share of GPU time that scales with the pixel count; `upAfter` doubles, up to `upMax`, when it has to drop again
  // soon after; without a GPU timer: retry full resolution after `probeAfter` s, doubling up to `probeMax` s after each failed try)
  resolution: { budgetMs: 1000 / 60, over: 1.08, under: .8, scale: .85, downAfter: 1.5, upAfter: 4, upMax: 60, pixelShare: .6, probeAfter: 15, probeMax: 120 },
  // save / load: localStorage key, autosave period (s), on-screen message time (s), export file name prefix
  save: { storageKey: 'bohemian-diorama.save', autosaveInterval: 60, messageTime: 2.2, exportName: 'bohemian-diorama-save' },
  // debug mode (F3): walk-grid overlay colours and opacity, hero path line colour, panel refresh (s)
  debug: { minShieldGap: .1,   // K in debug mode: the shield clearance check passes when nothing comes closer to the shield than this
           knuckleGap: [.02, .05],   // … and when the portrait's left fist keeps this clearance (min, max) to the inside of the boss
           blockedColor: '#E0463A', freeColor: '#5BD16A', overlayOpacity: .32, overlayLift: .07, pathColor: '#FFE14D', refresh: .25,
           halfResScale: .5 },   // H in debug mode: render at this fraction of the resolution (CPU / GPU bottleneck test)
  light: { elevationDeg: 45, azimuthDeg: 200, sunIntensity: 2.3, hemiIntensity: 1.9, shadowSize: 36, shadowMapSize: 2048 },
  fog: { near: 0, far: 130 },   // measured beyond the camera follow distance
};
