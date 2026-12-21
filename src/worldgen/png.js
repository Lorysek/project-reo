// A small PNG encoder / decoder for the map layer files (8-bit grey or RGBA, no interlace); shared by the map editor, the game
// (world/landform.js reads layers-test/) and the Node tools (tools/bake/fromLayout.js).
// Our own, because a canvas premultiplies alpha: forest.png keeps birch density in A, and R/G/B must survive A = 0.
// The (de)compression is passed in, so the same code runs in the browser (CompressionStream) and in Node (zlib) for the baker.

const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes, start, end) {
  let c = 0xFFFFFFFF;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// image: { width, height, channels: 1 | 4, data: Uint8Array(width * height * channels) }; zlibDeflate: async Uint8Array → Uint8Array
export async function encodePng(image, zlibDeflate) {
  const { width: w, height: h, channels: ch, data } = image;
  const colorType = ch === 1 ? 0 : ch === 4 ? 6 : ch === 3 ? 2 : -1;
  if (colorType < 0) throw new Error(`PNG: ${ch} channels are not supported`);
  const stride = w * ch;
  // filter per row: pick Sub or Up by the smaller sum of absolute values (cheap heuristic, good for smooth paint)
  const raw = new Uint8Array(h * (stride + 1));
  for (let y = 0; y < h; y++) {
    const row = y * stride, prev = row - stride, o = y * (stride + 1);
    let sSub = 0, sUp = 0;
    for (let i = 0; i < stride; i++) {
      const v = data[row + i];
      const a = (v - (i >= ch ? data[row + i - ch] : 0)) & 255, b = (v - (y ? data[prev + i] : 0)) & 255;
      sSub += a < 128 ? a : 256 - a; sUp += b < 128 ? b : 256 - b;
    }
    const up = sUp < sSub;
    raw[o] = up ? 2 : 1;
    for (let i = 0; i < stride; i++) {
      const v = data[row + i];
      raw[o + 1 + i] = up ? v - (y ? data[prev + i] : 0) : v - (i >= ch ? data[row + i - ch] : 0);
    }
  }
  const idat = await zlibDeflate(raw);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const chunks = [['IHDR', ihdr], ['IDAT', idat], ['IEND', new Uint8Array(0)]];
  const size = 8 + chunks.reduce((s, [, d]) => s + 12 + d.length, 0);
  const out = new Uint8Array(size), odv = new DataView(out.buffer);
  out.set(SIG, 0);
  let p = 8;
  for (const [type, d] of chunks) {
    odv.setUint32(p, d.length);
    for (let i = 0; i < 4; i++) out[p + 4 + i] = type.charCodeAt(i);
    out.set(d, p + 8);
    odv.setUint32(p + 8 + d.length, crc32(out, p + 4, p + 8 + d.length));
    p += 12 + d.length;
  }
  return out;
}

// Decodes 8-bit grey, grey+alpha, RGB, RGBA or palette PNGs (what a paint program may write) without interlace.
// Returns { width, height, channels, data } in the file's own channel layout (palette → RGBA). Throws on anything else.
export async function decodePng(bytes, zlibInflate) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIG[i]) throw new Error('not a PNG file');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 8, w = 0, h = 0, depth = 0, colorType = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (p < bytes.length) {
    const len = dv.getUint32(p), type = String.fromCharCode(bytes[p + 4], bytes[p + 5], bytes[p + 6], bytes[p + 7]);
    const d = bytes.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = d[8]; colorType = d[9]; interlace = d[12]; }
    else if (type === 'PLTE') palette = d;
    else if (type === 'tRNS') trns = d;
    else if (type === 'IDAT') idat.push(d);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (depth !== 8) throw new Error(`PNG: bit depth ${depth} is not supported (save as 8-bit)`);
  if (interlace) throw new Error('PNG: interlaced files are not supported');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!ch) throw new Error(`PNG: colour type ${colorType} is not supported`);
  const joined = new Uint8Array(idat.reduce((s, d) => s + d.length, 0));
  let o = 0; for (const d of idat) { joined.set(d, o); o += d.length; }
  const raw = await zlibInflate(joined);
  const stride = w * ch, data = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, prev = row - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? data[row + i - ch] : 0, b = y ? data[prev + i] : 0, c = y && i >= ch ? data[prev + i - ch] : 0;
      let v = raw[src + i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      data[row + i] = v;
    }
  }
  if (colorType !== 3) return { width: w, height: h, channels: ch, data };
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const k = data[i];
    rgba[i * 4] = palette[k * 3]; rgba[i * 4 + 1] = palette[k * 3 + 1]; rgba[i * 4 + 2] = palette[k * 3 + 2];
    rgba[i * 4 + 3] = trns && k < trns.length ? trns[k] : 255;
  }
  return { width: w, height: h, channels: 4, data: rgba };
}

// Converts a decoded image to the layer's channel count: grey from the first channel (R), RGBA from grey / grey+alpha / RGB.
export function toChannels(img, channels) {
  if (img.channels === channels) return img.data;
  const n = img.width * img.height, out = new Uint8Array(n * channels), c = img.channels;
  for (let i = 0; i < n; i++) {
    if (channels === 1) out[i] = img.data[i * c];
    else {
      const g = img.data[i * c];
      out[i * 4] = g; out[i * 4 + 1] = c >= 3 ? img.data[i * c + 1] : g; out[i * 4 + 2] = c >= 3 ? img.data[i * c + 2] : g;
      out[i * 4 + 3] = c === 4 ? img.data[i * c + 3] : c === 2 ? img.data[i * c + 1] : 255;
    }
  }
  return out;
}

// Browser zlib through the Compression Streams API ('deflate' = the zlib format PNG uses).
async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
export const browserDeflate = bytes => pipe(bytes, new CompressionStream('deflate'));
export const browserInflate = bytes => pipe(bytes, new DecompressionStream('deflate'));
