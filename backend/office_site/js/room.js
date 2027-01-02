// The room: baked meshes, glass, view outside, live screens and pictures.
import * as THREE from 'three';
import { RAIN } from './rain.js';
import { town, HOLE } from './town.js';
import { outside } from './outside.js';
import { entrance } from './entrance.js';
import { U, getPack, tex, geom, patch, Probes, cube6, veins } from './core.js';
import { PREVIEW } from './office.js';

export const SUN = new THREE.Vector3(-0.42, -0.52, -0.78).normalize(); // direction sunlight travels

const SPECIAL = {
  sofa__GlamVelvetSofa_fabric_navy: (t) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.016, 0.035, 0.075),
      roughness: 0.8,
      normalMap: t.sofa_n,
      normalScale: new THREE.Vector2(0.8, 0.8),
      sheen: 1,
      sheenColor: new THREE.Color(0.1, 0.19, 0.36),
      sheenRoughness: 0.42,
    }),
  sofa__GlamVelvetSofa_feet: () =>
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.75, 0.55, 0.32), metalness: 1, roughness: 0.32 }),
  sofa__GlamVelvetSofa_legs: () => new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.02), roughness: 0.4 }),
  sheen__fabric_Mystere_Mango_Velvet: (t) =>
    new THREE.MeshPhysicalMaterial({
      map: t.sheen_c,
      color: new THREE.Color(0.56, 0.15, 0.065),
      roughness: 0.85,
      normalMap: t.sheen_n,
      sheen: 1,
      sheenColor: new THREE.Color(0.36, 0.11, 0.05),
      sheenRoughness: 0.4,
    }),
  sheen__wood_Brown: (t) =>
    new THREE.MeshStandardMaterial({ map: t.swood_c, color: new THREE.Color(0.16, 0.085, 0.045), roughness: 0.45 }),
  sheen__metal: () => new THREE.MeshStandardMaterial({ color: new THREE.Color(0.28, 0.26, 0.23), metalness: 1, roughness: 0.35 }),
  pplant__base: (t) => new THREE.MeshStandardMaterial({ map: t.pot_c, normalMap: t.pot_n, roughness: 0.8 }),
  pplant__leaves: (t) =>
    new THREE.MeshStandardMaterial({
      map: t.pleaf_c,
      normalMap: t.pleaf_n,
      roughness: 0.5,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    }),
};

