// Real agents in the room. What an agent is doing always comes from the feed; the body only catches up with it.
import * as THREE from 'three';
import { Office, Agent, PLACES, yawOf, IN, OUT, HALL } from './sim.js';
import { GROUND } from './street.js';
import { damp, wrap } from './people.js';
import { cast, keyOf, lookId } from './cast.js';
import { SEATED } from './team.js';
import { rest, says, FOOD, MOST } from './orders.js';
import { closed } from './hours.js';

const R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)],
  cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
export const ROOM_FOR = 29; // Noxdock: 24 desks on two floors, and five places with a laptop
const MAP = { need: 'need', work: 'work', think: 'think', idle: 'rest', failed: 'failed', quiet: 'quiet' };
const isFlow = (a) => String(a.d.id).startsWith('flow:'); // Noxdock: a flow that isn't busy soon goes to the meeting room, see choose() in fun.js
const active = (d) => d.state === 'work' || d.state === 'think' || d.state === 'quiet';

class Real extends Agent {
  constructor(o, i, sim) {
    super({ ...o, tasks: [['', '']] }, i, sim);
    this.real = true;
    this.prog = 0;
  }
  set() {
    /* the body never changes what the office says about an agent */
  }
  emit() {}
  /** Someone off duty: the person has a name, and nothing that belongs to an agent. */
  relax(name) {
    this.d = { id: null, state: 'off', parent: null };
    this.off = true;
    this.person = this.name = name;
    this.role = this.job = '';
    this.state = 'off';
    this.doing = '';
    this.home = null;
  }
  sync(d) {
    this.d = d;
    this.name = d.name;
    this.role = d.role;
    this.job = d.job || '';
    this.state = MAP[d.state] || 'quiet';
    this.words = d.text || '';
    this.doing = this.resting && !this.off ? says(this) : this.words;
  }
}

/** Noxdock: which work somebody has now, and how long signing in takes. */
const SIGN_IN = 3.1,
  jobOf = (d) => d.hold || (d.state === 'work' || d.state === 'think' ? d.open?.id || 'private ' + d.since : '');

