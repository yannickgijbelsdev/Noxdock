// People: Microsoft Rocketbox avatars (MIT) with their own motion capture, plus hand, head and blink corrections on top.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { getPack, tex, patch, cube6, U } from './core.js';
import { parse, mix, neck, colours, glasses } from './look.js';

const V = THREE.Vector3,
  Q = THREE.Quaternion;
const v1 = new V(),
  v2 = new V(),
  v3 = new V(),
  v4 = new V(),
  v5 = new V(),
  q1 = new Q(),
  q2 = new Q(),
  q3 = new Q(),
  m1 = new THREE.Matrix4();
export const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt); // frame-rate independent easing
export const wrap = (a) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

/** g: men or women. buf: the packed file, at: where their numbers start in it. Everything is copied, so the file can go. */
function buildClips(g, buf, at) {
  const out = {};
  for (const [name, c] of Object.entries(g.clips)) {
    const n = c.n,
      times = new Float32Array(n),
      k = c.keep.length,
      raw = new Int16Array(buf, at + c.q, n * k * 4),
      tracks = [];
    for (let i = 0; i < n; i++) times[i] = (i * c.dur) / (n - 1);
    c.keep.forEach((b, j) => {
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) for (let x = 0; x < 4; x++) a[i * 4 + x] = raw[(i * k + j) * 4 + x] / 32767;
      tracks.push(new THREE.QuaternionKeyframeTrack(g.bones[b] + '.quaternion', times, a));
    });
    for (const [b, q] of Object.entries(c.cons))
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          g.bones[b] + '.quaternion',
          [0],
          q.map((x) => x / 32767),
        ),
      );
    tracks.push(new THREE.VectorKeyframeTrack('Bip01.position', times, new Float32Array(buf.slice(at + c.p, at + c.p + n * 12))));
    const clip = new THREE.AnimationClip(name, c.dur, tracks);
    out[name] = { clip, ...c, root: c.r !== undefined ? new Float32Array(buf.slice(at + c.r, at + c.r + n * 12)) : null };
  }
  return out;
}

const MAPS = { repeat: false, aniso: 8 },
  COLS = { ...MAPS, srgb: true };