export async function loadRoom(scene, onBytes, base = '', full = false) {
  const names = [
    'floor_c',
    'floor_n',
    'floor_r',
    'carpet_c',
    'carpet_n',
    'rug_c',
    'rug_n',
    'plaster_n',
    'concrete_c',
    'concrete_n',
    'concrete_r',
    'oak_c',
    'oak_n',
    'oak_r',
    'walnut_c',
    'marble_c',
    'felt_c',
    'felt_n',
    'fabric_c',
    'fabric_n',
    'pot_c',
    'pot_n',
    'sheen_c',
    'sheen_n',
    'sofa_n',
    'pleaf_c',
    'pleaf_n',
    'swood_c',
  ];
  const T = {},
    lm = {};
  const [json, chairJ] = await Promise.all([
    getPack(base + 'room.bin', onBytes),
    getPack(base + 'chair.bin', onBytes),
    ...names.map((n) =>
      tex(base + `tex/${n}.webp`, { srgb: n.endsWith('_c') }).then((t) => {
        T[n] = t;
        onBytes?.(2e5);
      }),
    ),
    ...['A_D', 'A_L', 'B_D', 'B_L'].map((n) =>
      tex(base + `tex/lm_${n}.jpg`, { srgb: true, repeat: false, aniso: 1 }).then((t) => {
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
        lm[n] = t;
        onBytes?.(1.5e6);
      }),
    ),
  ]);
  const probes = new Probes(json.probes, json.layout.probes),
    M = json.mats;
  const glow = [],
    ceil = [],
    room = new THREE.Group();
  scene.add(room);

  const make = (e) => {
    const k = e.mat,
      d = M[k];
    let m;
    if (SPECIAL[k]) m = SPECIAL[k](T);
    else {
      m = new THREE.MeshStandardMaterial({ roughness: d.r ? 1 : (d.rough ?? 0.5), metalness: d.metal || 0 });
      m.color.setRGB(...(d.tint || [1, 1, 1]));
      if (d.c) m.map = T[d.c];
      if (d.r) m.roughnessMap = T[d.r];
      if (d.n) {
        m.normalMap = T[d.n];
        m.normalScale.setScalar(d.n === 'plaster_n' ? 0.13 : d.ns);
      }
      if (d.leaf) m.side = THREE.DoubleSide;
      if (d.emit || d.emit2) {
        m.emissive.copy(m.color);
        m.userData.e = d.emit ? (k === 'glowwarm' ? 5 : 7) : 0.85;
        if (d.emit) m.color.setScalar(0.02);
        glow.push(m);
      }
    }
    m.dithering = true;
    m.envMapIntensity = 1;
    patch(m, e.kind, {
      lmD: lm[e.atlas + '_D'],
      lmL: lm[e.atlas + '_L'],
      range: json.range,
      col: e.col !== undefined,
      mirror: k === 'floor',
      leaf: !!d?.leaf || k === 'pplant__leaves',
      vein: !!d?.leaf && !SPECIAL[k],
    });
    return m;
  };
  const lit = []; // Noxdock: new things that take their light from the place they stand in, see screens.js
  for (const e of json.meshes) {
    if (e.mat === 'sheen__label') continue;
    if (e.mat === 'pplant__base') {
      const ac = cube6();
      lit.push([flowerpot(room, T, ac), ac]);
      continue;
    }
    const m = new THREE.Mesh(geom(e, json.buf, json.at), make(e));
    m.name = e.name;
    if (e.grp === 'furn') emptied(m.geometry);
    if (M[e.mat]?.leaf && !SPECIAL[e.mat]) veins(m.geometry);
    if (e.mat === 'pplant__leaves') through(m.geometry);
    if (e.mat === 'soil') {
      // Noxdock: the earth in the pot on the kitchen island lay beside its middle and was too small for it. And earth isn't flat
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
        if (y > 1) {
          [x, z] = [8.8 + (x - 8.72) * 1.36, -8.75 + (z + 8.82) * 1.36];
          y += 0.012 + 0.022 * (1 - Math.min(1, Math.hypot(x - 8.8, z + 8.75) / 0.19));
          p.setXYZ(i, x, y, z);
        }
      }
    }
    m.matrixAutoUpdate = false;
    if (e.grp === 'arch' && e.mat === 'felt') m.material.color.multiplyScalar(0.3);
    m.castShadow = !M[e.mat]?.emit && e.mat !== 'floor' && e.name !== 'v__furn__paint' && e.name !== 'v__furn__gloss';
    m.receiveShadow = true;
    if (e.grp === 'ceil') ceil.push(m);
    if (e.mat === 'floor') room.userData.floor = m;
    room.add(m);
  }
  // task chair, one light set per chair because chairs move
  const cg = chairJ.meshes.map((e) => [e.mat, geom(e, chairJ.buf, chairJ.at)]);
  const chairMat = (k, ac, tint) => {
    const d = M[k],
      m = new THREE.MeshStandardMaterial({ roughness: d.rough ?? 0.5, metalness: d.metal || 0 });
    m.color.setRGB(...(k === 'fabric' && tint ? tint : d.tint));
    if (d.c) {
      m.map = T[d.c];
      m.normalMap = T[d.n];
      m.normalScale.setScalar(d.ns);
    }
    return patch(m, 'p', { ac, ao: true });
  };
  const makeChair = (tint) => {
    const g = new THREE.Group(),
      ac = cube6();
    g.userData.ac = ac;
    for (const [k, ge] of cg) {
      const m = new THREE.Mesh(ge, chairMat(k, ac, tint));
      m.castShadow = k !== 'steel';
      m.receiveShadow = true;
      g.add(m);
    }
    scene.add(g);
    return g;
  };

  // the sky, calculated with its real range of brightness and clouds that drift. The town under it is in town.js
  const sg = new THREE.SphereGeometry(290, 48, 32);
  const view = new THREE.Mesh(
    sg,
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { day: { value: 1 }, cloud: { value: 0 }, t: { value: 0 }, disc: { value: 1 }, bare: { value: 0 }, fog: { value: 0 }, hazeC: { value: new THREE.Vector3() }, hole: { value: new THREE.Vector4() }, S: { value: SUN.clone().negate() } },
      vertexShader: 'varying vec3 d; void main(){ d=(modelMatrix*vec4(position,1.)).xyz-cameraPosition; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform float day,cloud,t,disc,bare,fog; uniform vec3 S,hazeC; ${HOLE}
      float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
      float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
      float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n2(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
      vec3 sky(vec3 n, vec3 dusk){ float e=max(n.y,0.), c=max(dot(n,S),0.);
        vec3 k=mix(vec3(1.55,1.95,2.3),vec3(.2,.56,1.65),pow(min(e*1.25,1.),.52));
        float sunVis=disc*(1.-smoothstep(.15,.75,cloud));
        k+=vec3(1.,.86,.66)*(pow(c,7.)*.6+pow(c,48.)*2.2+pow(c,420.)*7.)*(1.-cloud*.75)+vec3(1.,.9,.75)*smoothstep(.99972,.99986,c)*42.*sunVis;
        vec3 w=mix(dusk,k,day);
        vec2 p=n.xz/(e+.16)*1.15+vec2(t*(.0042+.004*cloud),t*.0011); float f=fb(p+.35*fb(p*1.9));
        float v=clamp(smoothstep(.47-cloud*.35,.74-cloud*.22,f)+cloud*.45,0.,1.)*smoothstep(.015,.16,e), th=smoothstep(.5,.95,fb(p+S.xz*.16));
        float dark=1.-smoothstep(0.,.16,day);
        vec3 lit=mix(vec3(3.7,3.65,3.55),vec3(1.5,1.7,2.05),th)+vec3(1.,.85,.62)*pow(c,9.)*(1.-th)*4.5*(1.-cloud*.85);
        lit=mix(lit,vec3(1.15,1.22,1.32),cloud*.72);
        return mix(w,mix(dusk*1.05+vec3(.05,.035,.04)*(1.-.8*dark),lit,day),v*mix(.55,.95,day)); }
      void main(){ through(cameraPosition+d); vec3 e=normalize(d); float k=pow(1.-clamp(e.y,0.,1.),4.5), w=.5+.5*dot(normalize(e.xz+1e-4),vec2(-.94,.34));
      // around sunset a warm light low in the west, and after that a dark blue night
      vec3 dusk=mix(vec3(.05,.075,.18),mix(vec3(.20,.19,.30),vec3(.62,.34,.24),w*w),k);
      float dark=1.-smoothstep(0.,.16,day);
      dusk=mix(dusk,mix(vec3(.007,.011,.027),vec3(.027,.035,.062),k),dark);
      vec3 c=sky(e,dusk);
      vec2 p=e.xz/(abs(e.y)+.35)*70.; vec2 q=fract(p)-.5; float s=h(floor(p));
      c+=vec3(.8,.88,1.)*step(.988,s)*(1.-smoothstep(.04,.16,length(q)))*(.2+.8*fract(s*917.))*smoothstep(.03,.3,e.y)*dark*(1.-cloud);
      // with no city in front of it, a bright horizon would glare into the room: softer there, and a calm haze below it
      vec3 low=mix(vec3(.62,.85,1.12),min(c*vec3(.62,.72,.84),vec3(1.4)),smoothstep(-.02,.16,e.y));
      low=mix(low,vec3(.42,.55,.68),1.-smoothstep(-.4,.02,e.y));
      vec3 deep=mix(c,vec3(.012,.017,.034),1.-smoothstep(-.3,.02,e.y));
      c=mix(c,mix(deep,low,day),bare);
      // Noxdock: in fog, and less in rain or snow, the sky fades into the air above the street
      c=mix(c,hazeC,fog*(1.-.35*smoothstep(.1,.9,e.y)));
      gl_FragColor=vec4(c,1.); }`,
    }),
  );
  view.position.set(9, 0, 1);
  view.frustumCulled = false;
  view.renderOrder = 2; // last: only where nothing stands in front of it
  scene.add(view);

  // glass partitions: reflection only, stronger at a grazing angle, with a faint manifestation band and rain on the windows (rain.js)
  const gm = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { env: { value: null }, band: { value: 1 }, uEnvPos: U.uEnvPos, uBoxMin: U.uBoxMin, uBoxMax: U.uBoxMax },
    vertexShader:
      'varying vec3 w,n; varying vec2 u; void main(){ u=uv; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; n=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w,n; varying vec2 u; uniform samplerCube env; uniform float band; uniform vec3 uEnvPos,uBoxMin,uBoxMax;
      void main(){ vec3 v=normalize(w-cameraPosition), N=normalize(n); float c=abs(dot(v,N)); vec3 r=reflect(v,N);
        vec3 s=mix(vec3(1e-4),r,step(1e-4,abs(r))), f=max((uBoxMax-w)/s,(uBoxMin-w)/s); vec3 b=w+r*min(min(f.x,f.y),f.z)-uEnvPos;
        float F=.05+.95*pow(1.-c,5.); vec3 e=textureCube(env,b).rgb;
        #ifdef RAIN
        if(cameraPosition.z>w.z){ F=.09+.91*pow(1.-c,5.); e=street(w,r,1.); } // from the street the glass shows the street
        #endif
        float bd=band*smoothstep(.0,.004,u.y-.345)*smoothstep(.0,.004,.40-u.y)*step(.35,fract(u.x*60.));
        float al=clamp(F+.025+bd*.32,0.,1.); vec3 g=e*F+vec3(.75)*bd*.2;
        #ifdef RAIN
        if(rain>.01&&cameraPosition.z<w.z){ vec4 k=wet(w,v); k.a*=rain; g+=k.rgb*k.a*(1.-al); al=1.-(1.-al)*(1.-k.a); }
        #endif
        gl_FragColor=vec4(g/max(al,.001),al); }`,
  });
  const clear = gm.clone();
  clear.uniforms = { ...gm.uniforms, band: { value: 0 } };
  const facade = gm.clone();
  facade.uniforms = { ...gm.uniforms, band: { value: 0 }, rain: { value: 0 }, fine: { value: 1 }, time: { value: 0 }, outT: { value: null }, day: view.material.uniforms.day };
  facade.defines = { RAIN: 1 };
  facade.fragmentShader = facade.fragmentShader.replace('void main(){', `${RAIN}\n      void main(){`);
  const panes = [];
  const pane = (p, s, rz, band, mat) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s[0], s[1]), mat || (band ? gm : clear));
    m.position.set(p[0], p[2], -p[1]);
    m.rotation.y = rz;
    m.renderOrder = 3;
    scene.add(m);
    panes.push(m);
  };
  json.layout.glass.forEach((g) => g.p[0] < 20 && pane(g.p, g.s, g.rz, g.band)); // the last one belonged to the fume hood of the lab
  pane([11.45, 0.01, 1.8], [22.9, 3.4], 0, 0, facade);

  // motorized glare-control solar roller blinds along the 12 south window bays (1 single draw call)
  const blindMat = new THREE.MeshStandardMaterial({
      color: 0x3b4044,
      roughness: 0.92,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    }),
    bPos = [],
    bNrm = [],
    bIdx = [];
  for (let i = 0; i < 12; i++) {
    const x0 = (i + 0.5) * 1.5 - 0.71,
      x1 = x0 + 1.42,
      b = i * 4;
    bPos.push(x0, -2.05, 0, x1, -2.05, 0, x1, 0, 0, x0, 0, 0);
    bNrm.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
    bIdx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
  bg.setAttribute('normal', new THREE.Float32BufferAttribute(bNrm, 3));
  bg.setIndex(bIdx);
  const blinds = new THREE.Mesh(bg, blindMat);
  blinds.position.set(0, 3.48, -0.118);
  blinds.scale.y = 0.001;
  blinds.visible = false;
  scene.add(blinds);
  let blindK = 0;
  const setBlinds = (target, dt) => {
    blindK += (target - blindK) * (1 - Math.exp(-2.8 * (dt || 0.016)));
    blinds.visible = blindK > 0.015;
    if (blinds.visible) blinds.scale.y = Math.max(0.001, blindK);
  };

  // sunlight: real time, so people and chairs cast true shadows through the window frames
  const sun = new THREE.DirectionalLight(new THREE.Color(1, 0.89, 0.74), 8.5);
  scene.add(sun, sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(PREVIEW ? 2048 : 4096); // 134 MB on the graphics card, or 34: phones close a page that takes too much
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.012;
  sun.shadow.radius = 2.2;
  const sc = sun.shadow.camera;
  /** The shadows are drawn for the office, or for the street and the front of the building when you are down there. */
  const setSun = (street) => {
    const [x, y, z] = street ? [11.45, -0.6, 1] : [11.45, 1.5, -5];
    sun.target.position.set(x, y, z);
    sun.target.updateMatrixWorld();
    sun.position.copy(SUN).multiplyScalar(-24).add(sun.target.position);
    Object.assign(sc, street ? { left: -18, right: 18, top: 10.5, bottom: -10.5, near: 4, far: 44 } : { left: -13.4, right: 13.4, top: 7.1, bottom: -6.5, near: 4, far: 44 });
    sc.updateProjectionMatrix();
    U.uSunS.value.set(1 / (sc.right - sc.left), 1 / (sc.top - sc.bottom), 40);
  };
  setSun(false);

  // unseen boxes outside the shell, so no sunlight slips through its corners
  const block = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.DoubleSide });
  for (const [x, y, z, w, h, d] of [
    [11.6, 3.95, -5.5, 24.6, 0.7, 11.9],
    [23.27, 1.8, -2.4, 0.7, 5.2, 5.6],
    [21.75, 1.8, -8, 0.7, 5.2, 6.4],
    [20.5, 1.8, -4.82, 5, 4.4, 0.1],
    [18.05, 1.8, -8.5, 0.1, 4.4, 5],
    [-0.35, 1.8, -5.5, 0.7, 4.4, 11.4],
    [9, 1.8, -11.35, 19.4, 4.4, 0.7],
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), block);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.renderOrder = -1;
    scene.add(m);
  }

  const door = entrance(scene, probes),
    country = town(scene, SUN, full),
    out = outside(scene, T, facade, panes, door.name, makeChair),
    thin = [];
  out.front(full);
  scene.traverse((o) => {
    if (o.isMesh && (o.material.transparent || o.material.alphaTest || o.material.colorWrite === false)) thin.push(o);
  });
  return { lit, door, out, country, city: (on) => town(scene, SUN, on), thin, json, layout: json.layout, probes, room, ceil, glow, makeChair, sun, view, glass: gm, facade, panes, setBlinds, setSun, tex: T };
}

