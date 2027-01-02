// Noxdock: what stands along the street and doesn't move: bus shelters with their signs. And the picture with everything that is written or
// printed out there: number plates, where a bus goes, the poster and the sign of the stop.
import * as THREE from 'three';
import { logo } from './mark.js';
import { GROUND as G, SHELTERS } from './street.js';
const W = 1024,
  H = 1024;
export const PLATES = 8,
  /** The places in the picture: x, y, width, height. Plates lie under each other, and so do the signs of the buses. */
  PLATE = [0, 0, 400, 88],
  SIGN = [0, 720, 560, 100],
  TOWNS = ['Budel', 'Pelt'];
const POSTER = [576, 0, 448, 764],
  FLAG = [576, 776, 240, 240],
  F = (c, s, w = 700) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`);
export function prints() {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  c.textBaseline = 'middle';
  for (let i = 0; i < PLATES; i++) {
    const [x, y0, w, h] = PLATE,
      y = y0 + i * h;
    c.fillStyle = '#f4f4f1';
    c.fillRect(x, y, w, h);
    c.strokeStyle = '#15191f';
    c.lineWidth = 5;
    c.strokeRect(x + 5, y + 5, w - 10, h - 10);
    c.fillStyle = '#0e1630';
    c.fillRect(x + 8, y + 8, 66, h - 16);
    logo(c, 'nwhite', x + 41, y + 20, 48, true);
    c.fillStyle = '#15191f';
    F(c, 60);
    c.textAlign = 'center';
    c.fillText(`NX·${217 + ((i * 389) % 780)}`, x + 236, y + h / 2 + 3, 300);
  }
  TOWNS.forEach((name, i) => {
    const [x, y0, w, h] = SIGN,
      y = y0 + i * h;
    c.fillStyle = '#050505';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#ffae35';
    F(c, 76);
    c.textAlign = 'left';
    c.fillText(['18', '24'][i], x + 30, y + h / 2 + 4);
    c.textAlign = 'center';
    c.fillText(name, x + 330, y + h / 2 + 4);
  });
  {
    const [x, y, w, h] = POSTER,
      g = c.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#f7faff');
    g.addColorStop(1, '#dbe7fd');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.lineCap = 'round';
    c.lineWidth = 26;
    for (const [a, b, u, al] of [[-20, 60, 1, 0.5], [100, 60, 1, 0.9], [220, -60, 1, 0.5], [340, 60, 0, 0.7], [-20, 300, 1, 0.9], [100, 540, 1, 0.5], [340, 420, 1, 0.9], [220, 660, 1, 0.6], [-20, 540, 0, 0.35], [340, 660, 0, 0.5]]) {
      c.strokeStyle = `rgba(160,191,245,${al})`;
      c.beginPath();
      c.moveTo(x + a + (u ? 0 : 120), y + b);
      c.lineTo(x + a + (u ? 120 : 0), y + b + 120);
      c.stroke();
    }
    c.restore();
    c.fillStyle = '#fff';
    c.fillRect(x + 54, y + 290, w - 108, 176);
    logo(c, 'black', x + w / 2, y + 334, 84, true);
  }
  {
    const [x, y, w, h] = FLAG;
    c.fillStyle = '#f6c21c';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#14181f';
    c.beginPath();
    c.roundRect(x + 52, y + 32, 136, 112, 18);
    c.fill();
    c.fillRect(x + 66, y + 138, 24, 20);
    c.fillRect(x + 150, y + 138, 24, 20);
    c.fillStyle = '#f6c21c';
    c.fillRect(x + 66, y + 54, 108, 44);
    for (const q of [78, 162]) {
      c.beginPath();
      c.arc(x + q, y + 121, 8, 0, 7);
      c.fill();
    }
    c.fillStyle = '#14181f';
    F(c, 38);
    c.textAlign = 'center';
    c.fillText('Noxdock', x + w / 2, y + 200, 200);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
/** A piece of the picture for a shader: u and v from 0 to 1, v up. row: which one of those under each other. */
export const cut = ([x, y, w, h], row = '0.') => `vec2((${x}.+clamp(U.x,0.,1.)*${w}.)/${W}.,1.-(${y}.+(${row}+1.-clamp(U.y,0.,1.))*${h}.)/${H}.)`;
/** The shelters. make and air: see traffic.js. */
export function shelters(add, make, air, words) {
  const P = [],
    N = [],
    C = [],
    Q = { p: [], n: [], u: [] },
    L = { p: [], n: [] },
    face = (T, v, n) => [0, 1, 2, 0, 2, 3].forEach((i) => (T.p.push(...v[i]), T.n.push(...n))),
    box = (x0, x1, y0, y1, z0, z1, c, glow = 0) => {
      const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, Math.abs(z1 - z0)).toNonIndexed(),
        a = g.attributes;
      for (let i = 0; i < a.position.count; i++) {
        P.push(a.position.getX(i) + (x0 + x1) / 2, a.position.getY(i) + (y0 + y1) / 2 + G, a.position.getZ(i) + (z0 + z1) / 2);
        N.push(a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i));
        C.push(...c, glow);
      }
    },
    print = (v, n, [x, y, w, h]) => {
      face(Q, v, n);
      const u = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]].map(([a, b]) => [a / W, 1 - b / H]);
      [0, 1, 2, 0, 2, 3].forEach((i) => Q.u.push(...u[i]));
    },
    dark = [0.05, 0.055, 0.06],
    wood = [0.3, 0.17, 0.085];
  for (const s of SHELTERS) {
    const z = (v) => s.back + s.face * v, // v: from the back wall towards the road
      [a, b] = [s.x - 1.95, s.x + 1.95],
      ad = s.dir > 0 ? a : b, // the poster is at the end where the bus comes from, and people look out at the other end
      end = s.dir > 0 ? b : a,
      up = (v) => G + v;
    for (const x of [a, b]) for (const v of [0.04, 1.34]) box(x - 0.035, x + 0.035, 0, 2.44, z(v) - 0.035, z(v) + 0.035, dark);
    box(a - 0.1, b + 0.1, 2.44, 2.54, z(-0.08), z(1.62), dark);
    box(a + 0.2, b - 0.2, 2.415, 2.44, z(0.7), z(0.78), [1, 0.9, 0.72], 1.5);
    box(a, b, 0.1, 0.15, z(0.02), z(0.06), dark);
    // the bench
    box(s.x - 1.1, s.x + 0.9, 0.43, 0.48, z(0.22), z(0.62), wood);
    for (const x of [s.x - 0.9, s.x + 0.7]) box(x - 0.03, x + 0.03, 0, 0.43, z(0.26), z(0.58), dark);
    // the poster, lit from inside
    box(ad - 0.07, ad + 0.07, 0.2, 2.3, z(0.1), z(1.28), dark);
    for (const e of [-1, 1]) {
      const X = ad + e * 0.074,
        [p, q] = [z(0.16), z(1.22)].sort((m, n) => (m - n) * -e); // from left to right for who looks at it
      print([[X, up(0.3), p], [X, up(0.3), q], [X, up(2.2), q], [X, up(2.2), p]], [e, 0, 0], POSTER);
    }
    // glass: the back, and the end people look through
    face(L, [[a, up(0.15), z(0.04)], [b, up(0.15), z(0.04)], [b, up(2.42), z(0.04)], [a, up(2.42), z(0.04)]], [0, 0, 1]);
    face(L, [[end, up(0.15), z(0.06)], [end, up(0.15), z(1.3)], [end, up(2.42), z(1.3)], [end, up(2.42), z(0.06)]], [1, 0, 0]);
    // the sign, next to the shelter at the kerb
    const X = end + s.dir * 0.9,
      Z = z(1.5);
    box(X - 0.03, X + 0.03, 0, 2.75, Z - 0.03, Z + 0.03, [0.2, 0.21, 0.22]);
    box(X - 0.02, X + 0.02, 2.2, 2.68, Z - 0.28, Z + 0.28, [0.5, 0.36, 0.02]);
    for (const e of [-1, 1]) {
      const q = X + e * 0.0235;
      print([[q, up(2.22), Z + e * 0.26], [q, up(2.22), Z - e * 0.26], [q, up(2.66), Z - e * 0.26], [q, up(2.66), Z + e * 0.26]], [e, 0, 0], FLAG);
    }
  }
  const geo = (o) => {
      const g = new THREE.BufferGeometry();
      for (const [k, [v, n]] of Object.entries(o)) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
      return g;
    },
    v0 = 'varying vec3 w,n;',
    at = 'w=position; n=normal; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);';
  add(
    geo({ position: [P, 3], normal: [N, 3], c: [C, 4] }),
    make({
      vertexShader: `attribute vec4 c; varying vec4 k; ${v0} void main(){ k=c; ${at} }`,
      fragmentShader: `varying vec4 k; ${v0} ${air} void main(){ vec3 N=normalize(n); vec3 o=lit(k.rgb*(.7+.3*N.y),max(dot(N,S),0.))+k.rgb*lampsAt(w)*1.3+k.rgb*k.a*(.12+lampK*2.); gl_FragColor=vec4(air(o,w),1.); }`,
    }),
  );
  add(
    geo({ position: [Q.p, 3], normal: [Q.n, 3], uv: [Q.u, 2] }),
    make({
      uniforms: { words: { value: words } },
      vertexShader: `varying vec2 u; ${v0} void main(){ u=uv; ${at} }`,
      fragmentShader: `varying vec2 u; uniform sampler2D words; ${v0} ${air} void main(){ vec3 c=texture2D(words,u).rgb*.75; vec3 o=lit(c,max(dot(normalize(n),S),0.)*.8)+c*(lampsAt(w)*.6+lampK*.95); gl_FragColor=vec4(air(o,w),1.); }`,
    }),
  );
  add(
    geo({ position: [L.p, 3], normal: [L.n, 3] }),
    make({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `${v0} void main(){ ${at} }`,
      fragmentShader: `${v0} ${air} void main(){ float F1=pow(1.-abs(dot(normalize(n),normalize(w-cameraPosition))),4.); vec3 c=mix(vec3(.5,.62,.66)*ambC*.5,hazeC*.8,F1); gl_FragColor=vec4(c,.14+.5*F1); }`,
    }),
    1.97,
  );
}
