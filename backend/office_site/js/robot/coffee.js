// The coffee service: a humanoid robot that takes orders, makes coffee, carries it to people and brings the empty cups back.
//
// It only serves people. It knows nothing about a session, never changes one, and gives way to everybody who walks.
// Noxdock: it only brings coffee when somebody asks for it. People drink it at their desk, sip by sip. It clears empty cups, and
// cups that are still not finished after a quarter of an hour.
import * as THREE from 'three';
import { route, free, on as nav } from '../nav.js';
import { damp, wrap } from '../people.js';
import { Gait } from './gait.js';
import { DOCK } from './gear.js';
import { DRINKS, MOST as EACH } from '../orders.js';
import { shown } from '../plan.js';
const V = THREE.Vector3,
  R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)],
  clamp = THREE.MathUtils.clamp,
  yawOf = (fx, fy) => Math.atan2(fx, -fy);
export const LOW = 0.22; // below this it finishes what it carries and goes to charge
const LATE = 900, // seconds a cup may stand before it is cleared
  SIPS = 7,
  HOME = new V(),
  LIPS = new V(),
  AT = new V(),
  TILT = new V();
const MID = 0.045, // half the height of a cup
  SIDE = 0.2, // the right hand works this far to the right of the middle
  MOST = 12, // orders it accepts at once
  CARRY = new V(-0.2, 1.03, 0.36);
/** A place for a cup: where it stands (plan x, y and height) and where the robot faces while it puts it there. */
function spot(x, y, h, fx, fy, d = 0.5) {
  return { x, y, h, fx, fy, sx: x - fx * d - fy * SIDE, sy: y - fy * d + fx * SIDE };
}
const SHELF = [6.34, 6.47, 6.6, 6.73].map((x) => spot(x, 10.5, 0.891, 0, 1)),
  MACHINE = spot(7.11, 10.49, 0.925, 0, 1),
  SINK = spot(9.42, 10.56, 0.96, 0, 1, 0.56),
  WAIT = { sx: 6.6, sy: 9.35, fx: 0.25, fy: -1 };
