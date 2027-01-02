// The way in: a glass door that swings when somebody comes near, and in the lobby behind it a lift that people come and go with.
// The lobby itself, with its bench, coats and plants, is part of the baked model (pipeline/lobby.py).
import * as THREE from 'three';
import { patch, cube6 } from './core.js';
const Z = -5.44,
  W = 1.04,
  H = 2.16,
  X = 18,
  z0 = Z - W / 2,
  z1 = Z + W / 2,
  LIFT = { x: 18.95, z: -8.045, w: 1, h: 2.12 };
export function entrance(scene, probes) {
  const g = new THREE.Group(),
    lit = [];
  scene.add(g);
  // each part takes the light of its place
  const mat = (o, x, y, z, key) => {
    const ac = cube6();
    lit.push([ac, x, y, z]);
    return patch(new THREE.MeshStandardMaterial(o), 'p', { ac, key });
  };
  const black = mat({ color: 0x101213, roughness: 0.45, metalness: 0.3, envMapIntensity: 0.5 }, X, 1.4, Z, 'door'),
    box = (w, h, d, x, y, z, p = g, m = black) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = true;
      p.add(o);
      return o;
    };
  // frame, lining and leaf
  box(0.16, H + 0.05, 0.05, X + 0.045, (H + 0.05) / 2, z0 - 0.005);
  box(0.16, H + 0.05, 0.05, X + 0.045, (H + 0.05) / 2, z1 + 0.005);
  box(0.16, 0.05, W + 0.06, X + 0.045, H + 0.015, Z);
  box(0.16, 0.012, W, X + 0.045, 0.004, Z);
  const leaf = new THREE.Group();
  leaf.position.set(X + 0.06, 0, z1 - 0.025);
  g.add(leaf);
  const lw = W - 0.06,
    r = 0.055;
  box(0.04, H - 0.05, r, 0, H / 2 - 0.01, -r / 2, leaf);
  box(0.04, H - 0.05, r, 0, H / 2 - 0.01, -lw + r / 2, leaf);
  box(0.04, r, lw, 0, H - 0.06, -lw / 2, leaf);
  box(0.04, 0.11, lw, 0, 0.07, -lw / 2, leaf);
  const steel = mat({ color: 0xc9cbc9, metalness: 1, roughness: 0.3 }, X - 0.2, 1.1, Z, 'door2');
  for (const s of [-1, 1]) {
    const hd = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.46, 14), steel);
    hd.position.set(s * 0.05, 1.08, -lw + 0.09);
    leaf.add(hd);
  }
  const pane = new THREE.Mesh(
    new THREE.PlaneGeometry(lw - 0.1, H - 0.22),
    new THREE.MeshStandardMaterial({
      color: 0x9fb4b0,
      transparent: true,
      opacity: 0.1,
      roughness: 0.06,
      metalness: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  pane.rotation.y = Math.PI / 2;
  pane.position.set(0, H / 2 + 0.02, -lw / 2);
  leaf.add(pane);
  // the lift: two steel leaves behind the wall, the floor it is on, the button
  const brushed = mat({ color: 0x9da2a3, metalness: 0.75, roughness: 0.42 }, LIFT.x, 1.3, LIFT.z + 0.5, 'lift'),
    halves = [-1, 1].map((s) => {
      const o = box(LIFT.w / 2 - 0.002, LIFT.h, 0.03, LIFT.x + (s * LIFT.w) / 4, LIFT.h / 2 + 0.006, LIFT.z, g, brushed);
      o.userData = { s, x: o.position.x };
      return o;
    }),
    face = (w, h, W2, H2, draw, x, y, z, ry, o = {}) => {
      const c = document.createElement('canvas');
      c.width = W2;
      c.height = H2;
      draw(c.getContext('2d'), W2, H2);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, ...o }));
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.renderOrder = 3;
      g.add(m);
      return m;
    },
    F = (c, s, w) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
  face(0.24, 0.1, 192, 80, (c) => {
    c.fillStyle = '#0a0d0e';
    c.beginPath();
    c.roundRect(0, 0, 192, 80, 12);
    c.fill();
    F(c, 58, 600);
    c.fillStyle = '#ffb45c';
    c.textAlign = 'center';
    c.fillText('2', 96, 60);
  }, LIFT.x, LIFT.h + 0.2, -7.975, 0);
  face(0.036, 0.036, 64, 64, (c) => {
    c.strokeStyle = '#ffd9a6';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(32, 32, 26, 0, 7);
    c.stroke();
  }, 19.67, 1.14, -7.984, 0);
  // the name on the slats, seen through the door (editable via Picture -> Office name)
  const nameCv = document.createElement('canvas');
  nameCv.width = 1360;
  nameCv.height = 288;
  const nameCtx = nameCv.getContext('2d'),
    nameTex = new THREE.CanvasTexture(nameCv);
  nameTex.colorSpace = THREE.SRGBColorSpace;
  nameTex.anisotropy = 8;
  /** The logo, as in icon.svg: the letters a and o, one over the other. Returns how wide it is. */
  const logo = (c, x, y, h) => {
    const k = h / 186,
      X = (u) => x + (u - 80) * k,
      ring = (u, r, w, color) => {
        c.lineWidth = w * k;
        c.strokeStyle = color;
        c.beginPath();
        c.arc(X(u), y, r * k, 0, 7);
        c.stroke();
      };
    ring(173, 70, 46, '#fff');
    c.fillStyle = '#fff';
    c.fillRect(X(220), y - 93 * k, 46 * k, 186 * k);
    // a small gap around the o
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.arc(X(339), y, 104 * k, 0, 7);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    ring(339, 70, 46, '#f5a03a');
    return 352 * k;
  };
  const drawBrand = (txt) => {
    const s = (txt || '').trim() || 'Noxdock';
    nameCtx.clearRect(0, 0, 1360, 288);
    nameCtx.fillStyle = '#fff';
    // the logo belongs to our own name, not to somebody else's
    const mark = s === 'Noxdock' ? 290 : 0;
    let sz = 178;
    F(nameCtx, sz, 600);
    while (sz > 84 && nameCtx.measureText(s).width > 1300 - mark - (mark ? 0 : 60)) {
      sz -= 10;
      F(nameCtx, sz, 600);
    }
    nameCtx.letterSpacing = sz > 130 ? '-4px' : '-2px';
    nameCtx.textAlign = 'center';
    nameCtx.textBaseline = 'middle';
    if (mark) {
      const w = nameCtx.measureText(s).width,
        x = 680 - (mark + w) / 2;
      logo(nameCtx, x, 146, 126);
      nameCtx.fillStyle = '#fff';
      nameCtx.fillText(s, x + mark + w / 2, 150);
    } else nameCtx.fillText(s, 680, 150);
    nameTex.needsUpdate = true;
  };
  drawBrand('Noxdock');
  const name = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 0.36),
    new THREE.MeshBasicMaterial({ map: nameTex, transparent: true, depthWrite: false }),
  );
  name.position.set(21.255, 1.72, -6.35);
  name.rotation.y = -Math.PI / 2;
  name.renderOrder = 3;
  g.add(name);
  name.material.color.set(0xf6efe2);
  // over the door, on the office's side
  const way = face(0.3, 0.11, 300, 110, (c) => {
    c.fillStyle = '#1f7a4d';
    c.beginPath();
    c.roundRect(0, 0, 300, 110, 16);
    c.fill();
    c.fillStyle = '#f2fff7';
    F(c, 62, 600);
    c.textAlign = 'center';
    c.fillText('Way out', 150, 76);
  }, 17.992, H + 0.17, Z, -Math.PI / 2);
  // RFID keycard badge readers on both sides of the entrance door
  const badgeMat = new THREE.MeshStandardMaterial({
    color: 0x101416,
    roughness: 0.25,
    emissive: 0x2288aa,
    emissiveIntensity: 1.1,
  });
  for (const bx of [X - 0.015, X + 0.135]) {
    box(0.022, 0.115, 0.052, bx, 1.22, z0 - 0.14);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.009, 0.036), badgeMat);
    led.position.set(bx, 1.262, z0 - 0.14);
    g.add(led);
  }
  return {
    leaf,
    name: nameTex,
    k: 0,
    lift: 0,
    badge(open) {
      badgeMat.emissive.setHex(open > 0.12 ? 0x26d68a : 0x2288aa);
      badgeMat.emissiveIntensity = open > 0.12 ? 2.1 : 0.9;
    },
    setBrand: drawBrand,
    /** How far the lift is open, 0 to 1. */
    open(k) {
      this.lift = k;
      for (const o of halves) o.position.x = o.userData.x + (o.userData.s * k * LIFT.w) / 2;
    },
    light(tod) {
      for (const [ac, x, y, z] of lit) probes.sample(x, y, z, ac);
      name.material.color.setRGB(0.86, 0.8, 0.7).multiplyScalar(0.75 + 0.2 * tod);
      way.material.color.setScalar(0.8);
    },
  };
}