/** Noxdock: the pot on the kitchen island. The one in the model was torn under its rim and had no inside, so you looked through it. */
const POT = [8.8, -8.75];
function flowerpot(room, T, ac) {
  const V = (q) => q.map(([r, y]) => new THREE.Vector2(r, y)),
    soft = new THREE.SplineCurve(
      V([[0.118, 0.915], [0.135, 0.921], [0.16, 0.96], [0.184, 0.99], [0.209, 1.027], [0.226, 1.07], [0.233, 1.105], [0.228, 1.145], [0.216, 1.18], [0.211, 1.2]]),
    ).getPoints(40),
    lip = new THREE.SplineCurve(V([[0.211, 1.2], [0.222, 1.208], [0.233, 1.222], [0.235, 1.238], [0.227, 1.25], [0.213, 1.252], [0.203, 1.245], [0.2, 1.23]])).getPoints(28),
    inside = V([[0.199, 1.21], [0.203, 1.17], [0.205, 1.12], [0.0, 1.12]]),
    g = new THREE.LatheGeometry([...V([[0, 0.915]]), ...soft, ...lip.slice(1), ...inside], 72),
    map = T.pot_c.clone(),
    n = T.pot_n.clone(),
    uv = g.attributes.uv;
  // a clean piece of the picture of the old pot, mirrored so that it has no seam
  for (const t of [map, n]) {
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
  }
  const tri = (x) => 1 - Math.abs((x % 2) - 1),
    p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const a = 0.07 + 0.24 * tri(uv.getX(i) * 6),
      b = 0.66 + 0.24 * tri((p.getY(i) - 0.9) * 3.2);
    uv.setXY(i, a, 1 - b);
  }
  const m = new THREE.Mesh(g, patch(new THREE.MeshStandardMaterial({ map, normalMap: n, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.85 }), 'p', { ac }));
  m.name = 'flowerpot';
  m.position.set(POT[0], 0, POT[1]);
  m.castShadow = m.receiveShadow = true;
  const o = new THREE.Group();
  o.position.set(POT[0], 1.3, POT[1]); // where its light is measured
  m.position.y = -1.3;
  m.position.x = m.position.z = 0;
  o.add(m);
  room.add(o);
  return o;
}
/** Noxdock: the benches of the electronics lab are left out, racks stand there now (robot/lab.js). */
function emptied(g) {
  const p = g.attributes.position,
    ix = g.index.array,
    keep = [];
  for (let i = 0; i < ix.length; i += 3) {
    const [a, b, c] = [ix[i], ix[i + 1], ix[i + 2]];
    if (Math.min(p.getX(a), p.getX(b), p.getX(c)) < 18.08 || Math.min(p.getZ(a), p.getZ(b), p.getZ(c)) < -4.77) keep.push(a, b, c);
  }
  if (keep.length < ix.length) g.setIndex(keep);
}
/** Leaves that go through the wall of the pot are left out, and the ones beside it stay. */
function through(g) {
  const p = g.attributes.position,
    ix = g.index.array,
    at = new Map(),
    up = Array.from({ length: p.count }, (_, i) => i),
    top = (i) => {
      while (up[i] !== i) i = up[i] = up[up[i]];
      return i;
    };
  for (let i = 0; i < p.count; i++) {
    const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e4)).join();
    if (at.has(k)) up[top(i)] = top(at.get(k));
    else at.set(k, i);
  }
  for (let i = 0; i < ix.length; i += 3) {
    up[top(ix[i + 1])] = top(ix[i]);
    up[top(ix[i + 2])] = top(ix[i]);
  }
  const bad = new Set();
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i) - POT[0], p.getZ(i) - POT[1]);
    if (r > 0.192 && p.getY(i) < 1.265) bad.add(top(i));
  }
  const keep = [];
  for (let i = 0; i < ix.length; i += 3) if (!bad.has(top(ix[i]))) keep.push(ix[i], ix[i + 1], ix[i + 2]);
  g.setIndex(keep);
}
