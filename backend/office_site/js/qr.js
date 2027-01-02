// A QR code for one short address: always version 5 with error correction L, which holds 106 letters. Written after ISO/IEC 18004.
const N = 37,
  DATA = 108,
  EC = 26;
const EXP = [],
  LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function correction(data) {
  let g = [1];
  for (let i = 0; i < EC; i++) g = [...g, 0].map((x, k) => x ^ mul(g[k - 1] || 0, EXP[i]));
  const r = [...data, ...Array(EC).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = r[i];
    if (f) g.forEach((x, k) => (r[i + k] ^= mul(x, f)));
  }
  return r.slice(data.length);
}
const MASK = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((y >> 1) + Math.floor(x / 3)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
/** How hard a pattern is to read: long runs, blocks of one colour, false corners, too dark or too light. */
function cost(m) {
  let c = 0,
    dark = 0;
  const lines = [...m.map((r) => r.join('')), ...m.map((_, x) => m.map((r) => r[x]).join(''))];
  for (const l of lines) {
    for (const r of l.match(/0{5,}|1{5,}/g) || []) c += r.length - 2;
    for (const p of ['10111010000', '00001011101']) for (let i = l.indexOf(p); i >= 0; i = l.indexOf(p, i + 1)) c += 40;
  }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      dark += m[y][x];
      if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) c += 3;
    }
  return c + Math.floor(Math.abs((dark / N / N) * 100 - 50) / 5) * 10;
}
/** Rows of 0 and 1. */
export function qr(text) {
  const b = [...new TextEncoder().encode(text)];
  if (b.length > DATA - 2) throw new Error('Too long for this code');
  let bits = `0100${b.length.toString(2).padStart(8, '0')}${b.map((x) => x.toString(2).padStart(8, '0')).join('')}0000`;
  const words = bits.match(/.{8}/g).map((x) => parseInt(x, 2));
  for (let i = 0; words.length < DATA; i++) words.push(i % 2 ? 0x11 : 0xec);
  bits = [...words, ...correction(words)].map((x) => x.toString(2).padStart(8, '0')).join('') + '0'.repeat(7);
  const m = Array.from({ length: N }, () => Array(N).fill(null));
  const square = (cx, cy, r, f) => {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (m[cy + y]?.[cx + x] !== undefined) m[cy + y][cx + x] = f(Math.max(Math.abs(x), Math.abs(y)));
  };
  for (const [x, y] of [[3, 3], [N - 4, 3], [3, N - 4]]) square(x, y, 4, (d) => (d === 2 || d === 4 ? 0 : 1));
  square(30, 30, 2, (d) => (d === 1 ? 0 : 1));
  for (let i = 8; i < N - 8; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  // the places for the format, filled in per mask
  const A = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]],
    B = [...Array.from({ length: 8 }, (_, i) => [N - 1 - i, 8]), ...Array.from({ length: 7 }, (_, i) => [8, N - 7 + i])];
  for (const [x, y] of [...A, ...B]) m[y][x] = 0;
  m[N - 8][8] = 1;
  const free = [];
  for (let x = N - 1, up = true; x > 0; x -= 2, up = !up) {
    if (x === 6) x--;
    for (let i = 0; i < N; i++) for (const k of [x, x - 1]) if (m[up ? N - 1 - i : i][k] === null) free.push([k, up ? N - 1 - i : i]);
  }
  let best = null;
  MASK.forEach((f, n) => {
    const t = m.map((r) => [...r]);
    free.forEach(([x, y], i) => (t[y][x] = +bits[i] ^ (f(x, y) ? 0 : 1)));
    let d = (0b01000 | n) << 10; // 01: correction L
    const head = d;
    for (let i = 14; i >= 10; i--) if ((d >> i) & 1) d ^= 0x537 << (i - 10);
    const v = (head | d) ^ 0x5412;
    for (const l of [A, B]) l.forEach(([x, y], i) => (t[y][x] = (v >> i) & 1));
    const c = cost(t);
    if (!best || c < best.c) best = { c, t };
  });
  return best.t;
}
/** As a picture, always dark on white: many phones can't read it the other way round. */
export function picture(text) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', `-4 -4 ${N + 8} ${N + 8}`);
  s.setAttribute('shape-rendering', 'crispEdges');
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', 'Code for your phone');
  p.setAttribute('d', qr(text).flatMap((r, y) => r.map((v, x) => (v ? `M${x} ${y}h1v1h-1z` : ''))).join(''));
  s.append(p);
  return s;
}