/** One person: the body from its file, and the pictures of skin, clothes and hair. */
async function loadLook(id, base, onBytes) {
  const r = await fetch(`${base}people/${id}.glb`);
  if (!r.ok) throw new Error(id + ' ' + r.status);
  const g = await new GLTFLoader().parseAsync(await r.arrayBuffer(), ''),
    parts = new Set(),
    t = {},
    get = async (k, f, q) => {
      t[k] = await tex(`${base}people/${id}_${f}.webp`, q);
      onBytes?.(1.2e5);
    };
  onBytes?.(3e5);
  g.scene.traverse((x) => {
    if (x.isMesh) parts.add(x.material.name);
  });
  const jobs = [];
  for (const n of parts) {
    if (n === 'opacity') jobs.push(get(n, n, COLS));
    else {
      jobs.push(get(n, n + '_color', COLS), get(n + 'N', n + '_normal', MAPS));
      if (n === 'body' || n === 'head') jobs.push(get(n + 'R', n + '_specular', MAPS));
    }
  }
  const done = await Promise.allSettled(jobs),
    bad = done.find((x) => x.status === 'rejected');
  if (bad) {
    for (const k in t) t[k].dispose();
    throw bad.reason;
  }
  // mark the eyeballs by the bones that move them, so they can be shaded wet instead of like skin
  g.scene.traverse((x) => {
    if (!x.isSkinnedMesh || x.material.name !== 'head') return;
    const eye = new Set(x.skeleton.bones.flatMap((b, i) => (/(^|_)[LR]Eye$/.test(b.name) ? [i] : []))),
      si = x.geometry.attributes.skinIndex,
      sw = x.geometry.attributes.skinWeight,
      e = new Float32Array(si.count);
    for (let i = 0; i < si.count; i++)
      for (let k = 0; k < 4; k++) if (eye.has(si.getComponent(i, k)) && sw.getComponent(i, k) > 0.5) e[i] = 1;
    x.geometry.setAttribute('aEye', new THREE.BufferAttribute(e, 1));
  });
  return { scene: g.scene, t };
}
/** The movements, and the looks that are in memory. More looks can come at any time; the ones nobody uses are thrown out again. */
class People {
  constructor(clips, base) {
    this.clips = clips;
    this.base = base;
    this.avatars = {};
    this.coming = new Map();
    this.at = {}; // when a look was last asked for
    this.n = 0;
    this.warm = null; // main.js: sends a picture to the graphics card, one per frame
  }
  /** What is really fetched, once per person: the body, the head and, for a look with colours, where the skin, hair and clothes are. */
  once(key, get) {
    this.raw ??= new Map();
    if (!this.raw.has(key)) {
      const x = get();
      this.raw.set(key, x);
      x.catch(() => this.raw.delete(key));
    }
    return this.raw.get(key);
  }
  async made(id, onBytes) {
    const p = parse(id),
      who = [...new Set([p.body, p.head])],
      warm = async (x) => {
        if (!x.warm) await this.warm?.(Object.values(x.t));
        x.warm = true;
        return x;
      },
      got = await Promise.all(who.map((x) => this.once(x, () => loadLook(x, this.base, onBytes)).then(warm)));
    if (!p.own && !p.mixed) return got[0];
    this.parts ??= await fetch(`${this.base}people/parts.json`).then((r) => r.json());
    const where = await Promise.all(who.map((x) => this.once(x + ' parts', async () => ({ t: { bodyP: await tex(`${this.base}people/${x}_body_part.webp`, MAPS), headP: await tex(`${this.base}people/${x}_head_part.webp`, MAPS) } })))),
      [a, b] = got.map((x, i) => ({ scene: x.scene, t: { ...x.t, ...where[i].t } }));
    return b ? mix(a, b, cloneSkinned) : a;
  }
  has(id) {
    return !!this.avatars[id];
  }
  /** Fetches a look. Resolves to true once it can be used, to false if it can't be had. */
  load(id, onBytes) {
    this.at[id] = ++this.n;
    if (this.has(id)) return Promise.resolve(true);
    if (!this.coming.has(id))
      this.coming.set(
        id,
        this.made(id, onBytes)
          .then((a) => {
            this.avatars[id] = a;
            return true;
          })
          .catch((e) => {
            console.warn('No picture of', id, e.message);
            return false;
          })
          .finally(() => this.coming.delete(id)),
      );
    return this.coming.get(id);
  }
  /** Frees looks that nobody has, oldest first, and leaves a few spare ones for whoever comes in next. */
  trim(used, spare = 4) {
    const idle = Object.keys(this.avatars)
      .filter((id) => !used.has(id))
      .sort((a, b) => (this.at[b] || 0) - (this.at[a] || 0));
    for (const id of idle.slice(spare)) delete this.avatars[id];
    if (this.coming.size) return;
    const need = new Set(Object.keys(this.avatars).flatMap((id) => [parse(id).body, parse(id).head]));
    for (const [key, x] of this.raw || [])
      if (!need.has(key.split(' ')[0])) {
        this.raw.delete(key);
        x.then((a) => {
          for (const k in a.t) a.t[k].dispose();
          a.scene?.traverse((o) => {
            if (o.isMesh) (o.geometry.dispose(), o.material.dispose());
          });
        }).catch(() => {});
      }
  }
}
export async function loadPeople(ids, onBytes, base = '') {
  const c = await getPack(base + 'clips.bin', onBytes),
    of = (g) => buildClips(c[g], c.buf, c.at + c[g].data),
    lib = new People({ m: of('m'), f: of('f') }, base),
    ok = await Promise.all(ids.map((id) => lib.load(id, onBytes)));
  if (!ok.some(Boolean)) throw new Error('No people');
  return lib;
}

/** What somebody does instead while play.bin isn't there yet: an everyday movement for each in it. */
export const STAND_IN = { dance: 'idle2', dance2: 'idle2', dance3: 'idle', cheer: 'wave', cheer2: 'wave', clap: 'nod', laugh: 'talk2', laugh2: 'talk', talkFun: 'talk', listenFun: 'listen', stretch: 'look', yawn: 'idle2', photo: 'phone', sofaYawn: 'sofa2', sofaLook: 'sofa' };
export function lendClips(lib) {
  for (const L of Object.values(lib.clips))
    // a clip of its own with the same numbers: one that fades out and in at once would stand still
    for (const [n, as] of Object.entries(STAND_IN)) L[n] ??= { ...L[as], clip: new THREE.AnimationClip(n, L[as].clip.duration, L[as].clip.tracks) };
}
/** Movements that only the off-duty office needs; kept in a file of their own. */
export async function addClips(lib, url = 'play.bin', onBytes) {
  const j = await getPack(url, onBytes);
  for (const g of ['m', 'f']) Object.assign(lib.clips[g], buildClips(j[g], j.buf, j.at + j[g].data));
}

