// Table tennis with a real rally: the ball flies in true arcs, and the players step, turn and swing to meet it.
import * as THREE from 'three';
import { damp } from '../people.js';
import { Stance } from './moves.js';
import { TABLE } from './things.js';
const V = THREE.Vector3,
  R = Math.random,
  U = (a, b) => a + R() * (b - a),
  G = 9.8,
  clamp = THREE.MathUtils.clamp,
  { x: CX, z: CZ, l: L, w: W, h: TOP, net: NET } = TABLE,
  BR = 0.021;
export const END = [CX + L / 2 + 0.5, CX - L / 2 - 0.5]; // where the players stand: 0 by the board, 1 by the kitchen
const ease = (k) => k * k * (3 - 2 * k);

export class Tennis {
  constructor(things, sound) {
    this.T = things;
    this.S = sound;
    this.who = [null, null]; // people, or 'you' on side 0
    this.stance = [null, null];
    this.score = [0, 0];
    this.state = 'empty';
    this.t = 0;
    this.arcs = [];
    this.pos = things.tball.position;
    this.serve = 0;
    this.to = 7;
    this.batZ = CZ;
    this.batV = 0;
    this.rallies = 0;
  }
  dir(s) {
    return s ? 1 : -1;
  }
  get full() {
    return !!(this.who[0] && this.who[1]);
  }
  get names() {
    return this.who.map((a) => (a === 'you' ? 'You' : a?.name || ''));
  }
  seat(a, s) {
    this.who[s] = a;
    if (a !== 'you') {
      const p = a.p;
      this.stance[s] = Object.assign(new Stance(p, { drop: 0.12, wide: 0.235, lean: 0.36 }), { grips: { R: 0.95, L: 0.35 } });
      const v = () => ({ at: new V(), f: new V(0, 0, 1), up: new V(0, 1, 0), pole: new V(0, -1, 0) });
      this.stance[s].hands = { L: v(), R: v() };
      this.takeBat(a, s);
      p.play('idle2', { fade: 0.4 });
    } else {
      this.T.scene.add(this.T.bats[s]);
      this.T.bats[s].scale.setScalar(1);
    }
    if (this.full) this.begin();
    else this.state = 'wait';
  }
  takeBat(a, s) {
    const p = a.p,
      h = p.hand.R,
      b = this.T.bats[s],
      y = h.f.clone().multiplyScalar(0.55).addScaledVector(h.sd, 0.835).normalize(),
      z = h.up.clone(),
      x = new V().crossVectors(y, z).normalize();
    z.crossVectors(x, y);
    p.B.R_Hand.add(b);
    b.scale.setScalar(100);
    b.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    b.position.copy(h.f).multiplyScalar(8.5).addScaledVector(h.up, -2.6);
  }
  leave(a) {
    const s = this.who.indexOf(a);
    if (s < 0) return;
    this.who[s] = null;
    if (a !== 'you') this.stance[s]?.end();
    this.stance[s] = null;
    this.T.restBats(s);
    this.state = this.who[0] || this.who[1] ? 'wait' : 'empty';
    this.arcs = [];
    const o = this.stance[s ? 0 : 1];
    if (o) o.wT = 0.0001; // whoever stays straightens up and waits
    this.rest();
  }
  rest() {
    this.pos.set(CX - 0.3, TOP + BR, CZ + 0.22);
  }
  begin() {
    this.score = [0, 0];
    this.serve = R() < 0.5 ? 0 : 1;
    this.state = 'ready';
    this.t = 0;
    this.pause = 1.6;
    for (const s of [0, 1]) if (this.stance[s]) this.stance[s].wT = 1;
    this.onStart?.();
  }
  // ---- the ball
  arc(a, b, T) {
    const v = new V((b.x - a.x) / T, (b.y - a.y) / T + (G * T) / 2, (b.z - a.z) / T);
    return { a: a.clone(), v, T, t: 0 };
  }
  at(q, t, o) {
    return o.set(q.a.x + q.v.x * t, q.a.y + q.v.y * t - (G * t * t) / 2, q.a.z + q.v.z * t);
  }
  /** Over the net to a point on the other side, then up to where the other player meets it. */
  flight(from, s, pace, aim = null) {
    const d = this.dir(s),
      b = new V(CX + d * U(0.42, 0.74), TOP + BR, clamp(aim ?? CZ + U(-0.36, 0.36), CZ - W / 2 + 0.07, CZ + W / 2 - 0.07));
    let T = Math.abs(b.x - from.x) / pace,
      q;
    for (let i = 0; i < 30; i++, T += 0.02) {
      q = this.arc(from, b, T);
      const tn = (CX - from.x) / q.v.x;
      if (tn < 0 || q.a.y + q.v.y * tn - (G * tn * tn) / 2 > TOP + NET + 0.05) break;
    }
    const v2 = new V(q.v.x * 0.84, -(q.v.y - G * q.T) * 0.88, q.v.z * 0.84),
      hx = CX + d * (L / 2 + 0.24),
      T2 = (hx - b.x) / v2.x,
      n = { a: b, v: v2, T: T2, t: 0 };
    return { arcs: [q, n], hit: this.at(n, T2, new V()), T: q.T + T2 };
  }
  shoot(s, from, aim = null) {
    // s has just hit the ball at "from"
    const o = s ? 0 : 1,
      you = this.who[0] === 'you',
      pace = (you ? 3.1 + Math.min(1.1, this.n * 0.06) : U(3.9, 5)) * (this.calm ? 0.85 : 1);
    this.n++;
    const f = this.flight(from, s, pace, aim);
    this.arcs = f.arcs;
    this.hit = { s: o, p: f.hit, t: f.T, T: f.T };
    this.miss = null;
    this.S.fx('bat', from, 0.8);
    if (this.who[o] === 'you') return;
    // somebody misses now and then, more often when the ball goes wide and the rally gets long
    const wide = Math.abs(f.hit.z - (this.who[o]?.p.pos.z ?? CZ)),
      k = 0.05 + wide * 0.16 + Math.max(0, this.n - 4) * 0.012 + (you ? 0.035 * this.score[1] - 0.02 : 0);
    if (R() < k) this.miss = 'late';
    else if (this.who[s] !== 'you' && R() < 0.05) {
      // into the net
      const T = (CX - this.dir(s) * 0.012 - from.x) / f.arcs[0].v.x,
        q = this.arc(
          from,
          new V(CX - this.dir(s) * 0.012, TOP + U(0.05, 0.11), from.z + (f.arcs[0].v.z || 0) * T),
          Math.max(0.12, T),
        );
      q.net = true;
      this.arcs = [q];
      this.hit = null;
    }
  }
  point(s) {
    this.score[s]++;
    this.state = 'dead';
    this.t = 0;
    this.hit = null;
    const a = this.score[0],
      b = this.score[1],
      won = Math.max(a, b) >= this.to && Math.abs(a - b) >= 2;
    this.pause = won ? 4.5 : this.who[0] === 'you' ? 1.3 : U(1.6, 2.6);
    this.won = won ? s : null;
    this.served = (this.served || 0) + 1;
    if (this.served % 2 === 0) this.serve = 1 - this.serve;
    for (const i of [0, 1]) this.mood(i, i === s, won);
    this.onPoint?.(s, won);
  }
  mood(i, glad, won) {
    const st = this.stance[i],
      p = this.who[i]?.p;
    if (!st || !p) return;
    if (won || R() < 0.35) {
      st.wT = 0.0001;
      p.play(glad ? 'cheer2' : pick(['nod', 'idle2']), { fade: 0.25, loop: !glad || won });
    }
  }
  roll(q) {
    // after a miss the ball drops, bounces on the floor and rolls away
    const p = this.pos,
      v = new V(q.v.x, q.v.y - G * q.T, q.v.z);
    this.loose = { p: p.clone(), v, n: 0 };
  }
  /** Where your bat is, from -1 (left, as you see it) to 1 across the table. */
  aim(k) {
    this.batT = CZ - k * (W / 2 + 0.16);
  }
  update(dt, clock) {
    const { T, pos } = this;
    this.t += dt;
    if (this.state === 'empty' || this.state === 'wait') {
      T.tshadow.visible = true;
      this.shadow();
      this.bodies(dt, clock);
      return;
    }
    if (this.state === 'ready' && this.t > this.pause) {
      this.state = 'serve';
      this.t = 0;
      this.loose = null;
      this.n = 0;
      for (const s of [0, 1])
        if (this.stance[s]) {
          this.stance[s].wT = 1;
          this.who[s].p.play('idle2', { fade: 0.4 });
        }
    }
    if (this.state === 'dead' && this.t > this.pause) {
      if (this.won !== null) {
        this.state = 'over';
        this.t = 0;
        this.onOver?.(this.won);
        return;
      }
      this.state = 'ready';
      this.t = 0;
      this.pause = 0.25;
      this.loose = null;
    }
    const s = this.serve,
      d = this.dir(s);
    if (this.state === 'ready' || (this.state === 'serve' && this.t < 1.05)) {
      // the server holds the ball, throws it up a little and hits it
      const h = this.holdAt(s),
        k = this.state === 'serve' ? this.t - 0.62 : -1;
      pos.copy(h);
      if (k > 0) pos.y += 0.36 * 2 * k - (G * k * k) / 2 + k * 1.25;
      if (this.state === 'ready' && this.who[s] === 'you') pos.set(CX + L / 2 + 0.1, TOP + 0.2, this.batZ);
    }
    if (this.state === 'serve' && this.t >= 1.05) {
      this.state = 'rally';
      const from = pos.clone(),
        b0 = new V(CX - d * U(0.42, 0.6), TOP + BR, from.z + (CZ - from.z) * 0.35),
        a0 = this.arc(from, b0, 0.24),
        f = this.flight(b0, s, this.who[0] === 'you' ? 2.7 : 3.4);
      this.arcs = [a0, ...f.arcs];
      this.hit = { s: 1 - s, p: f.hit, t: a0.T + f.T, T: a0.T + f.T };
      this.miss = this.who[1 - s] !== 'you' && R() < 0.05 ? 'late' : null;
      this.n = 1;
      this.S.fx('bat', from, 0.8);
      this.swung = { s, t: 0, p: from.clone() };
    }
    if (this.state === 'rally') {
      let left = dt;
      if (this.hit) this.hit.t -= dt;
      while (left > 0 && this.arcs.length) {
        const q = this.arcs[0],
          k = Math.min(left, q.T - q.t);
        q.t += k;
        left -= k;
        if (q.t >= q.T - 1e-6) {
          this.at(q, q.T, pos);
          this.arcs.shift();
          if (q.net) {
            this.S.fx('net', pos, 0.6);
            this.loose = { p: pos.clone(), v: new V(-q.v.x * 0.05, 0, 0), n: 0, net: true };
            this.point(this.dir(0) * q.v.x > 0 ? 1 : 0);
            break;
          }
          if (this.arcs.length) this.S.fx('table', pos, 0.7);
          else {
            const h = this.hit,
              a = this.who[h.s];
            let ok = !this.miss,
              aim = null;
            if (a === 'you') {
              const off = pos.z - this.batZ;
              ok = Math.abs(off) < 0.155;
              aim = CZ + clamp(off * 2.2 + this.batV * 0.16 + (CZ - pos.z) * 0.25, -0.42, 0.42);
            } else if (this.who[0] === 'you') aim = CZ + U(-0.4, 0.4) * Math.min(1, 0.55 + this.n * 0.05);
            if (ok) {
              this.swung = { s: h.s, t: 0, p: pos.clone() };
              this.shoot(h.s, pos.clone(), aim);
            } else {
              this.roll(q);
              this.point(1 - h.s);
            }
            break;
          }
        } else this.at(q, q.t, pos);
      }
    }
    if (this.loose) {
      const l = this.loose;
      l.v.y -= G * dt;
      l.p.addScaledVector(l.v, dt);
      const on = Math.abs(l.p.x - CX) < L / 2 && Math.abs(l.p.z - CZ) < W / 2 && l.p.y > TOP - 0.05,
        y = (on ? TOP : 0.015) + BR;
      if (l.p.y < y && l.v.y < 0) {
        l.p.y = y;
        if (l.v.y < -0.5) this.S.fx(on ? 'table' : 'floor', l.p, 0.5);
        l.v.y *= l.v.y < -0.5 ? -0.72 : 0;
        l.v.x *= 0.82;
        l.v.z *= 0.82;
      }
      l.v.x *= Math.exp(-0.5 * dt);
      l.v.z *= Math.exp(-0.5 * dt);
      pos.copy(l.p);
    }
    if (this.swung) this.swung.t += dt;
    if (this.who[0] === 'you') this.myBat(dt);
    this.shadow();
    this.bodies(dt, clock);
  }
  shadow() {
    const p = this.pos,
      s = this.T.tshadow,
      on = Math.abs(p.x - CX) < L / 2 + 0.02 && Math.abs(p.z - CZ) < W / 2 + 0.02 && p.y > TOP - 0.01,
      h = p.y - (on ? TOP : 0.016);
    s.position.set(p.x, (on ? TOP : 0.016) + 0.0022, p.z);
    s.scale.setScalar(1 + h * 1.6);
    s.material.opacity = 0.62 / (1 + h * 5);
  }
  holdAt(s) {
    const d = this.dir(s),
      st = this.stance[s],
      z = this.who[s] === 'you' ? this.batZ : (this.who[s]?.p.pos.z ?? CZ);
    return st?.ball ? st.ball.clone() : new V(CX - d * (L / 2 + 0.13), TOP + 0.21, z + d * 0.02);
  }
  myBat(dt) {
    const b = this.T.bats[0],
      z = this.batZ;
    this.batZ = damp(this.batZ, this.batT ?? CZ, 18, dt);
    this.batV = this.batV * 0.7 + ((this.batZ - z) / Math.max(dt, 1e-3)) * 0.3;
    const mine = this.hit?.s === 0,
      k = this.swung?.s === 0 ? this.swung.t : 9,
      reach = k < 0.35 ? Math.sin((k / 0.35) * Math.PI) * 0.17 : mine && this.hit.t < 0.3 ? -0.05 : 0,
      y = mine ? clamp(this.hit.p.y, 0.84, 1.15) : 0.96;
    this.batY = damp(this.batY ?? y, y, 9, dt);
    b.position.set(CX + L / 2 + 0.27 - reach, this.batY - 0.11, this.batZ);
    b.rotation.set(0, Math.PI / 2 - this.batV * 0.05, clamp((CZ - this.batZ) * 0.7, -0.5, 0.5) * -1, 'YXZ');
  }
  // ---- the players
  bodies(dt, clock) {
    for (const s of [0, 1]) {
      const a = this.who[s],
        st = this.stance[s];
      if (!st) continue;
      const p = a.p,
        d = this.dir(s),
        fwd = new V(d, 0, 0),
        rt = new V(0, 0, d),
        mine = this.hit && this.hit.s === s && this.state === 'rally',
        tau = mine ? -this.hit.t : this.swung?.s === s ? this.swung.t : 9,
        hz = mine ? this.hit.p.z : null;
      // step sideways so the ball comes to the bat
      if (st.wT > 0.5) {
        const want = clamp(mine ? hz - d * 0.3 : CZ - d * 0.12 + Math.sin(clock * 0.7 + s) * 0.03, CZ - 0.42, CZ + 0.42);
        st.vz = damp(st.vz || 0, clamp((want - p.pos.z) * 7, -1.5, 1.5), 9, dt);
        p.pos.z += st.vz * dt;
        p.pos.x = damp(p.pos.x, END[s] - d * (mine ? 0 : 0.05), 4, dt);
      }
      st.lean = 0.36 + (mine ? 0.05 : 0);
      const back = mine ? hz - p.pos.z : (this.swung?.p.z ?? CZ) - p.pos.z,
        fore = back * d > -0.02,
        side = fore ? 1 : -1;
      if (mine && tau < -0.3) st.fore = fore;
      const F = (st.fore ?? true) ? 1 : -1;
      void side;
      // the hand for a bat whose middle is at c
      const f = new V()
          .addScaledVector(rt, 0.86 * F)
          .addScaledVector(fwd, 0.3)
          .add(new V(0, -0.12, 0))
          .normalize(),
        up = new V().addScaledVector(fwd, -0.96 * F).addScaledVector(rt, 0.18 * F),
        ready = new V(p.pos.x, 0.98, p.pos.z).addScaledVector(fwd, 0.4).addScaledVector(rt, 0.14 + 0.05 * F),
        O = (o) => o.add(new V(0, Math.sin(clock * 2.2 + s * 2) * 0.008, 0));
      const hitP = mine ? this.hit.p.clone() : this.swung?.s === s ? this.swung.p.clone() : ready.clone();
      if (mine && this.miss) hitP.addScaledVector(rt, 0.17 * F).addScaledVector(new V(0, 1, 0), 0.05);
      const Up = up.clone().addScaledVector(f, -up.dot(f)).normalize(),
        sd = new V().crossVectors(f, Up).negate(),
        blade = f
          .clone()
          .multiplyScalar(0.085 + 0.13 * 0.55)
          .addScaledVector(sd, 0.13 * 0.835)
          .addScaledVector(Up, -0.026),
        meet = hitP.clone().sub(blade),
        wind = meet
          .clone()
          .addScaledVector(fwd, -0.24)
          .addScaledVector(rt, 0.1 * F)
          .add(new V(0, -0.07, 0)),
        after = meet
          .clone()
          .addScaledVector(fwd, 0.2)
          .addScaledVector(rt, -0.12 * F)
          .add(new V(0, 0.15, 0)),
        o = new V();
      let tw = 0;
      const t = tau + (this.miss && mine ? -0.05 : 0);
      if (t < -0.42) O(o.copy(ready));
      else if (t < -0.14) {
        const k = ease((t + 0.42) / 0.28);
        o.lerpVectors(ready, wind, k);
        tw = -0.36 * F * k;
      } else if (t < 0) {
        const k = (t + 0.14) / 0.14;
        o.lerpVectors(wind, meet, k * k * 0.45 + k * 0.55);
        tw = -0.36 * F * (1 - k);
      } else if (t < 0.16) {
        const k = 1 - (1 - t / 0.16) ** 2;
        o.lerpVectors(meet, after, k);
        tw = 0.26 * F * k;
      } else if (t < 0.55) {
        const k = ease((t - 0.16) / 0.39);
        o.lerpVectors(after, ready, k);
        tw = 0.26 * F * (1 - k);
      } else O(o.copy(ready));
      // serving: the free hand carries the ball
      const serving = this.serve === s && (this.state === 'ready' || this.state === 'serve'),
        L0 = new V(p.pos.x, 0.95, p.pos.z).addScaledVector(fwd, serving ? 0.4 : 0.3).addScaledVector(rt, serving ? -0.04 : -0.24);
      if (serving) {
        st.ball = L0.clone()
          .addScaledVector(fwd, 0.085)
          .add(new V(0, 0.045, 0));
        const k = this.state === 'serve' ? this.t : 0,
          b = this.pos;
        if (k > 0.6) {
          const m = b.clone().sub(blade),
            w = m
              .clone()
              .addScaledVector(fwd, -0.24)
              .add(new V(0, 0.02, 0))
              .addScaledVector(rt, 0.08);
          if (k < 0.9) o.lerpVectors(ready, w, ease((k - 0.6) / 0.3));
          else o.lerpVectors(w, m, (k - 0.9) / 0.15);
          tw = -0.2;
        }
        st.fore = true;
      }
      st.twist = damp(st.twist, tw, 22, dt);
      st.sway = damp(st.sway, clamp((st.vz || 0) * -d * 0.05, -0.08, 0.08), 6, dt);
      const H = st.hands.R,
        K = 1 - Math.exp(-(t > -0.16 && t < 0.2 ? 60 : 20) * dt);
      if (!H.set) {
        H.at.copy(o);
        H.set = 1;
        st.hands.L.at.copy(L0);
      }
      H.at.lerp(o, K);
      H.f.lerp(f, 1 - Math.exp(-14 * dt)).normalize();
      H.up.lerp(Up, 1 - Math.exp(-14 * dt)).normalize();
      H.pole.set(0, -1, 0).addScaledVector(rt, 0.55).addScaledVector(fwd, -0.35);
      const Q = st.hands.L;
      Q.at.lerp(L0, 1 - Math.exp(-9 * dt));
      Q.f.copy(fwd).addScaledVector(rt, 0.35).normalize();
      Q.up
        .set(0, serving ? -1 : 0.7, 0)
        .addScaledVector(rt, serving ? 0.1 : -0.6)
        .normalize();
      Q.pole.set(0, -1, 0).addScaledVector(rt, -0.5).addScaledVector(fwd, -0.3);
      p.look.copy(
        this.state === 'dead' && this.won !== null && this.who[1 - s]?.p ? this.who[1 - s].p.pos.clone().setY(1.6) : this.pos,
      );
      p.lookT = 0.85;
    }
  }
}
const pick = (a) => a[Math.floor(R() * a.length)];
