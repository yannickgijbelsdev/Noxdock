// People in the room: walking, sitting, standing and simple errands (Office).
// live.js puts real agents in the same room.
import * as THREE from 'three';
import { Person, damp, wrap } from './people.js';
import { route, free, blockDisc, on } from './nav.js';
import { moreDesks, CHAIRS, shown, view } from './plan.js';
import { GROUND, BENCHES, DOOR as ENTRY } from './street.js';
import { bite } from './orders.js';
import { STAIRS, steps } from './lift.js';
import { SPOT as BENCHSPOT } from './robot/bench.js';
import { PROBE } from './robot/lab.js';

const R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)];
/** The glass door upstairs, and the way through it: in the office, in the lobby, in the lift. Then the step in front of the entrance. */
export const DOOR = { x: 18, z: -5.44, w: 1.04, h: 2.16 },
  IN = [17.3, DOOR.z],
  OUT = [18.95, DOOR.z],
  HALL = [18.95, -8.72], // see entrance.js, and outside.js for the lift below it
  STEP = [ENTRY.x, 2.1];
export const STATE = {
  work: ['Working', '#1f8f6b'],
  think: ['Thinking', '#3b7dd8'],
  walk: ['On the move', '#7a8a8c'],
  meet: ['In a meeting', '#8a63c9'],
  talk: ['Talking', '#8a63c9'],
  rest: ['Idle', '#9aa5a5'],
  need: ['Needs you', '#e07b00'],
  failed: ['Stopped by an error', '#c23b2e'],
  quiet: ['No news', '#87908f'],
  off: ['Off duty', '#e7a977'], // not an agent: see fun/fun.js
};
export const PLACES = {
  // standing spots: x, y (plan), facing direction
  coffee: [
    [7.2, 10.0, 0, 1],
    [7.9, 9.55, 0.2, 1],
  ],
  island: [
    [10.5, 8.7, -1, 0],
    [8.2, 9.5, 0.1, -1],
    [9.5, 9.5, 0, -1],
  ],
  shelf: [
    [12.9, 10.28, 0, 1],
    [14.6, 10.28, 0, 1],
    [15.2, 10.2, -0.4, 1],
  ],
  board: [
    [16.85, 7.0, 1, 0.1],
    [16.9, 8.15, 1, -0.1],
  ],
  fleet: [
    [7.0, 8.55, -1, -0.1],
    [6.95, 7.55, -1, 0.35],
  ],
  bench: [BENCHSPOT],
  probe: [PROBE],
  window: [
    [6.3, 0.75, 0, -1],
    [11, 0.75, 0, -1],
  ],
};
export const yawOf = (fx, fy) => Math.atan2(fx, -fy); // plan direction -> three.js yaw

export class Agent {
  constructor(o, i, sim) {
    Object.assign(this, o);
    this.i = i;
    this.sim = sim;
    this.p = new Person(sim.lib, o.av, sim.scene, sim.R.probes);
    this.log = [];
    this.state = 'work';
    this.task = o.tasks[0][0];
    this.doing = o.tasks[0][1];
    this.prog = U(0.15, 0.7);
    this.tn = 0;
    this.q = null;
    this.spd = 0;
    this.radius = 0.3;
    this.floor = 1; // Noxdock: the storey they are on, see plan.js
  }
  set(state, doing) {
    this.state = state;
    if (doing) this.doing = doing;
  }
  emit(type, text) {
    this.log.unshift({ t: this.sim.clock, type, text });
    if (this.log.length > 14) this.log.pop();
    this.sim.onEvent?.(this, type, text);
  }
  nextTask() {
    this.tn++;
    const t = this.tasks[this.tn % this.tasks.length];
    this.emit('task.done', `Finished: ${this.task}`);
    this.task = t[0];
    this.doing = t[1];
    this.prog = 0.04;
    this.emit('task.start', `Started: ${t[0]}`);
  }
}

