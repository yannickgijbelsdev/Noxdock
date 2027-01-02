// How the robot moves: steps with feet that stay where they were put, a pelvis that follows them, and arms that swing or work.
// Nothing here is recorded. Every step is planned from where the body is going, and the joints are solved to match.
import * as THREE from 'three';
import { damp, wrap } from '../people.js';
const V = THREE.Vector3,
  Q = THREE.Quaternion,
  clamp = THREE.MathUtils.clamp,
  ease = (t) => t * t * (3 - 2 * t),
  UP = new V(0, 1, 0),
  Y = new V(0, 1, 0), // the model's sideways axis
  BASE = new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V(0, 0, 1), new V(1, 0, 0), new V(0, 1, 0))),
  a = new V(),
  b = new V(),
  q = new Q(),
  q1 = new Q();
const SOLE = 0.0842, // from the ankle down to the floor
  TOE = 0.115, // where the foot rolls off, ahead of the ankle
  HEEL = 0.035,
  WIDE = 0.1, // each foot this far from the middle
  HIP = 0.169, // hips below the pelvis
  LEG = 0.843, // longest comfortable leg
  SWING = 0.44, // seconds a foot is in the air
  BOTH = 0.13; // seconds both feet carry
export const HIGH = 1.08; // the pelvis when standing
// relaxed arms, and arms ready to hold something: shoulder out, twist, swing, elbow, wrist
const REST = { l: [0.12, 0, 0.1, -0.38, 0.35, 0, 0], r: [-0.12, 0, 0.1, -0.38, -0.35, 0, 0] },
  WORK = { l: [0.12, -0.1, -0.35, -1.35, 0, 0, 0], r: [-0.12, 0.1, -0.35, -1.35, 0, 0, 0] };
