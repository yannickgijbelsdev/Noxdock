// Hands and feet placed by calculation on top of a recorded movement: used for games, where the target moves.
// A pose is a function set as person.hook; it runs after the recorded movement and before the head turns to look.
import * as THREE from 'three';
const V = THREE.Vector3,
  Q = THREE.Quaternion,
  a1 = new V(),
  a2 = new V(),
  a3 = new V(),
  a4 = new V(),
  a5 = new V(),
  a6 = new V(),
  q1 = new Q(),
  q2 = new Q(),
  q3 = new Q(),
  mA = new THREE.Matrix4(),
  mB = new THREE.Matrix4();

const setWorld = (b, q) => {
  b.parent.getWorldQuaternion(q3).invert();
  b.quaternion.copy(q3.multiply(q));
  b.updateMatrixWorld(true);
};
const swing = (b, from, to) => {
  q1.setFromUnitVectors(from.normalize(), to.normalize());
  b.getWorldQuaternion(q2).premultiply(q1);
  setWorld(b, q2);
};
/** Bends a two-bone limb (upper, lower) so that its end lands on the target; the joint points along pole. */
export function limb(up, lo, end, target, pole) {
  up.getWorldPosition(a1);
  lo.getWorldPosition(a2);
  end.getWorldPosition(a3);
  const la = a1.distanceTo(a2),
    lb = a2.distanceTo(a3),
    d = a4.subVectors(target, a1),
    D = Math.max(Math.abs(la - lb) + 0.01, Math.min(d.length(), la + lb - 0.003));
  d.normalize();
  const c = THREE.MathUtils.clamp((la * la + D * D - lb * lb) / (2 * la * D), -1, 1),
    p = a5.copy(pole).addScaledVector(d, -pole.dot(d)).normalize(),
    joint = new V()
      .copy(a1)
      .addScaledVector(d, la * c)
      .addScaledVector(p, la * Math.sqrt(1 - c * c)),
    tip = new V().copy(a1).addScaledVector(d, D);
  swing(up, new V().subVectors(a2, a1), new V().subVectors(joint, a1));
  lo.getWorldPosition(a2);
  end.getWorldPosition(a3);
  swing(lo, new V().subVectors(a3, a2), new V().subVectors(tip, a2));
}
/** Turns a hand: f = where the fingers point, up = where the back of the hand faces (both in the room). */
export function turnHand(p, s, f, up) {
  const h = p.hand[s],
    F = a4.copy(f).normalize(),
    Up = a5.copy(up).addScaledVector(F, -up.dot(F)).normalize(),
    sd = a6.crossVectors(F, Up);
  if (s === 'R') sd.negate();
  mA.makeBasis(h.f, h.sd, h.up).transpose();
  mB.makeBasis(F, sd, Up).multiply(mA);
  q2.setFromRotationMatrix(mB);
  setWorld(p.B[s + '_Hand'], q2);
}
/** Closes the fingers: 0 = flat, 1 = around a handle. */
export function grip(p, s, k) {
  p.fingers[s].forEach((b, i) => {
    q1.setFromAxisAngle(a1.set(0, 0, 1), 0.95 * k);
    b.quaternion.copy(p.fr(s, i)).multiply(q1);
    let c = b.children[0];
    for (const x of [1.2, 0.7]) {
      if (!c) break;
      c.userData.open ??= c.quaternion.clone();
      c.quaternion.setFromAxisAngle(a1, x * k);
      c = c.children[0];
    }
  });
  p.B[s + '_Hand'].updateMatrixWorld(true);
}
/** Opens the hand again exactly as it was. */
function ungrip(p, s) {
  p.fingers[s].forEach((b, i) => {
    b.quaternion.copy(p.fr(s, i));
    for (let c = b.children[0], n = 0; c && n < 2; c = c.children[0], n++)
      if (c.userData.open) c.quaternion.copy(c.userData.open);
  });
}
const LIMBS = ['UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot'],
  SPINE = ['Spine', 'Spine1', 'Spine2'];
/**
 * A movement that keeps a bone still doesn't write that bone again every frame, so a change made here would add up.
 * begin() puts such bones back to what the movement last gave them; end() notes what was written.
 */
export class Untouched {
  constructor(p, names) {
    this.b = names.map((n) => p.B[n]).filter(Boolean);
    this.base = this.b.map(() => new Q());
    this.mine = this.b.map(() => new Q(9, 9, 9, 9));
  }
  begin() {
    this.b.forEach((b, i) => {
      if (b.quaternion.equals(this.mine[i])) b.quaternion.copy(this.base[i]);
      else this.base[i].copy(b.quaternion);
    });
  }
  end() {
    this.b.forEach((b, i) => this.mine[i].copy(b.quaternion));
  }
  undo() {
    this.b.forEach((b, i) => b.quaternion.copy(this.base[i]));
  }
}
/**
 * A standing pose with planted feet. The caller moves p.pos; the feet follow in small steps, the hips sink and shift,
 * the back leans and turns, and each hand goes to a target. w fades the whole pose in and out.
 */
