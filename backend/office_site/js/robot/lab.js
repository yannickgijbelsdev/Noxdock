// Noxdock: the server room. In the model this was an electronics lab; room.js leaves its furniture out and the racks stand where the
// benches stood, so that the ways to walk stay the same. What the servers and their screens show is decoration.
import * as THREE from 'three';
import { logo } from '../mark.js';
const V = THREE.Vector3;
/** Floor-plan metres, as in nav.js: the rack with the keyboard, and the low racks in the middle. */
export const BENCH = { x: 19.7, y: 4.05, h: 0.98 },
  TABLE = { x: 20.3, y: 1.745, h: 1.0 },
  /** x, y and the way to face: at the keyboard, and in front of the screen in the middle. */
  SPOT = [BENCH.x, BENCH.y - 0.68, 0, 1],
  PROBE = [TABLE.x, TABLE.y - 0.78, 0, 1];
const RW = 0.6, // one rack
  RH = 2.08,
  RD = 0.66,
  W = 1024, // one picture for everything that lights up: four kinds of racks, two screens
  H = 1216,
  FACE = [248, 896],
  SCREEN = { keys: [0, 904, 480, 300], wall: [488, 904, 528, 300] };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d),
  F = (c, s, w = 600) => (c.font = `${w} ${s}px ui-monospace, Menlo, Consolas, monospace`),
  half = Math.PI / 2,
  rnd = (n) => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