/** Where the ankle is while the foot tips over its toes (more than 0) or its heel (less than 0). */
function roll(p, out) {
  const c = Math.cos(p),
    s = Math.sin(p);
  if (p >= 0) {
    out.f = TOE - TOE * c + SOLE * s;
    out.h = SOLE * c + TOE * s;
  } else {
    out.f = -HEEL + HEEL * c + SOLE * s;
    out.h = SOLE * c - HEEL * s;
  }
  return out;
}
export class Gait {
  constructor(body) {
    this.b = body;
    this.pos = body.root.position;
    this.yaw = 0;
    this.v = 0; // metres a second ahead
    this.w = 0; // turning
    this.left = 1e9; // metres until it wants to stand still
    this.h = HIGH;
    this.sway = this.tip = this.lean = this.twist = this.cr = this.breath = 0;
    this.feet = { l: { s: 'l', k: 1 }, r: { s: 'r', k: -1 } };
    this.air = null;
    this.next = 'r';
    this.down = 1;
    this.hand = null; // where the right hand works: see reach()
    this.look = new V();
    this.lookT = 0;
    this.ny = this.np = 0;
    this.nap = 0;
    this.grip = 0.2;
    this.g = 0.2;
    for (const s of ['l', 'r']) {
      body.leg[s].j.forEach((j, i) => {
        body.turn(j, [0, 0, -0.35, 0.7, 0, -0.35][i]);
        j.home = [0, 0, -0.35, 0.7, 0, -0.35][i];
      });
      body.arm[s].j.forEach((j, i) => body.turn(j, REST[s][i]));
    }
    this.place(0, 0, 0);
  }
  /** Puts the robot somewhere at once, standing. */
  place(x, z, yaw) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.v = this.w = 0;
    this.air = null;
    this.down = 1;
    for (const f of Object.values(this.feet)) {
      this.home(f, 0, f);
      f.yaw = yaw;
      f.pitch = f.lift = 0;
    }
    this.fresh = true;
  }
  /** Where a foot belongs when the body stands ahead metres further on. */
  home(f, ahead, out, yaw = this.yaw) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    out.x = this.pos.x + c * WIDE * f.k + s * ahead;
    out.z = this.pos.z - s * WIDE * f.k + c * ahead;
    return out;
  }
  steps(dt) {
    const F = this.feet,
      k = clamp(this.v / 0.8, 0, 1);
    this.k = k;
    if (this.air) {
      const f = this.air,
        T = f.T;
      f.t = Math.min(1, f.t + dt / T);
      // the landing place follows the body while the foot is on its way
      const rest = T * (1 - f.t),
        ahead = clamp(this.v * (rest + (SWING + 2 * BOTH) / 2), -0.1, Math.max(0, this.left)),
        yaw = this.yaw + f.k * clamp(f.k * this.w * (rest + 0.3), -0.28, 0.5), // toes turn out further than in
        e = f.t < 1 ? ease(clamp((f.t - 0.04) / 0.92, 0, 1)) : 1;
      this.home(f, ahead, a, yaw);
      // never onto the other foot
      const o = F[f.s === 'l' ? 'r' : 'l'],
        side = ((a.x - o.x) * Math.cos(o.yaw) - (a.z - o.z) * Math.sin(o.yaw)) * f.k;
      if (side < 0.13) {
        a.x += Math.cos(o.yaw) * (0.13 - side) * f.k;
        a.z -= Math.sin(o.yaw) * (0.13 - side) * f.k;
      }
      f.x = f.x0 + (a.x - f.x0) * e;
      f.z = f.z0 + (a.z - f.z0) * e;
      f.yaw = f.y0 + wrap(yaw - f.y0) * e;
      f.pitch = f.p0 * (1 - ease(clamp(f.t / 0.6, 0, 1))) - 0.24 * k * ease(clamp((f.t - 0.45) / 0.5, 0, 1));
      f.lift = Math.sin(Math.PI * f.t) ** 1.3 * (0.035 + 0.025 * k);
      if (f.t >= 1) {
        f.lift = 0;
        this.air = null;
        this.down = 0;
        this.next = o.s;
      }
      return;
    }
    this.down += dt;
    for (const f of Object.values(F)) {
      // heel first, then flat; the heel comes up when the body has gone past
      this.home(f, 0, b);
      const past = (b.x - f.x) * Math.sin(this.yaw) + (b.z - f.z) * Math.cos(this.yaw),
        want = 0.62 * k * ease(clamp((past - 0.05) / 0.26, 0, 1));
      f.pitch = f.pitch < 0 ? Math.min(0, f.pitch + dt * 3.2) : damp(f.pitch, want, 18, dt);
      // where the hip can't turn any further, the foot turns on its sole
      const in_ = f.k * wrap(f.yaw - this.yaw);
      if (in_ < -0.38) f.yaw = this.yaw - f.k * 0.38;
      else if (in_ > 0.8) f.yaw = this.yaw + f.k * 0.8;
      f.off = Math.hypot(b.x - f.x, b.z - f.z) + Math.abs(wrap(this.yaw - f.yaw)) * 0.3;
    }
    const busy = this.v > 0.06 || Math.abs(this.w) > 0.15,
      L = F.l.off,
      R = F.r.off;
    if (this.down < (busy ? BOTH : 0.16) || Math.max(L, R) < (busy ? 0.05 : 0.022)) return;
    // the usual turn, unless only the other foot is out of place
    let f = F[this.next];
    if (!busy && f.off < 0.022) f = F[f.s === 'l' ? 'r' : 'l'];
    Object.assign(f, { t: 0, T: this.v > 0.3 ? SWING : 0.36, x0: f.x, z0: f.z, y0: f.yaw, p0: f.pitch });
    this.air = f;
  }
  update(dt) {
    const B = this.b,
      F = this.feet;
    if (dt <= 0) return;
    this.breath += dt;
    this.steps(dt);
    const k = this.k,
      air = this.air;
    // the weight goes over the foot that stands
    const s = air ? Math.sin(Math.PI * air.t) : 0,
      over = air ? -air.k : 0,
      mid = { x: (F.l.x + F.r.x) / 2, z: (F.l.z + F.r.z) / 2 },
      ahead = (f) => (f.x - this.pos.x) * Math.sin(this.yaw) + (f.z - this.pos.z) * Math.cos(this.yaw);
    const fl = ahead(F.l),
      fr = ahead(F.r);
    this.sway = damp(this.sway, over * s * (0.026 + 0.012 * (1 - k)) + Math.sin(this.breath * 0.55) * 0.004 * (1 - k), 14, dt);
    this.tip = damp(this.tip, over * s * -0.045, 12, dt);
    this.twist = damp(this.twist, clamp((fr - fl) * 0.28, -0.12, 0.12), 14, dt);
    // reaching low or far bends the knees and the back
    let cr = 0;
    if (this.hand) {
      const t = this.point(this.hand, a),
        dx = t.x - this.pos.x,
        dz = t.z - this.pos.z,
        f = dx * Math.sin(this.yaw) + dz * Math.cos(this.yaw) - 0.12;
      const far = (u) => Math.hypot(f + 0.02 + this.back(u) - 0.35 * Math.sin(this.fold(u)), this.high(u) + 0.031 + 0.32 * Math.cos(this.fold(u)) - t.y - 0.035);
      while (cr < 1 && far(cr) > 0.54) cr += 0.02;
    }
    this.cr = damp(this.cr, cr, 5, dt);
    this.lean = damp(this.lean, 0.05 + 0.05 * k + this.fold(this.cr), 9, dt);
    // as high as both legs allow
    let H = this.high(this.cr) + s * 0.014 * k - 0.012 * k + Math.sin(this.breath * 1.5) * 0.0012;
    const back = this.back(this.cr),
      c1 = Math.cos(this.yaw),
      s1 = Math.sin(this.yaw),
      R = {};
    for (const f of [F.l, F.r]) {
      roll(f.pitch, R);
      f.ax = f.x + Math.sin(f.yaw) * R.f;
      f.az = f.z + Math.cos(f.yaw) * R.f;
      f.ah = R.h + f.lift;
      const hx = this.pos.x + c1 * (0.11 * f.k + this.sway) - s1 * (0.02 + back),
        hz = this.pos.z - s1 * (0.11 * f.k + this.sway) - c1 * (0.02 + back),
        r = Math.hypot(f.ax - hx, f.az - hz);
      H = Math.min(H, HIP + f.ah + Math.sqrt(Math.max(0.05, LEG * LEG - r * r)));
    }
    this.h = this.fresh ? H : damp(this.h, H, H < this.h ? 30 : 12, dt);
    B.root.rotation.y = this.yaw;
    B.pelvis.position.set(this.sway, this.h, -back);
    B.pelvis.rotation.set(0, this.twist, this.tip);
    B.set('torso_pitch', this.lean + this.nap * 0.1);
    B.set('torso_yaw', this.twist * 1.7);
    B.set('torso_roll', this.tip * 0.7);
    B.root.updateMatrixWorld(true);
    for (const f of [F.l, F.r]) {
      a.set(f.ax, f.ah, f.az);
      q.setFromAxisAngle(UP, f.yaw).multiply(BASE).multiply(q1.setFromAxisAngle(Y, f.pitch));
      this.miss = B.reach(B.leg[f.s], a, q, null, { steps: this.fresh ? 40 : 4, turnW: 0.3, home: 0.012 });
    }
    this.arms(dt, fl - fr);
    this.head(dt);
    this.fresh = false;
  }
  high(u) {
    return HIGH - 0.36 * u;
  }
  fold(u) {
    return 0.95 * u;
  }
  back(u) {
    return 0.17 * u;
  }
  /** The place a hand target stands for, in the room. */
  point(h, out) {
    out.copy(h.p);
    if (h.local) out.applyAxisAngle(UP, this.yaw).add(this.pos);
    return out;
  }
  arms(dt, gap) {
    const B = this.b;
    for (const s of ['l', 'r']) {
      const J = B.arm[s].j,
        go = s === 'l' ? -gap : gap, // opposite to the legs
        work = s === 'r' && this.hand;
      if (work) continue;
      const w = REST[s],
        sw = clamp(go * 0.62, -0.4, 0.4);
      J.forEach((j, i) => {
        let t = w[i];
        if (i === 2) t += -sw + this.cr * -0.5;
        if (i === 3) t -= Math.max(0, sw) * 0.55 + this.cr * 0.3;
        if (i === 0) t += (s === 'l' ? 1 : -1) * 0.02 * Math.sin(this.breath * 0.9);
        j.home = t;
        B.turn(j, this.fresh ? t : damp(j.v, t, 7, dt));
      });
      B.grip(s, 0.24, 0.12);
    }
    const h = this.hand;
    if (h) {
      B.arm.r.j.forEach((j, i) => (j.home = WORK.r[i]));
      // fingers ahead and a little down, palm to the left, thumb up
      this.face(h, q);
      this.point(h, a);
      b.copy(GRASP).applyQuaternion(q);
      a.sub(b);
      this.handMiss = B.reach(B.arm.r, a, q, null, { steps: 6, turnW: 0.16, home: 0.03 });
    }
    this.g = damp(this.g, this.hand ? this.grip : 0.24, 9, dt);
    B.grip('r', this.g, this.hand ? 0.1 + this.g * 0.45 : 0.12);
  }
  face(h, out) {
    return out
      .setFromAxisAngle(UP, (h.local ? this.yaw : 0) + (h.yaw ?? 0))
      .multiply(BASE)
      .multiply(HOLD);
  }
  /** Where the hand has hold of something, and the way it points. */
  held(out) {
    return out.copy(GRASP).applyMatrix4(this.b.arm.r.end.matrixWorld);
  }
  head(dt) {
    let y = 0,
      p = 0.06;
    if (this.lookT) {
      const e = this.b.L.neck_yaw_link.getWorldPosition(a);
      e.y += 0.22;
      y = clamp(wrap(Math.atan2(this.look.x - e.x, this.look.z - e.z) - this.yaw), -1.1, 1.1);
      p = clamp(Math.atan2(e.y - this.look.y, Math.hypot(this.look.x - e.x, this.look.z - e.z)) - this.lean * 0.8, -0.22, 0.5);
    }
    p = p * (1 - this.nap) + 0.42 * this.nap;
    this.ny = damp(this.ny, y * (1 - this.nap), 5, dt);
    this.np = damp(this.np, p, 5, dt);
    this.b.set('neck_yaw', this.ny - this.twist * 0.7);
    this.b.set('neck_pitch', this.np);
  }
}
// the right hand around a cup: its middle seen from the wrist, and how the hand is turned
const GRASP = new V(0, 0.086, -0.125),
  DOWN = 0.3,
  HOLD = new Q()
    .setFromAxisAngle(Y, DOWN)
    .multiply(
      new Q().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(new V(0, 0, 1), new V(0.25, 0.97, 0).normalize(), new V(-0.97, 0.25, 0).normalize()),
      ),
    );