const EYE = ['LEyeBlinkTop', 'REyeBlinkTop'];
const sex = (id) => (id.includes('Female') ? 'f' : 'm');
export class Person {
  constructor(lib, id, scene, probes) {
    this.lib = lib;
    this.probes = probes;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.ac = cube6();
    this.cur = null;
    this.yaw = 0;
    this.pos = this.root.position;
    this.ik = 0;
    this.ikT = 0;
    this.lookW = 0;
    this.lookT = 0;
    this.look = new V();
    this.lookS = new V();
    this.blink = Math.random() * 4;
    this.seed = Math.random() * 100;
    this.t = this.seed;
    this.burst = 1;
    this._bQ = null;
    this.dress(id);
  }
  /** Whether the look can change now without a jump: not on the way into a chair, and nothing holds the hands or feet. */
  can(id) {
    return !this.mv && !this.hook && !(this.due && sex(id) !== this.g); // men and women have their own way of sitting down
  }
  /** Becomes another person who goes on with exactly what this one was doing. */
  wear(id) {
    const old = this.mdl,
      B = this.B,
      m = this.meshes,
      c = this.cur,
      x = c && this.act[c],
      k = x ? x.time / this.C[c].dur : 0,
      rate = x ? x.timeScale : 1,
      loop = !x || x.loop === THREE.LoopRepeat;
    this.mixer.stopAllAction();
    this.bare();
    this.dress(id);
    for (const s of ['L_Hand', 'R_Hand']) for (const o of [...B[s].children]) if (!o.isBone) this.B[s].add(o); // a mug stays in the hand
    old.removeFromParent();
    for (const o of m) {
      o.material.dispose();
      o.skeleton?.dispose();
    }
    this.cur = null;
    if (c) this.play(c, { fade: 0, at: Math.min(k, 1), rate, loop });
  }
  bare() {
    for (const m of this.worn?.userData.mats || []) m.dispose();
    this.worn?.traverse((o) => o.geometry?.dispose());
    this.worn?.removeFromParent();
    this.worn = null;
  }
  dress(id) {
    const a = this.lib.avatars[id],
      mdl = cloneSkinned(a.scene),
      t = a.t;
    this.g = sex(id);
    this.C = this.lib.clips[this.g];
    mdl.scale.setScalar(0.01);
    this.root.add(mdl);
    this.mdl = mdl;
    this.B = {};
    this.meshes = [];
    this._f = null;
    this._bQ = null;
    const own = parse(id);
    let cut = null;
    if (own.mixed) mdl.traverse((o) => (cut ??= o.isSkinnedMesh ? neck(o) : null));
    mdl.traverse((o) => {
      if (o.isBone) this.B[o.name.replace('Bip01_', '')] = o;
      if (o.isSkinnedMesh) {
        const n = o.material.name;
        let m;
        if (n === 'opacity' || n === 'glasses')
          m = new THREE.MeshPhysicalMaterial({
            map: t[n],
            roughness: 0.8,
            specularIntensity: 0.18,
            envMapIntensity: 0.3,
            side: THREE.DoubleSide,
            alphaTest: 0.36,
            alphaToCoverage: true,
          });
        else if (n === 'head' || n === 'bust')
          m = new THREE.MeshPhysicalMaterial({
            map: t[n],
            normalMap: t[n + 'N'],
            roughnessMap: t[n + 'R'],
            roughness: 0.82,
            sheen: 0.35,
            sheenColor: new THREE.Color(0.5, 0.22, 0.15),
            sheenRoughness: 0.55,
            specularIntensity: 0.7,
          });
        else m = new THREE.MeshStandardMaterial({ map: t[n], normalMap: t[n + 'N'], roughnessMap: t[n + 'R'] || null, roughness: t[n + 'R'] ? 1 : 0.62 });
        o.material = patch(m, 'p', { ac: this.ac, key: n, skin: n === 'head' || n === 'bust', ...colours(id, n, t, this.lib.parts || {}, cut) });
        o.castShadow = o.receiveShadow = true;
        o.frustumCulled = false;
        this.meshes.push(o);
      }
    });
    if (own.glasses) {
      this.root.updateMatrixWorld(true);
      this.worn = glasses(own.glasses, this.B, (m) => patch(m, 'p', { ac: this.ac }));
    }
    this.mixer = new THREE.AnimationMixer(mdl);
    this.act = {};
    this.rest = {};
    for (const k of [...EYE, 'MJaw']) this.rest[k] = this.B[k]?.quaternion.clone();
    // hand frames, measured from the rig itself: along the fingers, toward the index finger, out of the back of the hand
    this.hand = {};
    for (const s of ['L', 'R']) {
      const f = this.B[s + '_Finger2'].position.clone().normalize(),
        sd = this.B[s + '_Finger1'].position.clone().sub(this.B[s + '_Finger4'].position);
      sd.addScaledVector(f, -sd.dot(f)).normalize();
      const up = new V().crossVectors(f, sd);
      if (s === 'L') up.negate();
      this.hand[s] = { f, sd, up: up.normalize() };
    }
    this.fingers = {};
    for (const s of ['L', 'R']) this.fingers[s] = [1, 2, 3, 4].map((i) => this.B[`${s}_Finger${i}`]);
  }
  a(n) {
    const x = this.act[n],
      clip = this.C[n].clip;
    if (x && (n === this.cur || x.getClip() === clip)) return x; // the real one takes over from a stand-in the next time
    return (this.act[n] = this.mixer.clipAction(clip));
  }
  play(n, { fade = 0.35, rate = 1, at = null, loop = true } = {}) {
    const x = this.a(n);
    if (this.cur === n) {
      x.timeScale = rate;
      return x;
    }
    x.reset();
    x.enabled = true;
    x.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    x.clampWhenFinished = true;
    x.timeScale = rate;
    x.setEffectiveWeight(1);
    if (at !== null) x.time = at * this.C[n].dur;
    if (this.cur) {
      x.fadeIn(fade);
      this.act[this.cur].fadeOut(fade);
    }
    x.play();
    this.cur = n;
    return x;
  }
  // play a clip that moves the body (sit, stand): the group follows the captured root path exactly
  move(n, rate = 1) {
    this.due = null;
    this.play(n, { loop: false, fade: 0.22, rate });
    this.mv = { n, x0: this.pos.x, z0: this.pos.z, y0: this.yaw, err: null };
    return this.mv;
  }
  startFor(n, tx, tz, tyaw) {
    // where to stand so that clip n ends exactly on the target
    this.due = n;
    const e = this.C[n].end,
      y0 = tyaw - e[2],
      c = Math.cos(y0),
      s = Math.sin(y0),
      x = e[0] / 100,
      z = e[1] / 100;
    return { x: tx - (x * c + z * s), z: tz - (-x * s + z * c), yaw: y0 };
  }
  setYaw(y) {
    this.yaw = y;
    this.root.rotation.y = y;
  }
  update(dt) {
    this.t += dt;
    if (this._bQ && this.B.Spine1) {
      this.B.Spine1.quaternion.multiply(this._bQ.invert());
      this._bQ = null;
    }
    const w = Math.sin(this.t * 1.15 + this.seed) + 0.55 * Math.sin(this.t * 2.7 + this.seed * 1.7);
    this.burst = this.typing ? (w > -0.35 ? 1 : 0.08) : 0;
    this.mixer.update(dt);
    if (this.mv) {
      const c = this.C[this.mv.n],
        f = Math.min(1, this.act[this.mv.n].time / c.dur) * (c.n - 1),
        i = Math.min(c.n - 2, Math.floor(f)),
        t = f - i,
        r = c.root,
        L = (k) => r[i * 3 + k] * (1 - t) + r[i * 3 + 3 + k] * t;
      const x = L(0) / 100,
        z = L(1) / 100,
        co = Math.cos(this.mv.y0),
        si = Math.sin(this.mv.y0);
      this.pos.x = this.mv.x0 + x * co + z * si;
      this.pos.z = this.mv.z0 - x * si + z * co;
      this.setYaw(this.mv.y0 + L(2));
      this.mv.k = f / (c.n - 1);
      if (this.mv.k >= 0.999) this.mv = null;
    }
    this.root.rotation.y = this.yaw;
  }
  post(dt, near) {
    // corrections after the mocap pose
    this.ik = damp(this.ik, this.ikT, 6, dt);
    this.lookW = damp(this.lookW, this.lookT, 4, dt);
    if (near) {
      this.blink -= dt;
      const b = this.asleep ? 1.25 : this.blink < 0.16 && this.blink > 0 ? Math.sin((this.blink / 0.16) * Math.PI) : 0;
      if (this.blink < 0) this.blink = 1.8 + Math.random() * 4.5;
      for (const k of EYE)
        if (this.B[k]) {
          this.B[k].quaternion.copy(this.rest[k]);
          if (b) this.B[k].quaternion.multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), -0.5 * b));
        }
      if (this.talking && this.B.MJaw)
        this.B.MJaw.quaternion
          .copy(this.rest.MJaw)
          .multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), 0.09 * Math.max(0, Math.sin(this.t * 13) * Math.sin(this.t * 4.1 + 1))));
    }
    if (!this.mv && !this.hook && this.B.Spine1) {
      const br = Math.sin(this.t * 1.55 + this.seed) * 0.011;
      this._bQ = new Q().setFromAxisAngle(v1.set(0, 0, 1), br);
      this.B.Spine1.quaternion.multiply(this._bQ);
    }
    this.root.updateMatrixWorld(true);
    this.hook?.(dt); // a game or another activity may place hands and feet (see fun/moves.js)
    if (this.lookW > 0.02) this.aim(dt);
    if (this.ik > 0.01 && this.keys) for (const s of ['L', 'R']) this.type(s);
    else if (this.reach?.w > 0.01 && this.keys) this.type('L'); // Noxdock: only the hand with the cup
  }
  aim(dt) {
    const h = this.B.Head,
      n = this.B.Neck;
    this.lookS.lengthSq() ? this.lookS.lerp(this.look, 1 - Math.exp(-5 * dt)) : this.lookS.copy(this.look);
    h.getWorldPosition(v1);
    v2.copy(this.lookS).sub(v1).normalize();
    h.getWorldQuaternion(q1);
    v3.set(0, 1, 0).applyQuaternion(q1);
    const an = v3.angleTo(v2),
      mx = 0.75;
    if (an < 0.01) return;
    const k = Math.min(1, mx / an) * this.lookW * (an > 2 ? 0 : 1);
    q2.setFromUnitVectors(v3, v2);
    q3.identity().slerp(q2, k);
    // the shoulders hang from the neck, so it stays still while something has placed the hands
    for (const [b, w] of this.hook
      ? [[h, 0.85]]
      : [
          [n, 0.4],
          [h, 0.6],
        ]) {
      q2.identity().slerp(q3, w);
      b.getWorldQuaternion(q1).premultiply(q2);
      b.parent.getWorldQuaternion(q2).invert();
      b.quaternion.copy(q2.multiply(q1));
      b.updateMatrixWorld(true);
    }
  }
  type(s) {
    const L = s === 'L',
      cup = L && this.reach?.w > 0.01 ? this.reach : null, // Noxdock: the left hand goes to a cup, see robot/coffee.js
      ik = cup ? Math.max(this.ik, cup.w) : this.ik,
      B = this.B,
      U = B[s + '_UpperArm'],
      F = B[s + '_Forearm'],
      H = B[s + '_Hand'],
      k = this.keys,
      tt = this.t,
      sg = L ? 1 : -1,
      busy = this.typing ? this.burst : 0;
    // target on the keyboard, drifting along the rows, with small taps while typing
    const slow = Math.sin(tt * 0.9 + (L ? 0 : 2)) * 0.028 * busy,
      tap = Math.max(0, Math.sin(tt * (L ? 11.3 : 12.7) + this.seed)) * 0.006 * busy;
    let along = (L ? -0.085 : 0.085) + slow,
      depth = -0.115 + Math.sin(tt * 1.7 + sg) * 0.008 * busy;
    if (!L && this.mouse) {
      along = 0.295 + Math.sin(tt * 0.85 + this.seed) * 0.022;
      depth = -0.11 + Math.cos(tt * 0.62 + this.seed) * 0.015;
    }
    v4.copy(k.p).addScaledVector(k.right, along).addScaledVector(k.fwd, depth);
    v4.y += 0.062 + tap;
    if (cup) v4.lerp(cup.p, cup.w);
    const s0 = [U.quaternion.clone(), F.quaternion.clone(), H.quaternion.clone()];
    U.getWorldPosition(v1);
    F.getWorldPosition(v2);
    H.getWorldPosition(v3);
    const la = v1.distanceTo(v2),
      lb = v2.distanceTo(v3),
      d = new V().subVectors(v4, v1),
      D = Math.min(d.length(), la + lb - 0.004);
    d.normalize();
    const cosA = THREE.MathUtils.clamp((la * la + D * D - lb * lb) / (2 * la * D), -1, 1),
      pole = new V(0, -1, 0).addScaledVector(k.right, sg * -0.45).addScaledVector(k.fwd, -0.25);
    pole.addScaledVector(d, -pole.dot(d)).normalize();
    const e = new V()
        .copy(v1)
        .addScaledVector(d, la * cosA)
        .addScaledVector(pole, la * Math.sqrt(1 - cosA * cosA)),
      end = new V().copy(v1).addScaledVector(d, D);
    const turn = (b, from, to) => {
      q1.setFromUnitVectors(from.normalize(), to.normalize());
      b.getWorldQuaternion(q2).premultiply(q1);
      b.parent.getWorldQuaternion(q3).invert();
      b.quaternion.copy(q3.multiply(q2));
      b.updateMatrixWorld(true);
    };
    turn(U, v5.subVectors(v2, v1).clone(), new V().subVectors(e, v1));
    H.getWorldPosition(v3);
    F.getWorldPosition(v2);
    turn(F, v5.subVectors(v3, v2).clone(), new V().subVectors(end, v2));
    // hand flat over the keys, fingers forward and slightly down
    const h = this.hand[s],
      f = new V()
        .copy(k.fwd)
        .addScaledVector(k.right, sg * 0.16)
        .add(new V(0, -0.2, 0))
        .lerp(cup ? cup.f : v5.set(0, 0, 0), cup ? cup.w : 0)
        .normalize(),
      up = new V(0, 1, 0).lerp(cup ? cup.up : v5, cup ? cup.w : 0),
      sd = new V();
    up.addScaledVector(f, -f.dot(up)).normalize();
    sd.crossVectors(f, up);
    m1.makeBasis(h.f, h.sd, h.up);
    const W = new THREE.Matrix4().makeBasis(f, L ? sd : sd.clone().negate(), up);
    W.multiply(m1.clone().transpose());
    q1.setFromRotationMatrix(W);
    H.parent.getWorldQuaternion(q2).invert();
    H.quaternion.copy(q2.multiply(q1));
    if (ik < 0.99) {
      U.quaternion.copy(s0[0].slerp(U.quaternion, ik));
      F.quaternion.copy(s0[1].slerp(F.quaternion, ik));
      H.quaternion.copy(s0[2].slerp(H.quaternion, ik));
    }
    this.fingers[s].forEach((b, i) => {
      const p = Math.max(0, Math.sin(tt * (9 + i * 1.7) + i * 2.1 + (L ? 0 : 4))) ** 3 * busy;
      q1.setFromAxisAngle(v5.set(0, 0, 1), 0.22 + p * 0.26 + (cup ? cup.w * 0.3 : 0));
      b.quaternion.slerp(q2.copy(this.fr(s, i)).multiply(q1), ik);
      const c = b.children[0];
      if (c) c.quaternion.slerp(q2.identity().multiply(q1.setFromAxisAngle(v5, 0.42 + (cup ? cup.w * 0.5 : 0))), ik);
    });
    U.updateMatrixWorld(true);
  }
  fr(s, i) {
    this._f ??= {};
    return (this._f[s + i] ??= this.fingers[s][i].quaternion.clone());
  }
  light() {
    const p = this.B.Spine2.getWorldPosition(v1),
      lk = `${U.uDay.value.toFixed(2)}|${U.uLamp.value.toFixed(2)}|${U.uMood.value.x.toFixed(2)}|${U.uMood.value.x > 0.002 ? Math.floor(U.uMood.value.y * 4) : 0}`;
    if (!this._acBase || this._lk !== lk || this._lp.distanceToSquared(p) >= 0.0009) {
      (this._lp ??= new V()).copy(p);
      this._lk = lk;
      this.probes.sample(p.x, p.y, p.z, (this._acBase ??= cube6()));
    }
    for (let i = 0; i < 6; i++) this.ac[i].copy(this._acBase[i]);
  }
}