export class Live extends Office {
  constructor(lib, room, scene) {
    super(lib, room, scene);
    this.ids = new Map();
    this.fun = null; // the off-duty office (fun/fun.js), if it's there
    this.waiting = [];
    this.n = 0;
    this.joined = 0; // agents so far, for the order of the list
    this.first = true;
    this.used = new Map();
    this.stats = { agents: [] };
    this.asks = [];
    for (const s of this.seats) {
      s.fwd = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      s.right = new THREE.Vector3(-Math.cos(s.yaw), 0, Math.sin(s.yaw));
      if (s.kind !== 'desk') {
        s.keys = { p: new THREE.Vector3(s.x, 0.772, s.z).addScaledVector(s.fwd, 0.5), fwd: s.fwd, right: s.right };
        s.screen = new THREE.Vector3(s.x, 0.92, s.z).addScaledVector(s.fwd, 0.72);
        if (s.n !== 13 && s.floor === 1) s.laptop = this.laptop(s);
      }
    }
  }
  laptop(s) {
    const g = new THREE.Group(),
      body = new THREE.MeshStandardMaterial({ color: 0x8d9194, metalness: 0.85, roughness: 0.38 }),
      key = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7 }),
      scr = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.25, emissive: 0xffffff, emissiveIntensity: 0.8 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.014, 0.215), body),
      k = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.002, 0.1), key),
      lid = new THREE.Group(),
      l = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.205, 0.006), body),
      f = new THREE.Mesh(new THREE.PlaneGeometry(0.294, 0.186), scr);
    k.position.set(0, 0.008, 0.02);
    l.position.set(0, 0.1025, 0);
    f.position.set(0, 0.1025, 0.0036);
    lid.add(l, f);
    lid.position.set(0, 0.007, -0.105);
    lid.rotation.x = -0.32;
    g.add(a, k, lid);
    g.position.copy(s.keys.p);
    g.position.y = 0.757;
    g.rotation.y = s.yaw + Math.PI;
    g.traverse((m) => {
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    g.visible = false;
    g.userData.screen = f;
    this.R.floors.at(s.floor).add(g);
    return g;
  }
  /** Takes the newest picture from the feed and brings the room in line with it. */
  feed(msg) {
    this.stats = msg;
    const seen = new Set(),
      late = !this.first && this.clock > 3;
    this.waiting = [];
    for (const d of msg.agents) {
      seen.add(d.id);
      const a = this.ids.get(d.id);
      if (a) {
        if (a.leaving) {
          a.leaving = false;
          a.back = true;
        }
        const was = lookId(a.d),
          now = lookId(d);
        a.sync(d);
        if (now !== was) this.dressed(a, now);
        continue;
      }
      const s = this.freeSeat(d);
      if (!s) {
        this.waiting.push(d);
        continue;
      }
      this.join(d, s, late);
    }
    for (const [id, a] of this.ids) if (!seen.has(id)) a.leaving = true;
    this.first = false;
  }
  /** Noxdock: somebody got another character, in this window or in that of a colleague. You walk around as your own agent. */
  dressed(a, id) {
    id ||= cast.order(a.d.id).find((x) => !this.looks(a).has(x));
    if (id) this.look(a, id);
    if (id && a.d.id === 'agent' && this.you) this.look(this.you, id);
  }
  /** People who stand for a session or a helper. */
  get real() {
    return this.agents.filter((a) => !a.off);
  }
  freeSeat(d) {
    if (this.real.length >= ROOM_FOR) return null;
    // one session's helpers don't take every seat from the others. The rest of a big team is on its sign, see team.js
    if (d.parent && this.real.filter((a) => a.d.parent === d.parent && !a.leaving).length >= SEATED) return null;
    const taken = new Set(this.real.map((a) => a.home)),
      // somebody off duty in a chair doesn't keep it: that person takes the session, see call()
      free = this.seats.filter((s) => s.n !== 13 && (s.floor === 1 || s.kind === 'desk') && !taken.has(s) && (!s.who || (s.who.off && !s.who.going))),
      par = d.parent && this.ids.get(d.parent)?.home;
    if (!par) {
      // Noxdock: the office fills first, then the floor above it, then the meeting room
      const o = [5, 1, 7, 3, 4, 2, 6, 0],
        nth = (s) => (s.kind !== 'desk' ? 900 : s.floor * 100 + (s.n > 13 ? 50 + s.n : o.indexOf(s.n)));
      return free.sort((a, b) => nth(a) - nth(b))[0] || null;
    }
    const roots = this.real.filter((a) => !a.d.parent).length,
      desks = free.filter((s) => s.kind === 'desk'),
      keep = Math.max(0, 2 - Math.max(0, roots - 6)),
      D = (s) => Math.hypot(s.x - par.x, s.z - par.z) + (s.floor === par.floor ? 0 : 100); // leave a couple of desks for new sessions
    if (desks.length > keep) return desks.sort((a, b) => D(a) - D(b))[0];
    return free.find((s) => s.kind !== 'desk') || desks[0] || null;
  }
  // ---- off duty and back
  /** A person who stands for nobody. fun.js says what they do. */
  offduty(av, name) {
    const a = new Real({ name, role: '', av }, this.n++, this);
    a.relax(name);
    this.agents.push(a);
    this.onJoin?.(a);
    return a;
  }
  /** Ends what somebody is doing at the next good moment (never halfway into a chair) and goes on with something else. */
  swap(a, next) {
    const old = a.run;
    a.instant = false;
    a.run = this.after(a, old, next);
  }
  *after(a, old, next) {
    if (old?.started) {
      if (a.p.mv) {
        while (a.p.mv) old.next(yield);
        old.next(0.016);
      }
      old.return();
    }
    for (const s of [...this.seats, ...this.sofas, ...this.benches, ...this.diner])
      if (s.who === a && a.seat !== s) {
        s.who = null;
        if (s.slideT !== undefined) s.slideT = 1;
      }
    a.spd = 0;
    a.p.due = null;
    a.orders = false;
    // cut off on the way out or just back: they are in the office, so a session can have them again. The lift and the street end in across()
    if (a.trip && !this.below(a) && a.p.pos.x < 18.1) a.trip = false;
    if (a.off && !this.below(a)) yield* this.storey(a, 1); // what people do off duty is all in the office itself
    yield* next;
  }
  /** The look you chose for a session, if no other session has it already. */
  wanted(d) {
    return lookId(d) || cast.wanted(keyOf({ d, real: true }), new Set(this.real.map((a) => a.want || a.av)));
  }
  /** A session has started: the one you chose for it, or the nearest person who's free, gets up and becomes its person. */
  call(d, seat) {
    const L = this.fun ? this.agents.filter((a) => a.off && !a.going && !a.trip && !(a.kind === 'tennis' && this.fun.my === 'tennis')) : [];
    if (!L.length) return null;
    const far = (a) => Math.hypot(a.p.pos.x - seat.x, a.p.pos.z - seat.z) + (a.seat ? 2.5 : 0) + (a.p.mv ? 2 : 0),
      id = this.wanted(d),
      a = L.find((x) => id && x.av === id) || (L.includes(seat.who) ? seat.who : L.sort((x, y) => far(x) - far(y))[0]);
    // the one you chose is down in the street and can't be here at once: they go home, and nobody is there twice
    const twin = id && this.agents.find((x) => x.off && x.trip && !x.going && x.av === id);
    if (twin) this.fun.dismiss(twin);
    a.off = false;
    a.sync(d);
    if (id) this.look(a, id); // whoever is nearest starts walking now, and looks as you chose a moment later
    a.home = seat;
    a.idleFor = 0;
    a.order = this.joined++;
    a.hurry = 1.22;
    a.says = '';
    this.ids.set(d.id, a);
    this.swap(a, this.life(a, false));
    this.onChange?.(a);
    return a;
  }
  /** The session has gone, and its person stays to relax. */
  free(a) {
    if (this.ids.get(a.d.id) === a) this.ids.delete(a.d.id);
    a.leaving = false;
    a.hurry = 1;
    a.relax(this.fun.nameOf(a));
    this.onChange?.(a);
  }
  *enter(a) {
    a.p.pos.set(...this.inLift(a));
    a.p.setYaw(0);
    a.p.play('idle', { fade: 0, at: R() });
    this.sound?.fx('lift', { x: HALL[0], z: -8.0 });
    yield* this.go(a, ...OUT);
    yield* this.go(a, ...IN);
  }
  *exit(a) {
    if (a.seat) yield* this.stand(a);
    if (this.below(a)) {
      // from the terrace straight home, through the entrance
      yield* this.inside(a);
      return this.remove(a);
    }
    yield* this.walk(a, ...IN);
    yield* this.go(a, ...OUT);
    yield* this.ride(a);
    this.remove(a);
  }
  // the first picture of an office off duty shows everyone in the middle of something, so nobody has to walk there
  *walk(a, x, z, yaw = null) {
    if (!a.instant) return yield* super.walk(a, x, z, yaw);
    a.p.pos.set(x, z > 0.3 ? GROUND : 0, z);
    if (yaw !== null) a.p.setYaw(yaw);
    a.p.play('idle', { fade: 0, at: R() });
    a.instant = false;
  }
  *lounge(a, s) {
    if (!a.instant) return yield* super.lounge(a, s);
    s.who = a;
    s.soft = true;
    a.seat = s;
    a.p.pos.set(s.x, s.y === GROUND ? GROUND : 0, s.z);
    a.p.setYaw(s.yaw);
    a.p.play('sofa2', { fade: 0, at: R() });
    a.instant = false;
  }
  *sit(a, s) {
    if (a.instant && s.floor) a.floor = s.floor;
    if (!a.instant) return yield* super.sit(a, s);
    s.who = a;
    a.seat = s;
    s.slide = s.slideT = 0;
    a.p.keys = s.keys;
    a.p.pos.set(s.x, 0, s.z);
    a.p.setYaw(s.yaw);
    a.p.play('sit', { fade: 0, at: R() });
    a.instant = false;
  }
  join(d, seat, walkIn) {
    const a0 = this.call(d, seat);
    if (a0) return a0;
    const id = this.wanted(d),
      inUse = this.looks(),
      order = [...(id ? [id] : []), ...cast.order(d.id).filter((x) => !inUse.has(x))], // one you chose may be there twice
      av = order.find((x) => this.lib.has(x)) || Object.keys(this.lib.avatars)[0],
      a = new Real({ name: d.name, role: d.role, av }, this.n++, this);
    // nobody waits for a picture: a look that is in memory comes first, and the right one follows
    if (id || inUse.has(av)) this.look(a, order[0] || av);
    a.sync(d);
    a.home = seat;
    a.idleFor = 0;
    a.order = this.joined++;
    this.ids.set(d.id, a);
    this.agents.push(a);
    const p = a.p;
    a.floor = seat.floor;
    if (walkIn) {
      p.pos.set(...this.inLift(a));
      p.setYaw(0);
      p.play('idle', { fade: 0, at: R() });
    } else {
      seat.who = a;
      a.signed = d.hold ? '' : jobOf(d); // was at work already
      a.seat = seat;
      seat.slide = seat.slideT = 0;
      p.pos.set(seat.x, 0, seat.z);
      p.setYaw(seat.yaw);
      p.keys = seat.keys;
      p.play('sit', { at: R(), fade: 0 });
    }
    a.run = this.life(a, walkIn);
    this.onJoin?.(a);
    return a;
  }
  remove(a) {
    if (a.seat) {
      a.seat.who = null;
      a.seat.slideT = 1;
    }
    if (a.spot) this.busy[a.spot] = false;
    if (this.ids.get(a.d.id) === a) this.ids.delete(a.d.id);
    this.drop(a);
  }

  // ---- bodies
  *life(a, walkIn) {
    if (walkIn) {
      this.sound?.fx('lift', { x: HALL[0], z: -8.0 });
      yield* this.wait(U(0, 0.5));
      yield* this.go(a, ...OUT);
      yield* this.go(a, ...IN);
    }
    for (;;) {
      a.back = false;
      if (a.leaving) {
        yield* this.goodbye(a);
        if (a.leaving) {
          if (a.stays) {
            a.stays = false;
            this.free(a);
            yield* this.storey(a, 1);
            yield* this.fun.life(a);
          }
          this.remove(a);
          return;
        }
        yield* this.go(a, ...OUT);
        yield* this.go(a, ...IN);
        continue;
      }
      if (a.state === 'need') {
        yield* this.raise(a);
        continue;
      }
      if (a.meal?.length) {
        yield* this.breather(a);
        continue;
      }
      if (a.seat !== a.home) {
        if (a.seat) yield* this.stand(a);
        this.hold(a, null);
        if (a.d.hold) a.hurry = 1.75;
        yield* this.sit(a, a.home);
        a.hurry = 1;
        continue;
      }
      const why = yield* this.atDesk(a);
      if (why === 'pause') yield* this.pause(a);
      if (why === 'break') yield* this.breather(a);
      if (why === 'play') {
        // an open session with nothing to do: its person joins the others, and is back at the desk when work arrives
        a.playing = true;
        yield* this.storey(a, 1);
        yield* this.fun.life(a);
      }
    }
  }
  *atDesk(a) {
    // hands and head follow the kind of work; short steps are smoothed so nobody twitches
    const p = a.p,
      s = a.home;
    let hand = 0;
    let pose = '',
      hold = 0,
      still = 0,
      clip = 0,
      busy = 0,
      dt = 0;
    a.home.laptop && (a.home.laptop.visible = true);
    for (;;) {
      if (a.leaving || a.state === 'need') {
        p.typing = false;
        p.ikT = 0;
        return 'go';
      }
      // Noxdock: new work begins with signing in at the computer. Only then the work itself starts, see noxdock.js and /office/seated
      const job = jobOf(a.d);
      if (job && job !== a.signed) {
        a.signed = job;
        p.play('sit', { fade: 0.4 });
        p.look.copy(s.screen);
        p.lookT = 0.7;
        p.ikT = 1;
        p.mouse = false;
        for (a.login = 0; a.login < SIGN_IN && !a.leaving; a.login += yield) p.typing = a.login > 0.5 && a.login < 1.7;
        a.login = null;
        if (a.d.hold) window.noxdock?.tell({ t: 'seated', run: a.d.hold });
        pose = '';
        hold = 0;
      }
      // Noxdock: while a long job runs the body takes a break downstairs. The work goes on, and the tag says so
      busy = a.d.state === 'work' || a.d.state === 'think' ? busy + dt : 0;
      if (a.meal?.length || (busy > (a.restAt ??= U(...(window.__rest || [75, 130]))) && !a.d.helpers && this.agents.filter((o) => o.resting).length < 2)) {
        a.restAt = U(240, 420);
        p.typing = false;
        p.ikT = 0;
        return 'break';
      }
      const d = a.d,
        want =
          (d.state === 'work' && !['delegate'].includes(d.kind)) || (d.state === 'think' && !a.guest)
            ? 'hands'
            : d.state === 'work'
            ? { edit: 'type', run: 'watch', read: 'read', web: 'read', plan: 'type', delegate: 'brief', other: 'read' }[d.kind] ||
              'read'
            : d.state;
      hold -= dt;
      clip -= dt;
      if (want !== pose && hold <= 0) {
        pose = want;
        hold = 1.1;
        still = 0;
        clip = 0;
        p.look.copy(s.screen);
        const seated = (c) => p.play(c, { fade: 0.55, at: R() * 0.3 });
        if (pose === 'hands') {
          seated('sit');
          p.ikT = 1;
          p.lookT = 0.6;
          hand = 0;
        } else if (pose === 'type') {
          seated('sit');
          p.ikT = 1;
          p.typing = true;
          p.mouse = false;
          p.lookT = 0.55;
        } else if (pose === 'read') {
          seated('sit');
          p.ikT = 1;
          p.typing = false;
          p.mouse = true;
          p.lookT = 0.65;
        } else if (pose === 'watch') {
          seated('sit');
          p.ikT = 1;
          p.typing = true;
          p.mouse = false;
          p.lookT = 0.7;
        } else if (pose === 'failed') {
          seated('sitFace');
          p.ikT = 0;
          p.typing = false;
          p.lookT = 0;
        } else {
          p.ikT = 0;
          p.typing = false;
          p.lookT = pose === 'idle' || pose === 'quiet' ? 0 : 0.35;
        }
      }
      if (p.reach) clip = Math.max(clip, 0.6); // drinking, see robot/coffee.js
      still += dt;
      // Noxdock: really at work, typing and then the mouse again
      if (pose === 'hands' && (hand -= dt) <= 0) {
        p.mouse = p.typing;
        p.typing = !p.mouse;
        hand = p.typing ? U(3, 8) : U(1.6, 4);
      }
      if (pose === 'watch' && still > 1.6) {
        p.typing = false;
        if (still > 6 && p.ikT) {
          p.ikT = 0;
          p.play('sitThink', { fade: 0.7 });
          clip = p.C.sitThink.dur;
        }
      }
      if (['think', 'brief', 'idle', 'watch'].includes(pose) && !p.ikT && clip <= 0) {
        const c = pose === 'idle' ? pick(['sit', 'sitLook', 'sit']) : pick(['sitThink', 'sitLook', 'sitThink', 'sit']);
        p.play(c, { fade: 0.7, at: 0 });
        clip = p.C[c].dur * U(0.8, 0.97);
      }
      if (pose === 'quiet' && clip <= 0) {
        p.play('sit', { fade: 0.8 });
        clip = 9;
      }
      if (!a.guest && R() < dt * 0.24) {
        const dual = s.kind === 'desk' && [0, 3, 5, 6].includes(s.like ?? s.n),
          side = dual ? pick([-0.32, -0.24, 0.24, 0.32]) : U(-0.24, 0.24);
        p.look.copy(s.screen).addScaledVector(s.right, side);
        p.look.y += U(-0.08, 0.08);
      }
      if (pose === 'idle' && !d.helpers) {
        if (this.fun?.mode === 'always' && a.idleFor > (a.playAt ??= isFlow(a) ? U(1, 6) : U(20, 45))) {
          a.playAt = isFlow(a) ? U(5, 15) : U(30, 70);
          a.idleFor = 0;
          return 'play';
        }
        if ((a.idleFor += dt) > (a.breakAt ??= U(45, 110)) && this.out < 3 && this.real.some((o) => o.d.state === 'idle')) {
          a.idleFor = 0;
          a.breakAt = U(80, 200);
          return 'pause';
        }
      } else a.idleFor = 0;
      dt = yield;
    }
  }
  /** A break downstairs with the chef, in the middle of a long job or with something to eat. It ends at once when somebody has to decide. */
  *breather(a) {
    const from = a.d.state,
      words = () => {
        a.doing = a.resting ? says(a) : a.words;
        this.onChange?.(a);
      };
    a.resting = true;
    a.onEat = words;
    words();
    if (a.home?.laptop) a.home.laptop.visible = false;
    try {
      if (a.seat) yield* this.stand(a);
      this.hold(a, null);
      yield* rest(this, a, () => !a.leaving && a.state !== 'need' && (a.meal?.length > 0 || a.eats || a.d.state === from || active(a.d)), U(35, 60));
    } finally {
      a.resting = false;
      a.onEat = a.eats = null;
      if (a.state === 'need' || a.leaving) a.meal = null;
      if (a.spot) this.busy[a.spot] = false;
      a.spot = null;
      this.hold(a, null);
      words();
    }
    a.hurry = 1.15;
  }
  /** Something to eat for somebody. They get up for it when they can. */
  meal(a, k) {
    if (!FOOD[k] || closed() || a.leaving || a.going || a.you || !this.agents.includes(a) || a.state === 'need' || (a.meal?.length || 0) >= MOST) return false;
    (a.meal ??= []).push(k);
    if (a.off && a.kind !== 'eat' && !a.trip) this.fun?.send(a, 'eat');
    else if (a.playing && a.kind !== 'eat') a.playing = 'end';
    return true;
  }
  *while(a, secs) {
    let t = 0;
    while (t < secs && a.d.state === 'idle' && !a.leaving) t += yield;
  }
  *pause(a) {
    // only someone with nothing to do takes a break, and it ends when work arrives
    const p = a.p,
      k = pick(['coffee', 'coffee', 'window', 'sofa', 'shelf']),
      sofa = k === 'sofa' && a.floor === 1 && pick(this.sofas.filter((x) => !x.who));
    this.out++;
    try {
      if (sofa) {
        yield* this.stand(a);
        yield* this.lounge(a, sofa);
        yield* this.while(a, U(30, 70));
        yield* this.stand(a);
        return;
      }
      const s = this.spot(k === 'sofa' ? 'window' : k);
      if (!s) return;
      a.spot = s.key;
      yield* this.stand(a);
      yield* this.walk(a, s.x, s.z, s.yaw);
      if (k === 'coffee') {
        p.play('idle2', { fade: 0.4 });
        yield* this.while(a, 6);
        this.busy[s.key] = false;
        a.spot = null;
        const i = a.d.state === 'idle' && this.spot('island');
        if (i) {
          a.spot = i.key;
          this.hold(a, 'mug');
          yield* this.walk(a, i.x, i.z, i.yaw);
          p.play('drink', { fade: 0.5, at: R() * 0.5 });
          yield* this.while(a, U(14, 30));
        }
      } else if (k === 'shelf') {
        p.play('look', { fade: 0.5 });
        yield* this.while(a, U(8, 14));
      } else {
        p.play('phone', { fade: 0.5, at: R() * 0.5 });
        this.hold(a, 'phone');
        yield* this.while(a, U(12, 24));
      }
    } finally {
      if (a.spot) {
        this.busy[a.spot] = false;
        a.spot = null;
      }
      this.hold(a, null);
      this.out--;
    }
  }
  *raise(a) {
    // stands up, turns to you and waves until the answer arrives
    const p = a.p,
      s = a.home;
    if (a.seat) yield* this.stand(a);
    this.hold(a, null);
    if (a.state !== 'need') return;
    yield* this.storey(a, s.floor);
    yield* this.walk(a, s.x - s.fwd.x * 0.95 - s.right.x * 0.5, s.z - s.fwd.z * 0.95 - s.right.z * 0.5, null);
    p.play('wait', { fade: 0.4 });
    let w = 0,
      turn = false;
    while (a.state === 'need' && !a.leaving) {
      const dt = yield;
      w -= dt;
      const c = this.camPos,
        e = wrap(Math.atan2(c.x - p.pos.x, c.z - p.pos.z) - p.yaw);
      if (Math.abs(e) > 0.5) turn = true;
      if (Math.abs(e) < 0.08) turn = false;
      if (turn) p.setYaw(p.yaw + THREE.MathUtils.clamp(e * 2.2, -1.6, 1.6) * dt);
      p.look.copy(c);
      p.lookT = 0.8;
      if (w < 0) {
        p.play('wave', { loop: false, fade: 0.3 });
        w = 14;
      } else if (p.cur === 'wave' && w < 14 - p.C.wave.dur) p.play('wait', { fade: 0.4 });
    }
    p.lookT = 0;
    if (!a.leaving) {
      p.play('nod', { fade: 0.3 });
      yield* this.wait(1.1);
    }
  }
  *goodbye(a) {
    const p = a.p,
      boss = a.d.parent && this.ids.get(a.d.parent),
      s = boss?.seat;
    p.ikT = 0;
    p.typing = false;
    if (a.seat) yield* this.stand(a);
    this.hold(a, null);
    if (a.home.laptop) a.home.laptop.visible = false;
    if (s && s.floor === a.floor && !boss.guest && !boss.leaving && this.agents.filter((o) => o.leaving).length < 3) {
      // a helper hands over its result before leaving
      const side = [1, -1]
        .map((k) => ({ x: s.x + s.right.x * 0.98 * k - s.fwd.x * 0.2, z: s.z + s.right.z * 0.98 * k - s.fwd.z * 0.2 }))
        .find((q) => !this.upstairs(a.floor).some((b) => b !== a && Math.hypot(b.p.pos.x - q.x, b.p.pos.z - q.z) < 0.5));
      if (side) {
        boss.guest = a;
        yield* this.walk(a, side.x, side.z, Math.atan2(s.x - side.x, s.z - side.z));
        if (a.leaving) {
          p.play('talk', { fade: 0.4, at: R() * 0.4 });
          p.talking = true;
          const prevLook = boss.p.lookT;
          let t = 0;
          while (t < 4.5) {
            t += yield;
            boss.p.B.Head.getWorldPosition(p.look);
            p.lookT = 0.75;
            if (!boss.leaving && boss.seat === s) {
              p.B.Head.getWorldPosition(boss.p.look);
              boss.p.lookT = 0.72;
            }
          }
          p.talking = false;
          p.lookT = 0;
          if (!boss.leaving && boss.seat === s) {
            boss.p.look.copy(s.screen);
            boss.p.lookT = prevLook;
          }
        }
        boss.guest = null;
      }
    }
    if (!a.leaving) return;
    if (this.fun?.room(a)) {
      a.stays = true;
      return;
    }
    yield* this.walk(a, ...IN);
    yield* this.go(a, ...OUT);
    yield* this.ride(a);
  }
  update(dt, cam) {
    this.camPos = cam;
    if (this.fun) {
      for (const a of this.agents)
        if (a.playing && (a.playing === 'end' || a.state !== 'rest' || a.leaving || this.fun.mode !== 'always')) {
          a.playing = false;
          a.hurry = 1.22;
          a.says = '';
          this.swap(a, this.life(a, false));
        }
      this.fun.update(dt);
    }
    super.update(dt, cam);
  }
}
