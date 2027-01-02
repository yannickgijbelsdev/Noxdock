// Shared pieces: loading, geometry unpacking, and the lighting used by every material in the room.
// Room light is path traced offline in Blender and stored as two layers (daylight, lamps) that are mixed live.
import * as THREE from 'three';
import { loose } from './tight.js';

export const RD = 3.0,
  RL = 3.0; // range of the two light-map layers (value stored / range, sRGB encoded)
/** The light outside, set by outside.js: from six directions like cube6(), by the street and on the ground floor. */
export const OUT = { day: null, warm: null };
export const U = {
  // uniforms shared by all patched materials
  uDay: { value: 1 },
  uDayCol: { value: new THREE.Color(1, 1, 1) },
  uLamp: { value: 1 },
  uEnvPos: { value: new THREE.Vector3(9.6, 1.5, -5.6) },
  uBoxMin: { value: new THREE.Vector3(0, 0, -11) },
  uBoxMax: { value: new THREE.Vector3(22.9, 3.6, 0) },
  tMir: { value: null },
  uMirM: { value: new THREE.Matrix4() },
  uSoft: { value: 1 },
  uSunS: { value: new THREE.Vector3(1 / 26.8, 1 / 13.6, 40) }, // the shadow picture: 1 / width, 1 / height, depth, see the sun in room.js
  uMirOn: { value: 0 },
  uMirLod: { value: 7 },
  // mood lighting: x how much of the lamps' light turns into slow colour, y its clock, z how bright the mirror ball's spots are
  uMood: { value: new THREE.Vector3(0, 0, 0) },
  uBall: { value: new THREE.Vector3(3.1, 2.35, -4.75) },
};
// The colour the lamps take at a place while the mood lighting is on. Changes over many seconds and never flashes.
const MOOD = `uniform vec3 uMood,uBall;
vec3 mood(vec3 p){ if (uMood.x < .002 || p.x > 18.) return vec3(1.); float a=.5+.5*sin(p.x*.42+uMood.y*.5), b=.5+.5*sin(p.z*.55-uMood.y*.36+1.3);
  vec3 c=mix(vec3(1.45,.34,1.0), vec3(.22,.72,1.6), a); c=mix(c, vec3(1.55,.82,.24), b*b*.75); return mix(vec3(1.), c, uMood.x); }
vec3 spots(vec3 p, vec3 n){ if (uMood.z < .002 || p.x > 18.) return vec3(0.); vec3 d=p-uBall; float r=length(d); d/=r; float la=asin(clamp(d.y,-1.,1.))/.2, row=floor(la);
  float k=max(4.,floor(31.4*cos((row+.5)*.2))); vec2 g=vec2(fract((atan(d.z,d.x)+uMood.y*.16+row*.37)/6.28319*k)-.5, fract(la)-.5);
  float s=smoothstep(.25,.13,length(g))*max(0.,dot(-d,n)); vec3 c=.75+.45*sin(vec3(0.,2.1,4.2)+row*1.7+uMood.y*.4); return c*s*uMood.z/(1.+r*r*.07); }\n`;
/** The same colour for people and movable things, which are lit from the probes. */
export function moodAt(x, z, out) {
  const m = U.uMood.value;
  if (m.x < 0.002 || x > 18) return out.set(1, 1, 1);
  const a = 0.5 + 0.5 * Math.sin(x * 0.42 + m.y * 0.5),
    b = (0.5 + 0.5 * Math.sin(z * 0.55 - m.y * 0.36 + 1.3)) ** 2 * 0.75,
    f = (p, q, w) => 1 + (p + (q - p) * a + (w - (p + (q - p) * a)) * b - 1) * m.x;
  return out.set(f(1.45, 0.22, 1.55), f(0.34, 0.72, 0.82), f(1.0, 1.6, 0.24));
}

/** A packed file (pipeline/pack.mjs): what is in it, `buf` with the whole file, and `at`, where its numbers start. It's read
    straight into its place, so the page never holds it twice. */