/** From top to bottom: what is in each kind of rack. sw: switch, pp: patch panel, s1/s2: server, st: disks, ups, no: cover. */
const RACKS = [
  ['pp', 'sw', 'pp', 'sw', 'no', 's1', 's1', 's1', 's1', 's2', 's2', 's2', 'no', 'st', 'st', 'ups'],
  ['sw', 'no', 's2', 's2', 's2', 's2', 's2', 's2', 'no', 's1', 's1', 's1', 's1', 'no', 'ups'],
  ['sw', 's1', 's1', 'no', 'st', 'st', 'st', 'st', 'st', 'no', 's2', 's2', 'ups'],
  ['pp', 'sw', 's2', 's2', 'no', 's2', 's2', 'KEYS', 's1', 's1', 's1', 's1', 's2', 's2', 'ups'],
];
const SIZE = { sw: 28, pp: 28, s1: 28, s2: 56, st: 84, no: 28, ups: 84 };
export class Lab {
  constructor(things) {
    this.T = things;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    this.c = cv.getContext('2d');
    this.t = new THREE.CanvasTexture(cv);
    this.t.colorSpace = THREE.SRGBColorSpace;
    this.t.anisotropy = 8;
    this.leds = [];
    this.still = this.fronts();
    this.P = [];
    this.N = [];
    this.U = [];
    // along the north wall, and along the east wall
    for (let i = 0; i < 6; i++) this.rack(18.46 + i * 0.62, -4.05, 0, i === 2 ? 3 : [0, 1, 3, 2, 1, 0][i]);
    for (let i = 0; i < 5; i++) this.rack(22.2, -(0.98 + i * 0.62), -Math.PI / 2, [2, 1, 0, 1, 2][i]);
    this.shell();
    this.keys();
    this.middle();
    this.tray();
    const g = new THREE.BufferGeometry();
    for (const [n, L, k] of [['position', this.P, 3], ['normal', this.N, 3], ['uv', this.U, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(L, k));
    this.face = new THREE.Mesh(
      g,
      new THREE.MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.32, metalness: 0.2, emissive: 0xffffff, emissiveMap: this.t, emissiveIntensity: 1.1, envMapIntensity: 0.45 }),
    );
    things.scene.add(this.face);
    this.sign();
    this.film();
    things.pick('bench', BENCH.x, 1.2, -BENCH.y + 0.12, 0.6, 0.9, 0.5);
    things.pick('hood', 20, 1.1, -4.4, 3.8, 2.1, 0.66);
    things.pick('hood', 22.53, 1.1, -2.2, 0.66, 2.1, 3.1);
    things.pick('probe', TABLE.x, 0.85, -TABLE.y, 1.6, 1.7, 0.7);
    this.draw(0, false);
  }
  /** A clean floor of tiles and clean walls: the baked ones still have the shadows of the benches. */
  shell() {
    const T = this.T,
      g = T.group(20.3, -2.4, 1.3),
      cv = document.createElement('canvas'),
      tile = 0.6;
    cv.width = cv.height = 256;
    const c = cv.getContext('2d');
    c.fillStyle = '#8d9296';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = rnd(i) < 0.5 ? 'rgba(255,255,255,.16)' : 'rgba(40,50,60,.1)';
      c.fillRect(rnd(i + 0.3) * 256, rnd(i + 0.6) * 256, 2, 2);
    }
    c.strokeStyle = '#50565b';
    c.lineWidth = 3;
    c.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.repeat.set(4.82 / tile, 4.7 / tile);
    const wall = T.mat(g, { color: 0xb0afaa, roughness: 0.9 }),
      put = (m) => (m.castShadow = false);
    put(T.add(g, new THREE.PlaneGeometry(4.82, 4.7), T.mat(g, { map: t, roughness: 0.45 }), 20.48 - 20.3, 0.006, 0.01, -half));
    put(T.add(g, new THREE.PlaneGeometry(4.84, 2.92), wall, 20.48 - 20.3, 1.46, -4.735 + 2.4));
    put(T.add(g, new THREE.PlaneGeometry(4.7, 2.92), wall, 22.885 - 20.3, 1.46, 0.02, 0, -half));
    T.fuse(g);
  }
  /** A flat piece of the picture on the front of something. a: part of the picture, ry: the way it faces. */
  quad(x, y, z, w, h, ry, [ax, ay, aw, ah]) {
    const c = Math.cos(ry),
      s = Math.sin(ry);
    for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
      this.P.push(x + u * w * c, y + v * h, z - u * w * s);
      this.N.push(s, 0, c);
      this.U.push((ax + (u + 0.5) * aw) / W, 1 - (ay + (0.5 - v) * ah) / H);
    }
  }
  /** x and z: the middle of its front. */
  rack(x, z, ry, kind) {
    const T = this.T,
      g = T.group(x + Math.sin(ry) * 0.25, z + Math.cos(ry) * 0.25, 1.2),
      body = T.mat(g, { color: 0x1a1d20, roughness: 0.48, metalness: 0.4 }),
      rail = T.mat(g, { color: 0x31363b, roughness: 0.36, metalness: 0.7 }),
      line = (this.blue ??= new THREE.MeshStandardMaterial({ color: 0x0a1020, emissive: 0x5f93ff, emissiveIntensity: 1.5 }));
    g.rotation.y = ry;
    const f = -0.25; // the light is measured in front of the rack, or it would stand in its own dark
    T.add(g, box(RW, RH - 0.05, RD - 0.03), body, 0, RH / 2 + 0.02, f - RD / 2 - 0.015);
    T.add(g, box(RW, 0.05, RD), rail, 0, RH, f - RD / 2);
    T.add(g, box(RW, 0.045, RD), rail, 0, 0.045, f - RD / 2);
    for (const s of [-1, 1]) T.add(g, box(0.03, RH - 0.05, 0.03), rail, s * (RW / 2 - 0.015), RH / 2 + 0.02, f);
    const l = T.add(g, box(RW - 0.1, 0.009, 0.006), line, 0, RH, f + 0.002);
    l.castShadow = false;
    T.fuse(g);
    this.quad(x, RH / 2 + 0.02, z - 0, 0.54, 1.95, ry, [4 + kind * 256, 0, ...FACE]);
  }
  /** The keyboard with its screen that slides out of one of the racks. */
  keys() {
    const T = this.T,
      g = T.group(BENCH.x, -BENCH.y + 0.25, 1.1),
      dark = T.mat(g, { color: 0x1b1e21, roughness: 0.5, metalness: 0.3 }),
      key = T.mat(g, { color: 0x3a3f45, roughness: 0.6 }),
      z = -0.25;
    T.add(g, box(0.48, 0.018, 0.34), dark, 0, BENCH.h - 0.014, z + 0.16);
    for (let r = 0; r < 5; r++) for (let i = 0; i < 14; i++) T.add(g, box(0.021, 0.008, 0.018), key, -0.175 + i * 0.025 + r * 0.002, BENCH.h - 0.001, z + 0.13 + r * 0.023);
    T.add(g, box(0.07, 0.003, 0.045), key, 0, BENCH.h - 0.004, z + 0.28);
    T.add(g, box(0.48, 0.31, 0.014), dark, 0, BENCH.h + 0.155, z + 0.012);
    T.fuse(g);
    this.quad(BENCH.x, BENCH.h + 0.16, -BENCH.y + 0.0205, 0.45, 0.28, 0, SCREEN.keys);
  }
  /** Two low racks with the batteries and the disks, and a screen on top. */
  middle() {
    const T = this.T,
      { x, y, h } = TABLE,
      g = T.group(x, -y + 0.5, 1),
      z = -0.5,
      body = T.mat(g, { color: 0x1a1d20, roughness: 0.48, metalness: 0.4 }),
      rail = T.mat(g, { color: 0x31363b, roughness: 0.36, metalness: 0.7 });
    for (const s of [-1, 1]) {
      T.add(g, box(0.78, h - 0.06, 0.68), body, s * 0.4, h / 2 + 0.01, z);
      // the lower part of a tall rack is the front, and of another one the back
      this.quad(x + s * 0.4, h / 2 + 0.01, -y + 0.3405, 0.7, 0.86, 0, [4 + (s < 0 ? 2 : 0) * 256, 896 * 0.55, 248, 896 * 0.45]);
      this.quad(x + s * 0.4, h / 2 + 0.01, -y - 0.3405, 0.7, 0.86, Math.PI, [4 + (s < 0 ? 1 : 2) * 256, 896 * 0.55, 248, 896 * 0.45]);
    }
    T.add(g, box(1.6, 0.03, 0.72), rail, 0, h - 0.005, z);
    T.add(g, box(0.3, 0.012, 0.2), rail, 0, h + 0.015, z);
    T.add(g, box(0.045, 0.3, 0.035), rail, 0, h + 0.15, z - 0.03);
    T.add(g, box(0.96, 0.56, 0.035), body, 0, h + 0.43, z);
    T.fuse(g);
    this.quad(x, h + 0.43, -y + 0.0185, 0.93, 0.53, 0, SCREEN.wall);
    T.shade(g, 1.8, 0.95, 0.5, 0, z);
  }
  /** The ladder for the cables above the racks, with bundles that go down. */
  tray() {
    const T = this.T,
      g = T.group(20.2, -3.2, 2.3),
      steel = T.mat(g, { color: 0x9aa0a4, roughness: 0.35, metalness: 0.75 }),
      cols = [0x2f6fd6, 0xe0a03a, 0x3c4248].map((color) => T.mat(g, { color, roughness: 0.6 })),
      y = 2.36,
      at = (a, b, c) => [a - 20.2, b, c + 3.2];
    for (const s of [-0.13, 0.13]) {
      T.add(g, box(4.35, 0.04, 0.016), steel, ...at(20.35, y, -4.36 + s));
      T.add(g, box(0.016, 0.04, 3.75), steel, ...at(22.5 + s, y, -2.48));
    }
    for (let i = 0; i < 15; i++) T.add(g, box(0.02, 0.014, 0.26), steel, ...at(18.3 + i * 0.29, y - 0.01, -4.36));
    for (let i = 0; i < 12; i++) T.add(g, box(0.26, 0.014, 0.02), steel, ...at(22.5, y - 0.01, -0.75 - i * 0.29));
    cols.forEach((m, k) => {
      const o = (k - 1) * 0.065,
        tube = (p, r) => T.add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new V(...at(...q))), false, 'catmullrom', 0.1), 40, r, 7), m);
      tube([[18.3, y + 0.02, -4.36 + o], [20.2, y + 0.026, -4.36 + o], [22.2, y + 0.02, -4.36 + o], [22.5 + o, y + 0.022, -4.1], [22.5 + o, y + 0.02, -2.4], [22.5 + o, y + 0.02, -0.7]], 0.024);
      for (let i = 0; i < 6; i++) if ((i + k) % 2) tube([[18.4 + i * 0.62 + o, y + 0.02, -4.36 + o], [18.42 + i * 0.62 + o, y - 0.08, -4.4], [18.42 + i * 0.62 + o, RH, -4.42]], 0.013);
      for (let i = 0; i < 5; i++) if ((i + k) % 2) tube([[22.5 + o, y + 0.02, -0.96 - i * 0.62], [22.53, y - 0.08, -0.98 - i * 0.62 + o], [22.54, RH, -0.98 - i * 0.62 + o]], 0.013);
    });
    T.fuse(g);
  }
  /** White letters on the glass next to the door. */
  sign() {
    const c = document.createElement('canvas');
    c.width = 780;
    c.height = 260;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.font = '600 92px "Instrument Sans", system-ui, sans-serif';
    x.fillText('Server room', 4, 84);
    x.font = '500 40px "Instrument Sans", system-ui, sans-serif';
    x.fillText('Keep the door closed.', 6, 150);
    x.fillText('No drinks inside, please.', 6, 202);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.24),
      new THREE.MeshBasicMaterial({ map: t, color: 0xd8dedb, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    m.position.set(17.98, 1.5, -1.46);
    m.rotation.y = -Math.PI / 2;
    m.renderOrder = 5;
    this.T.R.thin.push(m);
    this.T.scene.add(m);
  }
  /** The pattern and the logo of Koodh as frosted film on glass inside: the meeting room and this room. You still look through it. */
  film() {
    const T = this.T;
    // x, z, width, which way it is read from, and how wide the logo is and where: along the width from the middle
    for (const [x, z, w, ry, size, off, seed] of [
      [2.1, -5.985, 4.2, 0, 0.98, 1.4, 3],
      [5.415, -8.5, 5, half, 1.02, 0.63, 11],
      [17.985, -1, 1.8, -half, 0, -0.46, 23], // the words next to the door are here
      [17.985, -3.845, 1.81, -half, 0.74, -0.41, 31],
    ]) {
      const S = 256,
        h = 2.6,
        cv = document.createElement('canvas');
      cv.width = Math.round(w * S);
      cv.height = Math.round(h * S);
      const c = cv.getContext('2d'),
        step = 0.5 * S;
      c.lineCap = 'round';
      c.lineWidth = step * 0.21;
      let n = seed;
      for (let j = -1; j < 7; j++)
        for (let i = -1; i < w / 0.5 + 1; i++) {
          n++;
          const k = rnd(n);
          if (k < 0.34) continue;
          const up = rnd(n + 500) < 0.2,
            a = i * step + step * 0.2,
            b = j * step + step * 0.3;
          c.strokeStyle = `rgba(${rnd(n + 90) < 0.5 ? '140,178,248' : '176,203,250'},${(0.1 + 0.34 * rnd(n + 900)).toFixed(3)})`;
          c.beginPath();
          c.moveTo(a + (up ? step : 0), b);
          c.lineTo(a + (up ? 0 : step), b + step);
          c.stroke();
        }
      // the film is cut away around the logo, so that it can be read
      const k = ((size || 0.78) * S) / 282,
        X = cv.width / 2 + off * S,
        Y = (h - 1.52) * S;
      c.save();
      c.globalCompositeOperation = 'destination-out';
      c.filter = 'blur(14px)';
      c.fillStyle = 'rgba(0,0,0,.95)';
      c.beginPath();
      c.roundRect(X - 166 * k, Y - 56 * k, 332 * k, 112 * k, 30);
      c.fill();
      c.restore();
      if (size) {
        c.save();
        c.translate(X - 205 * k, Y - 42 * k);
        c.scale(k, k);
        // the meeting room has light walls behind it, so there it is dark blue. In front of the dark racks it is white
        const dark = x < 9;
        c.shadowColor = dark ? 'rgba(240,245,255,.9)' : 'rgba(38,70,150,.75)';
        c.shadowBlur = dark ? 9 : 5;
        for (let i = 0; i < 2; i++) wordmark(c, dark ? '#1f3f94' : '#f2f6ff');
        c.restore();
      }
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const g = T.group(x, z, 1.4);
      T.R.floors?.scene.add(g); // the same glass is on every storey
      g.rotation.y = ry;
      const m = T.add(g, new THREE.PlaneGeometry(w, h), T.mat(g, { map: t, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9 }), 0, 1.35, 0);
      m.castShadow = m.receiveShadow = false;
      m.renderOrder = 4;
      T.R.thin.push(m);
    }
  }
  /** The fronts of the servers, without the lights that blink. Those go in this.leds. */
  fronts() {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d');
    RACKS.forEach((list, r) => {
      const X = 4 + r * 256;
      c.fillStyle = '#08090b';
      c.fillRect(X - 4, 0, 256, FACE[1]);
      c.fillStyle = '#1d2125';
      c.fillRect(X, 0, 12, FACE[1]);
      c.fillRect(X + 236, 0, 12, FACE[1]);
      c.fillStyle = '#050607';
      for (let y = 6; y < FACE[1]; y += 14) c.fillRect(X + 4, y, 4, 4), c.fillRect(X + 240, y, 4, 4);
      let y = 8;
      const led = (x, v, col, kind, w = 3, h = 3) => this.leds.push([X + x, v, w, h, col, kind, this.leds.length]);
      const plate = (h, a, b) => {
        const g = c.createLinearGradient(0, y, 0, y + h);
        g.addColorStop(0, a);
        g.addColorStop(1, b);
        c.fillStyle = g;
        c.fillRect(X + 13, y + 1, 222, h - 2);
        c.fillStyle = 'rgba(255,255,255,.07)';
        c.fillRect(X + 13, y + 1, 222, 1);
      };
      const holes = (x0, x1, y0, y1) => {
        c.fillStyle = '#07080a';
        for (let v = y0, k = 0; v < y1; v += 4, k++) for (let x = x0 + (k % 2) * 2; x < x1; x += 4) c.fillRect(X + x, v, 2, 2);
      };
      for (const u of list) {
        const h = SIZE[u] || 196;
        if (u === 'sw') {
          plate(h, '#262b31', '#1a1e22');
          for (let i = 0; i < 24; i++) {
            const x = 20 + (i % 12) * 14,
              v = y + (i < 12 ? 5 : 15);
            c.fillStyle = '#060708';
            c.fillRect(X + x, v, 11, 8);
            if (rnd(i + r * 31 + y) > 0.2) led(x + 1, v, rnd(i + y) > 0.85 ? '#ffb13d' : '#39e08b', 'net', 4, 2);
          }
          for (let i = 0; i < 2; i++) led(200 + i * 14, y + 12, '#4fa8ff', 'net', 8, 3);
        } else if (u === 'pp') {
          plate(h, '#1b1e22', '#14171a');
          for (let i = 0; i < 18; i++) {
            c.fillStyle = '#050607';
            c.fillRect(X + 18 + i * 12, y + 8, 9, 10);
            c.fillStyle = ['#2f6fd6', '#2f6fd6', '#d99a35', '#59616a'][Math.floor(rnd(i * 3 + r + y) * 4)];
            if (rnd(i + y + r) > 0.15) c.fillRect(X + 20 + i * 12, y + 10, 5, 16);
          }
        } else if (u === 's1') {
          plate(h, '#2b3036', '#1d2126');
          for (let i = 0; i < 8; i++) {
            c.fillStyle = '#0c0e10';
            c.fillRect(X + 18 + i * 21, y + 5, 18, 17);
            c.fillStyle = '#24292e';
            c.fillRect(X + 23 + i * 21, y + 7, 12, 13);
            led(19 + i * 21, y + 8, '#39e08b', 'on', 2, 3);
            led(19 + i * 21, y + 14, '#4fa8ff', 'disk', 2, 3);
          }
          holes(190, 214, y + 6, y + 22);
          led(222, y + 8, '#39e08b', 'on', 6, 3);
          led(222, y + 16, '#4fa8ff', 'slow', 6, 3);
        } else if (u === 's2') {
          plate(h, '#2d3238', '#1b1f23');
          holes(18, 128, y + 8, y + 48);
          for (let i = 0; i < 8; i++) {
            const x = 134 + (i % 4) * 20,
              v = y + 7 + (i >> 2) * 22;
            c.fillStyle = '#0c0e10';
            c.fillRect(X + x, v, 17, 19);
            led(x + 2, v + 2, '#39e08b', 'on', 2, 3);
            led(x + 2, v + 8, '#4fa8ff', 'disk', 2, 3);
          }
          if (r % 2) {
            c.fillStyle = '#0a0c0e';
            c.fillRect(X + 54, y + 16, 38, 24);
            logo(c, 'nwhite', X + 73, y + 20, 16, true);
          }
          led(222, y + 10, '#39e08b', 'on', 6, 4);
          led(222, y + 20, '#4fa8ff', 'slow', 6, 4);
        } else if (u === 'st') {
          plate(h, '#23282d', '#191c20');
          for (let i = 0; i < 12; i++) {
            const x = 18 + (i % 4) * 50,
              v = y + 6 + Math.floor(i / 4) * 25;
            c.fillStyle = '#0b0d0f';
            c.fillRect(X + x, v, 46, 22);
            c.fillStyle = '#2b3137';
            c.fillRect(X + x + 8, v + 3, 35, 16);
            holes(x + 12, x + 40, v + 6, v + 16);
            led(x + 2, v + 4, '#39e08b', 'on', 3, 4);
            led(x + 2, v + 12, '#4fa8ff', 'disk', 3, 4);
          }
        } else if (u === 'ups') {
          plate(h, '#1c2024', '#121518');
          holes(18, 76, y + 12, y + 72);
          holes(172, 230, y + 12, y + 72);
          c.fillStyle = '#071318';
          c.fillRect(X + 84, y + 18, 80, 46);
          c.fillStyle = '#62dcae';
          F(c, 13);
          c.fillText('100%', X + 92, y + 36);
          c.fillStyle = '#8fb4bb';
          F(c, 10, 500);
          c.fillText('230 V  OK', X + 92, y + 54);
          led(118, y + 70, '#39e08b', 'on', 14, 3);
        } else if (u === 'no') plate(h, '#16191c', '#121417');
        y += h;
      }
    });
    return cv;
  }
  /** on: somebody is at the keyboard. */
  draw(t, on) {
    const { c } = this;
    c.drawImage(this.still, 0, 0);
    const k = Math.floor(t * 8);
    for (const [x, y, w, h, col, kind, i] of this.leds) {
      const lit = kind === 'on' ? true : kind === 'slow' ? rnd(i + Math.floor(t * 0.7 + i)) > 0.5 : kind === 'disk' ? rnd(i * 1.7 + Math.floor(k * (0.3 + 0.7 * rnd(i)))) > 0.72 - 0.25 * Math.sin(t * 0.3 + i * 0.13) : rnd(i * 3.1 + k) > 0.42;
      if (!lit) continue;
      c.fillStyle = col;
      c.globalAlpha = 1;
      c.fillRect(x, y, w, h);
      c.globalAlpha = 0.22;
      c.fillRect(x - 1, y - 1, w + 2, h + 2);
    }
    c.globalAlpha = 1;
    // the screen above the keyboard
    let [X, Y, w, h] = SCREEN.keys;
    c.save();
    c.beginPath();
    c.rect(X, Y, w, h);
    c.clip();
    c.fillStyle = '#0b1016';
    c.fillRect(X, Y, w, h);
    F(c, 17, 500);
    const lines = ['$ systemctl status', 'web            active (running)', 'database       active (running)', 'mail           active (running)', 'backup         waiting for 02:00', '$ df -h', '/dev/vg0/data  62%', '$ uptime', ' load average: 0.42, 0.51, 0.47', '$ tail -f syslog', 'kernel: link is up, 10 Gbps', 'sshd: session opened', 'cron: job finished'],
      far = on ? Math.floor(t * 0.9) : 0;
    for (let i = 0; i < 12; i++) {
      const s = lines[(i + far) % lines.length];
      c.fillStyle = s[0] === '$' ? '#9ec3ff' : /active|up|opened/.test(s) ? '#7fe0ad' : '#c9d3dc';
      c.fillText(s, X + 14, Y + 28 + i * 22);
    }
    if (Math.floor(t * 2) % 2) c.fillStyle = '#c9d3dc', c.fillRect(X + 14, Y + 279, 9, 15);
    c.restore();
    // the screen in the middle: load, traffic and temperature
    [X, Y, w, h] = SCREEN.wall;
    c.fillStyle = '#0c121b';
    c.fillRect(X, Y, w, h);
    const a = logo(c, 'nwhite', X + 18, Y + 14, 24);
    c.fillStyle = '#eaf1ff';
    F(c, 19);
    c.fillText('Server room', X + 28 + a, Y + 33);
    c.fillStyle = '#62dcae';
    F(c, 15, 500);
    c.fillText('All good', X + w - 92, Y + 32);
    [['Load', '#6f9fff', 0.45], ['Network', '#62dcae', 0.55], ['Disks', '#ffb85c', 0.3]].forEach(([n, col, m], i) => {
      const y = Y + 62 + i * 76;
      c.fillStyle = '#131c28';
      c.fillRect(X + 16, y, 350, 64);
      c.fillStyle = '#93a5bb';
      F(c, 13, 500);
      c.fillText(n, X + 24, y + 18);
      c.strokeStyle = col;
      c.lineWidth = 2;
      c.beginPath();
      for (let x = 0; x <= 340; x += 5) {
        const q = (x + Math.floor(t * 4) * 5) * 0.02 + i * 9;
        c.lineTo(X + 21 + x, y + 58 - 46 * Math.max(0.03, Math.min(1, m + 0.2 * Math.sin(q) + 0.14 * Math.sin(q * 3.3) + 0.08 * Math.sin(q * 9.1))));
      }
      c.stroke();
    });
    c.fillStyle = '#131c28';
    c.fillRect(X + 378, Y + 62, 134, 104);
    c.fillRect(X + 378, Y + 176, 134, 102);
    c.fillStyle = '#93a5bb';
    F(c, 13, 500);
    c.fillText('Temperature', X + 388, Y + 82);
    c.fillText('Humidity', X + 388, Y + 196);
    c.fillStyle = '#eaf1ff';
    F(c, 34);
    c.fillText(`${(21.4 + 0.2 * Math.sin(t * 0.05)).toFixed(1)}°`, X + 388, Y + 130);
    c.fillText('45%', X + 388, Y + 244);
    this.t.needsUpdate = true;
  }
}
/** The word mark of Koodh, drawn in the measures of koodh.com. */
function wordmark(c, col) {
  c.fillStyle = c.strokeStyle = col;
  for (const p of [[[91.95, 30.476], [98.589, 30.476], [77.733, 47.939], [71.467, 47.939]], [[71.467, 47.939], [77.733, 47.939], [102.696, 72.502], [96.441, 72.502]]]) {
    c.beginPath();
    for (const q of p) c.lineTo(...q);
    c.fill();
  }
  c.lineWidth = 4.43;
  for (const [x, rx, ry] of [[141.254, 20.821, 20.381], [201.225, 20.818, 20.385], [259.309, 19.846, 20.341]]) {
    c.beginPath();
    c.ellipse(x, 51.644, rx, ry, 0, 0, 7);
    c.stroke();
  }
  c.fillRect(277.236, 11.745, 4.257, 60.772);
  c.fillRect(303.504, 11.748, 4.241, 60.752);
  c.lineWidth = 4.29;
  c.stroke(new Path2D('M305.624 43.916C312.235 26.254 339.171 26.927 336.88 47.037V72.5'));
}
