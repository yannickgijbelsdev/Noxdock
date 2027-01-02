// What fills the ground floor: a café, a front desk, a lounge, a table to work at and a room for parcels, and the people there.
// They belong to the building. They are never agents: they are in no list, no count and no feed, have no name tag, and nothing
// they do touches a session. If a session's person has the same look, the one down here changes.
import { closed } from './hours.js';
import { logo } from './mark.js';
import { mossWall } from './moss.js';
import * as THREE from 'three';
import { GROUND as G } from './street.js';
import { Person } from './people.js';
import { PEOPLE } from './cast.js';

const F = G + 0.012,
  BACK = -7;
let seed = 41;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647),
  U = (a, b) => a + (b - a) * rnd();
/** Chairs: x, z, the way they face. The first two are at the front desk. */
const CHAIRS = [
  [8.45, -6.2, 0],
  [1.0, -2.2, Math.PI / 2],
  [2.4, -2.2, -Math.PI / 2],
  [4.0, -2.2, Math.PI / 2],
  [5.4, -2.2, -Math.PI / 2],
  [14.2, -5.55, 0],
  [15.5, -5.55, 0],
  [14.2, -3.55, Math.PI],
  [15.5, -3.55, Math.PI],
];

/** The furniture. tools: box, flat, mat and the materials of outside.js, and the group it goes into. */
export function furnish(g, { box, flat, mat, M, warm, T, name, makeChair }) {
  const m = {
      paint: mat('g-paint', { color: 0x32493f, roughness: 0.6 }, warm),
      green: mat('g-green', { color: 0x3a5549, normalMap: T.fabric_n, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.95 }, warm),
      rust: mat('g-rust', { color: 0xa2552f, normalMap: T.fabric_n, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.95 }, warm),
      rug: mat('g-rug', { color: 0xb3a68f, normalMap: T.rug_n, roughness: 1 }, warm),
      white: mat('g-white', { color: 0xe6e1d6, roughness: 0.55 }, warm),
      card: mat('g-card', { color: 0xa9825a, roughness: 0.95 }, warm),
      black: mat('g-black', { color: 0x16181a, roughness: 0.5 }, warm),
      leaf: mat('g-leaf', { color: 0x3c6a34, roughness: 0.5, side: THREE.DoubleSide }, warm, { leaf: true, vein: true }),
      crust: mat('g-crust', { color: 0xb87a3c, roughness: 0.75 }, warm),
      coffee: mat('g-coffee', { color: 0x2a140a, roughness: 0.25 }, warm),
      earth: mat('g-earth', { color: 0x2a1d14, roughness: 1 }, warm),
      books: ['5b2e2a', '2f4a5a', 'c2a15a', '3c5644', 'd8d0bf', '7a4a2c', '24303c'].map((c, i) => mat('g-book' + i, { color: parseInt(c, 16), roughness: 0.9 }, warm)),
    },
    { oak, inner, steel, lamp, wall } = M;
  const B = (k, x0, y0, z0, x1, y1, z1, s, t) => box(g, k, x0, F + y0, z0, x1, F + y1, z1, s, t),
    round = (k, x, y0, z, r0, r1, h, n = 28) => {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, n), k);
      o.position.set(x, F + y0 + h / 2, z);
      o.castShadow = o.receiveShadow = true;
      g.add(o);
      return o;
    },
    /** Noxdock: a box with round edges. puff: how far its sides bulge, as with a filled cushion. */
    soft = (k, x0, y0, z0, x1, y1, z1, r = 0.05, puff = 0, tilt = 0) => {
      const w = x1 - x0,
        h = y1 - y0,
        d = z1 - z0,
        b = new THREE.BoxGeometry(w, h, d, 12, 8, 14),
        p = b.attributes.position,
        uv = b.attributes.uv,
        n = b.attributes.normal,
        H = [w / 2, h / 2, d / 2];
      for (let i = 0; i < p.count; i++) {
        // corners close together at the edges, where it bends
        const q = [p.getX(i), p.getY(i), p.getZ(i)].map((v, a) => Math.sign(v) * H[a] * (1 - Math.max(0, 1 - Math.abs(v) / H[a]) ** 1.6)),
          c = q.map((v, a) => Math.max(-H[a] + r, Math.min(H[a] - r, v))),
          e = q.map((v, a) => v - c[a]),
          l = Math.hypot(...e) || 1,
          f = q.map((v, a) => Math.max(0, 1 - (v / H[a]) ** 2)),
          side = [n.getX(i), n.getY(i), n.getZ(i)];
        const o = c.map((v, a) => v + (e[a] / l) * r + side[a] * puff * f[(a + 1) % 3] ** 0.7 * f[(a + 2) % 3] ** 0.7);
        p.setXYZ(i, ...o);
        const a = Math.abs(side[0]) > 0.5 ? [2, 1] : Math.abs(side[1]) > 0.5 ? [0, 2] : [0, 1];
        uv.setXY(i, o[a[0]] * 2, o[a[1]] * 2);
      }
      const o = new THREE.Mesh(join(b), k);
      o.position.set((x0 + x1) / 2, F + (y0 + y1) / 2, (z0 + z1) / 2);
      o.rotation.z = tilt;
      o.castShadow = o.receiveShadow = true;
      g.add(o);
      return o;
    },
    lathe = (k, x, y, z, L, n = 28) => {
      const o = new THREE.Mesh(new THREE.LatheGeometry(L.map((q) => new THREE.Vector2(...q)), n), k);
      o.position.set(x, F + y, z);
      o.castShadow = o.receiveShadow = true;
      g.add(o);
      return o;
    },
    /** A cup with an inside and an ear. full: with coffee in it, on a saucer. */
    cup = (x, y, z, full = false, turn = 0.6) => {
      const up = full ? 0.008 : 0;
      if (full) lathe(m.white, x, y, z, [[0, 0.002], [0.04, 0.002], [0.066, 0.011], [0.064, 0.013], [0.036, 0.007], [0, 0.007]]);
      lathe(m.white, x, y + up, z, [[0, 0], [0.024, 0], [0.03, 0.012], [0.039, 0.045], [0.042, 0.068], [0.04, 0.069], [0.037, 0.046], [0.027, 0.014], [0, 0.01]], 22);
      if (full) lathe(m.coffee, x, y + up, z, [[0, 0.055], [0.038, 0.055]], 22).castShadow = false;
      const ear = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0042, 6, 14), m.white);
      ear.position.set(x + Math.cos(turn) * 0.048, F + y + up + 0.038, z - Math.sin(turn) * 0.048);
      ear.rotation.y = turn;
      g.add(ear);
    },
    picture = (w, h, x, y, z, draw) => {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = Math.round((512 * h) / w);
      draw(c.getContext('2d'), c.width, c.height);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat('g-print', { map: t, roughness: 0.8 }, warm));
      o.position.set(x, F + y, z);
      g.add(o);
    },
    // a soft dark spot where something stands on the floor
    dim = new THREE.MeshBasicMaterial({ map: spot(), color: 0, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    under = (x, z, w, d) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.35, d * 1.35).rotateX(-Math.PI / 2), dim);
      o.position.set(x, F + 0.012, z);
      o.renderOrder = 1;
      g.add(o);
      return o;
    },
    plant = (x, z, h, n) => {
      round(m.white, x, 0, z, 0.17, 0.23, 0.42);
      round(m.earth, x, 0.4, z, 0.21, 0.21, 0.015);
      const o = new THREE.Mesh(fronds(h, n), m.leaf);
      o.position.set(x, F + 0.41, z);
      o.castShadow = true;
      g.add(o);
      under(x, z, 0.8, 0.8);
    },
    pendant = (x, z, y = 2.15) => {
      B(inner, x - 0.006, y + 0.2, z - 0.006, x + 0.006, 3.68, z + 0.006);
      round(m.black, x, y, z, 0.17, 0.05, 0.2);
      round(lamp, x, y - 0.012, z, 0.13, 0.13, 0.012).castShadow = false;
    };

  // the end wall, on the inside
  B(wall, -0.4, 0, BACK, 0.06, 3.68, -0.36);
  // ---- the café
  B(oak, 0.9, 0, -5.2, 5.0, 1.04, -4.62, 1.6, true);
  B(m.black, 0.84, 1.04, -5.28, 5.06, 1.09, -4.54);
  under(2.95, -4.9, 4.4, 1);
  B(m.paint, 0.3, 0.1, BACK, 5.4, 0.9, -6.42);
  B(m.black, 0.3, 0, BACK, 5.4, 0.1, -6.48);
  for (let i = 1; i < 6; i++) B(m.black, 0.3 + i * 0.85 - 0.004, 0.11, -6.425, 0.3 + i * 0.85 + 0.004, 0.89, -6.417);
  for (let i = 0; i < 6; i++) B(steel, 0.3 + i * 0.85 + 0.3, 0.8, -6.42, 0.3 + i * 0.85 + 0.55, 0.812, -6.4);
  B(m.white, 0.3, 0.9, BACK, 5.4, 0.94, -6.38);
  B(m.white, 0.3, 0.94, BACK, 5.4, 2.5, BACK + 0.02);
  // Noxdock: the coffee machine: a round-edged body, groups with handles, steam pipes, a tray, a panel with lamps, and a grinder
  soft(steel, 1.46, 1.14, -6.93, 2.44, 1.42, -6.44, 0.035);
  soft(steel, 1.5, 0.99, -6.93, 2.4, 1.18, -6.68, 0.02);
  B(m.black, 1.52, 1.2, -6.442, 2.38, 1.3, -6.436);
  soft(m.black, 1.48, 0.95, -6.9, 2.42, 1.0, -6.38, 0.012);
  for (let i = 0; i < 17; i++) B(steel, 1.53 + i * 0.05, 1.0, -6.66, 1.545 + i * 0.05, 1.004, -6.41);
  for (const x of [1.72, 2.18]) {
    round(steel, x, 1.1, -6.52, 0.036, 0.042, 0.06, 20);
    round(m.black, x, 1.075, -6.52, 0.032, 0.037, 0.026, 20);
    const h = round(m.black, x, 1.08, -6.4, 0.011, 0.015, 0.15, 12);
    h.rotation.x = 1.42;
    for (const s of [-1, 1]) round(steel, x + s * 0.012, 1.055, -6.52, 0.004, 0.006, 0.022, 8);
    cup(x, 1.004, -6.52, false, 0.3);
    for (let i = 0; i < 3; i++) round(i ? m.white : lamp, x - 0.05 + i * 0.05, 1.245, -6.44, 0.008, 0.008, 0.01, 10).rotation.x = Math.PI / 2;
  }
  for (const s of [-1, 1]) {
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 0, 0], [s * 0.01, -0.03, 0.05], [s * 0.02, -0.12, 0.06], [s * 0.035, -0.2, 0.075]].map((q) => new THREE.Vector3(...q))), 14, 0.0055, 8), steel);
    pipe.position.set(1.95 + s * 0.44, F + 1.22, -6.45);
    g.add(pipe);
    round(m.black, 1.95 + s * 0.44, 1.2, -6.42, 0.017, 0.017, 0.03, 14).rotation.x = Math.PI / 2;
  }
  for (const z of [-6.9, -6.47]) round(steel, 1.95, 1.47 - 0.45, z, 0.006, 0.006, 0.9, 8).rotation.z = Math.PI / 2;
  for (let i = 0; i < 14; i++) cup(1.57 + (i % 7) * 0.125, 1.42, -6.8 + Math.floor(i / 7) * 0.2, false, i);
  soft(m.black, 2.7, 0.94, -6.82, 2.9, 1.26, -6.56, 0.03);
  round(m.black, 2.8, 1.0, -6.52, 0.03, 0.04, 0.03, 16);
  lathe(steel, 2.8, 1.26, -6.69, [[0.045, 0], [0.06, 0.02], [0.1, 0.17], [0.1, 0.2], [0.09, 0.212], [0, 0.216]], 24);
  for (const y of [1.62, 2.02]) {
    B(oak, 3.1, y, BACK, 5.3, y + 0.035, -6.72, 1.6);
    for (let x = 3.2; x < 5.2; x += U(0.11, 0.17)) rnd() < 0.5 ? cup(x, y + 0.035, -6.86, false, x * 7) : round(rnd() < 0.5 ? m.card : m.books[Math.floor(rnd() * 7)], x, y + 0.035, -6.86, 0.045, 0.045, U(0.14, 0.24), 16);
  }
  picture(1.5, 0.95, 1.95, 2.22, BACK + 0.03, (x, w, h) => {
    x.fillStyle = '#1d2321';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#efe6d2';
    x.font = '600 46px system-ui,sans-serif';
    if (!logo(x, 'white', 34, 26, 44)) x.fillText('Coffee bar', 34, 62);
    x.font = '30px system-ui,sans-serif';
    ['Espresso', 'Flat white', 'Cappuccino', 'Tea', 'Cake of the day'].forEach((t, i) => x.fillText(t, 34, 118 + i * 43));
  });
  // cakes on the counter, a till, cups
  B(m.white, 3.5, 1.09, -5.12, 4.6, 1.12, -4.7);
  for (let i = 0; i < 12; i++) {
    const x = 3.6 + (i % 6) * 0.17,
      z = -5.0 + Math.floor(i / 6) * 0.18,
      k = U(0.9, 1.1);
    if (i % 3 === 2) lathe(m.crust, x, 1.12, z, [[0.018, 0.012], [0.03, 0], [0.052, 0.004], [0.06, 0.02], [0.052, 0.038], [0.034, 0.044], [0.019, 0.034], [0.018, 0.012]], 22); // a ring
    else {
      lathe(m.books[i % 2 ? 4 : 5], x, 1.12, z, [[0, 0], [0.028, 0], [0.039, 0.042]], 18);
      lathe(i % 3 ? m.coffee : m.crust, x, 1.12, z, [[0.038, 0.04], [0.047 * k, 0.05], [0.044 * k, 0.065], [0.028, 0.08 * k], [0, 0.086 * k]], 18);
    }
  }
  B(m.black, 1.3, 1.09, -5.08, 1.56, 1.1, -4.88);
  B(m.black, 1.3, 1.14, -5.0, 1.56, 1.36, -4.98);
  for (let i = 0; i < 5; i++) cup(2.3 + i * 0.13, 1.09, -4.8, i < 2, i + 0.4);
  for (const x of [1.7, 2.95, 4.2]) pendant(x, -4.9);
  for (const x of [1.7, 4.7]) {
    round(m.white, x, 0.71, -2.2, 0.36, 0.36, 0.028, 40);
    round(inner, x, 0.02, -2.2, 0.025, 0.025, 0.69, 12);
    round(inner, x, 0, -2.2, 0.21, 0.2, 0.02);
    cup(x + 0.12, 0.738, -2.06, true);
    under(x, -2.2, 0.9, 0.9);
    pendant(x, -2.2, 2.3);
  }
  // ---- the front desk: a high front with a lower worktop behind it
  B(oak, 7.5, 0, -5.2, 11.1, 1.05, -5.06, 1.6);
  for (const x of [7.5, 11.0]) B(oak, x, 0, -5.9, x + 0.1, 1.05, -5.2, 1.6);
  B(m.white, 7.44, 1.05, -5.36, 11.16, 1.1, -5.0);
  B(m.white, 7.6, 0.71, -5.86, 11.0, 0.74, -5.2);
  B(lamp, 7.6, 0.02, -5.055, 11.0, 0.04, -5.045).castShadow = false;
  under(9.3, -5.4, 4, 1.1);
  for (const x of [8.45, 10.2]) {
    B(m.black, x - 0.29, 0.9, -5.44, x + 0.29, 1.24, -5.42);
    B(m.black, x - 0.03, 0.74, -5.42, x + 0.03, 1.0, -5.4);
    B(m.black, x - 0.21, 0.74, -5.76, x + 0.21, 0.752, -5.63);
  }
  round(m.white, 7.85, 1.1, -5.18, 0.05, 0.075, 0.2);
  {
    const o = new THREE.Mesh(fronds(0.42, 13), m.leaf);
    o.position.set(7.85, F + 1.28, -5.18);
    g.add(o);
  }
  // the wall behind it, of moss with the lit logo
  const moss = mossWall({ w: 6.3, h: 3.56, at: [-0.1, 0.62], size: [3.3, 0.7], name, mat: (k, o) => mat(k, o, warm) });
  moss.group.position.set(9.4, F + 1.84, -6.915);
  g.add(moss.group);
  // ---- the lounge: two sofas across a low table, on a rug
  flat(g, m.rug, 7.3, -3.95, 11.4, -1.35, F + 0.008, 1);
  for (const [x, s, k] of [[7.95, 1, m.green], [10.75, -1, m.rust]]) {
    const back = x - s * 0.36,
      X = (a, b) => [Math.min(a, b), Math.max(a, b)],
      [a0, a1] = X(x - s * 0.45, x + s * 0.42),
      [b0, b1] = X(back - s * 0.1, back + s * 0.12);
    // Noxdock: on legs, with filled cushions to sit on and lean against, and a small one in the corner
    for (const q of [a0 + 0.1, a1 - 0.1]) for (const z of [-3.48, -1.82]) round(oak, q, 0, z, 0.014, 0.022, 0.14, 14);
    soft(k, a0, 0.13, -3.6, a1, 0.3, -1.7, 0.04);
    const [c0, c1] = s > 0 ? [b1 - 0.04, a1 + 0.02] : [a0 - 0.02, b0 + 0.04];
    for (const z of [-3.43, -2.645]) soft(k, c0, 0.28, z, c1, 0.43, z + 0.775, 0.05, 0.018);
    soft(k, b0, 0.15, -3.6, b1, 0.76, -1.7, 0.07);
    for (const z of [-3.42, -2.64]) {
      const [e0, e1] = s > 0 ? [b1 - 0.05, b1 + 0.1] : [b0 - 0.1, b0 + 0.05];
      soft(k, e0, 0.42, z, e1, 0.83, z + 0.765, 0.06, 0.03, s * 0.14);
    }
    for (const z of [-3.64, -1.87]) soft(k, a0, 0.13, z, a1, 0.58, z + 0.2, 0.07);
    const p = soft(s > 0 ? m.rust : m.rug, x - 0.06 - s * 0.05, 0.44, -3.42, x + 0.06 - s * 0.05, 0.8, -3.04, 0.05, 0.03, s * 0.34);
    p.rotation.y = -s * 0.25;
    under(x, -2.65, 1.1, 2.2);
  }
  round(oak, 9.35, 0.36, -2.65, 0.42, 0.42, 0.035, 40);
  round(inner, 9.35, 0, -2.65, 0.16, 0.05, 0.36);
  under(9.35, -2.65, 1, 1);
  // magazines: a cover round pages
  for (const [i, y] of [[1, 0.396], [0, 0.42]]) {
    B(m.books[i], 9.16 + y * 0.1, y, -2.84, 9.4 + y * 0.1, y + 0.003, -2.66);
    B(m.white, 9.163 + y * 0.1, y + 0.003, -2.837, 9.397 + y * 0.1, y + 0.02, -2.663);
    B(m.books[i], 9.16 + y * 0.1, y + 0.02, -2.84, 9.4 + y * 0.1, y + 0.023, -2.66);
  }
  cup(9.55, 0.395, -2.48, true);
  // ---- a table to work at, a wall of books behind it
  B(oak, 13.4, 0.71, -5.05, 16.3, 0.75, -4.05, 1.6);
  for (const x of [13.6, 16.05]) B(inner, x, 0, -4.95, x + 0.05, 0.71, -4.15);
  under(14.85, -4.55, 3.1, 1.5);
  for (const [x, z, s] of [[14.2, -4.78, 1], [15.5, -4.32, -1]]) {
    B(steel, x - 0.16, 0.75, z - 0.11, x + 0.16, 0.765, z + 0.11);
    B(m.black, x - 0.16, 0.765, z + s * 0.12 - 0.006, x + 0.16, 0.98, z + s * 0.12 + 0.006);
  }
  for (const x of [14.1, 15.6]) pendant(x, -4.55, 1.95);
  B(oak, 13.1, 0, BACK, 13.14, 2.5, -6.68);
  B(oak, 16.9, 0, BACK, 16.94, 2.5, -6.68);
  for (let y = 0.06; y < 2.55; y += 0.4) {
    B(oak, 13.1, y, BACK, 16.94, y + 0.03, -6.68, 1.6);
    if (y < 2.3)
      for (let x = 13.18; x < 16.8; ) {
        if (rnd() < 0.09) {
          if (rnd() < 0.6) round(m.white, x + 0.12, y + 0.03, -6.84, 0.05, 0.075, U(0.12, 0.22), 18);
          x += 0.3;
          continue;
        }
        const w = U(0.022, 0.05);
        B(m.books[Math.floor(rnd() * 7)], x, y + 0.03, -6.92, x + w, y + U(0.2, 0.32), -6.75);
        x += w + 0.003;
      }
  }
  // two prints between the desk and the books
  for (const [x, a, b, c] of [[5.8, '#d9cdb8', '#33594d', '#c4672f']])
    picture(0.6, 0.85, x + 0.05, 1.75, BACK + 0.03, (q, w, h) => {
      q.fillStyle = a;
      q.fillRect(0, 0, w, h);
      q.fillStyle = b;
      q.beginPath();
      q.arc(w * 0.42, h * 0.62, w * 0.3, 0, 7);
      q.fill();
      q.fillStyle = c;
      q.fillRect(w * 0.5, h * 0.18, w * 0.27, h * 0.42);
    });
  plant(6.35, -6.55, 1.5, 17);
  plant(12.35, -6.55, 1.7, 19);
  plant(16.75, -0.85, 1.35, 16);
  plant(0.55, -0.8, 1.2, 15);
  // ---- parcels, behind the wall of the hall
  B(wall, 20.5, 0, -3.1, 23.28, 3.68, -3.0);
  for (const y of [0.1, 0.75, 1.4, 2.05]) {
    B(inner, 20.75, y, -2.98, 23.1, y + 0.03, -2.45);
    for (let x = 20.82; x < 22.85; ) {
      const w = U(0.2, 0.46);
      if (rnd() < 0.8 && x + w < 23.08) B(rnd() < 0.8 ? m.card : m.white, x, y + 0.03, -2.92, x + w, y + U(0.16, 0.52), -2.5);
      x += w + 0.05;
    }
  }
  for (const x of [20.75, 23.07]) for (const z of [-2.98, -2.48]) B(inner, x, 0, z, x + 0.03, 2.4, z + 0.03);
  under(21.9, -2.7, 2.6, 0.8);
  B(m.card, 22.3, 0, -1.7, 22.85, 0.4, -1.25);
  B(m.card, 22.36, 0.4, -1.64, 22.72, 0.66, -1.32);
  under(22.58, -1.48, 0.8, 0.7);

  const chairs = CHAIRS.map(([x, z, yaw], i) => {
    const o = makeChair(i ? [0.42, 0.4, 0.37] : null);
    o.position.set(x - Math.sin(yaw) * 0.03, F, z - Math.cos(yaw) * 0.03);
    o.rotation.y = yaw + Math.PI;
    o.userData.ac.forEach((v, k) => (v.copy ? v.copy(warm[k]) : 0));
    g.add(o);
    under(x, z, 0.62, 0.62);
    return o;
  });
  return { spot: dim, thin: moss.thin, light: (d) => moss.light(d) || chairs.forEach((o) => o.userData.ac.forEach((v, k) => v.copy(warm[k]))) };
}
function spot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d'),
    g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,.9)');
  g.addColorStop(0.55, 'rgba(0,0,0,.6)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
/** One skin: corners in the same place share their normal, so that no edge shows. */
function join(b) {
  b.computeVertexNormals();
  const p = b.attributes.position,
    n = b.attributes.normal,
    at = new Map();
  const key = (i) => `${Math.round(p.getX(i) * 4000)} ${Math.round(p.getY(i) * 4000)} ${Math.round(p.getZ(i) * 4000)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i),
      s = at.get(k) || [0, 0, 0];
    at.set(k, [s[0] + n.getX(i), s[1] + n.getY(i), s[2] + n.getZ(i)]);
  }
  for (let i = 0; i < p.count; i++) {
    const s = at.get(key(i)),
      l = Math.hypot(...s) || 1;
    n.setXYZ(i, s[0] / l, s[1] / l, s[2] / l);
  }
  return b;
}
/** Long bent leaves out of one pot. */
function fronds(h, n) {
  const P = [],
    I = [],
    W = []; // for the veins, see core.js
  for (let b = 0; b < n; b++) {
    const a = b * 2.39996,
      far = h * U(0.25, 0.55),
      up = h * U(0.65, 1),
      wide = h * U(0.035, 0.05),
      k = P.length / 3;
    for (let i = 0; i <= 8; i++) {
      const t = i / 8,
        r = far * t ** 1.7,
        y = up * (t - 0.32 * t ** 3),
        w = wide * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.8;
      for (const s of [-1, 0, 1]) P.push(Math.cos(a) * r - Math.sin(a) * w * s, y + Math.abs(s) * w * 0.45, Math.sin(a) * r + Math.cos(a) * w * s), W.push(t, s, (b * 0.618) % 1, 1);
      if (i) for (const s of [0, 1]) {
        const q = k + (i - 1) * 3 + s;
        I.push(q, q + 1, q + 3, q + 1, q + 4, q + 3);
      }
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  o.setAttribute('aVein', new THREE.Float32BufferAttribute(W, 4));
  o.setIndex(I);
  o.computeVertexNormals();
  return o;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  FRONT = 0,
  /** Who belongs here: looks, best first, and where. spots: a round. type: at a computer. */
  POSTS = [
    { who: ['Chef_Female_01'], at: [3.0, -5.75, FRONT], spots: [[3.0, -5.75, FRONT], [1.95, -5.95, Math.PI], [4.1, -5.75, FRONT]], does: ['idle', 'look', 'talk', 'idle2'] },
    { who: ['Business_Female_03', 'Business_Female_04', 'Business_Female_01'], at: [8.45, -6.2, FRONT], does: ['sit', 'sit', 'sitLook'], type: true, desk: true }, // Noxdock: at the front desk
  ],
  /** Noxdock: where customers wait: on the sofa, then at the long table. */
  PLACES = [
    { x: 10.75, z: -3.05, yaw: -Math.PI / 2, soft: true, by: [[9.98, -1.35]] },
    { x: 10.75, z: -2.24, yaw: -Math.PI / 2, soft: true, by: [[9.98, -1.35]] },
    { x: 14.2, z: -3.55, yaw: Math.PI, by: [[14.2, -2.6]] },
    { x: 15.5, z: -3.55, yaw: Math.PI, by: [[15.5, -2.6]] },
    { x: 14.2, z: -5.55, yaw: 0, by: [[12.9, -2.6], [12.9, -5.9]] },
    { x: 15.5, z: -5.55, yaw: 0, by: [[16.85, -2.6], [16.85, -5.9]] },
  ],
  DOORSTEP = [18.95, 1.35],
  HALL = [[18.95, -1.1], [17.0, -0.95]],
  DESK = [[12.3, -1.0], [12.3, -4.45], [9.35, -4.42]];
/** Noxdock: the receptionist, the chef, people who come to ask something, and customers whose ticket waits (office.py, lobby()). */
export class Staff {
  /** used: the looks people upstairs have, or are about to get. sim: for its way of walking and sitting. */
  constructor(lib, room, scene, used, sim) {
    Object.assign(this, { lib, room, scene, used, sim });
    this.people = [];
    this.guests = [];
    this.lobby = [];
    this.visit = 9; // seconds until somebody comes in to ask something
    this.on = false;
    this.next = 0;
    this.n = 0;
  }
  get all() {
    return [...this.people, ...this.guests].filter((o) => o.p);
  }
  look(post, but) {
    const used = this.used();
    for (const p of [...this.people, ...this.guests]) used.add(p.av);
    const free = (x) => !used.has(x) && x !== but;
    return post.who.find(free) || PEOPLE.find((x) => x.group === (post.desk ? 'business' : 'everyday') && free(x.id))?.id || PEOPLE.find((x) => x.group !== 'uniform' && free(x.id))?.id;
  }
  /** One after the other, long after the room is there: nobody waits for them. */
  async come() {
    if (this.came) return;
    this.came = true;
    for (const post of POSTS) {
      const o = { post, av: this.look(post), t: U(1, 6), k: 0, spd: 0, i: 900 + this.n++ };
      this.people.push(o);
      if (!o.av || !((await this.lib.load(o.av)) || this.lib.has(o.av))) continue;
      const p = this.body(o, ...post.at);
      p.play(post.does[0], { at: rnd(), fade: 0 });
      if (post.type) {
        p.keys = { p: V(post.at[0], G + 0.752, post.at[1] + 0.5), fwd: V(0, 0, 1), right: V(-1, 0, 0) };
        p.look.set(post.at[0], G + 1.08, -5.43);
        p.ikT = 1;
        p.lookT = 0.5;
        p.typing = true;
      }
    }
    this.here = true;
  }
  body(o, x, z, yaw) {
    const p = (o.p = new Person(this.lib, o.av, this.scene, this.room.probes));
    p.pos.set(x, G, z);
    p.setYaw(yaw);
    p.root.visible = this.on;
    return p;
  }
  gone(o) {
    this.guests = this.guests.filter((x) => x !== o);
    o.off = true;
    const p = o.p;
    if (!p) return;
    p.root.removeFromParent();
    p.mixer.stopAllAction();
    p.bare();
    for (const m of p.meshes) (m.material.dispose(), m.skeleton?.dispose());
    o.tag?.remove();
    o.cap?.geometry.dispose();
  }
  /** Who waits now. L: [{ id, kind, name, text }], in the order Noxdock gives them. */
  expect(L) {
    this.lobby = Array.isArray(L) ? L.slice(0, PLACES.length) : [];
  }
  async add(o, at) {
    o.i = 900 + this.n++;
    o.spd = 0;
    o.av = this.look({ who: [] });
    this.guests.push(o);
    if (!o.av || !((await this.lib.load(o.av)) || this.lib.has(o.av)) || o.off) return this.gone(o);
    this.body(o, ...at).play('idle', { at: rnd(), fade: 0 });
    o.run = o.ticket ? this.waits(o) : this.asks(o);
    if (o.ticket) this.onGuest?.(o);
  }
  *enter(o) {
    yield* this.sim.go(o, ...DOORSTEP);
    for (const q of HALL) yield* this.sim.go(o, ...q);
  }
  *leave(o) {
    for (const q of [...HALL].reverse()) yield* this.sim.go(o, ...q);
    yield* this.sim.go(o, ...DOORSTEP);
    yield* this.sim.go(o, o.side, 5.4);
  }
  /** Somebody with a question: to the desk, a talk with the receptionist, and out again. */
  *asks(o) {
    const S = this.sim,
      host = this.people.find((x) => x.post.desk)?.p;
    yield* this.enter(o);
    for (const q of DESK) yield* S.go(o, ...q);
    yield* S.face(o, Math.PI + 0.28);
    for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) {
      for (const me of [true, false]) {
        const t = U(3, 6);
        o.p.play(me ? 'talk' : 'listen', { fade: 0.5 });
        o.p.talking = me;
        if (host) {
          host.talking = !me;
          host.typing = !me && rnd() < 0.5;
          host.look.copy(o.p.pos).y += 1.55;
          host.lookT = 0.8;
        }
        yield* S.wait(t);
      }
    }
    o.p.talking = false;
    if (host) {
      host.talking = false;
      host.typing = true;
      host.look.set(8.45, G + 1.08, -5.43);
      host.lookT = 0.5;
    }
    o.p.play('wave', { fade: 0.4, loop: false });
    yield* S.wait(1.6);
    for (const q of DESK.slice(0, 2).reverse()) yield* S.go(o, ...q);
    yield* this.leave(o);
  }
  /** A customer takes a seat, and goes home once the ticket doesn't wait any more. */
  *waits(o) {
    const S = this.sim,
      s = o.place,
      p = o.p;
    if (o.walks) {
      yield* this.enter(o);
      for (const q of s.by) yield* S.go(o, ...q);
      const st = p.startFor(s.soft ? 'sofaDown' : 'sitDownL', s.x, s.z, s.yaw);
      yield* S.go(o, st.x, st.z);
      yield* S.face(o, st.yaw);
      yield* S.settle(o, st);
      p.move(s.soft ? 'sofaDown' : 'sitDownL', 1.15);
      while (p.mv) yield;
    }
    p.pos.x = s.x;
    p.pos.z = s.z;
    p.setYaw(s.yaw);
    o.seat = s;
    while (!o.done) {
      const c = s.soft ? ['sofa', 'sofa2', 'sofaLook'] : ['sit', 'sitLook', 'sitThink'],
        k = c[Math.floor(rnd() * 3)];
      p.play(p.C[k] ? k : c[0], { fade: 0.7, at: 0 });
      for (let t = 0; t < p.C[p.cur].dur * 0.95 && !o.done; t += yield);
    }
    p.move(s.soft ? 'sofaUp' : 'standUpL', 1.2);
    o.seat = null;
    while (p.mv) yield;
    p.play('idle', { fade: 0.25 });
    for (const q of [...s.by].reverse()) yield* S.go(o, ...q);
    yield* this.leave(o);
  }
  /** What the receptionist and the chef do next, once in a while. */
  turn(o) {
    const { post, p } = o;
    if (post.spots && rnd() < 0.5) {
      o.k = (o.k + 1) % post.spots.length;
      o.to = post.spots[o.k];
      return;
    }
    const c = post.does[Math.floor(rnd() * post.does.length)];
    p.play(p.C[c] ? c : post.does[0], { fade: 0.5 });
    if (!post.type) p.talking = /talk/i.test(c);
    o.t = U(6, 14);
  }
  go(o, dt) {
    const p = o.p,
      [x, z, yaw] = o.to,
      dx = x - p.pos.x,
      dz = z - p.pos.z,
      d = Math.hypot(dx, dz),
      near = d < 0.06,
      e = (((near ? yaw : Math.atan2(dx, dz)) - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    p.setYaw(p.yaw + Math.sign(e) * Math.min(Math.abs(e), 2.8 * dt));
    if (near) {
      p.play('idle', { fade: 0.3 });
      if (Math.abs(e) < 0.03) {
        o.to = null;
        o.t = U(4, 11);
      }
      return;
    }
    const v = Math.abs(e) > 0.5 ? 0 : Math.min(1.05, 0.25 + d * 1.5);
    o.spd += (v - o.spd) * Math.min(1, 5 * dt);
    const s = Math.min(d, o.spd * dt);
    p.pos.x += (dx / d) * s;
    p.pos.z += (dz / d) * s;
    if (o.spd > 0.12) p.play('walk', { fade: 0.25, rate: Math.max(0.55, o.spd / p.C.walk.speed) });
  }
  /** Brings who sits here in line with who waits. */
  count(seen) {
    const sits = this.guests.filter((o) => o.ticket);
    for (const o of sits) {
      const t = this.lobby.find((x) => x.id === o.ticket.id);
      if (t) o.ticket = t;
      else if (seen) o.done = true;
      else this.gone(o);
    }
    for (const t of this.lobby) {
      if (this.guests.some((o) => o.ticket?.id === t.id)) continue;
      const place = PLACES.find((s) => !this.guests.some((o) => o.place === s));
      if (!place) break;
      // whoever waited already when you came to look sits there; who comes later walks in
      const walks = seen && this.known;
      this.add({ ticket: t, name: t.name, place, walks, side: rnd() < 0.5 ? 9 : 24 }, walks ? [18.95, 5, Math.PI] : [place.x, place.z, place.yaw]);
    }
    this.known = true;
  }
  /** on: whether the ground floor can be seen at all. If not, nothing here costs anything. */
  update(dt, on, cam) {
    on &&= !closed();
    if (on !== this.on) {
      this.on = on;
      this.known = false;
      for (const o of this.all) o.p.root.visible = on;
    }
    if ((this.next -= dt) < 0) {
      this.next = 1;
      const used = this.used();
      for (const o of this.people)
        if (o.p && !o.want && used.has(o.av)) {
          const id = this.look(o.post, o.av);
          if (id) {
            o.want = id;
            this.lib.load(id).then((ok) => {
              if (this.people.includes(o) && (ok || this.lib.has(id))) {
                o.p.wear(id);
                o.av = id;
                o.p.root.visible = this.on;
              }
              o.want = null;
            });
          }
        }
      if (this.here) this.count(on);
    }
    if (!on || dt <= 0) return;
    if (this.here && (this.visit -= dt) < 0) {
      this.visit = U(25, 60);
      if (!this.guests.some((o) => !o.ticket)) this.add({ side: rnd() < 0.5 ? 9 : 24 }, [rnd() < 0.5 ? 13 : 23.5, 5.4, 0]);
    }
    for (const o of this.all) {
      if (o.run) {
        if (o.run.next(o.ran ? dt : undefined).done) {
          this.gone(o);
          continue;
        }
        o.ran = true;
      } else if (o.to) this.go(o, dt);
      else if (o.post && (o.t -= dt) < 0) this.turn(o);
      o.p.update(dt);
      o.p.post(dt, o.p.pos.distanceTo(cam) < 9);
      o.p.light();
    }
  }
}
