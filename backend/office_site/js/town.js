// The city around the office: a street with its pavements, a green plaza across the road, office buildings, and towers behind them,
// with lamps and trees. All of it is made here from numbers when the page starts. No pictures, no models.
//  - a building is a few boxes. Its windows, frames and the rooms behind the glass are worked out in the shader
//  - a tree's crown is a heap of rounded masses covered with sprays of leaves. A spray is lit like the mass it sits on, so a tree
//    has soft light and shade, and a ragged edge. That idea is from Anime Meadow by Andrew DiZenzo (see LICENSES.md)
//  - Noxdock: what drives and walks in the street is in traffic.js
//  - nothing else here moves but leaves, so shadows on the ground are worked out once, into a small map
//  - with Surroundings switched off, nothing of it is made
import * as THREE from 'three';
import { traffic } from './traffic.js';
import { crowd } from './hours.js';
import { GROUND as G, ROAD, CROSS, ZEBRA, POLES, STREET_TREES, POLE_STEP, TERRACE, SHELTERS } from './street.js';

const TAU = Math.PI * 2,
  ease = (a, b, x) => ((x = Math.min(1, Math.max(0, (x - a) / (b - a)))), x * x * (3 - 2 * x)),
  mix = (a, b, t) => a + (b - a) * t;
let seed = 20;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647),
  U = (a, b) => a + (b - a) * rnd(),
  pick = (L) => L[Math.floor(rnd() * L.length)],
  f1 = (x) => x.toFixed(2);
const NOISE = `
float h1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n1(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }`;
const WIND = `
float gust(vec2 p){ return smoothstep(.42,.88,n1(p*.07-vec2(time*.5,time*.2))); }`;
// light: how much sun gets there. Far things lose their colour to the air. Lamps stand in a row along the street
const AIR = `
uniform vec3 S,sunC,ambC,hazeC; uniform float lampK,thick,white,busy;
vec3 lit(vec3 c, float light){ return c*(ambC+sunC*light); }
uniform sampler2D cover;
vec3 lampsAt(vec3 w){ if(lampK<.01) return vec3(0.); vec2 m=(w.xz-vec2(8.,6.))/160.; float h=max(w.y-(${f1(G)}),0.), a=max(abs(m.x),abs(m.y))<.495?texture2D(cover,m+.5).a:0.;
  float x=w.x-(${f1(POLES[0][0])}); x-=floor(x/${f1(POLE_STEP)}+.5)*${f1(POLE_STEP)}; vec3 l=vec3(x,w.y-(${f1(G + 5.7)}),w.z-${f1(ROAD[0] + 0.9)}); float d=dot(l,l);
  float s=a*a*.62*exp(-h*.28)+step(.4,h)*.5*smoothstep(.6,-1.,l.y)/(1.+d*.09)*(1.-smoothstep(90.,300.,d))+.012*exp(-h*.05); return vec3(1.,.73,.45)*lampK*s*2.6; }
float speck(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 air(vec3 c, vec3 w){ vec3 r=w-cameraPosition; float d=length(r); vec3 h=hazeC*(1.+.5*pow(max(dot(r/d,S),0.),6.)*step(.05,sunC.r));
  // Noxdock: snow lies on what faces up, thinner where it is steep. thick: how far you can see in fog, rain or snow
  if(white>0.){ vec3 f=normalize(cross(dFdx(w),dFdy(w))); c=mix(c,vec3(.82,.86,.93)*(ambC*.8+sunC*.25)+lampsAt(w)*.5,white*smoothstep(.45,.8,abs(f.y))*(.72+.28*speck(floor(w.xz*3.)))); }
  return mix(c,h,clamp(max(1.-exp(-pow(d/thick,1.5)),smoothstep(225.,292.,length(w.xz-vec2(8.,14.)))),0.,1.)); }`;
/** Lamps along the paths of the plaza: x, z. */
const POOL = [13.2, 20.2, 28.6, 32.8];
const PATH_LAMPS = [[7.1, 25.6], [11.5, 31.6], [7.1, 44.2], [11.5, 50.5], [-1.6, 34.6], [20.4, 38.3]];
const MAP = 160,
  MID = [8, 6];

/**
 * From inside, only what is seen through the windows is worked out: each point outside whose line to the camera doesn't pass through
 * the opening is left out. hole: x0, x1, y0, y1 in the front of the building (z = 0), and all 0 for everything.
 */
