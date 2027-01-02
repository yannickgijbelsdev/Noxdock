// Things for the robots and for three of the roles: charging dock, fleet screen, small kits on desks, cups. The server room is in lab.js.
// Like everything in fun/things.js they take their light from the probes, so nothing has to be baked again.
import { shown } from '../plan.js';
import * as THREE from 'three';
import { patch, cube6 } from '../core.js';
import { drawWeather } from '../weather.js';
import { drawStation, onAir } from '../station.js';
import { Lab, BENCH, TABLE } from './lab.js';
const V = THREE.Vector3;
/** Where they stand, in floor-plan metres. nav.js has the same places as furniture to walk around. */
export const DOCK = { x: 5.62, y: 9.55, sx: 5.99, sy: 9.55, fx: 1, fy: 0 }, // s: where the robot stands, f: which way it faces
  PAD = { x: 5.7, y: 10.5 },
  FLEET = { x: 5.72, y: 8.15 };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d),
  cyl = (r, h, n = 24, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n),
  tube = (p, r, n = 24) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new V(...q))), n, r, 7);
const picture = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return { c: c.getContext('2d'), t, w, h };
};
const glow = (t, e = 1) =>
  new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.22, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: e, envMapIntensity: 0.5 });
export class Gear {
  constructor(things) {
    this.T = things;
    this.kits = new Map();
    this.items = new Map(); // what you chose for a project's desk
    this.itemOf = () => '';
    this.cups = [];
    this.beacons = [];
    this.plates = [];
    this.micro = [];
    this.both = [];
    this.fleet();
    this.dock();
    this.statusLights();
    this.deskPlates();
    this.workstationProps();
    this.serverRack();
    this.worldClocks();
    this.printerStation();
    this.facilityProps();
    this.lab = new Lab(things);
    for (let i = 0; i < 4; i++) this.cup(i);
    // coffee running from the machine into a cup
    this.stream = new THREE.Mesh(cyl(0.0022, 0.075, 8), new THREE.MeshStandardMaterial({ color: 0x2a140a, roughness: 0.2 }));
    this.stream.position.set(7.11, 0.985, -10.49);
    this.stream.visible = false;
    things.scene.add(this.stream);
    this.robot = things.pick('coffee', 6, 0.95, -9.5, 0.62, 1.85, 0.62);
    // Noxdock: what belongs to a desk, to the charger of the coffee robot and to its machine is on both floors with desks
    for (const g of [...this.micro, ...this.both]) things.R.floors?.desks.add(g);
    for (const o of [this.stream, ...this.cups.map((c) => c.g)]) things.R.floors?.scene.add(o);
    things.light();
  }
  /** Puts the right things on the desks and redraws the screens, a few times a second and only when they can be seen. */
  update(dt, sim, cam) {
    this.clock = (this.clock || 0) + dt;
    if ((this.kitT = (this.kitT || 0) - dt) < 0) {
      this.kitT = 0.4;
      for (const s of sim.seats)
        if (s.kind === 'desk') {
          const a = sim.agents.find((a) => a.home === s);
          this.kit(s, a?.job);
          this.item(s, a && !a.off && !a.leaving ? this.itemOf(a) : '');
        }
    }
    this.updateLights(sim);
    if ((this.plateT = (this.plateT || 0) - dt) < 0) {
      this.plateT = 0.5;
      this.updatePlates(sim);
    }
    const seen = (x, y, z, r) => cam.position.distanceTo(P.set(x, y, z)) < r && P.project(cam).z < 1 && Math.abs(P.x) < 1.4 && Math.abs(P.y) < 1.5;
    if ((this.mapT = (this.mapT || 0) - dt) < 0) {
      const near = seen(FLEET.x, 1.45, -FLEET.y, 9);
      this.mapT = near ? 1 : 5;
      (onAir(this.clock) ? drawStation : drawWeather)(this.map.c);
      this.map.t.needsUpdate = true;
    }
    if ((this.labT = (this.labT || 0) - dt) < 0 && (seen(BENCH.x, 1.3, -BENCH.y, 8) || seen(TABLE.x, 1.1, -TABLE.y, 8))) {
      this.labT = 0.16;
      this.lab.draw(this.clock, !!this.using);
    }
    if ((this.rackT = (this.rackT || 0) - dt) < 0 && this.rackLed) {
      this.rackT = seen(17.66, 1.1, -9.4, 11) ? 0.28 : 1.8;
      this.drawRack();
    }
    if ((this.clkT = (this.clkT || 0) - dt) < 0 && this.clockStrip) {
      this.clkT = 5;
      this.drawWorldClocks();
    }
  }
  // ---- the big screen with the weather of your own town (Noxdock)
  fleet() {
    const T = this.T,
      g = T.group(FLEET.x, -FLEET.y, 1.2),
      dark = T.mat(g, { color: 0x17191b, roughness: 0.42, metalness: 0.3 }),
      steel = T.mat(g, { color: 0x6f7476, roughness: 0.35, metalness: 0.8 });
    g.rotation.y = Math.PI / 2;
    this.map = picture(1200, 690);
    T.add(g, box(1.44, 0.84, 0.045), dark, 0, 1.45, 0);
    T.add(g, box(0.5, 0.4, 0.05), dark, 0, 1.4, -0.04);
    for (const s of [-1, 1]) {
      T.add(g, box(0.045, 1.2, 0.045), steel, s * 0.3, 0.75, -0.07);
      T.add(g, box(0.05, 0.035, 0.42), steel, s * 0.3, 0.075, 0);
      for (const z of [-0.18, 0.18]) T.add(g, cyl(0.03, 0.022, 18), dark, s * 0.3, 0.031, z, 0, 0, Math.PI / 2);
    }
    T.add(g, box(0.6, 0.05, 0.03), steel, 0, 0.45, -0.07);
    T.add(g, tube([[0.1, 1.2, -0.08], [0.12, 0.7, -0.12], [0.2, 0.2, -0.13], [0.24, 0.02, -0.17]], 0.006), dark);
    T.fuse(g);
    this.screen = glow(this.map.t, 1.05);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.805), this.screen);
    m.position.set(0, 1.45, 0.0235);
    g.add(m);
    T.shade(g, 1.0, 0.6, 0.45);
    T.pick('fleet', FLEET.x, 1.45, -FLEET.y, 0.12, 0.86, 1.46);
  }
  // ---- where the robots charge
  dock() {
    const T = this.T,
      g = this.both[this.both.push(T.group(DOCK.x, -DOCK.y, 0.8)) - 1],
      white = T.mat(g, { color: 0xe4e2dc, roughness: 0.38, clear: true }),
      dark = T.mat(g, { color: 0x1b1e20, roughness: 0.5 }),
      orange = T.mat(g, { color: 0xd9602f, roughness: 0.45 });
    g.rotation.y = Math.PI / 2;
    T.add(g, box(0.4, 1.28, 0.07), white, 0, 0.66, -0.06);
    T.add(g, box(0.3, 1.1, 0.02), dark, 0, 0.68, -0.018);
    T.add(g, box(0.5, 0.022, 0.62), dark, 0, 0.012, 0.29);
    T.add(g, box(0.5, 0.004, 0.03), orange, 0, 0.0245, 0.585);
    for (const s of [-1, 1]) T.add(g, box(0.035, 0.06, 0.03), orange, s * 0.06, 1.0, 0);
    T.fuse(g);
    this.level = new THREE.MeshStandardMaterial({ color: 0x0a0d0d, emissive: 0x46d6a4, emissiveIntensity: 1.6, roughness: 0.4 });
    const bar = (this.bar = new THREE.Mesh(box(0.022, 0.6, 0.006).translate(0, 0.3, 0), this.level));
    bar.position.set(0.12, 0.42, -0.005);
    g.add(bar);
    T.shade(g, 0.8, 0.95, 0.5, 0, 0.28);
    // a flat plate for the tray robot
    const p = T.group(PAD.x, -PAD.y, 0.3);
    T.add(p, cyl(0.24, 0.012, 48, 0.232), T.mat(p, { color: 0x1b1e20, roughness: 0.5 }), 0, 0.016, 0);
    T.add(p, new THREE.TorusGeometry(0.2, 0.004, 6, 60), T.mat(p, { color: 0xd9602f, roughness: 0.45 }), 0, 0.022, 0, Math.PI / 2);
  }
  // ---- physical desk status lights (busylights) on each workstation
  statusLights() {
    const T = this.T,
      baseG = cyl(0.017, 0.014, 18, 0.015),
      lensG = cyl(0.012, 0.042, 18, 0.011),
      capG = cyl(0.0115, 0.004, 18, 0.011);
    for (const s of T.R.layout.seats) {
      if (s.kind !== 'desk' || !s.origin) continue;
      const c = Math.cos(s.rz),
        sn = Math.sin(s.rz),
        lx = 0.31,
        ly = 0.725,
        wx = s.origin[0] + lx * c - ly * sn,
        wy = s.origin[1] + lx * sn + ly * c,
        g = T.group(wx, -wy, 0.78),
        metal = T.mat(g, { color: 0x222629, roughness: 0.38, metalness: 0.7 }),
        y = 0.7405;
      T.add(g, baseG, metal, 0, y + 0.007, 0);
      T.add(g, capG, metal, 0, y + 0.058, 0);
      T.fuse(g);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x1d2224,
        roughness: 0.28,
        metalness: 0.05,
        emissive: 0x000000,
        emissiveIntensity: 0,
      });
      const lens = new THREE.Mesh(lensG, mat);
      lens.position.set(0, y + 0.035, 0);
      g.add(lens);
      g.traverse((o) => {
        if (o.isMesh) o.castShadow = false;
      });
      this.micro.push(g);
      this.beacons.push({ id: s.id, mat });
    }
  }
  updateLights(sim) {
    const pulse = 0.5 + 0.5 * Math.sin((this.clock || 0) * 6.2),
      boost = this.theme === 'noc' ? 1.38 : this.theme === 'lab' ? 1.15 : 1;
    for (const b of this.beacons) {
      const a = sim.agents.find((x) => !x.off && x.home?.n === b.id && x.home.floor === shown());
      let hex = 0x000000,
        e = 0;
      if (a) {
        const st = a.state;
        if (st === 'need') {
          hex = 0xff9a26;
          e = 1.45 + 1.25 * pulse;
        } else if (st === 'work') {
          hex = 0x24b082;
          e = 1.15;
        } else if (st === 'think') {
          hex = 0x4288e6;
          e = 1.05;
        } else if (st === 'failed') {
          hex = 0xdc3e30;
          e = 1.2 + 0.7 * pulse;
        } else if (st === 'quiet') {
          hex = 0x8d9594;
          e = 0.45;
        } else if (a.seat?.n === b.id) {
          hex = 0x526063;
          e = 0.25;
        }
      }
      b.mat.emissive.setHex(hex);
      b.mat.emissiveIntensity = e * boost;
    }
  }
  // ---- physical brushed-aluminum desk nameplates on each workstation
  deskPlates() {
    const T = this.T,
      standG = box(0.186, 0.048, 0.012);
    for (const s of T.R.layout.seats) {
      if (s.kind !== 'desk' || !s.origin) continue;
      const g = T.group(s.origin[0], -s.origin[1], 0.78),
        alu = T.mat(g, { color: 0xa2a8ac, roughness: 0.32, metalness: 0.82 }),
        y = 0.7405;
      g.rotation.y = s.rz;
      const holder = new THREE.Group();
      holder.position.set(0.45, y + 0.021, -0.05);
      holder.rotation.set(-0.32, -0.16, 0);
      const body = new THREE.Mesh(standG, alu);
      body.receiveShadow = true;
      holder.add(body);
      const pic = picture(256, 68),
        mat = patch(new THREE.MeshStandardMaterial({ map: pic.t, roughness: 0.42, metalness: 0.15 }), 'p', { ac: g.userData.ac, key: 'plate' }),
        face = new THREE.Mesh(new THREE.PlaneGeometry(0.176, 0.042), mat);
      face.position.z = 0.0068;
      holder.add(face);
      g.add(holder);
      this.micro.push(g);
      this.plates.push({ id: s.id, pic, key: '' });
    }
  }
  updatePlates(sim) {
    const cols = { work: '#24b082', think: '#4288e6', need: '#ff9a26', failed: '#dc3e30', meet: '#8a63c9', talk: '#8a63c9', quiet: '#8d9594' };
    for (const p of this.plates) {
      const a = sim.agents.find((x) => !x.off && x.home?.n === p.id && x.home.floor === shown()),
        name = a ? a.name : `Desk ${p.id + 1}`,
        sub = a ? (a.d?.project || a.role || a.job || 'Active') : 'Available',
        st = a ? a.state : 'empty',
        key = `${name}|${sub}|${st}`;
      if (key === p.key) continue;
      p.key = key;
      const c = p.pic.c;
      c.fillStyle = '#171c20';
      c.fillRect(0, 0, 256, 68);
      c.fillStyle = cols[st] || '#4a555a';
      c.fillRect(0, 0, 8, 68);
      c.beginPath();
      c.arc(24, 24, 5.5, 0, 7);
      c.fill();
      c.fillStyle = a ? '#f0f5f4' : '#7b878a';
      c.font = '600 22px "Instrument Sans", system-ui, sans-serif';
      c.fillText(name.slice(0, 18), 38, 31);
      c.fillStyle = '#90a3a6';
      c.font = '500 15px ui-monospace, Menlo, Consolas, monospace';
      c.fillText(String(sub).slice(0, 24), 20, 54);
      p.pic.t.needsUpdate = true;
    }
  }
  // ---- lived-in workstation props (USB-C docks + cables, sticky notes, headphones, water bottles, under-desk bins)
  workstationProps() {
    const T = this.T,
      screens = T.R.layout.screens,
      noteCols = [0xf5df78, 0x9cdbc0, 0xf2b596];
    for (const s of T.R.layout.seats) {
      if (s.kind !== 'desk' || !s.origin) continue;
      const k = s.id,
        g = T.group(s.origin[0], -s.origin[1], 0.8),
        M = (col, r = 0.5, m = 0) => T.mat(g, { color: col, roughness: r, metalness: m }),
        dark = M(0x191b1d, 0.48),
        alu = M(0x9ca2a6, 0.32, 0.85),
        pad = M(0x282b2e, 0.78),
        y = 0.7405;
      g.rotation.y = s.rz;
      // 1. USB-C aluminum hub + routed desk cable to rear cable channel
      T.add(g, box(0.115, 0.015, 0.046), alu, -0.25, y + 0.0075, -0.45, 0, 0.06);
      T.add(g, box(0.095, 0.007, 0.003), dark, -0.25, y + 0.0075, -0.426, 0, 0.06);
      T.add(g, tube([[-0.25, y + 0.006, -0.473], [-0.24, y + 0.004, -0.58], [-0.18, y + 0.004, -0.68], [-0.12, y - 0.01, -0.75]], 0.0028, 16), dark);
      // subtle power/charging cable from keyboard back toward tray
      T.add(g, tube([[-0.02, y + 0.004, -0.24], [-0.02, y + 0.003, -0.45], [0.0, y + 0.003, -0.71]], 0.0022, 12), dark);
      // 2. over-ear studio headphones on desk stand (desks 0, 2, 4, 6)
      if (k % 2 === 0) {
        const hx = -0.63,
          hz = -0.14;
        T.add(g, cyl(0.048, 0.008, 20), dark, hx, y + 0.004, hz);
        T.add(g, cyl(0.006, 0.23, 12), alu, hx, y + 0.12, hz);
        T.add(g, box(0.042, 0.01, 0.026), dark, hx, y + 0.235, hz);
        // headband arc + earcups
        T.add(g, new THREE.TorusGeometry(0.072, 0.009, 8, 22, Math.PI), pad, hx, y + 0.165, hz, 0, 0.22);
        for (const sd of [-1, 1]) {
          T.add(g, cyl(0.036, 0.028, 18), dark, hx + sd * 0.066 * Math.cos(0.22), y + 0.15, hz - sd * 0.066 * Math.sin(0.22), 0, 0.22, Math.PI / 2);
          T.add(g, cyl(0.032, 0.032, 18), pad, hx + sd * 0.056 * Math.cos(0.22), y + 0.15, hz - sd * 0.056 * Math.sin(0.22), 0, 0.22, Math.PI / 2);
        }
      }
      // 3. insulated stainless / matte water bottle on desks without a mug (1, 3, 5, 6)
      if ([1, 3, 5, 6].includes(k)) {
        const bx = k === 6 ? -0.64 : -0.56,
          bz = k === 6 ? -0.26 : -0.2,
          bCol = [0x243b4a, 0x3b4d44, 0x8d9599, 0x2a2e33][k % 4],
          bMat = M(bCol, 0.34, k % 4 === 2 ? 0.8 : 0.15);
        T.add(g, cyl(0.035, 0.185, 20), bMat, bx, y + 0.0925, bz);
        T.add(g, cyl(0.035, 0.024, 20, 0.024), bMat, bx, y + 0.197, bz);
        T.add(g, cyl(0.025, 0.026, 18), dark, bx, y + 0.22, bz);
      }
      // 4. sticky notes, monitor light bar & clip-on webcam on primary monitor
      const mon = screens.find((sc) => sc.desk === k);
      if (mon) {
        const a = mon.rz,
          w = mon.s[0],
          h = mon.s[1],
          mx = mon.loc[0],
          my = mon.loc[1],
          mz = mon.loc[2];
        // BenQ-style monitor light bar + clip-on webcam on top bezel
        T.add(g, cyl(0.0085, 0.36, 12), dark, mx, mz + h * 0.5 + 0.015, -my + 0.014, 0, a, Math.PI / 2);
        T.add(g, box(0.056, 0.02, 0.036), dark, mx, mz + h * 0.5 + 0.012, -my - 0.008, 0, a);
        T.add(g, cyl(0.006, 0.005, 12), alu, mx, mz + h * 0.5 + 0.014, -my + 0.025, Math.PI / 2, 0, a);
        if ([0, 1, 2, 3, 5, 7].includes(k)) {
          for (let ni = 0; ni < (k % 3 === 0 ? 2 : 1); ni++) {
            const u = (k % 2 ? 1 : -1) * (w * 0.36 - ni * 0.052),
              nx = mx + u * Math.cos(a) - 0.002 * Math.sin(a),
              ny = my + u * Math.sin(a) + 0.002 * Math.cos(a),
              note = M(noteCols[(k + ni) % noteCols.length], 0.88);
            T.add(g, box(0.038, 0.038, 0.0014), note, nx, mz - h * 0.44, -ny + 0.0025, 0, a, ni ? -0.07 : 0.06);
          }
        }
      }
      // 5. compact under-desk wastebasket (even desks) or commuter laptop backpack (odd desks)
      if (k % 2 === 0) {
        T.add(g, cyl(0.105, 0.28, 18, 0.13), M(0x232629, 0.6, 0.35), -0.54, 0.14, -0.52);
      } else {
        const bag = M(k % 4 === 1 ? 0x1e252e : 0x292b2c, 0.86);
        T.add(g, box(0.15, 0.38, 0.28), bag, -0.58, 0.19, -0.44, 0.12, 0.18);
        T.add(g, box(0.13, 0.17, 0.24), pad, -0.56, 0.13, -0.35, 0.12, 0.18); // front pocket
        T.add(g, cyl(0.012, 0.09, 10), dark, -0.58, 0.39, -0.46, 0, 0.18, Math.PI / 2); // top handle
      }
      T.fuse(g);
      g.traverse((o) => {
        if (o.isMesh) o.castShadow = false;
      });
      this.micro.push(g);
    }
  }
  // ---- 42U network & compute server rack against east wall (x=17.66, y=9.40)
  serverRack() {
    const T = this.T,
      g = T.group(17.66, -9.4, 1.05),
      body = T.mat(g, { color: 0x16191c, roughness: 0.45, metalness: 0.45 }),
      trim = T.mat(g, { color: 0x2c3136, roughness: 0.38, metalness: 0.72 }),
      steel = T.mat(g, { color: 0x868c90, roughness: 0.32, metalness: 0.85 });
    g.rotation.y = -Math.PI / 2;
    // cabinet shell + vertical rails + leveling feet
    T.add(g, box(0.62, 2.02, 0.58), body, 0, 1.03, -0.02);
    T.add(g, box(0.64, 0.04, 0.62), trim, 0, 2.04, -0.01);
    T.add(g, box(0.64, 0.035, 0.62), trim, 0, 0.03, -0.01);
    for (const s of [-1, 1]) {
      T.add(g, box(0.038, 1.98, 0.03), trim, s * 0.295, 1.035, 0.285);
      for (const z of [-0.24, 0.24]) T.add(g, cyl(0.02, 0.024, 12), trim, s * 0.25, 0.012, z);
    }
    T.add(g, box(0.016, 0.24, 0.022), steel, 0.27, 1.06, 0.312); // door handle
    T.fuse(g);
    // front face with patch panels, switches, compute blades and live LEDs
    this.rackLed = picture(256, 512);
    this.drawRack();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 1.92), glow(this.rackLed.t, 0.95));
    face.position.set(0, 1.035, 0.274);
    g.add(face);
    // tinted glass door panel
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(0.56, 1.94),
      new THREE.MeshPhysicalMaterial({ color: 0x0b1012, transparent: true, opacity: 0.26, roughness: 0.08, metalness: 0.1, depthWrite: false }),
    );
    glass.position.set(0, 1.035, 0.296);
    glass.renderOrder = 2;
    g.add(glass);
    T.shade(g, 0.82, 0.82, 0.55);
  }
  drawRack() {
    const c = this.rackLed.c,
      t = this.clock || 0;
    c.fillStyle = '#0e1114';
    c.fillRect(0, 0, 256, 512);
    // 19-inch side rails with rack holes
    c.fillStyle = '#1b2024';
    c.fillRect(0, 0, 16, 512);
    c.fillRect(240, 0, 16, 512);
    for (let y = 10; y < 504; y += 12) {
      c.fillStyle = '#090b0c';
      c.fillRect(6, y, 4, 4);
      c.fillRect(246, y, 4, 4);
    }
    // switches, patch panels, compute nodes & UPS
    const units = [
      { y: 14, h: 24, kind: 'sw' },
      { y: 42, h: 24, kind: 'sw' },
      { y: 70, h: 20, kind: 'patch' },
      { y: 98, h: 46, kind: 'srv' },
      { y: 148, h: 46, kind: 'srv' },
      { y: 198, h: 46, kind: 'srv' },
      { y: 248, h: 46, kind: 'srv' },
      { y: 302, h: 68, kind: 'gpu' },
      { y: 376, h: 68, kind: 'gpu' },
      { y: 452, h: 48, kind: 'ups' },
    ];
    units.forEach((u, idx) => {
      c.fillStyle = u.kind === 'sw' ? '#1c2227' : u.kind === 'ups' ? '#14181b' : '#181c20';
      c.fillRect(18, u.y, 220, u.h);
      c.strokeStyle = '#2a3137';
      c.strokeRect(18.5, u.y + 0.5, 219, u.h - 1);
      if (u.kind === 'sw') {
        for (let p = 0; p < 16; p++) {
          const px = 26 + p * 11,
            on = Math.sin(t * (3.5 + (p % 5)) + p * 2.1 + idx * 7) > -0.25;
          c.fillStyle = '#0a0d0f';
          c.fillRect(px, u.y + 10, 8, 9);
          c.fillStyle = on ? (p % 6 === 0 ? '#f0a63a' : '#35d68a') : '#183024';
          c.fillRect(px + 2, u.y + 5, 4, 3);
        }
      } else if (u.kind === 'patch') {
        for (let p = 0; p < 18; p++) {
          c.fillStyle = p % 4 === 0 ? '#2b5f8f' : '#262d32';
          c.fillRect(24 + p * 11, u.y + 6, 8, 8);
        }
      } else if (u.kind === 'srv' || u.kind === 'gpu') {
        // drive bays + perforated grille + status LEDs
        const cols = u.kind === 'gpu' ? 6 : 8;
        for (let b = 0; b < cols; b++) {
          const bx = 24 + b * (180 / cols);
          c.fillStyle = '#101417';
          c.fillRect(bx, u.y + 7, 180 / cols - 5, u.h - 14);
          const act = Math.sin(t * (5 + b) + idx * 3.1 + b) > 0.1;
          c.fillStyle = act ? '#37b8e6' : '#1e4252';
          c.fillRect(bx + 3, u.y + 11, 3, 3);
          c.fillStyle = '#2dc47d';
          c.fillRect(bx + 3, u.y + 17, 3, 3);
        }
        c.fillStyle = '#2cd48a';
        c.fillRect(216, u.y + 10, 12, 4);
        c.fillStyle = Math.sin(t * 2.4 + idx) > 0.4 ? '#38b5e6' : '#1c3a47';
        c.fillRect(216, u.y + 19, 12, 4);
      } else if (u.kind === 'ups') {
        c.fillStyle = '#0a161c';
        c.fillRect(28, u.y + 10, 92, 28);
        c.fillStyle = '#5bd4a8';
        c.font = '600 11px ui-monospace, Menlo, monospace';
        c.fillText('UPS 100%', 35, u.y + 23);
        c.fillStyle = '#8eb3b8';
        c.fillText('1.4 kW  OK', 35, u.y + 34);
        c.fillStyle = '#2cd48a';
        c.fillRect(214, u.y + 18, 12, 5);
      }
    });
    this.rackLed.t.needsUpdate = true;
  }
  // ---- wall-mounted studio world-clock bar above Operations Board (x=17.92, y=7.55, z=2.55)
  worldClocks() {
    const T = this.T,
      g = T.group(17.92, -7.55, 2.55),
      frame = T.mat(g, { color: 0x15181b, roughness: 0.4, metalness: 0.55 });
    g.rotation.y = -Math.PI / 2;
    T.add(g, box(1.94, 0.21, 0.036), frame, 0, 2.55, 0);
    T.fuse(g);
    this.clockStrip = picture(768, 84);
    this.drawWorldClocks();
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.88, 0.175), glow(this.clockStrip.t, 0.9));
    face.position.set(0, 2.55, 0.0195);
    g.add(face);
    g.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    this.micro.push(g);
  }
  drawWorldClocks() {
    const c = this.clockStrip.c,
      th = this.theme || 'hq',
      now = new Date(),
      fmt = (tz) => {
        try {
          return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, ...(tz ? { timeZone: tz } : {}) }).format(now);
        } catch {
          return now.toTimeString().slice(0, 5);
        }
      },
      zones = [
        ['LOCAL', fmt(null), th === 'lab' ? '#63d2c2' : '#eef4f2'],
        ['UTC', fmt('UTC'), th === 'noc' ? '#ffb45c' : '#8fd4c0'],
        ['SAN FRANCISCO', fmt('America/Los_Angeles'), '#b7c8ca'],
        ['TOKYO', fmt('Asia/Tokyo'), th === 'lab' ? '#63d2c2' : '#b7c8ca'],
      ];
    c.fillStyle = th === 'noc' ? '#070c10' : '#0c1215';
    c.fillRect(0, 0, 768, 84);
    zones.forEach(([lbl, val, col], i) => {
      const x = i * 192;
      if (i) {
        c.fillStyle = '#1e2c30';
        c.fillRect(x, 14, 1, 56);
      }
      c.textAlign = 'center';
      c.fillStyle = '#6f878b';
      c.font = '600 13px "Instrument Sans", system-ui, sans-serif';
      c.fillText(lbl, x + 96, 28);
      c.fillStyle = col;
      c.font = '600 32px ui-monospace, Menlo, Consolas, monospace';
      c.fillText(val, x + 96, 65);
    });
    c.textAlign = 'left';
    this.clockStrip.t.needsUpdate = true;
  }
  // ---- shared commercial laser printer / copier station (west wall, x=0.36, y=4.35)
  printerStation() {
    const T = this.T,
      g = T.group(0.36, -4.35, 0.7),
      shell = T.mat(g, { color: 0xd9dad6, roughness: 0.42 }),
      dark = T.mat(g, { color: 0x202427, roughness: 0.48 }),
      paper = T.mat(g, { color: 0xf4f4f1, roughness: 0.85 });
    g.rotation.y = Math.PI / 2;
    // base pedestal + 3 paper cassettes
    T.add(g, box(0.54, 0.56, 0.52), shell, 0, 0.3, 0);
    for (let i = 0; i < 3; i++) {
      T.add(g, box(0.48, 0.13, 0.02), dark, 0, 0.13 + i * 0.16, 0.256);
      T.add(g, box(0.11, 0.016, 0.015), shell, 0, 0.15 + i * 0.16, 0.268);
    }
    // mid output bay + upper scanner module + document feeder
    T.add(g, box(0.54, 0.22, 0.34), dark, 0, 0.69, -0.09);
    T.add(g, box(0.28, 0.016, 0.22), paper, -0.04, 0.59, 0.08); // printed stack in tray
    T.add(g, box(0.56, 0.14, 0.54), shell, 0, 0.87, 0);
    T.add(g, box(0.54, 0.075, 0.48), dark, 0, 0.975, -0.02); // ADF scanner top
    T.add(g, box(0.26, 0.01, 0.2), paper, -0.08, 1.018, -0.02);
    // angled LCD touch panel on front-right
    T.add(g, box(0.16, 0.08, 0.02), dark, 0.18, 0.92, 0.29, -0.45);
    T.fuse(g);
    const led = new THREE.Mesh(
      box(0.018, 0.008, 0.008),
      new THREE.MeshStandardMaterial({ color: 0x102018, emissive: 0x26d68a, emissiveIntensity: 1.4, roughness: 0.3 }),
    );
    led.position.set(0.24, 0.94, 0.298);
    g.add(led);
    T.shade(g, 0.72, 0.72, 0.45);
  }
  // ---- fire extinguisher + safety floor markings
  facilityProps() {
    const T = this.T;
    // fire extinguisher on north wall beside kitchen fridge (x=11.88, y=10.87)
    const fe = T.group(11.88, -10.87, 0.7),
      red = T.mat(fe, { color: 0xb81f1a, roughness: 0.24, metalness: 0.15, clear: true }),
      dark = T.mat(fe, { color: 0x181a1c, roughness: 0.55 }),
      brass = T.mat(fe, { color: 0xb99a4b, roughness: 0.32, metalness: 0.85 });
    T.add(fe, cyl(0.08, 0.42, 24), red, 0, 0.42, 0);
    T.add(fe, new THREE.SphereGeometry(0.08, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), red, 0, 0.63, 0);
    T.add(fe, cyl(0.022, 0.05, 14), brass, 0, 0.71, 0);
    T.add(fe, box(0.08, 0.016, 0.022), dark, 0.035, 0.73, 0, 0, 0, 0.2);
    T.add(fe, box(0.075, 0.014, 0.02), dark, 0.035, 0.755, 0, 0, 0, 0.35);
    T.add(fe, box(0.09, 0.28, 0.02), dark, 0, 0.46, -0.09); // wall bracket
    T.add(fe, tube([[-0.015, 0.71, 0.01], [-0.095, 0.62, 0.04], [-0.105, 0.38, 0.05], [-0.085, 0.26, 0.04]], 0.01, 16), dark);
    T.add(fe, cyl(0.022, 0.07, 14, 0.012), dark, -0.085, 0.22, 0.04);
    T.fuse(fe);
    // crisp red fire-equipment wall plaque above extinguisher
    const sign = picture(160, 160);
    sign.c.fillStyle = '#b81f1a';
    sign.c.fillRect(0, 0, 160, 160);
    sign.c.strokeStyle = '#f2f0ec';
    sign.c.lineWidth = 8;
    sign.c.strokeRect(10, 10, 140, 140);
    sign.c.fillStyle = '#f2f0ec';
    sign.c.font = '700 28px "Instrument Sans", system-ui, sans-serif';
    sign.c.textAlign = 'center';
    sign.c.fillText('FIRE', 80, 66);
    sign.c.font = '600 19px "Instrument Sans", system-ui, sans-serif';
    sign.c.fillText('CO2 / DRY', 80, 102);
    sign.c.fillRect(44, 118, 72, 10);
    sign.t.needsUpdate = true;
    const sm = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.18),
      patch(new THREE.MeshStandardMaterial({ map: sign.t, roughness: 0.45 }), 'p', { ac: fe.userData.ac, key: 'sign' }),
    );
    sm.position.set(0, 1.48, -0.11);
    fe.add(sm);
    T.shade(fe, 0.28, 0.28, 0.35);

    // yellow-and-black industrial hazard floor tape around robot charging bay & the door of the server room
    const strip = picture(256, 64);
    strip.c.fillStyle = '#d49a1a';
    strip.c.fillRect(0, 0, 256, 64);
    strip.c.fillStyle = '#1b1d1e';
    for (let i = -2; i < 10; i++) {
      strip.c.beginPath();
      strip.c.moveTo(i * 44, 64);
      strip.c.lineTo(i * 44 + 22, 64);
      strip.c.lineTo(i * 44 + 48, 0);
      strip.c.lineTo(i * 44 + 26, 0);
      strip.c.fill();
    }
    strip.t.wrapS = strip.t.wrapT = THREE.RepeatWrapping;
    strip.t.needsUpdate = true;
    const tape = (w, l, x, z, ry = 0, rep = 4) => {
      const t = strip.t.clone();
      t.needsUpdate = true;
      t.repeat.set(rep, 1);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(l, w).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({
          map: t,
          roughness: 0.55,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
        }),
      );
      m.position.set(x, 0.008, z);
      m.rotation.y = ry;
      m.renderOrder = 1;
      T.scene.add(m);
      T.R.thin.push(m);
    };
    // robot charging bay perimeter (x=5.48..6.36, y=9.05..10.85)
    tape(0.042, 0.9, 5.93, -9.05, 0, 3);
    tape(0.042, 1.8, 6.36, -9.95, Math.PI / 2, 6);
    // server room doorway threshold strip (x=18.0, y=1.92..2.92)
    tape(0.055, 1.0, 18.0, -2.42, Math.PI / 2, 4);
  }
  /** A circuit board with chips, sockets and pins. */
  board(g, x, y, z, pcb, dark, steel, gold, w, d, ry = 0) {
    const T = this.T,
      c = Math.cos(ry),
      s = Math.sin(ry),
      put = (geo, m, a, h, b, r = 0) => T.add(g, geo, m, x + a * c + b * s, y + h, z - a * s + b * c, 0, ry + r);
    put(box(w, 0.0016, d), pcb, 0, 0, 0);
    put(box(w * 0.2, 0.0025, w * 0.2), dark, -w * 0.05, 0.002, 0);
    put(box(w * 0.1, 0.002, w * 0.08), dark, w * 0.22, 0.002, -d * 0.2);
    put(box(w * 0.08, 0.002, w * 0.12), dark, w * 0.25, 0.002, d * 0.16);
    put(box(w * 0.7, 0.008, 0.005), dark, 0, 0.005, d * 0.44);
    put(box(w * 0.68, 0.0012, 0.0022), gold, 0, 0.0095, d * 0.44);
    put(box(w * 0.7, 0.008, 0.005), dark, 0, 0.005, -d * 0.44);
    put(box(0.013, 0.007, 0.011), steel, -w * 0.45, 0.004, 0);
    put(box(0.01, 0.009, 0.016), dark, -w * 0.42, 0.005, d * 0.25);
    for (let i = 0; i < 7; i++) put(box(0.003, 0.0018, 0.0018), i % 2 ? steel : gold, -w * 0.3 + i * w * 0.095, 0.0016, (i % 3) * 0.006 - d * 0.32);
    for (let i = 0; i < 2; i++) put(cyl(0.0035, 0.007, 12), steel, -w * 0.28 + i * 0.012, 0.004, d * 0.3);
  }
  // ---- what stands on a desk for a role
  /** job: embedded, electronics, fleet, or nothing. seat: one of the desks. */
  /** Puts something on the storey of its desk. */
  on(seat, g) {
    this.T.R.floors?.at(seat.floor).add(g);
    return g;
  }
  kit(seat, job) {
    const k = this.kits.get(seat.id);
    if ((k?.job || '') === (job || '')) return;
    if (k) {
      k.g.removeFromParent();
      this.T.lit.splice(this.T.lit.indexOf(k.g), 1);
      k.g.traverse((o) => o.geometry?.dispose());
      this.kits.delete(seat.id);
    }
    if (!KITS.has(job) || !seat.origin) return;
    const T = this.T,
      c = Math.cos(seat.rz),
      s = Math.sin(seat.rz),
      lx = 0.61,
      ly = 0.115,
      g = this.on(seat, T.group(seat.origin[0] + lx * c - ly * s, -(seat.origin[1] + lx * s + ly * c), 0.8)),
      M = (col, r = 0.5, m = 0) => T.mat(g, { color: col, roughness: r, metalness: m }),
      dark = M(0x17191b, 0.45),
      steel = M(0xa0a5a7, 0.32, 0.8),
      gold = M(0xc9a24a, 0.35, 0.8),
      y = 0.7415,
      A = (geo, m, ...at) => T.add(g, geo, m, ...at);
    g.rotation.y = seat.rz;
    if (job === 'fleet') {
      // a tablet with the robots on it, and a radio
      A(box(0.2, 0.008, 0.14), dark, -0.02, y + 0.052, -0.02, 0.95);
      A(box(0.07, 0.05, 0.02), steel, -0.02, y + 0.025, -0.045, -0.3);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.186, 0.107), this.screen);
      m.position.set(-0.02, y + 0.0553, -0.0168);
      m.rotation.x = 0.95 - Math.PI / 2;
      A(box(0.05, 0.028, 0.045), dark, 0.115, y + 0.014, 0.01);
      A(box(0.04, 0.1, 0.024), M(0x2c3033, 0.5), 0.115, y + 0.07, 0.01, -0.1);
      A(cyl(0.004, 0.07, 10), dark, 0.128, y + 0.15, 0.002, -0.1);
      A(box(0.02, 0.012, 0.002), M(0xe07b2e, 0.5), 0.115, y + 0.09, 0.0235, -0.1);
      T.fuse(g);
      g.add(m);
    } else {
      A(box(0.29, 0.0015, 0.18), M(0x2f5f63, 0.8), 0, y, 0);
      if (job === 'embedded') {
        const blue = M(0x1b4c78, 0.42),
          wires = [dark, M(0xb5382c), M(0xe0a02a), M(0x2d8f5a), steel];
        this.board(g, -0.045, y + 0.008, 0.01, blue, dark, steel, gold, 0.13, 0.085, 0.08);
        A(box(0.062, 0.014, 0.036), dark, 0.095, y + 0.008, -0.03, 0, -0.2); // debugger
        A(box(0.02, 0.0012, 0.012), M(0xe07b2e, 0.5), 0.095, y + 0.0155, -0.03, 0, -0.2);
        for (let i = 0; i < 5; i++) A(tube([[0.066, y + 0.008, -0.03 + i * 0.0026], [0.045, y + 0.02, -0.03 + i * 0.0026], [0.018, y + 0.012, -0.02 + i * 0.0026]], 0.0012, 10), wires[i]);
        // both go to the computer behind the screens
        A(tube([[-0.106, y + 0.012, 0.0], [-0.135, y + 0.005, -0.04], [-0.1, y + 0.004, -0.2], [-0.13, y + 0.004, -0.42], [-0.2, y + 0.004, -0.55]], 0.0022, 30), dark);
        A(tube([[0.125, y + 0.008, -0.037], [0.143, y + 0.004, -0.1], [0.12, y + 0.004, -0.36], [0.0, y + 0.004, -0.55]], 0.0022, 30), dark);
      } else {
        this.board(g, -0.06, y + 0.006, 0.02, M(0x1d6b45, 0.42), dark, steel, gold, 0.11, 0.08, -0.1);
        A(box(0.07, 0.028, 0.14), M(0xe0a02a, 0.5), 0.08, y + 0.015, 0.0, 0, -0.15);
        A(box(0.058, 0.004, 0.125), dark, 0.08, y + 0.03, 0.0, 0, -0.15);
        A(cyl(0.014, 0.007, 18), steel, 0.08, y + 0.035, 0.018);
        A(tube([[0.066, y + 0.03, 0.06], [0.03, y + 0.02, 0.085], [-0.04, y + 0.012, 0.075], [-0.06, y + 0.012, 0.045]], 0.0018, 20), M(0xb5382c));
      }
      T.fuse(g);
    }
    T.R.probes.sample(g.position.x, 0.8, g.position.z, g.userData.ac);
    this.kits.set(seat.id, { g, job });
  }
  /** A small thing you chose for a project. It says nothing about what a session does. */
  item(seat, what) {
    const k = this.items.get(seat.id);
    if ((k?.what || '') === (what || '')) return;
    if (k) {
      k.g.removeFromParent();
      this.T.lit.splice(this.T.lit.indexOf(k.g), 1);
      k.g.traverse((o) => o.geometry?.dispose());
      this.items.delete(seat.id);
    }
    if (!what || !seat.origin) return;
    const T = this.T,
      c = Math.cos(seat.rz),
      s = Math.sin(seat.rz),
      lx = 0.69,
      ly = 0.44, // behind the notebook that lies on some desks
      g = this.on(seat, T.group(seat.origin[0] + lx * c - ly * s, -(seat.origin[1] + lx * s + ly * c), 0.85)),
      M = (col, r = 0.5, m = 0) => T.mat(g, { color: col, roughness: r, metalness: m }),
      ball = (r, n = 24) => new THREE.SphereGeometry(r, n, n >> 1),
      cone = (r, h) => new THREE.ConeGeometry(r, h, 24),
      y = 0.7415,
      A = (geo, m, ...at) => T.add(g, geo, m, ...at);
    g.rotation.y = seat.rz - 0.35;
    if (what === 'plant') {
      const leaf = M(0x3f7f4c, 0.6);
      A(cyl(0.033, 0.062, 24, 0.042), M(0xd8d2c4, 0.6), 0, y + 0.031, 0);
      A(cyl(0.037, 0.004), M(0x3a2a1e, 0.95), 0, y + 0.06, 0);
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4,
          t = 0.25 + (i % 5) * 0.17,
          l = ball(0.05, 12).scale(0.2, 1, 0.07).translate(0, 0.05, 0);
        A(l.rotateX(t).rotateY(a), leaf, 0, y + 0.058, 0);
      }
    } else if (what === 'duck') {
      const yellow = M(0xf2c230, 0.4),
        eye = M(0x15171a, 0.3);
      A(ball(0.036).scale(1, 0.78, 1.25), yellow, 0, y + 0.027, 0);
      A(ball(0.025), yellow, 0, y + 0.069, 0.021);
      A(cone(0.014, 0.034).rotateX(-0.9), yellow, 0, y + 0.047, -0.045);
      A(ball(0.012, 14).scale(1.2, 0.42, 1.1), M(0xe07b2e, 0.45), 0, y + 0.065, 0.047);
      for (const k of [-1, 1]) A(ball(0.0036, 10), eye, k * 0.0125, y + 0.077, 0.041);
    } else if (what === 'trophy') {
      const gold = M(0xd0a540, 0.28, 0.85);
      A(box(0.062, 0.024, 0.062), M(0x2a211b, 0.45), 0, y + 0.012, 0);
      A(cyl(0.02, 0.008, 24, 0.012), gold, 0, y + 0.028, 0);
      A(cyl(0.006, 0.034, 14), gold, 0, y + 0.048, 0);
      A(cyl(0.014, 0.056, 28, 0.034), gold, 0, y + 0.092, 0);
      for (const k of [-1, 1]) A(new THREE.TorusGeometry(0.016, 0.0032, 8, 20), gold, k * 0.036, y + 0.096, 0);
    } else if (what === 'rocket') {
      const white = M(0xeae8e2, 0.4),
        red = M(0xc8452f, 0.45);
      A(cyl(0.02, 0.085, 24, 0.024), white, 0, y + 0.072, 0);
      A(cone(0.024, 0.045), red, 0, y + 0.137, 0);
      A(cyl(0.015, 0.014, 20, 0.011), M(0x4a4f52, 0.35, 0.8), 0, y + 0.023, 0);
      A(ball(0.0085, 14), M(0x2f7f9a, 0.2), 0, y + 0.092, 0.0195);
      for (let i = 0; i < 3; i++) A(box(0.004, 0.052, 0.026).translate(0, 0, 0.03).rotateY((i * 2 * Math.PI) / 3 + 1), red, 0, y + 0.026, 0);
    } else if (what === 'globe') {
      const brass = M(0xb48a45, 0.32, 0.8);
      A(cyl(0.032, 0.008), brass, 0, y + 0.004, 0);
      A(cyl(0.004, 0.028, 12), brass, 0, y + 0.02, 0);
      A(new THREE.TorusGeometry(0.047, 0.0028, 8, 36, Math.PI * 1.15).rotateZ(-Math.PI * 0.62), brass, 0, y + 0.08, 0);
      A(ball(0.042, 28), M(0x3b7f9e, 0.35), 0, y + 0.08, 0);
      for (const [a, b, r] of [[0.3, 0.5, 0.019], [1.5, 0.2, 0.022], [2.9, -0.3, 0.017], [4.2, 0.4, 0.021], [5.3, -0.5, 0.016]])
        A(ball(r, 16).scale(1, 1, 0.32).translate(0, 0, 0.0385).rotateX(-b).rotateY(a), M(0x7da35c, 0.6), 0, y + 0.08, 0);
    }
    T.fuse(g);
    T.R.probes.sample(g.position.x, 0.85, g.position.z, g.userData.ac);
    this.items.set(seat.id, { g, what });
  }
  noKits() {
    for (const id of [...this.kits.keys()]) this.kit({ id }, null);
  }
  /** What floats in the air right now, for air.js. */
  air(sim) {
    const now = this.clock || 0,
      rinse = sim.coffee?.rinsing;
    for (const c of this.cups) if (c.level > (c.was ?? 0) + 0.02) c.since = now; else if (c.level <= 0) c.since = undefined;
    for (const c of this.cups) c.was = c.level;
    return {
      // a fresh coffee steams for about four minutes, less and less
      cups: this.cups.map((c) => ({ p: c.coffee.getWorldPosition((c.top ??= new V())), hot: c.g.visible && c.level > 0.05 && c.since !== undefined ? Math.max(0, 1 - (now - c.since) / 240) : 0 })),
      pour: this.stream.visible ? this.stream.position : null,
      tap: rinse ? { p: TAP, len: 0.085 } : null,
    };
  }
  // ---- cups
  cup(i) {
    const T = this.T,
      ac = cube6(),
      g = new THREE.Group(),
      side = (x) => new THREE.Vector2(...x),
      M = (o, k) => patch(new THREE.MeshPhysicalMaterial(o), 'p', { ac, key: 'cup' + k });
    this.cupGeo ??= new THREE.LatheGeometry(
      [[0, 0], [0.03, 0], [0.0355, 0.004], [0.0385, 0.03], [0.0395, 0.088], [0.0385, 0.0905], [0.0365, 0.088], [0.0355, 0.03], [0.03, 0.007], [0, 0.007]].map(side),
      36,
    );
    this.coffeeGeo ??= new THREE.CircleGeometry(0.0362, 28).rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(this.cupGeo, M({ color: [0xb0603a, 0x31595c, 0xd9d5cb, 0xc48f35][i % 4], roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2 }, 'b')),
      coffee = new THREE.Mesh(this.coffeeGeo, M({ color: 0x24110a, roughness: 0.18 }, 'c'));
    body.castShadow = body.receiveShadow = true;
    g.add(body, coffee);
    T.softMap || T.shade(g, 0.1, 0.1, 0).removeFromParent();
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.125, 0.125).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: T.softMap, color: 0, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    sh.position.y = 0.0015;
    T.R.thin.push(sh);
    g.add(sh);
    T.scene.add(g);
    const c = { i, g, body, coffee, sh, ac, level: 0 };
    this.cups.push(c);
    return c;
  }
  /** level: 0 empty to 1 full. */
  fill(c, level) {
    c.level = level;
    c.coffee.visible = level > 0.03;
    c.coffee.position.y = 0.012 + 0.064 * level;
    c.coffee.scale.setScalar(0.86 + 0.12 * level);
  }
}
const P = new V(),
  TAP = new V(9.4, 1.075, -10.7); // the kitchen tap, see pipeline/model.py
const KITS = new Set(['embedded', 'electronics', 'fleet']);
