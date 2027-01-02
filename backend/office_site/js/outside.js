// The building from outside: the ground floor under the office with its front and entrance, the terrace with benches and
// planters, and what is only there when you stand outside, the outer walls and the roof. The town around it is in
// town.js. People come down with the lift: it stands right under the one in the lobby upstairs (Office.down in sim.js).
import * as THREE from 'three';
import { patch, cube6, join, OUT } from './core.js';
import { GROUND as G, LIFT, DOOR, PLANTERS, SEAT, STANDS, LAMPS, TERRACE } from './street.js';
import { furnish } from './ground.js';
import { HIGH } from './plan.js';

const W0 = -0.42,
  W1 = 23.32, // the outer walls, west and east
  BACK = -11.7,
  UP = 2 * HIGH, // two more storeys on top of the office, see floors.js
  TOP = 4.35 + UP, // the edge of the roof
  UNDER = -0.5; // the ceiling of the ground floor
export function outside(scene, T, facade, panes, name, makeChair) {
  const g = new THREE.Group(), // the building: always there
    shell = new THREE.Group(), // only while you are out in the street: from above you want to look into the office
    airy = cube6(),
    warm = cube6(),
    glow = [];
  let yard = null; // the terrace, only with Surroundings
  scene.add(g, shell);
  shell.visible = false;
  const mat = (key, o, ac = airy, more = {}) => patch(new THREE.MeshStandardMaterial({ envMapIntensity: 0.4, ...o }), 'p', { ac, key: 'out-' + key, ...more });
  const M = {
    concrete: mat('concrete', { map: T.concrete_c, normalMap: T.concrete_n, roughness: 0.9, color: 0xd6d2ca }),
    dark: mat('dark', { color: 0x1c2023, roughness: 0.62, metalness: 0.2 }),
    wood: mat('wood', { map: T.oak_c, normalMap: T.oak_n, roughness: 0.75, color: 0xb98f68 }),
    roof: mat('roof', { map: T.concrete_c, roughness: 0.95, color: 0x8d8c88 }),
    // rooms on the ground floor have their own lamps
    floor: mat('gfloor', { map: T.concrete_c, roughness: 0.8, color: 0xb9b2a6 }, warm),
    wall: mat('gwall', { color: 0xcfc8bc, roughness: 0.95 }, warm),
    oak: mat('goak', { map: T.oak_c, normalMap: T.oak_n, roughness: 0.7 }, warm),
    inner: mat('ginner', { color: 0x24292c, roughness: 0.7 }, warm),
    cloth: mat('gcloth', { color: 0x3b5a5c, roughness: 0.95 }, warm),
    steel: mat('gsteel', { color: 0x9da2a3, metalness: 0.5, roughness: 0.6 }, warm),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffe2b8 }),
  };
  /** A box whose picture keeps its size in metres. m: how many metres one picture covers */
  const box = (p, m, x0, y0, z0, x1, y1, z1, size = 2, turn = false) => {
    const w = x1 - x0,
      h = y1 - y0,
      d = z1 - z0,
      b = new THREE.BoxGeometry(w, h, d),
      uv = b.attributes.uv,
      s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) {
      const [a, c] = s[i >> 2],
        u = (uv.getX(i) * a) / size + x0 * 0.37,
        v = (uv.getY(i) * c) / size + y0 * 0.21;
      turn ? uv.setXY(i, v, u) : uv.setXY(i, u, v);
    }
    const o = new THREE.Mesh(b, m);
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    o.castShadow = o.receiveShadow = true;
    p.add(o);
    return o;
  };
  const flat = (p, m, x0, z0, x1, z1, y, size, down) => {
    const b = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(down ? Math.PI / 2 : -Math.PI / 2),
      uv = b.attributes.uv;
    for (let i = 0; i < 4; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / size, (uv.getY(i) * (z1 - z0)) / size);
    const o = new THREE.Mesh(b, m);
    o.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    o.receiveShadow = true;
    p.add(o);
    return o;
  };

  // ---- the ground floor, seen through its windows
  flat(g, M.floor, W0, BACK + 0.2, W1, 0, G + 0.012, 3);
  // the stairs go through both (lift.js)
  const WELL = [19.74, -11.58, 22.22, -8.1],
    around = (m, z0, y, down) => {
      for (const [a, b, c, d] of [[W0, z0, WELL[0], 0], [WELL[2], z0, W1, 0], [WELL[0], WELL[3], WELL[2], 0], [WELL[0], z0, WELL[2], WELL[1]]]) if (d > b) flat(g, m, a, b, c, d, y, 3, down);
    };
  around(M.wall, BACK + 0.2, UNDER, true);
  around(M.inner, BACK, -0.07); // closes the space under the office for whoever looks from above
  box(g, M.wall, W0, G, -7.2, 17.4, UNDER, -7.0);
  box(g, M.oak, 6.2, G, -7.0, 12.6, UNDER, -6.92, 1.6, true);
  box(g, M.oak, 17.4, G, BACK + 0.2, 17.55, UNDER, -1.6, 1.6, true);
  box(g, M.wall, 20.35, G, -8.2, 20.5, UNDER, -7.84);
  box(g, M.wall, 20.35, G + 2.14, -7.84, 20.5, UNDER, -6.92); // over the door to the stairs
  box(g, M.wall, 20.35, G, -6.92, 20.5, UNDER, -1.6);
  // the lift stands under the one upstairs
  box(g, M.oak, 17.55, G, -8.2, LIFT.x - LIFT.w / 2, UNDER, -8.06, 1.6, true);
  box(g, M.oak, LIFT.x + LIFT.w / 2, G, -8.2, 20.35, UNDER, -8.06, 1.6, true);
  box(g, M.oak, LIFT.x - LIFT.w / 2, G + LIFT.h, -8.2, LIFT.x + LIFT.w / 2, UNDER, -8.06, 1.6, true);
  box(g, M.wall, 18.2, G, -9.6, 19.7, UNDER, -9.5);
  const leaves = [-1, 1].map((s) => {
      const o = box(g, M.steel, LIFT.x + (s * LIFT.w) / 4 - LIFT.w / 4, G + 0.014, -8.245, LIFT.x + (s * LIFT.w) / 4 + LIFT.w / 4, G + LIFT.h, -8.215);
      o.userData = { s, x: o.position.x };
      return o;
    }),
    tag = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.1), new THREE.MeshBasicMaterial({ map: digit('1'), transparent: true, depthWrite: false }));
  tag.position.set(LIFT.x, G + LIFT.h + 0.2, -8.05);
  g.add(tag);
  // everything that stands in there, and rows of lamps
  const within = new THREE.Group();
  g.add(within);
  const things = furnish(within, { box, flat, mat, M, warm, T, name, makeChair });
  for (const z of [-1.7, -3.7, -5.7]) box(g, M.lamp, 0.6, UNDER - 0.03, z - 0.04, 16.6, UNDER - 0.005, z + 0.04).castShadow = false;
  for (const z of [-2, -4.4, -6.8]) box(g, M.lamp, 18.25, UNDER - 0.03, z - 0.05, 19.65, UNDER - 0.005, z + 0.05).castShadow = false;

  // ---- the front: concrete piers, dark frames, glass from floor to ceiling, and an entrance under a canopy
  box(g, M.concrete, W0, UNDER, -0.3, W1, -0.03, 0.14, 3); // the edge of the floor above
  box(g, M.dark, W0, UNDER - 0.09, -0.12, W1, UNDER, 0.1);
  for (const x of [0, 3.45, 6.9, 10.35, 13.8, 17.25, 20.7, 23]) box(g, M.concrete, x - 0.22, G, -0.34, x + 0.22, UNDER, 0.12, 3);
  for (let x = 1.15; x < 22.9; x += 1.15) {
    if (x > 17.4 && x < 20.5) continue;
    if (Math.abs((x / 3.45) % 1) > 0.05 && Math.abs((x / 3.45) % 1) < 0.95) box(g, M.dark, x - 0.025, G, -0.1, x + 0.025, UNDER, 0);
  }
  box(g, M.dark, W0, G, -0.12, 17.3, G + 0.14, 0.02);
  box(g, M.dark, 20.6, G, -0.12, W1, G + 0.14, 0.02);
  const glass = (x0, x1, y0, y1, z, p = g) => {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), facade);
    o.position.set((x0 + x1) / 2, (y0 + y1) / 2, z);
    o.renderOrder = 3;
    p.add(o);
    panes.push(o);
    return o;
  };
  glass(W0, 17.3, G, UNDER, -0.05);
  glass(20.6, W1, G, UNDER, -0.05);
  glass(17.4, 20.5, G + DOOR.h, UNDER, -0.05);
  const l = DOOR.x - DOOR.w / 2,
    r = DOOR.x + DOOR.w / 2;
  glass(17.4, l, G, G + DOOR.h, -0.05);
  glass(r, 20.5, G, G + DOOR.h, -0.05);
  box(g, M.dark, 17.4, G + DOOR.h, -0.14, 20.5, G + DOOR.h + 0.09, 0.02);
  for (const x of [l - 0.05, r]) box(g, M.dark, x, G, -0.12, x + 0.05, G + DOOR.h, 0);
  // two leaves that slide apart
  const slide = [-1, 1].map((s) => {
    const o = new THREE.Group(),
      a = s < 0 ? l : DOOR.x,
      b = a + DOOR.w / 2;
    for (const [x0, x1, y0, y1] of [
      [a, b, G + 0.02, G + 0.1],
      [a, b, G + DOOR.h - 0.07, G + DOOR.h],
      [a, a + 0.045, G + 0.1, G + DOOR.h - 0.07],
      [b - 0.045, b, G + 0.1, G + DOOR.h - 0.07],
    ])
      box(o, M.dark, x0, y0, -0.2, x1, y1, -0.16);
    glass(a, b, G + 0.02, G + DOOR.h, -0.18, o);
    o.userData = { s };
    g.add(o);
    return o;
  });
  box(g, M.dark, 17.2, G + 2.78, 0, 20.7, G + 2.92, 1.75);
  flat(g, M.wood, 17.25, 0.05, 20.65, 1.7, G + 2.778, 1.6, true);
  const spot = box(g, M.lamp, 18.2, G + 2.765, 0.85, 19.7, G + 2.775, 0.91);
  spot.castShadow = false;
  // the name over the entrance, the same as on the wall upstairs
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.55), new THREE.MeshBasicMaterial({ map: name, transparent: true, depthWrite: false }));
  sign.position.set(DOOR.x, G + 3.23, 1.76); // on the front edge of the canopy, or that would hide it from the street
  sign.renderOrder = 4;
  g.add(sign);
  box(g, M.dark, DOOR.x - 1.5, G + 2.92, 1.7, DOOR.x + 1.5, G + 3.53, 1.75);

  // ---- walls on the other sides
  for (const [x0, x1] of [[W0 - 0.02, W0 + 0.02], [W1 - 0.02, W1 + 0.02]]) box(g, M.concrete, x0, G, BACK, x1, -0.03, 0.1, 3);
  box(g, M.concrete, W0, G, BACK - 0.04, W1, -0.03, BACK, 3);
  // the second storey and the roof
  box(shell, M.concrete, W0 - 0.02, -0.03, BACK, W0 + 0.02, TOP, 0.14, 3);
  box(shell, M.concrete, W1 - 0.02, -0.03, BACK, W1 + 0.02, TOP, 0.14, 3);
  box(shell, M.concrete, W0, -0.03, BACK - 0.04, W1, TOP, BACK, 3);
  for (const y of [3.5, 3.5 + HIGH, 3.5 + UP]) box(shell, M.concrete, W0, y, -0.25, W1, y > UP ? TOP : y + 0.58, 0.14, 3);
  for (const x of [0, 5.75, 11.5, 17.25, 23]) box(shell, M.concrete, x - 0.2, 4, -0.2, x + 0.2, 3.6 + UP, 0.1, 3); // the windows between them are in town.js
  box(shell, M.dark, W0 - 0.05, TOP, -0.3, W1 + 0.05, TOP + 0.06, 0.2);
  flat(shell, M.roof, W0, BACK, W1, 0, 3.9 + UP, 3);
  for (const [x, z, w, h] of [[4, -6, 2.2, 1.15], [7, -6.4, 1.6, 0.9], [18.9, -8.7, 2.4, 1.9]]) {
    box(shell, M.steel, x - w / 2, 3.9 + UP, z - 0.8, x + w / 2, 3.9 + UP + h, z + 0.8);
    box(shell, M.dark, x - w / 2 + 0.15, 4.0 + UP, z + 0.8, x + w / 2 - 0.15, 3.8 + UP + h, z + 0.82);
  }

  // a large one on the edge of the roof
  const top = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 0.783), sign.material);
  top.position.set(7.2, 3.93 + UP, 0.17);
  top.renderOrder = 4;
  shell.add(top);
  // over 600 boxes and cushions, but few materials
  join(within, things.thin);
  join(g, [...leaves, ...panes, tag, sign]);
  join(shell, [top]);

  // the storeys under you when you are higher up: seen from above, without the roof
  const under = [1, 2].map((n) => {
    const o = new THREE.Group(),
      y = -n * HIGH;
    box(o, M.concrete, W0, y - 0.03, BACK, W1, y + HIGH - 0.07, -0.16, 3);
    box(o, M.dark, W0 + 0.1, y + 0.1, -0.16, W1 - 0.1, y + 3.4, -0.1);
    for (let i = 0; i < 16; i++) box(o, M.lamp, 0.3 + i * 1.43, y + 0.25, -0.1, 1.5 + i * 1.43, y + 3.25, -0.09).castShadow = false;
    o.visible = false;
    join(o, []);
    scene.add(o);
    return o;
  });
  // ---- in front of it: the terrace with benches, planters with tall grass, low lamps
  const terrace = () => {
    const y = new THREE.Group(),
      own = { paving: mat('paving', { map: paving(), roughness: 0.92 }), soil: mat('soil', { color: 0x1d1510, roughness: 1 }) };
    box(y, own.paving, TERRACE[0], G - 0.3, TERRACE[1], TERRACE[2], G + 0.012, TERRACE[3], 2.4);
    flat(y, M.dark, 17.7, 0.35, 20.2, 1.55, G + 0.02, 1); // a mat
    // benches, planters with tall grass, low lamps
    for (const [x, z0] of STANDS) {
      const z = z0 - 3.35;
      for (const s of [-0.85, 0.85]) box(y, M.concrete, x + s - 0.09, G, z + 3.1, x + s + 0.09, G + SEAT - 0.05, z + 3.6, 2);
      for (let i = 0; i < 5; i++) box(y, M.wood, x - 1.1, G + SEAT - 0.05, z + 3.09 + i * 0.105, x + 1.1, G + SEAT, z + 3.18 + i * 0.105, 1.6);
      for (let i = 0; i < 3; i++) box(y, M.wood, x - 1.1, G + 0.56 + i * 0.115, z + 2.98 - i * 0.02, x + 1.1, G + 0.655 + i * 0.115, z + 3.01 - i * 0.02, 1.6);
      for (const s of [-0.85, 0.85]) box(y, M.dark, x + s - 0.03, G + 0.38, z + 2.93, x + s + 0.03, G + 0.9, z + 2.97);
    }
    const blades = grass(),
      many = [];
    for (const [x, z, w, d] of PLANTERS) {
      const a = x - w / 2,
        b = x + w / 2,
        h = 0.46;
      box(y, M.dark, a, G, z - d / 2, b, G + h, z - d / 2 + 0.05);
      box(y, M.dark, a, G, z + d / 2 - 0.05, b, G + h, z + d / 2);
      box(y, M.dark, a, G, z - d / 2, a + 0.05, G + h, z + d / 2);
      box(y, M.dark, b - 0.05, G, z - d / 2, b, G + h, z + d / 2);
      flat(y, own.soil, a, z - d / 2, b, z + d / 2, G + h - 0.05, 1);
      for (let u = a + 0.2; u < b - 0.1; u += 0.27) for (const v of [-0.2, 0.06, 0.24]) many.push([u + rnd() * 0.12, z + (v + rnd() * 0.08) * (d / 0.8), 0.72 + rnd() * 0.5]);
    }
    own.grass = mat('grass', { vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    const field = new THREE.InstancedMesh(blades, own.grass, many.length),
      m4 = new THREE.Matrix4(),
      q = new THREE.Quaternion();
    many.forEach(([x, z, s], i) => field.setMatrixAt(i, m4.compose(new THREE.Vector3(x, G + 0.4, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 7), new THREE.Vector3(s, s, s))));
    field.castShadow = field.receiveShadow = true;
    field.frustumCulled = false;
    y.add(field);
    for (const [x, z] of LAMPS) {
      box(y, M.dark, x - 0.05, G, z - 0.05, x + 0.05, G + 0.85, z + 0.05);
      box(y, M.lamp, x - 0.055, G + 0.72, z - 0.055, x + 0.055, G + 0.8, z + 0.055).castShadow = false;
    }
    // after dark light falls out of the windows and lies around the lamps
    const pool = (x, z, w, d, k, shape) => {
      const o = new THREE.Mesh(
        new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ map: shade(shape), color: 0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      o.position.set(x, G + 0.016, z);
      o.renderOrder = 1;
      o.userData.k = k;
      glow.push(o);
      y.add(o);
    };
    pool(8.4, 2.6, 17.8, 5.2, 0.3, 'front');
    pool(18.95, 2.4, 4.6, 4.8, 0.55, 'front');
    for (const [x, z] of LAMPS.slice(0, 2)) pool(x, z - 0.8, 3, 1.6, 0.3, 'round');
    join(y, glow);
    y.userData.own = own;
    scene.add(y);
    return y;
  };

  const day = new THREE.Vector3(),
    dusk = new THREE.Vector3();
  return {
    group: g,
    shell,
    /** Shows the n storeys between you and the ground floor. */
    between(n) {
      under.forEach((o, i) => (o.visible = i < n && !shell.visible));
    },
    under,
    within,
    k: 0,
    lift: 0,
    /** The terrace, or null. */
    get yard() {
      return yard;
    },
    /** Puts the terrace there, or takes it out of memory. */
    front(on) {
      if (on === !!yard) return;
      if (on) return void (yard = terrace());
      yard.removeFromParent();
      yard.traverse((o) => o.geometry?.dispose());
      for (const o of [...Object.values(yard.userData.own), ...glow.map((x) => x.material)]) (o.map?.dispose(), o.dispose());
      glow.length = 0;
      yard = null;
    },
    /** What must not be in the picture for contact shadows. */
    get thin() {
      return [tag, sign, top, ...glow, ...things.thin];
    },
    open(k) {
      this.lift = k;
      for (const o of leaves) o.position.x = o.userData.x + (o.userData.s * k * LIFT.w) / 2;
    },
    door(k) {
      this.k = k;
      for (const o of slide) o.position.x = o.userData.s * k * (DOOR.w / 2 - 0.08);
    },
    /** v: 1 by day, 0 after dark. */
    light(v, cloud) {
      const d = Math.pow(v, 1.7);
      // from east, west, above, below, the street's side, the building's side
      [[1.05, 1.1, 1.2], [1.05, 1.1, 1.2], [1.3, 1.36, 1.46], [0.55, 0.52, 0.48], [1.2, 1.24, 1.3], [0.75, 0.75, 0.78]].forEach((c, i) => {
        day.set(...c).multiplyScalar(1 - cloud * 0.12);
        dusk.set(0.15, 0.165, 0.21).multiplyScalar([0.8, 0.8, 1, 0.5, 0.75, 1.1][i]);
        if (i === 5 || i === 2) dusk.add(lampshine); // from the windows, and from the street lamps above
        airy[i].copy(dusk).lerp(day, d);
        warm[i].set(1.15, 0.94, 0.7).multiplyScalar([0.5, 0.5, 0.75, 0.4, 0.55, 0.5][i] * (0.8 + 0.2 * d));
      });
      things.light(d);
      OUT.day = airy;
      OUT.warm = warm;
      for (const o of glow) o.material.color.setRGB(1, 0.72, 0.42).multiplyScalar(o.userData.k * (1 - d));
      M.lamp.color.setRGB(3.4, 2.75, 1.9);
      sign.material.color.setScalar(1.2 + d * 0.8);
    },
  };
}
const lampshine = new THREE.Vector3(0.16, 0.11, 0.06);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** One tuft of tall grass: thin bent blades, darker at the foot. */
function grass() {
  const P = [],
    N = [],
    C = [],
    I = [];
  for (let b = 0; b < 46; b++) {
    const a = rnd() * 6.283,
      far = 0.1 + rnd() * 0.36,
      h = 0.45 + rnd() * 0.5,
      w = 0.0042 + rnd() * 0.004,
      x0 = (rnd() - 0.5) * 0.13,
      z0 = (rnd() - 0.5) * 0.13,
      c = [0.11 + rnd() * 0.1, 0.2 + rnd() * 0.12, 0.035 + rnd() * 0.035],
      n = P.length / 3;
    for (let i = 0; i <= 5; i++) {
      const t = i / 5,
        r = far * t * t,
        y = h * (t - 0.28 * t * t * (far / 0.46)),
        s = w * (1 - t * t * 0.96);
      for (const k of [-1, 1]) {
        P.push(x0 + Math.cos(a) * r - Math.sin(a) * s * k, y, z0 + Math.sin(a) * r + Math.cos(a) * s * k);
        N.push(Math.cos(a) * 0.4, 0.85, Math.sin(a) * 0.4);
        const l = 0.35 + 0.95 * t;
        C.push(c[0] * l, c[1] * l, c[2] * l);
      }
      if (i) I.push(n + i * 2 - 2, n + i * 2 - 1, n + i * 2, n + i * 2 - 1, n + i * 2 + 1, n + i * 2);
    }
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  o.setIndex(I);
  return o;
}
/** Four slabs of pale stone, drawn here: grain, a tone of their own, and dark joints. */
function paving() {
  const n = 1024,
    c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d'),
    d = x.createImageData(n, n),
    wide = Array.from({ length: 64 * 64 }, rnd),
    soft = (u, v) => {
      const i = Math.floor(u),
        j = Math.floor(v),
        a = u - i,
        b = v - j,
        q = (s, t) => wide[(t & 63) * 64 + (s & 63)];
      return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
    },
    tone = [1, 0.93, 0.955, 1.035];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i % 512,
        v = j % 512,
        e = Math.min(u, v, 511 - u, 511 - v),
        k = tone[(i >> 9) + (j >> 9) * 2] * (0.9 + 0.12 * soft(i / 16, j / 16) + 0.07 * soft(i / 64, j / 64) + 0.13 * (rnd() - 0.5)) * (rnd() < 0.02 ? 0.72 : 1) * (e < 2.2 ? 0.3 : e < 5 ? 0.86 : 1);
      d.data.set([158 * k, 153 * k, 144 * k, 255], (j * n + i) * 4);
    }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function digit(t) {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 80;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0d0e';
  x.beginPath();
  x.roundRect(0, 0, 192, 80, 12);
  x.fill();
  x.font = '600 58px "Instrument Sans", system-ui, sans-serif';
  x.fillStyle = '#ffb45c';
  x.textAlign = 'center';
  x.fillText(t, 96, 60);
  const m = new THREE.CanvasTexture(c);
  m.colorSpace = THREE.SRGBColorSpace;
  return m;
}
const shades = {};
function shade(shape) {
  if (shades[shape]) return shades[shape];
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d'),
    d = x.createImageData(128, 128);
  for (let j = 0; j < 128; j++)
    for (let i = 0; i < 128; i++) {
      const u = (i + 0.5) / 64 - 1,
        v = (j + 0.5) / 128,
        s = (a, b, t) => ((t = Math.min(1, Math.max(0, (t - a) / (b - a)))), t * t * (3 - 2 * t)),
        k = shape === 'round' ? s(1, 0, Math.hypot(u, v * 2 - 1)) ** 2 : s(1, 0.55, Math.abs(u)) * s(1, 0, v) ** 1.6;
      d.data.set([k * 255, k * 255, k * 255, 255], (j * 128 + i) * 4);
    }
  x.putImageData(d, 0, 0);
  return (shades[shape] = new THREE.CanvasTexture(c));
}
