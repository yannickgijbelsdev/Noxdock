// You, walking around in the office. You aren't an agent: you're in no list, no count and no feed, you never keep a session's
// person from their desk, and the people who stand for a session never react to you with anything a session didn't do.
import * as THREE from 'three';
import { Agent, PLACES, yawOf } from './sim.js';
import { damp, wrap } from './people.js';
import { cast, known } from './cast.js';
import { free, nearest } from './nav.js';
import { GROUND, DOOR } from './street.js';
import { NAMES, view } from './plan.js';
import { tend, stop as leaveBench, SPOT as BENCHSPOT } from './robot/bench.js';
import { PROBE } from './robot/lab.js';
import { END } from './fun/tennis.js';
const $ = (i) => document.getElementById(i),
  R = Math.random,
  pick = (a) => a[Math.floor(R() * a.length)],
  V = THREE.Vector3,
  KEY = 'agent-office.you',
  PACE = 1.45,
  RUN = 2.5;
// where to stand for a thing: plan x, y and the way to face
const GO = {
  tennis: [END[0], 7.65, -1, 0],
  arcade: [16.2, 9.85, 0, 1],
  music: [2.15, 5.15, 0, 1],
  fleet: PLACES.fleet[0],
  bench: BENCHSPOT,
  hood: [21.6, 2.9, 1, 0],
  probe: PROBE,
  kitchen: [7.2, 10.0, 0, 1],
  shelf: PLACES.shelf[0],
};
// two more things to click, only while you walk around: a ball around a point in plan metres
const SPOTS = [
  { id: 'kitchen', name: 'Coffee machine', at: [7.2, 10.62], h: 1.15, r: 0.36 },
  { id: 'shelf', name: 'Bookshelf', at: [13.6, 10.8], h: 1.2, r: 0.85 },
];
class Body extends Agent {
  constructor(av, sim) {
    super({ name: 'You', role: '', job: '', av, tasks: [['', '']] }, 1e6, sim);
    this.you = this.off = true;
    this.d = { id: null, state: 'off', parent: null };
    this.person = 'You';
    this.kind = 'you';
    this.state = 'off';
    this.doing = this.says = '';
  }
  set() {}
  emit() {}
}
export class You {
  /** page: what main.js lends: { sim(), cam, goal, camera, keys, ui, select, who, calm, coarse, size() } */
  constructor(page) {
    this.page = page;
    this.a = null;
    this.first = false;
    this.yaw = this.pitch = 0;
    this.eye = new V();
    this.set = { look: null, first: false, mouse: true };
    this.wants = false; // the mouse belongs to the room as soon as nothing else needs it
    try {
      Object.assign(this.set, JSON.parse(localStorage.getItem(KEY)));
    } catch {
      // the usual choices then
    }
    if (!known(this.set.look)) this.set.look = null;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.13, 0.17, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.ring.position.y = 0.024;
    this.wire();
  }
  get on() {
    return !!this.a;
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.set));
    } catch {
      // it's only for this visit then
    }
  }
  wire() {
    $('youb').onclick = () => (this.on ? this.leave() : this.enter());
    $('youx').onclick = () => this.leave();
    $('youmouse').onclick = () => this.steerBy(!this.set.mouse);
    document.addEventListener('pointerlockchange', () => this.held_());
    $('youview').onclick = () => this.see(!this.first);
    $('youlook').onclick = () => window.noxdock.look();
    $('youuse').onclick = () => this.use();
    for (const b of document.querySelectorAll('#youbar [data-y]')) b.onclick = () => this.run(this.gesture(b.dataset.y));
    // the keys go on working after a click on the bar
    $('youbar').addEventListener('click', () => !document.querySelector('dialog[open]') && $('view').focus({ preventScroll: true }));
  }
  // ---- the mouse, as in a game: it turns you directly, and the middle of the picture is what you point at
  get aiming() {
    return !!document.pointerLockElement;
  }
  /** Something on the page needs the mouse: a panel, a window, a game, the terminal. */
  busy() {
    return !!(document.querySelector('dialog[open]') || !$('panel').hidden || !$('thing').hidden || !$('fun').hidden || !$('term').hidden || document.body.classList.contains('locked') || this.sim?.fun?.my);
  }
  /** Returns whether the room may have the mouse now; it gets it a moment later. */
  grab() {
    if (!this.on || !this.set.mouse || this.page.coarse || this.no > 1 || this.aiming || this.busy()) return false;
    this.wants = true;
    if (this.asking) return true;
    this.asking = true;
    const no = () => {
      this.wants = false; // a click asks again. After two in a row, dragging has to do
      this.no = (this.no || 0) + 1;
    };
    try {
      Promise.resolve($('view').requestPointerLock()).catch(no).finally(() => (this.asking = false));
    } catch {
      no();
      this.asking = false;
    }
    return true;
  }
  /** Gives the mouse back. for a while: it comes back by itself. */
  release(back = false) {
    this.wants = back;
    if (this.aiming) {
      this.ours = true;
      document.exitPointerLock();
    }
  }
  held_() {
    const on = this.aiming;
    document.body.classList.toggle('aiming', on);
    if (on) {
      this.no = 0;
      if (!this.on || this.busy()) this.release(this.on);
      return;
    }
    this.freed = performance.now();
    if (!this.ours) {
      this.wants = false; // Esc, or another window
      if (this.on) this.page.ui.say('Click the room to look around again. Esc once more ends Walk.', 3500);
    }
    this.ours = false;
  }
  steerBy(mouse) {
    this.set.mouse = mouse;
    this.save();
    this.no = 0;
    $('youmouse').setAttribute('aria-pressed', mouse);
    if (mouse) this.grab();
    else this.release();
  }
  /** The mouse moved while the room has it. */
  aim(mx, my) {
    if (Math.abs(mx) > 400 || Math.abs(my) > 400) return; // some systems report a jump when they take the mouse
    const s = 0.0023,
      { cam, goal } = this.page;
    if (this.first) {
      this.yaw = wrap(this.yaw - mx * s);
      this.pitch = THREE.MathUtils.clamp(this.pitch - my * s, -1.25, 1.1);
      this.held = 1.2;
    } else {
      goal.az -= mx * s;
      goal.po = THREE.MathUtils.clamp(goal.po - my * s, 0.18, 1.72);
      cam.k = 20;
    }
  }
  // ---- coming and going
  async enter() {
    if (this.on || this.coming) return;
    const S = this.page.sim(),
      used = S.looks();
    this.coming = true;
    // Noxdock: you look like your own agent, and the other way around
    const mine = S.ids?.get('agent');
    let id = mine && (mine.want || mine.av);
    id ||= cast.order('you').find((x) => !used.has(x) && S.lib.has(x)) || cast.order('you').find((x) => !used.has(x));
    const ok = await S.lib.load(id);
    this.coming = false;
    if (S !== this.page.sim()) return;
    if (!ok && !S.lib.has(id)) return this.page.ui.say('That character could not load. Try again.');
    const a = (this.a = S.you = new Body(id, S)),
      { cam } = this.page,
      at = this.clear(...nearest(cam.t.x, cam.t.z), 1.3);
    a.p.pos.set(at[0], at[1] > 0.3 ? GROUND : 0, at[1]);
    a.floor = view.out ? 1 : view.n;
    a.p.setYaw(wrap(cam.az + Math.PI));
    a.p.play('idle', { fade: 0 });
    this.sim = S;
    S.scene.add(this.ring);
    a.run = this.idle();
    this.page.ui.setFollow(false);
    this.page.ui.open(false);
    this.page.select(null);
    document.body.classList.add('me');
    $('youbar').hidden = false;
    $('youb').setAttribute('aria-pressed', true);
    $('youmouse').setAttribute('aria-pressed', this.set.mouse);
    $('youmouse').hidden = this.page.coarse;
    this.no = 0;
    Object.assign(this.page.goal, { d: innerWidth < 760 ? 4.2 : 3.6, po: 1.28 });
    cam.k = 3;
    this.see(this.set.first, true);
    this.page.ui.say(
      this.page.coarse
        ? 'Tap the floor to walk, and tap people or things to do something. Drag to look around.'
        : this.set.mouse
          ? 'Move the mouse to look, and walk with W A S D. Click what the dot is on, or press E next to it. V changes the view, Esc gives the mouse back.'
          : 'Click the floor or use W A S D to walk. Click people or things, or press E next to them. V changes the view.',
      7000,
    );
    $('view').focus({ preventScroll: true });
    this.grab();
  }
  leave() {
    const a = this.a,
      S = this.sim;
    if (!a) return;
    this.release();
    if (this.first) this.see(false, true);
    this.tidy();
    a.run?.return?.();
    if (a.seat) {
      if (a.seat.who === a) {
        a.seat.who = null;
        if (a.seat.slideT !== undefined) a.seat.slideT = 1;
      }
      a.seat = null;
    }
    this.a = S.you = null;
    S.drop(a);
    this.ring.removeFromParent();
    this.page.ui.thing(null);
    document.body.classList.remove('me');
    $('youbar').hidden = true;
    $('youb').setAttribute('aria-pressed', false);
  }
  /** The nearest place with room for a person. */
  clear(x, z, r = 0.6) {
    const S = this.page.sim(),
      L = (this.page.sim().bodies || this.page.sim().agents).filter((o) => !this.a || S.level(o, this.a)),
      ok = (x, z) => free(x, z) && !L.some((o) => o !== this.a && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) < r);
    for (let d = 0; d < 3; d += 0.25)
      for (let k = 0; k < 12; k++) {
        const u = x + Math.cos((k * Math.PI) / 6) * d,
          w = z + Math.sin((k * Math.PI) / 6) * d;
        if (ok(u, w)) return [u, w];
      }
    return [9.4, -4.9];
  }
  // ---- first person and behind your back
  see(first, quiet) {
    const { cam, goal } = this.page,
      a = this.a;
    if (!a) return;
    if (first && !this.first) {
      this.yaw = wrap(a.p.yaw);
      this.pitch = 0;
      this.eye.set(0, 0, 0);
    } else if (!first && this.first) {
      cam.az = goal.az = wrap(this.yaw + Math.PI);
      cam.po = goal.po = 1.3;
      cam.d = goal.d = 3;
      cam.sd = 0.7;
      cam.t.copy(this.eye);
    }
    this.first = first;
    if (!quiet) {
      this.set.first = first;
      this.save();
    }
    $('youview').setAttribute('aria-pressed', first);
    this.page.size();
  }
  turn(dx, dy) {
    this.yaw = wrap(this.yaw + dx * 0.0042);
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.0036, -1.25, 1.1);
    this.held = 1.2;
  }
  zoom(f) {
    if (this.first ? f > 1.01 : f < 1 && this.page.goal.d < 1.05) this.see(!this.first);
  }
  /** Places the camera. Returns true when it did all of it. */
  camera(dt) {
    const a = this.a,
      { cam, goal, camera, calm } = this.page,
      p = a.p,
      h = p.B.Head.getWorldPosition(new V());
    if (!this.first) {
      // with the mouse, the view goes over your right shoulder: otherwise you'd stand in front of what you point at
      const k = (this.side = damp(this.side || 0, this.aiming ? 1 : 0, 6, dt)) * 0.62;
      goal.t.set(p.pos.x + Math.cos(cam.az) * k, h.y - (a.seat ? 0.2 : 0.42) + k * 0.45, p.pos.z - Math.sin(cam.az) * k);
      cam.k = Math.max(cam.k, 5);
      return false;
    }
    h.y += 0.09;
    h.x += Math.sin(p.yaw) * 0.06;
    h.z += Math.cos(p.yaw) * 0.06;
    if (!this.eye.lengthSq()) this.eye.copy(h);
    const k = calm ? 7 : 14;
    this.eye.x = damp(this.eye.x, h.x, 20, dt);
    this.eye.z = damp(this.eye.z, h.z, 20, dt);
    this.eye.y = damp(this.eye.y, h.y, k, dt);
    // subtle natural stride head-bob & soft footsteps on carpet vs oak when walking
    let bob = 0;
    if (a.spd > 0.2 && !a.seat) {
      this._step = (this._step || 0) + dt * a.spd * 2.15;
      if (!calm) bob = Math.sin(this._step * Math.PI * 2) * 0.015;
      const stride = Math.floor(this._step);
      if (stride !== this._lastStep) {
        this._lastStep = stride;
        const x = p.pos.x,
          y = -p.pos.z,
          carpet = (x > 5.9 && x < 15.9 && y > 0.9 && y < 5.7) || (x < 5.4 && y > 6.0);
        this.page.sound?.fx('step', p.pos, carpet ? 0.48 : 0.85);
      }
    }
    camera.position.set(this.eye.x, this.eye.y + bob, this.eye.z);
    const c = Math.cos(this.pitch);
    cam.t.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c).add(this.eye);
    camera.lookAt(cam.t);
    camera.updateMatrixWorld();
    return true;
  }
  // ---- what you do; each is a generator like everybody else's
  run(next) {
    const a = this.a;
    if (!a) return;
    a.run = this.after(a.run, next);
  }
  *after(old, next) {
    const a = this.a;
    if (old?.started) {
      if (a.p.mv) {
        while (a.p.mv) old.next(yield); // never halfway into a chair
        old.next(0.016);
      }
      old.return();
    }
    for (const s of this.sim.places(this.a))
      if (s.who === a && a.seat !== s) {
        s.who = null;
        if (s.slideT !== undefined) s.slideT = 1;
      }
    this.tidy();
    yield* next;
    this.done();
    yield* this.idle();
  }
  tidy() {
    const a = this.a,
      p = a.p;
    leaveBench(this.sim, a);
    if (a.spot) this.sim.busy[a.spot] = false;
    a.spot = null;
    a.spd = 0;
    a.with = a.coming = null;
    p.due = null;
    p.talking = p.typing = false;
    p.lookT = p.ikT = 0;
    this.to = null;
  }
  done() {
    this.to = null;
  }
  *idle() {
    const a = this.a,
      p = a.p;
    let left = 0;
    for (;;) {
      if (a.seat?.soft) p.play('sofa2', { fade: 0.5 });
      else if (a.seat) p.play('sit', { fade: 0.5 });
      else if (a.prop) p.play('drink', { fade: 0.5 });
      else if ((left -= yield) < 0) {
        p.play(p.cur === 'idle' && R() < 0.4 ? 'idle2' : 'idle', { fade: 0.6 });
        left = 7 + R() * 6;
      }
      yield;
    }
  }
  /** Which way the keys want to go, seen from the camera, or null. */
  wish() {
    const k = this.page.keys,
      f = (k.w || k.arrowup ? 1 : 0) - (k.s || k.arrowdown ? 1 : 0),
      r = (k.d || (!this.first && k.arrowright) ? 1 : 0) - (k.a || (!this.first && k.arrowleft) ? 1 : 0);
    if (!f && !r) return null;
    const y = this.first ? this.yaw : this.page.cam.az + Math.PI,
      n = Math.hypot(f, r);
    return { x: (Math.sin(y) * f - Math.cos(y) * r) / n, z: (Math.cos(y) * f + Math.sin(y) * r) / n, fast: !!k.shift };
  }
  /** Walking with the keys. */
  *drive() {
    const a = this.a,
      p = a.p;
    if (a.seat) yield* this.sim.stand(a);
    this.done();
    const ref = p.C.walk.speed;
    let w,
      dt = yield;
    while ((w = this.wish())) {
      a.spd = damp(a.spd, w.fast ? RUN : PACE, 7, dt);
      const e = wrap(Math.atan2(w.x, w.z) - p.yaw);
      p.setYaw(p.yaw + THREE.MathUtils.clamp(e, -9 * dt, 9 * dt));
      this.move(w.x * a.spd * dt, w.z * a.spd * dt);
      p.play('walk', { fade: 0.2, rate: Math.min(1.9, a.spd / ref) });
      dt = yield;
    }
    a.spd = 0;
    p.play('idle', { fade: 0.25 });
  }
  /** One step, along the wall or around somebody if the straight way is blocked. */
  move(dx, dz) {
    const p = this.a.p.pos,
      ok = (x, z) =>
        free(x, z) &&
        !(this.sim.bodies || []).some((o) => {
          if (o === this.a || !this.sim.level(o, this.a)) return false;
          const d = Math.hypot(o.p.pos.x - x, o.p.pos.z - z);
          return d < 0.4 && d < Math.hypot(o.p.pos.x - p.x, o.p.pos.z - p.z);
        });
    if (!free(p.x, p.z)) {
      // next to a chair you just left there's no free floor yet
      const [x, z] = nearest(p.x, p.z),
        d = Math.hypot(x - p.x, z - p.z) || 1,
        s = Math.min(d, Math.hypot(dx, dz));
      p.x += ((x - p.x) / d) * s;
      p.z += ((z - p.z) / d) * s;
      return;
    }
    for (const [x, z] of [
      [dx, dz],
      [dx, 0],
      [0, dz],
    ])
      if ((x || z) && ok(p.x + x, p.z + z)) {
        p.x += x;
        p.z += z;
        return;
      }
  }
  *walkTo(x, z, yaw = null) {
    const a = this.a;
    if (a.seat) yield* this.sim.stand(a);
    this.to = [x, z];
    yield* this.sim.walk(a, x, z, yaw);
    this.to = null;
  }
  /** Goes to a thing and does something there. */
  *visit(id, then) {
    const [x, y, fx, fy] = GO[id],
      spot = ['tennis', 'arcade', 'bench'].includes(id) ? [x, -y] : this.clear(x, -y, 0.5); // next to somebody who is there already
    yield* this.walkTo(...spot, yawOf(fx, fy));
    if (this.first) this.yaw = this.a.p.yaw;
    if (typeof then === 'function') then();
    else if (then) yield* then;
  }
  /** The words and the way for the other storey. */
  trip(way) {
    return way === 'up' ? ['Go up to the office', () => this.run(this.ride('up'))] : ['Go down to the street', () => this.run(this.ride('down'))];
  }
  /** Noxdock: with the lift to the other storeys. */
  lifts() {
    const a = this.a;
    const stairs = this.sim.below(a) ? [] : [[1, 'Take the stairs up'], [-1, 'Take the stairs down']].filter(([d]) => a.floor + d > 0 && a.floor + d < 4).map(([d, t]) => [t, () => this.run(this.ride(a.floor + d, 'stairs'))]);
    return [1, 2, 3].filter((f) => f !== a.floor || this.sim.below(a)).map((f) => [f === 3 ? 'Go to the restaurant' : f === 2 ? 'Go to the second office' : 'Go to the office', () => this.run(this.ride(f, 'lift'))]).concat(stairs);
  }
  *ride(way, how) {
    const S = this.sim,
      a = this.a;
    if (a.seat) yield* S.stand(a);
    if (way > 0) {
      this.to = null;
      yield* S.storey(a, way, how);
      if (this.first) this.yaw = a.p.yaw;
      return;
    }
    this.to = way === 'up' ? [DOOR.x, 0.6] : [17.3, -5.44];
    yield* way === 'up' ? S.up(a) : S.down(a);
    this.to = null;
    if (this.first) this.yaw = a.p.yaw;
  }
  *gesture(what) {
    const a = this.a,
      p = a.p;
    if (a.seat) yield* this.sim.stand(a);
    p.play({ wave: 'wave', cheer: 'cheer', dance: pick(['dance', 'dance2', 'dance3']) }[what], { fade: 0.3, rate: what === 'dance' ? 0.85 : 1 });
    yield* this.sim.wait(what === 'dance' ? 14 : what === 'cheer' ? 4.5 : p.C.wave.dur * 0.95);
  }
  *sit(s) {
    const S = this.sim,
      a = this.a;
    if (a.seat === s) return;
    if (a.seat) yield* S.stand(a);
    if (this.taken(s)) return this.page.ui.say('Somebody was faster.');
    this.to = [s.x, s.z];
    if (s.kind) yield* S.sit(a, s);
    else yield* S.lounge(a, s);
    this.to = null;
    if (this.first) this.yaw = a.p.yaw;
  }
  *up() {
    if (this.a.seat) yield* this.sim.stand(this.a);
  }
  *coffee() {
    const S = this.sim,
      a = this.a;
    a.p.play('idle2', { fade: 0.4 });
    yield* S.wait(5);
    S.hold(a, 'mug');
    this.page.ui.say('A fresh one. It stays in your hand until you put it down.', 3500);
  }
  *work() {
    const S = this.sim;
    if (S.busy.bench0) return this.page.ui.say('Somebody is at the keyboard already.');
    S.busy.bench0 = true;
    this.a.spot = 'bench0';
    yield* tend(S, this.a, () => false);
  }
  *look(secs) {
    this.a.p.play('look', { fade: 0.5 });
    yield* this.sim.wait(secs);
  }
  /** Walks up to somebody. Somebody off duty turns to you and chats; whoever stands for a session goes on with it. */
  *meet(o, talk) {
    const a = this.a,
      p = a.p,
      S = this.sim;
    if (talk) {
      this.sim.fun.send(o, 'you');
      a.with = a.coming = o; // they wait while you're on your way
      for (let t = 0; t < 6 && (o.seat || o.p.mv || t < 0.3); t += yield); // they get up first
      a.with = null;
    }
    const far = () => Math.hypot(o.p.pos.x - p.pos.x, o.p.pos.z - p.pos.z);
    for (let i = 0; i < 5; i++) {
      const at = this.beside(o);
      yield* this.walkTo(at[0], at[1], Math.atan2(o.p.pos.x - at[0], o.p.pos.z - at[1]));
      // they may have moved: not too far, and not nose to nose
      p.play('idle', { fade: 0.4 });
      yield* S.wait(0.7);
      if (far() > 0.9 && far() < 1.6) break;
    }
    a.coming = null;
    p.lookT = 0.7;
    o.p.B.Head.getWorldPosition(p.look);
    if (this.first) {
      this.yaw = Math.atan2(p.look.x - p.pos.x, p.look.z - p.pos.z);
      this.pitch = Math.atan2(p.look.y - this.eye.y, Math.hypot(p.look.x - p.pos.x, p.look.z - p.pos.z));
    }
    if (!talk) return void (yield* S.wait(2));
    a.with = o;
    let t = 0,
      clip = '';
    while (S.agents.includes(o) && o.off && o.kind === 'you' && t < 40) {
      const dt = yield,
        mine = !o.talks;
      t += dt;
      o.p.B.Head.getWorldPosition(p.look);
      const c = a.prop ? 'talk2' : mine ? 'talk' : 'listen';
      if (c !== clip) p.play((clip = c), { fade: 0.5, at: R() * 0.5 });
      p.talking = mine;
    }
  }
  /** A free place next to somebody, in front of them if there is one. */
  beside(o) {
    const q = o.p.pos,
      me = this.a.p.pos,
      L = (this.sim.bodies || []).filter((x) => x !== this.a && x !== o);
    let best = null;
    for (let k = 0; k < 16; k++)
      for (const r of [1.05, 1.3]) {
        const an = o.p.yaw + (k * Math.PI) / 8,
          x = q.x + Math.sin(an) * r,
          z = q.z + Math.cos(an) * r;
        if (!free(x, z) || L.some((b) => Math.hypot(b.p.pos.x - x, b.p.pos.z - z) < 0.5)) continue;
        const c = (o.seat ? 0.2 : 0.7) * Math.abs(wrap(an - o.p.yaw)) + Math.hypot(me.x - x, me.z - z) * 0.25 + r;
        if (!best || c < best[2]) best = [x, z, c];
      }
    return best || this.clear(q.x, q.z);
  }
  // ---- clicks
  /** a: the person under the mouse, thing: the thing. ray: where the click goes. Returns what was hit there. */
  hover(ray) {
    const o = ray.origin,
      d = ray.direction,
      q = new V(),
      below = this.sim.below(this.a),
      level = below ? GROUND : 0,
      s = this.sim.places(this.a)
        .filter((s) => s.who !== this.a && (s.y === GROUND) === below && ray.distanceToPoint(q.set(s.x, level + (s.kind ? 0.5 : 0.42), s.z)) < (s.kind ? 0.27 : 0.42))
        .sort((a, b) => Math.hypot(a.x - o.x, a.z - o.z) - Math.hypot(b.x - o.x, b.z - o.z))[0];
    if (s) return { seat: s, name: s.kind ? 'Chair' : s.y === GROUND ? 'Bench' : 'Sofa' };
    const x = !below && SPOTS.find((x) => (this.a.floor === 1 || (this.a.floor === 2 && ['kitchen', 'shelf'].includes(x.id))) && ray.distanceToPoint(q.set(x.at[0], x.h, -x.at[1])) < x.r);
    if (x) return { spot: x.id, name: x.name };
    if (d.y > -0.02) return null;
    const k = (level - o.y) / d.y,
      at = [o.x + d.x * k, o.z + d.z * k];
    if (below && at[1] < 0.3) return Math.abs(at[0] - DOOR.x) < 1.6 ? { trip: 'up', name: 'Entrance' } : null;
    if (!below && at[1] > 0.1) return this.sim.R.country.full ? { trip: 'down', name: 'The street' } : null;
    return { floor: at };
  }
  click(a, thing, ray, x, y) {
    if (a) return this.person(a, x, y);
    if (thing) return this.page.ui.thing(thing, x, y);
    const h = this.hover(ray);
    if (!h) return;
    if (h.floor) {
      const [u, w] = free(...h.floor) ? h.floor : nearest(...h.floor);
      if (free(u, w) && Math.hypot(u - h.floor[0], w - h.floor[1]) < 1.3) this.run(this.walkTo(u, w));
      return;
    }
    if (h.trip) return this.page.ui.card(h.name, h.trip === 'up' ? 'The lift goes to every floor.' : 'Take the lift down and get some air.', h.trip === 'up' ? this.lifts() : [this.trip(h.trip), ...this.lifts()], x, y);
    if (h.spot) return this.page.ui.card(h.name, '', this.acts(h.spot), x, y);
    const s = h.seat,
      why = this.taken(s);
    this.page.ui.card(h.name, why || 'Free.', why ? [] : [['Sit down', () => this.run(this.sit(s))]], x, y);
  }
  /** Why a seat isn't free, or nothing. */
  taken(s) {
    const S = this.sim,
      o = S.agents.find((a) => !a.off && (a.home === s || (s.kind === 'desk' && a.desk === s.id)));
    if (o) return `This is where ${o.name} works.`;
    return s.who && s.who !== this.a ? `${s.who.name} is here.` : '';
  }
  person(a, x, y) {
    if (!a.off || !this.sim.fun) {
      // go and see what this session is doing. Its panel is also where you can answer it
      this.page.select(a);
      return this.run(this.meet(a, false));
    }
    const f = this.sim.fun;
    this.page.ui.card(
      a.name,
      `${a.says || 'Relaxing'}.`,
      [
        ['Talk', () => this.run(this.meet(a, true))],
        [
          'Wave',
          () => {
            this.run(this.gesture('wave'));
            f.ask(a, 'wave');
          },
        ],
        ['Play table tennis', () => this.run(this.visit('tennis', () => this.page.ui.tennis(a.off && this.sim.agents.includes(a) ? a : undefined)))],
        ['More', () => this.page.select(a)],
      ],
      x,
      y,
    );
  }
  /** What you can do with a thing while you're here yourself. */
  acts(id) {
    const ui = this.page.ui,
      go = (name, then) => [name, () => this.run(this.visit(id, then))];
    return {
      tennis: () => [go('Play', () => ui.tennis())],
      arcade: () => [go('Play', () => ui.arcade())],
      music: () => [go('Choose a station', () => window.noxdock?.sonos())],
      bench: () => (this.sim.busy.bench0 ? [] : [go('Check the servers', this.work())]),
      fleet: () => [go('Go there', this.look(4))],
      hood: () => [go('Go there', this.look(4))],
      probe: () => [go('Go there', this.look(4))],
      kitchen: () => [this.a.prop ? ['Put the mug down', () => this.run(this.visit(id, () => this.sim.hold(this.a, null)))] : go('Get a coffee', this.coffee())],
      shelf: () => [go('Look for a book', this.look(7))],
      coffee: () => [['Order something', () => ui.onOrder?.()], [ui.set.coffee ? 'Stop service' : 'Start service', () => ui.setCoffee(!ui.set.coffee)]],
    }[id]?.();
  }
  /** What is right in front of you: E, or the button in the bar. */
  near() {
    const a = this.a,
      p = a.p.pos,
      S = this.sim;
    if (a.seat) return { name: 'Stand up', do: () => this.run(this.up()) };
    if (a.p.mv || a.with) return null;
    const y = this.first ? this.yaw : a.p.yaw,
      L = [],
      add = (x, z, far, name, fn, first) => {
        const dx = x - p.x,
          dz = z - p.z,
          d = Math.hypot(dx, dz),
          f = (dx * Math.sin(y) + dz * Math.cos(y)) / (d || 1);
        if (d < far && (f > 0.35 || d < 0.4)) L.push({ c: d - f * 0.4 - (first ? 2 : 0), name, do: fn });
      };
    const below = S.below(a);
    const lift = () => this.page.ui.card('Lift', `You are ${below ? 'on the ground floor' : `in: ${NAMES[a.floor].toLowerCase()}`}.`, [...(below || !S.R.country.full ? [] : [this.trip('down')]), ...this.lifts()], innerWidth / 2, innerHeight / 2);
    if (below) add(DOOR.x, 0.6, 2.6, 'Take the lift', lift);
    else add(17.9, -5.44, 1.5, 'Take the lift', lift);
    for (const o of S.agents) {
      if (!S.level(a, o)) continue;
      const real = !o.off || !S.fun;
      if (real || !['tennis', 'photo', 'walk'].includes(o.kind))
        add(o.p.pos.x, o.p.pos.z, 1.9, real ? (o.state === 'need' ? `Answer ${o.name}` : `See ${o.name}`) : `Talk to ${o.name}`, () =>
          real ? this.person(o) : this.run(this.meet(o, true)),
          real && o.state === 'need', // whoever needs you comes first
        );
    }
    for (const s of S.places(this.a)) if ((s.y === GROUND) === below && !this.taken(s)) add(s.x, s.z, 1.15, 'Sit down', () => this.run(this.sit(s)));
    for (const [id, [x, yy, fx, fy]] of Object.entries(GO)) {
      const c = (!S.fun && ['tennis', 'arcade'].includes(id)) || ['fleet', 'hood', 'probe'].includes(id) ? null : this.acts(id)[0];
      if (c && !below && (a.floor === 1 || (id === 'kitchen' && a.floor === 2) || (id === 'shelf' && a.floor === 2))) add(x + fx * 0.6, -(yy + fy * 0.6), 1.35, { tennis: 'Play table tennis', arcade: 'Play Bean Drop' }[id] || c[0], c[1]);
    }
    return L.sort((a, b) => a.c - b.c)[0] || null;
  }
  use() {
    this.near()?.do();
  }
  // ---- every frame, before the people move
  update(dt) {
    const a = this.a;
    if (!a) return;
    const S = this.sim,
      k = this.page.keys;
    if (this.aiming && this.busy()) this.release(true);
    else if (this.wants && !this.aiming) this.grab();
    if (this.first) {
      const r = (k.arrowright ? 1 : 0) - (k.arrowleft ? 1 : 0);
      if (r) this.turn((-r * dt * 1.9) / 0.0042, 0);
      this.held = Math.max(0, (this.held || 0) - dt);
      // on the way somewhere you look where you go, unless you're looking around
      if (this.to && !this.held && a.spd > 0.3) this.yaw += wrap(a.p.yaw - this.yaw) * (1 - Math.exp(-3 * dt));
      this.pitch = this.to && !this.held && a.spd > 0.3 ? damp(this.pitch, 0, 2, dt) : this.pitch;
    }
    // a session always gets its desk
    const s = a.seat || S.seats.find((s) => s.who === a);
    if (s && s.kind && S.agents.some((o) => !o.off && o.home === s) && !this.off) {
      this.off = true;
      this.page.ui.say('A session needs this place, so you get up.');
      this.run(this.up());
    }
    if (!s) this.off = false;
    if (this.wish() && !this.driving && !a.p.mv) this.run(this.steer());
    a.p.root.visible = !this.first && !S.fun?.my; // you don't see yourself
    const m = this.ring.material;
    if (this.to) [this.ring.position.x, this.ring.position.z] = this.to;
    this.ring.position.y = (S.below(a) ? GROUND : 0) + 0.024;
    m.opacity = damp(m.opacity, this.to ? 0.75 : 0, 9, dt);
    this.ring.visible = m.opacity > 0.02;
    if ((this.t = (this.t || 0) - dt) < 0) {
      this.t = 0.15;
      const n = S.fun?.my ? null : this.near(),
        b = $('youuse');
      b.hidden = !n;
      if (n && b.lastChild.textContent !== n.name) b.lastChild.textContent = n.name;
    }
  }
  *steer() {
    this.driving = true;
    try {
      yield* this.drive();
    } finally {
      this.driving = false;
    }
  }
}
