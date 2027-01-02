// Noxdock: the wall behind the front desk: cushions of real-looking moss, with the lit logo in front of it. Everything is made here, nothing is fetched.
import * as THREE from 'three';

let seed = 77;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647),
  U = (a, b) => a + (b - a) * rnd(),
  PX = 200; // dots per metre

/** w and h: how large. at: the middle of the logo, from the middle of the wall. name: the picture of the logo. mat: makes a material of the house. */
export function mossWall({ w, h, at, size, name, mat }) {
  const W = Math.round(w * PX),
    H = Math.round(h * PX),
    canvas = (x = W, y = H) => {
      const c = document.createElement('canvas');
      c.width = x;
      c.height = y;
      return c.getContext('2d', { willReadFrequently: true });
    },
    tex = (c, color) => {
      const t = new THREE.CanvasTexture(c.canvas);
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      return t;
    };
  // ---- cushions. How high the moss is, in every dot
  const high = new Float32Array(W * H),
    who = new Uint16Array(W * H),
    tone = [[0, 0, 0]],
    area = w * h;
  for (const [n, lo, hi] of [[70, 0.1, 0.19], [330, 0.05, 0.1], [900, 0.022, 0.05]])
    for (let i = 0; i < n * area; i++) {
      const r = U(lo, hi) * PX,
        cx = U(-0.05, w + 0.05) * PX,
        cy = U(-0.05, h + 0.05) * PX,
        up = U(0.55, 0.85),
        low = U(0, 0.22) * PX * 0.12,
        sq = U(0.7, 1.3),
        id = tone.length;
      const kind = rnd();
      // most of it a full green, some yellow, some dark
      tone.push(kind < 0.6 ? [U(74, 98), U(122, 148), U(38, 54)] : kind < 0.85 ? [U(118, 146), U(150, 170), U(50, 66)] : [U(44, 60), U(88, 108), U(40, 50)]);
      if (id > 65000) break;
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(H, cy + r); y++)
        for (let x = Math.max(0, Math.floor(cx - r * 1.3)); x < Math.min(W, cx + r * 1.3); x++) {
          const d = ((x - cx) / sq / r) ** 2 + ((y - cy) / r) ** 2;
          if (d >= 1) continue;
          const v = low + Math.sqrt(1 - d) * r * up,
            k = y * W + x;
          if (v > high[k]) (high[k] = v), (who[k] = id);
        }
    }
  // ---- thousands of little stalks on them: light and dark specks that also make it rough
  const fine = new Float32Array(W * H);
  for (let i = 0; i < W * H * 0.34; i++) {
    const x = Math.floor(rnd() * W),
      y = Math.floor(rnd() * H),
      v = U(-1, 1),
      dx = rnd() < 0.5 ? 1 : 0;
    for (let k = 0; k < 3; k++) {
      const X = x + k * dx,
        Y = y + k * (1 - dx);
      if (X < W && Y < H) fine[Y * W + X] = fine[Y * W + X] * 0.4 + v;
    }
  }
  const color = canvas(),
    bump = canvas(),
    C = color.createImageData(W, H),
    N = bump.createImageData(W, H),
    top = (x, y) => high[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))],
    hair = (x, y) => fine[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x,
        v = high[k],
        // deep between the cushions it is dark
        round = (top(x - 9, y) + top(x + 9, y) + top(x, y - 9) + top(x, y + 9)) / 4,
        hole = Math.max(0.16, Math.min(1.15, 0.86 + (v - round) * 0.075)) * Math.min(1, 0.3 + v / 9),
        t = tone[who[k]],
        s = hole * (1 + fine[k] * 0.24);
      for (let c = 0; c < 3; c++) C.data[k * 4 + c] = Math.max(0, Math.min(255, (t[c] || 20) * s));
      const gx = (top(x - 2, y) - top(x + 2, y)) * 0.22 + (hair(x - 1, y) - hair(x + 1, y)) * 0.3,
        gy = (top(x, y + 2) - top(x, y - 2)) * 0.22 + (hair(x, y + 1) - hair(x, y - 1)) * 0.3,
        l = Math.hypot(gx, gy, 1);
      N.data[k * 4] = 127.5 + (gx / l) * 127;
      N.data[k * 4 + 1] = 127.5 + (gy / l) * 127;
      N.data[k * 4 + 2] = 127.5 + 127 / l;
      C.data[k * 4 + 3] = N.data[k * 4 + 3] = 255;
    }
  color.putImageData(C, 0, 0);
  bump.putImageData(N, 0, 0);
  const g = new THREE.Group(),
    geo = new THREE.PlaneGeometry(w, h, Math.round(w * 26), Math.round(h * 26)),
    P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = (P.getX(i) / w + 0.5) * W,
      y = (0.5 - P.getY(i) / h) * H,
      edge = Math.min(1, Math.min(x, W - x, y, H - y) / 5);
    P.setZ(i, (Math.min(0.11, top(Math.round(x), Math.round(y)) / PX) + 0.01) * edge);
  }
  geo.computeVertexNormals();
  // ---- the light of the logo on the moss: the moss itself again, as bright as the glow there
  const glow = canvas(W, H),
    lit = tex(glow, true),
    moss = mat('g-moss', { map: tex(color, true), normalMap: tex(bump), normalScale: new THREE.Vector2(1.1, 1.1), roughness: 1, color: 0xb4b4b4, emissive: 0xfff0d2, emissiveMap: lit });
  const wall = new THREE.Mesh(geo, moss);
  wall.castShadow = wall.receiveShadow = true;
  g.add(wall);
  const [sw, sh] = size,
    bw = sw * PX,
    bh = sh * PX,
    bx = (w / 2 + at[0]) * PX - bw / 2,
    by = (h / 2 - at[1]) * PX - bh / 2;
  // ---- the letters: a few thin layers make them thick, the front is the lamp
  const front = new THREE.MeshBasicMaterial({ map: name, transparent: true, depthWrite: false }),
    side = new THREE.MeshBasicMaterial({ map: name, transparent: true, alphaTest: 0.5, color: 0xa89a80 }),
    flat = new THREE.PlaneGeometry(sw, sh);
  for (let i = 0; i < 7; i++) {
    const o = new THREE.Mesh(flat, i === 6 ? front : side);
    o.position.set(at[0], at[1], 0.15 + i * 0.006);
    o.renderOrder = i === 6 ? 2 : 1;
    g.add(o);
  }
  let drawn = -1;
  const draw = () => {
    if (drawn === name.version) return;
    drawn = name.version;
    glow.globalCompositeOperation = 'source-over';
    glow.fillStyle = '#000';
    glow.fillRect(0, 0, W, H);
    // only the shadow of the picture is drawn, in the colour of the lamp: the picture itself is far outside
    for (const [blur, a] of [[190, 0.75], [90, 0.8], [36, 0.9], [14, 0.8]]) {
      glow.shadowColor = `rgba(255,232,190,${a})`;
      glow.shadowBlur = blur;
      glow.shadowOffsetX = W * 3;
      glow.drawImage(name.image, bx - W * 3, by, bw, bh);
    }
    glow.shadowColor = 'transparent';
    glow.shadowBlur = glow.shadowOffsetX = 0;
    glow.globalCompositeOperation = 'multiply';
    glow.drawImage(color.canvas, 0, 0);
    lit.needsUpdate = true;
  };
  draw();
  return {
    group: g,
    thin: [front],
    /** d: 1 by day, 0 at night. */
    light(d) {
      draw();
      moss.emissiveIntensity = 8.5 - 2 * d;
      front.color.setRGB(2.5, 2.25, 1.85);
    },
  };
}