export async function getPack(url, onBytes) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  const n = +r.headers.get('content-length');
  let buf;
  if (n && r.body && !r.headers.get('content-encoding')) {
    const u = new Uint8Array(n),
      rd = r.body.getReader();
    let k = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      u.set(value, k);
      k += value.length;
      onBytes?.(value.length);
    }
    if (k !== n) throw new Error(url + ' is cut off');
    buf = u.buffer;
  } else {
    buf = await r.arrayBuffer(); // a website sends it compressed
    onBytes?.(buf.byteLength);
  }
  buf = loose(buf); // only the preview's files are written closer
  const j = new DataView(buf).getUint32(0, true);
  return { ...JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, j))), buf, at: 4 + j };
}
const tl = new THREE.TextureLoader(),
  bare = new Map(); // pictures that only the graphics card has: how to get each one again
const unpack = async (url, flipY) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  return createImageBitmap(await r.blob(), { imageOrientation: flipY ? 'flipY' : 'from-image', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
};
/** A picture for the graphics card. The browser unpacks it in the background, so the page doesn't stand still while many come in.
    Unpacked it takes 4 to 36 MB, so the page lets go of it as soon as the card has its own. */
export async function tex(url, { srgb = false, repeat = true, aniso = 8, flipY = true } = {}) {
  let t;
  try {
    t = new THREE.Texture(await unpack(url, flipY));
    t.flipY = false; // it already is
    t.onUpdate = () => {
      t.source.data?.close();
      t.source.data = null;
      bare.set(t, () => unpack(url, flipY));
    };
    t.addEventListener('dispose', () => bare.delete(t));
  } catch {
    // a browser that can't do that
    t = await new Promise((ok, no) => tl.load(url, ok, undefined, () => no(new Error(url))));
    t.flipY = flipY;
  }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}
/** The graphics card has forgotten everything, for example after the computer slept: get the pictures again. */
export async function again() {
  await Promise.allSettled(
    [...bare].map(async ([t, get]) => {
      const b = await get();
      if (!bare.delete(t)) return b.close(); // thrown out meanwhile
      t.source.data = b;
      t.needsUpdate = true;
    }),
  );
}
/** Joins the meshes right in a group that stand still and look alike, so that they are drawn in one go and cost nothing while they
    stand there. keep: those that move, or are looked up later. Groups inside it, like chairs and doors, stay as they are. */
export function join(group, keep = []) {
  const by = new Map();
  for (const m of group.children) {
    if (!m.isMesh || m.isInstancedMesh || m.isSkinnedMesh || m.children.length || Array.isArray(m.material) || keep.includes(m)) continue;
    const k = [m.material.id, m.castShadow, m.receiveShadow, m.renderOrder, m.visible, m.layers.mask, Object.keys(m.geometry.attributes).sort()].join();
    by.has(k) ? by.get(k).push(m) : by.set(k, [m]);
  }
  for (const L of by.values()) {
    if (L.length < 2) continue;
    const names = Object.keys(L[0].geometry.attributes),
      count = (m) => m.geometry.attributes.position.count,
      total = L.reduce((n, m) => n + count(m), 0),
      index = [],
      out = Object.fromEntries(names.map((n) => [n, new Float32Array(total * L[0].geometry.attributes[n].itemSize)]));
    let at = 0;
    for (const m of L) {
      const g = m.geometry.clone(), // two meshes may share one
        n = count(m);
      m.updateMatrix();
      g.applyMatrix4(m.matrix);
      for (const k of names) out[k].set(g.attributes[k].array, at * g.attributes[k].itemSize);
      if (g.index) for (const i of g.index.array) index.push(at + i);
      else for (let i = 0; i < n; i++) index.push(at + i);
      at += n;
    }
    const g = new THREE.BufferGeometry();
    for (const k of names) g.setAttribute(k, new THREE.BufferAttribute(out[k], L[0].geometry.attributes[k].itemSize));
    g.setIndex(index);
    const o = new THREE.Mesh(g, L[0].material);
    for (const k of ['castShadow', 'receiveShadow', 'renderOrder', 'visible']) o[k] = L[0][k];
    o.layers.mask = L[0].layers.mask;
    o.matrixAutoUpdate = false; // it stays where it is
    for (const m of L) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    group.add(o);
  }
}
// packed mesh -> BufferGeometry (positions are 16-bit within the mesh bounds, normals 8-bit). at: where the numbers start in buf
export function geom(e, buf, at) {
  const g = new THREE.BufferGeometry(),
    n = e.n,
    q = new Uint16Array(buf, at + e.pos, n * 4),
    p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = e.lo[k] + (e.sp[k] * q[i * 4 + k]) / 65535;
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, at + e.nrm, n * 4), 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, at + e.uv, n * 2), 2));
  if (e.lm !== undefined) g.setAttribute('aLM', new THREE.BufferAttribute(new Uint16Array(buf, at + e.lm, n * 2), 2, true));
  for (const [k, a] of [
    ['ld', 'aLD'],
    ['ll', 'aLL'],
    ['ao', 'aAO'],
    ['col', 'aCol'],
  ])
    if (e[k] !== undefined) g.setAttribute(a, new THREE.BufferAttribute(new Uint8Array(buf, at + e[k], n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(e.i32 ? new Uint32Array(buf, at + e.idx, e.ic) : new Uint16Array(buf, at + e.idx, e.ic), 1));
  return g;
}

/* Shadows get softer the further away the thing is that casts them, as with the real sun. First the shader looks for what
   blocks the light nearby, then it blurs as wide as that distance asks for. uSoft 0: a small even blur, for light quality. */
{
  const C = THREE.ShaderChunk,
    k = 'shadowmap_pars_fragment',
    hard = /float depth = texture2D\( shadowMap, shadowCoord\.xy \)\.r;[\s\S]*?#endif/,
    head = '\tfloat getShadow( sampler2D shadowMap';
  if (!hard.test(C[k])) console.warn('Soft shadows: three.js has changed its shadow code');
  const at = C[k].lastIndexOf('float getShadow( sampler2D shadowMap');
  let tail = C[k].slice(at).replace(
    hard,
    `float ang = 6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
      vec2 wide = vec2(.0085); float n = 8.;
      if (uSoft > .5) {
        float far = 0., hits = 0.;
        for (int i = 0; i < 8; i++) { vec2 o = shDisk(float(i), 8., ang)*.085; float d = texture2D(shadowMap, shadowCoord.xy + o*uSunS.xy).r; if (d < shadowCoord.z + clamp(dot(slope, o*uSunS.xy), -.008, .008) - .0004) { far += d; hits += 1.; } }
        if (hits < .5) return 1.;
        wide = vec2(clamp((shadowCoord.z - far/hits)*uSunS.z*.0095, .0095, .07)); n = 18.;
      }
      shadow = 0.; shadowCoord.z -= .00035 + wide.x*.012;
      for (int i = 0; i < 18; i++) { if (float(i) >= n) break; vec2 o = shDisk(float(i), n, ang)*wide*uSunS.xy; shadow += step(shadowCoord.z + clamp(dot(slope, o), -.008, .008), texture2D(shadowMap, shadowCoord.xy + o).r); }
      shadow /= n;`,
  );
  // how the depth changes across this surface, so that a wide blur doesn't shade the surface itself
  tail = tail.replace(
    'if ( frustumTest ) {',
    `vec3 sx = dFdx(shadowCoord.xyz), sy = dFdy(shadowCoord.xyz); float de = sx.x*sy.y - sx.y*sy.x;
    vec2 slope = abs(de) < 1e-14 ? vec2(0.) : vec2(sy.y*sx.z - sx.y*sy.z, sx.x*sy.z - sy.x*sx.z)/de;
    if ( frustumTest ) {`,
  );
  C[k] =
    C[k].slice(0, at) +
    `uniform float uSoft; uniform vec3 uSunS;
  vec2 shDisk(float i, float n, float a) { float r = sqrt((i + .5)/n); a += i*2.39996323; return vec2(cos(a), sin(a))*r; }
  ` +
    tail;
}
/* leaves are thin: the sun behind one makes it glow, and some light always comes through */
const leaf = (s) => {
  s.fragmentShader = s.fragmentShader.replace(
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>
    #if NUM_DIR_LIGHTS > 0 && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
      float bk = max(0., -dot(geometryNormal, directionalLights[0].direction));
      if (bk > 0. && directionalLights[0].color.r > .01) { vec4 sq = vDirectionalShadowCoord[0]; sq.z -= .0012;
        reflectedLight.directDiffuse += directionalLights[0].color*bk*diffuseColor.rgb*vec3(.42,.5,.12)*getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, 1., directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, sq); }
    #endif
    reflectedLight.indirectDiffuse += gi*diffuseColor.rgb*vec3(.14,.17,.04);`,
  );
};
/* Noxdock: a leaf with a middle rib, side veins, its own shade of green and a paler underside. aVein: how far along the leaf, how far
   from its middle (-1 to 1), a number of its own, and 0 for a stem, 1 for a leaf, 2 for a tall striped one. See veins() */
const vein = (s) => {
  s.vertexShader = 'attribute vec4 aVein; varying vec4 vVein;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vVein = aVein;');
  s.fragmentShader =
    `varying vec4 vVein;
    float vh(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(vh(i),vh(i+vec2(1,0)),f.x),mix(vh(i+vec2(0,1)),vh(i+vec2(1,1)),f.x),f.y); }
    float leafLines(){ float x=vVein.x*9.-abs(vVein.y)*1.5, w=fwidth(x); float side=(1.-smoothstep(.03,.13+w,abs(fract(x)-.5)))*(1.-smoothstep(.12,.45,w))*smoothstep(1.,.75,abs(vVein.y));
      float m=fwidth(vVein.y); return max(1.-smoothstep(.02,.09+m,abs(vVein.y)),side*.55)*(1.-smoothstep(.25,.8,m)); }\n` +
    s.fragmentShader
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
      float lines = vVein.w > .5 && vVein.w < 1.5 ? leafLines() : 0.;
      { float H = -lines*.0011; vec3 lx = dFdx(-vViewPosition), ly = dFdy(-vViewPosition), l1 = cross(ly, normal), l2 = cross(normal, lx); float ld = dot(lx, l1)*faceDirection;
        normal = normalize(abs(ld)*normal - sign(ld)*(dFdx(H)*l1 + dFdy(H)*l2)); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      if (vVein.w > .5) { float own = vVein.z, patchy = vn(vec2(vVein.x*5., vVein.y*2.) + own*40.);
        if (vVein.w < 1.5) { diffuseColor.rgb *= mix(vec3(.78,.86,.8), vec3(1.16,1.06,.84), own)*(.86 + .26*patchy); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.75,1.5,1.25) + vec3(.004,.008,.002), leafLines()*.62); diffuseColor.rgb *= 1. - .16*smoothstep(.7, 1., abs(vVein.y)); }
        else { float bands = vn(vec2(vVein.x*26. + vn(vec2(vVein.y*3., own*9.))*3., own*30.)); diffuseColor.rgb *= mix(vec3(1.), vec3(.5,.66,.55), smoothstep(.42,.68,bands)*.75*smoothstep(1.,.6,abs(vVein.y))); }
        if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.33))), .22)*1.18; }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n if (vVein.w > .5) roughnessFactor = (gl_FrontFacing ? .46 : .72) + .14*vn(vVein.xy*vec2(9., 4.) + vVein.z*20.);');
};
/** Noxdock: finds each leaf in a mesh, and where every corner of it lies on that leaf. */
export function veins(g) {
  const P = g.attributes.position,
    C = g.attributes.aCol,
    I = g.index,
    keys = new Map(),
    id = new Uint32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    const k = `${Math.round(P.getX(i) * 1500)} ${Math.round(P.getY(i) * 1500)} ${Math.round(P.getZ(i) * 1500)}`;
    if (!keys.has(k)) keys.set(k, keys.size);
    id[i] = keys.get(k);
  }
  const up = Uint32Array.from({ length: keys.size }, (_, i) => i),
    find = (x) => {
      while (up[x] !== x) x = up[x] = up[up[x]];
      return x;
    };
  for (let i = 0; i < I.count; i += 3) {
    const a = find(id[I.getX(i)]);
    up[find(id[I.getX(i + 1)])] = a;
    up[find(id[I.getX(i + 2)])] = a;
  }
  const parts = new Map();
  for (let i = 0; i < P.count; i++) {
    const k = find(id[i]);
    parts.has(k) ? parts.get(k).push(i) : parts.set(k, [i]);
  }
  const out = new Float32Array(P.count * 4);
  let n = 0;
  for (const L of parts.values()) {
    const Q = L.map((i) => [P.getX(i), P.getY(i), P.getZ(i)]),
      mid = [0, 1, 2].map((k) => Q.reduce((s, q) => s + q[k], 0) / Q.length),
      D = Q.map((q) => q.map((v, k) => v - mid[k])),
      dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      /** The direction in which the corners lie furthest apart, leaving out the one that is already known. */
      axis = (but) => {
        let v = [0.31, 0.52, 0.79];
        for (let t = 0; t < 14; t++) {
          const s = [0, 0, 0];
          for (const d of D) {
            const m = dot(d, v);
            for (let k = 0; k < 3; k++) s[k] += d[k] * m;
          }
          if (but) {
            const m = dot(s, but);
            for (let k = 0; k < 3; k++) s[k] -= but[k] * m;
          }
          const l = Math.hypot(...s) || 1;
          v = s.map((x) => x / l);
        }
        return v;
      };
    let a = axis();
    if (a[1] < 0) a = a.map((x) => -x); // the foot of a leaf is mostly its lowest end
    const b = axis(a),
      A = D.map((d) => dot(d, a)),
      B = D.map((d) => dot(d, b)),
      lo = Math.min(...A),
      len = Math.max(...A) - lo || 1,
      wide = Math.max(...B.map(Math.abs)) || 1,
      kind = C && C.getX(L[0]) > 0.5 ? 2 : (wide * 2) / len < 0.1 || L.length < 12 ? 0 : 1,
      own = (++n * 0.618) % 1;
    L.forEach((i, k) => out.set([(A[k] - lo) / len, B[k] / wide, own, kind], i * 4));
  }
  g.setAttribute('aVein', new THREE.BufferAttribute(out, 4));
  return g;
}
/* kind: 'l' light map, 'v' light stored per vertex, 'p' lit by the probe grid (people, chairs, screens) */
/* skin lets red light through, so its shadows are softer and warmer; eyeballs are darker at the lids and wet */
const skin = (s) => {
  s.vertexShader =
    'attribute float aEye; varying float vEye;\n' +
    s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vEye = aEye;');
  s.fragmentShader =
    'varying float vEye;\n' +
    s.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor*.86, .09, vEye); diffuseColor.rgb *= mix(vec3(1.), vec3(.66,.64,.64), vEye);',
      )
      .replace(
        'irradiance += gi*PI*det;',
        'vec3 dS = mix(vec3(mix(det,1.,.62), mix(det,1.,.30), mix(det,1.,.18)), vec3(1.), vEye); irradiance += gi*PI*dS;',
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
        float wr = dot(geometryNormal, directionalLights[0].direction); vec3 sc = max(vec3(0.), (vec3(wr) + vec3(.34,.11,.05))/vec3(1.34,1.11,1.05)) - max(0., wr);
        reflectedLight.directDiffuse += sc*vec3(.9,.45,.3)*diffuseColor.rgb*directionalLights[0].color*.32*(1.-vEye)*sunOn;
      #endif`,
      )
      .replace(
        '#include <lights_fragment_begin>',
        '#include <lights_fragment_begin>\n float sunOn = clamp(dot(reflectedLight.directDiffuse, vec3(1.))*4., 0., 1.);',
      );
};
export function patch(mat, kind, o = {}) {
  const own = {};
  if (kind === 'l') {
    own.lmD = { value: o.lmD };
    own.lmL = { value: o.lmL };
  }
  if (kind === 'p') own.uAC = { value: o.ac };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, own);
    const vD =
      kind === 'l'
        ? 'attribute vec2 aLM; varying vec2 vLM;'
        : kind === 'v'
          ? 'attribute vec4 aLD, aLL; varying vec3 vLD, vLL;'
          : o.ao
            ? 'attribute vec4 aAO; varying float vAO;'
            : '';
    const vC =
      kind === 'l'
        ? 'vLM = aLM;'
        : kind === 'v'
          ? `vLD = aLD.rgb*aLD.rgb*${o.range.toFixed(1)}; vLL = aLL.rgb*aLL.rgb*${o.range.toFixed(1)};`
          : o.ao
            ? 'vAO = aAO.r;'
            : '';
    s.vertexShader =
      `varying vec3 vWp; ${vD} ${o.col ? 'attribute vec4 aCol; varying vec3 vCol;' : ''} ${o.mirror ? 'varying vec4 vMir; uniform mat4 uMirM;' : ''}\n` +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vWp = (modelMatrix*vec4(transformed,1.)).xyz; ${vC} ${o.col ? 'vCol = aCol.rgb*aCol.rgb;' : ''} ${o.mirror ? 'vMir = uMirM*vec4(vWp,1.);' : ''}`,
      );
    const src =
      kind === 'l'
        ? `vec3 gD = texture2D(lmD,vLM).rgb*${RD.toFixed(1)}, gL = texture2D(lmL,vLM).rgb*${RL.toFixed(1)}; vec3 gi = gD*uDay*uDayCol + gL*uLamp*mood(vWp);`
        : kind === 'v'
          ? 'vec3 gi = vLD*uDay*uDayCol + vLL*uLamp*mood(vWp);'
          : `vec3 wn = inverseTransformDirection(geometryNormal, viewMatrix); vec3 w2 = wn*wn;
         vec3 gi = w2.x*(wn.x>0.?uAC[0]:uAC[1]) + w2.y*(wn.y>0.?uAC[2]:uAC[3]) + w2.z*(wn.z>0.?uAC[4]:uAC[5]); ${o.ao ? 'gi *= vAO*vAO*.55+.45*vAO;' : ''}`;
    s.fragmentShader =
      `varying vec3 vWp; uniform float uDay,uLamp; uniform vec3 uDayCol,uEnvPos,uBoxMin,uBoxMax; ${MOOD}
      ${kind === 'l' ? 'uniform sampler2D lmD,lmL; varying vec2 vLM;' : kind === 'v' ? 'varying vec3 vLD,vLL;' : 'uniform vec3 uAC[6];' + (o.ao ? 'varying float vAO;' : '')}
      ${o.col ? 'varying vec3 vCol;' : ''} ${o.mirror ? 'uniform sampler2D tMir; uniform float uMirOn,uMirLod; varying vec4 vMir;' : ''}\n` +
      s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>\n${o.col ? 'diffuseColor.rgb *= vCol;' : ''}`)
        .replace(
          '#include <lights_fragment_maps>',
          `
        #ifdef RE_IndirectDiffuse
          ${src}
          vec3 gN = normalize(vNormal);
          #ifdef DOUBLE_SIDED
            gN *= faceDirection;
          #endif
          vec3 up = normalize((viewMatrix*vec4(.15,.9,.42,0.)).xyz);
          float det = clamp(1. + .75*(dot(geometryNormal,up)-dot(gN,up)), .45, 1.6);
          gi += spots(vWp, inverseTransformDirection(gN, viewMatrix));
          irradiance += gi*PI*det;
          #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_PMREM)
            vec3 rv = reflect(-geometryViewDir, geometryNormal);
            rv = normalize(mix(rv, geometryNormal, pow4(material.roughness)));
            rv = inverseTransformDirection(rv, viewMatrix);
            vec3 safe = mix(vec3(1e-4), rv, step(1e-4, abs(rv)));
            vec3 far = max((uBoxMax-vWp)/safe, (uBoxMin-vWp)/safe);
            float dist = max(min(min(far.x,far.y),far.z), .05);
            vec3 box = normalize(vWp + rv*dist - uEnvPos);
            float ooc = clamp(dot(gi, vec3(.3,.59,.11))*2.6, 0., 1.25);
            vec3 spec = textureLod(envMap, envMapRotation*box, roughnessToMip(material.roughness)).rgb*envMapIntensity*ooc;
            ${
              o.mirror
                ? `if (uMirOn > .5) { vec2 mu = vMir.xy/vMir.w + (geometryNormal-gN).xy*.05; float ml = material.roughness*uMirLod*clamp(length(vViewPosition)*.0+1.,0.,1.);
              vec3 m = textureLod(tMir, mu, ml).rgb*.5 + textureLod(tMir, mu, ml+1.2).rgb*.5; spec = m*clamp(ooc*1.1,.25,1.); }`
                : ''
            }
            radiance += mix(spec, gi*det, smoothstep(.42, .85, material.roughness));   // rough surfaces reflect the light around them, not a sharp room
          #endif
        #endif`,
        );
    // the picture's alpha tells fx.js how smooth this is: 0 to .5 off for polish, .55 to .95 off for metal
    if (kind !== 'p' && !o.mirror && !o.leaf)
      s.fragmentShader = s.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        #ifdef OPAQUE
          { float gk = 1. - smoothstep(.12, .62, roughnessFactor); gl_FragColor.a = 1. - (metalnessFactor > .5 ? .55 + .4*gk : .5*gk); }
        #endif`,
      );
    if (o.leaf) leaf(s);
    if (o.vein) vein(s);
    if (o.skin) skin(s);
    if (o.extra) o.extra(s);
  };
  mat.customProgramCacheKey = () => kind + JSON.stringify([!!o.col, !!o.mirror, !!o.ao, o.range, !!o.skin, !!o.leaf, !!o.vein, !!o.extra, o.tag || 0]);
  return mat;
}

