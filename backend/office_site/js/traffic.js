// Noxdock: what moves in the street: cars, vans, a bus, cyclists, and people on the pavement across the road. Made here from numbers, like
// the rest of the city. Written for Noxdock, not part of the original office.
//  - a body is one skin stretched over cross sections. Windows, doors, lamps and wheels are worked out in the shader
//  - all vehicles of one kind are one drawing (instances), and so are all limbs and tubes of people and bicycles
//  - every driver keeps a distance to who is in front, and stops for a red light. They drive on the right
import * as THREE from 'three';
import { GROUND as G, ROAD, CROSS, ZEBRA, SHELTERS } from './street.js';
import { crowd } from './hours.js';
import { prints, shelters, cut, PLATE, PLATES, SIGN } from './stops.js';

const LOW = G - 0.13,
  MIDDLE = (ROAD[0] + ROAD[1] - 2.3) / 2,
  clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
  f2 = (x) => x.toFixed(3);
let seed = 77;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647),
  U = (a, b) => a + (b - a) * rnd(),
  pick = (L) => L[Math.floor(rnd() * L.length)];
/** Length, width, height of the window line, the roof line from back to front, and where the glass begins and ends: back window, roof, windscreen. */
const KINDS = {
  hatch: { L: 4.15, W: 1.78, belt: 0.95, low: 0.2, r: 0.32, axles: [-1.28, 1.3], roof: [[-2.075, 0.6], [-2.05, 0.93], [-1.95, 1.0], [-1.5, 1.4], [-0.8, 1.47], [0.05, 1.47], [0.5, 1.4], [1.25, 0.99], [1.85, 0.84], [2.05, 0.7], [2.075, 0.55]], glass: [-1.97, -1.48, 0.5, 1.27], posts: [-0.32], doors: [-1.05, -0.3, 0.85] },
  estate: { L: 4.7, W: 1.84, belt: 0.95, low: 0.19, r: 0.33, axles: [-1.4, 1.45], roof: [[-2.35, 0.55], [-2.33, 0.9], [-2.24, 0.99], [-1.9, 1.37], [-1.1, 1.46], [0.0, 1.46], [0.55, 1.38], [1.32, 0.98], [2.1, 0.82], [2.33, 0.68], [2.35, 0.52]], glass: [-2.25, -1.88, 0.55, 1.34], posts: [-0.35, -1.3], doors: [-1.2, -0.33, 0.9] },
  suv: { L: 4.55, W: 1.9, belt: 1.08, low: 0.27, r: 0.37, axles: [-1.34, 1.38], roof: [[-2.27, 0.65], [-2.25, 1.05], [-2.16, 1.14], [-1.8, 1.55], [-1.0, 1.66], [0.0, 1.66], [0.5, 1.58], [1.2, 1.12], [2.0, 0.98], [2.24, 0.84], [2.27, 0.6]], glass: [-2.17, -1.78, 0.5, 1.22], posts: [-0.38, -1.35], doors: [-1.15, -0.35, 0.85] },
  van: { L: 5.5, W: 2.0, belt: 1.2, low: 0.25, r: 0.35, axles: [-1.65, 1.75], roof: [[-2.75, 0.5], [-2.74, 2.15], [-2.66, 2.33], [0.9, 2.36], [1.35, 2.24], [2.05, 1.28], [2.6, 1.05], [2.73, 0.85], [2.75, 0.55]], glass: [-2.8, -2.78, 1.33, 2.07], posts: [], doors: [-0.45, 0.62, 1.55] },
  bus: { L: 11.8, W: 2.5, belt: 1.02, low: 0.28, r: 0.48, axles: [-2.9, 3.15], roof: [[-5.9, 0.5], [-5.89, 2.85], [-5.8, 3.05], [5.6, 3.05], [5.76, 2.88], [5.86, 1.1], [5.9, 0.5]], glass: [-5.9, -5.85, 5.72, 5.86], posts: [], doors: [-0.7, 0.7, 4.1, 5.25] },
};
const PAINT = [[0.55, 0.56, 0.57], [0.62, 0.62, 0.6], [0.045, 0.048, 0.052], [0.02, 0.021, 0.024], [0.17, 0.18, 0.19], [0.28, 0.29, 0.3], [0.03, 0.065, 0.14], [0.28, 0.025, 0.022], [0.05, 0.1, 0.085], [0.36, 0.33, 0.27]];

