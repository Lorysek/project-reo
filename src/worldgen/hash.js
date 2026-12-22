// Hashes that are the same in Node and in the browser (cyrb53, 53 bits → 14 hex digits): of texts (the configuration) and of files (a region's checksum).
const start = seed => [0xdeadbeef ^ seed, 0x41c6ce57 ^ seed];
const end = (a, b) => {
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(16).padStart(14, '0');
};
export function hashText(s, seed = 0) {
  let [a, b] = start(seed);
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return end(a, b);
}
// by 32-bit little-endian words, then the bytes left; the length is mixed in
export function hashBytes(u8, seed = 0) {
  let [a, b] = start(seed ^ u8.length); const n = u8.length >> 2, w = u8.byteOffset & 3 ? new Uint32Array(u8.slice(0, n * 4).buffer) : new Uint32Array(u8.buffer, u8.byteOffset, n);
  for (let i = 0; i < n; i++) { const c = w[i]; a = Math.imul(a ^ c, 2654435761); a = a << 13 | a >>> 19; b = Math.imul(b ^ c, 1597334677); b = b << 11 | b >>> 21; }
  for (let i = n * 4; i < u8.length; i++) { a = Math.imul(a ^ u8[i], 2654435761); b = Math.imul(b ^ u8[i], 1597334677); }
  return end(a, b);
}
