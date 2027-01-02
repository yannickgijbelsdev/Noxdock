// What fills the ground floor: a café, a front desk, a lounge, a table to work at and a room for parcels, and the people there.
// They belong to the building. They are never agents: they are in no list, no count and no feed, have no name tag, and nothing
// they do touches a session. If a session's person has the same look, the one down here changes.
import { logo } from './mark.js';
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
      green: mat('g-green', { color: 0x32493f, roughness: 0.95 }, warm),
      rust: mat('g-rust', { color: 0x9a4f30, roughness: 0.95 }, warm),
      rug: mat('g-rug', { color: 0xb3a68f, roughness: 1 }, warm),
      white: mat('g-white', { color: 0xe6e1d6, roughness: 0.55 }, warm),
      card: mat('g-card', { color: 0xa9825a, roughness: 0.95 }, warm),
      black: mat('g-black', { color: 0x16181a, roughness: 0.5 }, warm),
      leaf: mat('g-leaf', { color: 0x3c6a34, roughness: 0.7, side: THREE.DoubleSide }, warm),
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
    /** A cushion: a box with soft edges. */
    soft = (k, x0, y0, z0, x1, y1, z1, r = 0.05) => {
      const w = x1 - x0 - 2 * r,
        h = y1 - y0 - 2 * r,
        s = new THREE.Shape();
      s.moveTo(-w / 2, -h / 2);
      s.lineTo(w / 2, -h / 2);
      s.lineTo(w / 2, h / 2);
      s.lineTo(-w / 2, h / 2);
      const o = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - 2 * r, bevelSize: r, bevelThickness: r, bevelSegments: 4, steps: 1 }), k);
      o.position.set((x0 + x1) / 2, F + (y0 + y1) / 2, z0 + r);
      o.castShadow = o.receiveShadow = true;
      g.add(o);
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
  B(m.green, 0.3, 0, BACK, 5.4, 0.9, -6.42);
  B(m.white, 0.3, 0.9, BACK, 5.4, 0.94, -6.38);
  B(m.white, 0.3, 0.94, BACK, 5.4, 2.5, BACK + 0.02);
  // the coffee machine: a body, a top for cups, two groups with handles, and a grinder
  B(steel, 1.5, 1.0, -6.88, 2.4, 1.36, -6.52);
  B(m.black, 1.55, 0.94, -6.85, 2.35, 1.0, -6.45);
  B(steel, 1.46, 1.36, -6.92, 2.44, 1.4, -6.42);
  for (const x of [1.72, 2.18]) {
    round(m.black, x, 1.2, -6.45, 0.035, 0.04, 0.08, 16);
    B(oak, x - 0.012, 1.215, -6.42, x + 0.012, 1.24, -6.28);
  }
  for (let i = 0; i < 14; i++) round(m.white, 1.56 + (i % 7) * 0.13, 1.4 + (i > 6 ? 0.075 : 0), -6.76 + (i % 2) * 0.13, 0.03, 0.042, 0.07, 14);
  B(m.black, 2.7, 0.94, -6.8, 2.88, 1.28, -6.55);
  round(steel, 2.79, 1.28, -6.68, 0.06, 0.095, 0.2, 18);
  for (const y of [1.62, 2.02]) {
    B(oak, 3.1, y, BACK, 5.3, y + 0.035, -6.72, 1.6);
    for (let x = 3.2; x < 5.2; x += U(0.11, 0.17)) rnd() < 0.5 ? round(m.white, x, y + 0.035, -6.86, 0.035, 0.045, U(0.07, 0.1), 14) : round(rnd() < 0.5 ? m.card : m.books[Math.floor(rnd() * 7)], x, y + 0.035, -6.86, 0.045, 0.045, U(0.14, 0.24), 16);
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
  for (let i = 0; i < 7; i++) round(i % 3 ? m.card : m.rust, 3.62 + i * 0.145, 1.12, -4.92 + (i % 2) * 0.09, 0.055, 0.05, U(0.045, 0.08), 16);
  B(m.black, 1.3, 1.09, -5.08, 1.56, 1.1, -4.88);
  B(m.black, 1.3, 1.14, -5.0, 1.56, 1.36, -4.98);
  for (let i = 0; i < 5; i++) round(m.white, 2.3 + i * 0.12, 1.09, -4.8, 0.03, 0.042, 0.07, 14);
  for (const x of [1.7, 2.95, 4.2]) pendant(x, -4.9);
  for (const x of [1.7, 4.7]) {
    round(m.white, x, 0.71, -2.2, 0.36, 0.36, 0.028, 40);
    round(inner, x, 0.02, -2.2, 0.025, 0.025, 0.69, 12);
    round(inner, x, 0, -2.2, 0.21, 0.2, 0.02);
    round(m.white, x + 0.12, 0.738, -2.06, 0.03, 0.042, 0.07, 14);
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
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.57), new THREE.MeshBasicMaterial({ map: name, transparent: true, depthWrite: false, color: 0xfff2dc }));
  sign.position.set(9.3, F + 2.4, -6.9);
  sign.renderOrder = 1;
  g.add(sign);
  // ---- the lounge: two sofas across a low table, on a rug
  flat(g, m.rug, 7.3, -3.95, 11.4, -1.35, F + 0.008, 1);
  for (const [x, s, k] of [[7.95, 1, m.green], [10.75, -1, m.rust]]) {
    const back = x - s * 0.36,
      X = (a, b) => [Math.min(a, b), Math.max(a, b)],
      [a0, a1] = X(x - s * 0.45, x + s * 0.42),
      [b0, b1] = X(back - s * 0.1, back + s * 0.12);
    soft(k, a0, 0.12, -3.6, a1, 0.3, -1.7);
    for (const z of [-3.44, -2.63]) soft(k, a0 + 0.06, 0.28, z, a1, 0.43, z + 0.78);
    soft(k, b0, 0.2, -3.6, b1, 0.82, -1.7);
    for (const z of [-3.62, -1.86]) soft(k, a0, 0.2, z, a1, 0.6, z + 0.18);
    under(x, -2.65, 1.1, 2.2);
  }
  round(oak, 9.35, 0.36, -2.65, 0.42, 0.42, 0.035, 40);
  round(inner, 9.35, 0, -2.65, 0.16, 0.05, 0.36);
  under(9.35, -2.65, 1, 1);
  B(m.books[1], 9.2, 0.396, -2.8, 9.45, 0.42, -2.62);
  round(m.white, 9.55, 0.396, -2.52, 0.03, 0.042, 0.07, 14);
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
  return { spot: dim, thin: [sign], light: () => chairs.forEach((o) => o.userData.ac.forEach((v, k) => v.copy(warm[k]))) };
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
/** Long bent leaves out of one pot. */
function fronds(h, n) {
  const P = [],
    I = [];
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
      for (const s of [-1, 0, 1]) P.push(Math.cos(a) * r - Math.sin(a) * w * s, y + Math.abs(s) * w * 0.45, Math.sin(a) * r + Math.cos(a) * w * s);
      if (i) for (const s of [0, 1]) {
        const q = k + (i - 1) * 3 + s;
        I.push(q, q + 1, q + 3, q + 1, q + 4, q + 3);
      }
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  o.setIndex(I);
  o.computeVertexNormals();
  return o;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z),
  FRONT = 0,
  /** Who is there: looks, best first, and where. seat: on a chair or sofa. walk: the round of the caretaker. */
  POSTS = [
    { who: ['Business_Female_04', 'Business_Female_01', 'Business_Female_03'], at: [8.45, -6.2, FRONT], seat: 'sit', type: true, does: ['sit', 'sit', 'sitLook'] },
    { who: ['Business_Male_07', 'Business_Male_04', 'Business_Male_02'], at: [10.2, -6.25, FRONT], does: ['idle', 'look', 'phone', 'idle2', 'talk'] },
    { who: ['Chef_Female_01'], at: [3.0, -5.75, FRONT], spots: [[3.0, -5.75, FRONT], [1.95, -5.95, Math.PI], [4.1, -5.75, FRONT]], does: ['idle', 'look', 'talk', 'idle2'] },
    { who: ['Wood_Male_01', 'Gardener_Male_01', 'Female_Adult_17'], at: [11.95, -5.9, FRONT], spots: [[11.95, -5.9, Math.PI], [11.95, -1.0, FRONT], [6.35, -1.0, FRONT], [6.35, -3.95, Math.PI]], round: true, does: ['idle', 'look', 'think'] },
    { who: ['Business_Male_03', 'Male_Adult_03', 'Male_Adult_07'], at: [8.02, -2.25, Math.PI / 2], seat: 'sofa', does: ['sofa', 'sofa2'] },
    { who: ['Female_Adult_11', 'Female_Adult_07', 'Female_Adult_13'], at: [4.0, -2.2, Math.PI / 2], seat: 'sit', does: ['sitTalk', 'sitLook', 'sit'] },
    { who: ['Male_Adult_17', 'Male_Adult_20', 'Male_Adult_18'], at: [5.4, -2.2, -Math.PI / 2], seat: 'sit', does: ['sit', 'sitTalk', 'sitThink'] },
    { who: ['Female_Adult_03', 'Female_Adult_12', 'Female_Adult_08'], at: [14.2, -5.55, FRONT], seat: 'sit', type: true, does: ['sit', 'sit', 'sitThink'] },
  ];