function body(K) {
  // round off the roof line, then cross sections at every point of it
  let R = K.roof;
  for (let n = 0; n < 2; n++) {
    const Q = [R[0]];
    for (let i = 0; i < R.length - 1; i++) {
      const [a, b] = [R[i], R[i + 1]];
      Q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    Q.push(R[R.length - 1]);
    R = Q;
  }
  const S = [];
  R.forEach((a, i) => {
    S.push(a);
    const b = R[i + 1];
    if (!b) return;
    const n = Math.floor((b[0] - a[0]) / 0.45);
    for (let k = 1; k <= n; k++) S.push([a[0] + ((b[0] - a[0]) * k) / (n + 1), a[1] + ((b[1] - a[1]) * k) / (n + 1)]);
  });
  const P = [],
    I = [],
    PART = [],
    top = Math.max(...K.roof.map((q) => q[1])),
    boxy = K.L > 5,
    ring = (x, h) => {
      const e = Math.max(0, (Math.abs(x) - (K.L / 2 - 0.7)) / 0.7),
        w = (K.W / 2) * (1 - (boxy ? 0.06 : 0.17) * e ** 2.6),
        sh = Math.min(K.belt, h - 0.045),
        t = Math.max(0, h - sh),
        k = clamp((t - 0.045) / 0.3, 0, 1),
        lean = (top - K.belt) * (boxy ? 0.055 : 0.27),
        r = w * 0.965 - lean * clamp((t - 0.045) / (top - K.belt), 0, 1),
        half = [[0, K.low], [w * 0.9, K.low], [w * 0.985, K.low + 0.1], [w, K.low + (sh - K.low) * 0.55], [w * 0.992, sh - 0.05], [w * 0.965, sh], [(w * 0.965 + r) / 2, sh + t * 0.5 * (0.3 + 0.7 * k)], [r, h - 0.02 - 0.1 * k], [r - 0.035 - 0.03 * k, h - 0.012 - 0.03 * k], [r - 0.12 - 0.08 * k, h - 0.004], [r * 0.45, h + 0.012], [0, h + 0.016]];
      return [...half.map(([z, y]) => [x, y, z]), ...half.slice(1, -1).reverse().map(([z, y]) => [x, y, -z])];
    },
    n = 22;
  S.forEach(([x, h]) => ring(x, h).forEach((q) => (P.push(...q), PART.push(0, 0, 0))));
  for (let i = 0; i < S.length - 1; i++)
    for (let j = 0; j < n; j++) {
      const a = i * n + j,
        b = i * n + ((j + 1) % n);
      I.push(a, a + n, b + n, a, b + n, b);
    }
  // the two ends, with corners of their own so that they stay flat
  for (const end of [0, S.length - 1]) {
    const k = P.length / 3,
      [x, h] = S[end];
    ring(x, h).forEach((q) => (P.push(...q), PART.push(0, 0, 0)));
    P.push(x, (K.low + h) / 2, 0);
    PART.push(0, 0, 0);
    for (let j = 0; j < n; j++) end ? I.push(k + n, k + j, k + ((j + 1) % n)) : I.push(k + n, k + ((j + 1) % n), k + j);
  }
  // wheels: part 1, and the middle of the wheel
  for (const ax of K.axles)
    for (const s of [1, -1]) {
      const M = 20,
        out = s * (K.W / 2 + 0.005),
        face = P.length / 3;
      for (let j = 0; j < M; j++) {
        const a = (j / M) * Math.PI * 2;
        P.push(ax + Math.cos(a) * K.r, K.r + Math.sin(a) * K.r, out);
        PART.push(1, ax, s);
      }
      P.push(ax, K.r, out + s * 0.004);
      PART.push(1, ax, s);
      const tread = P.length / 3;
      for (const z of [out, out - s * 0.2])
        for (let j = 0; j < M; j++) {
          const a = (j / M) * Math.PI * 2;
          P.push(ax + Math.cos(a) * K.r, K.r + Math.sin(a) * K.r, z);
          PART.push(2, ax, s);
        }
      for (let j = 0; j < M; j++) {
        const q = (j + 1) % M;
        I.push(face + M, face + j, face + q);
        I.push(tread + j, tread + q, tread + M + q, tread + j, tread + M + q, tread + M + j);
      }
    }
  // mirrors
  if (K.L < 11)
    for (const s of [1, -1]) {
      const b = new THREE.BoxGeometry(0.1, 0.13, 0.2).toNonIndexed(),
        k = P.length / 3;
      for (let i = 0; i < b.attributes.position.count; i++) {
        P.push(b.attributes.position.getX(i) + K.glass[3] - 0.32, b.attributes.position.getY(i) + K.belt + 0.07, b.attributes.position.getZ(i) + s * (K.W / 2 + 0.07));
        PART.push(3, 0, s);
        I.push(k + i);
      }
    }
  const b = new THREE.InstancedBufferGeometry();
  b.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  b.setAttribute('part', new THREE.Float32BufferAttribute(PART, 3));
  b.setIndex(I);
  b.computeVertexNormals();
  return b;
}
const MIRROR = `vec3 mirrored(vec3 r){ vec3 s=mix(hazeC*.9,ambC*vec3(.5,.62,.85),smoothstep(.0,.6,r.y)); return mix(ambC*.1,s,smoothstep(.02,.24,r.y+.1*sin(r.x*9.)*sin(r.z*7.))); }
  float sunny(vec3 w){ vec2 m=(w.xz-vec2(8.,6.))/160.; return max(abs(m.x),abs(m.y))<.49?texture2D(cover,m+.5).g:.7; }`;
const list = (L) => L.map(f2).join(',');
function shader(K, name) {
  const [a, b, c, d] = K.glass,
    top = Math.max(...K.roof.map((q) => q[1])),
    bus = name === 'bus',
    van = name === 'van',
    sum = (L, f) => L.map(f).join('+') || '0.';
  return {
    vertexShader: `attribute vec3 part; attribute vec4 at,st; attribute vec3 tint; varying vec3 w,n,o,on,pt,c; varying vec4 s;
      void main(){ o=position; on=normal; pt=part; s=st; c=tint; mat3 m=mat3(at.z,0.,at.w, 0.,1.,0., -at.w,0.,at.z); w=m*position+vec3(at.x,${f2(LOW)},at.y); n=m*normal; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: `varying vec3 w,n,o,on,pt,c; varying vec4 s; uniform sampler2D words; uniform float time,rainK; AIR ${MIRROR}
      float seg(vec2 p, vec2 b, float e){ float h=clamp(dot(p,b)/dot(b,b),0.,1.); return 1.-smoothstep(.007,.016+e,length(p-b*h)); }
      float line(float x, float at, float px){ return 1.-smoothstep(.006,.012+px,abs(x-at)); }
      float sign1(float x){ return x<0.?-1.:1.; }
      float in2(float x, float a, float b, float e){ return smoothstep(a-e,a+e,x)*(1.-smoothstep(b-e,b+e,x)); }
      vec3 cabin(vec3 q, float id){ // in the bus: a lit ceiling, seats, and somebody in some of them
        float a=q.x/.86, i=floor(a), who=step(.45,fract(sin(i*12.9+id*3.7)*437.5)); vec2 h=vec2((fract(a)-.5)*.86,q.y-1.56); float p=max(1.-smoothstep(.1,.125,length(h)),(1.-smoothstep(.17,.2,abs(h.x)))*(1.-smoothstep(-.16,-.13,h.y)))*who;
        vec3 o1=vec3(1.,.87,.66)*(.28+.5*smoothstep(1.3,2.5,q.y)); o1=mix(o1,vec3(.03,.04,.07),step(q.y,1.36)*step(.12,fract(a+.5))); return mix(o1,vec3(.03,.024,.022),p); }
      void main(){ vec3 N=normalize(n), e=normalize(w-cameraPosition), q=o, k=c, glow=vec3(0.); float px=length(fwidth(o))*.7, gl=0., shine=1., az=abs(o.z)/${f2(K.W / 2)};
        if(dot(N,e)>0.) N=-N;
        vec3 M=abs(normalize(on));
        if(pt.x>2.5){ k=c*.9; }
        else if(pt.x>.5){ // tyre, rim, and spokes that turn
          vec2 v=o.xy-vec2(pt.y,${f2(K.r)}); float r=length(v)/${f2(K.r)}, an=atan(v.y,v.x)+s.x; shine=.15; k=vec3(.016);
          if(pt.x<1.5&&r<.7){ float sp=smoothstep(.25,.5,abs(fract(an*${bus || van ? '8.' : '5.'}/6.2832)-.5)*2.*(.55+.6*r)); k=mix(vec3(.02),vec3(.42,.43,.44),max(sp,max(step(.62,r),step(r,.2)))); shine=.5; } }
        else {
          float t=(q.y-${f2(K.belt)})/${f2(top - K.belt)}, side=step(.62,M.z), back=mix(${f2(a)},${f2(b)},t), front=mix(${f2(d)},${f2(c)},t);
          ${bus
            ? `float win=in2(q.y,1.12,2.52,px)*in2(q.x,-5.45,5.5,px)*side; win*=1.-${sum([-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.1], (x) => `line(q.x,${f2(x)},px+.03)`)};
               gl=max(clamp(win,0.,1.),step(.55,M.x)*in2(q.y,1.05,2.5,px)*step(az,.93)); float sign=step(.55,M.x)*step(0.,q.x)*in2(q.y,2.56,2.84,px)*step(az,.62); k=mix(k,vec3(.01),sign);
               float flank=side*in2(q.y,2.58,2.84,px)*in2(abs(q.x-2.2),-1.,.72,px); sign=max(sign,step(.55,M.x)*step(q.x,0.)*in2(q.y,2.6,2.86,px)*step(az,.58)); sign=max(sign,flank); k=mix(k,vec3(.006),sign);
               vec2 U=flank>.5?vec2(.5+(q.x-2.2)*sign1(q.z)/1.44,(q.y-2.58)/.26):q.x>0.?vec2(.5-q.z/1.55,(q.y-2.56)/.28):vec2(.5+q.z/1.45,(q.y-2.6)/.26);
               glow+=texture2D(words,${cut(SIGN, 's.z')}).rgb*sign*(.9+.9*lampK);
               if(q.y<1.02) k=mix(k,vec3(.5,.34,.02),in2(q.y,.78,.9,px)*side); 
               float door=side*step(0.,q.z)*in2(q.y,.36,2.5,px)*max(in2(q.x,-.66,.66,px),in2(q.x,4.14,5.2,px)); gl=max(gl,door*in2(q.y,.5,2.42,px)*(1.-line(q.x,0.,px+.02))*(1.-line(q.x,4.67,px+.02))); float ajar=door*s.w*(1.-step(.55,abs(fract(q.x/.65+.05)-.5)*0.)); gl*=1.-ajar; k=mix(k,vec3(.25,.22,.17)*(.3+.7*lampK),ajar); glow+=ajar*vec3(1.,.86,.62)*(.05+.35*lampK)*smoothstep(.3,2.4,q.y);`
            : `float win=side*in2(t,.05,.86,px)*in2(q.x,${van ? f2(0.68) : 'back+.13'},front-.12,px); win*=1.-clamp(${sum(K.posts, (x) => `line(q.x,${f2(x)},px+.045)`)},0.,1.);
               float shield=(1.-side)*step(.12,M.x)*in2(t,.03,.95,px)*step(az,${van ? '.9' : '.76'});
               gl=max(win,shield*max(step(${f2(c - 0.03)},q.x),${van ? '0.' : `step(q.x,${f2(b + 0.03)})`}));`}
          // seams of the doors, a dark sill, arches over the wheels
          float seam=side*in2(q.y,${f2(K.low + 0.12)},${f2(bus ? 2.55 : van ? 2.1 : K.belt)},px)*clamp(${sum(K.doors, (x) => `line(q.x,${f2(x)},px)`)},0.,1.); k*=1.-.75*seam*(1.-smoothstep(.01,.05,px)*.6);
          ${bus ? '' : `k=mix(k,vec3(.3),side*in2(q.y,${f2(K.belt - 0.17)},${f2(K.belt - 0.145)},px)*clamp(${sum(K.doors.slice(0, -1), (x) => `in2(q.x,${f2(x + 0.08)},${f2(x + 0.26)},px)`)},0.,1.));`}
          k=mix(k,vec3(.022),1.-smoothstep(${f2(K.low + 0.08)},${f2(K.low + 0.12)}+px,q.y)); shine*=smoothstep(${f2(K.low + 0.08)},${f2(K.low + 0.14)},q.y)*.8+.2;
          float arch=min(length(q.xy-vec2(${f2(K.axles[0])},${f2(K.r)})),length(q.xy-vec2(${f2(K.axles[1])},${f2(K.r)}))); arch=(1.-smoothstep(${f2(K.r + 0.055)},${f2(K.r + 0.065)}+px,arch))*step(.5,az); k=mix(k,vec3(.008),arch); shine*=1.-arch;
          // lamps: white in front, red behind, brighter on the brake. Then a grille and the number plates
          float f=step(${f2(K.L / 2 - (van || bus ? 0.35 : 0.42))},q.x), r=step(q.x,${f2(-K.L / 2 + 0.3)}), ly=${f2(van ? 0.86 : bus ? 0.72 : K.belt * 0.74)};
          float hl=f*in2(q.y,ly-.075,ly+.06,px)*in2(az,.56,1.1,px); k=mix(k,vec3(.5),hl); glow+=hl*vec3(1.,.95,.86)*(.35+5.*lampK+2.*step(thick,120.));
          float tl=r*in2(q.y,ly-.02,ly+${van || bus ? '.3' : '.13'},px)*in2(az,${van || bus ? '.86' : '.6'},1.1,px); k=mix(k,vec3(.25,.008,.006),tl); glow+=tl*vec3(1.,.03,.015)*(.06+1.1*lampK+1.7*s.y);
          float gr=f*step(.5,M.x)*in2(q.y,ly-.2,ly+.03,px)*step(az,.5); k=mix(k,vec3(.014),gr*.95);
          float pl=step(.5,M.x)*in2(q.y,.4,.53,px*.5)*step(abs(q.z),.295)*max(f,r);
          if(pl>.01){ vec2 U=vec2(.5-q.z*sign1(q.x)/.59,(q.y-.4)/.13); vec3 t1=texture2D(words,${cut(PLATE, `floor(fract(s.z*7.31)*${PLATES}.)`)}).rgb; k=mix(k,t1*.62,pl); glow+=pl*t1*lampK*(.1+.22*r); shine*=1.-.8*pl; }
          // wipers, when it rains
          if(rainK>.02&&q.x>0.){ float up=${bus ? 'q.y-1.1' : van ? 't*1.2' : 't*.78'}, sw=.15+1.5*(.5-.5*cos(time*(3.+2.5*rainK)+s.z*6.)); vec2 arm=vec2(cos(sw),sin(sw))*${bus ? '.95' : van ? '.68' : '.52'};
            float wp=step(.12,M.x)*max(seg(vec2(q.z+${bus ? '1.0' : van ? '.72' : '.6'},up),arm,px),seg(vec2(q.z${bus ? '-.02' : van ? '-.04' : '-.02'},up),arm,px))*step(0.,up); gl*=1.-wp; k=mix(k,vec3(.008),wp); }
        }
        float l=max(dot(N,S),0.)*1.2*sunny(w), low=mix(.45,1.,smoothstep(.0,.9,o.y)); vec3 R=reflect(e,N); float F=.04+.96*pow(1.-max(-dot(e,N),0.),5.);
        vec3 col=lit(k*low,l); vec3 m=mirrored(R);
        if(gl>.01){ vec3 g=vec3(.012,.015,.017)*ambC+${bus ? 'cabin(o,s.z)*(.05+.36*lampK)' : 'vec3(0.)'}; col=mix(col,g+m*(F*.75+.025),gl); }
        col+=m*F*shine*(1.-gl)*.9+sunC*pow(max(dot(R,S),0.),240.)*3.*sunny(w)*max(shine,gl);
        col+=(k+.05*shine)*lampsAt(w)*(.55+.45*N.y)*(1.-gl*.8)+glow;
        gl_FragColor=vec4(air(col,w),1.); }`,
  };
}

/** make: how town.js makes a material that shares the light of the city. */
export function traffic(group, make, air, share) {
  // ---- who drives where. A lane is a line with a direction, and the places to stop for a light
  const lanes = [],
    lane = (o) => (lanes.push({ cars: [], ...o }), lanes[lanes.length - 1]),
    along = (dir, z, stops, v) => lane({ x: 0, z, dx: dir, dz: 0, from: -168, to: 178, stops: stops.map(([s, k]) => [dir * s, k, 0]), v });
  const E = along(1, MIDDLE + 1.6, [[CROSS[0][0] - 1.6, 0], [ZEBRA[0] - 1.6, 2], [CROSS[1][0] - 1.6, 1]], [9, 12.5]),
    W = along(-1, MIDDLE - 1.55, [[CROSS[1][1] + 1.6, 1], [ZEBRA[1] + 1.6, 2], [CROSS[0][1] + 1.6, 0]], [9, 12.5]),
    bikeE = along(1, ROAD[1] - 0.72, [[CROSS[0][0] - 1, 0], [ZEBRA[0] - 1, 2], [CROSS[1][0] - 1, 1]], [4.2, 6]),
    bikeW = along(-1, ROAD[1] - 1.72, [[CROSS[1][1] + 1, 1], [ZEBRA[1] + 1, 2], [CROSS[0][1] + 1, 0]], [4.2, 6]);
  const over = CROSS.flatMap(([a, b], k) => [1, -1].map((d) => lane({ x: (a + b) / 2 - d * 2.1, z: 0, dx: 0, dz: d, from: -130, to: 165, stops: [[d * (d > 0 ? ROAD[0] - 1.6 : ROAD[1] + 1.6), k, 1]], v: [8, 11] })));
  const fleet = Object.fromEntries(Object.keys(KINDS).map((k) => [k, []])),
    fill = (l, n, kinds) => {
      // positions are along the direction of travel. Everybody gets a stretch of road, and a place in it
      const lo = l.dx + l.dz > 0 ? l.from : -l.to,
        len = l.to - l.from;
      Object.assign(l, { lo, len });
      for (let i = 0; i < n; i++) {
        const kind = typeof kinds === 'function' ? kinds(i) : 'bike',
          c = { kind, l: kind === 'bike' ? 1.8 : KINDS[kind].L, s: lo + ((i + U(0.1, 0.6)) * len) / n, v0: kind === 'bus' ? 8.5 : U(...l.v), v: 6, spin: U(0, 6), brake: 0, seed: rnd(), lane: l, paint: kind === 'bus' ? [0.66, 0.66, 0.64] : kind === 'van' ? pick([PAINT[1], PAINT[1], PAINT[0], PAINT[4], PAINT[6]]) : pick(PAINT) };
        l.cars.push(c);
        fleet[kind]?.push(c);
      }
    },
    mixed = (bus) => (i) => (i === bus ? 'bus' : pick(['hatch', 'hatch', 'estate', 'estate', 'suv', 'suv', 'van']));
  fill(E, 11, mixed(4));
  fill(W, 11, mixed(7));
  for (const l of over) fill(l, 4, mixed(-1));
  fill(bikeE, 5);
  fill(bikeW, 4);

  /** Green for the street 24 seconds, amber 3, then the side street. k: which crossing. 0 green, 1 amber, 2 red. */
  const lamp = (t, k, side) => {
    if (k === 2) return ((t % 46) + 46) % 46 < 25 ? 0 : ((t % 46) + 46) % 46 < 28 ? 1 : 2; // the crossing on foot
    const q = (t + k * 17) % 46,
      p = side ? (q - 29 + 46) % 46 : q,
      green = side ? 12 : 24;
    return p < green ? 0 : p < green + 3 ? 1 : 2;
  };
  /** Whether people may start to cross: the street at the zebra, and the side streets for who walks along the street. */
  const walk = (t) => ((q) => q > 30 && q < 37)(t % 46),
    sideFree = (t, k) => ((q) => q < 20 || q > 45)((t + k * 17) % 46);
  // ---- at night there is less traffic: who leaves the street doesn't come back until it gets busier
  const parked = new Map(lanes.map((l) => [l, []])),
    want = (l) => Math.max(1, Math.round(l.all * crowd())),
    park = (l, i) => {
      const [c] = l.cars.splice(i, 1);
      c.off = true;
      c.s = 1e5;
      c.v = 0;
      parked.get(l).push(c);
    };
  for (const l of lanes) l.all = l.cars.length;
  const thin = () => {
    for (const l of lanes) for (let i = l.cars.length - 1; i >= 0 && l.cars.length > want(l); i--) if (l.cars[i].kind !== 'bus') park(l, i);
  };
  // ---- bus stops. Where a bus stands still, its doors are open
  const stands = SHELTERS.map((q) => ({ ...q, lane: q.dir > 0 ? E : W, bus: null, at: q.dir * q.bus }));
  const halt = (c, dt, t) => {
    const q = stands.find((x) => x.lane === c.lane),
      d = q.at - c.s;
    if (c.dwell > 0) {
      c.dwell -= dt;
      c.v = 0;
      c.brake = 1;
      c.doors += ((c.dwell > 1.4 ? 1 : 0) - c.doors) * Math.min(1, dt * 3);
      if (c.dwell <= 0) {
        c.served = true;
        c.doors = 0;
        q.here = null;
      }
      return -1;
    }
    if (c.served) {
      if (d > 30) c.served = false;
      return 1e9;
    }
    if (d < 0.5 && d > -1.5 && c.v < 0.5) {
      c.dwell = 11;
      c.doors = 0;
      q.here = c;
      arrive?.(q, c);
      return -1;
    }
    return d > -1.5 ? Math.max(0.5, d + 2.1) : 1e9;
  };
  let arrive = null;
  const drive = (t, dt) => {
    for (const l of lanes) {
      const C = l.cars;
      for (let i = 0; i < C.length; i++) {
        const c = C[i],
          a = C[(i + 1) % C.length],
          bike = c.kind === 'bike',
          stop = c.kind === 'bus' ? halt(c, dt, t) : 1e9;
        if (stop < 0) continue;
        let gap = a.s - c.s - (a.l + c.l) / 2,
          dv = c.v - a.v;
        if (a.s < c.s || a === c) gap += l.len; // the one in front is already back at the start
        for (const [s, k, side] of l.stops) {
          const d = s - c.s - c.l / 2,
            full = k === 2 && d > -0.2 && a.s > c.s && a.v < 3 && a.s - a.l / 2 < s + ZEBRA[1] - ZEBRA[0] + 3.2 + c.l, // nobody stands still on the crossing
            m = full ? 2 : lamp(t, k, side);
          if (m && d > -0.4 && d < gap && (m === 2 ? d > 0 || c.v < 1 : (c.v * c.v) / 5 < d)) {
            gap = d + 0.6;
            dv = c.v;
          }
        }
        if (stop < gap) {
          gap = stop;
          dv = c.v;
        }
        if (bike && stands[1].here) {
          // people get on and off across the cycle path
          const d = (l.dx > 0 ? stands[1].bus - 2 : -(stands[1].bus + 7)) - c.s - c.l / 2;
          if (d > -0.5 && d < gap) {
            gap = d + 0.6;
            dv = c.v;
          }
        }
        const A = bike ? 0.9 : c.kind === 'bus' ? 0.9 : 1.6,
          near = (bike ? 0.8 : 1.9) + Math.max(0, c.v * 1.15 + (c.v * dv) / (2 * Math.sqrt(A * 2))),
          go = A * (1 - (c.v / c.v0) ** 4 - (near / Math.max(0.3, gap)) ** 2);
        c.v = Math.max(0, c.v + Math.max(-7, go) * dt);
        c.brake += ((go < -0.7 || (c.v < 0.3 && go < 0.2) ? 1 : 0) - c.brake) * Math.min(1, dt * 9);
        c.s += c.v * dt;
        c.spin += (c.v * dt) / (bike ? 0.34 : KINDS[c.kind].r);
        if (c.s > l.lo + l.len) {
          if (c.kind !== 'bus' && C.length > want(l)) park(l, i--);
          else c.s -= l.len;
        }
      }
      const P = parked.get(l);
      if (P.length && C.length < want(l)) {
        // back on the street where the road begins, when there is room
        let i = 0;
        C.forEach((c, j) => c.s < C[i].s && (i = j));
        if (!C.length || C[i].s > l.lo + 16) {
          const c = P.shift();
          Object.assign(c, { off: false, s: l.lo, v: c.v0 * 0.7 });
          C.splice(i, 0, c);
        }
      }
    }
  };
  // ---- the drawings
  const all = new THREE.Group(),
    attr = (g, name, n, size) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    },
    mesh = (g, m, order = 1.9) => {
      const o = new THREE.Mesh(g, m);
      o.frustumCulled = false;
      o.renderOrder = order;
      all.add(o);
      return o;
    },
    glsl = (o) => ({ ...o, fragmentShader: o.fragmentShader.replace('AIR', air) });
  const words = prints();
  const drawn = Object.entries(fleet).map(([k, cars]) => {
    const g = body(KINDS[k]),
      at = attr(g, 'at', cars.length, 4),
      st = attr(g, 'st', cars.length, 4),
      tint = attr(g, 'tint', cars.length, 3);
    cars.forEach((c, i) => tint.setXYZ(i, ...c.paint));
    g.instanceCount = cars.length;
    mesh(g, make({ ...glsl(shader(KINDS[k], k)), side: THREE.DoubleSide, uniforms: { words: { value: words } } }));
    return { cars, at, st };
  });
  shelters(mesh, make, air, words);
  // the shade under each, and after dark the light of its lamps on the road
  const everyone = lanes.flatMap((l) => l.cars),
    flat = new THREE.InstancedBufferGeometry();
  flat.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
  flat.setIndex([0, 2, 1, 0, 3, 2]);
  const fat = attr(flat, 'at', everyone.length, 4),
    fst = attr(flat, 'st', everyone.length, 4);
  flat.instanceCount = everyone.length;
  mesh(
    flat,
    make({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 at,st; varying vec3 w; varying vec4 s; varying vec2 p; void main(){ s=st; p=vec2(mix(-st.x*.5-1.4,st.x*.5+(st.z>.5?15.:1.4),position.x*.5+.5),position.z*(st.z>.5?3.4:1.)); w=vec3(at.x+p.x*at.z-p.y*at.w,${f2(LOW + 0.015)},at.y+p.x*at.w+p.y*at.z); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec3 w; varying vec4 s; varying vec2 p; ${air}
        void main(){ vec2 d=max(abs(p)-vec2(s.x*.5-.25,s.y*.5-.25),0.); float a=.9*exp(-dot(d,d)*4.5); if(s.z<.5) a*=.45; vec3 c=vec3(0.);
          if(s.z>.5&&lampK>.02){ float x=p.x-s.x*.5; c+=vec3(1.,.93,.8)*lampK*.22*smoothstep(-.1,2.5,x)*exp(-x*.2)*(exp(-pow((p.y-.6)/(.5+x*.11),2.))+exp(-pow((p.y+.6)/(.5+x*.11),2.)));
            float b=-p.x-s.x*.5; c+=vec3(1.,.05,.03)*lampK*(.02+.09*s.w)*smoothstep(-.2,.3,b)*exp(-b*1.6)*exp(-p.y*p.y*.9); }
          float f=exp(-pow(length(w-cameraPosition)/thick,1.5)); gl_FragColor=vec4(c*f,a*f); }`,
    }),
    1.96,
  );
  // ---- limbs and tubes: from a to b, with a thickness at both ends. wide: how much wider than deep, across the way somebody faces
  const MOST = 2600, // room for everybody: whoever does not fit would walk around as a loose leg
    limb = new THREE.InstancedBufferGeometry(),
    cap = new THREE.CapsuleGeometry(1, 1, 3, 8);
  limb.setAttribute('position', cap.attributes.position);
  limb.setIndex(cap.index);
  const la = attr(limb, 'a', MOST, 4),
    lb = attr(limb, 'b', MOST, 4),
    lc = attr(limb, 'tint', MOST, 4),
    lf = attr(limb, 'face', MOST, 3);
  mesh(
    limb,
    make({
      side: THREE.DoubleSide,
      vertexShader: `attribute vec4 a,b,tint; attribute vec3 face; varying vec3 w,n; varying vec4 c; void main(){ c=tint; vec3 d=b.xyz-a.xyz; float L=max(length(d),1e-4); vec3 y=d/L, sx=normalize(cross(y,vec3(face.x,.001,face.y))+1e-5), z=cross(sx,y);
        float t=step(0.,position.y), r=mix(a.w,b.w,t); vec3 q=position; q.y-=t-.5; vec3 k=vec3(q.x*face.z,q.y,q.z); w=mix(a.xyz,b.xyz,t)+(sx*k.x+y*k.y+z*k.z)*r; n=normalize(sx*q.x/face.z+y*q.y+z*q.z); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec3 w,n; varying vec4 c; ${air} ${MIRROR} void main(){ vec3 N=normalize(n); float l=max(dot(N,S),0.)*1.2*sunny(w); vec3 o=c.a>1.5?c.rgb*c.a:lit(c.rgb*(.72+.28*N.y),l)+c.rgb*lampsAt(w)*1.4+c.rgb*c.a*4.; gl_FragColor=vec4(air(o,w),1.); }`,
    }),
  );
  // wheels of bicycles: thin rings
  const ring = new THREE.InstancedBufferGeometry(),
    torus = new THREE.TorusGeometry(0.335, 0.021, 6, 28),
    cyclists = [...bikeE.cars, ...bikeW.cars];
  ring.setAttribute('position', torus.attributes.position);
  ring.setAttribute('normal', torus.attributes.normal);
  ring.setIndex(torus.index);
  const rat = attr(ring, 'at', cyclists.length * 2, 4);
  ring.instanceCount = cyclists.length * 2;
  mesh(
    ring,
    make({
      vertexShader: `attribute vec4 at; varying vec3 w,n; void main(){ mat3 m=mat3(at.z,0.,at.w, 0.,1.,0., -at.w,0.,at.z); w=m*position+vec3(at.x,${f2(LOW + 0.355)},at.y); n=m*normal; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec3 w,n; ${air} void main(){ vec3 c=vec3(.02); gl_FragColor=vec4(air(lit(c,max(dot(normalize(n),S),0.))+c*lampsAt(w),w),1.); }`,
    }),
  );

  // umbrellas: eight panels, a little round
  const SHADES = 48,
    dome = new THREE.InstancedBufferGeometry(),
    cone = new THREE.SphereGeometry(0.72, 8, 3, 0, Math.PI * 2, 0, 0.82).toNonIndexed();
  cone.translate(0, -0.72, 0);
  cone.computeVertexNormals();
  dome.setAttribute('position', cone.attributes.position);
  dome.setAttribute('normal', cone.attributes.normal);
  const uat = attr(dome, 'at', SHADES, 4),
    utint = attr(dome, 'tint', SHADES, 3);
  let u = 0;
  mesh(
    dome,
    make({
      side: THREE.DoubleSide,
      vertexShader: `attribute vec4 at; attribute vec3 tint; varying vec3 w,n,c; void main(){ c=tint; float a=cos(at.w), b=sin(at.w); mat3 m=mat3(a,0.,b, 0.,1.,0., -b,0.,a); w=m*position+at.xyz; n=m*normal; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`,
      fragmentShader: `varying vec3 w,n,c; ${air} ${MIRROR} void main(){ vec3 N=normalize(n); vec3 e=normalize(w-cameraPosition); float in1=step(0.,dot(N,e)); vec3 o=lit(c*mix(1.,.5,in1),max(dot(N,S),0.)*(1.-in1))+c*lampsAt(w)*1.3+hazeC*.05*(1.-in1)*pow(1.-abs(dot(N,e)),3.); gl_FragColor=vec4(air(o,w),1.); }`,
    }),
  );

  const SKIN = [[0.5, 0.33, 0.24], [0.58, 0.4, 0.3], [0.22, 0.125, 0.08], [0.4, 0.25, 0.165]],
    HAIR = [[0.03, 0.022, 0.016], [0.1, 0.055, 0.028], [0.28, 0.19, 0.1], [0.24, 0.235, 0.23]],
    COAT = [[0.04, 0.05, 0.075], [0.16, 0.17, 0.18], [0.28, 0.075, 0.05], [0.07, 0.11, 0.085], [0.4, 0.34, 0.25], [0.025, 0.026, 0.03], [0.5, 0.36, 0.06]],
    LEGS = [[0.03, 0.04, 0.07], [0.022, 0.022, 0.025], [0.11, 0.1, 0.085], [0.06, 0.08, 0.125]],
    SHADE = [[0.02, 0.022, 0.026], [0.02, 0.022, 0.026], [0.03, 0.07, 0.2], [0.3, 0.03, 0.025], [0.25, 0.36, 0.55], [0.45, 0.3, 0.03]],
    look = () => ({ skin: pick(SKIN), hair: pick(HAIR), coat: pick(COAT), legs: pick(LEGS), tall: U(0.92, 1.05), frame: pick(PAINT), long: rnd() < 0.45, bag: rnd() < 0.4, helmet: rnd() < 0.35, shade: rnd() < 0.85, shadeC: pick(SHADE) });
  for (const c of cyclists) c.look = look();
  // people on the pavement across the road, both ways
  const walkers = Array.from({ length: 16 }, (_, i) => ({ look: look(), dir: i % 2 ? 1 : -1, x: -62 + i * 8.6 + U(-2, 2), z: 22 + U(-0.3, 0.3) + (i % 2 ? 0.42 : -0.42), v: U(1.15, 1.6), step: U(0, 6) }));
  // lights at both crossings: where the pole stands, which way it looks, and for whom
  const poles = CROSS.flatMap(([a, b], k) => [
    [a - 1, ROAD[1] + 0.45, -1, 0, k, 0],
    [b + 1, ROAD[0] - 0.45, 1, 0, k, 0],
    [a - 0.45, ROAD[0] - 1.1, 0, -1, k, 1],
    [b + 0.45, ROAD[1] + 1.1, 0, 1, k, 1],
  ]);
  // the crossing on foot: on the right of who drives up to it, and with a light for people on the other side of each
  poles.push([ZEBRA[0] - 0.8, ROAD[1] + 0.45, -1, 0, 2, 0, -1], [ZEBRA[1] + 0.8, ROAD[0] - 0.45, 1, 0, 2, 0, 1]);
  let n = 0;
  const put = (ax, ay, az, ar, bx, by, bz, br, c, fx = 1, fz = 0, wide = 1, glow = 0) => {
      if (n >= MOST) return;
      la.setXYZW(n, ax, ay, az, ar);
      lb.setXYZW(n, bx, by, bz, br);
      lc.setXYZW(n, c[0], c[1], c[2], glow);
      lf.setXYZ(n++, fx, fz, wide);
    },
    DARK = [0.03, 0.032, 0.035],
    LIGHTS = [[0.05, 1, 0.45], [1, 0.45, 0.04], [1, 0.05, 0.03]];
  /** Somebody at x, z who faces h (1 or -1 along the street). p(f, y, s): f ahead, y up, s to the right. */
  const person = (x, z, h, y0, hz = 0) => (f, y, s) => [x + f * h - s * hz, y0 + y, z + s * h + f * hz];
  let faceZ = 0; // the other half of the way somebody faces, for who doesn't walk along the street
  const knee = (hip, foot, up, low, fwd) => {
    // where the knee is, when hip, foot and the length of both bones are known. In the plane of walking
    const dx = foot[0] - hip[0],
      dy = foot[1] - hip[1],
      d = Math.min(Math.hypot(dx, dy), up + low - 0.001),
      a = (up * up - low * low + d * d) / (2 * d),
      h = Math.sqrt(Math.max(0, up * up - a * a));
    return [hip[0] + (dx / d) * a - (dy / d) * h * fwd, hip[1] + (dy / d) * a + (dx / d) * h * fwd];
  };
  const bone = (P, a, ra, b, rb, c, h, wide = 1, glow = 0) => put(...P(...a), ra, ...P(...b), rb, c, h, faceZ, wide, glow);
  const head = (P, L, f, y, h) => {
    bone(P, [f, y, 0], 0.055, [f + 0.01, y + 0.08, 0], 0.052, L.skin, h);
    bone(P, [f + 0.03, y + 0.15, 0], 0.085, [f + 0.02, y + 0.215, 0], 0.095, L.skin, h);
    if (L.helmet && L.rides) bone(P, [f - 0.04, y + 0.245, 0], 0.115, [f + 0.045, y + 0.25, 0], 0.11, L.coat, h);
    else bone(P, [f - 0.03, y + (L.long ? 0.06 : 0.17), 0], 0.085, [f - 0.005, y + 0.24, 0], 0.103, L.hair, h);
  };
  const walker = (q) => {
    const L = q.look,
      k = L.tall,
      h = q.dir,
      amp = q.amp ?? 1,
      bob = Math.abs(Math.sin(q.step)) * 0.025 * amp,
      wet = L.shade && share.rainK.value > 0.05,
      P = person(q.x, q.z, h, q.y ?? G, (faceZ = q.hz || 0)),
      hip = 0.9 * k + bob + 0.035 * (1 - amp);
    for (const s of [1, -1]) {
      const a = Math.sin(q.step + (s > 0 ? 0 : Math.PI)) * amp,
        lift = Math.max(0, Math.cos(q.step + (s > 0 ? 0 : Math.PI))) * 0.13 * amp,
        foot = [a * 0.34, 0.09 + lift],
        kn = knee([0, hip], foot, 0.43 * k, 0.43 * k, 1);
      bone(P, [0, hip, s * 0.085], 0.085, [kn[0], kn[1], s * 0.085], 0.06, L.legs, h);
      bone(P, [kn[0], kn[1], s * 0.085], 0.058, [foot[0], foot[1], s * 0.085], 0.045, L.legs, h);
      bone(P, [foot[0] - 0.03, foot[1] - 0.045, s * 0.085], 0.042, [foot[0] + 0.13, foot[1] - 0.05, s * 0.09], 0.035, DARK, h);
      const sh = 1.4 * k + bob,
        hold = wet && s > 0,
        el = hold ? [0.05, sh - 0.27] : [-a * 0.13 - 0.03, sh - 0.27],
        ha = hold ? [0.24, sh - 0.2] : [-a * 0.25 + 0.06, sh - 0.48];
      bone(P, [0, sh, s * 0.19], 0.055, [el[0], el[1], s * 0.225], 0.045, L.coat, h);
      bone(P, [el[0], el[1], s * 0.225], 0.043, [ha[0], ha[1], s * 0.215], 0.034, L.coat, h);
      bone(P, [ha[0], ha[1] - 0.03, s * 0.215], 0.034, [ha[0] + 0.01, ha[1] - 0.07, s * 0.212], 0.028, L.skin, h);
    }
    bone(P, [0, hip + 0.02, 0], 0.108, [0.01, 1.37 * k + bob, 0], 0.118, L.coat, h, 1.5);
    if (L.bag) bone(P, [-0.17, 1.08 * k, 0], 0.085, [-0.16, 1.3 * k, 0], 0.085, L.frame, h, 1.5);
    head(P, L, 0.02, 1.45 * k + bob, h);
    if (wet) {
      const top = P(0.16, 2.1 * k + bob, 0.1);
      bone(P, [0.25, 1.15 * k + bob, 0.212], 0.011, [0.16, 2.12 * k + bob, 0.1], 0.009, DARK, h);
      if (u < SHADES) {
        uat.setXYZW(u, ...top, q.step * 0.1 + L.tall * 50);
        utint.setXYZ(u++, ...L.shadeC);
      }
    }
    faceZ = 0;
  };
  const rider = (c, h) => {
    const L = c.look,
      P = person(c.x, c.z, h, LOW);
    L.rides = true;
    // the bicycle: frame, fork, bars, saddle, and a lamp at both ends
    const T = (a, b, r = 0.017, col = L.frame, g = 0) => bone(P, a, r, b, r, col, h, 1, g);
    T([-0.52, 0.355, 0], [-0.1, 0.3, 0]);
    T([-0.52, 0.355, 0], [-0.19, 0.8, 0], 0.012);
    T([-0.1, 0.3, 0], [-0.24, 0.92, 0]);
    T([-0.1, 0.3, 0], [0.38, 0.8, 0], 0.02);
    T([-0.2, 0.78, 0], [0.37, 0.86, 0]);
    T([0.52, 0.355, 0], [0.36, 0.98, 0]);
    T([0.3, 1.04, -0.27], [0.3, 1.04, 0.27], 0.014, DARK);
    T([-0.33, 0.94, 0], [-0.14, 0.94, 0], 0.045, DARK);
    T([0.45, 0.86, 0], [0.47, 0.86, 0], 0.03, [0.9, 0.9, 0.8], 0.2 + share.lampK.value * 3);
    T([-0.58, 0.72, 0], [-0.59, 0.72, 0], 0.025, [0.9, 0.02, 0.01], 0.2 + share.lampK.value * 1.7);
    const turn = c.v > 0.4 ? c.spin * 0.45 : c.spin * 0.45;
    for (const s of [1, -1]) {
      const a = turn + (s > 0 ? 0 : Math.PI),
        down = c.v < 0.35 && s > 0, // one foot on the ground at a red light
        foot = down ? [0.05, 0.08] : [-0.1 + Math.cos(a) * 0.17, 0.33 - Math.sin(a) * 0.17],
        kn = knee([-0.2, 0.98], foot, 0.45, 0.47, 1),
        z = s * (down ? 0.22 : 0.1);
      bone(P, [-0.2, 0.98, s * 0.09], 0.085, [kn[0], kn[1], s * 0.1], 0.06, L.legs, h);
      bone(P, [kn[0], kn[1], s * 0.1], 0.056, [foot[0], foot[1], z], 0.043, L.legs, h);
      bone(P, [foot[0] - 0.05, foot[1] - 0.04, z], 0.038, [foot[0] + 0.11, foot[1] - 0.05, z], 0.034, DARK, h);
      bone(P, [0.02, 1.45, s * 0.18], 0.054, [0.12, 1.2, s * 0.25], 0.043, L.coat, h);
      bone(P, [0.12, 1.2, s * 0.25], 0.041, [0.28, 1.08, s * 0.25], 0.034, L.coat, h);
      bone(P, [0.29, 1.075, s * 0.25], 0.036, [0.33, 1.07, s * 0.25], 0.034, L.skin, h);
    }
    bone(P, [-0.2, 1.0, 0], 0.112, [0.0, 1.43, 0], 0.118, L.coat, h, 1.45);
    if (L.bag) bone(P, [-0.34, 1.18, 0], 0.085, [-0.22, 1.42, 0], 0.085, L.frame, h, 1.4);
    head(P, L, 0.05, 1.5, h);
  };
  // ---- who crosses the street, and who takes the bus. Each has a list of places to go to; wait: may they go on from where they are?
  const ENDS = { near: [[[38.2, -38], [38.2, 7.6]], [[-22.2, -38], [-22.2, 7.3]]], far: [[[38.2, 76], [38.2, 21.9]], [[-22.2, 76], [-22.2, 21.9]]] },
    off = (v, d) => [v[0] + d, v[1] + d * 0.5],
    folk = [],
    /** From out of sight, around a corner, to the crossing and away on the other side. */
    cross = (q) => {
      const up = rnd() < 0.5,
        d = U(-0.4, 0.4),
        [a, b] = up ? ['near', 'far'] : ['far', 'near'],
        x = U(ZEBRA[0] + 0.7, ZEBRA[1] - 0.7),
        from = pick(ENDS[a]).map((v) => off(v, d)),
        to = pick(ENDS[b]).map((v) => off(v, d)),
        kerb = [ROAD[0] - 0.45, ROAD[1] + 0.5],
        side = (k) => (k === 'near' ? 7.6 : 21.9) + d * 0.5;
      if (!up) kerb.reverse();
      q.path = [from[1], [x, side(a)], [x, kerb[0]], [x, kerb[1], walk], [x, side(b)], to[1], to[0]];
      [q.x, q.z] = from[0];
      q.end = cross;
      q.rest = U(0, 14);
    },
    /** To the bus stop, where they wait until the bus is there. */
    wait = (q) => {
      const s = q.stop,
        near = s.face > 0,
        from = pick(ENDS[near ? 'near' : 'far']);
      q.x = from[0][0];
      q.z = from[0][1];
      const X = s.x + [-1.2, 0.1, 1.15][q.n] + U(-0.15, 0.15),
        end = s.x + (from[1][0] > s.x ? 3.1 : -3.1);
      q.path = [from[1], [end, from[1][1]], [end, s.back + s.face * 1.75], [X, s.back + s.face * (q.n === 1 ? 1.7 : 1.05)]];
      q.rest = U(1, 25);
      q.ready = false;
      q.end = () => (q.ready = true);
      q.look.shade &&= q.n === 1;
    };
  const kerbOf = (s) => (s.face > 0 ? MIDDLE - 1.55 - 1.25 : MIDDLE + 1.6 + 1.25); // the side of a bus at the stop
  for (let i = 0; i < 8; i++) folk.push({ look: look(), cross: true });
  for (const s of stands) for (let n = 0; n < 3; n++) folk.push({ look: look(), stop: s, n });
  for (const q of folk) {
    Object.assign(q, { v: U(1.15, 1.5), step: U(0, 6), amp: 0, yaw: 0, i: folk.indexOf(q) });
    (q.cross === true ? cross : wait)(q);
  }
  arrive = (s, c) => {
    const door = [s.bus + s.dir * 4.7, s.bus],
      z = kerbOf(s);
    let k = 0;
    for (const q of folk)
      if (q.stop === s && q.ready) {
        q.ready = false;
        q.rest = 1.6 + k++ * 1.3;
        q.path = [[door[0] + U(-0.2, 0.2), z - s.face * 1.0], [door[0], z + s.face * 0.25]];
        q.end = (o) => {
          // gone with the bus, and somebody gets off in the middle: they walk away and come back later for the next one
          o.x = door[1] + U(-0.3, 0.3);
          o.z = z + s.face * 0.2;
          o.look = look();
          const to = pick(ENDS[s.face > 0 ? 'near' : 'far']);
          o.rest = 0;
          o.path = [[o.x, s.back + s.face * 1.95], [o.x + 2.6 * Math.sign(to[1][0] - o.x), s.back + s.face * 1.95], [s.x + (to[1][0] > s.x ? 3.1 : -3.1), to[1][1]], ...to.slice().reverse()];
          o.end = wait;
        };
      }
  };
  const roam = (t, dt) => {
    const few = Math.max(1, Math.round(8 * crowd()));
    for (const q of folk) {
      if (q.cross ? q.i >= few && q.path.length === 7 : q.n >= 3 * crowd() && q.path.length === 4 && q.end !== wait && !q.ready) {
        q.hide = true;
        continue;
      }
      q.hide = false;
      let on = false;
      if (q.rest > 0) q.rest -= dt;
      else if (q.path.length) {
        const [x, z, may] = q.path[0];
        if (may && !q.may && !may(t)) on = false;
        else {
          q.may = true;
          const dx = x - q.x,
            dz = z - q.z,
            d = Math.hypot(dx, dz),
            s = q.v * dt;
          on = true;
          q.aim = Math.atan2(dz, dx);
          if (d <= s + 0.02) {
            q.x = x;
            q.z = z;
            q.path.shift();
            q.may = false;
            if (!q.path.length) q.end(q);
          } else {
            q.x += (dx / d) * s;
            q.z += (dz / d) * s;
          }
        }
      } else if (q.stop) q.aim = Math.atan2(q.stop.face, -q.stop.dir * 0.5); // look where the bus comes from
      const e = ((((q.aim ?? 0) - q.yaw + Math.PI * 3) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      q.yaw += e * Math.min(1, dt * 7);
      q.dir = Math.cos(q.yaw);
      q.hz = Math.sin(q.yaw);
      q.amp += ((on ? 1 : 0) - q.amp) * Math.min(1, dt * 7);
      if (on) q.step += q.v * dt * 4.4;
      q.y = q.z > ROAD[0] && q.z < ROAD[1] ? LOW : G;
    }
  };
  const draw = (t) => {
    for (const c of everyone) {
      const l = c.lane,
        p = c.s;
      c.x = l.dx ? p * l.dx : l.x;
      c.z = l.dz ? p * l.dz : l.z;
    }
    for (const { cars, at, st } of drawn) {
      cars.forEach((c, i) => {
        at.setXYZW(i, c.x, c.z, c.lane.dx, c.lane.dz);
        st.setXYZW(i, c.spin % 62.8318, c.brake, c.kind === 'bus' ? (c.lane === E ? 1 : 0) : c.seed, c.doors || 0);
      });
      at.needsUpdate = st.needsUpdate = true;
    }
    everyone.forEach((c, i) => {
      const bike = c.kind === 'bike';
      fat.setXYZW(i, c.x, c.z, c.lane.dx, c.lane.dz);
      fst.setXYZW(i, c.l, bike ? 0.5 : KINDS[c.kind].W, bike ? 0 : 1, c.brake);
    });
    fat.needsUpdate = fst.needsUpdate = true;
    n = 0;
    u = 0;
    cyclists.forEach((c, i) => {
      const h = c.lane.dx;
      if (!c.off) rider(c, h);
      rat.setXYZW(i * 2, c.x + 0.52 * h, c.z, h, 0);
      rat.setXYZW(i * 2 + 1, c.x - 0.52 * h, c.z, h, 0);
    });
    rat.needsUpdate = true;
    const few = Math.ceil(walkers.length * crowd());
    walkers.forEach((q, i) => i < few && walker(q));
    for (const q of folk) if (!q.hide) walker(q);
    dome.instanceCount = u;
    uat.needsUpdate = utint.needsUpdate = true;
    for (const [x, z, fx, fz, k, side, foot] of poles) {
      if (foot) {
        // for who walks: red above, green below
        put(x, G + 2.0, z + foot * 0.16, 0.1, x, G + 2.24, z + foot * 0.16, 0.1, [0.02, 0.02, 0.022]);
        const go = t % 46 > 30 && t % 46 < 38;
        for (const i of [0, 1]) put(x, G + 2.02 + i * 0.2, z + foot * 0.225, 0.065, x, G + 2.02 + i * 0.2, z + foot * 0.227, 0.065, (i ? !go : go) ? LIGHTS[i * 2] : LIGHTS[i * 2].map((v) => v * 0.05), 0, foot, 1, (i ? !go : go) ? 2 : 0);
      }
      put(x, G, z, 0.06, x, G + 3.25, z, 0.05, DARK);
      put(x + fx * 0.06, G + 2.55, z + fz * 0.06, 0.13, x + fx * 0.06, G + 3.1, z + fz * 0.06, 0.13, [0.02, 0.02, 0.022]);
      const m = lamp(t, k, side);
      for (let i = 0; i < 3; i++) {
        const y = G + 2.56 + i * 0.26;
        put(x + fx * 0.15, y, z + fz * 0.15, 0.085, x + fx * 0.152, y, z + fz * 0.152, 0.085, i === m ? LIGHTS[i] : LIGHTS[i].map((v) => v * 0.05), fx, fz, 1, i === m ? 2 : 0);
      }
    }
    limb.instanceCount = n;
    for (const a of [la, lb, lc, lf]) a.needsUpdate = true;
  };
  // let it run for a while, so that the street looks used from the first picture
  let clock = 0,
    last = null;
  thin();
  for (let i = 0; i < 900; i++) drive((clock += 0.1), 0.1), roam(clock, 0.1);
  draw(clock);
  group.add(all);
  return {
    group: all,
    everyone,
    folk,
    stands,
    /** time: the clock of the office. It stands still for who doesn't want movement. */
    update(time) {
      const dt = last === null ? 0 : clamp(time - last, 0, 0.1);
      last = time;
      if (!dt) return;
      clock += dt;
      drive(clock, dt);
      roam(clock, dt);
      for (const q of walkers) {
        // they wait at a side street until its cars have to stop
        const k = CROSS.findIndex(([a, b]) => (q.dir > 0 ? q.x < a - 0.6 && q.x > a - 0.6 - q.v * dt * 1.5 : q.x > b + 0.6 && q.x < b + 0.6 + q.v * dt * 1.5)),
          go = k < 0 || sideFree(clock, k);
        q.amp = (q.amp ?? 1) + ((go ? 1 : 0) - (q.amp ?? 1)) * Math.min(1, dt * 7);
        if (!go) continue;
        q.y = CROSS.some(([a, b]) => q.x > a && q.x < b) ? LOW : G;
        q.x += q.dir * q.v * dt;
        q.step += q.v * dt * 4.4;
        if (Math.abs(q.x - 6) > 70) q.x = 6 - q.dir * 69.9;
      }
      draw(clock);
    },
  };
}
