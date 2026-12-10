// Drawing a map view (shared by the minimap and the full map): the map image turned 45° like the isometric camera (screen
// right = world (x − z) / √2, screen down = world (x + z) / √2), the fog of the unexplored areas (parchment with a soft
// feathered edge), and the markers: settlement names, loot bags, nearby enemies and the hero's arrow. Names and markers
// show only in explored areas. view = { w, h (CSS px), cx, cz (world point at the centre), scale (px per world unit) }.
import { CONFIG } from '../config.js';
import { HALF, W } from '../world/constants.js';
import { getSettlements } from '../world/settlements.js';
import { EN, drawMask, explorationVersion, isExplored } from './exploration.js';
import { makeParchment } from './mapImage.js';

const R2 = Math.SQRT1_2;
export const LABEL_FONT = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';   // a calligraphic book face (no font files)

// screen position of a world point in a view, and back
export const toScreen = (v, x, z) => { const dx = x - v.cx, dz = z - v.cz; return [v.w / 2 + v.scale * (dx - dz) * R2, v.h / 2 + v.scale * (dx + dz) * R2]; };
export const toWorld = (v, X, Y) => { const u = (X - v.w / 2) / v.scale, w = (Y - v.h / 2) / v.scale; return [v.cx + (u + w) * R2, v.cz + (w - u) * R2]; };

export function createMapRenderer(image) {
  const M = CONFIG.map, K = M.colors;
  const parchment = makeParchment(256), fog = document.createElement('canvas'), mask = document.createElement('canvas');
  const FS = EN * 4; fog.width = fog.height = FS;
  let fogVersion = -1, fogT = 0;

  function rebuildFog() {   // parchment where unexplored; explored areas cut out through a blurred mask (the soft edge)
    drawMask(mask);
    const g = fog.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.clearRect(0, 0, FS, FS);
    g.fillStyle = g.createPattern(parchment, 'repeat'); g.fillRect(0, 0, FS, FS);
    g.globalCompositeOperation = 'destination-out'; g.filter = `blur(${(M.explore.feather * FS / W.size).toFixed(1)}px)`; g.imageSmoothingEnabled = true;
    g.drawImage(mask, 0, 0, FS, FS); g.filter = 'none'; g.globalCompositeOperation = 'source-over';
    fogVersion = explorationVersion();
  }
  // per frame: rebuild the fog layer when the explored area changed (at most every 0.25 s)
  function update(dt) { fogT -= dt; if (fogVersion !== explorationVersion() && (fogT <= 0 || fogVersion < 0)) { rebuildFog(); fogT = .25; } }

  // ctx: a 2D context whose canvas is v.w × v.h CSS px at `dpr`; m = { hero, enemies, bags, enemyRange, labelSize, labelFont?, small }
  function draw(ctx, v, dpr, m) {
    if (fogVersion < 0) rebuildFog();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = ctx.createPattern(parchment, 'repeat'); ctx.fillRect(0, 0, v.w, v.h);
    const s = v.scale * R2;   // world → screen, with the 45° turn
    ctx.setTransform(dpr * s, dpr * s, -dpr * s, dpr * s, dpr * (v.w / 2 - s * (v.cx - v.cz)), dpr * (v.h / 2 - s * (v.cx + v.cz)));
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(image.canvas, -HALF, -HALF, W.size, W.size);
    ctx.drawImage(fog, -HALF, -HALF, W.size, W.size);
    ctx.strokeStyle = 'rgba(74, 53, 32, .35)'; ctx.lineWidth = 1.5 / v.scale; ctx.strokeRect(-HALF, -HALF, W.size, W.size);   // the world's edge
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const inView = (X, Y, pad = 20) => X > -pad && Y > -pad && X < v.w + pad && Y < v.h + pad;
    // loot bags (explored areas), enemies (alive, within enemyRange of the hero)
    for (const b of m.bags) { if (!isExplored(b.x, b.z)) continue; const [X, Y] = toScreen(v, b.x, b.z); if (!inView(X, Y)) continue;
      ctx.beginPath(); ctx.arc(X, Y, m.small ? 2.6 : 3.4, 0, Math.PI * 2); ctx.fillStyle = K.loot; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(60, 40, 20, .8)'; ctx.stroke(); }
    for (const e of m.enemies) { if (!e.alive || Math.hypot(e.x - m.hero.x, e.z - m.hero.z) > m.enemyRange) continue; const [X, Y] = toScreen(v, e.x, e.z); if (!inView(X, Y)) continue;
      ctx.beginPath(); ctx.arc(X, Y, m.small ? 2.8 : 3.6, 0, Math.PI * 2); ctx.fillStyle = K.enemy; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(70, 14, 8, .85)'; ctx.stroke(); }
    // settlement names (explored only)
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const st of getSettlements()) { if (!isExplored(st.x, st.z)) continue; const [X, Y] = toScreen(v, st.x, st.z); if (!inView(X, Y, 80)) continue;
      ctx.font = m.labelFont ? `${m.labelSize}px ${m.labelFont}` : `italic 600 ${m.labelSize}px ${LABEL_FONT}`; ctx.lineWidth = Math.max(2.5, m.labelSize * .22); ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(239, 228, 200, .9)'; ctx.strokeText(st.name, X, Y - m.labelSize * .9); ctx.fillStyle = K.label; ctx.fillText(st.name, X, Y - m.labelSize * .9); }
    // the hero: an arrow along the facing direction (world (sin rot, cos rot))
    const H = m.hero, [hx, hy] = toScreen(v, H.x, H.z), fx = Math.sin(H.rot), fz = Math.cos(H.rot), a = Math.atan2((fx + fz) * R2, (fx - fz) * R2), r = m.small ? 7 : 9;
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(a);
    ctx.beginPath(); ctx.moveTo(r, 0); ctx.lineTo(-r * .7, r * .62); ctx.lineTo(-r * .35, 0); ctx.lineTo(-r * .7, -r * .62); ctx.closePath();
    ctx.fillStyle = K.hero; ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#FFF6E0'; ctx.stroke(); ctx.restore();
  }
  return { draw, update, parchment };
}
