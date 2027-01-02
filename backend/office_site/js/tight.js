// Reads a packed file that tools/tight.mjs wrote for the preview on a website. Only there: the office program sends the plain files.
export const BLOCK = 16384,
  MARK = 0x54484754; // no plain file begins like this: there it would be a list of 1.4 GB
/** buf: what came. Returns the file as it was. Each number is the one before it, or two in a straight line, plus a difference. */
export function loose(buf) {
  if (buf.byteLength < 12) return buf;
  const h = new Uint32Array(buf, 0, 3);
  if (h[0] !== MARK) return buf;
  const [, size, head] = h,
    n = Math.ceil((size - head) / BLOCK),
    plans = new Uint32Array(buf, 12, n),
    src = new Uint8Array(buf, 12 + 4 * n),
    out = new Uint8Array(size),
    dv = new DataView(out.buffer);
  out.set(src.subarray(0, head));
  for (let b = 0; b < n; b++) {
    const from = head + b * BLOCK,
      to = Math.min(size, from + BLOCK),
      wide = plans[b] & 7,
      twice = (plans[b] >> 3) & 1,
      back = plans[b] >>> 4 || Infinity,
      m = wide ? Math.floor((to - from) / wide) : 0;
    for (let i = 0; i < m; i++) {
      const p = from + i * wide,
        s = from + i;
      let d = src[s];
      for (let k = 1; k < wide; k++) d |= src[s + k * m] << (8 * k);
      if (wide === 1) {
        const a = p >= back ? out[p - back] : 0;
        out[p] = d + (twice ? 2 * a - (p >= 2 * back ? out[p - 2 * back] : a) : a);
      } else if (wide === 2) {
        const a = p >= back ? dv.getUint16(p - back, true) : 0;
        dv.setUint16(p, d + (twice ? 2 * a - (p >= 2 * back ? dv.getUint16(p - 2 * back, true) : a) : a), true);
      } else {
        const a = p >= back ? dv.getInt32(p - back, true) : 0;
        dv.setInt32(p, d + (twice ? 2 * a - (p >= 2 * back ? dv.getInt32(p - 2 * back, true) : a) : a), true);
      }
    }
    out.set(src.subarray(from + m * wide, to), from + m * wide);
  }
  return out.buffer;
}
