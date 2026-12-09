// Procedural surface textures for the high-detail hero portrait, painted on canvases once at startup (no image files).
// A set = { map (sRGB colour; near white for tinted surfaces, so the material colour shows through), normalMap (from the
// height field), roughnessMap (read from the green channel) }. Every pattern tiles seamlessly (periodic value noise) and is
// sized in metres by `tile`: the portrait geometry carries UVs in metres, so a texture's repeat = 1 / tile.
// The noise draws from a local seeded generator, never from the world `rand` stream.
import * as THREE from 'three';

function mulberry(seed) {
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
// periodic value noise on a P × P lattice over the unit square, smooth interpolation
function noise2(seed, P) {
  const r = mulberry(seed), g = Float32Array.from({ length: P * P }, r);
  return (u, v) => {
    const x = (u - Math.floor(u)) * P, y = (v - Math.floor(v)) * P, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    const a = g[(j % P) * P + i % P], b = g[(j % P) * P + (i + 1) % P], c = g[((j + 1) % P) * P + i % P], d = g[((j + 1) % P) * P + (i + 1) % P];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
const fbm = (ns, u, v) => { let s = 0, w = .5, t = 0; for (const n of ns) { s += n(u, v) * w; t += w; w *= .5; } return s / t; };
const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;

// Paint a texture set: fn(u, v) → { h: height 0..1, c: [r, g, b] 0..1, r: roughness 0..1 }; u right, v up.
function paint(w, h, fn, { normal = 2, tile = 1, color = true } = {}) {
  const H = new Float32Array(w * h), cvs = [0, 1, 2].map(() => Object.assign(document.createElement('canvas'), { width: w, height: h }));
  const imgs = cvs.map(c => c.getContext('2d').createImageData(w, h));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = fn((x + .5) / w, 1 - (y + .5) / h), k = (y * w + x) * 4; H[y * w + x] = s.h;
    const c = s.c || [1, 1, 1]; imgs[0].data.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], k);
    const r = clamp01(s.r ?? .8) * 255; imgs[2].data.set([r, r, r, 255], k);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {   // normal map (tangent space, +y = up the texture)
    const at = (i, j) => H[((j + h) % h) * w + (i + w) % w];
    const dx = (at(x + 1, y) - at(x - 1, y)) * normal, dy = (at(x, y - 1) - at(x, y + 1)) * normal, l = Math.hypot(dx, dy, 1), k = (y * w + x) * 4;
    imgs[1].data.set([(-dx / l * .5 + .5) * 255, (-dy / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255, 255], k);
  }
  cvs.forEach((c, i) => c.getContext('2d').putImageData(imgs[i], 0, 0));
  const tex = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(1 / tile, 1 / tile);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: color ? tex(cvs[0], true) : null, normalMap: tex(cvs[1], false), roughnessMap: tex(cvs[2], false), tile };
}

// plain weave: N threads per tile, over / under; fuzz = fibre noise, slub = thickness variation along a thread
function weave(N, fuzz, slub, seed, tile) {
  const n1 = noise2(seed, 64), n2 = noise2(seed + 1, 8), nt = noise2(seed + 2, N);
  return paint(256, 256, (u, v) => {
    const x = u * N, y = v * N, i = Math.floor(x), j = Math.floor(y), fu = x - i, fv = y - j;
    const warp = Math.sin(Math.PI * fu) * (.65 + .35 * Math.sin(Math.PI * fv)), weft = Math.sin(Math.PI * fv) * (.65 + .35 * Math.sin(Math.PI * fu));
    const top = (i + j) % 2 === 0, prof = top ? warp : weft, th = 1 + slub * ((top ? nt(i / N + .5 / N, v * .25) : nt(u * .25, j / N + .5 / N)) - .5);
    const f = (n1(u * 4, v * 4) - .5) * fuzz, hh = clamp01(prof * .8 * th + f + .1);
    const c = .8 + .17 * hh + (n2(u, v) - .5) * .08;
    return { h: hh, c: [c, c, c], r: .82 + .14 * (1 - hh) };
  }, { normal: 3, tile });
}

export function createHeroTextures() {
  const T = {};
  T.wool = weave(24, .35, .5, 11, .05);    // tunic, trousers, hood: coarse wool
  T.linen = weave(40, .15, .9, 23, .05);   // linen: finer, with slubs
  // gambeson: linen with vertical quilting channels and running stitches every 4 cm
  { const base = noise2(31, 32), fine = noise2(32, 128);
    T.quilt = paint(256, 256, (u, v) => {
      const x = u * 3, fx = x - Math.floor(x), groove = Math.exp(-((fx - .5) ** 2) / .0012), puff = Math.sin(Math.PI * fx) ** .6;
      const stitch = groove * (Math.sin(v * Math.PI * 2 * 22) > .2 ? 1 : .35), th = Math.sin(Math.PI * ((u * 96) % 1)) * .15;
      const hh = clamp01(puff * .75 - stitch * .5 + th + (fine(u, v) - .5) * .1), c = .84 + .14 * puff - stitch * .22 + (base(u, v) - .5) * .06;
      return { h: hh, c: [c, c * .99, c * .96], r: .85 - groove * .05 };
    }, { normal: 4, tile: .12 }); }
  // leather: pores, a soft mottled grain and fine creases
  { const a = noise2(41, 16), b = noise2(42, 64), p = noise2(43, 256), cr = noise2(44, 24);
    T.leather = paint(256, 256, (u, v) => {
      const m = fbm([a, b], u, v), pore = p(u, v), crease = 1 - Math.min(1, Math.abs(cr(u * 1, v * 2) - .5) * 14);
      const hh = clamp01(m * .6 + pore * .25 - crease * .25), c = .72 + m * .3 - crease * .12 - (pore < .25 ? .06 : 0);
      return { h: hh, c: [c, c * .97, c * .93], r: .5 + m * .2 + crease * .15 };
    }, { normal: 5, tile: .15 }); }
  // wood: straight grain along v with knots of noise (hafts)
  { const w1 = noise2(51, 8), w2 = noise2(52, 48);
    T.wood = paint(256, 256, (u, v) => {
      const d = fbm([w1, w2], u * .5, v * .1) * 6, ring = Math.sin((u * 18 + d) * Math.PI * 2) * .5 + .5, fib = w2(u * 4, v * .25);
      const hh = ring * .4 + fib * .3, c = .72 + ring * .2 + fib * .1;
      return { h: hh, c: [c, c * .95, c * .9], r: .7 - ring * .1 };
    }, { normal: 2, tile: .3 }); }
  // metal: fine brushing along u plus a few scratches (darker, rougher lines)
  { const br = noise2(61, 256), sm = noise2(62, 8), r = mulberry(63), sc = [];
    for (let i = 0; i < 26; i++) sc.push([r(), r(), (r() - .5) * 2.4, .05 + r() * .3]);   // scratch: x, y, angle, length
    T.metal = paint(256, 256, (u, v) => {
      let s = 0;
      for (const [x, y, a, L] of sc) for (const ox of [-1, 0, 1]) for (const oy of [-1, 0, 1]) {
        const dx = u - x - ox, dy = v - y - oy, ca = Math.cos(a), sa = Math.sin(a), t = dx * ca + dy * sa, n = -dx * sa + dy * ca;
        if (t > 0 && t < L) s = Math.max(s, Math.exp(-(n * n) / 2e-6) * (1 - t / L));
      }
      const b = br(u * .05, v), m = sm(u, v), hh = b * .25 - s * .6, c = .86 + m * .1 - s * .14;
      return { h: hh, c: [c, c, c * 1.01], r: .28 + m * .14 + s * .35 };
    }, { normal: 2, tile: .2 }); }
  // mail: interlinked rings, 8 per tile row, rows offset by half a ring; gaps dark and rough
  { const sm = noise2(71, 16);
    T.mail = paint(256, 256, (u, v) => {
      const N = 8, x = u * N, y = v * N * 1.15; let hh = 0;
      for (let row = Math.floor(y) - 1; row <= Math.floor(y) + 1; row++) {
        const off = (row % 2 + 2) % 2 * .5;
        for (let col = Math.floor(x - off) - 1; col <= Math.floor(x - off) + 1; col++) {
          const cx = col + off + .5, cy = row + .5, d = Math.hypot((x - cx), (y - cy) * 1.15), t = Math.abs(d - .5) / .14;
          if (t < 1) hh = Math.max(hh, Math.sqrt(1 - t * t) * (row % 2 ? .9 : 1));
        }
      }
      const c = .18 + hh * .75 + (sm(u, v) - .5) * .06;
      return { h: hh, c: [c, c, c * 1.02], r: hh > .05 ? .32 + (1 - hh) * .3 : .95 };
    }, { normal: 6, tile: .05 }); }
  // hair: fine strands along v
  { const s1 = noise2(81, 128), s2 = noise2(82, 16);
    T.hair = paint(128, 128, (u, v) => {
      const s = s1(u, v * .02), w = s2(u, v), hh = s * .8 + w * .2, c = .75 + s * .3;
      return { h: hh, c: [c, c, c], r: .45 + (1 - s) * .25 };
    }, { normal: 3, tile: .03 }); }
  // skin: faint pores only (normal and roughness)
  { const p = noise2(91, 128), m = noise2(92, 16);
    T.skin = paint(128, 128, (u, v) => ({ h: p(u, v) * .5 + m(u, v) * .5, r: .52 + m(u, v) * .12 }), { normal: .6, tile: .04, color: false }); }
  // leg wraps: linen bands wound diagonally, each band's edge overlapping the next
  { const lin = noise2(101, 64);
    T.wraps = paint(256, 256, (u, v) => {
      const s = (v * 5 + u * 1.6) % 1, edge = s < .08 ? s / .08 : 1, shade = .78 + .2 * edge - (s > .92 ? .1 : 0);
      const th = Math.sin(Math.PI * ((u * 60) % 1)) * .3, hh = edge * .7 + th * .2 + lin(u, v) * .1;
      return { h: hh, c: [shade, shade * .98, shade * .93], r: .9 };
    }, { normal: 3, tile: .25 }); }
  T.trim = trimTexture();
  T.shield = shieldTexture();
  return T;
}

// Embroidered trim band (tunic hem, cuffs, neckline): early Slavic geometric motifs on a cream ground —
// lozenges with a centre dot, small crosses between them and zigzag borders, worked in red, ochre and dark brown.
// u runs along the band (tile = one motif repeat, `tile` m), v across it (0..1 = the band's height).
function trimTexture() {
  const red = [.62, .14, .1], ochre = [.83, .6, .2], dark = [.24, .14, .08], cream = [.9, .84, .7];
  const set = paint(256, 64, (u, v) => {
    const x = u * 2 % 1, y = v; let c = cream, st = 0;
    if (y < .1 || y > .9) { c = dark; st = 1; }
    else if (y < .2 || y > .8) { const z = Math.abs(((x * 8 + (y < .5 ? 0 : .5)) % 1) - .5) * 2, yy = y < .5 ? (y - .1) / .1 : (.9 - y) / .1;
      if (Math.abs(z - yy) < .28) { c = red; st = 1; } }
    else { const dx = Math.abs(x - .5) * 2, dy = Math.abs(y - .5) / .3, d = dx * 1.4 + dy;
      if (d < .55) { c = d < .18 ? dark : d < .38 ? ochre : red; st = 1; }
      else if (d > .8 && dx > .82) { const cx = Math.abs((x + .5) % 1 - .5) * 2, cy = Math.abs(y - .5) / .3; if ((cx < .06 && cy < .5) || (cy < .12 && cx < .22)) { c = red; st = 1; } } }
    const stitch = Math.sin(Math.PI * ((u * 128) % 1)) * .5 + .5;
    return { h: st * (.6 + .4 * stitch), c: c.map(k => k * (.92 + .08 * stitch)), r: .85 };
  }, { normal: 2.5 });
  set.map.repeat.set(1, 1); set.normalMap.repeat.set(1, 1); set.roughnessMap.repeat.set(1, 1);
  return set;
}

// The round shield's face (UV = the disc mapped to the square): six planks, an ochre-red painted design (a band and a ring
// around the boss), weathered paint edges, and the wood grain under it.
function shieldTexture() {
  const g1 = noise2(111, 8), g2 = noise2(112, 64), wear = noise2(113, 24), r = mulberry(114), tone = Array.from({ length: 6 }, r);
  const S = 512;
  return paint(S, S, (u, v) => {
    const x = u * 2 - 1, y = v * 2 - 1, pl = Math.floor((x + 1) * 3), fx = (x + 1) * 3 - pl, seam = Math.min(fx, 1 - fx) < .015 ? 1 : 0;
    const d = fbm([g1, g2], u * .4 + pl * .13, v * .06) * 5, grain = Math.sin((u * 14 + d) * Math.PI * 2) * .5 + .5;
    const wood = .4 + tone[pl] * .12 + grain * .1, woodC = [wood * 1.15, wood * .82, wood * .52];
    const rr = Math.hypot(x, y), band = Math.abs(x) < .16 || (rr > .3 && rr < .42), worn = wear(u, v) > .72 || seam;
    const paintC = [.62, .17, .11], c = band && !worn ? paintC.map((k, i) => k * (.9 + grain * .1)) : woodC;
    return { h: grain * .3 - seam * .8 + (band && !worn ? .2 : 0), c: seam ? woodC.map(k => k * .45) : c, r: band && !worn ? .6 : .75 };
  }, { normal: 3 });
}

// Soft contact shadow under the feet: a radial gradient (alpha) on a small canvas.
export function contactShadowTexture() {
  const c = Object.assign(document.createElement('canvas'), { width: 128, height: 128 }), g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(40,28,16,.55)'); gr.addColorStop(.45, 'rgba(40,28,16,.28)'); gr.addColorStop(1, 'rgba(40,28,16,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