export class Staff {
  /** used: the looks people upstairs have, or are about to get. */
  constructor(lib, room, scene, used) {
    Object.assign(this, { lib, room, scene, used });
    this.people = [];
    this.on = false;
    this.t = 0;
    this.next = 0;
  }
  look(post, but) {
    const used = this.used();
    for (const p of this.people) used.add(p.p ? p.want || p.av : '');
    return post.who.find((x) => !used.has(x) && x !== but) || PEOPLE.find((x) => x.group === 'business' && !used.has(x.id))?.id;
  }
  /** One after the other, long after the room is there: nobody waits for them. */
  async come(many) {
    while (this.people.length < Math.min(many, POSTS.length)) {
      const post = POSTS[this.people.length],
        o = { post, av: this.look(post), t: U(1, 6), k: 0, spd: 0 };
      this.people.push(o);
      if (!o.av || !((await this.lib.load(o.av)) || this.lib.has(o.av))) continue;
      const p = (o.p = new Person(this.lib, o.av, this.scene, this.room.probes));
      p.pos.set(post.at[0], G, post.at[1]);
      p.setYaw(post.at[2]);
      p.play(post.does[0], { at: rnd(), fade: 0 });
      if (post.type) {
        p.keys = { p: V(post.at[0], G + 0.752, post.at[1] + 0.5), fwd: V(0, 0, 1), right: V(-1, 0, 0) };
        p.ikT = 1;
        p.typing = true;
      }
      p.root.visible = this.on;
    }
  }
  /** What to do next, once in a while. */
  turn(o) {
    const { post, p } = o;
    if (post.spots && (post.round || rnd() < 0.5)) {
      o.k = (o.k + 1) % post.spots.length;
      o.to = post.spots[o.k];
      return;
    }
    const c = post.does[Math.floor(rnd() * post.does.length)];
    p.play(p.C[c] ? c : post.does[0], { fade: 0.5 });
    p.talking = /talk/i.test(c);
    if (post.type) p.ikT = (p.typing = c === 'sit') ? 1 : 0;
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
  /** on: whether the ground floor can be seen at all. If not, nothing here costs anything. */
  update(dt, on, cam) {
    if (on !== this.on) {
      this.on = on;
      for (const o of this.people) if (o.p) o.p.root.visible = on;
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
    }
    if (!on || dt <= 0) return;
    for (const o of this.people) {
      if (!o.p) continue;
      if (o.to) this.go(o, dt);
      else if ((o.t -= dt) < 0) this.turn(o);
      o.p.update(dt);
      o.p.post(dt, o.p.pos.distanceTo(cam) < 9);
      o.p.light();
    }
  }
}