export const HOLE = `uniform vec4 hole; void through(vec3 to){ if(hole.y>hole.x){ vec3 v=to-cameraPosition; if(v.z<=0.) discard; vec2 q=cameraPosition.xy-v.xy*cameraPosition.z/v.z; if(q.x<hole.x||q.x>hole.y||q.y<hole.z||q.y>hole.w) discard; } }`;
export function town(scene, SUN, full = true) {
  const S = SUN.clone().negate(),
    g = new THREE.Group(),
    share = {
      time: { value: 0 },
      S: { value: S },
      sunC: { value: new THREE.Vector3() },
      ambC: { value: new THREE.Vector3() },
      hazeC: { value: new THREE.Vector3() },
      lampK: { value: 0 },
      thick: { value: 420 },
      white: { value: 0 },
      rainK: { value: 0 },
      cover: { value: null },
      hole: { value: new THREE.Vector4() },
      uUp: { value: 0 },
      busy: { value: 1 },
    },
    // Noxdock: from a higher storey the camera looks at the street from uUp metres higher, see floors.js
    higher = (s) => 'uniform float uUp;\n' + s.replaceAll('cameraPosition', '(cameraPosition+vec3(0.,uUp,0.))').replace(/viewMatrix\*vec4\((\w+),1\.\)/g, 'viewMatrix*vec4($1-vec3(0.,uUp,0.),1.)'),
    make = (o) =>
      new THREE.ShaderMaterial({
        ...o,
        vertexShader: higher(o.vertexShader),
        fragmentShader: higher(o.fragmentShader.replace('void main(){', `${HOLE} void main(){ through(w);`)),
        uniforms: { ...share, ...o.uniforms },
      }),
    add = (geo, mat) => {
      const o = new THREE.Mesh(geo, mat);
      o.frustumCulled = false;
      g.add(o);
      return o;
    };
  scene.add(g);
  if (!full) return { group: g, share, full, fine: [], dispose: () => g.removeFromParent(), update() {}, light() {}, cull() {} };

  // ---- walls and roofs, four corners at a time. wall: metres along it and up, its width and height. look: what kind, a number
  // of its own, whether there's a shop below. Kinds: 0 brick, 1 plaster, 2 bands of windows, 3 plain, 4 roof tiles
  const B = { position: [], normal: [], wall: [], look: [], tint: [], index: [] },
    quad = (p, n, w, h, kind, id, shop, tint) => {
      const k = B.position.length / 3;
      p.forEach((q, i) => {
        B.position.push(...q);
        B.normal.push(...n);
        B.wall.push(i === 1 || i === 2 ? w : 0, i > 1 ? h : 0, w, h);
        B.look.push(kind, id, shop);
        B.tint.push(...tint);
      });
      B.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    },
    /** A box from y0 to y1. Walls are seen from outside only. */
    block = (x0, x1, z0, z1, y0, y1, kind, id, shop, tint, top = tint) => {
      const h = y1 - y0;
      quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], x1 - x0, h, kind, id, shop, tint);
      quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], x1 - x0, h, kind, id + 0.13, shop, tint);
      quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], z1 - z0, h, kind, id + 0.29, shop, tint);
      quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], z1 - z0, h, kind, id + 0.41, shop, tint);
      quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], x1 - x0, z1 - z0, 3, id, 0, top);
    },
    // stone, metal bands, and what is between the panes of a glass front
    STONE = [[0.5, 0.47, 0.41], [0.56, 0.54, 0.5], [0.42, 0.38, 0.32], [0.2, 0.2, 0.205]],
    METAL = [[0.3, 0.3, 0.3], [0.44, 0.43, 0.41], [0.12, 0.125, 0.13]],
    GLASS = [[0.05, 0.065, 0.075], [0.035, 0.05, 0.06], [0.07, 0.085, 0.09], [0.06, 0.06, 0.055]],
    ROOF = [0.2, 0.195, 0.19],
    houses = [],
    beacons = [];
  /** One building. Tall ones stand on a wider foot, step back on their way up, and end in a crown. */
  const tower = (x0, x1, z0, z1, floors, kind = pick([0, 1, 2, 2]), shop = 1) => {
    const id = Math.floor(rnd() * 90) + 1,
      tone = U(0.88, 1.1),
      tint = pick([STONE, METAL, GLASS][kind]).map((c) => c * tone),
      look = kind === 0 ? 1 : kind === 1 ? 2 : 2.4,
      edge = kind === 2 ? [0.16, 0.165, 0.17] : tint.map((c) => c * 0.75),
      high = (n) => 3.9 + (n - 1) * 3.2 + 0.7,
      part = (a0, a1, b0, b1, y0, n, k) => {
        const y1 = y0 + (y0 < G + 1 ? high(n) : n * 3.2 + 0.7);
        block(a0, a1, b0, b1, y0, y1, look, id + k, y0 < G + 1 ? shop : 0, tint, ROOF);
        block(a0 - 0.1, a1 + 0.1, b0 - 0.1, b1 + 0.1, y1 - 0.18, y1 + 0.3, 3, id, 0, edge, ROOF);
        return y1;
      },
      w = x1 - x0,
      d = z1 - z0;
    let y = G - 0.02;
    houses.push([x0, x1, z0, z1, high(Math.min(floors, 4))]);
    if (floors < 9) y = part(x0, x1, z0, z1, y, floors, 0);
    else {
      const a = U(0.06, 0.13),
        up = Math.floor(floors * U(0.5, 0.75)),
        b = a + U(0.04, 0.12);
      y = part(x0, x1, z0, z1, y, Math.floor(U(2, 5)), 0);
      y = part(x0 + w * a, x1 - w * a, z0 + d * a, z1 - d * a, y, up, 0);
      y = part(x0 + w * b, x1 - w * (rnd() < 0.5 ? b : b * 2), z0 + d * b, z1 - d * b, y, floors - up, 0);
      if (rnd() < 0.42) {
        const c = pick([[1, 0.78, 0.5], [0.75, 0.88, 1], [1, 0.9, 0.75]]).map((q) => q * 0.42);
        block(x0 + w * b - 0.06, x1 - w * b + 0.06, z0 + d * b - 0.06, z1 - d * b + 0.06, y - 0.75, y - 0.45, 5, id, 0, c);
      }
      if (rnd() < 0.3) beacons.push([(x0 + x1) / 2, y + 7, (z0 + z1) / 2]) && block((x0 + x1) / 2 - 0.2, (x0 + x1) / 2 + 0.2, (z0 + z1) / 2 - 0.2, (z0 + z1) / 2 + 0.2, y, y + 7, 3, id, 0, [0.3, 0.3, 0.3]);
    }
    // plant rooms on the roof, behind screens
    const q = w * U(0.18, 0.28);
    block(x0 + w * 0.5 - q, x0 + w * 0.5 + q, z0 + d * 0.32, z0 + d * 0.68, y, y + (floors < 9 ? U(1.6, 2.4) : U(3, 6)), 3, id, 0, [0.27, 0.27, 0.27]);
  };
  /** A canopy over an entrance, with a line of light under it. dir: the way it looks. */
  const canopy = (x, z, w, dir) => {
    const a = z + dir * 1.9;
    block(x - w / 2, x + w / 2, Math.min(z, a), Math.max(z, a), G + 3.02, G + 3.16, 3, 1, 0, [0.06, 0.06, 0.065]);
    block(x - w / 2 + 0.2, x + w / 2 - 0.2, z + dir * 1.0 - 0.04, z + dir * 1.0 + 0.04, G + 2.99, G + 3.02, 5, 1, 0, [0.8, 0.68, 0.5]);
  };
  // Noxdock: our own two storeys on top of the office (floors.js), with windows like those of the office. Only the front: the walls are in outside.js
  quad([[-0.42, 4, -0.06], [23.32, 4, -0.06], [23.32, 12, -0.06], [-0.42, 12, -0.06]], [0, 0, 1], 23.74, 8, 2.45, 7, 0, [0.16, 0.165, 0.17]);
  // ---- the blocks between the streets
  const cols = [[-179, -106], [-97, CROSS[0][0]], [CROSS[0][1], CROSS[1][0]], [CROSS[1][1], 113], [122, 186]],
    rows = [[-140, -63], [-54, ROAD[0]], [ROAD[1], 84], [93, 170], [179, 245]],
    trees = [],
    lots = [];
  for (const [i, [bx0, bx1]] of cols.entries())
    for (const [j, [bz0, bz1]] of rows.entries()) {
      lots.push([bx0, bx1, bz0, bz1]);
      if (!full) continue;
      if (i === 2 && j === 1) {
        // ours: a neighbour on each side, low offices across the yard
        tower(-20.3, -5.8, -14, -0.3, 3, 2);
        tower(28.6, 36.4, -14, -0.3, 3, 0);
        tower(-20.3, 4, -50, -38, 4, 1);
        tower(9, 36.4, -50, -38, 3, 0);
        for (let k = 0; k < 7; k++) trees.push({ x: U(-14, 30), z: U(-33, -18), h: U(7, 10), kind: rnd() < 0.7 ? 0 : 1 });
      } else if (i === 2 && j === 2) {
        // across the road: the green of a campus between two low buildings, and the first towers behind it
        tower(-20.3, -6.5, 23, 41, 3, 2);
        tower(25.5, 36.4, 23, 43, 3, 0);
        tower(-20.3, -5, 58, 80, 6, 2);
        tower(1, 13, 62, 80, 4, 0);
        tower(20, 36.4, 58, 80, 8, 1);
        canopy(-13.4, 23, 5, -1);
        canopy(31, 23, 4.4, -1);
        canopy(7, 62, 5, -1);
        // benches of wood on stone, and the rim of the pool
        for (const [x, z] of [[5.6, 28.4], [5.6, 47.6], [13, 47.6]]) {
          for (const e of [-0.7, 0.7]) block(x - 0.2, x + 0.2, z + e - 0.09, z + e + 0.09, G, G + 0.4, 3, 1, 0, [0.4, 0.39, 0.37]);
          for (const e of [-0.17, 0, 0.17]) block(x + e - 0.07, x + e + 0.07, z - 1, z + 1, G + 0.4, G + 0.45, 3, 1, 0, [0.24, 0.13, 0.065]);
        }
        const [p0, p1, q0, q1] = POOL;
        for (const [a, b, c, d] of [[p0 - 0.35, p1 + 0.35, q0 - 0.35, q0], [p0 - 0.35, p1 + 0.35, q1, q1 + 0.35], [p0 - 0.35, p0, q0, q1], [p1, p1 + 0.35, q0, q1]]) block(a, b, c, d, G - 0.05, G + 0.32, 3, 1, 0, [0.36, 0.355, 0.34]);
        for (const x of [-2.6, 3.4, 15.2, 21.6]) for (const z of [27, 34.5, 42, 49.5]) trees.push({ x: x + U(-0.5, 0.5), z: z + U(-0.5, 0.5), h: U(6, 8.2), kind: x > 3 && x < 16 ? 1 : 0, mid: z < 35 });
      } else {
        const nx = Math.round((bx1 - bx0) / 27),
          nz = Math.round((bz1 - bz0) / 30),
          cw = (bx1 - bx0 - 7) / nx,
          cd = (bz1 - bz0 - 7) / nz;
        for (let a = 0; a < nx; a++)
          for (let b = 0; b < nz; b++) {
            const x = bx0 + 3.5 + a * cw,
              z = bz0 + 3.5 + b * cd,
              gx = U(1, 4),
              gz = U(1, 4);
            if (j > 2 && rnd() < 0.36) {
              // a gap, so that there's sky between the towers
              tower(x + 2, x + cw - 2, z + 2, z + cd - 2, Math.floor(U(3, 8)));
              continue;
            }
            // behind us it stays low; ahead it rises towards the middle of the city
            tower(x + (a ? gx : 0), x + cw - (a < nx - 1 ? gx : 0), z + (b ? gz : 0), z + cd - (b < nz - 1 ? gz : 0), Math.floor(j < 2 ? U(4, 9) : j === 2 ? U(6, 16) : (j === 3 ? U(14, 34) : U(20, 52)) * (Math.abs(i - 2) > 1 ? 0.75 : 1)));
          }
      }
    }
  // Noxdock: street lamps: a straight post with a flat head over the road, lit from below after dark
  for (const [x, z] of POLES) {
    const c = [0.17, 0.18, 0.19];
    block(x - 0.11, x + 0.11, z - 0.11, z + 0.11, G, G + 0.9, 3, 1, 0, c);
    block(x - 0.055, x + 0.055, z - 0.055, z + 0.055, G + 0.9, G + 6, 3, 1, 0, c);
    block(x - 0.035, x + 0.035, z, z + 1.0, G + 5.9, G + 5.97, 3, 1, 0, c);
    block(x - 0.15, x + 0.15, z + 0.85, z + 1.65, G + 5.9, G + 5.98, 3, 1, 0, c);
    block(x - 0.11, x + 0.11, z + 0.92, z + 1.58, G + 5.885, G + 5.9, 5, 1, 0, [0.9, 0.76, 0.54]);
  }
  if (full)
  for (const [x, z] of STREET_TREES) trees.push({ x, z, h: U(6.8, 8), kind: 0, near: Math.abs(x - 11) < 22, street: true });
  {
    const b = new THREE.BufferGeometry();
    for (const [k, n] of [['position', 3], ['normal', 3], ['wall', 4], ['look', 3], ['tint', 3]]) b.setAttribute(k, new THREE.Float32BufferAttribute(B[k], n));
    b.setIndex(B.index);
    add(
      b,
      make({
        vertexShader: `attribute vec4 wall; attribute vec3 look,tint; varying vec4 a; varying vec3 w,n,k0,c;
        void main(){ a=wall; k0=look; c=tint; n=normal; w=position; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
        fragmentShader: `varying vec4 a; varying vec3 w,n,k0,c; uniform float time; float pane1; ${NOISE} ${AIR}
        vec3 paint(float h){ return h<.2?vec3(.02,.045,.032):h<.4?vec3(.022,.032,.055):h<.6?vec3(.035,.035,.037):h<.75?vec3(.1,.02,.022):h<.9?vec3(.33,.3,.24):vec3(.09,.115,.1); }
        float inside(vec2 p, vec2 lo, vec2 hi, float s){ vec2 q=smoothstep(lo-s,lo+s,p)*(1.-smoothstep(hi-s,hi+s,p)); return q.x*q.y; }
        // Noxdock: people at work behind the windows. p: metres from the middle of their feet, h: a number of their own. Colour, and how much of it is there
        float oval(vec2 p, vec2 r, float s){ float d=(length(p/r)-1.)*min(r.x,r.y); return 1.-smoothstep(-s,s,d); }
        float slab(vec2 p, vec2 r, float c, float s){ vec2 q=abs(p)-r+c; float d=length(max(q,0.))+min(max(q.x,q.y),0.)-c; return 1.-smoothstep(-s,s,d); }
        vec4 person(vec2 p, float h, float up, float s){ vec3 skin1=mix(vec3(.24,.13,.08),vec3(.62,.42,.31),smoothstep(.1,.5,h1(vec2(h,41.)))), hair=mix(vec3(.02,.014,.01),vec3(.26,.15,.07),h1(vec2(h,42.))*h1(vec2(h,43.))); float k1=h1(vec2(h,44.)); vec3 wear=k1<.3?vec3(.5,.52,.55):k1<.5?vec3(.05,.08,.17):k1<.65?vec3(.09,.09,.1):k1<.8?vec3(.33,.1,.08):vec3(.1,.22,.2);
          float y=p.y-up, m=slab(p-vec2(0.,up-.47),vec2(mix(.17,.21,smoothstep(-.8,-.25,y)),.29),.1,s), long1=step(.55,h1(vec2(h,45.))); vec3 c=wear*(.55+.45*sqrt(max(0.,1.-p.x*p.x*18.)));
          float legs=max(slab(p-vec2(-.09,up*.27),vec2(.075,up*.27),.03,s),slab(p-vec2(.09,up*.27),vec2(.075,up*.27),.03,s))*(1.-m); c=mix(c,vec3(.05,.055,.075),legs); m=max(m,legs);
          float arm=slab(vec2(abs(p.x)-.245,p.y-up+.5),vec2(.048,.27),.045,s); c=mix(c,wear*.62,arm*(1.-m)+arm*.5); m=max(m,arm);
          float neck=slab(p-vec2(0.,up-.15),vec2(.05,.08),.03,s), mane=oval(p-vec2(0.,up+.02-long1*.05),vec2(.112,.145+long1*.05),s), face=oval(p-vec2(0.,up-.018),vec2(.082,.108),s); c=mix(c,skin1*.75,neck); m=max(m,neck); c=mix(c,hair,mane); m=max(m,mane); c=mix(c,skin1*(.72+.28*smoothstep(-.1,.1,y)),face*step(.24,h1(vec2(h,46.)))); return vec4(c,m); }
        // what a pane shows: the sky and the houses opposite in it, and behind it a room with walls, a ceiling and things in it, or a
        // curtain. After dark some have a lamp on. q: where on the pane, at: where in the room, wide: how wide the room is
        vec3 pane(vec2 q, vec2 size, vec2 at, float wide, vec3 e, vec3 T, float id, float shop){ vec3 r=reflect(e,normalize(n+(vec3(h1(vec2(id,21.)),h1(vec2(id,22.)),h1(vec2(id,23.)))-.5)*.035)); float f=.05+.95*pow(1.-max(dot(-e,n),0.),5.), up=r.y+(n1(w.xz*.4+w.y)-.5)*.03;
          vec3 sky=mix(hazeC*.9,ambC*vec3(.5,.62,.85),smoothstep(.0,.6,up)); sky=mix(ambC*.1,sky,smoothstep(.16,.22,up+.08*h1(floor(vec2(dot(r.xz,vec2(9.,7.)),id)))));
          vec3 d=vec3(dot(e,T),e.y,max(dot(-e,n),.05)); float deep=shop>.5?4.5:3.4; vec3 t3=vec3(d.x>0.?(wide-at.x)/max(d.x,1e-3):at.x/max(-d.x,1e-3), d.y>0.?(3.05-at.y)/max(d.y,1e-3):at.y/max(-d.y,1e-3), deep/d.z);
          float t=min(t3.x,min(t3.y,t3.z)); vec3 h=vec3(at,0.)+d*t; vec3 wall1=mix(vec3(.42,.38,.32),vec3(.3,.34,.35),h1(vec2(id,5.))), room=wall1;
          if(t==t3.y) { room=d.y>0.?vec3(.55):vec3(.17,.12,.08); if(d.y>0.) room+=step(fract(h.z*.55+.2),.13)*step(.12,fract(h.x*.4))*vec3(3.); } else { vec2 g=t==t3.z?h.xy:h.zy; vec2 c0=shop>.5?vec2(.34,.42):vec2(1.1,.95); vec2 i=floor(g/c0), u=fract(g/c0); float has=h1(i+id);
            float thing=step(shop>.5?(h1(vec2(floor(k0.y),31.))<.3?.25:.86):.72,has)*step(.1,u.x)*step(u.x,.9)*step(shop>.5?.1:.25,u.y)*step(u.y,shop>.5?.5+.4*has:.85)*step(shop>.5?.2:1.,g.y)*step(g.y,2.3); room=mix(room,mix(vec3(.05),vec3(.36,.29,.21),h1(i+3.))*mix(vec3(1.),vec3(.6,.85,1.),step(.75,h1(i+5.))),thing*.8); if(shop>.5) room*=mix(1.,.5,step(u.y,.08)*step(g.y,2.4)); }
          room*=(1.-.6*h.z/deep)*(.55+.45*smoothstep(0.,3.,h.y)); float drawn=step(.82,h1(vec2(id,4.)))*(1.-shop), low1=size.y*(.15+.6*h1(vec2(id,8.))), side=1.-smoothstep(.1,.17,min(q.x,size.x-q.x)); float cloth=max(drawn*step(low1,q.y),0.);
          float on=max(step(shop>.5?.12:.52,h1(vec2(id,2.))*.6+h1(vec2(floor(id/17.),7.))*.4),0.); vec3 lamp1=mix(vec3(1.,.7,.42),vec3(.9,.92,.95),step(.5,h1(vec2(floor(k0.y),9.))))*on*(lampK*(shop>.5?1.15:.8)*(.6+.6*h1(vec2(id,14.)))+shop*.12);
          float clear1=0.; // somebody at a desk, or on their feet. Our own storeys (the widest kind) show nobody: there only real people count
          float px1=pane1; if(k0.x<2.43&&px1<.16&&cloth<.99&&h1(vec2(id,51.))<(shop>.5?.9:.62)*busy){ if(h1(vec2(id,2.))*.6+h1(vec2(floor(id/17.),7.))*.4<.52) lamp1=vec3(.95,.86,.7)*lampK*.75; lamp1+=ambC*(1.-lampK)*.34; clear1=1.;
            float s1=clamp(px1*.5,.004,.1), h0=h1(vec2(id,52.)), feet=step(shop>.5?-1.:.74,h1(vec2(id,53.))), z1=shop>.5?2.7:feet>.5?1.5+.7*h0:1.75, z2=1.15, cx=wide*.5+(h0-.5)*max(wide-1.2,0.)*.8, tm=time*.35+h0*40.;
            if(feet>.5) cx+=.22*sin(tm*.6)*smoothstep(-.3,.3,sin(tm*.23)); else cx+=.025*sin(tm);
            float u1=z1/d.z, u2=z2/d.z; if(u1<t){ vec2 g=at+d.xy*u1-vec2(cx,0.); vec4 m=person(g,id+.5,feet>.5?1.56+.12*h1(vec2(id,54.)):1.2+.012*sin(tm*1.7),s1); room=mix(room,m.rgb*1.15,m.a); lamp1+=m.a*(1.-feet)*vec3(.05,.07,.1)*smoothstep(.8,1.2,g.y); }
            if(feet<.5&&u2<t){ vec2 g=at+d.xy*u2-vec2(cx,0.); float top=slab(g-vec2(0.,.73),vec2(min(.72,wide*.48),.02),.005,s1), leg=slab(vec2(abs(g.x)-min(.66,wide*.44),g.y-.36),vec2(.02,.36),.005,s1); float scr1=slab(g-vec2(.3*sign(h0-.5),1.0),vec2(.26,.155),.012,s1), foot1=slab(g-vec2(.3*sign(h0-.5),.8),vec2(.025,.07),.01,s1);
              room=mix(room,vec3(.42,.31,.19),top); room=mix(room,vec3(.06),max(leg,foot1)); room=mix(room,vec3(.05,.052,.057),scr1); }
            // a shop: a counter, and now and then a customer in front of it
            if(shop>.5){ float u3=2.1/d.z; if(u3<t){ vec2 g=at+d.xy*u3-vec2(wide*.5+(h0-.5)*max(wide-1.2,0.)*.8,0.); room=mix(room,g.y>.9?vec3(.5,.4,.28):vec3(.2,.13,.08)*(.8+.3*step(.06,abs(fract(g.x*2.)-.5))),slab(g-vec2(0.,.47),vec2(min(.95,wide*.4),.48),.02,s1)); }
              u3=(1.1+.5*h0)/d.z; if(h1(vec2(id,55.))<.6*busy&&u3<t){ float c3=wide*fract(h0+.5)+.3*sin(tm*.31+2.)*smoothstep(-.3,.3,sin(tm*.17)); vec4 m=person(at+d.xy*u3-vec2(clamp(c3,.4,wide-.4),0.),id+.27,1.52+.16*h0,s1); room=mix(room,m.rgb*1.15,m.a); } } }
          vec3 o=mix(room*(ambC*.13+lamp1),vec3(.5,.47,.42)*(.85+.15*sin(q.x*40.))*(ambC*.42+lamp1*.45),cloth); return o+sky*(f+(k0.x>2.2?mix(.3,.13,clear1):.1)); }
        void main(){ vec3 k=floor(k0*100.+.5)/100.; vec3 e=normalize(w-cameraPosition), N=normalize(n), col=c; vec2 p=a.xy; float px=max(length(fwidth(p)),.002), fine=1.-smoothstep(.007,.024,px), sun=max(dot(N,S),0.);
          pane1=px;
          float grime=n1(p*.45+k.y)*.6+n1(p*vec2(2.3,.3)+k.y)*.4; vec3 glow=vec3(0.);
          if(k.x<.5||false){ // bricks in a running bond
            vec2 b=p/vec2(.225,.075); b.x+=.5*mod(floor(b.y),2.); vec2 i=floor(b), q=fract(b); float s=px/.075; vec2 m=smoothstep(vec2(.02,.06),vec2(.06,.16)+s,min(q,1.-q));
            col*=mix(1.,.72+.56*h1(i+k.y),fine*.9+.1); col=mix(mix(vec3(.36,.33,.29),col,m.x*m.y),mix(col,vec3(.36,.33,.29),.07),1.-fine); }
          if(k.x>4.5){ gl_FragColor=vec4(air(lit(c,sun)*.6+c*(.12+lampK*3.2),w),1.); return; }
          col*=.82+.3*grime;
          if(k.x>.5&&k.x<2.2&&abs(N.y)<.5){ vec2 b=k.x<1.5?p/vec2(1.2,.6):p/vec2(1.5,3.2); if(k.x<1.5) b.x+=.5*mod(floor(b.y),2.); vec2 i=floor(b), q=fract(b)*(k.x<1.5?vec2(1.2,.6):vec2(1.5,3.2)), z=(k.x<1.5?vec2(1.2,.6):vec2(1.5,3.2))-q; float j=min(min(q.x,z.x),min(q.y,z.y)), near=1.-smoothstep(.015,.07,px);
            col*=(.93+.14*h1(i+k.y))*mix(1.,.55+.45*smoothstep(.004,.014+px,j),near); col*=1.+(n1(p*22.)-.5)*.14*near; col*=1.-.16*smoothstep(.45,.9,n1(vec2(p.x*1.7+k.y,p.y*.12)))*smoothstep(0.,6.,p.y); }
          if(k.x>3.5){ vec2 t=p/vec2(.24,.3); t.x+=.5*mod(floor(t.y),2.); vec2 q=fract(t); col*=mix(1.,(.75+.5*h1(floor(t)))*mix(.45,1.1,smoothstep(0.,.25,q.y))*mix(.75,1.,smoothstep(0.,.12,min(q.x,1.-q.x))),1.-smoothstep(.04,.16,px)); }
          float ao=1., ours=step(2.43,k.x), base1=mix(3.9,4.,ours), step1=mix(3.2,4.,ours);
          if(k.x<2.5&&abs(N.y)<.5){
            ao=mix(.72,1.,smoothstep(0.,2.2,p.y))*mix(.62,1.,smoothstep(0.,.5,a.w-.16-p.y));
            // where windows are: a grid of bays and floors, the ground floor by itself
            bool low=p.y<base1; float shop=low?k.z:0., curt=step(2.2,k.x), want=shop>.5?4.2:curt>.5?1.6:k.x>1.5?2.1:3., m=max(1.,floor(a.z/want+.5)), bw=a.z/m, bay=floor(p.x/bw), fl=low?0.:floor((p.y-base1)/step1)+1.; if(ours>.5) low=false;
            vec2 q=vec2(p.x-bay*bw, fl<.5?p.y:p.y-base1-(fl-1.)*step1), lo,hi;
            if(shop>.5){ lo=vec2(.3,.5); hi=vec2(bw-.3,2.95); } else if(k.x<.5){ lo=vec2(bw*.5-.62,.85+(low?.2:0.)); hi=vec2(bw*.5+.62,2.55+(low?.2:0.)); }
            else if(k.x<1.5){ lo=vec2(.42,.3); hi=vec2(bw-.42,2.85); } else if(curt>.5){ lo=vec2(.035,mix(.42,.06,ours)); hi=vec2(bw-.035,mix(3.16,3.5,ours)); } else { lo=vec2(.06,.95); hi=vec2(bw-.06,2.8); }
            float id=bay+fl*17.+floor(k.y)*3.1+fract(k.y)*40.; bool door=false;
            if(door&&shop<.5){ lo.y=.12; hi.y=2.75; }
            if(p.y>a.w-.45) hi=lo-1.;
            float open=inside(q,lo,hi,px*.5);
            // ledge under the window and lintel above it
            if(k.x<.5&&shop<.5){ float sill=inside(q,vec2(lo.x-.1,lo.y-.1),vec2(hi.x+.1,lo.y),px*.5); col=mix(col,vec3(.5,.48,.44),sill); if(k.x<.5) col=mix(col,vec3(.46,.43,.39),inside(q,vec2(lo.x-.12,hi.y),vec2(hi.x+.12,hi.y+.2),px*.5));
              col*=1.-.3*inside(q,vec2(lo.x,lo.y-.75),vec2(hi.x,lo.y-.1),.12)*n1(p*vec2(9.,.6)); }
            if(k.x>1.5&&!low) col*=1.-.18*smoothstep(.03,.0,abs(q.y-.45)); if(curt>.5&&!low){ float fin=1.-smoothstep(.03,.045+px*.5,min(q.x,bw-q.x)); col=mix(col,vec3(.3,.31,.32),fin*.8); glow+=mix(hazeC,ambC*vec3(.5,.62,.85),.4)*.16*(1.-fin); }
            if(shop>.5){ vec3 tone=paint(h1(vec2(floor(k.y),1.))); float band=inside(q,vec2(-1.,3.02),vec2(99.,3.66),px*.5); col=mix(col,tone,max(band,(1.-open)*step(p.y,3.02)*.85)); glow+=vec3(1.,.7,.42)*lampK*.10*band; }
            if(open>.01){ // the pane lies back in the wall. Look past the edge and you see the side of the opening
              vec3 T=vec3(N.z,0.,-N.x); float deep=shop>.5?.22:curt>.5?.04:k.x>1.5?.1:.34, face=max(dot(-e,N),.12); vec2 g=q+vec2(dot(e,T),e.y)/face*deep; float s=px*.6;
              float hit=inside(g,lo,hi,s); vec2 size=hi-lo, r=g-lo; float fr=door&&shop<.5?.12:.055, rows=9.;
              float bars=1.-inside(r,vec2(fr),size-fr,s); float half1=shop>.5?1.45:k.x>1.5?9.:size.x*.5; float mx=abs(r.x-half1); bars=max(bars,1.-smoothstep(.03-s,.03+s,mx)); bars=max(bars,(1.-smoothstep(.028-s,.028+s,abs(r.y-rows)))*step(k.x,1.5));
              vec3 frame=vec3(.035); if(curt>.5){ fr=.02; bars*=.0; }
              if(door&&shop<.5){ frame=paint(h1(vec2(floor(k.y),11.))); bars=max(bars,step(r.y,1.95)); frame*=.8+.35*step(.12,abs(fract(r.y*1.6)-.5)); }
              vec3 in1=lit(frame,sun*.6)*.9, gl1=pane(clamp(r,vec2(0.),size),size,vec2(clamp(g.x,.0,bw),g.y),bw,e,T,id,shop); gl1*=mix(.55,1.,smoothstep(0.,.35,size.y-r.y));
              vec3 side=lit(col*(q.y>hi.y-.02||g.y>hi.y?.35:g.y<lo.y?.95:.6),sun*.25);
              vec3 o=mix(side,mix(gl1,in1,bars),hit), wall1=lit(col,sun)*ao; gl_FragColor=vec4(air(mix(wall1,o,open)+glow+col*lampsAt(w)*(1.-open*.7),w),1.); return; }
          }
          // light from the street and the sky: a bit warmer from below
          vec3 o=lit(col,sun)*ao*mix(vec3(.93,.88,.8),vec3(1.),smoothstep(-.6,.6,N.y+p.y*.05)); gl_FragColor=vec4(air(o+glow+col*lampsAt(w),w),1.); }`,
      }),
    );
  }
  /** The masses of a crown, as if the tree were one metre high: x, y, z, half width, half height. */
  const crown = (kind, detail) => {
    const L = [];
    if (kind === 2) {
      const n = detail ? 8 : 4;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1),
          w = mix(0.2, 0.035, t ** 0.9);
        L.push([0, mix(0.24, 0.95, t), 0, w * 0.75, mix(0.075, 0.06, t) * (detail ? 1 : 1.8)]);
        for (let k = 0, m = detail && i < 6 ? 6 - (i >> 1) : 0; k < m; k++) {
          const a = i * 1.7 + (k / m) * TAU + U(-0.2, 0.2);
          L.push([Math.cos(a) * w * 0.85, mix(0.24, 0.95, t) - 0.035, Math.sin(a) * w * 0.85, w * 0.5, 0.036]);
        }
      }
      return L;
    }
    const slim = kind === 1,
      wide = slim ? 0.17 : 0.3,
      low = slim ? 0.36 : 0.42;
    L.push([0, slim ? 0.62 : 0.66, 0, wide * 0.78, slim ? 0.26 : 0.2]);
    const rings = slim ? [[0.36, 0.62, 4], [0.55, 0.78, 4], [0.74, 0.6, 4], [0.9, 0.25, 2]] : [[0.46, 0.84, 6], [0.62, 0.78, 6], [0.78, 0.5, 4], [0.9, 0.14, 2]];
    for (const [y, f, n] of detail ? rings : rings.slice(0, 3)) {
      const t0 = U(0, TAU),
        m = detail ? n : 3;
      for (let k = 0; k < m; k++) {
        const a = t0 + (k / m) * TAU + U(-0.35, 0.35),
          d = wide * f * U(0.82, 1.14),
          w = wide * U(0.4, 0.56) * (detail ? 1 : 1.35);
        L.push([Math.cos(a) * d, Math.max(low, y + U(-0.05, 0.05)), Math.sin(a) * d, w, w * U(0.66, 0.84)]);
      }
    }
    if (detail)
      for (const m of L.slice())
        for (let i = 0; i < 4; i++) {
          const a = U(0, TAU),
            v = U(-0.45, 0.9),
            f = Math.sqrt(1 - v * v) * 0.86,
            k = U(0.3, 0.52);
          L.push([m[0] + Math.cos(a) * f * m[3], m[1] + v * 0.86 * m[4], m[2] + Math.sin(a) * f * m[3], m[3] * k, m[4] * k * U(0.7, 1)]);
        }
    return L;
  };
  // ---- leaves: five numbers for each spray
  const A = { foot: [], ball: [], off: [], skin: [], tint: [] },
    cloak = (x, y, z, masses, count, size, tint, floor) => {
      const area = masses.reduce((s, m) => s + m[3] * (m[3] + m[4]), 0),
        deep = Math.max(...masses.map((m) => m[3]));
      masses.forEach((m, own) => {
        const n = Math.max(3, Math.round((count * m[3] * (m[3] + m[4])) / area)),
          t0 = U(0, TAU);
        for (let i = 0; i < n; i++) {
          const v = 1 - (2 * (i + U(0.1, 0.9))) / n,
            a = t0 + i * 2.39996 + U(-0.3, 0.3),
            f = Math.sqrt(1 - v * v),
            r = i % 6 === 5 ? U(0.45, 0.7) : rnd() < 0.22 ? U(1.05, 1.32) : U(0.76, 1.06),
            dx = Math.cos(a) * f * m[3] * r,
            dy = v * m[4] * r,
            dz = Math.sin(a) * f * m[3] * r,
            X = m[0] + dx,
            Y = m[1] + dy,
            Z = m[2] + dz;
          if (floor && Y < size * 0.15) continue;
          let hid = false,
            sun = 0,
            top = 0;
          for (let j = 0; j < masses.length; j++) {
            const o = masses[j],
              qx = (X - o[0]) / o[3],
              qy = (Y - o[1]) / o[4],
              qz = (Z - o[2]) / o[3],
              c = qx * qx + qy * qy + qz * qz;
            if (j !== own && c < 0.5) {
              hid = true;
              break;
            }
            // how much of this mass lies between the spray and the sun, and the sky above it
            const through = (ux, uy, uz) => {
              const k = ux * ux + uy * uy + uz * uz,
                b = qx * ux + qy * uy + qz * uz,
                e = b * b - k * (c - 0.88);
              return e > 0 ? (Math.max(0, Math.sqrt(e) - b) - Math.max(0, -Math.sqrt(e) - b)) / k : 0;
            };
            sun += through(S.x / o[3], S.y / o[4], S.z / o[3]);
            top += through(0, 1 / o[4], 0);
          }
          if (hid) continue;
          const N = new THREE.Vector3(dx / m[3], dy / m[4], dz / m[3]).normalize(),
            tone = (0.3 + 0.7 * Math.exp((-top * 0.7) / deep)) * U(0.8, 1.2);
          A.foot.push(x, y, z, size * U(0.72, 1.18));
          A.ball.push(m[0], m[1], m[2], rnd());
          A.off.push(dx, dy, dz);
          A.skin.push(N.x, N.y + 0.12, N.z, Math.exp((-sun * 0.75) / deep));
          A.tint.push(tint[0] * tone * U(0.9, 1.12), tint[1] * tone, tint[2] * tone);
        }
      });
    };

  const GREEN = [[0.075, 0.12, 0.03], [0.06, 0.105, 0.03], [0.09, 0.125, 0.032], [0.066, 0.1, 0.026]],
    SLIM = [[0.1, 0.135, 0.04], [0.11, 0.14, 0.038]],
    FIR = SLIM;
  const W = { p: [], n: [], c: [], i: [] };
  /** A bent round stem along points, thinner towards its end. */
  const stem = (pts, r0, r1, seg, col) => {
    const first = W.p.length / 3,
      T = new THREE.Vector3(),
      a = new THREE.Vector3(),
      b = new THREE.Vector3();
    pts.forEach((p, i) => {
      T.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      a.set(0.31, 0.12, 0.94).cross(T).normalize();
      b.crossVectors(T, a);
      const r = mix(r0, r1, (i / (pts.length - 1)) ** 0.8) * (i === 0 ? 1.35 : 1);
      for (let k = 0; k < seg; k++) {
        const t = (k / seg) * TAU,
          n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
        W.p.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
        W.n.push(n.x, n.y, n.z);
        W.c.push(...col);
      }
      if (i) for (let k = 0; k < seg; k++) {
        const q = first + (i - 1) * seg + k,
          w = first + (i - 1) * seg + ((k + 1) % seg);
        W.i.push(q, w, q + seg, w, w + seg, q + seg);
      }
    });
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z),
    data = new Uint8Array(1024 * 1024 * 4),
    shade = new Float32Array(1024 * 1024).fill(1),
    under = new Float32Array(1024 * 1024).fill(1),
    px = MAP / 1024,
    grid = (x, z) => [Math.round((x - MID[0]) / px + 511.5), Math.round((z - MID[1]) / px + 511.5)],
    /** Every spot of the map between two corners. */
    each = (x0, x1, z0, z1, fn) => {
      const [i0, j0] = grid(x0, z0),
        [i1, j1] = grid(x1, z1);
      for (let j = Math.max(0, j0); j <= Math.min(1023, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(1023, i1); i++) fn(j * 1024 + i, MID[0] + (i - 511.5) * px, MID[1] + (j - 511.5) * px);
    };
  for (const t of trees) {
    t.y = G - 0.05;
    const M = crown(t.kind, t.near).map((m) => m.map((q) => q * t.h)),
      col = (t.kind === 2 ? FIR : t.kind === 1 ? SLIM : GREEN)[Math.floor(rnd() * (t.kind === 0 ? 4 : 2))],
      n = t.near ? 2600 : t.far ? 60 : 380;
    cloak(t.x, t.y, t.z, M, n, t.h * (t.near ? 0.074 : t.far ? 0.27 : 0.14) * (t.kind === 2 ? 0.8 : 1), col.map((c) => c * U(0.88, 1.12)));
    if (!t.far) {
      const bark = t.kind === 1 ? [0.3, 0.28, 0.25] : [0.095, 0.072, 0.052],
        o = V(t.x, t.y, t.z),
        at = (m, k) => V(m[0] * k, m[1] * k, m[2] * k),
        lean = V(U(-0.02, 0.02) * t.h, 0, U(-0.02, 0.02) * t.h),
        fork = V(lean.x * 2, t.h * (t.kind === 2 ? 0.9 : t.kind === 1 ? 0.6 : 0.33), lean.z * 2),
        r = t.h * (t.kind === 0 ? 0.027 : 0.014),
        s = t.near ? 11 : 6;
      stem([V(0, -0.3, 0), V(lean.x * 0.4, fork.y * 0.3, lean.z), V(lean.x * 1.6, fork.y * 0.65, lean.z * 1.7), fork.clone()].map((p) => p.add(o)), r, t.kind === 0 ? r * 0.72 : r * 0.3, s, bark);
      if (t.kind !== 2)
        for (const m of M.slice(0, t.near ? 14 : 5)) {
          const from = t.kind === 1 ? V(fork.x, Math.min(fork.y, m[1] - t.h * 0.12), fork.z) : fork.clone(),
            to = at(m, 1),
            mid = from.clone().lerp(to, 0.5);
          mid.y -= Math.hypot(to.x - from.x, to.z - from.z) * 0.18;
          stem([from, from.clone().lerp(mid, 0.6), mid.clone().lerp(to, 0.35), to].map((p) => p.add(o)), r * (t.kind === 0 ? 0.5 : 0.3), r * 0.1, t.near ? 6 : 4, bark);
        }
    }
    // its shadow on the ground, with flecks of sun in it
    for (const m of M) {
      const k = m[1] / S.y,
        cx = t.x + m[0] - S.x * k,
        cz = t.z + m[2] - S.z * k,
        rx = m[3] * 1.02,
        rz = Math.hypot(m[3], (m[4] * Math.hypot(S.x, S.z)) / S.y),
        dx = S.x / Math.hypot(S.x, S.z),
        dz = S.z / Math.hypot(S.x, S.z),
        i0 = Math.round((cx - MID[0]) / px + 512),
        j0 = Math.round((cz - MID[1]) / px + 512),
        R = Math.ceil(Math.max(rx, rz) / px);
      if (i0 + R < 0 || j0 + R < 0 || i0 - R > 1023 || j0 - R > 1023) continue;
      for (let j = Math.max(0, j0 - R); j <= Math.min(1023, j0 + R); j++)
        for (let i = Math.max(0, i0 - R); i <= Math.min(1023, i0 + R); i++) {
          const u = (i - i0) * px,
            v = (j - j0) * px,
            a = (u * dx + v * dz) / rz,
            b = (u * dz - v * dx) / rx,
            e = 1 - a * a - b * b;
          if (e > 0) shade[j * 1024 + i] *= Math.exp(-Math.sqrt(e) * 1.5);
        }
    }
  }

  if (full) {
    // clipped hedges around the lawns, and beds of taller plants by the paths
    const hedge = (x0, z0, x1, z1, h, tint) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.62)),
        L = [];
      for (let i = 0; i <= n; i++) L.push([((x1 - x0) * i) / n, h * 0.52, ((z1 - z0) * i) / n, 0.46, h * 0.52]);
      cloak(x0, G, z0, L, n * 46, 0.3, tint, true);
      each(Math.min(x0, x1) - 0.5, Math.max(x0, x1) + 0.5, Math.min(z0, z1) - 0.5, Math.max(z0, z1) + 0.5, (k) => (under[k] *= 0.45));
    };
    const box = [0.045, 0.085, 0.026];
    for (const [a, b] of [[-4.4, 6.9], [11.7, 23.4]]) hedge(a, 24.9, b, 24.9, 0.75, box);
    hedge(-4.4, 25.6, -4.4, 52, 0.75, box);
    hedge(23.4, 25.6, 23.4, 52, 0.75, box);
    for (const [x, z] of [[-4.7, -1.2], [-4.7, -3.4], [-4.7, -5.6], [25, -1.6], [25.8, -3.8], [25, -6]]) hedge(x, z, x + 0.4, z - 0.9, 1.1, pick(GREEN));
  }

  /** The shadow of a box on the ground, soft at its far edge. */
  const cast = (x0, x1, z0, z1, h, dark = 0) => {
    const kx = (S.x / S.y) * h,
      kz = (S.z / S.y) * h; // a spot is dark if the way from it to the sun, up to the height of the box, passes over the box
    each(x0 - kx - 1, x1 + 1, z0 - kz - 1, z1 + 1, (n, x, z) => {
      const a = Math.max((x0 - x) / kx, (z0 - z) / kz, 0),
        b = Math.min((x1 - x) / kx, (z1 - z) / kz, 1);
      if (b > a) shade[n] *= mix(1, dark, ease(0, 0.05 + a * 0.12, b - a));
    });
  };
  for (const [x0, x1, z0, z1, h] of houses) cast(x0, x1, z0, z1, h);
  cast(-0.4, 23.3, -11.7, 0, 8.5);

  // ---- the ground: asphalt, and the blocks on it, a kerb higher. The small map says what's in the shade of the
  // sun or of a wall, where there's earth, and how much light of lamps and shop windows falls there after dark
  for (const [x, z] of STREET_TREES) full && each(x - 0.6, x + 0.6, z - 0.6, z + 0.6, (n) => (data[n * 4] = 255));
  for (const [x0, x1, z0, z1] of [...houses, [-0.4, 23.3, -11.7, 0]]) each(x0 - 1.6, x1 + 1.6, z0 - 1.6, z1 + 1.6, (n, x, z) => (under[n] = Math.min(under[n], mix(0.55, 1, ease(0, 1.6, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)))))));
  const night = new Float32Array(1024 * 1024),
    shine = (x, z, high, power) => each(x - 13, x + 13, z - 13, z + 13, (n, a, b) => {
      const d = (a - x) ** 2 + (b - z) ** 2;
      night[n] += (power * ease(169, 60, d)) / (1 + d / high) ** 1.5;
    });
  if (full) {
    for (const [x] of POLES) shine(x, ROAD[0] + 1, 20, 0.85);
    for (const q of SHELTERS) shine(q.x, q.back + q.face * 0.8, 2.6, 0.9);
    for (const [x, z] of PATH_LAMPS) shine(x, z, 5, 0.8);
    // from the glass fronts of ground floors
    for (const [x0, x1, z0, z1] of [...houses, [-0.4, 23.3, -11.7, 0]])
      each(x0 - 7, x1 + 7, z0 - 7, z1 + 7, (n, x, z) => (night[n] += 0.5 * Math.exp(-Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) / 1.9) * (x > x0 && x < x1 && z > z0 && z < z1 ? 0 : 1)));
  }
  for (let k = 0; k < 1024 * 1024; k++) {
    data[k * 4 + 1] = Math.min(1, shade[k]) * 255;
    data[k * 4 + 2] = under[k] * 255;
    data[k * 4 + 3] = Math.min(1, Math.sqrt(night[k])) * 255;
  }
  const map = new THREE.DataTexture(data, 1024, 1024);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  share.cover.value = map;
  {
    const P = [],
      N = [],
      K = [],
      I = [],
      put = (p, n, k) => {
        const i = P.length / 3;
        p.forEach((q) => (P.push(...q), N.push(...n), K.push(...k)));
        I.push(i, i + 1, i + 2, i, i + 2, i + 3);
      },
      top = G - 0.012,
      low = G - 0.13;
    put([[-300, low, 300], [300, low, 300], [300, low, -300], [-300, low, -300]], [0, 1, 0], [0, 0, 0, 0]);
    for (const [x0, x1, z0, z1] of lots) {
      const k = [x0, x1, z0, z1];
      put([[x0, top, z1], [x1, top, z1], [x1, top, z0], [x0, top, z0]], [0, 1, 0], k);
      put([[x0, low, z1], [x1, low, z1], [x1, top, z1], [x0, top, z1]], [0, 0, 1], k);
      put([[x1, low, z0], [x0, low, z0], [x0, top, z0], [x1, top, z0]], [0, 0, -1], k);
      put([[x1, low, z1], [x1, low, z0], [x1, top, z0], [x1, top, z1]], [1, 0, 0], k);
      put([[x0, low, z0], [x0, low, z1], [x0, top, z1], [x0, top, z0]], [-1, 0, 0], k);
    }
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    b.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    b.setAttribute('lot', new THREE.Float32BufferAttribute(K, 4));
    b.setIndex(I);
    add(
      b,
      make({
        uniforms: { wet: { value: 0 } },
        vertexShader: 'attribute vec4 lot; varying vec4 k; varying vec3 w,n; void main(){ k=lot; w=position; n=normal; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
        fragmentShader: `varying vec4 k; varying vec3 w,n; uniform float wet,time; ${NOISE} ${AIR}
        float bar(float x, float a, float b, float s){ return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x)); }
        void main(){ vec2 p=w.xz, m=(p-vec2(${MID[0]}.,${MID[1]}.))/${MAP}.; float px=length(fwidth(p)), near=1.-smoothstep(.006,.03,px), out1=smoothstep(.45,.49,max(abs(m.x),abs(m.y))); vec3 t=mix(texture2D(cover,m+.5).rgb,vec3(0.,.75,1.),out1), c;
          float big=n1(p*.23)*.6+n1(p*1.1)*.4, grain=h1(floor(p*140.)), s=px*.6, wat=0.;
          if(k.x==k.y){ // the road: worn asphalt, patches, and paint that has lost some of itself
            c=vec3(.075,.076,.079)*(.78+.4*big)*mix(1.,.55+.9*grain,near); float patch1=step(.8,h1(floor(p*vec2(.11,.3)+.37))); c*=1.-.22*patch1;
            float lane=abs(abs(p.y-${f1((ROAD[0] + ROAD[1] - 2.3) / 2)})-1.55); c*=1.+.16*smoothstep(.9,.2,abs(lane-.75));
            float street=bar(p.y,${f1(ROAD[0])},${f1(ROAD[1])},s), cross1=max(bar(p.x,${f1(CROSS[0][0])},${f1(CROSS[0][1])},s),bar(p.x,${f1(CROSS[1][0])},${f1(CROSS[1][1])},s)), free=street*(1.-cross1);
            float paint=bar(p.y,${f1((ROAD[0] + ROAD[1] - 2.3) / 2 - 0.06)},${f1((ROAD[0] + ROAD[1] - 2.3) / 2 + 0.06)},s)*bar(fract(p.x/6.),.0,.5,s/6.);
            float lane2=bar(p.y,${f1(ROAD[1] - 2.2)},${f1(ROAD[1] - 0.25)},s)*street*(1.-cross1); c=mix(c,vec3(.115,.06,.048)*(.8+.35*big)*mix(1.,.7+.6*grain,near),lane2*.8);
            float bays=bar(p.y,${f1(ROAD[1] - 2.34)},${f1(ROAD[1] - 2.24)},s); paint=max(paint,bays);
            float z=bar(p.x,${f1(ZEBRA[0] - 0.5)},${f1(ZEBRA[1] + 0.5)},s); paint=mix(paint,bar(fract((p.y-${f1(ROAD[0])})/1.)*1.,.25,.75,s)*bar(p.x,${f1(ZEBRA[0])},${f1(ZEBRA[1])},s),z);
            c=mix(c,vec3(.55,.54,.5),paint*free*(.55+.45*smoothstep(.25,.5,n1(p*6.)*.6+n1(p*23.)*.4)));
            // where to wait for a red light
            float lines=${[...CROSS, ZEBRA].map(([a, b]) => `bar(p.x,${f1(a - 1.35)},${f1(a - 0.95)},s)*bar(p.y,${f1((ROAD[0] + ROAD[1] - 2.3) / 2 + 0.1)},${f1(ROAD[1] - 2.4)},s)+bar(p.x,${f1(b + 0.95)},${f1(b + 1.35)},s)*bar(p.y,${f1(ROAD[0] + 0.15)},${f1((ROAD[0] + ROAD[1] - 2.3) / 2 - 0.1)},s)`).join('+')};
            lines+=${CROSS.map(([a, b]) => `bar(p.y,${f1(ROAD[0] - 1.4)},${f1(ROAD[0] - 1)},s)*bar(p.x,${f1(a + 0.15)},${f1((a + b) / 2)},s)+bar(p.y,${f1(ROAD[1] + 1)},${f1(ROAD[1] + 1.4)},s)*bar(p.x,${f1((a + b) / 2)},${f1(b - 0.15)},s)`).join('+')};
            c=mix(c,vec3(.55,.54,.5),min(1.,lines)*.85);
            c*=mix(.62,1.,smoothstep(0.,.5,min(abs(p.y-${f1(ROAD[0])}),abs(p.y-${f1(ROAD[1])})))); }
          else { vec2 lo=p-k.xz, hi=k.yw-p; float edge=min(min(lo.x,lo.y),min(hi.x,hi.y));
            // slabs in a running bond, a kerb of granite at the edge, and grass in the yard behind the houses
            vec2 q=p/vec2(.9,.6); q.x+=.5*mod(floor(q.y),2.); vec2 i=floor(q), f=fract(q); float j=min(min(f.x,1.-f.x)*.9,min(f.y,1.-f.y)*.6);
            c=vec3(.33,.32,.30)*(.8+.3*big)*(1.+(h1(i)-.5)*.22)*mix(1.,.8+.4*grain,near); c*=mix(.86,mix(.45,1.,smoothstep(.003,.012+s,j)),1.-smoothstep(.01,.05,px));
            c*=1.-.13*smoothstep(.62,.85,n1(p*3.1))*smoothstep(.5,.9,n1(p*.7+5.)); // old stains
            float stone=1.-smoothstep(.16-s,.16+s,edge); c=mix(c,vec3(.4,.39,.375)*(.8+.4*grain*near)*mix(1.,.5,bar(fract((p.x+p.y)/1.),0.,.012,s)),stone);
            float yard=0.; if(k.x<0.&&k.y>0.){ if(k.w<12.&&k.z>-60.) yard=smoothstep(-15.6,-15.9,p.y)*smoothstep(-36.5,-36.,p.y)*smoothstep(3.5,3.8,min(lo.x,hi.x));
              else if(k.z<20.&&k.z>12.){ float way=max(1.-smoothstep(1.55-s,1.55+s,abs(p.x-9.3)),1.-smoothstep(1.3-s,1.3+s,abs(p.y-38.2-(p.x-9.3)*.18))); yard=bar(p.x,-4.8,23.8,s)*bar(p.y,24.4,53.,s)*(1.-way); } }
            float mown=sin((p.x*.94+p.y*.34)*3.3); vec3 green=mix(vec3(.05,.085,.022),vec3(.095,.12,.036),big)*(.7+.6*mix(.5,n1(p*vec2(31.,17.)),1.-smoothstep(.02,.08,px)))*(1.+.09*clamp(mown*3.,-1.,1.))*(.85+.3*n1(p*5.)); c=mix(c,green,yard);
            wat=k.y>0.&&k.x<0.?bar(p.x,${f1(POOL[0])},${f1(POOL[1])},s)*bar(p.y,${f1(POOL[2])},${f1(POOL[3])},s):0.;
            c=mix(c,vec3(.055,.04,.028)*(.6+.8*n1(p*30.)),step(.5,t.x)*(1.-out1)); if(n.y<.5) c=vec3(.34,.33,.315)*(.75+.3*big); }
          float l=t.y*max(dot(n,S),0.)*1.15; c*=1.-.35*wet; vec3 o=(lit(c,l)*mix(.35,1.,t.z)); o*=t.z;
          vec3 e=normalize(w-cameraPosition); float fr=.03+.97*pow(1.-max(-e.y,0.),5.); o+=hazeC*fr*(.12+wet*.6)*t.z*n.y*(.4+.6*t.y);
          if(wat>.01){ // a still pool: the sky in it, and lamps after dark
            vec2 rip=vec2(n1(p*3.+time*.35)-.5,n1(p*3.4-time*.3+9.)-.5)*.05; vec3 R=reflect(e,normalize(vec3(rip.x,1.,rip.y))); float F1=.04+.96*pow(1.-max(-e.y,0.),4.);
            vec3 sky=mix(hazeC*.8,ambC*vec3(.45,.62,.92),smoothstep(.05,.6,R.y)); sky=mix(ambC*.12+lampK*vec3(.10,.07,.04)*step(.6,n1(vec2(R.x*30.,R.y*60.))),sky,smoothstep(.14,.3,R.y)); o=mix(o,vec3(.012,.025,.026)*ambC+sky*F1,wat); c*=1.-wat; }
          gl_FragColor=vec4(air(o+c*lampsAt(w)*(n.y*.5+.5)*mix(.4,1.,t.z)*2.2,w),1.); }`,
      }),
    ).name = 'ground';
  }
  // ---- street lamps: a slim pole with an arm over the road
  if (full)
    for (const [x, z] of PATH_LAMPS) {
      stem([V(x, G, z), V(x, G + 1.8, z), V(x, G + 3.5, z)], 0.045, 0.04, 8, [0.045, 0.05, 0.052]);
      stem([V(x, G + 3.5, z), V(x, G + 3.53, z), V(x, G + 3.56, z)], 0.24, 0.22, 14, [0.045, 0.05, 0.052]);
    }
  // ---- wood
  {
    const b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(W.p, 3));
    b.setAttribute('normal', new THREE.Float32BufferAttribute(W.n, 3));
    b.setAttribute('color', new THREE.Float32BufferAttribute(W.c, 3));
    b.setIndex(W.i);
    const o = new THREE.Mesh(
      b,
      make({
        vertexColors: true,
        vertexShader: 'varying vec3 w,n,c; void main(){ w=position; n=normal; c=color; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }',
        fragmentShader: `varying vec3 w,n,c; ${NOISE} ${AIR}
        void main(){ vec3 N=normalize(n); float a=atan(N.x,N.z), k=n1(vec2(a*7.,w.y*1.3))*.6+n1(vec2(a*17.,w.y*5.))*.4; vec3 b=c.b>c.r?c:c*(.55+.95*k);
          if(c.r>.2&&c.r>c.b) b=mix(b,vec3(.045),smoothstep(.62,.72,n1(vec2(a*2.,w.y*7.)))); // birch
          float l=max(dot(N,S),0.)*1.3; gl_FragColor=vec4(air(lit(b,l)*(.75+.25*N.y)+b*lampsAt(w),w),1.); }`,
      }),
    );
    o.frustumCulled = false;
    g.add(o);
  }
  // ---- leaves
  const count = A.foot.length / 4,
    order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const card = new THREE.InstancedBufferGeometry();
  card.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  card.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, n] of [['foot', 4], ['ball', 4], ['off', 3], ['skin', 4], ['tint', 3]]) {
    const to = new Float32Array(count * n);
    order.forEach((s, d) => {
      for (let i = 0; i < n; i++) to[d * n + i] = A[k][s * n + i];
    });
    card.setAttribute(k, new THREE.InstancedBufferAttribute(to, n));
  }
  card.instanceCount = count;
  const fuller = { value: 1 },
    leaves = new THREE.Mesh(
      card,
      make({
        side: THREE.DoubleSide,
        uniforms: { spray: { value: sprays() }, fuller },
        vertexShader: `attribute vec4 foot,ball,skin; attribute vec3 off,tint; uniform float time,fuller; uniform vec3 S; varying vec2 u; varying vec3 w,c; varying vec3 l;
        ${NOISE} ${WIND}
        void main(){ float s=ball.w; vec3 q=ball.xyz+off, p=foot.xyz+q; float gu=gust(foot.xz), h=q.y;
          vec2 toss=vec2(sin(time*2.1+s*41.),cos(time*1.7+s*67.));
          p.xz+=vec2(.86,.34)*(.05+gu*.55)*h*h*.0032+toss*(.01+.03*gu); p.y+=toss.x*.012;
          vec3 look=normalize(cameraPosition-p), n=normalize(skin.xyz), f=normalize(n*.55+(vec3(fract(s*13.7),fract(s*29.3),fract(s*53.9))-.5)*1.3+look), side=normalize(cross(vec3(.03,1.,.02),f)), up=cross(f,side);
          float t=s*91.+toss.y*(.04+.12*gu), a=cos(t), b=sin(t); vec3 o=(side*a+up*b)*position.x+(up*a-side*b)*position.y;
          float size=foot.w*fuller*smoothstep(.5,1.8,distance(cameraPosition,p));
          l=vec3(smoothstep(-.2,.95,dot(normalize(n+o*.6),S))*skin.w,1.-abs(dot(n,look)),1.-smoothstep(16.,70.,distance(cameraPosition,p)));
          u=(vec2(floor(fract(s*17.3)*2.),floor(fract(s*31.7)*2.))+position.xy*.5+.5)*.5; c=tint*(.72+.28*n.y); p+=o*size*.62; w=p;
          gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
        fragmentShader: `varying vec2 u; varying vec3 w,c,l; uniform sampler2D spray; ${NOISE} ${AIR}
        void main(){ vec4 t=texture2D(spray,u); if(t.g<mix(.3,.5,l.z)) discard; float tone=t.r/t.g-.5, m=clamp(l.x*(1.+tone*2.2*l.z)+tone*.15*l.z,0.,1.4);
          vec3 k=c*(1.+tone*1.5*l.z);
          // sun through thin leaves at the rim, warmer and lighter than what they reflect
          float thr=pow(max(dot(normalize(w-cameraPosition),S),0.),3.)*(.15+.85*l.y*l.y);
          vec3 o=lit(k,m)+sunC*k*vec3(1.5,1.6,.5)*thr*.8*(.3+l.x)+k*lampsAt(w)*1.5; gl_FragColor=vec4(air(o,w),1.); }`,
      }),
    );
  leaves.frustumCulled = false;
  g.add(leaves);

  // what shines after dark, under the arm
  {
    // four numbers each: where, and how large. Red ones have a size below 0
    const P = full ? [...POLES.map(([x]) => [x, G + 5.86, ROAD[0] + 0.75, 0.3]), ...PATH_LAMPS.map(([x, z]) => [x, G + 3.46, z, 0.36]), ...beacons.map(([x, y, z]) => [x, y + 0.2, z, -0.9])] : [],
      b = new THREE.BufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute(P.flatMap((q) => q.slice(0, 3)), 3));
    b.setAttribute('wide', new THREE.Float32BufferAttribute(P.map((q) => q[3]), 1));
    const o = new THREE.Points(
      b,
      make({
        uniforms: { tall: { value: 800 } },
        vertexShader: 'attribute float wide; uniform float tall,lampK; varying vec3 w; varying float k; void main(){ w=position; k=wide; vec4 v=viewMatrix*vec4(w,1.); gl_Position=lampK<.02?vec4(2.,2.,2.,1.):projectionMatrix*v; gl_PointSize=clamp(abs(wide)*projectionMatrix[1][1]*tall*.5/-v.z,1.5,90.); }',
        fragmentShader: `varying vec3 w; varying float k; ${AIR} void main(){ vec2 q=(gl_PointCoord-.5)*vec2(1.,k<0.?1.:2.6); if(dot(q,q)>.24) discard; gl_FragColor=vec4(air((k<0.?vec3(2.6,.12,.08):vec3(3.2,2.4,1.5))*lampK,w),1.); }`,
      }),
    );
    o.frustumCulled = false;
    g.add(o);
    g.userData.heads = o;
  }
  const parts = pieces(g, leaves, card, count),
    street = traffic(g, make, AIR, share),
    planes = Array.from({ length: 11 }, () => new THREE.Plane()),
    frustum = new THREE.Frustum(),
    m = new THREE.Matrix4();
  const dispose = () => {
    g.removeFromParent();
    g.traverse((o) => {
      o.geometry?.dispose();
      for (const u of Object.values(o.material?.uniforms || {})) if (u.value?.isTexture) u.value.dispose();
      o.material?.dispose();
    });
  };
  return {
    group: g,
    full,
    dispose,
    share,
    street,
    fine: [],
    /** Before each picture. level: 1 to 3, how many leaves are drawn. */
    update(camera, time, level, tall, wet) {
      share.time.value = time;
      share.busy.value = crowd();
      street.update(time);
      for (const o of parts) if (o.userData.many) o.geometry.instanceCount = Math.round(o.userData.many * [0.45, 0.45, 0.7, 1][level]);
      fuller.value = [1.4, 1.4, 1.16, 1][level];
      g.userData.heads.material.uniforms.tall.value = tall;
      g.children.find((o) => o.name === 'ground').material.uniforms.wet.value = wet;
    },
    /**
     * Leaves out what this camera can't see. hole: from inside, the opening it looks through, as [x0, x1, y0, y1] in the front
     * of the building (z = 0). Then only what can be seen through it is drawn, and nothing beside or behind the office.
     * Without a camera everything is drawn.
     */
    cull(camera, hole) {
      const up = share.uUp.value;
      if (hole) hole = [hole[0], hole[1], hole[2] + up, hole[3] + up];
      share.hole.value.set(...(hole || [0, 0, 0, 0]));
      if (!camera) return parts.forEach((o) => (o.visible = true));
      const e = camera.position.clone().setY(camera.position.y + up);
      frustum.setFromProjectionMatrix(m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(new THREE.Matrix4().makeTranslation(0, -up, 0)));
      let n = 0;
      for (const p of frustum.planes) planes[n++].copy(p);
      if (hole) {
        const [x0, x1, y0, y1] = hole,
          C = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => new THREE.Vector3(x, y, 0)),
          mid = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, 0);
        for (let i = 0; i < 4; i++) {
          const p = planes[n++].setFromCoplanarPoints(e, C[i], C[(i + 1) % 4]);
          if (p.distanceToPoint(mid) < 0) p.negate();
        }
        planes[n++].set(new THREE.Vector3(0, 0, 1), 0);
      }
      for (const o of parts) {
        const b = o.userData.box;
        o.visible = true;
        for (let i = 0; i < n && o.visible; i++) {
          const { normal: q, constant: k } = planes[i];
          o.visible = q.x * (q.x > 0 ? b.max.x : b.min.x) + q.y * (q.y > 0 ? b.max.y : b.min.y) + q.z * (q.z > 0 ? b.max.z : b.min.z) + k > 0;
        }
        // near ones first: what they hide isn't worked out
        if (o.visible) o.renderOrder = 1 + Math.min(0.9, b.distanceToPoint(e) / 400);
      }
    },
    /** v: 1 by day, 0 after dark. sun: the sun's strength, 0 to 1. */
    light(v, cloud, sun, sky = { fog: 0, rain: 0, snow: 0, white: false }) {
      share.thick.value = 1 / (1 / 420 + sky.fog / 30 + sky.snow / 110 + sky.rain / 260);
      share.white.value = sky.white ? 1 : 0;
      const d = Math.pow(v, 1.7),
        c = 1 - cloud * 0.25;
      share.ambC.value.set(mix(0.06, 1.05 * c, d), mix(0.072, 1.08 * c, d), mix(0.115, 1.14 * c, d));
      share.sunC.value.set(2.9 * sun, 2.45 * sun, 1.75 * sun).multiplyScalar(0.4 + 0.6 * v);
      share.hazeC.value.set(mix(0.17, mix(0.95, 0.95, cloud), d), mix(0.17, mix(1.2, 1.02, cloud), d), mix(0.25, mix(1.42, 1.1, cloud), d));
      share.lampK.value = 1 - ease(0.2, 0.44, v); // the lamps go on a quarter of an hour before the sun sets
      share.rainK.value = sky.rain;
    },
  };
}
/**
 * Cuts the city into pieces of 45 metres, so that each can be left out. The pieces of a mesh share its corners, and only the list of
 * triangles is their own. Leaves are copied, because each piece needs its own list of them.
 */