const GLOW = new THREE.Vector3(0.5, 0.62, 0.66);
export class Office {
  constructor(lib, room, scene) {
    this.lib = lib;
    this.R = room;
    this.scene = scene;
    this.clock = 0;
    this.speed = 1;
    this.pausedNeed = 0;
    this.out = 0;
    // Noxdock: the second floor has the same places, and eight desks more
    const more = moreDesks(room.layout).seats,
      all = [...room.layout.seats.map((s) => ({ ...s, n: s.id, floor: 1 })), ...room.layout.seats.map((s) => ({ ...s, id: 30 + s.id, n: s.id, floor: 2 })), ...more.map((s) => ({ ...s, floor: 2 }))];
    this.seats = all.map((s) => {
      const back = s.kind === 'desk' ? 0.03 : 0.02,
        x = s.p[0] - s.f[0] * back,
        y = s.p[1] - s.f[1] * back,
        ch = room.makeChair(s.kind === 'desk' ? null : [0.42, 0.4, 0.37]);
      const o = { ...s, x, z: -y, yaw: yawOf(s.f[0], s.f[1]), chair: ch, slide: 1, slideT: 1, off: U(-0.5, 0.5), who: null };
      if (s.kind === 'desk') {
        const c = Math.cos(s.rz),
          k = Math.sin(s.rz),
          w = (a, b) => [s.origin[0] + a * c - b * k, s.origin[1] + a * k + b * c],
          q = w(-0.02, 0.17),
          sc = w(0, 0.56);
        o.keys = {
          p: new THREE.Vector3(q[0], 0.7405, -q[1]),
          fwd: new THREE.Vector3(s.f[0], 0, -s.f[1]),
          right: new THREE.Vector3(s.f[1], 0, s.f[0]),
        };
        o.screen = new THREE.Vector3(sc[0], 1.08, -sc[1]);
      }
      blockDisc(x - s.f[0] * 0.1, -(y - s.f[1] * 0.1), 0.28, s.floor);
      room.floors.at(s.floor).add(ch);
      return o;
    });
    this.sofas = [
      { x: 0.98, y: 2.35, f: [1, 0], h: 0 },
      { x: 4.5, y: 3.43, f: [-0.93, 0.34] },
      { x: 12.98, y: 9.3, f: [0.33, -0.94] },
    ].map((s) => ({ ...s, z: -s.y, yaw: yawOf(...s.f), who: null, floor: 1 }));
    /** The chairs of the restaurant. */
    this.diner = CHAIRS.map(([x, y, fx, fy]) => ({ kind: 'diner', floor: 3, x, y, z: -y, yaw: yawOf(fx, fy), who: null }));
    for (const s of this.diner) blockDisc(s.x, s.z, 0.2, 3);
    this.benches = BENCHES.map((s) => ({ ...s, who: null })); // in front of the building
    this.agents = [];
    this.busy = {};
    this.gear = this.coffee = this.tray = null; // benches and cups, the coffee robot, the tray robot: see robot/
    this.shadows();
  }
  /** Takes the people, chairs and loose things out of the room again, for a switch to another kind of day. */
  clear() {
    this.coffee?.end();
    this.gear?.noKits();
    for (const a of [...this.agents]) this.drop(a);
    for (const s of this.seats) {
      s.chair.removeFromParent();
      s.laptop?.removeFromParent();
    }
    this.blob.removeFromParent();
  }
  /** Everybody with a body: the people, and you if you walk around (you.js). Nothing that counts agents may use this. */
  get all() {
    return this.you ? [...this.agents, this.you] : this.agents;
  }
  /** Noxdock: the place with this number on the storey you look at. */
  at(n) {
    const f = shown();
    return this.seats.find((s) => s.n === n && s.floor === f) || NOWHERE;
  }
  /** Everybody who is on one of the storeys upstairs. */
  upstairs(f) {
    return this.agents.filter((a) => a.floor === f && !this.below(a));
  }
  /** Every place to sit on the storey somebody is on. */
  places(a) {
    return this.below(a) ? this.benches : [...this.seats, ...this.sofas, ...this.diner].filter((s) => s.floor === a.floor || s.who === a);
  }
  /** Who takes up room where somebody walks. */
  near(a) {
    return (this.bodies || this.agents).filter((o) => this.level(a, o));
  }
  /** Whether you could see somebody from where you look. */
  seen(a) {
    return this.below(a) ? view.out : !view.out && a.floor === view.n;
  }
  /** Looks that somebody has, or is about to get. */
  looks(but = null) {
    return new Set(this.all.filter((a) => a !== but).map((a) => a.want || a.av));
  }
  /** Gives somebody another look. It changes as soon as it's loaded and nothing is in the way. */
  look(a, id) {
    a.want = id === a.av ? null : id;
    if (a.want)
      this.lib.load(id).then((ok) => {
        if (!ok && a.want === id) a.want = null;
      });
  }
  change(a) {
    if (!this.lib.has(a.want) || !a.p.can(a.want)) return;
    a.av = a.want;
    a.want = null;
    a.p.wear(a.av);
    this.onLook?.(a);
  }
  drop(a) {
    this.hold(a, null);
    a.p.hook = null;
    a.p.root.removeFromParent();
    a.p.mixer.stopAllAction();
    a.p.bare();
    for (const m of a.p.meshes) {
      m.material.dispose();
      m.skeleton?.dispose();
    }
    if (a.you) return;
    this.agents.splice(this.agents.indexOf(a), 1);
    this.onLeave?.(a);
  }
  // ---- building blocks; each is a generator that yields once per frame and receives dt
  *wait(s) {
    let t = 0;
    while (t < s) t += yield;
  }
  *walk(a, x, z, yaw = null) {
    yield* this.across(a, z);
    const p = a.p;
    a.set('walk');
    const still = () =>
      this.near(a)
        .filter((o) => o !== a && !o.seat && o.spd < 0.15 && this.level(a, o) && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) > 0.5)
        .map((o) => o.p.pos);
    let pts = route(p.pos.x, p.pos.z, x, z, still()),
      k = 1,
      plan = 0,
      dt = yield,
      stuck = 0,
      slow = 0;
    const top = (p.g === 'm' ? 1.18 : 1.2) * (a.hurry || 1),
      clip = 'walk',
      ref = p.C[clip].speed;
    let started = false,
      px = p.pos.x,
      pz = p.pos.z,
      hold = 0,
      pass = 0;
    p.lookT = 0;
    p.ikT = 0;
    p.talking = false;
    for (;;) {
      // aim a little ahead along the path so corners are rounded
      let ax = pts[k].x,
        az = pts[k].z,
        d = Math.hypot(ax - p.pos.x, az - p.pos.z);
      while (k < pts.length - 1 && d < 0.32) {
        k++;
        ax = pts[k].x;
        az = pts[k].z;
        d = Math.hypot(ax - p.pos.x, az - p.pos.z);
      }
      const last = k === pts.length - 1,
        want = Math.atan2(ax - p.pos.x, az - p.pos.z),
        err = wrap(want - p.yaw);
      if (last && (d < 0.05 || (d < 0.45 && (slow += a.spd < 0.2 ? dt : -dt) > 1.6))) break;
      // keep to the right and slow down when somebody is in front
      let block = 1,
        side = 0;
      for (const o of this.near(a))
        if (o !== a && this.level(a, o)) {
          const dx = o.p.pos.x - p.pos.x,
            dz = o.p.pos.z - p.pos.z,
            r = Math.hypot(dx, dz);
          if (r < 1.25 && !o.seat) {
            const f = (dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw)) / r;
            if (f > 0.3) {
              side -= (1.25 - r) * 1.1;
              if (o.robot && a.hurry > 1) side *= 0.5; // no robot holds up somebody on the way to a session
              else if (r < 0.62) block = Math.min(block, o.i < a.i ? 0.12 : 0.7);
            }
          }
        }
      // two people who keep giving way to each other: after a moment one simply goes on
      if (Math.hypot(p.pos.x - px, p.pos.z - pz) > 0.3) {
        px = p.pos.x;
        pz = p.pos.z;
        hold = 0;
      } else if ((hold += dt) > 1.8) {
        hold = 0;
        pass = 1.8;
      }
      if ((pass -= dt) > 0) {
        block = 1;
        side *= 0.25;
      }
      let v = top * Math.min(1, last ? d / 0.55 + 0.12 : 1) * Math.max(0.12, 1 - Math.abs(err) * 0.85) * block;
      a.spd = damp(a.spd, v, v > a.spd ? 3.2 : 6, dt);
      p.setYaw(
        p.yaw + THREE.MathUtils.clamp(wrap(err + side), -3.4 * dt, 3.4 * dt) * Math.min(1, 0.25 + Math.abs(err) * 1.6 + 0.5),
      );
      let nx = p.pos.x + Math.sin(p.yaw) * a.spd * dt,
        nz = p.pos.z + Math.cos(p.yaw) * a.spd * dt;
      if (!free(nx, nz) && free(p.pos.x, p.pos.z)) {
        nx = p.pos.x + ((ax - p.pos.x) / d) * a.spd * dt;
        nz = p.pos.z + ((az - p.pos.z) / d) * a.spd * dt;
      }
      // around the coffee robot, not through it
      const c = this.coffee?.g.pos,
        rc = c && p.pos.y > -1 && a.floor === this.coffee.floor ? Math.hypot(nx - c.x, nz - c.z) : 9;
      if (rc < 0.46 && rc > 0.01 && !(last && d < 0.45)) {
        const e = Math.min(0.46 - rc, 0.5 * dt) / rc,
          // sideways too, so that nobody pushes straight against it
          s = (nx - c.x) * Math.cos(p.yaw) - (nz - c.z) * Math.sin(p.yaw) < 0 ? -1 : 1,
          ox = nx + (nx - c.x) * e + Math.cos(p.yaw) * s * 0.35 * dt,
          oz = nz + (nz - c.z) * e - Math.sin(p.yaw) * s * 0.35 * dt;
        if (free(ox, oz)) [nx, nz] = [ox, oz];
      }
      const mix = last ? Math.max(0, 1 - d / 0.5) : 0;
      p.pos.x = nx + (ax - nx) * mix * Math.min(1, 5 * dt);
      p.pos.z = nz + (az - nz) * mix * Math.min(1, 5 * dt);
      if (a.spd > 0.1 || !started) {
        p.play(clip, { fade: 0.28, rate: Math.max(0.55, a.spd / ref) });
        started = true;
      }
      stuck += dt;
      if (stuck > 40) {
        p.pos.x = x;
        p.pos.z = z;
        break;
      }
      if ((plan += dt) > 1.4 && !last) {
        plan = 0;
        if (this.near(a).some((o) => o !== a && !o.seat && Math.hypot(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z) < 2.4)) {
          pts = route(p.pos.x, p.pos.z, x, z, still());
          k = 1;
        }
      }
      dt = yield;
    }
    a.spd = 0;
    if (yaw !== null) yield* this.face(a, yaw);
    else p.play('idle', { fade: 0.3 });
  }
  /** The place in the lift with the most room around it. */
  inLift(a) {
    const L = [[0, 0], [-0.36, -0.32], [0.36, -0.32], [-0.36, 0.3], [0.36, 0.3]],
      room = ([x, z]) => Math.min(0.5, ...this.all.filter((o) => o !== a && this.level(a, o)).map((o) => Math.hypot(o.p.pos.x - HALL[0] - x, o.p.pos.z - HALL[1] - z))),
      [x, z] = L.reduce((b, q) => (room(q) > room(b) + 0.01 ? q : b));
    return [HALL[0] + x, a.p.pos.y, HALL[1] + z];
  }
  /** Into the lift, and gone once its doors have closed. */
  *ride(a) {
    yield* this.go(a, HALL[0], HALL[1] + 0.75);
    const [x, , z] = this.inLift(a);
    yield* this.go(a, x, z);
    a.spd = 0;
    yield* this.face(a, 0);
    for (let t = 0; t < 1.1 && !a.back; t += yield);
  }
  *go(a, x, z) {
    // a straight line, for the doorway, where the floor grid has no paths
    const p = a.p;
    p.lookT = 0;
    p.ikT = 0;
    p.typing = false;
    p.play('walk', { fade: 0.25 });
    const ref = p.C.walk.speed;
    let dt = yield,
      t = 0;
    for (;;) {
      const dx = x - p.pos.x,
        dz = z - p.pos.z,
        d = Math.hypot(dx, dz);
      if (d < 0.12 || t > 8) break;
      t += dt;
      const e = wrap(Math.atan2(dx, dz) - p.yaw);
      let v = 1.15 * Math.max(0.1, 1 - Math.abs(e) * 0.8);
      for (const o of this.all)
        if (o !== a && !o.seat && o.i < a.i && this.level(a, o)) {
          const ox = o.p.pos.x - p.pos.x,
            oz = o.p.pos.z - p.pos.z,
            r = Math.hypot(ox, oz);
          if (r < 0.7 && (ox * dx + oz * dz) / (r * d + 1e-6) > 0.5) v *= 0.1;
        }
      a.spd = damp(a.spd, v, 5, dt);
      p.setYaw(p.yaw + THREE.MathUtils.clamp(e, -3.2 * dt, 3.2 * dt));
      const s = Math.min(d, a.spd * dt);
      p.pos.x += (Math.sin(p.yaw) * 0.4 + (dx / d) * 0.6) * s;
      p.pos.z += (Math.cos(p.yaw) * 0.4 + (dz / d) * 0.6) * s;
      if (a.climb) p.pos.y = a.climb(p.pos.z);
      p.play('walk', { rate: Math.max(0.55, a.spd / ref) });
      dt = yield;
    }
  }
  // ---- between the office and the street
  /** Whether somebody is downstairs, on the terrace or on the ground floor. */
  below(a) {
    return !a.climb && a.p.pos.y < -1;
  }
  /** Whether two people are on the same storey. */
  level(a, o) {
    return Math.abs(a.p.pos.y - o.p.pos.y) < 1 && (this.below(a) || (a.floor || 1) === (o.floor || 1));
  }
  get gates() {
    return { IN, OUT, HALL };
  }
  /** Noxdock: with the lift to another storey of the office. */
  *storey(a, f, how) {
    f ||= 1;
    if (this.below(a)) {
      a.floor = f;
      return yield* this.up(a);
    }
    if (a.floor === f) return;
    if (a.instant) return void (a.floor = f); // the first picture: they are there already
    a.trip = true;
    if (a.p.pos.x < 18 || a.p.pos.z > -4.85) {
      yield* this.walk(a, ...IN);
      yield* this.go(a, ...OUT);
    }
    if (how === 'stairs' || (!how && !a.you && Math.abs(f - a.floor) === 1 && Math.random() < 0.45)) {
      while (a.floor !== f) yield* this.stairs(a, Math.sign(f - a.floor));
      yield* this.go(a, ...OUT);
      yield* this.go(a, ...IN);
      a.trip = false;
      return;
    }
    yield* this.ride(a);
    yield* this.wait(1.4 + 0.5 * Math.abs(f - a.floor));
    a.floor = f;
    on(f);
    if (shown() === f) this.sound?.fx('lift', { x: HALL[0], z: -8.0 });
    yield* this.go(a, ...OUT);
    yield* this.go(a, ...IN);
    a.trip = false;
  }
  /** Noxdock: one storey up (1) or down (-1) on the stairs of lift.js. Somebody you look at stays in sight the whole way. */
  *stairs(a, way) {
    const p = a.p,
      from = a.floor,
      watched = shown() === from,
      up = way > 0,
      first = up ? 1 : -1, // the flight on this storey, and then the one that the next storey has on its other side
      swap = () => {
        a.floor = from + way;
        p.pos.y = 0;
        on(a.floor);
      };
    if (p.pos.z > -8.1) yield* this.go(a, ...STAIRS.door);
    yield* this.go(a, ...STAIRS.in);
    a.climb = (z) => steps(first, z);
    yield* this.go(a, ...(up ? STAIRS.up : STAIRS.down));
    yield* this.go(a, ...(up ? STAIRS.upEnd : STAIRS.downEnd));
    if (!watched) {
      a.floor = from + way;
      on(a.floor);
      a.climb = (z) => steps(-first, z);
      p.pos.y = steps(-first, p.pos.z);
    } else {
      const half = steps(first, -99);
      a.climb = (z) => 2 * half - steps(first, z);
    }
    yield* this.go(a, ...(up ? STAIRS.downEnd : STAIRS.upEnd));
    yield* this.go(a, ...(up ? STAIRS.down : STAIRS.up));
    a.climb = null;
    watched ? swap() : (p.pos.y = 0);
    yield* this.go(a, ...STAIRS.in);
    yield* this.go(a, ...STAIRS.door);
  }
  /** Down with the lift and out through the entrance. */
  *down(a) {
    a.trip = true; // until they're back, no session gets this person: whoever is upstairs is quicker
    if (a.p.pos.x < 18 || a.p.pos.z > -4.85) {
      yield* this.walk(a, ...IN);
      yield* this.go(a, ...OUT);
    }
    yield* this.ride(a);
    yield* this.wait(1.6);
    a.p.pos.y = GROUND;
    this.sound?.fx('lift', { x: HALL[0], y: GROUND, z: -8.0 });
    yield* this.go(a, HALL[0], -6.2);
    yield* this.go(a, HALL[0], -2.6);
    yield* this.go(a, ...STEP);
  }
  /** From the terrace into the lift. */
  *inside(a) {
    if (a.p.pos.z > 0.3) yield* this.walk(a, ...STEP);
    if (a.p.pos.z > -2.6) yield* this.go(a, HALL[0], -2.6);
    if (a.p.pos.z > -7) yield* this.go(a, HALL[0], -7.2);
    yield* this.ride(a);
  }
  /** Surroundings were switched off: whoever is outside, or on the way, does the rest of the trip at once, unseen. */
  callIn() {
    for (const a of this.all) {
      if (a.you && this.below(a)) this.onIn?.();
      for (let i = 0; i < 4000 && (a.trip || this.below(a)); i++) {
        step(a, a.over ? 'over' : 'run', 0.1);
        a.p.update(0.1);
      }
    }
  }
  /** Back up into the office. */
  *up(a) {
    yield* this.inside(a);
    yield* this.wait(1.6);
    a.p.pos.y = 0;
    this.sound?.fx('lift', { x: HALL[0], z: -8.0 });
    yield* this.go(a, ...OUT);
    yield* this.go(a, ...IN);
    a.trip = false;
  }
  /** On the way to a place on the other storey, or out of the lobby, where the map has no paths. */
  *across(a, z) {
    const p = a.p.pos;
    if (this.below(a)) {
      if (z <= 0.3) yield* this.up(a);
      else if (p.z < 0.3) yield* this.go(a, ...STEP);
    } else if (z > 0.3) yield* this.down(a);
    else if (p.x > 18.1 && p.z < -4.85) {
      yield* this.go(a, ...OUT);
      yield* this.go(a, ...IN);
      a.trip = false;
    }
  }
  /** The doors open for whoever comes near: the glass door and the lift upstairs, the entrance and the lift downstairs. */
  doors(dt) {
    const d = this.R.door,
      o = this.R.out,
      up = this.all.filter((a) => !a.seat && !this.below(a) && a.floor === shown()),
      down = [...this.all, ...(this.visitors?.() || [])].filter((a) => !a.seat && this.below(a)),
      L = this.R.lift,
      inWell = (a) => a.p.pos.x > 19.72 && a.p.pos.z < -7.2,
      moves = (a) => a.p.pos.x > 18.1 && a.p.pos.z < -6.6 && a.spd > 0.05 && !inWell(a),
      go = (k, on, a, b) => damp(k || 0, on ? 1 : 0, on ? a : b, dt);
    if (d) {
      d.k = go(d.k, up.some((a) => Math.hypot(a.p.pos.x - 18.1, a.p.pos.z - DOOR.z) < 1.55 && Math.abs(a.p.pos.z - DOOR.z) < 1.5), 5, 2.2);
      d.badge?.(d.k);
      d.leaf.rotation.y = d.k * 1.45;
      // the lift opens for whoever walks out of it or up to it
      d.open(go(d.lift, L?.want(this.watchAt === 'lift') ?? up.some(moves), 7, 3.2));
      if (L) L.k = go(L.k, up.some((a) => inWell(a) && a.p.pos.z > -8.9 && Math.abs(a.p.pos.y) < 0.4 && a.spd > 0.05), 5, 2.4);
    }
    if (o) {
      o.open(go(o.lift, this.watchAt === 'hall' || down.some(moves), 7, 3.2));
      o.door(go(o.k, down.some((a) => Math.abs(a.p.pos.x - ENTRY.x) < 1.6 && Math.abs(a.p.pos.z - ENTRY.z) < 2.1), 6, 2));
    }
  }
  *face(a, yaw) {
    const p = a.p;
    let e = wrap(yaw - p.yaw);
    if (Math.abs(e) > 0.5) p.play('walk', { fade: 0.2, rate: 0.6 });
    else p.play('idle', { fade: 0.3 });
    let dt = yield,
      w = 0;
    for (;;) {
      e = wrap(yaw - p.yaw);
      if (Math.abs(e) < 0.015) break;
      w = damp(w, THREE.MathUtils.clamp(e * 4, -2.6, 2.6), 10, dt);
      p.setYaw(p.yaw + w * dt);
      if (Math.abs(e) < 0.35) p.play('idle', { fade: 0.35 });
      dt = yield;
    }
    p.setYaw(yaw);
  }
  *settle(a, s) {
    let t = 0;
    const p = a.p,
      x = p.pos.x,
      z = p.pos.z,
      y = p.yaw;
    while (t < 1) {
      t = Math.min(1, t + (yield) / 0.22);
      const e = t * t * (3 - 2 * t);
      p.pos.x = x + (s.x - x) * e;
      p.pos.z = z + (s.z - z) * e;
      p.setYaw(y + wrap(s.yaw - y) * e);
    }
  }
  *sit(a, s) {
    if (s.floor) yield* this.storey(a, s.floor); // Noxdock
    s.who = a;
    const p = a.p,
      L = p.startFor('sitDownL', s.x, s.z, s.yaw),
      Q = p.startFor('sitDownR', s.x, s.z, s.yaw),
      ok = (q) => free(q.x, q.z) && !this.near(a).some((o) => o !== a && Math.hypot(o.p.pos.x - q.x, o.p.pos.z - q.z) < 0.5);
    const dl = Math.hypot(L.x - p.pos.x, L.z - p.pos.z) + (ok(L) ? 0 : 50),
      dr = Math.hypot(Q.x - p.pos.x, Q.z - p.pos.z) + (ok(Q) ? 0 : 50),
      left = dl <= dr,
      st = left ? L : Q;
    yield* this.walk(a, st.x, st.z, st.yaw);
    yield* this.settle(a, st);
    p.move(left ? 'sitDownL' : 'sitDownR', 1.25);
    while (p.mv) {
      if (p.mv.k > 0.52) s.slideT = 0;
      yield;
    }
    p.pos.x = s.x;
    p.pos.z = s.z;
    p.setYaw(s.yaw);
    a.seat = s;
    s.slideT = 0;
    p.keys = s.keys;
    p.play('sit', { fade: 0.3 });
    yield* this.wait(0.3);
  }
  *stand(a) {
    const s = a.seat,
      p = a.p;
    if (!s) return;
    p.ikT = 0;
    p.lookT = 0;
    p.talking = false;
    if (s.soft) {
      p.move('sofaUp', 1.2);
      while (p.mv) yield;
    } else {
      yield* this.wait(0.25);
      const l = this.standSide(a, s);
      s.slideT = 0.8;
      p.move(l, 1.3);
      while (p.mv) yield;
      s.slideT = 1;
    }
    if (s.who === a) s.who = null; // a session may have taken it in the meantime
    a.seat = null;
    if (a.state === 'walk') a.set('think', 'planning the next step');
    p.play('idle', { fade: 0.25 });
    yield* this.wait(0.15);
  }
  standSide(a, s) {
    const c = Math.cos(s.yaw),
      k = Math.sin(s.yaw),
      e = (n) => {
        const q = a.p.C[n].end,
          x = q[0] / 100,
          z = q[1] / 100;
        return [s.x + x * c + z * k, s.z - x * k + z * c];
      },
      L = e('standUpL'),
      Q = e('standUpR'),
      bad = ([x, z]) =>
        (free(x, z) ? 0 : 1) + (this.near(a).some((o) => o !== a && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) < 0.55) ? 2 : 0);
    return bad(L) <= bad(Q) ? 'standUpL' : 'standUpR';
  }
  *lounge(a, s) {
    if (s.floor) yield* this.storey(a, s.floor);
    s.who = a;
    s.soft = true;
    const p = a.p,
      st = p.startFor('sofaDown', s.x, s.z, s.yaw);
    yield* this.walk(a, st.x, st.z, st.yaw);
    yield* this.settle(a, st);
    p.move('sofaDown', 1.15);
    while (p.mv) yield;
    a.seat = s;
    p.play('sofa2', { fade: 0.4 });
  }
  hold(a, what) {
    if (a.prop) {
      a.prop.removeFromParent();
      a.prop = null;
    }
    if (!what) return;
    const m = this.props(what);
    a.p.B.R_Hand.add(m);
    a.prop = m;
  }
  props(k) {
    this.pg ??= {
      mug: (() => {
        const g = new THREE.LatheGeometry(
          [
            [0, 0],
            [3.4, 0],
            [3.9, 0.6],
            [4, 9],
            [3.7, 9],
            [3.5, 1],
            [0, 1],
          ].map((p) => new THREE.Vector2(...p)),
          20,
        );
        return g;
      })(),
      phone: new THREE.BoxGeometry(7.2, 14.5, 0.8),
    };
    if (!this.pg[k]) return bite(k); // Noxdock: something to eat
    const m = new THREE.Mesh(
      this.pg[k],
      new THREE.MeshStandardMaterial({
        color: k === 'mug' ? pick([0xd9d5cb, 0x31595c, 0xb0603a]) : 0x111214,
        roughness: k === 'mug' ? 0.3 : 0.2,
        envMapIntensity: 0.8,
      }),
    );
    m.castShadow = true;
    if (k === 'mug') {
      m.position.set(9.5, 3.2, 0);
      m.rotation.set(Math.PI / 2, 0, 0);
      m.position.z = -4;
    } else {
      m.position.set(10, 3.4, 0);
      m.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    }
    return m;
  }
  spot(kind) {
    const L = PLACES[kind].filter((_, i) => !this.busy[kind + i]);
    if (!L.length) return null;
    const s = pick(L),
      i = PLACES[kind].indexOf(s);
    this.busy[kind + i] = true;
    return { x: s[0], z: -s[1], yaw: yawOf(s[2], s[3]), key: kind + i };
  }
  // ---- soft contact shadows under feet and chairs
  shadows() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d'),
      g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,.9)');
    g.addColorStop(0.45, 'rgba(0,0,0,.42)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c),
      n = 44 * 3 + this.seats.length;
    this.blob = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: t,
        color: 0,
        transparent: true,
        depthWrite: false,
        opacity: 0.62,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
      n,
    );
    this.blob.frustumCulled = false;
    this.blob.renderOrder = 1;
    this.scene.add(this.blob);
  }
  update(dt, cam) {
    this.camPos = cam;
    dt *= this.speed;
    this.clock += dt;
    // everybody who takes up room on the floor
    this.bodies = [...this.all];
    for (const r of [this.tray, this.coffee]) if (r && !r.away) this.bodies.push(r.as);
    if (dt > 0) {
      on(1);
      this.tray?.update(dt);
      on(this.coffee?.floor);
      this.coffee?.update(dt);
      for (const a of [...this.all]) {
        step(a, a.over ? 'over' : 'run', dt);
      }
      on(shown());
    }
    this.doors(dt);
    for (const a of this.all) if (a.want) this.change(a);
    const M = new THREE.Matrix4(),
      v = new THREE.Vector3();
    let n = 0;
    const now = shown();
    for (const s of this.seats) {
      if (s.floor !== now) {
        s.slide = s.slideT;
        s.lit = 0;
        continue;
      }
      s.slide = damp(s.slide, s.slideT, 5, dt);
      const k = s.slide * (s.kind === 'desk' ? 0.22 : 0.1),
        c = Math.cos(s.yaw),
        i = Math.sin(s.yaw);
      s.chair.position.set(s.x - i * (k + 0.03), 0, s.z - c * (k + 0.03));
      s.chair.rotation.y = s.yaw + Math.PI + s.off * (s.slideT > 0.5 ? s.slide : 0) * 0.9;
      if (!s.lit || s.slide !== s.slideT) {
        this.R.probes.sample(s.x, 0.6, s.z, s.chair.userData.ac);
        s.lit = 1;
      }
      this.blob.setMatrixAt(n++, M.makeScale(0.72, 1, 0.72).setPosition(s.chair.position.x, 0.0165, s.chair.position.z));
    }
    for (const a of this.all) {
      const p = a.p,
        near = p.pos.distanceTo(cam) < 9;
      p.update(dt);
      // Noxdock: whoever is on another storey isn't drawn
      if (!a.you) {
        const on1 = this.below(a) ? now === 1 : a.floor === now;
        p.root.visible = on1;
        if (!on1) continue;
      }
      p.post(dt, near);
      p.light();
      if (a.glow) p.ac[5].add(GLOW); // the light of a screen in front of the face
      else if (a.seat?.kind === 'desk' && !a.off && a.state !== 'rest') p.ac[5].addScaledVector(GLOW, 0.42);
      const lum = 1;
      for (const f of ['L_Foot', 'R_Foot']) {
        p.B[f].getWorldPosition(v);
        const h = Math.max(0, v.y - p.pos.y - 0.09);
        const s = 0.34 + h * 0.8;
        v.x += Math.sin(p.yaw) * 0.06;
        v.z += Math.cos(p.yaw) * 0.06;
        this.blob.setMatrixAt(n++, M.makeScale(s * lum, 1, s * lum).setPosition(v.x, p.pos.y + 0.0185, v.z));
      }
      this.blob.setMatrixAt(n++, M.makeScale(a.seat ? 0.01 : 0.8, 1, a.seat ? 0.01 : 0.8).setPosition(p.pos.x, p.pos.y + 0.0175, p.pos.z));
    }
    const c = this.coffee;
    if (c?.there) {
      for (const f of Object.values(c.g.feet)) this.blob.setMatrixAt(n++, M.makeScale(0.32 + f.lift, 1, 0.32 + f.lift).setPosition(f.x + Math.sin(f.yaw) * 0.06, 0.0185, f.z + Math.cos(f.yaw) * 0.06));
      this.blob.setMatrixAt(n++, M.makeScale(0.8, 1, 0.8).setPosition(c.g.pos.x, 0.0175, c.g.pos.z));
    }
    this.blob.count = n;
    this.blob.instanceMatrix.needsUpdate = true;
  }
}
/** No place: a screen of a desk that this storey doesn't have. */
const NOWHERE = { who: null, x: 0, z: 0 };
function step(o, k, dt) {
  const g = o[k];
  if (!g) return;
  on(o.floor); // the map of the storey they are on
  if (!g.started) {
    g.started = true;
    g.next();
  } else g.next(dt);
}
