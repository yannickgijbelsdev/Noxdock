// The electronics lab: what its instruments show, the soldering iron and the sign on the glass. The room itself, with the
// fume hood, benches and instruments, is part of the baked model (pipeline/lab.py). The displays are decoration.
import * as THREE from 'three';
const V = THREE.Vector3;
/** Where people stand and work, in floor-plan metres. pipeline/lab.py and nav.js have the same places. */
export const BENCH = { x: 19.95, y: 4.375, h: 0.92 },
  TABLE = { x: 20.3, y: 1.75, h: 0.92 },
  /** x, y and the way to face: at the bench, and in front of the logic analyser. */
  SPOT = [BENCH.x - 0.05, BENCH.y - 0.66, 0, 1],
  PROBE = [TABLE.x - 0.36, TABLE.y - 0.74, 0, 1];
// one picture for all displays: x, y, width, height in pixels
const W = 1024,
  H = 768,
  AT = {
    scope: [0, 0, 400, 250],
    spec: [408, 0, 330, 215],
    logic: [0, 258, 480, 290],
    cad: [488, 258, 536, 298],
    psu: [746, 0, 270, 84],
    dmm: [746, 92, 240, 80],
    gen: [746, 180, 135, 76],
    gen2: [887, 180, 129, 76],
    hood: [0, 556, 238, 140],
    iron: [246, 564, 150, 68],
    air: [246, 640, 153, 68],
    oven: [407, 564, 160, 100],
    print: [575, 564, 200, 100],
  };
