// Noxdock: the lift with its buttons, and the stairwell next to it that goes past every storey.
//
// The cabin itself is part of the baked model (x 18.3 to 19.6, z -9.4 to -8.1). Here it gets its panel, mirror and rail, and the ground
// floor gets a cabin of its own. The stairwell stands in the empty corner behind the lobby. The storeys all use the same metres, so it is
// the same stairwell everywhere: one flight down on the left, one up on the right. Only the signs change, and at the top nothing goes up.
// Its light is worked out once for every corner: no window of the office reaches it.
import * as THREE from 'three';
import { HIGH, NAMES, shown } from './plan.js';
import { logo } from './mark.js';

const G = -4.2,
  X0 = 19.76,
  X1 = 22.2,
  XL = 20.91, // the flights: left of this, and right of XR
  XR = 21.05,
  ZF = -8.12, // the side of the lobby
  ZN = -8.94, // where the flights begin
  ZB = -10.76, // and end, half a storey further
  ZE = -11.56,
  TOP = 3.56,
  DX0 = 20.02, // the door in the lobby
  DX1 = 20.94,
  DH = 2.14,
  N = 10; // steps in a flight
/** What the buttons go to. The ground floor is 1. */
export const STOPS = [[4, NAMES[3]], [3, NAMES[2]], [2, NAMES[1]], [1, 'Entrance']];
const PW = 480,
  PH = 1760,
  BY = (i) => 620 + i * 190; // the middle of a button on the panel

/** People on the stairs: how high the steps are at z. s: 1 for the flight on the right, which goes up; -1 for the one on the left, down. */
export const steps = (s, z) => {
  const k = Math.min(1, Math.max(0, (ZN + 0.1 - z) / (ZN + 0.1 - ZB)));
  return s > 0 ? k * 2 : -k * 2.1;
};
export const STAIRS = { door: [20.48, -7.35], in: [20.48, -8.52], up: [21.62, -8.52], upEnd: [21.62, -11.14], down: [20.33, -8.52], downEnd: [20.33, -11.14] };

export class Lift {
  constructor(scene, room, steel) {
    this.room = room;
    this.scene = scene;
    this.parts = new Map();
    this.signs = [];
    this.k = 0; // the door to the stairs
    const grp = (n) => {
      const o = new THREE.Group();
      o.name = n;
      scene.add(o);
      return o;
    };
    /** all: every storey. rise: what goes up from here, not at the top. over: above the walls, hidden when you look in from above. roof: at the top, and cap: the ceiling there. */
    Object.assign(this, { all: grp('stairwell'), rise: grp('stairs up'), over: grp('stairwell above'), roof: grp('stairwell roof'), cap: grp('stairwell ceiling') });
    const T = room.tex;
    this.mats = {
      paint: [{}, 0xe9e6df],
      blue: [{}, 0x3d4b72],
      concrete: [{ map: T.concrete_c }, 0xd8d5cf],
      oak: [{ map: T.oak_c }, 0xffffff],
      black: [{}, 0x17191b],
      steel: [{}, 0xa9aeb0],
      mat: [{}, 0x2d3336],
    };
    this.lamps = [];
    for (let y = G + 0.5; y < 6; y += 1) this.lamps.push([20.98, y, ZE + 0.1, 0.42]);
    for (const y of [G, 0, HIGH]) this.lamps.push([20.98, y + 2.7, -8.5, 0.5]);
    this.opening();
    this.well();
    this.door();
    this.cabins(steel);
    this.build();
    this.show();
  }