/* light probes: light from six directions on a grid, blended to wherever a person stands */
export class Probes {
  constructor(p, info) {
    this.D = p.D;
    this.L = p.L;
    this.i = info;
    this.t = new Float32Array(36);
  }
  sample(x, y, z, out, up) {
    // three.js coordinates; out = array of 6 Vector3: +x -x +y -y +z -z
    if (x > 19.72 && z < -8.05 && y > -2.5) (x = 20.2), (z = -7.2), (y = Math.min(1.8, Math.max(1, y))); // Noxdock: in the stairwell, which the model doesn't have, the light of the lobby
    if (OUT.day && (z > 0.1 || y < -0.5)) {
      // out in the street, or on the ground floor on the way there (outside.js)
      const t = Math.min(1, Math.max(0, (z + 1.2) / 1.6));
      for (let f = 0; f < 6; f++) out[f].copy(OUT.warm[f]).lerp(OUT.day[f], t);
      return;
    }
    const i = this.i,
      fx = Math.min(i.nx - 1.001, Math.max(0, (x - i.x0) / i.dx)),
      fy = Math.min(i.ny - 1.001, Math.max(0, (-z - i.y0) / i.dy));
    let k = 0;
    while (k < i.nz - 2 && y > i.z[k + 1]) k++;
    const fz = Math.min(1, Math.max(0, (y - i.z[k]) / (i.z[k + 1] - i.z[k]))),
      X = Math.floor(fx),
      Y = Math.floor(fy),
      tx = fx - X,
      ty = fy - Y;
    this.t.fill(0);
    let W = 0;
    for (let c = 0; c < 8; c++) {
      const a = c & 1,
        b = (c >> 1) & 1,
        d = (c >> 2) & 1,
        n = ((k + d) * i.ny + (Y + b)) * i.nx + X + a;
      let w = (a ? tx : 1 - tx) * (b ? ty : 1 - ty) * (d ? fz : 1 - fz);
      if (w <= 0) continue;
      let sum = 0;
      for (let j = 0; j < 18; j++) sum += this.L[n * 18 + j];
      if (sum < 0.9) w *= 0.02; // probe sits inside furniture
      W += w;
      for (let j = 0; j < 18; j++) {
        this.t[j] += w * this.D[n * 18 + j];
        this.t[j + 18] += w * this.L[n * 18 + j];
      }
    }
    if (up) return (this.up = [0, 1, 2, 18, 19, 20].map((j) => this.t[up + j] / W)); // the bare light from one side, for a floor or a wall (floors.js). 12: from above
    const dc = U.uDayCol.value,
      day = U.uDay.value,
      lamp = U.uLamp.value,
      m = moodAt(x, z, (this.m ??= new THREE.Vector3())),
      map = [0, 1, 4, 5, 3, 2]; // blender +x -x +y -y +z -z -> three
    for (let f = 0; f < 6; f++) {
      const s = map[f] * 3,
        l = s + 18;
      out[f].set(
        (this.t[s] * day * dc.r + this.t[l] * lamp * m.x) / W,
        (this.t[s + 1] * day * dc.g + this.t[l + 1] * lamp * m.y) / W,
        (this.t[s + 2] * day * dc.b + this.t[l + 2] * lamp * m.z) / W,
      );
    }
    return out;
  }
}
export const cube6 = () => Array.from({ length: 6 }, () => new THREE.Vector3(0.4, 0.4, 0.4));
