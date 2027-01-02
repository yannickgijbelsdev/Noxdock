// Noxdock: a character of your own. It is a body (the clothes) and a head (the face and the hair) of the people in site/people, each part
// in a colour you choose, with a beard and glasses if you like. The whole look is written in one word, its id, so that the office can go
// on treating it like any other person: Male_Adult_02+Male_Adult_08#skin,hair,top,low,shoe,beard,glasses (a colour is 6 hex figures or
// nothing). Which part of a picture is skin, hair or cloth comes from tools/office_masks.py. Written for Noxdock.
import * as THREE from 'three';

const HEX = /^[0-9a-f]{6}$/,
  PARTS = ['skin', 'hair', 'top', 'low', 'shoe'];
export const BEARDS = 5, // none, stubble, moustache, goatee, short beard, full beard
  GLASSES = 4; // none, round, square, large, sunglasses
export const sexOf = (id) => (id.includes('Female') ? 'f' : 'm');

/** From what Noxdock keeps ({ body, head, skin, ... }) to the id. ok: whether there is a person with that name. */
export function idOf(look, ok) {
  if (!look || !ok(look.body)) return null;
  const head = ok(look.head) && sexOf(look.head) === sexOf(look.body) ? look.head : look.body,
    hex = (v) => (HEX.test(String(v || '').replace('#', '').toLowerCase()) ? String(v).replace('#', '').toLowerCase() : ''),
    n = (v, max) => (Number.isInteger(v) && v > 0 && v <= max ? v : 0),
    own = [...PARTS.map((k) => hex(look[k])), n(look.beard, BEARDS), n(look.glasses, GLASSES)];
  return look.body + (head !== look.body ? '+' + head : '') + (own.some(Boolean) ? '#' + own.join(',') : '');
}
const read = new Map();
export function parse(id) {
  let p = read.get(id);
  if (p) return p;
  const [who, own = ''] = id.split('#'),
    [body, head = body] = who.split('+'),
    v = own.split(',');
  p = { body, head, who, mixed: head !== body, own: !!own };
  PARTS.forEach((k, i) => (p[k] = HEX.test(v[i] || '') ? v[i] : ''));
  p.beard = +v[5] || 0;
  p.glasses = +v[6] || 0;
  if (read.size > 300) read.clear();
  read.set(id, p);
  return p;
}
/** The body of one person with the head of another: everybody of the same sex has the same bones. The neckline stays that of the body. */
export function mix(a, b, clone) {
  const scene = clone(a.scene),
    from = clone(b.scene),
    bones = {},
    t = { ...a.t };
  for (const k of ['head', 'headN', 'headR', 'headP', 'opacity', 'opacityN']) {
    if (k in t && k !== 'opacity' && k !== 'opacityN') t[k.replace('head', 'bust')] = t[k];
    delete t[k];
    if (b.t[k]) t[k] = b.t[k];
  }
  let holder = null;
  scene.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  const gone = [];
  scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    holder ??= o.parent;
    if (o.material.name === 'opacity') gone.push(o);
    if (o.material.name === 'head') (o.material = o.material.clone()).name = 'bust';
  });
  for (const o of gone) o.removeFromParent();
  const add = [];
  from.traverse((o) => {
    if (o.isSkinnedMesh && o.material.name !== 'body') add.push(o);
  });
  for (const o of add) {
    const sk = new THREE.Skeleton(
      o.skeleton.bones.map((x) => bones[x.name]),
      o.skeleton.boneInverses,
    );
    holder.add(o);
    o.bind(sk, o.bindMatrix);
  }
  return { scene, t };
}
/** Where the neck is cut, in the body's own measure. */
export function neck(mesh) {
  const at = (n) => {
    const i = mesh.skeleton.bones.findIndex((b) => b.name === n);
    return new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(mesh.skeleton.boneInverses[i]).invert());
  };
  const a = at('Bip01_Neck'),
    b = at('Bip01_Head');
  return { a, up: b.clone().sub(a).normalize(), h: a.distanceTo(b) };
}

const lin = (hex) => new THREE.Color().setHex(parseInt(hex, 16), THREE.SRGBColorSpace),
  v4 = (hex) => {
    if (!hex) return new THREE.Vector4();
    const c = lin(hex);
    return new THREE.Vector4(c.r, c.g, c.b, 1);
  },
  v3 = (a) => new THREE.Vector3(...(a || [0.2, 0.2, 0.2]).map((x) => Math.max(0.004, x)));