// tables for people who aren't at a desk
export const TABLES = [
  spot(2.52, 3.1, 0.3765, 0, -1, 0.53),
  spot(2.85, 3.08, 0.3765, 0, -1, 0.53),
  spot(13.97, 9.08, 0.5165, 0, 1, 0.5),
  spot(7.85, 8.93, 0.9135, 0, -1),
  spot(9.75, 8.93, 0.9135, 0, -1),
  spot(15.93, 7.2, 1.0615, -1, 0),
  spot(15.93, 7.95, 1.0615, -1, 0),
  spot(2.72, 7.29, 0.7455, 0, 1),
  spot(2.45, 7.29, 0.7455, 0, 1),
];
export const JOBS = {
  wait: 'Waiting for orders',
  charge: 'Charging',
  off: 'Off duty at the charger',
};
export class Coffee {
  /** gear: cups, dock and screens (gear.js). on: whether the service runs. */
  constructor(sim, body, gear, { on = true } = {}) {
    Object.assign(this, { sim, body, gear, on });
    this.floor = 1; // Noxdock: one robot for both floors with desks. Each has a charger, and from there it goes to the other
    this.g = new Gait(body);
    this.g.place(DOCK.sx, -DOCK.sy, yawOf(DOCK.fx, DOCK.fy));
    this.as = { p: { pos: this.g.pos }, i: 1e6, spd: 0, seat: null, robot: true, floor: 1 }; // so that people walk around it
    this.queue = [];
    this.now = null; // the order it is working on
    this.battery = 0.83;
    this.charging = false;
    this.fault = '';
    this.job = JOBS.wait;
    this.clock = 0;
    this.served = 0;
    this.path = null;
    this.cups = gear.cups;
    this.cups.forEach((c, i) => {
      Object.assign(c, { at: 'home', who: null, home: SHELF[i], spot: SHELF[i], t: 0 });
      c.g.visible = true;
      gear.fill(c, 0);
      this.stand(c, SHELF[i]);
    });
    gear.stream.visible = false;
    this.run = this.life();
    this.run.next();
  }
  // ---- orders
  /** What the button for one person should say. */
  status(a) {
    if (!this.on) return { can: false, text: '' };
    // Noxdock: several for one person, each its own cup
    if (this.queue.filter((o) => o.who === a).length + (this.now?.who === a) >= EACH) return { can: false, text: 'Has enough ordered' };
    if (this.queue.length >= MOST) return { can: false, text: 'The robot has enough orders' };
    if (a.trip || this.sim.below(a)) return { can: false, text: 'Is outside just now' };
    if (this.where(a) === 3) return { can: false, text: 'Is in the restaurant just now' };
    return { can: !a.leaving && !a.going, text: 'Bring coffee' };
  }
  order(a, by = 'you', what = 'coffee') {
    if (!this.status(a).can || !this.sim.agents.includes(a)) return false;
    const o = { who: a, by, what: DRINKS[what] ? what : 'coffee', t: this.clock };
    if (by === 'you') {
      // your own orders come before the ones people made themselves
      const i = this.queue.findIndex((q) => q.by !== 'you');
      this.queue.splice(i < 0 ? this.queue.length : i, 0, o);
    } else this.queue.push(o);
    this.onOrder?.(o);
    return true;
  }
  /** The storey where somebody's cup goes: that of their desk. */
  where(a) {
    return a.home?.floor || a.floor || 1;
  }
  get folk() {
    return this.sim.upstairs(this.floor);
  }
  /** Whether it is on the storey you look at. While it charges it could be on either. */
  get there() {
    const f = shown();
    return f === this.floor || (f < 3 && this.docked);
  }
  get docked() {
    return Math.hypot(this.g.pos.x - DOCK.sx, this.g.pos.z + DOCK.sy) < 0.06;
  }
  /** To the other floor with desks, from charger to charger. */
  *to(f) {
    if (f === this.floor) return;
    if (!this.docked) {
      this.job = 'Going to the other floor';
      while (!(yield* this.go(DOCK))) yield* this.wait(1);
      yield* this.wait(1.5);
    }
    this.floor = this.as.floor = f;
    nav(f);
  }
  setOn(on) {
    this.on = on;
    if (!on) this.queue = [];
  }
  /** A cup that can go: empty, or left standing too long. Sooner when somebody waits for a clean one. */
  over(c) {
    return c.at === 'table' && !c.sip && (c.level <= 0 || c.age > LATE || (c.age > LATE / 3 && this.queue.length > 0 && !this.cups.some((o) => o.at === 'home')));
  }
  // ---- cups
  stand(c, s) {
    c.spot = s;
    c.g.position.set(s.x, s.h, -s.y);
    c.g.rotation.set(0, 0, 0);
    c.sh.visible = true;
    this.sim.R.probes.sample(s.x, s.h + 0.1, -s.y, c.ac);
  }
  taken(s) {
    return this.cups.some((c) => c.at !== 'hand' && c.at !== 'home' && c.floor === this.floor && Math.hypot(c.spot.x - s.x, c.spot.y - s.y) < 0.1);
  }
  /** The best place for somebody's cup: their desk if they have one, otherwise the nearest table the robot can get to. */
  place(a) {
    const S = this.sim,
      seat = [a.home, a.desk !== undefined && a.desk !== null && S.seats[a.desk], a.seat].find((s) => s?.kind === 'desk' && s.floor === this.floor);
    if (seat) {
      const L = DESK(seat).filter((s) => !this.taken(s));
      if (L.length) return L[0];
    }
    const p = a.p.pos,
      far = (s) => Math.hypot(s.x - p.x, s.y + p.z) + (this.crowded(s) ? 3 : 0);
    return TABLES.filter((s) => !this.taken(s) && (this.floor === 1 || s.x > 5 || s.y > 6)).sort((x, y) => far(x) - far(y))[0];
  }
  crowded(s) {
    return this.folk.some((o) => !o.seat && Math.hypot(o.p.pos.x - s.sx, o.p.pos.z + s.sy) < 0.55);
  }
  /** Somebody is where the robot has to stand, or is about to be. */
  occupied(s) {
    const who = s.seat?.who;
    if (who && who.seat !== s.seat && Math.hypot(who.p.pos.x - s.sx, who.p.pos.z + s.sy) < 2.2) return true;
    return this.folk.some((o) => (!o.seat || (o.p.mv && o.seat === s.seat)) && Math.hypot(o.p.pos.x - s.sx, o.p.pos.z + s.sy) < 0.8);
  }
  // ---- what it does; generators like everybody else's, one step a frame
  *life() {
    for (;;) {
      this.fault = '';
      if (this.battery < LOW) {
        this.fault = 'Battery low';
        yield* this.charge(this.queue.length ? 0.5 : 0.95);
        continue;
      }
      const empty = this.cups.filter((c) => this.over(c)),
        clean = this.cups.find((c) => c.at === 'home');
      if (this.queue.length && clean) {
        this.now = this.queue.shift();
        yield* this.to(this.where(this.now.who) === 2 ? 2 : 1);
        yield* this.serve(clean);
        this.now = null;
        continue;
      }
      if (empty.length) {
        const p = this.g.pos;
        if (!empty.some((c) => c.floor === this.floor)) yield* this.to(empty[0].floor || 1);
        for (const c of [...empty]) if (c.floor !== this.floor) empty.splice(empty.indexOf(c), 1);
        empty.sort((x, y) => Math.hypot(x.spot.sx - p.x, x.spot.sy + p.z) - Math.hypot(y.spot.sx - p.x, y.spot.sy + p.z));
        yield* this.collect(empty.find((c) => !this.crowded(c.spot)) || empty[0]);
        continue;
      }
      yield* this.rest();
    }
  }
  *wait(s) {
    let t = 0;
    while (t < s) t += yield;
  }
  *rest() {
    const more = () => (this.queue.length && this.cups.some((c) => c.at === 'home')) || this.cups.some((c) => this.over(c));
    if (!this.on) return yield* this.charge(2, more);
    this.job = JOBS.wait;
    if (Math.hypot(this.g.pos.x - DOCK.sx, this.g.pos.z + DOCK.sy) > 0.3) {
      yield* this.go(WAIT, more);
      let t = 0;
      while (t < 14 && !more() && this.on) {
        t += yield;
        const near = this.folk.filter((a) => a.p.pos.distanceTo(this.g.pos) < 5).sort((a, b) => a.p.pos.distanceTo(this.g.pos) - b.p.pos.distanceTo(this.g.pos))[0];
        this.g.lookT = near && Math.floor(this.clock / 4) % 3 ? 1 : 0;
        if (near) near.p.B.Head.getWorldPosition(this.g.look);
      }
      this.g.lookT = 0;
      if (more()) return;
    }
    yield* this.charge(2, more);
  }
  *charge(to, stop = () => false) {
    const g = this.g;
    if (Math.hypot(g.pos.x - DOCK.sx, g.pos.z + DOCK.sy) > 0.04) {
      this.job = 'Going to the charger';
      while (!(yield* this.go(DOCK, stop))) {
        if (stop()) return;
        yield* this.wait(1);
      }
    }
    this.charging = true;
    this.fault = '';
    try {
      while (this.battery < to && !stop()) {
        this.job = this.on ? (this.battery < 0.97 ? JOBS.charge : JOBS.wait) : JOBS.off;
        g.nap = damp(g.nap, 1, 1.5, yield);
      }
    } finally {
      this.charging = false;
    }
  }
  *serve(c) {
    const o = this.now,
      name = () => o.who.name,
      gone = () => !this.sim.agents.includes(o.who) || o.who.leaving || o.who.going || o.who.trip || this.where(o.who) !== this.floor;
    c.at = 'kept';
    c.floor = this.floor;
    const drink = () => DRINKS[o.what][0];
    this.job = `${drink()} for ${name()}: making it`;
    c.coffee.material.color.setHex(DRINKS[o.what][1]);
    this.top = 0.92 * (DRINKS[o.what][2] || 1);
    yield* this.take(c, c.home);
    yield* this.brew(c);
    for (let n = 0; ; n++) {
      if (gone()) {
        // they went home: whoever is next gets it
        const i = this.queue.findIndex((x) => this.where(x.who) === this.floor),
          q = i < 0 ? null : this.queue.splice(i, 1)[0];
        if (q) Object.assign(o, q, { what: o.what }); // the cup is already full
        else break;
      }
      const s = this.place(o.who);
      if (!s) break;
      this.job = `${drink()} for ${name()}: on its way`;
      this.going = o.who;
      const ok = yield* this.go(s, () => gone() || (n < 3 && this.place(o.who) !== s && !same(this.place(o.who), s)));
      if (!ok) {
        if (n > 6) break;
        yield* this.wait(0.3);
        continue;
      }
      yield* this.put(c, s);
      Object.assign(c, { at: 'table', floor: this.floor, who: o.who, t: -8, T: U(90, 150), full: this.top, age: 0, next: U(3, 7) });
      o.who.p.B.Head.getWorldPosition(this.g.look);
      this.g.lookT = 1;
      yield* this.wait(1.1);
      this.g.lookT = 0;
      this.served++;
      this.onServed?.(o, c);
      return;
    }
    this.job = 'Putting a cup back';
    yield* this.clean(c);
  }
  *collect(c) {
    this.job = c.level > 0 ? 'Collecting a cup that was left' : 'Collecting an empty cup';
    const s = c.spot;
    let tries = 0;
    while (!(yield* this.go(s, () => c.at !== 'table'))) {
      if (c.at !== 'table' || ++tries > 3) return void (yield* this.wait(1));
    }
    yield* this.take(c, s);
    c.who = null;
    yield* this.clean(c);
  }
  *clean(c) {
    this.job = 'Rinsing a cup';
    while (!(yield* this.go(SINK))) yield* this.wait(0.5);
    const y = this.g.yaw,
      at = new V(SINK.x, SINK.h + 0.05, -SINK.y);
    this.watch(at);
    yield* this.hand(at, y, 0.8);
    this.gear.fill(c, 0);
    let t = 0;
    while (t < 2.6) {
      this.rinsing = true;
      t += yield;
      this.g.hand.p.set(at.x + Math.sin(t * 5) * 0.018, at.y + Math.sin(t * 7) * 0.008, at.z);
    }
    this.rinsing = false;
    yield* this.carry(0.7);
    this.job = 'Putting a cup away';
    while (!(yield* this.go(c.home))) yield* this.wait(0.5);
    yield* this.put(c, c.home);
    c.at = 'home';
    c.floor = 0;
    c.who = null;
  }
  *brew(c) {
    const S = this.sim,
      busy = S.busy;
    let t = 0;
    // whoever stands at the machine finishes first
    while (busy.coffee0 && (t += yield) < 25);
    busy.coffee0 = this.hold = true;
    try {
      while (!(yield* this.go(MACHINE))) yield* this.wait(0.5);
      yield* this.put(c, MACHINE, true);
      c.at = 'kept';
      yield* this.wait(0.7);
      this.pours = true;
      for (t = 0; t < 7; t += yield) this.gear.fill(c, Math.min(this.top, (t / 6.6) * this.top));
      this.pours = false;
      yield* this.wait(0.8);
      yield* this.take(c, MACHINE);
    } finally {
      this.pours = this.gear.stream.visible = false;
      busy.coffee0 = this.hold = false;
    }
  }
  // ---- hands
  right(k, back, out) {
    const y = this.g.yaw;
    return out.set(-Math.cos(y) * k - Math.sin(y) * back, 0, Math.sin(y) * k - Math.cos(y) * back);
  }
  watch(p) {
    this.g.look.copy(p);
    this.g.lookT = 1;
  }
  /** Moves the hand to a place in the room, eased at both ends. */
  *hand(to, yaw, T, up = 0) {
    const g = this.g,
      h = g.hand,
      from = h ? g.point(h, new V()) : g.held(new V());
    g.hand = { p: from.clone(), yaw: h ? (h.local ? g.yaw + (h.yaw || 0) : h.yaw) : g.yaw };
    const y0 = g.hand.yaw;
    let t = 0;
    while (t < 1) {
      t = Math.min(1, t + (yield) / T);
      const e = t * t * t * (t * (6 * t - 15) + 10);
      g.hand.p.lerpVectors(from, to, e).y += Math.sin(Math.PI * e) * up;
      g.hand.yaw = y0 + wrap(yaw - y0) * e;
    }
  }
  /** Holds the cup in front, moving along with the body. */
  *carry(T) {
    const g = this.g,
      from = g.point(g.hand, new V()).sub(g.pos).applyAxisAngle(UP, -g.yaw),
      y0 = wrap((g.hand.local ? g.yaw : 0) + g.hand.yaw - g.yaw);
    g.hand = { p: from.clone(), yaw: y0, local: true };
    let t = 0;
    while (t < 1) {
      t = Math.min(1, t + (yield) / T);
      const e = t * t * (3 - 2 * t);
      g.hand.p.lerpVectors(from, CARRY, e);
      g.hand.yaw = y0 * (1 - e);
    }
  }
  *take(c, s) {
    const g = this.g,
      y = yawOf(s.fx, s.fy),
      p = new V(s.x, s.h + MID, -s.y),
      off = new V();
    if (Math.hypot(g.pos.x - s.sx, g.pos.z + s.sy) > 0.06) while (!(yield* this.go(s))) yield* this.wait(0.5);
    this.watch(p);
    g.grip = 0.1;
    yield* this.hand(this.right(0.1, 0.05, off).add(p).setY(p.y + 0.02), y, 1 + Math.max(0, 0.9 - p.y) * 1.3);
    yield* this.hand(p, y, 0.45);
    g.grip = 0.56;
    yield* this.wait(0.4);
    c.at = 'hand';
    c.sh.visible = false;
    this.cup = c;
    yield* this.hand(off.copy(p).setY(p.y + 0.09), y, 0.4);
    yield* this.carry(0.8);
    g.lookT = 0;
  }
  *put(c, s, stay = false) {
    const g = this.g,
      y = yawOf(s.fx, s.fy),
      p = new V(s.x, s.h + MID, -s.y),
      off = new V();
    this.watch(p);
    yield* this.hand(off.copy(p).setY(p.y + 0.07), y, 1 + Math.max(0, 0.9 - p.y) * 1.3); // slower when it has to bend down
    yield* this.hand(p, y, 0.5);
    this.cup = null;
    c.at = 'table';
    this.stand(c, s);
    g.grip = 0.1;
    yield* this.wait(0.35);
    yield* this.hand(this.right(0.1, 0.06, off).add(p).setY(p.y + 0.02), y, 0.45);
    if (!stay) yield* this.carry(0.45);
    g.hand = null;
    g.lookT = 0;
  }
  // ---- walking
  /** Walks to a place and turns to face what's there. False if it was called off or couldn't get there. */
  *go(s, stop = () => false) {
    const g = this.g,
      S = this.sim,
      x = s.sx,
      z = -s.sy,
      yaw = yawOf(s.fx, s.fy),
      others = () => this.folk.concat(S.tray && this.floor === 1 ? [S.tray.as] : []),
      still = () => others().filter((o) => !o.seat && (o.spd || 0) < 0.15 && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) > 0.45).map((o) => o.p.pos);
    let pts = route(g.pos.x, g.pos.z, x, z, still()),
      k = 1,
      wait = 0,
      hold = false,
      plan = 0,
      ok = true,
      dt = yield;
    for (;;) {
      if (stop()) {
        ok = false;
        break;
      }
      this.way = pts;
      this.wayK = k;
      let q = pts[k],
        d = Math.hypot(q.x - g.pos.x, q.z - g.pos.z);
      while (k < pts.length - 1 && d < 0.35) {
        q = pts[++k];
        d = Math.hypot(q.x - g.pos.x, q.z - g.pos.z);
      }
      const last = k === pts.length - 1;
      let left = d;
      for (let i = k; i < pts.length - 1; i++) left += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
      if (last && d < 0.02) break;
      const err = d > 0.12 ? wrap(Math.atan2(q.x - g.pos.x, q.z - g.pos.z) - g.yaw) : 0;
      // people go first: it slows down, keeps to the right, stops, and after a moment looks for another way
      let room = 1,
        side = 0;
      const sn = Math.sin(g.yaw),
        cs = Math.cos(g.yaw);
      for (const o of others()) {
        if (o.seat) continue;
        const dx = o.p.pos.x - g.pos.x,
          dz = o.p.pos.z - g.pos.z,
          r = Math.hypot(dx, dz);
        if (r > 1.7 || r < 1e-3) continue;
        const f = (dx * sn + dz * cs) / r,
          off = Math.abs(dx * cs - dz * sn);
        if (f < 0.25 || (last && r > left + 0.45)) continue;
        // the route already leads around people who stand still, so it may pass them more closely
        const stands = o.robot || (o.spd || 0) < 0.15;
        if (off < (stands ? 0.46 : 0.62)) {
          room = Math.min(room, clamp((r - (stands ? 0.54 : 0.68)) / 0.8, 0, 1));
          if (!stands) side -= (1.7 - r) * 0.35;
        }
      }
      // never into the place where somebody stands, sits down or gets up
      hold = left > 0.7 && left < 1.8 && this.occupied(s);
      if (hold) room = Math.min(room, clamp((left - 1.1) / 0.6, 0, 1));
      wait = room < 0.08 ? wait + dt : Math.max(0, wait - dt * 0.5);
      if (wait > 4) this.fault = 'Way blocked, waiting';
      else if (this.fault === 'Way blocked, waiting' && wait < 1) this.fault = '';
      if (wait > 16) {
        ok = false;
        break;
      }
      if (wait > 2.2 && !hold) room = Math.max(room, wait % 3 > 1.4 ? 0.25 : 0); // edges past somebody who stays where they are
      if ((plan += dt) > (wait > 1 ? 1.2 : 2.5) && !last) {
        plan = 0;
        pts = route(g.pos.x, g.pos.z, x, z, still());
        k = 1;
        dt = yield;
        continue;
      }
      const top = this.cup ? 0.78 : 0.88,
        // for the last steps it walks forward only if the place is ahead. Otherwise it would walk away as fast as it is drawn there
        ahead = last && d < 0.45 ? Math.max(0, ((q.x - g.pos.x) * sn + (q.z - g.pos.z) * cs) / d) : 1,
        v = Math.min(top * Math.max(0, 1 - Math.abs(err) * 1.6) * room * ahead, Math.sqrt(2 * 0.55 * left) + 0.03);
      g.v += clamp(v - g.v, -1.9 * dt, 0.95 * dt);
      const turn = clamp(wrap(err + (last ? 0 : side)) * 3.2, -1, 1) * 1.15;
      g.w = damp(g.w, turn, 9, dt);
      g.yaw = wrap(g.yaw + g.w * dt);
      let nx = g.pos.x + Math.sin(g.yaw) * g.v * dt,
        nz = g.pos.z + Math.cos(g.yaw) * g.v * dt;
      if (!free(nx, nz) && free(g.pos.x, g.pos.z)) {
        nx = g.pos.x + ((q.x - g.pos.x) / d) * g.v * dt;
        nz = g.pos.z + ((q.z - g.pos.z) / d) * g.v * dt;
      }
      const mix = last ? Math.max(0, 1 - d / 0.45) * Math.min(1, 3.5 * dt) : 0;
      g.pos.x = nx + (x - nx) * mix;
      g.pos.z = nz + (z - nz) * mix;
      g.left = left;
      dt = yield;
    }
    this.way = null;
    while (g.v > 0) {
      if (!ok) {
        g.pos.x += Math.sin(g.yaw) * g.v * dt;
        g.pos.z += Math.cos(g.yaw) * g.v * dt;
      }
      g.v = ok ? 0 : Math.max(0, g.v - 1.9 * dt);
      g.left = 0;
      dt = yield;
    }
    g.left = 0;
    if (!ok) {
      g.w = 0;
      return false;
    }
    // turns on the spot, then stands with both feet where they belong
    for (;;) {
      const e = wrap(yaw - g.yaw);
      g.w = damp(g.w, clamp(e * 3, -1.1, 1.1), 9, dt);
      if (Math.abs(e) < 0.012) break;
      g.yaw = wrap(g.yaw + g.w * dt);
      g.pos.x = damp(g.pos.x, x, 3, dt);
      g.pos.z = damp(g.pos.z, z, 3, dt);
      dt = yield;
    }
    g.yaw = yaw;
    g.w = 0;
    for (let t = 0; t < 0.25 && !(g.air === null && t > 0.12); t += yield);
    return true;
  }
  // ---- every frame
  update(dt) {
    if (dt <= 0) return;
    const g = this.g,
      S = this.sim,
      gear = this.gear;
    this.clock += dt;
    this.queue = this.queue.filter((o) => S.agents.includes(o.who) && !o.who.leaving && !o.who.going);
    this.battery = clamp(this.battery + dt * (this.charging ? 0.006 : -(0.00012 + 0.00055 * g.v + (this.cup ? 0.00008 : 0))), 0.02, 1);
    this.run.next(dt);
    if (!this.charging) g.nap = damp(g.nap, 0, 3, dt);
    g.update(dt);
    this.as.spd = g.v;
    if (this.cup) {
      const c = this.cup;
      g.held(c.g.position).y -= MID;
      c.g.rotation.y = g.yaw;
      S.R.probes.sample(c.g.position.x, c.g.position.y + 0.1, c.g.position.z, c.ac);
    }
    for (const c of this.cups)
      if (c.at === 'table' && (c.age = (c.age || 0) + dt) && c.who && c.level > 0) {
        if (c.spot.seat) this.drink(c, dt); // at a desk, sip by sip
        // at a table it gets less while somebody is near
        else if (Math.hypot(c.who.p.pos.x - c.spot.x, c.who.p.pos.z + c.spot.y) < 2)
        if ((c.t += dt) > 0) gear.fill(c, c.t > c.T ? 0 : (c.full || 0.92) * (1 - c.t / c.T));
      }
    S.R.probes.sample(g.pos.x, 1.0, g.pos.z, this.body.ac);
    this.body.eye.emissiveIntensity = damp(this.body.eye.emissiveIntensity, 2.2 - 1.7 * g.nap, 3, dt);
    // Noxdock: cups on their shelf are on both floors, and the others where they stand
    const now = shown();
    this.body.root.visible = this.there;
    for (const c of this.cups) c.g.visible = c.at === 'home' ? now < 3 : now === (c.at === 'table' && c.floor ? c.floor : this.floor);
    gear.stream.visible = this.pours && now === this.floor;
    gear.bar.scale.y = Math.max(0.02, this.battery);
    gear.level.emissive.setHex(this.battery < LOW ? 0xf09a2e : 0x46d6a4);
    gear.robot.position.set(g.pos.x, 0.95, g.pos.z);
    gear.robot.updateMatrixWorld();
  }
  /** Somebody at the desk takes the cup, drinks and puts it back. The cup really gets emptier. */
  drink(c, dt) {
    const a = c.who,
      p = a.p,
      here = a.seat === c.spot.seat && !p.mv && !p.hook && p.keys && !a.leaving && a.state !== 'need' && a.login == null;
    if (!c.sip) {
      if (!here || (c.next -= dt) > 0 || this.cups.some((o) => o.sip && o.who === a)) return;
      c.sip = { t: 0, from: c.level, to: Math.max(0, c.level - (c.full || 0.92) / SIPS) };
      if (c.sip.to < 0.06) c.sip.to = 0;
      if (!p.ikT) p.play('sit', { fade: 0.6 }); // looking ahead, not around
      c.sip.look = p.lookT;
    }
    const s = c.sip;
    s.t = here ? s.t + dt : Math.max(s.t, 4.4) + dt * 3; // called away: it goes back at once
    const t = s.t,
      ease = (x0, x1) => THREE.MathUtils.smoothstep(t, x0, x1),
      up = ease(1, 2.3) - ease(3.7, 5),
      tip = ease(2.2, 2.8) - ease(3.2, 3.8),
      k = p.keys;
    if (t < 5.2 && here) {
      p.look.copy(a.seat.screen);
      p.lookT = 0.8;
    } else p.lookT = s.look;
    HOME.set(c.spot.x, c.spot.h, -c.spot.y);
    // the mouth, from the eyes
    p.B.LEyeBlinkTop.getWorldPosition(LIPS).add(p.B.REyeBlinkTop.getWorldPosition(AT)).multiplyScalar(0.5);
    LIPS.addScaledVector(k.fwd, 0.056).y -= 0.163;
    AT.lerpVectors(HOME, LIPS, up).addScaledVector(k.fwd, Math.sin(up * Math.PI) * 0.05);
    c.g.position.copy(AT);
    TILT.copy(k.right);
    c.g.quaternion.setFromAxisAngle(TILT, tip * (0.35 + 0.5 * (1 - s.to)));
    c.sh.visible = up < 0.02;
    if (t > 2.6) this.gear.fill(c, THREE.MathUtils.lerp(s.from, s.to, ease(2.6, 3.4)));
    const r = (p.reach ??= { w: 0, p: new V(), f: new V(), up: new V() });
    r.w = ease(0, 0.95) * (1 - ease(5.1, 5.9));
    r.p.copy(AT).addScaledVector(k.fwd, -0.085).addScaledVector(k.right, -0.045);
    r.p.y += 0.048;
    r.f.copy(k.fwd).addScaledVector(k.right, 0.12).normalize();
    r.up.copy(k.right).negate();
    if (t > 5.9) {
      p.reach = c.sip = null;
      this.stand(c, c.spot);
      c.next = U(30, 75);
    }
  }
  /** Lets go of everything, for a switch to another kind of day. */
  end() {
    for (const c of this.cups) if (c.sip) c.who.p.reach = c.sip = null;
    this.run.return();
    if (this.hold) this.sim.busy.coffee0 = false;
    this.g.hand = null;
    this.cup = null;
  }
}
const UP = new V(0, 1, 0),
  desks = new Map(),
  same = (a, b) => a && b && a.x === b.x && a.y === b.y;
/** Two places for a cup on a desk, left of the keyboard. */
function DESK(seat) {
  if (!desks.has(seat.id)) {
    const c = Math.cos(seat.rz),
      s = Math.sin(seat.rz);
    desks.set(
      seat.id,
      [
        [-0.47, 0.13],
        [-0.35, 0.215],
      ].map(([x, y]) => Object.assign(spot(seat.origin[0] + x * c - y * s, seat.origin[1] + x * s + y * c, 0.7435, ...seat.f, y + 0.33), { seat })),
    );
  }
  return desks.get(seat.id);
}
