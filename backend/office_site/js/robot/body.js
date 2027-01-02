// The body of the humanoid robot: Apptronik Apollo's parts and real joints (Apache 2.0, see LICENSES.md).
// Hands and feet are given a place in the room, and the joints are solved to reach it, each within its limits.
import * as THREE from 'three';
import { patch, cube6 } from '../core.js';
const V = THREE.Vector3,
  Q = THREE.Quaternion,
  clamp = THREE.MathUtils.clamp,
  X = new V(),
  Y = new V(),
  E = new V(),
  A = new V(),
  q1 = new Q(),
  q2 = new Q(),
  P0 = new V(),
  ERR = new Float64Array(6);

/** All parts that share a material, joined into one skinned mesh: each point follows the one link it belongs to. */
function merge(parts, { buf, at }, bone) {
  const n = parts.reduce((a, e) => a + e.n, 0),
    p = new Float32Array(n * 3),
    nor = new Int8Array(n * 4),
    ao = new Uint8Array(n * 4),
    si = new Uint8Array(n * 4),
    sw = new Uint8Array(n * 4),
    near = [],
    far = [];
  let o = 0;
  for (const e of parts) {
    const q = new Uint16Array(buf, at + e.pos, e.n * 4),
      s = new Int8Array(buf, at + e.nrm, e.n * 4),
      b = bone.get(e.link);
    for (let i = 0; i < e.n; i++) {
      const j = o + i;
      for (let k = 0; k < 3; k++) {
        p[j * 3 + k] = e.lo[k] + (e.sp[k] * q[i * 4 + k]) / 65535;
        nor[j * 4 + k] = s[i * 4 + k];
      }
      ao[j * 4] = Math.max(0, s[i * 4 + 3]) * 2;
      si[j * 4] = b;
      sw[j * 4] = 255;
    }
    for (const i of new Uint16Array(buf, at + e.idx, e.ic)) near.push(i + o);
    for (const i of new Uint16Array(buf, at + e.far, e.fc)) far.push(i + o);
    o += e.n;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('aAO', new THREE.BufferAttribute(ao, 4, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array([...near, ...far].length ? near.concat(far) : [0, 0, 0]), 1));
  g.setDrawRange(0, near.length);
  g.boundingSphere = new THREE.Sphere(new V(0, 0.9, 0), 1.3);
  g.boundingBox = new THREE.Box3(new V(-1, 0, -1), new V(1, 1.9, 1));
  g.userData = { near: near.length, far: far.length };
  return g;
}
const LEG = ['hip_ie', 'hip_aa', 'hip_fe', 'knee_fe', 'ankle_ie', 'ankle_pd'],
  ARM = ['shoulder_aa', 'shoulder_ie', 'shoulder_fe', 'elbow_fe', 'wrist_roll', 'wrist_yaw', 'wrist_pitch'];

export class Body {
  constructor(json, scene) {
    this.root = new THREE.Group(); // on the floor, facing +z
    this.pelvis = new THREE.Group();
    this.root.add(this.pelvis);
    const turn = new THREE.Group(); // the model has x ahead, y to the left and z up
    turn.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V(0, 0, 1), new V(1, 0, 0), new V(0, 1, 0)));
    this.pelvis.add(turn);
    this.ac = cube6();
    this.col = [];
    this.eq = [];
    this.L = {};
    this.J = {};
    for (const l of json.links) {
      const g = new THREE.Group();
      g.name = l.name;
      if (l.parent) g.position.fromArray(l.p);
      g.quaternion.fromArray(l.q);
      (l.parent ? this.L[l.parent] : turn).add(g);
      this.L[l.name] = g;
      if (l.joint) this.J[l.joint] = { g, rest: g.quaternion.clone(), axis: new V(...l.axis), lo: l.range[0], hi: l.range[1], v: 0, home: 0 };
    }
    const M = (k, o) => patch(new THREE.MeshPhysicalMaterial(o), 'p', { ac: this.ac, ao: true, key: 'bot' + k });
    this.mats = {
      shell: M('s', { color: 0xe7e5df, roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.25 }),
      dark: M('d', { color: 0x1d2022, roughness: 0.52, metalness: 0.15 }),
      metal: M('m', { color: 0x8a8f92, roughness: 0.36, metalness: 0.85 }),
      visor: M('v', { color: 0x050607, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04 }),
    };
    const bones = json.links.map((l) => this.L[l.name]),
      bone = new Map(json.links.map((l, i) => [l.name, i])),
      skel = new THREE.Skeleton(
        bones,
        bones.map(() => new THREE.Matrix4()),
      );
    this.meshes = Object.entries(this.mats).map(([k, mat]) => {
      const g = merge(
          json.meshes.filter((e) => e.mat === k),
          json,
          bone,
        ),
        m = new THREE.SkinnedMesh(g, mat),
        light = () => g.setDrawRange(g.userData.near, g.userData.far),
        full = () => g.setDrawRange(0, g.userData.near);
      this.root.add(m);
      m.bind(skel, new THREE.Matrix4());
      m.boundingSphere = g.boundingSphere;
      m.castShadow = m.receiveShadow = true;
      // shadows, the reflection in the floor and a robot across the room use the lighter shape
      m.onBeforeShadow = light;
      m.onAfterShadow = full;
      m.onBeforeRender = (r, s, cam) => (cam.position.y < 0 || cam.position.distanceTo(this.root.position) > 9 ? light() : full());
      m.onAfterRender = full;
      return m;
    });
    this.arm = {};
    this.leg = {};
    for (const s of ['l', 'r']) {
      this.arm[s] = { j: ARM.map((n) => this.J[`${s}_${n}`]), end: this.L[s + '_wrist_pitch_link'] };
      this.leg[s] = { j: LEG.map((n) => this.J[`${s}_${n}`]), end: this.L[s + '_foot_link'] };
    }
    scene.add(this.root);
    this.eyes(json);
    for (let i = 0; i < 8; i++) this.col.push(new Float32Array(6));
    for (let i = 0; i < 8; i++) this.eq.push(new Float64Array(9));
  }
  /** Two soft lights behind the face plate. */
  eyes(json) {
    const h = new THREE.Group(),
      face = this.L.neck_pitch_link,
      m = (this.eye = new THREE.MeshStandardMaterial({ color: 0x020303, emissive: 0x9fe8ff, emissiveIntensity: 2.2, roughness: 0.3 }));
    h.quaternion.set(0, 0.344479, 0, 0.938794);
    face.add(h);
    this.root.updateMatrixWorld(true);
    const e = json.meshes.find((x) => x.mat === 'visor'),
      glass = new THREE.Mesh(merge([e], json, new Map([[e.link, 0]])), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    glass.geometry.boundingSphere = glass.geometry.boundingBox = null;
    this.L[e.link].add(glass);
    glass.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(),
      dir = new V(-1, 0, 0).transformDirection(h.matrixWorld);
    for (const y of [-0.031, 0.031]) {
      ray.set(h.localToWorld(new V(0.4, y, 0.03)), dir);
      const hit = ray.intersectObject(glass, false)[0];
      if (!hit) continue;
      const o = new THREE.Mesh(new THREE.TorusGeometry(0.0085, 0.0021, 8, 28).rotateY(Math.PI / 2), m);
      o.position.copy(h.worldToLocal(hit.point.clone())).x += 0.0008;
      h.add(o);
    }
    glass.removeFromParent();
    glass.geometry.dispose();
  }
  set(name, v) {
    const j = this.J[name];
    this.turn(j, v);
  }
  turn(j, v) {
    j.v = clamp(v, j.lo, j.hi);
    j.g.quaternion.copy(j.rest).multiply(q1.setFromAxisAngle(j.axis, j.v));
  }
  /**
   * Solves a limb so that a point fixed to its end reaches a place, and the end faces a direction.
   * Damped least squares, starting from the last pose, so the joints move smoothly from frame to frame.
   */
  reach(limb, at, face, tip = null, { turnW = 0.25, steps = 6, home = 0.02 } = {}) {
    const J = limb.j,
      n = J.length,
      p = P0,
      col = this.col,
      M = this.eq,
      e = ERR;
    let stuck = 0; // joints at their limit; the others make up for them
    for (let k = 0; k < steps; k++) {
      J[0].g.parent.updateWorldMatrix(true, false);
      J[0].g.updateMatrixWorld(true);
      p.copy(tip || A.set(0, 0, 0)).applyMatrix4(limb.end.matrixWorld);
      e.fill(0);
      E.subVectors(at, p).clampLength(0, 0.15);
      e[0] = E.x;
      e[1] = E.y;
      e[2] = E.z;
      if (face) {
        limb.end.getWorldQuaternion(q2);
        q1.copy(face).multiply(q2.invert());
        if (q1.w < 0) q1.set(-q1.x, -q1.y, -q1.z, -q1.w);
        e[3] = clamp(q1.x * 2, -0.6, 0.6) * turnW;
        e[4] = clamp(q1.y * 2, -0.6, 0.6) * turnW;
        e[5] = clamp(q1.z * 2, -0.6, 0.6) * turnW;
      }
      for (let i = 0; i < n; i++) {
        const j = J[i];
        X.copy(j.axis).transformDirection(j.g.matrixWorld);
        Y.setFromMatrixPosition(j.g.matrixWorld);
        E.subVectors(p, Y).crossVectors(X, E);
        const c = col[i];
        if (stuck & (1 << i)) {
          c.fill(0);
          continue;
        }
        const w = face ? turnW : 0;
        c[0] = E.x;
        c[1] = E.y;
        c[2] = E.z;
        c[3] = X.x * w;
        c[4] = X.y * w;
        c[5] = X.z * w;
      }
      // (J^T J + damping) d = J^T e, with a gentle pull towards a relaxed pose
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          let s = a === b ? 0.0004 + home * home : 0;
          for (let r = 0; r < 6; r++) s += col[a][r] * col[b][r];
          M[a][b] = s;
        }
        let s = home * home * (J[a].home - J[a].v);
        for (let r = 0; r < 6; r++) s += col[a][r] * e[r];
        M[a][n] = s;
      }
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          const f = M[b][a] / M[a][a];
          for (let c = a; c <= n; c++) M[b][c] -= f * M[a][c];
        }
      }
      for (let a = n - 1; a >= 0; a--) {
        for (let b = a + 1; b < n; b++) M[a][n] -= M[a][b] * M[b][n];
        M[a][n] /= M[a][a];
      }
      for (let a = 0; a < n; a++) {
        const j = J[a],
          v = stuck & (1 << a) ? j.v : j.v + clamp(M[a][n], -0.5, 0.5);
        if (v < j.lo - 1e-4 || v > j.hi + 1e-4) stuck |= 1 << a;
        this.turn(j, v);
      }
    }
    J[0].g.updateMatrixWorld(true);
    return p.copy(tip || A.set(0, 0, 0)).applyMatrix4(limb.end.matrixWorld).distanceTo(at);
  }
  grip(s, k, thumb = k) {
    for (let i = 0; i < 4; i++) {
      this.set(`${s}_finger${i}a`, 0.95 * k);
      this.set(`${s}_finger${i}b`, 0.35 + 0.75 * k);
    }
    this.set(s + '_thumb', thumb);
  }
}