/** How one part of a person is coloured in: what to give to patch(). Nothing for a person as they are. */
export function colours(id, part, t, parts, cut) {
  const p = parse(id);
  if (!p.own && !p.mixed) return {};
  const B = parts[p.body] || {},
    H = parts[p.head] || {},
    bust = part === 'bust',
    me = bust ? B.head : part === 'body' ? B.body : H.head,
    skin = p.skin ? v4(p.skin) : p.mixed ? new THREE.Vector4(...(H.head?.skin || [0.5, 0.25, 0.15]), 1) : new THREE.Vector4(),
    u = {
      kPart: { value: t[(part === 'opacity' ? 'head' : part) + 'P'] || null },
      kSkin: { value: skin },
      kSkin0: { value: v3(me?.skin) },
      kA: { value: v4(part === 'body' ? p.top : p.hair) },
      kA0: { value: v3(part === 'body' ? me?.top : part === 'opacity' ? me?.strand || me?.hair : me?.hair) },
      kB: { value: v4(p.low) },
      kB0: { value: v3(me?.low) },
      kC: { value: v4(p.shoe) },
      kC0: { value: v3(me?.shoe) },
      kBeard: { value: bust ? 0 : p.beard },
      kBeardC: { value: p.hair ? v3(lin(p.hair).toArray()) : v3(H.head?.hair) },
      kCut: { value: cut ? new THREE.Vector4(cut.up.x, cut.up.y, cut.up.z, cut.a.dot(cut.up) + cut.h * 0.42) : new THREE.Vector4() },
    },
    kind = part + (p.mixed ? 'x' : '') + (p.beard && part === 'head' ? 'b' : '');
  return {
    tag: kind,
    extra(s) {
      Object.assign(s.uniforms, u);
      if (cut && part !== 'body') {
        s.vertexShader = 'varying vec3 kPos;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n kPos = position;');
      }
      const face = part === 'head' || bust,
        code = part === 'opacity'
          ? 'float lash = smoothstep(.0,.012,max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))); k1 = mix(k1, dye(k1,kA0,kA.rgb)*.8, kA.a*lash);'
          : part === 'body'
            ? 'vec3 m = texture2D(kPart,vMapUv).rgb; float sh = clamp(1.-m.r-m.g-m.b,0.,1.); k1 = mix(k1, pow(max(k1,vec3(.0005))/kSkin0,vec3(.5))*kSkin.rgb, kSkin.a*m.r); k1 = mix(k1, dye(k1,kA0,kA.rgb), kA.a*m.g); k1 = mix(k1, dye(k1,kB0,kB.rgb), kB.a*m.b); k1 = mix(k1, dye(k1,kC0,kC.rgb), kC.a*sh);'
            : `vec3 m = texture2D(kPart,vMapUv).rgb; vec3 was = k1; k1 = mix(k1, pow(max(k1,vec3(.0005))/kSkin0,vec3(.72))*kSkin.rgb, kSkin.a*m.r); k1 = mix(k1, dye(was,kA0,kA.rgb)*.8, kA.a*m.g);
               ${p.beard && !bust ? `vec2 f = vec2(abs(vMapUv.x-.5), 1.-vMapUv.y); // the same place on every face
               float hairs = .55*fine(vMapUv*vec2(520.,170.)+fine(vMapUv*60.)*3.)+.45*fine(vMapUv*vec2(900.,300.)+7.), edge = fine(vMapUv*130.)*.016-.008;
               float lips = 1.-smoothstep(.8,1.15,length((f-vec2(0.,.405))/vec2(.056,.021)));
               float stache = smoothstep(.088,.07,f.x+edge)*smoothstep(.358,.372,f.y+edge+f.x*.05)*smoothstep(.412,.398,f.y-f.x*.28);
               float chin = smoothstep(1.06,.9,length((f-vec2(0.,.46))/vec2(.088,.092))+edge*8.)*smoothstep(.418,.432,f.y+f.x*.15+edge);
               float ring = smoothstep(.012,.0,abs(f.x-.072)-.008+edge*.5)*smoothstep(.375,.39,f.y)*smoothstep(.47,.44,f.y);
               float jaw = smoothstep(.0,.03,f.y-(.415-smoothstep(.085,.2,f.x)*.105)+edge)*smoothstep(.555,.52,f.y+edge)*smoothstep(.235,.215,f.x+edge);
               float all1 = max(max(stache,chin),max(jaw,ring)), where1 = kBeard<1.5?all1*.5:kBeard<2.5?stache:kBeard<3.5?max(max(stache,ring),chin):kBeard<4.5?all1*.8:all1;
               where1 *= 1.-lips; float dens = kBeard<1.5?smoothstep(.45,.8,hairs):mix(smoothstep(.2,.55,hairs),1.,kBeard>4.5?.75:.5);
               k1 = mix(k1, kBeardC*(.45+1.1*hairs), clamp(where1*dens,0.,1.)*.93);` : ''}`,
        clip = cut && (face || part === 'opacity')
          ? bust
            ? 'if(dot(kPos,kCut.xyz)>kCut.w+1.1) discard;'
            : part === 'head'
              ? 'if(dot(kPos,kCut.xyz)<kCut.w && vMapUv.y<.5 && texture2D(kPart,vMapUv).r>.4) discard;'
              : ''
          : '';
      s.fragmentShader =
        `uniform sampler2D kPart; uniform vec4 kSkin,kA,kB,kC,kCut; uniform vec3 kSkin0,kA0,kB0,kC0,kBeardC; uniform float kBeard; ${cut && part !== 'body' ? 'varying vec3 kPos;' : ''}
        float lum1(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
        // keep the folds and the weave, not the old colour
        vec3 dye(vec3 c, vec3 was, vec3 to){ float l=clamp(pow(lum1(c)/lum1(was)+.02,.8),.12,2.1); return to*l; }
        float hash1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float fine(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash1(i),hash1(i+vec2(1.,0.)),f.x),mix(hash1(i+vec2(0.,1.)),hash1(i+1.),f.x),f.y); }
        ` + s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n { ${clip} vec3 k1 = diffuseColor.rgb; ${code} diffuseColor.rgb = k1; }`);
    },
  };
}

/** Glasses, made to the eyes of this face. model: the person as it came from the file, in its first position. Returns what hangs on the head. */
export function glasses(kind, B, patch) {
  const head = B.Head,
    at = (b) => head.worldToLocal(b.getWorldPosition(new THREE.Vector3())),
    l = at(B.LEye),
    r = at(B.REye),
    x = l.clone().sub(r).normalize(),
    up = head.worldToLocal(head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1, 0))).normalize();
  up.addScaledVector(x, -up.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, up),
    g = new THREE.Group(),
    cm = l.distanceTo(r) / 6.3,
    dark = kind === 4,
    frame = patch(new THREE.MeshStandardMaterial({ color: kind === 1 ? 0x8a6a3a : 0x0c0d10, metalness: kind === 1 ? 0.9 : 0.05, roughness: 0.32 })),
    lens = patch(new THREE.MeshStandardMaterial({ color: dark ? 0x07080a : 0xbfd4e6, roughness: 0.06, metalness: 0, transparent: true, opacity: dark ? 0.9 : 0.1, depthWrite: false })),
    size = [null, [2.25, 2.1, 2.1], [2.55, 1.75, 0.75], [2.85, 2.35, 1.5], [2.95, 2.15, 1.1]][kind],
    thick = kind === 1 ? 0.1 : 0.2;
  const shape = (w, h, q) => {
    const s = new THREE.Shape();
    s.moveTo(-w + q, -h);
    s.lineTo(w - q, -h);
    s.quadraticCurveTo(w, -h, w, -h + q);
    s.lineTo(w, h - q);
    s.quadraticCurveTo(w, h, w - q, h);
    s.lineTo(-w + q, h);
    s.quadraticCurveTo(-w, h, -w, h - q);
    s.lineTo(-w, -h + q);
    s.quadraticCurveTo(-w, -h, -w + q, -h);
    return s;
  };
  const put = (geo, mat) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = mat === frame;
      g.add(m);
      return m;
    },
    bar = (a, b, w) => {
      const d = b.clone().sub(a),
        m = put(new THREE.CylinderGeometry(w, w, d.length(), 6), frame);
      m.position.copy(a).addScaledVector(d, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    },
    V = (a, b, c) => new THREE.Vector3(a, b, c),
    [w, h, q] = size,
    eye = 3.3;
  for (const s of [1, -1]) {
    const rim = shape(w + thick, h + thick, q + thick);
    rim.holes.push(shape(w, h, q));
    put(new THREE.ExtrudeGeometry(rim, { depth: 0.22, bevelEnabled: false, curveSegments: 8 }), frame).position.set(s * eye, 0, 0);
    put(new THREE.ShapeGeometry(shape(w, h, q), 8), lens).position.set(s * eye, 0, 0.12);
    bar(V(s * (eye + w), h * 0.45, 0.1), V(s * 7.0, h * 0.45, -1.2), 0.13);
    bar(V(s * 7.0, h * 0.45, -1.2), V(s * 7.45, 0.1, -9.2), 0.12);
  }
  bar(V(-(eye - w), h * 0.25, 0.1), V(eye - w, h * 0.25, 0.1), kind === 1 ? 0.1 : 0.16);
  const mid = l.add(r).multiplyScalar(0.5);
  g.position.copy(mid).addScaledVector(z, 2.55 * cm).addScaledVector(up, -0.15 * cm);
  g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
  g.scale.setScalar(cm);
  head.add(g);
  g.userData.mats = [frame, lens];
  return g;
}
