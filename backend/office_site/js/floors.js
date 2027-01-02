// Noxdock: the storeys above the office: a second floor with sixteen desks, and a restaurant for the staff on top of it.
//
// Every storey uses the same metres as the office, with its floor at 0. Only what and who is there changes, and what is outside moves
// down. So the camera, the windows, the light and the way people walk are the same everywhere, and nothing new has to be fetched.
// What stands where is in plan.js.
import * as THREE from 'three';
import { HIGH, COPIES, DINING, CHAIRS, view, shown } from './plan.js';
import { bite } from './orders.js';
import { Person } from './people.js';
import { closed } from './hours.js';
import { logo } from './mark.js';
import { patch } from './core.js';

const R = Math.random;
export class Floors {
  constructor(scene, room) {
    this.scene = scene;
    this.room = room;
    const g = (name) => {
      const o = new THREE.Group();
      o.name = name;
      scene.add(o);
      return o;
    };
    /** office: only there. desks: the office and the floor above it. */
    Object.assign(this, { office: g('office only'), desks: g('both offices'), second: g('second office'), top: g('restaurant') });
    this.furniture();
    room.floors = this;
    // the floor of the model has the shadows of the furniture in it that isn't here
    this.second.add(this.ground([0.03, 0.06, 5.94, 5.6], 'l__arch__floor'), this.ground([18.02, 0.03, 22.88, 4.74], 'l__arch__epoxy'), ...this.walls('#eef0f3', true));
    this.stairs = this.ground([19.56, 7.04, 21.29, 7.985], 'l__arch__floor'); // the shadows of two plants were there
    scene.add(this.stairs);
    this.show();
  }
  /** The group for what stands on one storey. */
  at(f) {
    return [null, this.office, this.second, this.top][f] || this.office;
  }
  /** The furniture of the model is one piece for each material. For each storey another list of triangles says what is there. */
  furniture() {
    const LOUNGE = [0.02, 0.6, 5.25, 4.85],
      DESKS = [6.2, 1.1, 15.8, 5.4],
      inside = (r, x0, x1, y0, y1) => x0 > r[0] && x1 < r[2] && y0 > r[1] && y1 < r[3];
    this.sets = [];
    for (const m of this.room.room.children) {
      if (!m.isMesh || !m.name.includes('__furn__')) continue;
      const g = m.geometry,
        p = g.attributes.position,
        ix = g.index.array,
        one = [],
        two = [],
        three = [],
        copy = COPIES.map(() => []);
      for (let i = 0; i < ix.length; i += 3) {
        const t = [ix[i], ix[i + 1], ix[i + 2]],
          X = t.map((v) => p.getX(v)),
          Y = t.map((v) => -p.getZ(v)),
          box = [Math.min(...X), Math.max(...X), Math.min(...Y), Math.max(...Y)],
          lounge = inside(LOUNGE, ...box);
        if (/(leaf|soil|paint)$/.test(m.name) && inside([19.4, 7.05, 21.29, 8.2], ...box)) continue; // plants where the door to the stairs is now
        one.push(...t);
        if (!lounge) two.push(...t);
        if (!lounge && !inside(DESKS, ...box)) three.push(...t);
        COPIES.forEach((c, k) => inside(c.from, ...box) && copy[k].push(...t));
      }
      const other = (list) => {
        const o = new THREE.BufferGeometry();
        for (const k in g.attributes) o.setAttribute(k, g.attributes[k]);
        o.setIndex(list);
        return o;
      };
      this.sets.push({ m, g: [null, one.length < ix.length ? other(one) : g, two.length < ix.length ? other(two) : g, three.length < ix.length ? other(three) : g] });
      copy.forEach((list, k) => {
        if (!list.length) return;
        // only the corners that are used, moved to the new place. They keep the light the model was given
        const at = new Map(),
          o = new THREE.BufferGeometry(),
          index = list.map((v) => (at.has(v) || at.set(v, at.size), at.get(v)));
        for (const n in g.attributes) {
          const a = g.attributes[n],
            b = new a.array.constructor(at.size * a.itemSize);
          for (const [v, i] of at) for (let j = 0; j < a.itemSize; j++) b[i * a.itemSize + j] = a.array[v * a.itemSize + j];
          if (n === 'position')
            for (let i = 0; i < at.size; i++) {
              b[i * 3] += COPIES[k].by[0];
              b[i * 3 + 2] -= COPIES[k].by[1];
            }
          o.setAttribute(n, new THREE.BufferAttribute(b, a.itemSize, a.normalized));
        }
        o.setIndex(index);
        const c = new THREE.Mesh(o, m.material);
        c.castShadow = m.castShadow;
        c.receiveShadow = true;
        c.matrixAutoUpdate = false;
        this.second.add(c);
      });
    }
  }
  /** A piece of floor of its own, just above that of the model, with the light of the place. r: plan x0, y0, x1, y1. like: whose look. */
  ground([x0, y0, x1, y1], like, look) {
    const nx = Math.ceil((x1 - x0) / 0.35),
      ny = Math.ceil((y1 - y0) / 0.35),
      o = new THREE.PlaneGeometry(x1 - x0, y1 - y0, nx, ny).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.012, -(y0 + y1) / 2),
      P = o.attributes.position,
      uv = o.attributes.uv,
      from = this.room.room.children.find((m) => m.name === like),
      D = new Uint8Array(P.count * 4),
      L = new Uint8Array(P.count * 4),
      pr = this.room.probes,
      q = Array.from({ length: 6 }, () => new THREE.Vector3()),
      byte = (v) => Math.round(255 * Math.sqrt(Math.min(1, v / 3)));
    // the picture lies on it as on the floor of the model: three corners tell how
    const s = from.geometry.attributes,
      ix = from.geometry.index.array;
    let A;
    for (let i = 0; i < ix.length && !A; i += 3) {
      const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]],
        M = new THREE.Matrix3().set(s.position.getX(a), s.position.getZ(a), 1, s.position.getX(b), s.position.getZ(b), 1, s.position.getX(c), s.position.getZ(c), 1);
      if (s.normal.getY(a) > 0.9 && Math.abs(M.determinant()) > 0.05) {
        M.invert();
        A = ['getX', 'getY'].map((k) => new THREE.Vector3(s.uv[k](a), s.uv[k](b), s.uv[k](c)).applyMatrix3(M));
      }
    }
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i),
        z = P.getZ(i);
      if (look) uv.setXY(i, x / 2.4, z / 2.4);
      else uv.setXY(i, A[0].x * x + A[0].y * z + A[0].z, A[1].x * x + A[1].y * z + A[1].z);
      pr.sample(x, 1.2, Math.min(-0.15, z), q, 12);
      D.set([byte(pr.up[0]), byte(pr.up[1]), byte(pr.up[2]), 255], i * 4);
      L.set([byte(pr.up[3]), byte(pr.up[4]), byte(pr.up[5]), 255], i * 4);
    }
    o.setAttribute('aLD', new THREE.BufferAttribute(D, 4, true));
    o.setAttribute('aLL', new THREE.BufferAttribute(L, 4, true));
    const m = new THREE.Mesh(o, patch(look || from.material.clone(), 'v', { range: 3 }));
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
  /** The two walls of the side room, painted again: those of the model have the shadows of the lab in them. koodh: with its pattern. */
  walls(paint, koodh) {
    const H = 3.58,
      pr = this.room.probes,
      q = Array.from({ length: 6 }, () => new THREE.Vector3()),
      byte = (v) => Math.round(255 * Math.sqrt(Math.min(1, v / 3)));
    // middle x and z, width, turn, and the side its light comes from
    return [[20.45, -4.715, 4.86, 0, 9], [22.865, -2.38, 4.68, -Math.PI / 2, 3]].map(([x, z, w, yaw, from], k) => {
      const g = new THREE.PlaneGeometry(w, H, 14, 9).rotateY(yaw).translate(x, H / 2 + 0.1, z),
        P = g.attributes.position,
        D = new Uint8Array(P.count * 4),
        L = new Uint8Array(P.count * 4);
      for (let i = 0; i < P.count; i++) {
        pr.sample(Math.min(22.2, P.getX(i)), Math.max(0.9, Math.min(1.9, P.getY(i))), Math.max(-4, Math.min(-0.2, P.getZ(i))), q, from); // a little into the room: in the corner stands something dark
        D.set([...pr.up.slice(0, 3).map(byte), 255], i * 4);
        L.set([...pr.up.slice(3).map(byte), 255], i * 4);
      }
      g.setAttribute('aLD', new THREE.BufferAttribute(D, 4, true));
      g.setAttribute('aLL', new THREE.BufferAttribute(L, 4, true));
      const cv = document.createElement('canvas'),
        c = cv.getContext('2d'),
        S = 200,
        step = 0.72 * S;
      cv.width = w * S;
      cv.height = H * S;
      c.fillStyle = paint;
      c.fillRect(0, 0, cv.width, cv.height);
      c.lineCap = 'round';
      c.lineWidth = step * 0.21;
      if (koodh)
        for (let j = -1; j < 6; j++)
          for (let i = -1; i < 8; i++) {
            const r = (n) => (Math.abs(Math.sin((i * 7 + j * 31 + k * 17 + n) * 12.9898)) * 43758.5453) % 1,
              up = r(3) < 0.2,
              a = (i + 0.2) * step,
              b = (j + 0.3) * step;
            if (r(1) < 0.3) continue;
            c.strokeStyle = `rgba(${r(5) < 0.5 ? '150,186,245' : '178,204,250'},${(0.15 + 0.65 * r(7)).toFixed(2)})`;
            c.beginPath();
            c.moveTo(a + (up ? step : 0), b);
            c.lineTo(a + (up ? 0 : step), b + step);
            c.stroke();
          }
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const m = new THREE.Mesh(g, patch(new THREE.MeshStandardMaterial({ map: t, roughness: 0.92 }), 'v', { range: 3 }));
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      return m;
    });
  }
  /** Brings the room in line with the storey you look at. */
  show() {
    const n = shown(),
      up = (n - 1) * HIGH,
      { out, country, door } = this.room;
    this.office.visible = n === 1;
    this.desks.visible = n < 3;
    this.second.visible = n === 2;
    this.top.visible = n === 3;
    if (n === 3) this.restaurant();
    for (const s of this.sets) s.m.geometry = s.g[n];
    country.share.uUp.value = up;
    out.group.position.y = -up;
    if (out.yard) out.yard.position.y = -up;
    out.between(n - 1);
    door?.floor(n + 1);
    this.room.lift?.show();
    if (n !== 3 && this.cook) this.cook.p.root.visible = false;
  }
  /** With Surroundings switched on again the terrace is a new one. */
  settle() {
    const y = this.room.out.yard;
    if (y) y.position.y = -(shown() - 1) * HIGH;
  }

  // ---------------------------------------------------------------- the restaurant, made the first time somebody goes there
  restaurant() {
    if (this.made || !this.things) return;
    this.made = true;
    const T = this.things,
      tex = this.room.tex,
      own = (g) => (this.top.add(g), g),
      cyl = (r, h, n = 24, r1 = r) => new THREE.CylinderGeometry(r, r1, h, n),
      box = (w, h, d) => new THREE.BoxGeometry(w, h, d),
      looks = (g) => ({
        oak: T.mat(g, { map: tex.oak_c, normalMap: tex.oak_n, roughness: 0.55 }),
        black: T.mat(g, { color: 0x17191a, roughness: 0.5, metalness: 0.3 }),
        green: T.mat(g, { color: 0x3f5f50, normalMap: tex.fabric_n, roughness: 0.95 }),
        rust: T.mat(g, { color: 0xa9603a, normalMap: tex.fabric_n, roughness: 0.95 }),
        white: T.mat(g, { color: 0xe9e5dc, roughness: 0.4 }),
        leaf: T.mat(g, { color: 0x45703b, roughness: 0.7, side: THREE.DoubleSide }),
        rug: T.mat(g, { color: 0xb9a98c, map: tex.rug_c, normalMap: tex.rug_n, roughness: 1 }),
        glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.3, 1.35) }),
      }),
      /** A wooden chair with a cushion and a curved back. x, z and its turn inside the group. */
      chair = (g, M, x, z, yaw, seat) => {
        const c = Math.cos(yaw),
          s = Math.sin(yaw),
          put = (geo, m, a, y, b, rx = 0, rz = 0) => {
            const o = T.add(g, geo, m, x + a * c + b * s, y, z - a * s + b * c, rx, yaw, rz);
            o.rotation.order = 'YXZ';
          };
        for (const a of [-0.17, 0.17]) {
          put(cyl(0.015, 0.44, 10, 0.011), M.oak, a, 0.22, 0.17, -0.05);
          put(cyl(0.015, 0.82, 10, 0.011), M.oak, a, 0.41, -0.19, -0.09);
        }
        put(box(0.4, 0.03, 0.4), M.oak, 0, 0.445, 0);
        const pad = new THREE.SphereGeometry(0.2, 22, 12);
        pad.scale(0.98, 0.13, 0.95);
        put(pad, seat, 0, 0.466, 0.005);
        // the back: part of a ring
        const back = new THREE.CylinderGeometry(0.34, 0.34, 0.17, 18, 1, true, Math.PI - 0.62, 1.24);
        put(back, M.back, 0, 0.77, 0.11);
      };
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z),
      plant = (g, M, y, k = 1) => {
        // a little vase with a few twigs
        T.add(g, cyl(0.028 * k, 0.1 * k, 18, 0.036 * k), M.white, 0, y + 0.05 * k, 0);
        for (let i = 0; i < 7; i++) {
          const a = i * 2.4,
            lean = 0.25 + 0.3 * ((i * 0.37) % 1),
            leaf = new THREE.SphereGeometry(0.04 * k, 8, 6);
          leaf.scale(0.5, 1.5, 0.14);
          leaf.rotateX(lean).rotateY(a);
          T.add(g, leaf, M.leaf, Math.sin(a) * 0.045 * k, y + (0.15 + 0.012 * i) * k, Math.cos(a) * 0.045 * k);
        }
      },
      plate = (g, M, x, y, z, what) => {
        T.add(g, cyl(0.1, 0.012, 30, 0.07), M.white, x, y + 0.006, z);
        if (!what) return;
        const f = bite(what),
          h = new THREE.Group();
        f.position.set(0, 0, 0);
        f.rotation.set(0, R() * 6, 0);
        h.add(f);
        h.scale.setScalar(0.01);
        h.position.set(x, y + 0.03, z);
        g.add(h);
      };
    const chairs = (t, g, M, cx, cz) => {
      CHAIRS.filter((c) => c[4] === t).forEach(([x, y, fx, fy], i) => chair(g, M, x - cx, -y - cz, Math.atan2(fx, -fy), (t + i) % 3 ? M.green : M.rust));
    };
    this.top.add(this.ground([0.03, 0.06, 17.9, 5.5], 'l__arch__floor', this.tiles()), this.ground([18.02, 0.03, 22.88, 4.74], 'l__arch__epoxy'), ...this.walls('#c9d0c3'));
    DINING.forEach(({ x, y, l, w }, t) => {
      const g = own(T.group(x, -y, 0.9)),
        M = looks(g),
        h = 0.745;
      M.back = T.mat(g, { map: tex.oak_c, roughness: 0.6, side: THREE.DoubleSide });
      T.add(g, box(l, 0.035, w), M.oak, 0, h - 0.0175, 0);
      for (const a of l > 2 ? [-l * 0.36, l * 0.36] : [0]) {
        T.add(g, cyl(0.035, h - 0.04, 18), M.black, a, (h - 0.04) / 2, 0);
        T.add(g, cyl(0.26, 0.022, 36, 0.28), M.black, a, 0.011, 0);
        T.add(g, cyl(0.13, 0.012, 24), M.black, a, h - 0.042, 0);
        // a lamp over the table
        const dome = new THREE.SphereGeometry(0.2, 32, 12, 0, 7, 0, Math.PI / 2);
        dome.scale(1, 0.72, 1);
        M.shade ??= T.mat(g, { color: 0x1d2423, roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide });
        T.add(g, dome, M.shade, a, 1.86, 0);
        T.add(g, cyl(0.004, 1.56, 6), M.black, a, 2.78, 0);
        T.add(g, new THREE.SphereGeometry(0.05, 16, 12), M.glow, a, 1.9, 0).castShadow = false;
      }
      chairs(t, g, M, x, -y);
      plant(g, M, h);
      T.add(g, cyl(0.019, 0.075, 12), M.white, 0.11, h + 0.037, 0.05);
      T.add(g, cyl(0.019, 0.075, 12), M.black, 0.15, h + 0.037, 0.02);
      T.fuse(g);
      T.shade(g, l * 1.15, w * 1.3, 0.5);
    });
    {
      // the glass room is for a lunch with a guest: the table is there already
      const g = own(T.group(2.6, -8.5, 0.9)),
        M = looks(g);
      M.back = T.mat(g, { map: tex.oak_c, roughness: 0.6, side: THREE.DoubleSide });
      chairs(-1, g, M, 2.6, -8.5);
      plant(g, M, 0.745, 1.5);
      for (const z of [-0.9, 0, 0.9]) for (const s of [-1, 1]) plate(g, M, s * 0.34, 0.745, z);
      T.fuse(g);
    }
    {
      // food on the counter, under a glass hood
      const g = own(T.group(8.8, -8.66, 1.1)),
        M = looks(g),
        y = 0.9135;
      T.add(g, box(1.3, 0.02, 0.42), M.oak, 0.2, y + 0.01, 0.16);
      ['sandwich', 'croissant', 'waffle', 'muffin', 'pizza'].forEach((k, i) => {
        plate(g, M, -0.3 + i * 0.25, y + 0.02, 0.07, k);
        plate(g, M, -0.3 + i * 0.25, y + 0.02, 0.27, k);
      });
      const glass = new THREE.Mesh(box(1.36, 0.26, 0.46), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.09, roughness: 0.03, depthWrite: false }));
      glass.position.set(0.2, y + 0.15, 0.16);
      glass.renderOrder = 3;
      g.add(glass);
      for (const a of [-0.48, 0.88]) for (const b of [-0.07, 0.39]) T.add(g, box(0.012, 0.27, 0.012), M.black, a, y + 0.145, b);
      for (let i = 0; i < 9; i++) T.add(g, cyl(0.1, 0.01, 28, 0.07), M.white, -1.0, y + 0.006 + i * 0.012, 0.1);
      T.fuse(g);
    }
    // the menu, where the big screen hangs in the office
    const c = document.createElement('canvas');
    c.width = 1420;
    c.height = 800;
    this.menu(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    const g = own(T.group(17.84, -7.55, 1.6)),
      M = looks(g);
    g.rotation.y = -Math.PI / 2;
    T.add(g, box(2.96, 1.72, 0.05), M.oak, 0, 1.58, -0.01);
    T.add(g, new THREE.PlaneGeometry(2.84, 1.6), T.mat(g, { map: t, roughness: 0.9 }), 0, 1.58, 0.017);
    g.traverse((o) => o.isMesh && (o.castShadow = false));
    T.light();
    this.hire();
  }
  /** The floor of the restaurant: large baked tiles. */
  tiles() {
    const q = document.createElement('canvas'),
      c = q.getContext('2d'),
      n = 1024,
      s = n / 6;
    q.width = q.height = n;
    c.fillStyle = '#8d8478';
    c.fillRect(0, 0, n, n);
    for (let i = 0; i < 36; i++) {
      const x = (i % 6) * s,
        y = Math.floor(i / 6) * s;
      c.fillStyle = `hsl(${23 + R() * 5} ${22 + R() * 6}% ${52 + R() * 4}%)`;
      c.beginPath();
      c.roundRect(x + 1.5, y + 1.5, s - 3, s - 3, 4);
      c.fill();
      for (let k = 0; k < 120; k++) {
        c.fillStyle = R() < 0.5 ? 'rgba(70,40,25,.05)' : 'rgba(255,235,215,.05)';
        c.fillRect(x + 3 + R() * (s - 20), y + 3 + R() * (s - 16), 2 + R() * 14, 1 + R() * 10);
      }
    }
    const t = new THREE.CanvasTexture(q);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.62 });
  }
  menu(c) {
    const F = (s, w = 600) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
    c.fillStyle = '#20302b';
    c.fillRect(0, 0, 1420, 800);
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = `rgba(255,255,255,${0.012 + R() * 0.02})`;
      c.fillRect(R() * 1420, R() * 800, 1 + R() * 26, 1);
    }
    logo(c, 'n', 130, 74, 92, true);
    c.fillStyle = '#f2ead9';
    F(84, 650);
    c.fillText('Restaurant', 205, 150);
    F(30, 500);
    c.fillStyle = '#b9c4b4';
    c.fillText('Open from 7:00 to 22:00', 1030, 146);
    c.fillRect(80, 212, 1260, 3);
    [['Sandwich', 'ham, cheese, lettuce'], ['Croissant', 'fresh from the oven'], ['Slice of pizza', 'tomato and mozzarella'], ['Waffle', 'warm, with sugar'], ['Muffin', 'chocolate'], ['Apple', 'from Haspengouw']].forEach(([a, b], i) => {
      const x = 80 + (i % 2) * 660,
        y = 320 + (i >> 1) * 158;
      c.fillStyle = '#f2ead9';
      F(54, 600);
      c.fillText(a, x, y);
      c.fillStyle = '#b9c4b4';
      F(33, 450);
      c.fillText(b, x, y + 48);
    });
  }
  /** The cook, behind the counter. Belongs to the building, like the people on the ground floor (ground.js). */
  async hire() {
    const id = 'Chef_Female_01';
    if (!((await this.lib.load(id)) || this.lib.has(id))) return;
    const p = new Person(this.lib, id, this.scene, this.room.probes);
    p.pos.set(8.6, 0, -9.62);
    p.play('idle', { fade: 0 });
    this.cook = { av: id, p, t: 2, x: 8.6, spd: 0 };
  }
  update(dt, cam, sim) {
    const o = this.cook;
    if (!o) return;
    const p = o.p,
      on = view.n === 3 && !view.out && !closed();
    p.root.visible = on;
    if (!on || dt <= 0) return;
    // whoever orders gets served: the cook comes over and talks
    const a = sim.agents.find((x) => x.orders && x.floor === 3);
    if (a) o.x = Math.min(9.9, Math.max(7.3, a.p.pos.x));
    else if ((o.t -= dt) < 0) {
      o.t = 5 + R() * 9;
      o.x = 7.3 + R() * 2.6;
      o.back = R() < 0.35;
      o.does = ['idle', 'idle2', 'look'][Math.floor(R() * 3)];
    }
    const dx = o.x - p.pos.x,
      far = Math.abs(dx) > 0.06,
      want = far ? Math.sign(dx) * (Math.PI / 2) : o.back && !a ? Math.PI : 0,
      e = ((want - p.yaw + Math.PI * 5) % (Math.PI * 2)) - Math.PI;
    p.setYaw(p.yaw + Math.sign(e) * Math.min(Math.abs(e), 3 * dt));
    const v = far && Math.abs(e) < 0.5 ? Math.min(0.9, 0.2 + Math.abs(dx) * 1.5) : 0;
    o.spd += (v - o.spd) * Math.min(1, 6 * dt);
    if (far) p.pos.x += Math.sign(dx) * Math.min(Math.abs(dx), o.spd * dt);
    if (far) p.play('walk', { fade: 0.25, rate: Math.max(0.55, o.spd / p.C.walk.speed) });
    else p.play(a ? 'talk' : p.C[o.does] ? o.does : 'idle', { fade: 0.4 });
    p.talking = !!a && !far;
    p.update(dt);
    p.post(dt, true);
    p.light();
  }
}