export class Stance {
  constructor(p, { drop = 0.07, wide = 0.2, lean = 0.2 } = {}) {
    Object.assign(this, { p, drop, wide, lean, w: 0, wT: 1, twist: 0, sway: 0, feet: null, grips: { L: 0, R: 0 } });
    this.hands = { L: null, R: null }; // { at: Vector3, f: Vector3, up: Vector3, pole: Vector3 }
    this.side = { L: 1, R: 1 }; // how strongly each hand is held
    this.still = new Untouched(p, [...SPINE, ...['L', 'R'].flatMap((s) => LIMBS.map((l) => s + '_' + l))]);
    p.hook = (dt) => this.run(dt);
  }
  spot(s, out) {
    // where a foot would like to stand
    const p = this.p,
      k = s === 'L' ? 1 : -1;
    return out.set(
      p.pos.x + Math.cos(p.yaw) * this.wide * k + Math.sin(p.yaw) * (k > 0 ? 0.07 : -0.05),
      0,
      p.pos.z - Math.sin(p.yaw) * this.wide * k + Math.cos(p.yaw) * (k > 0 ? 0.07 : -0.05),
    );
  }
  run(dt) {
    const p = this.p,
      B = p.B;
    this.w += (this.wT - this.w) * Math.min(1, dt * (this.wT ? 5 : 8));
    if (!this.wT && this.w < 0.02) {
      this.drop0();
      return;
    }
    this.still.begin();
    p.root.updateMatrixWorld(true);
    const w = this.w,
      foot = {};
    for (const s of ['L', 'R']) {
      const b = B[s + '_Foot'];
      foot[s] = { h: b.getWorldPosition(a1).y, q: b.getWorldQuaternion(new Q()), x: a1.x, z: a1.z };
    }
    const keep = {};
    for (const s of ['L', 'R']) for (const l of LIMBS) keep[s + '_' + l] = B[s + '_' + l].quaternion.clone();
    // small steps: one foot at a time moves to where it wants to be
    if (!this.feet) this.feet = { L: { p: new V(foot.L.x, 0, foot.L.z), k: 1 }, R: { p: new V(foot.R.x, 0, foot.R.z), k: 1 } };
    for (const s of ['L', 'R']) {
      const f = this.feet[s],
        o = this.feet[s === 'L' ? 'R' : 'L'];
      this.spot(s, a1);
      if (f.k >= 1 && o.k >= 0.65 && f.p.distanceTo(a1) > 0.1) {
        f.k = 0;
        f.from = f.p.clone();
      }
      if (f.k < 1) {
        f.k = Math.min(1, f.k + dt / 0.19);
        const e = f.k * f.k * (3 - 2 * f.k);
        f.p.lerpVectors(f.from, a1, e);
      }
    }
    // hips
    p.mdl.position.set(this.sway * w, -this.drop * w, -0.03 * w);
    p.root.updateMatrixWorld(true);
    // back: lean about the shoulder line, twist about the vertical
    a2.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    for (const [i, n] of SPINE.entries()) {
      const b = B[n];
      if (!b) continue;
      b.getWorldQuaternion(q2);
      q1.setFromAxisAngle(a2, (this.lean * w) / 3);
      q2.premultiply(q1);
      if (i) q2.premultiply(q1.setFromAxisAngle(a3.set(0, 1, 0), (this.twist * w) / 2));
      setWorld(b, q2);
    }
    for (const s of ['L', 'R']) {
      const f = this.feet[s],
        k = s === 'L' ? 1 : -1,
        lift = f.k < 1 ? Math.sin(f.k * Math.PI) * 0.05 : 0;
      a1.set(foot[s].x + (f.p.x - foot[s].x) * w, foot[s].h + lift * w, foot[s].z + (f.p.z - foot[s].z) * w);
      const pole = new V(Math.sin(p.yaw) + Math.cos(p.yaw) * 0.28 * k, 0.1, Math.cos(p.yaw) - Math.sin(p.yaw) * 0.28 * k);
      limb(B[s + '_Thigh'], B[s + '_Calf'], B[s + '_Foot'], a1.clone(), pole);
      setWorld(B[s + '_Foot'], q2.copy(foot[s].q));
    }
    for (const s of ['L', 'R']) {
      const h = this.hands[s];
      if (!h) continue;
      const v = w * this.side[s];
      limb(B[s + '_UpperArm'], B[s + '_Forearm'], B[s + '_Hand'], h.at, h.pole);
      if (h.f) turnHand(p, s, h.f, h.up);
      if (v < 0.985)
        for (const l of ['UpperArm', 'Forearm', 'Hand']) {
          const b = B[s + '_' + l];
          b.quaternion.copy(keep[s + '_' + l].slerp(b.quaternion, v));
        }
      B[s + '_UpperArm'].updateMatrixWorld(true);
      if (this.grips[s]) grip(p, s, this.grips[s] * (this.wT ? 1 : w));
    }
    this.still.end();
  }
  /** Lets go; the recorded movement takes over within a moment. */
  end() {
    this.wT = 0;
  }
  /** Stops at once, for someone who has to leave now. */
  drop0() {
    const p = this.p;
    p.mdl.position.set(0, 0, 0);
    this.still.undo();
    for (const s of ['L', 'R']) if (this.grips[s]) ungrip(p, s);
    p.hook = null;
  }
}
/** Head falls to one side and the eyes stay shut. */
export function doze(p, on) {
  p.asleep = on;
  if (!on) {
    if (p.hook?.doze) {
      p.hook.doze.undo();
      p.hook = null;
    }
    return;
  }
  let w = 0;
  const still = new Untouched(p, ['Neck', 'Head']);
  const h = (dt) => {
    still.begin();
    p.root.updateMatrixWorld(true);
    w = Math.min(1, w + dt * 0.5);
    for (const [n, x, z] of [
      ['Neck', 0.16, 0.12],
      ['Head', 0.2, 0.2],
    ]) {
      const b = p.B[n];
      b.getWorldQuaternion(q2);
      q1.setFromAxisAngle(a1.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw)), x * w * (1 + 0.06 * Math.sin(p.t * 1.1)));
      q2.premultiply(q1);
      q1.setFromAxisAngle(a1.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)), z * w);
      q2.premultiply(q1);
      setWorld(b, q2);
    }
    still.end();
  };
  h.doze = still;
  p.hook = h;
}
