// The things people play with: table tennis table, arcade machine, record player, mirror ball, the tray robot, confetti, a paper plane.
// All shapes and pictures are made here. They take their light from the probes, like people do, so nothing has to be baked again.
import * as THREE from 'three';
import { patch, cube6, U } from '../core.js';
import { station } from '../mark.js';
const R = Math.random,
  V = THREE.Vector3;
export const TABLE = { x: 12.8, z: -7.65, l: 1.9, w: 1.05, h: 0.76, net: 0.13 };
export const ARCADE = { x: 16.2, z: -10.97 },
  HIFI = { x: 2.15, z: -5.7 },
  FLOOR = { x: 3.2, z: -4.65 };

const canvas = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** A box with softly rounded edges, so that it catches the light. */
function soft(w, h, d, r = 0.012) {
  const s = new THREE.Shape(),
    x = w / 2 - r,
    y = h / 2 - r;
  s.moveTo(-x, -y);
  s.lineTo(x, -y);
  s.lineTo(x, y);
  s.lineTo(-x, y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d - 2 * r,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: 3,
    curveSegments: 4,
  });
  g.translate(0, 0, -(d / 2 - r));
  return g;
}
export class Things {
  constructor(room, scene) {
    this.R = room;
    this.scene = scene;
    this.lit = [];
    this.picks = [];
    this.lamps = [];
    this.table();
    this.arcade();
    this.hifi();
    this.ball();
    this.robot();
    this.confetti();
    this.plane();
    this.light();
  }
  group(x, z, y = 0.6) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.userData = { ac: cube6(), y };
    this.scene.add(g);
    this.lit.push(g);
    return g;
  }
  mat(g, { clear, ...o }) {
    const m = clear
      ? new THREE.MeshPhysicalMaterial({ clearcoat: 0.6, clearcoatRoughness: 0.2, ...o })
      : new THREE.MeshStandardMaterial(o);
    return patch(m, 'p', { ac: g.userData.ac, key: 'fun' });
  }
  add(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  }
  /** Joins everything in a group that stands still and shares a material, so that it is drawn in one go. */
  fuse(g, moving = []) {
    const by = new Map();
    for (const m of g.children)
      if (m.isMesh && !moving.includes(m) && !Array.isArray(m.material) && !m.material.transparent)
        by.set(m.material, [...(by.get(m.material) || []), m]);
    for (const [mat, L] of by) {
      if (L.length < 2) continue;
      const P = [],
        N = [],
        T = [],
        v = new V();
      for (const m of L) {
        m.updateMatrix();
        const q = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry,
          k = new THREE.Matrix3().getNormalMatrix(m.matrix);
        for (let i = 0; i < q.attributes.position.count; i++) {
          P.push(...v.fromBufferAttribute(q.attributes.position, i).applyMatrix4(m.matrix));
          N.push(...v.fromBufferAttribute(q.attributes.normal, i).applyMatrix3(k).normalize());
          T.push(q.attributes.uv.getX(i), q.attributes.uv.getY(i));
        }
        m.removeFromParent();
        m.geometry.dispose();
      }
      const j = new THREE.BufferGeometry();
      j.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      j.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      j.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
      this.add(g, j, mat);
    }
  }
  /** Darkens the floor under something that stands on it. */
  shade(g, w, d, k = 0.5, x = 0, z = 0) {
    this.softMap ??= canvas(128, 128, (c) => {
      const im = c.createImageData(128, 128),
        e = (u) => Math.min(1, Math.max(0, u / 0.24)) ** 1.5;
      for (let j = 0; j < 128; j++)
        for (let i = 0; i < 128; i++) {
          const u = (i + 0.5) / 128,
            v = (j + 0.5) / 128;
          im.data[(j * 128 + i) * 4 + 3] = 255 * e(Math.min(u, 1 - u)) * e(Math.min(v, 1 - v));
        }
      c.putImageData(im, 0, 0);
    });
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: this.softMap,
        color: 0,
        transparent: true,
        opacity: k,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    m.position.set(x, 0.0155, z);
    m.renderOrder = 1;
    g.add(m);
    this.R.thin.push(m);
    return m;
  }
  pick(id, x, y, z, w, h, d) {
    const m = new THREE.Mesh(box(w, h, d), (this.pm ??= new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })));
    m.position.set(x, y, z);
    m.layers.set(3);
    m.userData.thing = id;
    m.updateMatrixWorld();
    this.scene.add(m);
    this.picks.push(m);
    return m;
  }
  /** Takes the light at each thing's place; again when the light changes. */
  light() {
    for (const g of this.lit) this.R.probes.sample(g.position.x, g.userData.y, g.position.z, g.userData.ac);
  }

  table() {
    const { x, z, l, w, h, net } = TABLE,
      g = this.group(x, z, 0.8),
      top = canvas(1024, 566, (c, W, H) => {
        c.fillStyle = '#12474b';
        c.fillRect(0, 0, W, H);
        const im = c.getImageData(0, 0, W, H);
        for (let i = 0; i < im.data.length; i += 4) {
          const n = (R() - 0.5) * 7;
          for (let k = 0; k < 3; k++) im.data[i + k] += n;
        }
        c.putImageData(im, 0, 0);
        c.strokeStyle = '#e9efec';
        c.lineWidth = 11;
        c.strokeRect(5, 5, W - 10, H - 10);
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(0, H / 2);
        c.lineTo(W, H / 2);
        c.stroke();
      }),
      edge = this.mat(g, { color: 0x1b2423, roughness: 0.5 }),
      black = this.mat(g, { color: 0x141617, roughness: 0.42, metalness: 0.5 }),
      face = this.mat(g, { map: top, roughness: 0.42 });
    const t = this.add(g, box(l, 0.022, w), [edge, edge, face, edge, edge, edge], 0, h - 0.011, 0);
    t.name = 'table';
    this.add(g, box(l - 0.1, 0.045, 0.02), black, 0, h - 0.045, w / 2 - 0.07);
    this.add(g, box(l - 0.1, 0.045, 0.02), black, 0, h - 0.045, -w / 2 + 0.07);
    for (const s of [1, -1]) {
      for (const k of [1, -1]) this.add(g, box(0.035, h - 0.03, 0.035), black, s * 0.68, (h - 0.03) / 2, k * 0.38);
      this.add(g, box(0.035, 0.035, 0.76), black, s * 0.68, 0.12, 0);
      for (const k of [1, -1])
        this.add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.022, 16), black, s * 0.68, 0.03, k * 0.38, Math.PI / 2);
    }
    this.add(g, box(1.36, 0.03, 0.03), black, 0, 0.3, 0);
    const mesh = canvas(512, 64, (c, W, H) => {
      c.clearRect(0, 0, W, H);
      c.strokeStyle = 'rgba(12,16,17,.92)';
      c.lineWidth = 1.6;
      for (let i = 0; i < W; i += 7) c.strokeRect(i, -2, 7, H + 4);
      for (let j = 0; j < H; j += 7) c.strokeRect(-2, j, W + 4, 7);
      c.fillStyle = '#eef2f0';
      c.fillRect(0, 0, W, 9);
    });
    const n = this.add(
      g,
      new THREE.PlaneGeometry(w + 0.16, net),
      this.mat(g, { map: mesh, transparent: true, side: THREE.DoubleSide, roughness: 0.8, depthWrite: false }),
      0,
      h + net / 2,
      0,
      0,
      Math.PI / 2,
    );
    n.renderOrder = 2;
    this.R.thin.push(n);
    for (const k of [1, -1]) {
      this.add(g, new THREE.CylinderGeometry(0.008, 0.008, net + 0.02, 10), black, 0, h + net / 2, k * (w / 2 + 0.08));
      this.add(g, box(0.05, 0.05, 0.1), black, 0, h - 0.02, k * (w / 2 + 0.035));
    }
    this.shade(g, 2.4, 1.5, 0.55);
    this.fuse(g);
    this.tt = g;
    this.bats = [0, 1].map(() => this.bat(g));
    this.restBats();
    const b = (this.tball = new THREE.Mesh(
      new THREE.SphereGeometry(0.021, 20, 14),
      this.mat(g, { color: 0xffffff, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0.12 }),
    ));
    b.castShadow = true;
    this.scene.add(b);
    b.position.set(x - 0.3, h + 0.021, z + 0.22);
    const sh = (this.tshadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.075, 0.075).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.softMap, color: 0, transparent: true, depthWrite: false, opacity: 0.6 }),
    ));
    sh.renderOrder = 2;
    this.scene.add(sh);
    this.R.thin.push(sh);
    this.pick('tennis', x, 0.5, z, l + 0.1, 1.0, w + 0.1);
  }
  bat(g) {
    const b = new THREE.Group(),
      wood = this.mat(g, { color: 0xc08a50, roughness: 0.55 }),
      red = this.mat(g, { color: 0xb1241d, roughness: 0.6 }),
      blk = this.mat(g, { color: 0x17181a, roughness: 0.6 });
    // the blade reaches out along +y from the grip at the origin; its two faces look along +z and -z
    const disc = (r, h) => new THREE.CylinderGeometry(r, r, h, 36).rotateX(Math.PI / 2);
    this.add(b, disc(0.078, 0.006), wood, 0, 0.128, 0);
    this.add(b, disc(0.076, 0.004), red, 0, 0.13, 0.005);
    this.add(b, disc(0.076, 0.004), blk, 0, 0.13, -0.005);
    this.add(b, soft(0.027, 0.105, 0.022, 0.006), wood, 0, 0.003, 0);
    this.fuse(b);
    this.scene.add(b);
    return b;
  }
  /** Bats lie on the table when nobody plays. i: only this one. */
  restBats(i) {
    const { x, z, h } = TABLE;
    this.bats.forEach((b, k) => {
      if (i !== undefined && i !== k) return;
      this.scene.add(b);
      b.visible = true;
      b.scale.setScalar(1);
      b.position.set(x + (k ? -0.62 : 0.55), h + 0.012, z + (k ? 0.12 : -0.18));
      b.rotation.set(-Math.PI / 2, 0, k ? -0.7 : 2.2);
    });
  }

  arcade() {
    const g = this.group(ARCADE.x, ARCADE.z, 1.0),
      prof = [
        [0.02, 0.03],
        [0.6, 0.03],
        [0.6, 0.78],
        [0.77, 0.86],
        [0.77, 0.93],
        [0.5, 1.02],
        [0.4, 1.5],
        [0.6, 1.55],
        [0.6, 1.8],
        [0.02, 1.8],
      ],
      sh = new THREE.Shape(prof.map((p) => new THREE.Vector2(...p))),
      art = canvas(512, 1024, (c, W, H) => {
        const q = c.createLinearGradient(0, 0, 0, H);
        q.addColorStop(0, '#0e2c33');
        q.addColorStop(1, '#0b1a22');
        c.fillStyle = q;
        c.fillRect(0, 0, W, H);
        ['#e2673a', '#f0a63a', '#e8d9a8', '#3f9c8d', '#1f6f73'].forEach((k, i) => {
          c.strokeStyle = k;
          c.lineWidth = 34;
          c.beginPath();
          c.moveTo(-40, 1010 - i * 44);
          c.bezierCurveTo(260, 900 - i * 44, 130, 520 - i * 44, 560, 330 - i * 44);
          c.stroke();
        });
        for (let i = 0; i < 9; i++) bean(c, 90 + ((i * 137) % 360), 130 + ((i * 211) % 620), 17 + (i % 3) * 6, i * 1.3);
      }),
      side = this.mat(g, { map: art, roughness: 0.38, clear: true }),
      dark = this.mat(g, { color: 0x121517, roughness: 0.5 }),
      trim = this.mat(g, { color: 0xe2673a, roughness: 0.45 }),
      W = 0.66;
    art.wrapS = art.wrapT = THREE.ClampToEdgeWrapping;
    art.repeat.set(1 / 0.8, 1 / 1.82);
    for (const s of [1, -1]) {
      const e = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
      this.add(g, e, side, s * (W / 2 + 0.013) + 0.011, 0, 0, 0, -Math.PI / 2);
    }
    const slab = (a, b, m, inset = 0.012, t = 0.02) => {
      // a panel across the cabinet between two points of its outline
      const dz = b[0] - a[0],
        dy = b[1] - a[1],
        L = Math.hypot(dz, dy),
        rx = Math.atan2(dz, dy);
      return this.add(g, box(W, L, t), m, 0, (a[1] + b[1]) / 2 + (dz / L) * inset, (a[0] + b[0]) / 2 - (dy / L) * inset, rx);
    };
    slab(prof[1], prof[2], dark);
    slab(prof[2], prof[3], dark);
    slab(prof[3], prof[4], trim);
    slab(prof[7], prof[8], dark);
    this.add(g, box(W, 0.02, 0.56), dark, 0, 1.79, 0.31);
    this.add(g, box(W, 1.76, 0.02), dark, 0, 0.91, 0.03);
    this.add(g, box(W, 0.02, 0.22), dark, 0, 1.545, 0.5);
    // the slope with the stick and buttons
    const deck = new THREE.Group();
    deck.position.set(0, 0.965, 0.632);
    deck.rotation.x = Math.atan2(1.02 - 0.93, 0.77 - 0.5);
    g.add(deck);
    this.add(deck, box(W, 0.016, 0.285), dark, 0, 0, 0);
    const metal = this.mat(g, { color: 0xb9bdbd, metalness: 1, roughness: 0.3 });
    this.stick = new THREE.Group();
    this.stick.position.set(-0.15, 0.01, 0.01);
    deck.add(this.stick);
    this.add(this.stick, new THREE.CylinderGeometry(0.006, 0.006, 0.07, 10), metal, 0, 0.035, 0);
    this.add(
      this.stick,
      new THREE.SphereGeometry(0.02, 20, 14),
      this.mat(g, { color: 0xd8431f, roughness: 0.2, clear: true }),
      0,
      0.075,
      0,
    );
    this.buttons = [0xf0a63a, 0x46c3a6, 0xe2673a].map((c, i) => {
      const m = this.mat(g, { color: c, roughness: 0.3, emissive: c, emissiveIntensity: 0.9 });
      return this.add(
        deck,
        new THREE.CylinderGeometry(0.017, 0.019, 0.016, 22),
        m,
        0.07 + i * 0.06,
        0.014,
        0.02 - (i === 1 ? 0.03 : 0),
      );
    });
    // screen and sign light themselves
    const c = (this.acv = document.createElement('canvas'));
    c.width = 240;
    c.height = 200;
    this.act = new THREE.CanvasTexture(c);
    this.act.colorSpace = THREE.SRGBColorSpace;
    const glass = (map, e) =>
      new THREE.MeshStandardMaterial({
        color: 0x050607,
        roughness: 0.18,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: e,
        envMapIntensity: 0.5,
      });
    const tilt = Math.atan2(0.4 - 0.5, 1.5 - 1.02);
    this.add(g, box(W, 0.5, 0.02), dark, 0, 1.262, 0.415, tilt);
    this.ascreen = this.add(g, new THREE.PlaneGeometry(0.54, 0.45), glass(this.act, 1.5), 0, 1.262, 0.43, tilt);
    const sign = canvas(512, 160, (q, w, h) => {
      const k = q.createLinearGradient(0, 0, 0, h);
      k.addColorStop(0, '#f6b545');
      k.addColorStop(1, '#e2562f');
      q.fillStyle = k;
      q.fillRect(0, 0, w, h);
      q.fillStyle = '#0d2529';
      q.font = '800 74px "Instrument Sans", system-ui, sans-serif';
      q.textAlign = 'center';
      q.fillText('BEAN DROP', w / 2, 106);
      bean(q, 42, 40, 18, 0.6, '#5b2d16');
      bean(q, 470, 124, 18, 2.2, '#5b2d16');
    });
    this.add(g, new THREE.PlaneGeometry(0.62, 0.2), glass(sign, 1.7), 0, 1.675, 0.602);
    // coin door
    this.add(g, soft(0.24, 0.3, 0.014, 0.005), this.mat(g, { color: 0x1c2022, roughness: 0.4, metalness: 0.7 }), 0, 0.42, 0.606);
    for (const s of [1, -1])
      this.add(
        g,
        box(0.03, 0.05, 0.01),
        this.mat(g, { color: 0xe2673a, emissive: 0xe2562f, emissiveIntensity: 1.2, roughness: 0.4 }),
        s * 0.05,
        0.47,
        0.616,
      );
    this.fuse(deck);
    this.fuse(g);
    this.shade(g, 1.05, 1.1, 0.6, 0, 0.36);
    this.pick('arcade', ARCADE.x, 0.95, ARCADE.z + 0.42, 0.72, 1.8, 0.8);
  }

  hifi() {
    const g = this.group(HIFI.x, HIFI.z, 0.6),
      wt = this.R.tex.walnut_c,
      wood = this.mat(g, { map: wt, color: 0xb98a62, roughness: 0.5 }),
      dark = this.mat(g, { color: 0x101214, roughness: 0.38 });
    this.add(g, soft(1.7, 0.4, 0.4, 0.012), wood, 0, 0.36, 0);
    for (let i = -1; i <= 1; i++) this.add(g, box(0.006, 0.34, 0.004), dark, i * 0.42, 0.36, 0.2);
    for (const s of [1, -1])
      for (const k of [1, -1]) this.add(g, new THREE.CylinderGeometry(0.013, 0.009, 0.17, 12), dark, s * 0.72, 0.085, k * 0.13);
    const y = 0.56;
    // Noxdock: Sonos speakers instead of a record player. A wide one in the middle and two round-cornered ones beside it
    const grille = (w, h) => {
        const t = canvas(64, 64, (c) => {
          c.fillStyle = '#2b2d2f';
          c.fillRect(0, 0, 64, 64);
          c.fillStyle = '#08090a';
          for (let a = 0; a < 8; a++)
            for (let b = 0; b < 8; b++) {
              c.beginPath();
              c.arc(4 + a * 8 + (b % 2) * 4, 4 + b * 8, 2.3, 0, 7);
              c.fill();
            }
        });
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(w / 0.024, h / 0.024);
        return this.mat(g, { map: t, roughness: 0.62, metalness: 0.25 });
      },
      /** A speaker with round corners seen from above, standing on y. */
      speaker = (x, w, h, d, r) => {
        const form = (a, b, q) => {
          const o = new THREE.Shape(),
            p = a / 2 - q,
            k = b / 2 - q;
          o.absarc(p, k, q, 0, Math.PI / 2);
          o.absarc(-p, k, q, Math.PI / 2, Math.PI);
          o.absarc(-p, -k, q, Math.PI, Math.PI * 1.5);
          o.absarc(p, -k, q, Math.PI * 1.5, Math.PI * 2);
          return o;
        };
        const up = (o, h, bevel) =>
          new THREE.ExtrudeGeometry(o, { depth: h - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, bevel).rotateX(-Math.PI / 2);
        this.add(g, up(form(w, d, r), 0.014, 0.002), dark, x, y, 0);
        this.add(g, up(form(w - 0.003, d - 0.003, r), h - 0.03, 0), grille(1, 1), x, y + 0.014, 0);
        this.add(g, up(form(w, d, r), 0.017, 0.004), dark, x, y + h - 0.017, 0);
        // the light on top: on while a station plays
        this.add(g, new THREE.CylinderGeometry(0.0028, 0.0028, 0.002, 10), this.meter, x, y + h + 0.0005, d * 0.28);
      };
    this.meter = this.mat(g, { color: 0x101010, emissive: 0xe8fff2, emissiveIntensity: 0.1, roughness: 0.3 });
    speaker(0, 0.364, 0.203, 0.154, 0.035);
    for (const k of [1, -1]) speaker(k * 0.62, 0.12, 0.183, 0.13, 0.045);
    // a few books and a bowl, so that the cabinet looks used
    [0x7a4a2c, 0x2f4a5a, 0xd8d0bf].forEach((c, i) => this.add(g, box(0.2 - i * 0.012, 0.024, 0.145), this.mat(g, { color: c, roughness: 0.8 }), -0.34, y + 0.0135 + i * 0.0245, 0.01, 0, 0.1 - i * 0.16));
    this.add(g, new THREE.LatheGeometry([[0, 0], [0.04, 0], [0.085, 0.05], [0.081, 0.052], [0.038, 0.008], [0, 0.008]].map((p) => new THREE.Vector2(...p)), 32), this.mat(g, { color: 0xb5623c, roughness: 0.55, side: THREE.DoubleSide }), 0.36, y + 0.002, 0);
    this.fuse(g);
    this.shade(g, 1.95, 0.7, 0.6);
    this.pick('music', HIFI.x, 0.55, HIFI.z, 1.75, 1.0, 0.45);
    // while music plays: a card with the station above the speakers, and waves of sound out of each of them
    const flat = (map, x, h, w, t) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 }));
      s.position.set(x, h, 0.1);
      s.scale.set(w, t, 1);
      s.visible = false;
      g.add(s);
      return s;
    };
    const wave = canvas(128, 128, (c) => {
      c.strokeStyle = '#fff';
      c.lineWidth = 6;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(64, 64, 58, -0.5, 0.5); // left and right, so that the cabinet doesn't cut them
      c.stroke();
      c.beginPath();
      c.arc(64, 64, 58, Math.PI - 0.5, Math.PI + 0.5);
      c.stroke();
    });
    this.waves = [-0.62, 0, 0.62].flatMap((x) => [0, 1, 2].map((i) => Object.assign(flat(wave, x, y + 0.11, 0.1, 0.1), { userData: { at: i / 3 + Math.abs(x) * 0.25 } })));
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 176;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.card = { c: c.getContext('2d'), t, s: flat(t, 0, y + 0.52, 0.8, 0.275), on: 0, next: 0, name: '', id: '' };
    this.card.s.renderOrder = 3;
  }
  /** The speakers show that there is music, and which station. */
  playing(dt, clock) {
    const k = this.card,
      name = window.noxdock?.radio() || '';
    if (name) (k.name = name), (k.id = window.noxdock.station().id);
    k.on = Math.max(0, Math.min(1, k.on + (name ? dt : -dt) * 2.5));
    k.s.visible = k.on > 0;
    for (const w of this.waves) {
      w.visible = k.on > 0;
      if (!w.visible) continue;
      const u = (clock * 0.55 + w.userData.at) % 1;
      w.scale.setScalar(0.14 + u * 0.42);
      w.material.opacity = k.on * 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 1.5;
    }
    if (!k.s.visible) return;
    k.s.material.opacity = k.on;
    if (clock < k.next && clock > k.next - 1) return;
    k.next = clock + 0.09;
    const c = k.c,
      im = station(k.id);
    c.clearRect(0, 0, 512, 176);
    c.fillStyle = '#fff';
    c.beginPath();
    c.roundRect(4, 4, 504, 168, 44);
    c.fill();
    if (im) c.drawImage(im, 22, 22, 132, 132);
    c.fillStyle = '#18181b';
    c.font = `600 ${k.name.length > 9 ? 34 : 44}px Outfit, system-ui, sans-serif`;
    const two = k.name.length > 9 && k.name.includes(' ') ? k.name.split(' ') : [k.name];
    two.forEach((v, i) => c.fillText(v, 172, two.length > 1 ? 80 + i * 40 : 103));
    c.fillStyle = '#7380b6';
    for (let i = 0; i < 5; i++) {
      const h = 18 + 74 * Math.abs(Math.sin(clock * (3.1 + i * 0.83) + i * 1.9) * Math.cos(clock * 1.7 + i));
      c.beginPath();
      c.roundRect(394 + i * 20, 88 - h / 2, 11, h, 5.5);
      c.fill();
    }
    k.t.needsUpdate = true;
  }

  ball() {
    const g = (this.mball = this.group(U.uBall.value.x, U.uBall.value.z, 2.4)),
      m = this.mat(g, { color: 0xd9dee0, metalness: 1, roughness: 0.14, envMapIntensity: 1.5 });
    const facets = new THREE.IcosahedronGeometry(0.17, 5);
    facets.computeVertexNormals(); // every small mirror is flat
    this.mb = this.add(g, facets, m, 0, 0, 0);
    this.add(
      g,
      new THREE.CylinderGeometry(0.022, 0.022, 0.04, 14),
      this.mat(g, { color: 0x222426, roughness: 0.4, metalness: 0.6 }),
      0,
      0.18,
      0,
    );
    this.rod = this.add(
      g,
      new THREE.CylinderGeometry(0.003, 0.003, 2, 6),
      this.mat(g, { color: 0x222426, roughness: 0.5 }),
      0,
      1.2,
      0,
    );
    g.position.y = 3.32;
    this.down = 0;
  }

  robot() {
    const g = (this.bot = this.group(9.2, -7.2, 0.4)),
      b = (this.body = new THREE.Group()),
      cream = this.mat(g, { color: 0xe9e4d8, roughness: 0.34, clear: true }),
      orange = this.mat(g, { color: 0xd9602f, roughness: 0.45 }),
      dark = this.mat(g, { color: 0x15181a, roughness: 0.45 }),
      wood = this.mat(g, { map: this.R.tex.walnut_c, color: 0xc79a70, roughness: 0.45 }),
      P = (a) => a.map((p) => new THREE.Vector2(...p));
    g.add(b);
    this.add(b, new THREE.CylinderGeometry(0.165, 0.175, 0.04, 40), dark, 0, 0.035, 0);
    this.add(
      b,
      new THREE.LatheGeometry(
        P([
          [0, 0.05],
          [0.17, 0.05],
          [0.192, 0.07],
          [0.196, 0.12],
          [0.194, 0.27],
          [0.178, 0.315],
          [0.13, 0.335],
          [0, 0.338],
        ]),
        56,
      ),
      cream,
    );
    this.add(b, new THREE.TorusGeometry(0.1945, 0.008, 10, 56), orange, 0, 0.098, 0, Math.PI / 2);
    this.add(b, new THREE.CylinderGeometry(0.02, 0.028, 0.17, 20), dark, 0, 0.41, 0);
    this.add(b, new THREE.CylinderGeometry(0.2, 0.19, 0.014, 56), wood, 0, 0.497, 0);
    this.add(b, new THREE.TorusGeometry(0.2, 0.007, 8, 56), wood, 0, 0.506, 0, Math.PI / 2);
    // what it carries
    const mug = new THREE.LatheGeometry(
      P([
        [0, 0],
        [0.034, 0],
        [0.039, 0.006],
        [0.04, 0.09],
        [0.037, 0.09],
        [0.035, 0.012],
        [0, 0.012],
      ]),
      22,
    );
    this.add(b, mug, this.mat(g, { color: 0x31595c, roughness: 0.3 }), -0.085, 0.504, 0.05);
    this.add(b, mug, this.mat(g, { color: 0xd9d5cb, roughness: 0.3 }), 0.0, 0.504, 0.11);
    this.add(
      b,
      new THREE.LatheGeometry(
        P([
          [0, 0],
          [0.04, 0],
          [0.075, 0.035],
          [0.072, 0.037],
          [0.038, 0.006],
          [0, 0.006],
        ]),
        28,
      ),
      cream,
      0.075,
      0.504,
      -0.04,
    );
    const snack = this.mat(g, { color: 0xb87434, roughness: 0.75 });
    // face
    this.fc = document.createElement('canvas');
    this.fc.width = 256;
    this.fc.height = 96;
    this.ft = new THREE.CanvasTexture(this.fc);
    this.ft.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshStandardMaterial({
      color: 0x050708,
      roughness: 0.12,
      emissive: 0xffffff,
      emissiveMap: this.ft,
      emissiveIntensity: 1.6,
      envMapIntensity: 0.6,
    });
    this.add(b, new THREE.CylinderGeometry(0.1985, 0.1985, 0.115, 40, 1, true, -0.72, 1.44), face, 0, 0.205, 0);
    this.face('smile');
    this.fuse(b);
    // keep snacks unfused so people can visibly take one off the tray and the robot can restock them
    const sGeo = new THREE.TorusGeometry(0.014, 0.0065, 8, 14);
    this.snacks = [];
    for (let i = 0; i < 9; i++) {
      const m = this.add(
        b,
        sGeo,
        snack,
        0.075 + Math.cos(i * 2.4) * 0.028 * (i > 0),
        0.52 + (i % 3) * 0.009,
        -0.04 + Math.sin(i * 2.4) * 0.028 * (i > 0),
        R() * 1.2 + 0.8,
        R() * 3,
        0,
      );
      this.snacks.push(m);
    }
    this.shade(g, 0.58, 0.58, 0.6);
    this.bpick = this.pick('robot', 9.2, 0.3, -7.2, 0.5, 0.62, 0.5);
  }
  setSnacks(n) {
    if (!this.snacks) return;
    this.snacks.forEach((m, i) => (m.visible = i < n));
  }
  face(k, blink = 0) {
    if (this.fk === k + blink) return;
    this.fk = k + blink;
    const c = this.fc.getContext('2d');
    c.fillStyle = '#04090a';
    c.fillRect(0, 0, 256, 96);
    c.fillStyle = c.strokeStyle = k === 'shy' ? '#f5b85c' : '#7ff0dc';
    c.lineWidth = 9;
    c.lineCap = 'round';
    for (const x of [78, 178]) {
      c.beginPath();
      if (k === 'happy' || k === 'offer') c.arc(x, 56, 19, Math.PI * 1.08, Math.PI * 1.92);
      else if (k === 'shy') {
        const s = x < 128 ? 1 : -1;
        c.moveTo(x - 16 * s, 40);
        c.lineTo(x + 12 * s, 50);
        c.lineTo(x - 16 * s, 60);
      } else if (k === 'love') {
        c.fillStyle = '#ff8e6b';
        c.moveTo(x, 70);
        c.bezierCurveTo(x - 36, 44, x - 18, 18, x, 36);
        c.bezierCurveTo(x + 18, 18, x + 36, 44, x, 70);
        c.fill();
        c.beginPath();
      } else if (blink || k === 'sleep') {
        c.moveTo(x - 15, 50);
        c.lineTo(x + 15, 50);
      } else {
        c.ellipse(x + (k === 'left' ? -9 : k === 'right' ? 9 : 0), 47, 14, 20, 0, 0, 7);
        c.fill();
        c.beginPath();
      }
      c.stroke();
    }
    if (k === 'offer') {
      c.beginPath();
      c.lineWidth = 6;
      c.arc(128, 66, 13, 0.15 * Math.PI, 0.85 * Math.PI);
      c.stroke();
    }
    this.ft.needsUpdate = true;
  }

  confetti() {
    const n = (this.cn = 170),
      m = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide }),
      ac = cube6();
    patch(m, 'p', { ac, key: 'fun' });
    const o = (this.conf = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.022, 0.034), m, n));
    this.cac = ac;
    this.cp = [];
    const C = [0xe2673a, 0xf0a63a, 0x46c3a6, 0xecd9a5, 0x2f7f9a, 0xd05a7a].map((x) => new THREE.Color(x));
    for (let i = 0; i < n; i++) {
      o.setColorAt(i, C[i % C.length]);
      this.cp.push({ p: new V(), v: new V(), r: R() * 6, s: R() * 6, on: 0 });
    }
    o.frustumCulled = false;
    o.visible = false;
    this.scene.add(o);
  }
  burst(x, y, z, k = 1) {
    this.R.probes.sample(x, 1.3, z, this.cac);
    let n = Math.round(85 * k);
    for (const c of this.cp) {
      if (c.on > 0) continue;
      if (!n--) break;
      c.p.set(x, y, z);
      const a = R() * 6.28,
        s = 0.5 + R() * 1.7;
      c.v.set(Math.cos(a) * s, 2.2 + R() * 2.1, Math.sin(a) * s);
      c.on = 7 + R() * 5;
    }
    this.conf.visible = true;
  }
  plane() {
    const g = (this.pp = this.group(9, -5, 1.4)),
      q = new THREE.BufferGeometry(),
      A = [0, 0, 0.17],
      B = [0, 0, -0.1],
      K = [0, -0.035, -0.09],
      L = [-0.085, 0.012, -0.1],
      r = [0.085, 0.012, -0.1],
      f = [A, L, B, A, B, r, A, B, K];
    q.setAttribute('position', new THREE.Float32BufferAttribute(f.flat(), 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(18).fill(0), 2));
    q.computeVertexNormals();
    this.add(g, q, this.mat(g, { color: 0xf4f2ec, roughness: 0.8, side: THREE.DoubleSide }));
    g.visible = false;
  }
  /** Sends the paper plane from one place to another. */
  throwPlane(from, to) {
    this.fly = { a: from.clone(), b: to.clone(), t: 0, T: from.distanceTo(to) / 2.6, w: (R() - 0.5) * 1.6 };
    this.pp.visible = true;
  }

  update(dt, clock) {
    // confetti
    if (this.conf.visible) {
      let any = false;
      const M = new THREE.Matrix4(),
        q = new THREE.Quaternion(),
        e = new THREE.Euler(),
        one = new V(1, 1, 1);
      this.cp.forEach((c, i) => {
        if (c.on > 0) {
          any = true;
          c.on -= dt;
          if (c.p.y > 0.021) {
            c.v.y -= 9.8 * dt;
            c.v.multiplyScalar(Math.exp(-2.6 * dt));
            c.p.addScaledVector(c.v, dt);
            c.p.x += Math.sin(clock * 3 + c.s * 5) * 0.12 * dt;
            c.r += dt * 7;
            if (c.p.y < 0.021) c.p.y = 0.021;
            e.set(c.r + c.s, c.r * 0.7, c.s);
          } else e.set(-Math.PI / 2, 0, c.s);
          one.setScalar(Math.min(1, c.on));
          M.compose(c.p, q.setFromEuler(e), one);
        } else M.makeScale(0, 0, 0);
        this.conf.setMatrixAt(i, M);
      });
      this.conf.instanceMatrix.needsUpdate = true;
      this.conf.visible = any;
    }
    if (this.fly) {
      const f = this.fly,
        k = Math.min(1, (f.t += dt) / f.T),
        at = (u, o) => {
          o.lerpVectors(f.a, f.b, u);
          o.y += Math.sin(u * Math.PI) * 0.45 + Math.sin(u * 9) * 0.05;
          o.x += Math.sin(u * Math.PI) * f.w * 0.5;
          return o;
        },
        p = at(k, this.pp.position),
        n = at(Math.min(1.02, k + 0.02), new V());
      if (k < 1) {
        this.pp.lookAt(n);
        this.pp.rotateZ(Math.sin(f.t * 3) * 0.35 + f.w * 0.3);
        this.R.probes.sample(p.x, p.y, p.z, this.pp.userData.ac);
      } else if (f.t > f.T + 14) {
        this.fly = null;
        this.pp.visible = false;
      }
    }
  }
}
/** A coffee bean, the emblem of the arcade game. */
export function bean(c, x, y, r, a = 0, col = '#a65a2a') {
  c.save();
  c.translate(x, y);
  c.rotate(a);
  c.fillStyle = col;
  c.beginPath();
  c.ellipse(0, 0, r * 0.72, r, 0, 0, 7);
  c.fill();
  c.strokeStyle = 'rgba(20,8,2,.65)';
  c.lineWidth = Math.max(1, r * 0.16);
  c.beginPath();
  c.moveTo(0, -r * 0.8);
  c.bezierCurveTo(r * 0.4, -r * 0.2, -r * 0.4, r * 0.2, 0, r * 0.8);
  c.stroke();
  c.restore();
}