  // ---------------------------------------------------------------- building
  /** Puts a shape with the others of the same look. at: which group. */
  put(geo, look, at = 'all') {
    const g = geo.index ? geo.toNonIndexed() : geo,
      P = g.attributes.position,
      M = g.attributes.normal,
      C = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = M.getX(i), b = M.getY(i), c = M.getZ(i);
      let v = b > 0.5 ? 0.34 : b < -0.5 ? 0.17 : 0.29;
      const cabin = x < 19.7;
      for (const [lx, ly, lz, k] of cabin ? [[18.95, G + 2.25, -8.75, 0.95]] : this.lamps) {
        const dx = lx - x, dy = ly - y, dz = lz - z, d = Math.hypot(dx, dy, dz) + 0.01;
        v += (k * Math.max(0, ((dx * a + dy * b + dz * c) / d) * 0.85 + 0.15)) / (1 + d * d * 0.9);
      }
      C.set([v, v * 0.965, v * 0.9], i * 3);
    }
    const key = at + '|' + look;
    this.parts.has(key) || this.parts.set(key, []);
    this.parts.get(key).push([P.array, g.attributes.uv.array, C]);
  }
  /** A box. The picture on it keeps its size. */
  box(look, x0, y0, z0, x1, y1, z1, at) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0,
      g = new THREE.BoxGeometry(w, h, d).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
      uv = g.attributes.uv,
      s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) uv.setXY(i, (uv.getX(i) * s[i >> 2][0]) / 1.6 + x0, (uv.getY(i) * s[i >> 2][1]) / 1.6 + z0);
    this.put(g, look, at);
  }
  /** One side of a wall. yaw: where it looks. */
  wall(look, x, z, yaw, w, y0, y1, at) {
    const g = new THREE.PlaneGeometry(w, y1 - y0, Math.ceil(w / 0.3), Math.ceil((y1 - y0) / 0.3)).rotateY(yaw).translate(x, (y0 + y1) / 2, z);
    this.put(g, look, at);
  }
  flat(look, x0, z0, x1, z1, y, down, at) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 8, 8).rotateX(down ? Math.PI / 2 : -Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.put(g, look, at);
  }
  /** A bar from one place to another. */
  bar(look, a, b, r, at, n = 8) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length(),
      g = new THREE.CylinderGeometry(r, r, L, n).translate(0, L / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    this.put(g.translate(...a), look, at);
  }
  build() {
    for (const [key, list] of this.parts) {
      const [at, look] = key.split('|'),
        g = new THREE.BufferGeometry(),
        [o, color] = this.mats[look];
      ['position', 'uv', 'color'].forEach((n, k) => {
        const a = new Float32Array(list.reduce((s, p) => s + p[k].length, 0));
        let i = 0;
        for (const p of list) (a.set(p[k], i), (i += p[k].length));
        g.setAttribute(n, new THREE.BufferAttribute(a, n === 'uv' ? 2 : 3));
      });
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ ...o, color, vertexColors: true }));
      m.matrixAutoUpdate = false;
      this[at].add(m);
    }
    this.parts.clear();
  }
  /** A drawn sign. draw gets the canvas and the storey, 1 to 4, and is called again when that changes. */
  sign(w, h, W, H, draw, x, y, z, yaw, { at = this.all, fixed, glow = 0.95 } = {}) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
    m.material.color.setScalar(glow);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.renderOrder = 3;
    at.add(m);
    const s = {
      m,
      redo: (n) => {
        const x = c.getContext('2d');
        x.clearRect(0, 0, W, H);
        draw(x, fixed || n);
        t.needsUpdate = true;
      },
    };
    this.signs.push(s);
    s.redo(shown() + 1);
    return s;
  }
  /** Makes room for the door in the wall of the lobby: takes the wall out of the model there and puts back what is beside the door and over it. */
  opening() {
    for (const m of this.room.room.children) {
      if (!m.isMesh || !/__arch__(accent|blackmatte|steel)/.test(m.name)) continue;
      const g = m.geometry, p = g.attributes.position, ix = g.index.array, keep = [], out = [];
      for (let i = 0; i < ix.length; i += 3) {
        const t = [ix[i], ix[i + 1], ix[i + 2]];
        t.every((v) => p.getX(v) > (/steel/.test(m.name) ? 19.62 : 19.44) && p.getX(v) < 21.31 && p.getZ(v) < -7.975 && p.getZ(v) > -8.01) ? out.push(t) : keep.push(...t);
      }
      if (!out.length) continue;
      g.setIndex(keep);
      if (m.name !== 'l__arch__accent') continue;
      // the corners of the wall say how its picture and its light lie on it
      const t = out[0],
        M = new THREE.Matrix3().set(...t.flatMap((v) => [p.getX(v), p.getY(v), 1])).invert(),
        rects = [[19.45, 0, DX0, 2], [19.45, 2, DX0, 3.07], [DX0, DH, DX1, 3.07], [DX1, 0, 21.3, 2], [DX1, 2, 21.3, 3.07]],
        o = new THREE.BufferGeometry(),
        n = rects.length * 4,
        at = rects.flatMap(([a, b, c, d]) => [[a, b], [c, b], [c, d], [a, d]]);
      for (const k in g.attributes) {
        const s = g.attributes[k],
          A = new Float32Array(n * s.itemSize),
          get = ['getX', 'getY', 'getZ', 'getW'];
        for (let j = 0; j < s.itemSize; j++) {
          const q = new THREE.Vector3(...t.map((v) => s[get[j]](v))).applyMatrix3(M);
          // low on the wall is the shadow of a plant that had to go, so there it gets the light from higher up
          at.forEach(([x, y], i) => (A[i * s.itemSize + j] = q.x * x + q.y * (k === 'aLM' && y < 1 ? 1.5 : y) + q.z));
        }
        o.setAttribute(k, new THREE.BufferAttribute(A, s.itemSize));
      }
      o.setIndex(rects.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((v) => v + i * 4)));
      const w = new THREE.Mesh(o, m.material);
      w.receiveShadow = true;
      w.matrixAutoUpdate = false;
      this.all.add(w);
    }
    for (const [a, b] of [[19.51, DX0 - 0.06], [DX1 + 0.06, 21.3]]) this.box('mat', a, 0, -8, b, 0.1, -7.985);
  }
  /** One flight: concrete with oak on it. From y at z0, n steps of h, to the back (dir -1) or to the front. */
  flight(x0, x1, y, z0, dir, h, at) {
    const t = (ZN - ZB) / (N - 1),
      s = new THREE.Shape(),
      sz = (i) => i * t;
    s.moveTo(0, 0);
    for (let i = 0; i < N - 1; i++) (s.lineTo(sz(i), (i + 1) * h - 0.03), s.lineTo(sz(i + 1), (i + 1) * h - 0.03));
    s.lineTo(sz(N - 1), N * h - 0.03);
    s.lineTo(sz(N - 1), N * h - 0.3);
    s.lineTo(sz(0) + 0.05, -0.12);
    const g = new THREE.ExtrudeGeometry(s, { depth: x1 - x0, bevelEnabled: false });
    // the shape lies in z and y, and its thickness in x
    const m = dir < 0 ? new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x0, y, z0) : new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(x1, y, z0);
    this.put(g.applyMatrix4(m), 'concrete', at);
    for (let i = 0; i < N - 1; i++) {
      const a = z0 + dir * (sz(i) - 0.025), b = z0 + dir * sz(i + 1), top = y + (i + 1) * h;
      this.box('oak', x0 + 0.005, top - 0.03, Math.min(a, b), x1 - 0.005, top, Math.max(a, b), at);
      this.box('black', x0 + 0.006, top - 0.004, Math.min(a, a + dir * 0.03), x1 - 0.006, top + 0.002, Math.max(a, a + dir * 0.03), at);
    }
    // the railing along the open side, and a wooden one on the wall
    const inner = x0 === X0 ? x1 - 0.02 : x0 + 0.02,
      outer = x0 === X0 ? x0 + 0.07 : x1 - 0.07,
      end = z0 + dir * sz(N - 1);
    for (let i = 0; i < N - 1; i++) for (const q of [0.25, 0.75]) {
      const z = z0 + dir * (sz(i) + t * q), f = y + (i + 1) * h;
      this.box('black', inner - 0.006, f, z - 0.006, inner + 0.006, y + h * (i + 0.55 + q) + 0.9, z + 0.006, at);
    }
    this.bar('black', [inner, y + h * 0.55 + 0.9, z0], [inner, y + h * (N - 0.45) + 0.9, end], 0.02, at);
    this.bar('oak', [outer, y + h * 0.55 + 0.88, z0], [outer, y + h * (N - 0.45) + 0.88, end], 0.023, at, 12);
    for (const k of [0.08, 0.5, 0.92]) {
      const z = z0 + (end - z0) * k, f = y + h * (0.55 + (N - 1) * k) + 0.86;
      this.bar('black', [outer, f, z], [x0 === X0 ? X0 : X1, f - 0.03, z], 0.007, at);
    }
  }
  well() {
    const w = X1 - X0,
      cx = (X0 + X1) / 2,
      cz = (ZF + ZE) / 2,
      d = ZF - ZE,
      H = 2.1;
    // walls, seen from inside only
    for (const [a, b, at] of [[G, TOP, 'all'], [TOP, 6.4, 'over']]) {
      this.wall('blue', cx, ZE, 0, w, a, b, at);
      this.wall('paint', X0, cz, Math.PI / 2, d, a, b, at);
      this.wall('paint', X1, cz, -Math.PI / 2, d, a, b, at);
    }
    const front = (x0, x1, y0, y1, at) => this.wall('paint', (x0 + x1) / 2, ZF, Math.PI, x1 - x0, y0, y1, at);
    front(X0, DX0, 0, TOP);
    front(DX0, DX1, DH, TOP);
    front(DX1, X1, 0, TOP);
    front(X0, X1, -1.75, -0.14);
    front(X0, 20.5, G, -1.75);
    front(X0, X1, TOP, 6.4, 'over');
    // landings
    this.flat('concrete', X0, ZE, X1, ZF, G + 0.014);
    this.box('concrete', X0, -0.16, ZN, X1, 0.004, -8.0);
    this.box('concrete', X0, -H - 0.16, ZE, X1, -H, ZB);
    this.box('concrete', X0, 1.84, ZE, X1, 2, ZB, 'rise');
    this.box('concrete', X0, HIGH - 0.16, ZN, X1, HIGH, ZF, 'over');
    for (const [y, z, dir, at] of [[0, ZN, 0, 'all'], [-H, ZB, 0, 'all'], [2, ZB, 0, 'rise']]) this.box('black', XL - 0.02, y, z - 0.02, XR + 0.02, y + 0.95, z + 0.02, at);
    this.flight(XR, X1, G, ZN, -1, H / N);
    this.flight(X0, XL, -H, ZB, 1, H / N);
    this.flight(XR, X1, 0, ZN, -1, 2 / N, 'rise');
    this.flight(X0, XL, 2, ZB, 1, 2 / N, 'rise');
    // at the top nothing goes up: a railing, and a ceiling
    this.bar('black', [XR, 0.95, ZN], [X1, 0.95, ZN], 0.02, 'roof');
    for (let x = XR + 0.06; x < X1; x += 0.115) this.box('black', x - 0.006, 0, ZN - 0.006, x + 0.006, 0.95, ZN + 0.006, 'roof');
    this.flat('paint', X0, ZE, X1, ZF, TOP - 0.02, true, 'cap');
    // a line of light from the bottom to the top
    const line = (y0, y1, at) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(0.05, y1 - y0, 0.03), this.glow ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.3, 1.85) }));
      o.position.set(20.98, (y0 + y1) / 2, ZE + 0.016);
      at.add(o);
    };
    line(G + 0.1, -H - 0.2, this.all);
    line(-H + 0.05, TOP - 0.1, this.roof);
    line(-H + 0.05, 1.8, this.rise);
    line(2.05, TOP, this.rise);
    line(TOP, 6.2, this.over);
    for (const [y, at] of [[-0.18, this.all], [HIGH - 0.18, this.over]]) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.02, 0.09), this.glow);
      o.position.set(cx, y, -8.5);
      at.add(o);
    }
    // where you are, large on the wall
    const F = (x, s, k = 650) => (x.font = `${k} ${s}px "Instrument Sans", system-ui, sans-serif`);
    this.sign(0.78, 0.98, 624, 784, (x, n) => {
      x.fillStyle = '#3a4870';
      F(x, 620, 700);
      x.fillText(String(n), 10, 500);
      F(x, 92, 600);
      x.fillText(STOPS.find((s) => s[0] === n)[1].split(' ')[0], 18, 650);
      if (n === 3) x.fillText('office', 18, 745);
    }, X1 - 0.006, 1.55, -8.52, -Math.PI / 2, { glow: 0.62 });
    // and on the half landings, what is up and what is down
    const way = (y, up, down, at) => this.sign(0.86, 0.5, 688, 400, (x, n) => {
      x.fillStyle = '#ffffff';
      [[up(n), 1], [down(n), -1]].forEach(([s, dir], i) => {
        const q = STOPS.find((v) => v[0] === s);
        if (!q) return;
        const Y = 110 + i * 170;
        F(x, 120, 700);
        x.fillText(String(s), 130, Y + 42);
        F(x, 52, 500);
        x.fillText(q[1], 225, Y + 20);
        x.lineWidth = 15;
        x.lineCap = x.lineJoin = 'round';
        x.strokeStyle = '#fff';
        x.beginPath();
        x.moveTo(55, Y - 38 * dir);
        x.lineTo(55, Y + 38 * dir);
        x.moveTo(22, Y - 6 * dir);
        x.lineTo(55, Y - 38 * dir);
        x.lineTo(88, Y - 6 * dir);
        x.stroke();
      });
    }, 20.36, y, ZE + 0.006, 0, { at, glow: 0.8 });
    way(-H + 1.5, (n) => n, (n) => n - 1, this.all);
    way(3.1, (n) => n + 1, (n) => n, this.rise);
    // the little room between the hall of the ground floor and the stairs
    const Z = -6.72;
    this.flat('concrete', 20.5, ZF, X1, Z, G + 0.014);
    this.flat('paint', 20.5, ZF, X1, Z, -1.75, true);
    this.wall('paint', (20.5 + X1) / 2, Z, Math.PI, X1 - 20.5, G, -1.75);
    this.wall('paint', X1, (Z + ZF) / 2, -Math.PI / 2, Z - ZF, G, -1.75);
  }
  /** Doors of steel and glass: one in the lobby that swings, one in the hall downstairs. */
  door() {
    const leaf = (w, h) => {
      const g = new THREE.Group(),
        m = new THREE.MeshBasicMaterial({ color: 0x15181a }),
        add = (x0, y0, x1, y1, d = 0.045) => {
          const o = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, d), m);
          o.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
          o.castShadow = true;
          g.add(o);
        };
      add(0, 0.01, 0.07, h);
      add(w - 0.07, 0.01, w, h);
      add(0.07, h - 0.08, w - 0.07, h);
      add(0.07, 0.01, w - 0.07, 0.14);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.14, h - 0.22), new THREE.MeshStandardMaterial({ color: 0x9fb4b0, transparent: true, opacity: 0.1, roughness: 0.06, side: THREE.DoubleSide, depthWrite: false }));
      glass.position.set(w / 2, h / 2 + 0.03, 0);
      g.add(glass);
      for (const s of [-1, 1]) {
        const o = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.4, 12), (this.handle ??= new THREE.MeshBasicMaterial({ color: 0x8d9294 })));
        o.position.set(w - 0.1, 1.05, s * 0.06);
        g.add(o);
      }
      return g;
    };
    // the lobby: the frame, the leaf with its hinges on the left
    for (const [a, b, c, e] of [[DX0 - 0.06, 0, DX0, DH + 0.06], [DX1, 0, DX1 + 0.06, DH + 0.06], [DX0, DH, DX1, DH + 0.06]]) this.box('black', a, b, -8.13, c, e, -7.97);
    this.leaf = leaf(DX1 - DX0 - 0.01, DH - 0.01);
    this.leaf.position.set(DX0 + 0.005, 0, -8.02);
    this.all.add(this.leaf);
    // downstairs, in the wall on the right of the hall. outside.js leaves the opening
    const z0 = -7.84, z1 = -6.92, y = G + DH;
    for (const [a, b, c, e] of [[z0 - 0.06, G, z0, y + 0.06], [z1, G, z1 + 0.06, y + 0.06], [z0, y, z1, y + 0.06]]) this.box('black', 20.33, b, a, 20.52, e, c);
    const low = leaf(z1 - z0 - 0.01, DH - 0.01);
    low.position.set(20.44, G + 0.012, z1 - 0.005);
    low.rotation.y = Math.PI / 2;
    this.all.add(low);
    // the sign for stairs, on the glass
    const pic = (x) => {
      x.fillStyle = '#3a4870';
      x.beginPath();
      x.roundRect(0, 0, 256, 256, 36);
      x.fill();
      x.strokeStyle = '#fff';
      x.lineWidth = 17;
      x.lineJoin = x.lineCap = 'round';
      x.beginPath();
      x.moveTo(44, 206);
      for (let i = 0; i < 4; i++) (x.lineTo(44 + i * 42, 206 - i * 42 - (i ? 0 : 0)), x.lineTo(86 + i * 42, 206 - i * 42), x.lineTo(86 + i * 42, 164 - i * 42));
      x.stroke();
    };
    const a = this.sign(0.17, 0.17, 256, 256, pic, 0.46, 1.5, 0.006, 0, { at: this.leaf, fixed: 1 }),
      b = this.sign(0.17, 0.17, 256, 256, pic, 0.46, 1.5, -0.006, Math.PI, { at: low, fixed: 1 });
    a.m.material.side = b.m.material.side = THREE.FrontSide;
  }
  /** Everything of the lift that isn't in the model. steel: how the doors look. */
  cabins(steel) {
    // the cabin of the ground floor: there the model has none
    const c0 = 18.3, c1 = 19.6, z0 = -9.4, z1 = -8.1, h = G + 2.35;
    this.wall('oak', 18.95, z0, 0, 1.3, G, h);
    this.wall('paint', c0, -8.75, Math.PI / 2, 1.3, G, h);
    this.wall('paint', c1, -8.75, -Math.PI / 2, 1.3, G, h);
    this.flat('mat', c0, z0, c1, z1, G + 0.016);
    this.flat('paint', c0, z0, c1, z1, h, true);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.01, 0.7), this.glow);
    lamp.position.set(18.95, h - 0.006, -8.75);
    this.all.add(lamp);
    const mirror = new THREE.MeshStandardMaterial({ color: 0xdfe6e8, metalness: 1, roughness: 0.04, envMapIntensity: 1.1 });
    const plate = (x, y, z, w, hh, d) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), steel);
      o.position.set(x, y, z);
      this.all.add(o);
    };
    this.panels = [];
    for (const [y, n] of [[0, 0], [G, 1]]) {
      const g = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 1.05), mirror);
      g.position.set(18.95, y + 1.58, z0 + 0.012);
      this.all.add(g);
      plate(18.95, y + 0.05, z0 + 0.01, 1.3, 0.1, 0.012);
      // the rail at the back and on the left
      for (const [a, b] of [[[18.4, y + 0.92, z0 + 0.07], [19.5, y + 0.92, z0 + 0.07]], [[c0 + 0.07, y + 0.92, -9.3], [c0 + 0.07, y + 0.92, -8.3]]]) {
        const v = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)),
          o = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, v.length(), 14), steel);
        o.position.set((a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2);
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
        this.all.add(o);
      }
      // the panel with the buttons, on the right when you look in
      plate(c1 - 0.008, y + 1.28, -8.52, 0.016, 1.22, 0.34);
      const s = this.sign(0.32, 1.1733, PW, PH, (x, f) => this.panel(x, f), c1 - 0.018, y + 1.28, -8.52, -Math.PI / 2, { fixed: n, glow: 1 });
      this.panels.push(s);
      // next to the doors: call it, and what is on every storey
      const Z = n ? -8.06 : -8;
      plate(19.745, y + 1.16, Z + 0.006, 0.1, 0.27, 0.014);
      this.sign(0.09, 0.26, 180, 520, (x, f) => this.calls(x, f), 19.745, y + 1.16, Z + 0.0145, 0, { fixed: n, glow: 1 }).m.userData.to = 'lift';
      const q = n ? 20.1 : 21.15;
      this.sign(n ? 0.34 : 0.25, n ? 0.476 : 0.35, 500, 700, (x, f) => this.guide(x, f), q, y + 1.55, Z + 0.008, 0, { fixed: n, glow: 0.85 });
    }
    // a steel frame around the doors downstairs, like upstairs
    for (const [x0, y0, x1, y1] of [[18.39, G, 18.45, G + 2.19], [19.45, G, 19.51, G + 2.19], [18.45, G + 2.12, 19.45, G + 2.19]]) plate((x0 + x1) / 2, (y0 + y1) / 2, -8.05, x1 - x0, y1 - y0, 0.05);
    // what you can click
    const pick = (w, hh, x, y, z, yaw, to) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial());
      o.position.set(x, y, z);
      o.rotation.y = yaw;
      o.userData.to = to;
      o.layers.set(3); // the layer of what can be clicked
      o.updateMatrixWorld();
      return o;
    };
    this.picks = [0, G].flatMap((y) => [pick(1, 2.1, 18.95, y + 1.06, -7.97, 0, 'lift'), pick(0.14, 0.32, 19.745, y + 1.16, -7.96, 0, 'lift')]);
    this.picks.push(pick(0.9, 2.1, 20.48, 1.06, -7.96, 0, 'stairs'), pick(0.9, 2.1, 20.32, G + 1.06, -7.38, -Math.PI / 2, 'stairs'));
    this.hot = pick(0.34, 1.22, c1 - 0.02, 1.28, -8.52, -Math.PI / 2, 'panel');
  }
  panel(x, n) {
    const F = (s, k = 600) => (x.font = `${k} ${s}px "Instrument Sans", system-ui, sans-serif`),
      now = this.at ?? n,
      goal = this.goal;
    x.textAlign = 'center';
    // the display
    x.fillStyle = '#07090a';
    x.beginPath();
    x.roundRect(30, 30, PW - 60, 330, 26);
    x.fill();
    logo(x, 'white', PW / 2, 54, 40, true);
    x.fillStyle = '#ffb45c';
    F(190, 650);
    x.fillText(String(now), goal ? PW / 2 + 62 : PW / 2, 270);
    F(36, 500);
    x.fillText(STOPS.find((s) => s[0] === now)[1], PW / 2, 330);
    if (goal && goal !== now) {
      const d = goal > now ? 1 : -1, cx = PW / 2 - 92, cy = 200;
      x.beginPath();
      x.moveTo(cx, cy - 58 * d);
      x.lineTo(cx + 50, cy + 30 * d);
      x.lineTo(cx - 50, cy + 30 * d);
      x.fill();
    }
    F(25, 500);
    x.fillStyle = '#34393b';
    x.fillText('8 persons, 630 kg', PW / 2, 420);
    STOPS.forEach(([s, name], i) => {
      const y = BY(i), on = goal ? s === goal : s === now, over = this.over4 === s;
      x.beginPath();
      x.arc(104, y, 62, 0, 7);
      x.fillStyle = on ? '#fff3dc' : over ? '#ffffff' : '#e3e6e6';
      x.fill();
      x.lineWidth = on ? 13 : 7;
      x.strokeStyle = on ? '#ff9d2e' : over ? '#5d78c9' : '#6b7274';
      x.stroke();
      x.fillStyle = on ? '#b75f00' : '#1c2224';
      F(74, 650);
      x.fillText(String(s), 104, y + 26);
      x.textAlign = 'left';
      F(s === 3 ? 38 : 42, 600);
      x.fillStyle = '#1c2224';
      x.fillText(name, 192, y + 14);
      x.textAlign = 'center';
    });
    // doors open, doors closed, alarm
    [['#e3e6e6', 1], ['#e3e6e6', -1], ['#f0b429', 0]].forEach(([c, k], i) => {
      const X = 104 + i * 136, y = 1420;
      x.beginPath();
      x.arc(X, y, 48, 0, 7);
      x.fillStyle = c;
      x.fill();
      x.lineWidth = 6;
      x.strokeStyle = '#6b7274';
      x.stroke();
      x.fillStyle = '#1c2224';
      if (k) {
        for (const s of [-1, 1]) {
          x.beginPath();
          const a = X + s * (k > 0 ? 28 : 7), b = X + s * (k > 0 ? 7 : 28);
          x.moveTo(a, y);
          x.lineTo(b, y - 16);
          x.lineTo(b, y + 16);
          x.fill();
        }
        x.fillRect(X - 2, y - 22, 4, 44);
      } else {
        x.beginPath();
        x.arc(X, y - 4, 19, Math.PI, 0);
        x.lineTo(X + 25, y + 15);
        x.lineTo(X - 25, y + 15);
        x.fill();
        x.beginPath();
        x.arc(X, y + 21, 6, 0, 7);
        x.fill();
      }
    });
    for (let i = 0; i < 30; i++) {
      x.beginPath();
      x.arc(PW / 2 - 90 + (i % 10) * 20, 1590 + Math.floor(i / 10) * 20, 4.5, 0, 7);
      x.fill();
    }
  }
  calls(x, n) {
    x.lineWidth = 9;
    for (const [y, d, on] of [[165, 1, n < 4], [345, -1, n > 1]]) {
      if (!on) continue;
      x.beginPath();
      x.arc(90, n === 1 || n === 4 ? 255 : y, 62, 0, 7);
      x.fillStyle = '#23282a';
      x.fill();
      x.strokeStyle = '#ffbf70';
      x.stroke();
      const c = n === 1 || n === 4 ? 255 : y;
      x.fillStyle = '#ffd9a6';
      x.beginPath();
      x.moveTo(90, c - 28 * d);
      x.lineTo(122, c + 20 * d);
      x.lineTo(58, c + 20 * d);
      x.fill();
    }
  }
  guide(x, n) {
    x.fillStyle = '#3a4870';
    x.beginPath();
    x.roundRect(0, 0, 500, 700, 24);
    x.fill();
    STOPS.forEach(([s, name], i) => {
      const y = 28 + i * 164;
      if (s === n) {
        x.fillStyle = 'rgba(255,255,255,.16)';
        x.beginPath();
        x.roundRect(20, y, 460, 152, 18);
        x.fill();
      }
      x.fillStyle = '#fff';
      x.font = '700 92px "Instrument Sans", system-ui, sans-serif';
      x.fillText(String(s), 46, y + 108);
      x.font = `${s === n ? 650 : 500} 46px "Instrument Sans", system-ui, sans-serif`;
      x.fillText(name, 132, y + 92);
    });
  }

  // ---------------------------------------------------------------- what it does
  /** Brings signs and stairs in line with the storey you look at. */
  show() {
    const n = shown();
    this.rise.visible = n < 3;
    this.roof.visible = n === 3;
    this.lid(this.hi);
    this.signs.forEach((s) => s.redo(n + 1));
  }
  /** hi: you look in from above, without the ceilings. */
  lid(hi) {
    this.hi = hi;
    this.over.visible = !hi && shown() < 3;
    this.cap.visible = !hi && shown() === 3;
  }
  /** Under the pointer: a button of the panel (its storey), or 'lift' or 'stairs'. */
  hit(ray, inside, far = Infinity) {
    if (inside) {
      const h = ray.intersectObject(this.hot, false)[0];
      if (!h || h.distance > far) return null;
      const y = (1 - (this.hot.geometry.parameters.height * h.uv.y - 0.0233) / 1.1733) * PH,
        i = STOPS.findIndex((_, k) => Math.abs(y - BY(k)) < 92);
      return i < 0 ? null : STOPS[i][0];
    }
    const h = ray.intersectObjects(this.picks, false)[0];
    return h && h.distance < far ? h.object.userData.to : null;
  }
  lightUp(s) {
    if (this.over4 === s) return;
    this.over4 = s;
    this.panels[0].redo(shown() + 1);
  }
  /** Goes to a storey with you in it. go: what to do on arrival, with the doors still closed. */
  call(n, go, sound) {
    if (this.goal) return;
    const from = shown() + 1;
    if (n === from) return;
    Object.assign(this, { goal: n, at: from, t: 0, go, sound });
    this.panels[0].redo(from);
  }
  /** Whether the doors must be open (1) or closed (0). Nothing: whoever comes near decides. */
  want(inside) {
    return this.goal ? 0 : inside ? 1 : undefined;
  }
  update(dt) {
    this.leaf.rotation.y = -this.k * 1.5;
    if (!this.goal) return;
    this.t += dt;
    const from = shown() + 1,
      way = Math.sign(this.goal - from),
      at = from + way * Math.min(Math.abs(this.goal - from), Math.max(0, Math.floor((this.t - 1.1) / 0.9)));
    if (at !== this.at) {
      this.at = at;
      this.panels[0].redo(from);
    }
    if (this.t > 1.5 + 0.9 * Math.abs(this.goal - from)) {
      const { go, goal } = this;
      this.goal = this.at = undefined;
      go(goal);
      this.show();
      this.sound?.fx('lift', { x: 18.95, z: -8 });
    }
  }
}