const F = (c, s, w = 600) => (c.font = `${w} ${s}px ui-monospace, Menlo, Consolas, monospace`);
const cyl = (r, h, n, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n);
export class Lab {
  constructor(things) {
    const info = things.R.layout.lab,
      cv = document.createElement('canvas');
    this.T = things;
    cv.width = W;
    cv.height = H;
    this.c = cv.getContext('2d');
    this.t = new THREE.CanvasTexture(cv);
    this.t.colorSpace = THREE.SRGBColorSpace;
    this.t.anisotropy = 8;
    // every display is a flat piece of the same mesh
    const P = [],
      N = [],
      T = [];
    for (const d of info.displays) {
      const a = AT[d.id];
      if (!a) continue;
      const [x, y, z] = d.p,
        [w, h] = d.s,
        west = d.n[0] < 0,
        at = (u, v) => (west ? [x - 0.0008, z + v * h, -(y - u * w)] : [x + u * w, z + v * h, -(y - 0.0008)]);
      for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
        P.push(...at(u, v));
        N.push(...(west ? [-1, 0, 0] : [0, 0, 1]));
        T.push((a[0] + (u + 0.5) * a[2]) / W, 1 - (a[1] + (0.5 - v) * a[3]) / H);
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [n, L, k] of [['position', P, 3], ['normal', N, 3], ['uv', T, 2]]) g.setAttribute(n, new THREE.Float32BufferAttribute(L, k));
    things.scene.add(
      new THREE.Mesh(
        g,
        new THREE.MeshStandardMaterial({ color: 0x040505, roughness: 0.25, emissive: 0xffffff, emissiveMap: this.t, emissiveIntensity: 1.15, envMapIntensity: 0.4 }),
      ),
    );
    // the iron, taken out of its holder while somebody solders
    this.at = things.group(BENCH.x, -BENCH.y, 1.05);
    const I = (this.iron = new THREE.Group()),
      dark = things.mat(this.at, { color: 0x1a1c1e, roughness: 0.45 }),
      steel = things.mat(this.at, { color: 0x9aa0a2, roughness: 0.3, metalness: 0.85 }),
      rod = new THREE.Mesh(cyl(0.0015, 0.055, 10, 0.004), steel);
    rod.position.y = -0.085;
    I.add(new THREE.Mesh(cyl(0.0085, 0.12, 16, 0.0105), dark), rod);
    I.traverse((o) => (o.castShadow = o.isMesh));
    this.rest();
    this.sign();
    things.pick('bench', BENCH.x, 1.35, -BENCH.y, 2.6, 0.95, 0.7);
    things.pick('hood', info.hood.x, 1.5, -info.hood.y, info.hood.w, 1.95, info.hood.d);
    things.pick('probe', TABLE.x, 1.05, -TABLE.y, 1.7, 0.45, 0.8);
    this.draw(0, false);
  }
  rest() {
    this.at.add(this.iron);
    this.iron.position.set(0.6, BENCH.h + 0.125, 0);
    this.iron.rotation.set(-0.72, 0, 0);
  }
  /** Where the hot end of the iron is. */
  tip() {
    return this.iron.localToWorld((this.end ??= new V()).set(0, -0.1125, 0));
  }
  /** White letters on the glass next to the door. */
  sign() {
    const c = document.createElement('canvas');
    c.width = 780;
    c.height = 260;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.font = '600 92px "Instrument Sans", system-ui, sans-serif';
    x.fillText('Electronics lab', 4, 84);
    x.font = '500 40px "Instrument Sans", system-ui, sans-serif';
    x.fillText('Mind the hot iron.', 6, 150);
    x.fillText('Solvents go in the fume hood.', 6, 202);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.24),
      new THREE.MeshBasicMaterial({ map: t, color: 0xd8dedb, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    m.position.set(17.985, 1.5, -1.46);
    m.rotation.y = -Math.PI / 2;
    m.renderOrder = 4;
    this.T.R.thin.push(m);
    this.T.scene.add(m);
  }
  draw(t, on) {
    const { c } = this,
      box = (id, bg = '#07100f') => {
        const [x, y, w, h] = AT[id];
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.fillStyle = bg;
        c.fillRect(x, y, w, h);
        c.setTransform(1, 0, 0, 1, x, y);
        return [w, h];
      },
      grid = (w, h, nx, ny, col = 'rgba(130,175,168,.2)') => {
        c.strokeStyle = col;
        c.lineWidth = 1;
        c.beginPath();
        for (let i = 1; i < nx; i++) c.moveTo((i * w) / nx, 0), c.lineTo((i * w) / nx, h);
        for (let i = 1; i < ny; i++) c.moveTo(0, (i * h) / ny), c.lineTo(w, (i * h) / ny);
        c.stroke();
      },
      line = (col, w, f, x0 = 0, lw = 2.4, step = 2) => {
        c.strokeStyle = col;
        c.lineWidth = lw;
        c.beginPath();
        for (let x = x0; x <= w; x += step) x > x0 ? c.lineTo(x, f(x)) : c.moveTo(x, f(x));
        c.stroke();
      },
      text = (s, x, y, size, col, w) => {
        F(c, size, w);
        c.fillStyle = col;
        c.fillText(s, x, y);
      },
      j = Math.sin(t * 1.7) * 1.2;
    let [w, h] = box('scope');
    grid(w, h - 26, 10, 8);
    line('#f0c445', w, (x) => 78 - ((x + 9) % 80 < 40 ? 32 : -22) - Math.exp(-((x + 9) % 40) / 4) * 10 * ((x + 9) % 80 < 40 ? 1 : -1) + j * 0.3);
    line('#54c8e8', w, (x) => 172 - Math.sin((x + j) * 0.0785) * 26 * (0.85 + 0.15 * Math.sin(x * 0.017 + t * 0.6)));
    text('1  2.00 V', 10, h - 8, 15, '#f0c445');
    text('2  500 mV', 120, h - 8, 15, '#54c8e8');
    text('20.0 us', w - 78, h - 8, 15, '#c8d5d2');
    [w, h] = box('spec');
    grid(w, h, 10, 8);
    line('#8ff0b4', w, (x) => {
      const p = (m, a, s) => a * Math.exp(-(((x - m) / s) ** 2));
      return h - 26 - p(70, 140, 5) - p(140, 74, 4) - p(210, 46, 4) - p(280, 24, 4) - (Math.sin(x * 2.3 + t * 9) + Math.sin(x * 5.1 - t * 7)) * 3;
    }, 0, 1.8);
    text('24.0 MHz  -12.4 dBm', 12, 22, 15, '#d5e4df');
    // eight channels of a serial bus, moving slowly
    [w, h] = box('logic', '#0d1414');
    c.fillStyle = '#16211f';
    c.fillRect(0, 0, 76, h);
    const names = ['SCK', 'MOSI', 'MISO', 'CS', 'TX', 'RX', 'INT', 'PWM'],
      cols = ['#c9d2d0', '#c98a5a', '#ef6a5b', '#f39a4a', '#f2cf55', '#6fd08a', '#6aa8f5', '#c08af0'],
      s = t * 14;
    names.forEach((n, i) => {
      const y = 38 + i * 33;
      text(n, 14, y + 5, 15, '#a9b8b4', 500);
      const bit = (x) => {
        const k = Math.floor((x + s) / (i === 0 ? 9 : i === 7 ? 34 : 18));
        if (i === 0) return k % 2 && Math.floor((x + s) / 162) % 3 !== 2;
        if (i === 3) return Math.floor((x + s) / 162) % 3 === 2;
        if (i === 6) return k % 13 === 0;
        if (i === 7) return ((x + s) % 34) < 12;
        return (Math.imul(k * 2654435761 + i * 977, 1597334677) >>> 13) & 1;
      };
      line(cols[i], w, (x) => y + (bit(x) ? -10 : 9), 78, 1.8, 1.5);
    });
    text('8 channels   24 MS/s', 90, 16, 13, '#8fa19c', 500);
    // a circuit diagram
    [w, h] = box('cad', '#f4f1e8');
    grid(w, h, 28, 16, 'rgba(120,110,90,.12)');
    c.strokeStyle = '#8b2f2a';
    c.lineWidth = 2;
    c.fillStyle = '#fbf6d8';
    const chip = (x, y, a, b, n) => {
      c.fillStyle = '#fbf6d8';
      c.fillRect(x, y, a, b);
      c.strokeRect(x, y, a, b);
      text(n, x + 10, y + b / 2 + 5, 14, '#2e4b6b');
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const v = y + 14 + (i * (b - 28)) / 5;
        c.moveTo(x - 18, v), c.lineTo(x, v), c.moveTo(x + a, v), c.lineTo(x + a + 18, v);
      }
      c.stroke();
    };
    chip(190, 60, 130, 170, 'MCU');
    chip(400, 50, 90, 90, 'IMU');
    chip(400, 180, 90, 84, 'DRIVER');
    chip(54, 96, 70, 84, 'LDO');
    c.strokeStyle = '#2d7a46';
    c.beginPath();
    for (const [a, b, d, e] of [[338, 74, 382, 64], [338, 102, 382, 88], [338, 130, 382, 113], [338, 188, 382, 194], [338, 216, 382, 228], [142, 110, 172, 102], [142, 133, 172, 130]]) {
      c.moveTo(a, b), c.lineTo((a + d) / 2, b), c.lineTo((a + d) / 2, e), c.lineTo(d, e);
    }
    c.stroke();
    text('Sensor board, sheet 1', 14, h - 14, 13, '#6b6455', 500);
    [w, h] = box('psu');
    text('5.00', 10, 40, 40, '#7ff0a8');
    text((on ? 0.21 + Math.sin(t * 0.8) * 0.012 : 0.04).toFixed(2), 10, 78, 32, '#f0c445');
    text('12.00', 140, 40, 40, '#7ff0a8');
    text('0.00', 140, 78, 32, '#f0c445');
    text('V', 112, 40, 18, '#7ff0a8'), text('A', 112, 76, 18, '#f0c445');
    [w, h] = box('dmm');
    text((3.2981 + Math.sin(t * 0.9) * 0.0004).toFixed(4), 12, 56, 46, '#9fdcff');
    text('V DC', 178, 28, 17, '#9fdcff');
    for (const [id, a, b] of [['gen', '10.000', 'kHz sine'], ['gen2', '1.000', 'kHz pulse']]) {
      [w, h] = box(id, '#0a1420');
      text(a, 8, 32, 26, '#e8f1ff');
      text(b, 8, 52, 14, '#8db4e8', 500);
      line('#f0c445', w - 8, (x) => (id === 'gen' ? 64 - Math.sin(x * 0.13) * 7 : (x % 30 < 9 ? 57 : 71)), 8, 1.8);
    }
    [w, h] = box('hood');
    text('Airflow', 12, 28, 20, '#a9b8b4', 500);
    text((0.5 + Math.sin(t * 0.35) * 0.008).toFixed(2), 12, 82, 52, '#7ff0a8');
    text('m/s', 136, 82, 22, '#7ff0a8');
    text('Normal', 12, 120, 20, '#7ff0a8');
    box('iron', '#120a06');
    text(on ? '350' : '150', 14, 52, 50, on ? '#ff8e5a' : '#8d6a58');
    text('C', 112, 50, 26, on ? '#ff8e5a' : '#8d6a58');
    box('air', '#0a0f0e');
    text('OFF', 28, 52, 46, '#5e6f6a');
    [w, h] = box('oven');
    text('READY', 12, 34, 24, '#7ff0a8');
    line('#ffb45c', w - 12, (x) => 90 - (x < 50 ? (x - 12) * 0.5 : x < 90 ? 19 + (x - 50) * 0.18 : x < 118 ? 26 + (x - 90) * 0.9 : Math.max(4, 51 - (x - 118) * 1.6)), 12, 2);
    box('print', '#0a1420');
    text('Bracket', 12, 34, 24, '#e8f1ff');
    c.fillStyle = '#26364c';
    c.fillRect(12, 56, 176, 14);
    c.fillStyle = '#ff9a4a';
    c.fillRect(12, 56, 118, 14);
    text('Paused', 12, 92, 17, '#8db4e8', 500);
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.t.needsUpdate = true;
  }
}
/** From the plan's directions to three.js, for things that belong to the bench. */
export const toward = (a, b, h = 0) => new V(BENCH.x + a, BENCH.h + h, -BENCH.y + b);