function pieces(g, leaves, card, count) {
  const SIZE = 45,
    parts = [],
    key = (x, z) => `${Math.floor(x / SIZE)} ${Math.floor(z / SIZE)}`,
    v = new THREE.Vector3(),
    sort = (map, k, make) => map.get(k) || (map.set(k, make()), map.get(k));
  for (const o of [...g.children]) {
    // the room is drawn before the city, so what walls and desks hide costs next to nothing
    o.renderOrder = 1.95;
    if (o === leaves || !o.isMesh || o.name === 'ground' || !o.geometry.index) continue;
    const { index, attributes } = o.geometry,
      p = attributes.position,
      map = new Map();
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)],
        c = sort(map, key((p.getX(t[0]) + p.getX(t[1]) + p.getX(t[2])) / 3, (p.getZ(t[0]) + p.getZ(t[1]) + p.getZ(t[2])) / 3), () => ({ I: [], box: new THREE.Box3() }));
      c.I.push(...t);
      for (const q of t) c.box.expandByPoint(v.fromBufferAttribute(p, q));
    }
    for (const { I, box } of map.values()) {
      const b = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(attributes)) b.setAttribute(k, a);
      b.setIndex(I);
      const q = new THREE.Mesh(b, o.material);
      q.userData.box = box.expandByScalar(0.6);
      parts.push(q);
    }
    o.removeFromParent();
  }
  const { foot, ball, off } = card.attributes,
    map = new Map();
  for (let i = 0; i < count; i++) {
    const c = sort(map, key(foot.getX(i), foot.getZ(i)), () => ({ I: [], box: new THREE.Box3(), r: 0 }));
    c.I.push(i);
    c.box.expandByPoint(v.set(foot.getX(i) + ball.getX(i) + off.getX(i), foot.getY(i) + ball.getY(i) + off.getY(i), foot.getZ(i) + ball.getZ(i) + off.getZ(i)));
    c.r = Math.max(c.r, foot.getW(i));
  }
  for (const { I, box, r } of map.values()) {
    const b = new THREE.InstancedBufferGeometry();
    b.setAttribute('position', card.attributes.position);
    b.setIndex(card.index);
    for (const [k, a] of Object.entries(card.attributes)) {
      if (k === 'position') continue;
      const n = a.itemSize,
        to = new Float32Array(I.length * n);
      I.forEach((s, d) => to.set(a.array.subarray(s * n, s * n + n), d * n));
      b.setAttribute(k, new THREE.InstancedBufferAttribute(to, n));
    }
    b.instanceCount = I.length;
    const q = new THREE.Mesh(b, leaves.material);
    q.userData = { box: box.expandByScalar(r * 1.5 + 1), many: I.length };
    parts.push(q);
  }
  leaves.removeFromParent();
  for (const q of parts) {
    q.frustumCulled = false;
    g.add(q);
  }
  return parts;
}
/** Four sprays of small leaves. Red: the leaf's tone, times green: where there is a leaf. */
function sprays() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, 1024, 1024);
  for (let k = 0; k < 4; k++) {
    const mx = 256 + (k % 2) * 512,
      my = 256 + (k >> 1) * 512,
      leaf = (r, a, turn, len) => {
        x.save();
        x.translate(mx + Math.cos(a) * r, my + Math.sin(a) * r);
        x.rotate(turn);
        const t = U(0.18, 0.76),
          w = len * U(0.24, 0.32);
        for (const s of [-1, 1]) {
          // the two halves of a leaf catch the light differently
          x.fillStyle = `rgb(${Math.round(255 * Math.min(1, t + s * 0.09))},255,0)`;
          x.beginPath();
          x.moveTo(0, 0);
          x.quadraticCurveTo(len * 0.35, s * w * 1.9, len, 0);
          x.closePath();
          x.fill();
        }
        x.restore();
      };
    const rim = (a) => 1 + 0.2 * Math.sin(a * 3 + k * 1.7) + 0.13 * Math.sin(a * 7 + k);
    for (let i = 0; i < 34; i++) {
      // twigs with leaves on both sides
      const a = (i / 34) * TAU + U(-0.1, 0.1),
        r = U(125, 185) * rim(a),
        lean = a + U(-0.5, 0.5);
      for (let q = 0; q < 7; q++) leaf(r + q * 6 - 26, a + (q % 2 ? 1 : -1) * U(0.01, 0.05), lean + (q % 2 ? 1 : -1) * U(0.4, 1.1), U(22, 36));
    }
    for (let i = 0; i < 420; i++) {
      const a = i * 2.39996,
        r = Math.sqrt(i / 420) * 175 * rim(a);
      if (Math.sin(r * 0.05 + a * 4 + k) + Math.sin(a * 9 - r * 0.03) > 1.05) continue;
      leaf(r, a, k * 1.6 + U(-1.7, 1.7), U(24, 40));
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}
