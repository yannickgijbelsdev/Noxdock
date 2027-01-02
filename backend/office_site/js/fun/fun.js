// The office off duty. Everyone who isn't standing for a session relaxes here: plays, chats, dances, watches a film, naps.
//
// Off-duty people are never agents. They have no task, state or usage; they aren't in the feed, the counts, the board of
// sessions or the list of agents, and their name tags look different. When a session starts, one of them gets up and
// becomes its person (see call() in live.js), and goes back to relaxing when the session has gone.
import { shown } from '../plan.js';
import { rest, says } from '../orders.js';
import { closed } from '../hours.js';
import * as THREE from 'three';
import { free, nearest } from '../nav.js';
import { yawOf } from '../sim.js';
import { cast, nameOf } from '../cast.js';
import { damp, wrap } from '../people.js';
import { U as UNI } from '../core.js';
import { Tennis, END } from './tennis.js';
import { BeanDrop } from './arcade.js';
import { Stance, Untouched, doze, limb } from './moves.js';
import { TABLE, ARCADE } from './things.js';
import { TUNES } from './sound.js';
import { tend, stop as leaveBench, SPOT as BENCHSPOT } from '../robot/bench.js';
const V = THREE.Vector3,
  R = Math.random,
  U = (a, b) => a + R() * (b - a),
  pick = (a) => a[Math.floor(R() * a.length)];

export const SAYS = {
  tennis: 'Playing table tennis',
  watch: 'Watching the match',
  arcade: 'Playing Bean Drop',
  dance: 'Dancing',
  chat: 'Chatting',
  coffee: 'Coffee break',
  sofa: 'On the sofa',
  nap: 'Having a nap',
  window: 'Looking at the phone',
  stretch: 'Stretching',
  shelf: 'Picking a book',
  film: 'Watching a film',
  photo: 'Posing for a photo',
  walk: 'Wandering about',
  hello: 'Saying hello',
  treat: 'Coffee from the robot',
  snack: 'A snack from the robot',
  eat: 'Getting something to eat',
  bench: 'Looking after the servers',
  desk: 'Something of their own at the desk',
  meeting: 'In the meeting room',
  you: 'Talking with you',
  report: 'Bringing you the news',
  outside: 'Getting some fresh air',
};
// what somebody does for fun at a desk: the words for it, how much hand work it is, and how long one stays at it
/** Which desk somebody likes. */
const DESK = { Female_Adult_09: 0, Male_Adult_12: 1, Female_Adult_14: 2, Male_Adult_08: 3, Female_Adult_05: 4, Male_Adult_02: 5, Female_Adult_15: 6, Male_Adult_14: 7 };
const PC = {
  game: { says: 'Playing a game at the desk', hands: 0.95 },
  chess: { says: 'Playing chess online', hands: 0.25 },
  video: { says: 'Watching a video', hands: 0 },
  draw: { says: 'Drawing a picture', hands: 0.85 },
  trip: { says: 'Planning a trip', hands: 0.4 },
};
/** What they talk about in the meeting room. Nothing to do with any session. The display shows it with their votes. */
export const TOPICS = [
  { t: 'Where to eat on Friday', says: 'Choosing where to eat on Friday', o: ['Noodles', 'Pizza', 'Curry'] },
  { t: 'The next film night', says: 'Choosing the next film', o: ['Something funny', 'Space', 'An old classic'] },
  { t: 'A weekend hike', says: 'Planning a weekend hike', o: ['The lake', 'The forest', 'The hill'] },
  { t: 'Table tennis cup', says: 'Planning a table tennis cup', o: ['Singles', 'Doubles', 'Both'] },
  { t: 'Board game evening', says: 'Planning a board game evening', o: ['A long one', 'Many short ones', 'Cards'] },
  { t: 'A name for the tray robot', says: 'Choosing a name for the tray robot', o: ['Crumb', 'Biscuit', 'Trayvor'] },
];
const HOST = [4.12, 10.2]; // next to the display in the meeting room
// what each of them likes best
const LIKES = {
  Mira: { desk: 1.5, chat: 1.6, shelf: 2, film: 1.4 },
  Idris: { tennis: 2, arcade: 1.5 },
  Hana: { dance: 2.4, chat: 1.3 },
  Tom: { desk: 1.8, arcade: 2.6, film: 1.5, bench: 2 },
  Lena: { tennis: 1.8, coffee: 1.6 },
  Omar: { sofa: 1.8, nap: 2.5, chat: 1.2 },
  Priya: { meeting: 1.6, dance: 1.8, tennis: 1.5 },
  Ben: { coffee: 2, chat: 1.6, watch: 1.6, bench: 4 },
  Noor: { desk: 1.6, shelf: 2, chat: 1.4, film: 1.5 },
  Theo: { meeting: 1.8, nap: 1.5, watch: 1.8, dance: 1.3 },
};
// places as plan x, y and the way they face; groups stand in a ring
const GROUPS = [
    [9.4, 6.98],
    [6.0, 1.9],
    [11.0, 1.15],
    [14.35, 1.1],
    [5.9, 3.5],
  ],
  DANCE = [
    [2.55, 4.5],
    [3.55, 4.75],
    [4.35, 4.35],
    [1.65, 4.75],
    [5.2, 4.75],
  ],
  WATCH = [
    [12.0, 8.72, 0.25, -1],
    [12.75, 8.6, 0, -1],
    [11.25, 8.66, 0.5, -1],
    [14.35, 6.55, -0.7, 0.7],
  ],
  POSE = [
    [2.35, 4.72],
    [2.92, 4.9],
    [3.5, 4.86],
    [4.06, 4.7],
    [1.8, 4.6],
  ];
// places on the terrace, in the page's metres: x and z
const AIR = [
  [2.2, 5.1],
  [6.7, 6.2],
  [9.9, 5.6],
  [14.6, 5.2],
  [15.4, 6.4],
  [19.6, 4.2],
  [22.4, 5.6],
  [12.2, 6.2],
  [3.4, 8.6],
  [10.6, 8.9],
  [21.2, 8.4],
];
export const PHOTO = { from: [3.0, 1.52, 1.75], to: [2.95, 1.12, 4.9] };

export class Fun {
  constructor(sim, things, sound) {
    Object.assign(this, { sim, things, sound });
    this.mode = 'always'; // always: whoever is free relaxes; quiet: only when nobody works; off: nobody does
    this.cap = 10;
    this.tennis = new Tennis(things, sound);
    this.game = new BeanDrop({ skill: 0.8 });
    this.game.t = 5;
    this.player = null;
    this.groups = GROUPS.map(([x, y]) => ({ x, z: -y, who: [], speaker: null, t: 0, laugh: 0 }));
    this.council = { who: [], host: null, speaker: null, t: 0, laugh: 0, topic: pick(TOPICS), n: 0 };
    this.dancers = [];
    this.watchers = [];
    this.posing = null;
    this.film = null;
    this.program = 'mix';
    this.left = U(70, 110);
    this.tune = 'slow';
    this.wantTune = null; // what the person picked
    this.clock = 0;
    this.mood = 0;
    this.party = 0;
    this.partyBy = '';
    this.event = U(35, 60);
    this.league = {};
    this.best = [];
    this.spawn = 1e9; // nobody comes through the door before fill()
    this.lastWork = -1e9;
    this.shift = U(200, 380); // until somebody goes home and another person takes over
    this.been = new Set();
    this.next = null; // who comes in next
    const j = this.tennis;
    j.onPoint = (s, won) => {
      for (const a of this.watchers) if (a.there && R() < (won ? 1 : 0.45)) a.cheer = won ? 4.5 : 2.4;
      if (won || R() < 0.3) sound.fx('clap', TABLE, won ? 1 : 0.4);
      if (won) things.burst(TABLE.x, 1.5, TABLE.z, 1);
      this.onScore?.();
    };
    j.onStart = () => this.onScore?.();
    j.onOver = (s) => this.matchOver(s);
  }
  // ---- how many people, and who
  get working() {
    return this.sim.agents.some((a) => !a.off && ['work', 'think', 'need'].includes(a.state));
  }
  get alone() {
    return this.clock - this.lastWork > 1;
  }
  off() {
    return this.sim.agents.filter((a) => a.off && !a.going);
  }
  target() {
    return 0; // Noxdock: nobody made up
  }
  /** The first look at an empty office: everyone is already in the middle of something. */
  fill() {
    this.spawn = 3;
    for (let n = this.target() - this.off().length; n > 0; n--) this.add(true);
  }
  /** Looks nobody has that may come in: people you chose for the office, otherwise anyone. New faces come first. */
  free() {
    const used = this.sim.looks(),
      L = cast.order(cast.day, true).filter((x) => !used.has(x)),
      fresh = L.filter((x) => !this.been.has(x));
    if (!fresh.length) this.been.clear();
    return [...fresh, ...L.filter((x) => !fresh.includes(x))];
  }
  /** Brings a certain person in. If the office is full, somebody else goes home. */
  bring(id) {
    if (this.sim.looks().has(id) || this.mode === 'off') return;
    this.next = id;
    this.sim.lib.load(id).then((ok) => {
      if (!ok || this.next !== id) return;
      const L = this.off();
      if (L.length && L.length >= this.target()) this.dismiss(this.bored(L));
      this.spawn = 0.5;
    });
  }
  /** Ends what somebody is doing at the next good moment. They then choose something new. */
  stop(a) {
    this.sim.swap(a, this.life(a));
  }
  /** Whoever is easiest to send home. */
  bored(L) {
    const busy = { tennis: 3, meeting: 2, photo: 2, film: 1, bench: 1 };
    return [...L].sort((a, b) => (busy[a.kind] || 0) - (busy[b.kind] || 0) || a.i - b.i)[0];
  }
  add(instant) {
    const S = this.sim,
      L = this.free(),
      av = (S.lib.has(this.next) && L.includes(this.next) && this.next) || L.find((x) => S.lib.has(x));
    if (!av) {
      if (L.length) S.lib.load(L[0]);
      this.spawn = 1.5; // the office program may have stopped, so don't ask all the time
      return null;
    }
    // have the one after this ready
    const soon = L.filter((x) => x !== av);
    if (soon.length && !instant && !soon.some((x) => S.lib.has(x))) S.lib.load(soon[0]);
    this.next = null;
    this.been.add(av);
    const a = S.offduty(av, nameOf(av));
    if (instant) {
      a.instant = true;
      a.p.pos.set(8 + R() * 3, 0, -6.9 - R() * 0.4);
      a.run = this.life(a);
    } else {
      a.run = this.arrive(a);
    }
    return a;
  }
  /** Whether somebody whose session has gone can stay and relax. */
  room(a) {
    if (this.mode === 'off' || (this.mode === 'quiet' && this.working)) return false;
    const others = this.sim.agents.filter((o) => !o.off && o !== a).length;
    return this.cap - others > this.off().length && (!cast.crew || cast.crew.includes(a.av));
  }
  nameOf(a) {
    return nameOf(a.want || a.av);
  }
  *arrive(a) {
    a.kind = 'walk';
    a.says = 'Coming in';
    yield* this.sim.enter(a);
    yield* this.life(a);
  }
  dismiss(a) {
    a.going = true;
    a.kind = 'walk';
    a.says = 'Heading home';
    this.sim.swap(a, this.sim.exit(a));
  }
  // ---- what one person does
  *life(a) {
    const S = this.sim;
    a.person = nameOf(a.want || a.av);
    let last = '';
    for (;;) {
      const k = a.next || this.choose(a, last);
      a.next = null;
      a.kind = last = k;
      a.until = this.clock + U(45, 95);
      a.says = SAYS[k] || a.says;
      if (a.seat && !['sofa', 'nap'].includes(k) && a.seat.kind !== { desk: 'desk', film: 'meet', meeting: 'meet' }[k]) yield* S.stand(a);
      try {
        yield* this['do_' + k](a);
      } finally {
        this.tidy(a);
      }
      a.instant = false;
      yield* S.wait(0.2);
    }
  }
  /** Puts everything down. Also runs when somebody is called away in the middle of something. */
  tidy(a) {
    const p = a.p,
      S = this.sim;
    this.tennis.leave(a);
    if (this.reporter === a && a.kind !== 'report') this.reporter = null;
    if (this.player === a) this.player = null;
    if (this.council.host === a) this.council.host = null;
    for (const g of [...this.groups, this.council]) {
      g.who = g.who.filter((x) => x !== a);
      if (g.speaker === a) g.speaker = null;
    }
    this.dancers = this.dancers.filter((x) => x !== a);
    this.watchers = this.watchers.filter((x) => x !== a);
    if (a.spot) S.busy[a.spot] = false;
    a.spot = null;
    a.there = false;
    a.snacking = false;
    a.cheer = 0;
    a.glow = null;
    a.pc = null;
    a.rate = 1;
    S.hold(a, null);
    this.giveBack(a);
    leaveBench(S, a);
    if (a.stance) a.stance.end();
    a.stance = null;
    doze(p, false);
    p.talking = false;
    p.lookT = 0;
    p.typing = false;
    p.ikT = 0;
  }
  /** Noxdock: whether there is anybody else who could play along. Nobody goes to play table tennis alone. */
  mates(a) {
    return this.sim.agents.some((x) => x !== a && !x.leaving && !x.going && !x.you && (x.off || x.playing || x.d?.state === 'idle'));
  }
  can(a) {
    // what is open right now, and how much it draws people
    const t = this.tennis,
      n = t.who.filter(Boolean).length,
      P = this.program,
      S = this.sim,
      o = {
        chat: 3,
        coffee: S.busy.coffee0 && S.busy.coffee1 ? 0 : 1.1,
        window: S.busy.window0 && S.busy.window1 ? 0 : 0.7,
        stretch: 0.3,
        shelf: 0.6,
        bench: S.gear && !S.busy.bench0 ? 0.7 : 0,
        sofa: S.sofas.some((s) => !s.who) ? 1.8 : 0,
        nap: S.sofas[0].who ? 0 : 0.35,
        desk: this.desks().length ? [1.5, 1.5, 1.2, 0.5][S.agents.filter((x) => x.kind === 'desk').length] || 0 : 0,
        meeting: this.film || this.seats().length < 2 ? 0 : [0.8, 9, 3, 2, 1, 0.5][this.council.who.length] || 0,
        arcade: this.player ? 0 : 2.6,
        tennis: n === 0 ? (this.mates(a) ? 3.4 : 0) : n === 1 ? 60 : 0,
        watch: n === 2 && this.watchers.length < WATCH.length ? 1.6 : 0,
        dance: this.dancers.length < DANCE.length ? 0.25 : 0,
        film: 0,
        photo: 0,
        outside: this.airy() ? 1.3 : 0,
      };
    if (P === 'match') o.watch *= 4;
    if (P === 'dance') o.dance *= 24;
    if (P === 'party') ((o.dance *= 60), (o.chat *= 1.4), (o.shelf = o.nap = o.film = o.desk = o.meeting = o.outside = 0));
    if (P === 'meeting') o.meeting *= 9;
    if (P === 'film' && this.film && this.seats().length) o.film = 9;
    if (this.my === 'tennis') o.tennis = 0;
    if (this.my === 'arcade') o.arcade = 0;
    return o;
  }
  choose(a, last) {
    // Noxdock: flows that aren't busy discuss the flow in the meeting room
    if (String(a.d?.id).startsWith('flow:') && !this.film && (a.seat?.kind === 'meet' || this.seats().length) && this.council.who.length < 6) return 'meeting';
    const o = this.can(a),
      like = LIKES[a.person] || {};
    let sum = 0;
    for (const k in o) {
      o[k] *= like[k] || 1;
      if (k === last && k !== 'tennis') o[k] *= 0.15;
      if (a.real && !a.off && ['nap', 'film', 'desk', 'meeting'].includes(k)) o[k] = 0; // someone with an open session stays ready to go
      sum += o[k];
    }
    let r = R() * sum;
    for (const k in o) if ((r -= o[k]) < 0) return k;
    return 'chat';
  }
  *hang(a, secs = 1e9) {
    // until the time is up; the current activity keeps its pose
    const end = Math.min(a.until, this.clock + secs);
    while (this.clock < end) yield;
  }
  *tennis_(a, s) {
    const S = this.sim;
    yield* S.walk(a, END[s], TABLE.z - (s ? 1 : -1) * 0.12, yawOf(s ? 1 : -1, 0));
    if (this.tennis.who[s]) return;
    this.tennis.seat(a, s);
    a.there = true;
    let alone = 0;
    while (this.tennis.who[s] === a) {
      const dt = yield;
      alone = this.tennis.full ? 0 : alone + dt;
      if (this.my !== 'tennis' && (alone > 40 || (alone > 4 && !this.mates(a)))) break;
      if (a.done) break;
    }
    a.done = false;
  }
  *do_tennis(a) {
    const t = this.tennis,
      s = t.who[1] || this.coming === 1 ? 0 : 1;
    if (t.who[s] || (this.my === 'tennis' && s === 0)) return void (yield* this.sim.wait(0.5));
    this.coming = s;
    try {
      yield* this.tennis_(a, s);
    } finally {
      if (this.coming === s) this.coming = null;
    }
  }
  matchOver(s) {
    const t = this.tennis,
      N = t.names,
      row = (n) => (this.league[n] ??= { won: 0, lost: 0 });
    row(N[s]).won++;
    row(N[1 - s]).lost++;
    this.lastMatch = { win: N[s], lose: N[1 - s], score: `${Math.max(...t.score)} : ${Math.min(...t.score)}` };
    const me = t.who[0] === 'you';
    this.onScore?.(s);
    if (me) {
      this.onMine?.(s === 0, t.score);
      const o = t.who[1];
      t.leave('you');
      this.my = null;
      if (o) o.done = true;
      return;
    }
    const w = t.who[s],
      l = t.who[1 - s];
    w.wins = (w.wins || 0) + 1;
    if (l) l.done = true;
    if (w.wins > 1) {
      w.done = true;
      w.wins = 0;
    }
  }
  *do_watch(a) {
    const i = WATCH.findIndex((_, i) => !this.watchers.some((w) => w.place === i) && !(this.my === 'tennis' && i > 1)); // not in your way
    if (i < 0) return;
    a.place = i;
    this.watchers.push(a);
    const [x, y, fx, fy] = WATCH[i],
      p = a.p;
    yield* this.sim.walk(a, x, -y, yawOf(fx, fy));
    a.there = true;
    let clip = 0;
    p.lookT = 0.8;
    p.look.copy(this.tennis.pos);
    while (this.clock < a.until + 40 && this.tennis.full) {
      const dt = yield;
      p.look.lerp(this.tennis.pos, 1 - Math.exp(-6 * dt));
      clip -= dt;
      if (a.cheer > 0) {
        if (p.cur !== a.cheers) {
          a.cheers = a.cheer > 3 ? pick(['cheer', 'clap', 'cheer2']) : 'clap';
          p.play(a.cheers, { fade: 0.3, at: R() * 0.3 });
        }
        a.cheer -= dt;
        clip = 0;
      } else if (clip <= 0) {
        a.cheers = null;
        p.play(pick(['idle', 'idle2', 'listen', 'listenFun']), { fade: 0.5, at: R() * 0.5 });
        clip = U(6, 12);
      }
    }
  }
  *do_arcade(a) {
    if (this.player || this.my === 'arcade') return void (yield* this.sim.wait(0.5));
    this.player = a;
    yield* this.sim.walk(a, ARCADE.x, ARCADE.z + 1.12, yawOf(0, 1));
    a.there = true;
    const p = a.p,
      st = (a.stance = Object.assign(new Stance(p, { drop: 0.03, wide: 0.13, lean: 0.24 }), { grips: { L: 0.8, R: 0.25 } })),
      v = (x, y, z, f, up, k) => ({
        at: new V(ARCADE.x + x, y, ARCADE.z + z),
        f: new V(...f).normalize(),
        up: new V(...up).normalize(),
        pole: new V(k * 0.6, -1, 0.35),
      });
    // facing the machine, its left is our left
    st.hands.L = v(-0.16, 1.075, 0.72, [0.15, -0.35, -1], [-0.2, 1, -0.3], -1);
    st.hands.R = v(0.13, 1.06, 0.75, [-0.1, -0.35, -1], [0.1, 1, -0.35], 1);
    p.play('idle', { fade: 0.4 });
    p.lookT = 0.9;
    const L0 = st.hands.L.at.clone(),
      R0 = st.hands.R.at.clone(),
      g = this.game;
    g.reset();
    const skill = { Tom: 0.95, Idris: 0.88 }[a.person] ?? U(0.55, 0.85);
    a.glow = true;
    let t = 0,
      plays = 0;
    for (;;) {
      const dt = yield;
      t += dt;
      g.skill = Math.max(-0.6, skill - Math.max(0, g.t - 25) * 0.022); // everybody tires in the end
      const lean = THREE.MathUtils.clamp((g.to - g.x) / 60, -1, 1);
      st.hands.L.at.set(L0.x + lean * 0.018, L0.y, L0.z);
      st.hands.R.at.set(R0.x, R0.y - 0.012 * Math.max(0, Math.sin(t * 9 + Math.sin(t) * 3)), R0.z);
      st.sway = damp(st.sway, lean * 0.03, 3, dt);
      st.twist = damp(st.twist, -lean * 0.05, 3, dt);
      p.look.set(ARCADE.x + ((g.x - 120) / 240) * 0.4, 1.25, ARCADE.z + 0.42);
      if (g.over) {
        if (!a.ended) {
          a.ended = true;
          this.scored(a.person, g.score);
          plays++;
          st.wT = 0.0001;
          const top = this.best[0]?.n === a.person && this.best[0].s === g.score;
          p.play(top ? 'cheer2' : 'nod', { fade: 0.3 });
          if (top) this.sound.fx('win', ARCADE, 0.5);
          t = 0;
        } else if (t > 3) {
          a.ended = false;
          if (plays > 2 || this.clock > a.until) break;
          g.reset();
          st.wT = 1;
          p.play('idle', { fade: 0.4 });
        }
      } else if (this.clock > a.until + 60) break;
    }
  }
  scored(n, s) {
    this.best.push({ n, s });
    this.best.sort((a, b) => b.s - a.s);
    const seen = new Set();
    this.best = this.best.filter((x) => !seen.has(x.n) && seen.add(x.n)).slice(0, 6);
  }
  *do_dance(a) {
    const i = DANCE.findIndex((_, i) => !this.dancers.some((w) => w.place === i));
    if (i < 0) return;
    a.place = i;
    this.dancers.push(a);
    const [x, y] = DANCE[i],
      p = a.p;
    yield* this.sim.walk(a, x, -y, yawOf(U(-0.2, 0.7), -1));
    a.there = true;
    let clip = 0,
      c = 'dance';
    while (this.clock < a.until || this.party) {
      const dt = yield;
      // steps keep the time of the music
      const T = TUNES[this.tune],
        rate = T ? (T.bpm * 0.415) / 60 : 0.7;
      a.rate = rate < 0.62 ? rate * 1.5 : rate;
      if ((clip -= dt) < 0) {
        c =
          this.tune === 'slow'
            ? 'dance'
            : pick(p.g === 'm' ? ['dance', 'dance2', 'dance3'] : ['dance', 'dance2', 'dance3', 'dance2']);
        clip = U(11, 20);
        p.play(c, { fade: 0.7, at: R() * 0.6 });
      }
      p.play(c, { rate: a.rate });
      if (!this.party && this.program !== 'dance' && this.clock > a.until - 20) break;
    }
  }
  *do_chat(a) {
    const S = this.sim,
      open = this.groups.filter((g) => g.who.length < 4),
      L = open.map((g) => [g, [0, 3, 1.2, 0.4][g.who.length] + R() * 1.4]).sort((x, y) => y[1] - x[1]);
    let g, spot;
    for (const [q] of L) {
      const taken = q.who.map((o) => o.slot),
        o = [0, 2, 1, 3].filter((i) => !taken.includes(i));
      for (const i of o) {
        const an = (i * Math.PI) / 2 + 0.5,
          x = q.x + Math.cos(an) * 0.56,
          z = q.z + Math.sin(an) * 0.56;
        if (!free(x, z)) continue;
        spot = { i, x, z };
        break;
      }
      if (spot) {
        g = q;
        break;
      }
    }
    if (!g) return void (yield* S.wait(1));
    a.slot = spot.i;
    g.who.push(a);
    if (R() < 0.35) S.hold(a, 'mug');
    const p = a.p;
    yield* S.walk(a, spot.x, spot.z, Math.atan2(g.x - spot.x, g.z - spot.z));
    a.there = true;
    let mode = '',
      clip = 0,
      lonely = 0;
    while (this.clock < a.until) {
      const dt = yield,
        here = g.who.filter((o) => o.there);
      clip -= dt;
      if (here.length < 2) {
        g.speaker = null;
        if ((lonely += dt) > 14) return;
        if (mode !== 'wait' || clip < 0) {
          mode = 'wait';
          p.talking = false;
          p.lookT = 0;
          p.play(a.prop ? 'drink' : pick(['idle2', 'look', 'stretch']), { fade: 0.5, at: R() * 0.3 });
          clip = 9;
        }
        continue;
      }
      lonely = 0;
      const sp = g.speaker;
      if (sp === a) {
        if (mode !== 'talk' || clip < 0) {
          mode = 'talk';
          p.play(pick(a.prop ? ['talk2', 'talk'] : ['talkFun', 'talk', 'talk2']), { fade: 0.5, at: R() * 0.6 });
          clip = U(5, 9);
        }
        p.talking = g.pause <= 0;
        const o = here.find((x) => x !== a && x.slot === (a.slot + 2) % 4) || here.find((x) => x !== a);
        o.p.B.Head.getWorldPosition(p.look);
        p.lookT = 0.6;
      } else {
        p.talking = false;
        if (g.laugh > 0 && mode !== 'laugh') {
          mode = 'laugh';
          p.play(pick(['laugh', 'laugh', 'laugh2']), { fade: 0.4, at: R() * 0.3 });
          clip = g.laugh;
        } else if ((mode !== 'listen' && !(mode === 'laugh' && g.laugh > 0)) || clip < 0) {
          mode = 'listen';
          p.play(a.prop && R() < 0.5 ? 'drink' : pick(['listen', 'nod', 'listenFun', 'idle2']), { fade: 0.6, at: R() * 0.5 });
          clip = U(6, 11);
        }
        if (sp) {
          sp.p.B.Head.getWorldPosition(p.look);
          p.lookT = 0.65;
        }
      }
    }
  }
  *do_coffee(a) {
    const S = this.sim,
      s = S.spot('coffee'),
      p = a.p;
    if (!s) return;
    a.spot = s.key;
    yield* S.walk(a, s.x, s.z, s.yaw);
    p.play('idle2', { fade: 0.4 });
    yield* this.hang(a, 6);
    S.busy[s.key] = false;
    a.spot = null;
    const i = S.spot('island');
    S.hold(a, 'mug');
    if (!i) return;
    a.spot = i.key;
    yield* S.walk(a, i.x, i.z, i.yaw);
    p.play('drink', { fade: 0.5, at: R() * 0.5 });
    yield* this.hang(a, U(20, 40));
  }
  /** A look at the servers. */
  *do_bench(a) {
    const S = this.sim;
    if (S.busy.bench0) return void (yield* S.wait(0.5));
    S.busy.bench0 = true;
    a.spot = 'bench0';
    const [x, y, fx, fy] = BENCHSPOT;
    yield* S.walk(a, x, -y, yawOf(fx, fy));
    a.there = true;
    const end = Math.min(a.until, this.clock + U(35, 70));
    yield* tend(S, a, () => this.clock > end);
  }
  /** The tray robot rolled up with snacks: turn/glance toward it, reach out with real IK, take a snack, and say thanks! */
  snack(a, tray) {
    if (!a.off || a.going || a.p.mv || ['tennis', 'arcade', 'dance', 'photo', 'bench', 'treat', 'snack', 'nap', 'you'].includes(a.kind)) return;
    a.trayBot = tray;
    tray.serving = a;
    if (a.seat) {
      // seated on sofa/chair: stay seated, reach out cleanly and grab a snack without standing up!
      // too far for the arm: a look is enough, and no snack disappears by itself
      const arm = a.p.B.R_UpperArm.getWorldPosition(new V());
      if (!a.p.typing && !(a.p.ikT > 0.1) && arm.distanceTo(new V(tray.p.x, 0.535, tray.p.z)) < 0.72) return this.seatedSnack(a, tray);
      tray.serving = null;
      a._trayGlance = 2.6;
      return;
    }
    this.send(a, 'snack');
  }
  /** Somebody who sits stays there and reaches over. The arm goes back to what the movement wants, see Untouched. */
  seatedSnack(a, tray) {
    const p = a.p,
      says = a.says,
      before = p.hook,
      still = new Untouched(p, ['R_UpperArm', 'R_Forearm', 'R_Hand']),
      bowl = new V(),
      hand = new V();
    let t = 0,
      took = false;
    a.snacking = true;
    a.says = SAYS.snack;
    const mine = (p.hook = (dt) => {
      before?.(dt);
      still.begin();
      t += dt;
      if (tray.away || !a.off || a.going || !a.snacking || t > 2.4) {
        if (p.hook === mine) p.hook = before;
        if (a.says === SAYS.snack) a.says = says;
        a.snacking = false;
        if (tray.serving === a) tray.serving = null;
        return;
      }
      p.look.set(tray.p.x, 0.48, tray.p.z);
      p.lookT = 1;
      if (!took && t > 1.0) {
        took = true;
        tray.takeSnack();
      }
      const k = t < 1.0 ? t : t < 1.5 ? 1 : Math.max(0, 1 - (t - 1.5) / 0.9),
        s = k * k * (3 - 2 * k);
      p.root.updateMatrixWorld(true);
      p.B.R_Hand.getWorldPosition(hand).lerp(tray.bowlPos(bowl), s);
      limb(p.B.R_UpperArm, p.B.R_Forearm, p.B.R_Hand, hand, new V(-Math.cos(p.yaw) * 0.4, -0.8, Math.sin(p.yaw) * 0.4));
      still.end();
    });
  }
  *do_snack(a) {
    const S = this.sim,
      tray = a.trayBot,
      p = a.p;
    a.trayBot = null;
    // whoever had to put something down first may find that the robot has gone on
    if (!tray || tray.away || tray.serving !== a || Math.hypot(tray.p.x - p.pos.x, tray.p.z - p.pos.z) > 0.75) return;
    // turn smoothly to face the tray robot
    const yaw = Math.atan2(tray.p.x - p.pos.x, tray.p.z - p.pos.z);
    p.play('idle2', { fade: 0.35 });
    for (let t = 0; t < 0.7; t += yield) {
      p.setYaw(p.yaw + wrap(yaw - p.yaw) * Math.min(1, 0.18));
      p.look.set(tray.p.x, 0.5, tray.p.z);
      p.lookT = 1;
    }
    // procedural right-hand reach down onto the snack bowl using Stance IK
    const st = (a.stance = new Stance(p, { drop: 0.3, wide: 0.24, lean: 0.95 }));
    const bowl = tray.bowlPos(new V());
    const fwd = new V(Math.sin(p.yaw), -0.45, Math.cos(p.yaw)).normalize();
    const up = new V(0, 1, 0);
    const pole = new V(-Math.cos(p.yaw) * 0.4, -0.8, Math.sin(p.yaw) * 0.4);
    const startAt = new V(p.pos.x + Math.sin(p.yaw) * 0.35 - Math.cos(p.yaw) * 0.16, 0.96, p.pos.z + Math.cos(p.yaw) * 0.35 + Math.sin(p.yaw) * 0.16);
    const mouthAt = new V(p.pos.x + Math.sin(p.yaw) * 0.24, 1.38, p.pos.z + Math.cos(p.yaw) * 0.24);
    const handAt = startAt.clone();
    st.hands.R = { at: handAt, f: fwd, up, pole };
    // it turns to the person meanwhile, so the bowl moves
    for (let t = 0; t < 0.85; t += yield) {
      const k = Math.min(1, t / 0.85);
      handAt.lerpVectors(startAt, tray.bowlPos(bowl), k * k * (3 - 2 * k));
      st.grips.R = k * 0.65;
      p.look.copy(bowl);
      p.lookT = 1;
    }
    tray.takeSnack();
    for (let t = 0; t < 0.35; t += yield) {
      st.grips.R = 0.85;
      p.look.set(tray.p.x, 0.35, tray.p.z);
      p.lookT = 1;
    }
    for (let t = 0; t < 0.8; t += yield) {
      const k = Math.min(1, t / 0.8);
      handAt.lerpVectors(bowl, mouthAt, k * k * (3 - 2 * k));
      p.look.set(tray.p.x, 0.42, tray.p.z);
      p.lookT = 1;
    }
    st.wT = 0;
    for (let t = 0; t < 0.45; t += yield) {
      p.look.set(tray.p.x, 0.42, tray.p.z);
      p.lookT = 1;
    }
    if (tray.serving === a) tray.serving = null; // cut off earlier: the robot notices by itself
    // friendly little wave / nod of thanks
    if (R() < 0.65) {
      p.play('wave', { fade: 0.25, rate: 1.15, loop: true });
      yield* S.wait(1.3);
    }
  }
  /** The coffee robot has put a cup down for somebody who stands nearby: they fetch it and drink it there. */
  treat(a, c) {
    if (!a.off || a.going || a.seat || a.p.mv || ['tennis', 'arcade', 'dance', 'photo', 'walk', 'bench', 'you'].includes(a.kind)) return;
    a.gift = c; // not a.cup yet: tidy() puts that one back when the last activity ends
    this.send(a, 'treat');
  }
  *do_treat(a) {
    const S = this.sim,
      c = (a.cup = a.gift || null),
      s = c?.spot,
      R1 = S.coffee?.g.pos;
    a.gift = null;
    if (!c || c.at !== 'table') return;
    a.p.play('idle2', { fade: 0.4 });
    for (let t = 0; t < 12 && R1 && Math.hypot(R1.x - s.sx, R1.z + s.sy) < 1.3; t += yield);
    yield* S.walk(a, s.sx, -s.sy, yawOf(s.fx, s.fy));
    if (a.cup !== c || c.at !== 'table' || c.level <= 0) return;
    c.at = 'taken';
    c.g.visible = false;
    S.hold(a, 'mug');
    a.prop.material.color.copy(c.body.material.color);
    a.there = true;
    a.p.play('drink', { fade: 0.5 });
    yield* S.wait(U(18, 32));
  }
  /** Puts a cup from the coffee robot back where it stood, empty. */
  giveBack(a) {
    const c = a.cup;
    a.cup = null;
    if (c?.at !== 'taken') return;
    c.g.visible = true;
    c.at = 'table';
    this.sim.gear.fill(c, 0);
  }
  *do_window(a) {
    const s = this.sim.spot('window'),
      p = a.p;
    if (!s) return;
    a.spot = s.key;
    yield* this.sim.walk(a, s.x, s.z, s.yaw);
    p.play('phone', { fade: 0.5, at: R() * 0.5 });
    this.sim.hold(a, 'phone');
    yield* this.hang(a, U(20, 45));
  }
  /** Whether it's a moment to go out: no rain, not in the middle of the night, and enough people stay upstairs. */
  airy() {
    if (closed()) return false;
    const n = this.sim.agents.filter((a) => a.trip).length;
    return !this.sim.R.out.wet && (this.sim.R.view.material.uniforms.day.value > 0.03 || !n) && n < Math.min(3, this.off().length / 3);
  }
  /** Down with the lift for some air in front of the building: a bench, a coffee, a call, a few steps up and down. */
  *do_outside(a) {
    const S = this.sim,
      p = a.p,
      wet = () => S.R.out.wet;
    if (wet()) return void (yield* this.hang(a, 1)); // a change of plan: rain, or there's no outside any more
    if (a.instant) a.trip = true;
    else yield* S.down(a);
    a.until = this.clock + U(70, 140);
    a.says = SAYS.outside;
    let seat = R() < 0.55 && S.benches.filter((s) => !s.who);
    seat = seat && seat.length ? pick(seat) : null;
    while (this.clock < a.until && !wet()) {
      if (seat) {
        yield* S.lounge(a, seat);
        a.there = true;
        a.says = 'Sitting outside';
        let clip = 0;
        const end = this.clock + U(35, 70);
        while (this.clock < Math.min(end, a.until) && !wet())
          if ((clip -= yield) < 0) {
            const c = pick(['sofa', 'sofa2', 'sofaLook', 'sofaLook']);
            p.play(c, { fade: 0.7, at: 0 });
            clip = p.C[c].dur * U(0.85, 1);
          }
        yield* S.stand(a);
        seat = null;
        a.says = SAYS.outside;
        continue;
      }
      // a place with nobody next to it, looking at the street
      const [x, z] = pick(AIR.filter(([x, z]) => !S.agents.some((o) => o !== a && S.below(o) && Math.hypot(o.p.pos.x - x, o.p.pos.z - z) < 1.3)));
      yield* S.walk(a, x, z, U(-0.7, 0.7));
      a.there = true;
      const what = pick(['look', 'phone', 'drink', 'stretch']);
      if (what === 'phone') S.hold(a, 'phone');
      if (what === 'drink') S.hold(a, 'mug');
      p.play(what, { fade: 0.5 });
      const end = this.clock + (what === 'stretch' ? 7 : U(14, 30));
      while (this.clock < end && !wet()) yield;
      S.hold(a, null);
    }
    a.there = false;
    a.says = wet() ? 'Coming in from the rain' : 'Coming back up';
    yield* S.up(a);
  }
  /** Noxdock: down to the chef for what was ordered. */
  *do_eat(a) {
    const S = this.sim;
    a.onEat = () => (a.says = says(a));
    a.onEat();
    yield* rest(S, a, () => !a.going && (a.meal?.length > 0 || !!a.eats), 6);
    a.onEat = null;
  }
  *do_shelf(a) {
    const s = this.sim.spot('shelf'),
      p = a.p;
    if (!s) return;
    a.spot = s.key;
    yield* this.sim.walk(a, s.x, s.z, s.yaw);
    p.play('look', { fade: 0.5 });
    yield* this.hang(a, U(8, 12));
    p.play('think', { fade: 0.6 });
    yield* this.hang(a, U(8, 16));
  }
  *do_stretch(a) {
    const [x, y] = pick([
      [11.6, 5.1],
      [6.0, 4.5],
      [16.4, 6.15],
      [10.9, 7.6],
    ]);
    yield* this.sim.walk(a, x, -y, R() * 6);
    a.p.play(pick(['stretch', 'yawn']), { fade: 0.4 });
    yield* this.hang(a, 7);
  }
  *do_sofa(a, nap = false) {
    const S = this.sim,
      p = a.p;
    let s = a.seat?.soft && this.sim.sofas.includes(a.seat) ? a.seat : null;
    if (!s) {
      s = nap ? S.sofas[0] : pick(S.sofas.filter((x) => !x.who));
      if (!s || s.who) return void (yield* S.wait(0.5));
      if (a.seat) yield* S.stand(a);
      if (s.who) return;
      yield* S.lounge(a, s);
    }
    a.there = true;
    if (nap) {
      doze(p, true);
      a.until += 40;
      p.play('sofa2', { fade: 1, rate: 0.6 });
      yield* this.hang(a);
      doze(p, false);
      p.play('sofaYawn', { fade: 0.6 });
      yield* S.wait(p.C.sofaYawn.dur * 0.9);
      return;
    }
    let clip = 0;
    while (this.clock < a.until) {
      if ((clip -= yield) < 0) {
        const c = pick(['sofa', 'sofa2', 'sofaLook', 'sofa2', 'sofaYawn']);
        p.play(c, { fade: 0.7, at: 0 });
        clip = p.C[c].dur * U(0.85, 1);
      }
      const o = S.sofas.find((x) => x.who && x.who !== a && x.who.seat === x && Math.hypot(x.x - s.x, x.z - s.z) < 4.5);
      if (o) {
        // two people in the lounge talk to each other, in turns
        const me = Math.floor(this.clock / 6 + (a.i % 2)) % 2 === 0;
        p.talking = me && Math.sin(this.clock * 0.9) > -0.4;
        o.who.p.B.Head.getWorldPosition(p.look);
        p.lookT = 0.75;
      } else {
        p.talking = false;
        p.lookT = 0;
      }
    }
  }
  *do_nap(a) {
    yield* this.do_sofa(a, true);
  }
  seats() {
    const S = this.sim;
    return [8, 9, 12, 11, 10].map((i) => S.seats[i]).filter((s) => !s.who && !S.agents.some((a) => a.home === s));
  }
  *do_film(a) {
    const s = a.seat || this.seats()[0],
      p = a.p;
    if (!s) return;
    if (!a.seat) yield* this.sim.sit(a, s);
    a.there = true;
    p.look.set(2.7, 1.55, -10.9);
    p.lookT = 0.7;
    let clip = 0;
    while (this.film && this.program === 'film') {
      if ((clip -= yield) < 0) {
        p.play(pick(['sit', 'sitThink', 'sit', 'sitFace']), { fade: 0.8, at: R() * 0.3 });
        clip = U(8, 14);
      }
    }
  }
  /** Desks that belong to no session and where nobody sits. */
  desks() {
    const S = this.sim;
    return S.seats.filter((s) => s.kind === 'desk' && !s.who && !S.agents.some((a) => a.home === s));
  }
  /** Free time at a desk: a game, a video, a drawing. Everyone has a desk they like, and takes another one if it's in use. */
  *do_desk(a) {
    const S = this.sim,
      L = this.desks(),
      s = a.seat || L.find((x) => x.id === DESK[a.av]) || pick(L),
      p = a.p;
    if (!s) return void (yield* S.wait(0.5));
    if (!a.seat) yield* S.sit(a, s);
    const what = pick(Object.keys(PC).filter((k) => k !== a.lastPc)),
      o = PC[what];
    a.lastPc = what;
    a.pc = { what, t0: this.clock, n: Math.floor(R() * 1000) };
    a.says = o.says;
    a.there = true;
    a.until = this.clock + U(60, 120);
    let left = 0,
      nod = 0;
    while (this.clock < a.until) {
      const dt = yield;
      if ((left -= dt) < 0) {
        const busy = R() < o.hands;
        p.ikT = busy ? 1 : 0;
        p.typing = busy && what === 'game';
        p.mouse = busy;
        p.play(busy ? 'sit' : pick(['sitThink', 'sit', 'sitFace']), { fade: 0.6, at: busy ? 0 : R() * 0.3 });
        left = U(6, 14);
        // now and then a word with somebody off duty at the next desk
        a.pal = R() < 0.3 ? S.agents.find((x) => x !== a && x.off && x.pc && Math.hypot(x.p.pos.x - p.pos.x, x.p.pos.z - p.pos.z) < 2.4) : null;
        nod = a.pal ? U(3, 5) : 0;
        if (a.pal) {
          p.ikT = 0;
          p.typing = false;
        }
      }
      if ((nod -= dt) > 0 && a.pal?.pc) {
        a.pal.p.B.Head.getWorldPosition(p.look);
        p.lookT = 0.7;
        p.talking = true;
      } else {
        p.look.copy(s.screen);
        p.lookT = 0.55;
        p.talking = false;
      }
    }
    p.typing = false;
    p.ikT = 0;
  }
  /** A chat around the meeting table, about anything but work. One of them may stand at the display. */
  *do_meeting(a) {
    const S = this.sim,
      g = this.council,
      p = a.p;
    if (this.film || g.who.length > 5) return void (yield* S.wait(0.5));
    const subject = () => ({ t: a.d.name, says: `Discussing the flow ${a.d.name}`, o: a.d.steps || [], flow: true });
    if (!g.who.length && a.d?.steps) g.topic = subject();
    else if (!g.who.length) {
      g.topic = TOPICS[(TOPICS.indexOf(g.topic) + 1 + Math.floor(R() * (TOPICS.length - 1))) % TOPICS.length];
      g.votes = [0, 0, 0];
    }
    const host = !a.seat && !g.host && g.who.length > 1,
      s = host ? null : a.seat || this.seats()[0];
    if (!host && !s) return void (yield* S.wait(0.5));
    g.who.push(a);
    a.says = g.topic.says;
    if (host) {
      g.host = a;
      yield* S.walk(a, HOST[0], -HOST[1], yawOf(-0.35, -1));
    } else if (!a.seat) yield* S.sit(a, s);
    a.there = true;
    a.until = Math.max(a.until, this.clock + U(50, 90));
    let mode = '',
      clip = 0,
      lonely = 0,
      voted = false;
    while (this.clock < a.until && !this.film) {
      const dt = yield,
        here = g.who.filter((o) => o.there);
      clip -= dt;
      if (here.length < 2) {
        if ((lonely += dt) > 26) return;
        p.talking = false;
        p.look.set(2.7, 1.55, -10.9);
        p.lookT = 0.5;
        if (mode !== 'wait' || clip < 0) {
          mode = 'wait';
          p.play(host ? 'idle2' : pick(['sit', 'sitLook']), { fade: 0.6, at: R() * 0.3 });
          clip = 8;
        }
        continue;
      }
      lonely = 0;
      const mine = g.speaker === a;
      if (mine && a.d?.steps && g.topic.t !== a.d.name) g.topic = subject(); // whoever talks tells about their own flow
      if (mine && !voted && g.t < 1.5 && !g.topic.flow) {
        voted = true;
        g.votes[Math.floor(R() * 3)]++;
      }
      if (mode !== (mine ? 'talk' : 'listen') || clip < 0) {
        mode = mine ? 'talk' : 'listen';
        const c = host ? (mine ? ['present', 'talk', 'talk2'] : ['listen', 'idle2', 'nod']) : mine ? ['sitTalk'] : ['sit', 'sitThink', 'sitFace', 'sit'];
        p.play(pick(c), { fade: 0.6, at: R() * 0.4 });
        clip = U(6, 11);
      }
      p.talking = mine && g.pause <= 0;
      const o = mine ? here.find((x) => x !== a && x.seat) || here.find((x) => x !== a) : g.speaker;
      if (o) {
        o.p.B.Head.getWorldPosition(p.look);
        p.lookT = 0.65;
      }
    }
  }
  *do_photo(a) {
    const c = this.posing;
    if (!c) return;
    const i = c.who.indexOf(a),
      p = a.p,
      [x, y] = POSE[i] || POSE[0];
    yield* this.sim.walk(a, x, -y, yawOf((PHOTO.from[0] - x) * 0.6, PHOTO.from[2] - y));
    a.there = true;
    p.look.set(PHOTO.from[0], 1.5, -PHOTO.from[2]);
    p.lookT = 0.9;
    p.play(['wave', 'idle2', 'laugh', 'cheer2', 'cheer'][i % 5], { fade: 0.4, at: 0.15 });
    let up = false;
    while (this.posing === c) {
      yield;
      if (c.n > 1.9 && !up) {
        up = true; // on three, arms go up
        p.play(['wave', 'cheer', 'cheer2', 'cheer', 'wave'][i % 5], { fade: 0.3, at: [0.2, 0.3, 0.2, 0.55, 0.3][i % 5] });
      }
    }
    p.play('clap', { fade: 0.4 });
    yield* this.sim.wait(1.6);
  }
  *do_hello(a) {
    // answers a click: turns to you and waves, cheers or dances
    const S = this.sim,
      p = a.p,
      what = a.wish || 'wave',
      c = S.camPos,
      yaw = Math.atan2(c.x - p.pos.x, c.z - p.pos.z);
    p.look.copy(c);
    p.lookT = 0.8;
    if (Math.abs(wrap(yaw - p.yaw)) > 0.5) yield* S.face(a, yaw);
    p.look.copy(c);
    p.lookT = 0.8;
    p.play({ wave: 'wave', cheer: 'cheer', dance: pick(['dance2', 'dance3']), clap: 'clap' }[what], {
      fade: 0.3,
      rate: what === 'dance' ? 0.85 : 1,
    });
    if (what === 'cheer') this.sound.fx('clap', p.pos, 0.3);
    a.says = { wave: 'Waving at you', cheer: 'Cheering', dance: 'Dancing for you', clap: 'Clapping' }[what];
    yield* S.wait(what === 'dance' ? 11 : what === 'cheer' ? 5 : p.C.wave.dur * 0.95);
  }

  /** A chat with you, while you walk around (you.js). */
  *do_you(a) {
    const S = this.sim,
      p = a.p;
    p.play('idle2', { fade: 0.4 });
    let t = 0,
      left = 0,
      clip = 0;
    while (S.you && t < (a.there ? 26 : 20)) {
      const dt = yield;
      if (!S.you) break;
      const q = S.you.p,
        coming = S.you.coming === a,
        here = !coming && S.you.with === a && S.you.spd < 0.1 && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 1.8;
      if (here && !a.there) {
        a.there = true;
        t = 0;
        a.talks = true;
        left = U(3, 5);
      }
      if (!coming) t += dt;
      q.B.Head.getWorldPosition(p.look);
      p.lookT = 0.7;
      const yaw = Math.atan2(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
      if (Math.abs(wrap(yaw - p.yaw)) > 0.6 && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 3) yield* S.face(a, yaw);
      if (a.there && !here) break; // you walked away
      if (!here) continue;
      if ((left -= dt) < 0) {
        a.talks = !a.talks;
        left = U(3, 6);
        clip = 0;
      }
      if ((clip -= dt) < 0) {
        p.play(pick(a.talks ? ['talkFun', 'talk', 'talk2'] : ['listen', 'nod', 'listenFun', R() < 0.4 ? 'laugh' : 'listen']), { fade: 0.5, at: R() * 0.4 });
        clip = U(4, 7);
      }
      p.talking = a.talks;
    }
    a.talks = false;
  }

  /** Whoever is free and nearest comes to you with the brief (brief.js). Null: nobody can, and the brief shows without them. */
  report() {
    this.reported();
    const c = this.sim.camPos;
    if (!c || c.y > 3.3) return null; // from above there's nobody to walk up to
    const a = this.spare(c.x, c.z).filter((x) => !['tennis', 'arcade', 'nap', 'you'].includes(x.kind))[0];
    if (!a) return null;
    this.reporter = a;
    this.send(a, 'report');
    return a;
  }
  reported() {
    const a = this.reporter;
    this.reporter = null;
    // still on the way to you: no need to come over any more
    if (a?.off && a.kind === 'report' && !a.there && !a.going) this.send(a, this.choose(a, 'report'));
  }
  *do_report(a) {
    const S = this.sim,
      p = a.p,
      c = S.camPos,
      d = Math.hypot(p.pos.x - c.x, p.pos.z - c.z);
    // a few steps in front of you, on the line between you and them
    if (d > 3) {
      const k = 2.3 / d,
        [x, z] = nearest(c.x + (p.pos.x - c.x) * k, c.z + (p.pos.z - c.z) * k);
      yield* S.walk(a, x, z);
    }
    a.there = true;
    let clip = 0;
    while (this.reporter === a) {
      const dt = yield,
        q = S.camPos,
        yaw = Math.atan2(q.x - p.pos.x, q.z - p.pos.z);
      p.look.copy(q);
      p.lookT = 0.8;
      if (Math.abs(wrap(yaw - p.yaw)) > 0.6) yield* S.face(a, yaw);
      if ((clip -= dt) < 0) {
        p.play(pick(['talk', 'talk2', 'talkFun']), { fade: 0.5, at: R() * 0.3 });
        clip = U(5, 8);
      }
      p.talking = true;
    }
  }

  // ---- what you can set off
  /** Someone nearby answers with a wave, a cheer or a dance. */
  ask(a, what) {
    if (!a.off || a.going) return;
    if (a.seat || ['tennis', 'photo'].includes(a.kind)) {
      // where they are now they can only wave with their head and voice
      a.p.look.copy(this.sim.camPos);
      a.p.lookT = 0.9;
      if (a.seat && what !== 'wave') return this.send(a, 'hello', what);
      if (a.kind === 'tennis') return;
    }
    this.send(a, 'hello', what);
  }
  send(a, kind, wish) {
    a.wish = wish;
    a.next = kind;
    a.kind = kind;
    this.sim.swap(a, this.life(a));
  }
  /** People who could be asked to join in: the nearest first, nobody with a session. */
  spare(x, z, not = []) {
    return this.off()
      .filter((a) => a.off && !not.includes(a) && !['photo', 'you'].includes(a.kind) && !a.p.mv)
      .sort((a, b) => Math.hypot(a.p.pos.x - x, a.p.pos.z - z) - Math.hypot(b.p.pos.x - x, b.p.pos.z - z));
  }
  playTennis(who) {
    const t = this.tennis;
    if (this.my) return false;
    if (t.who[0]) {
      const l = t.who[0];
      t.leave(l);
      l.next = 'watch';
      l.done = true;
    }
    let o = who && who.off ? who : t.who[1];
    if (t.who[1] && t.who[1] !== o) {
      const l = t.who[1];
      t.leave(l);
      l.done = true;
    }
    if (!t.who[1]) {
      o ||= this.spare(TABLE.x, TABLE.z)[0];
      if (!o) return false;
      this.coming = null;
      o.next = 'tennisYou';
      this.send(o, 'tennisYou');
    }
    this.my = 'tennis';
    t.who[0] = null;
    t.seat('you', 0);
    this.sound.fx('hop', TABLE);
    return o;
  }
  *do_tennisYou(a) {
    a.says = 'Playing table tennis with you';
    a.kind = 'tennis';
    yield* this.tennis_(a, 1);
  }
  stopTennis() {
    if (this.my !== 'tennis') return;
    const o = this.tennis.who[1];
    this.tennis.leave('you');
    this.my = null;
    if (o) o.done = true;
  }
  playArcade() {
    if (this.my) return null;
    this.my = 'arcade';
    if (this.player) {
      const a = this.player;
      this.sim.swap(a, this.life(a));
    }
    this.game = new BeanDrop();
    return this.game;
  }
  stopArcade() {
    if (this.my !== 'arcade') return;
    this.my = null;
    this.game = new BeanDrop({ skill: 0.8 });
  }
  setParty(on, by = 'you') {
    if (on && !this.party) {
      this.party = 1;
      this.partyBy = by;
      this.partyLeft = by === 'you' ? 240 : 100;
      this.program = 'party';
      this.left = 1e9;
      this.stir(5);
      this.things.burst(3.1, 1.6, -4.7, 1);
      this.sound.fx('pop', { x: 3.1, z: -4.7 });
    } else if (!on && this.party) {
      this.party = 0;
      this.program = 'mix';
      this.left = U(120, 200);
      for (const a of this.dancers) a.until = Math.min(a.until, this.clock + U(3, 20));
    }
    this.onParty?.(!!this.party, by);
  }
  setTune(n) {
    this.wantTune = n;
  }
  /** A few people finish what they're doing, so that something new can start. */
  stir(n) {
    const L = this.off().filter((a) => ['chat', 'sofa', 'window', 'shelf', 'coffee', 'stretch', 'watch', 'nap', 'desk', 'meeting'].includes(a.kind));
    for (const a of L.sort(() => R() - 0.5).slice(0, n)) a.until = Math.min(a.until, this.clock + U(0.5, 6));
  }
  startPhoto(by = 'someone') {
    if (this.posing || this.party) return null;
    const w = this.spare(3, -4.6)
      .filter((a) => a.kind !== 'tennis' && a.kind !== 'arcade' && a.kind !== 'nap')
      .slice(0, 5);
    if (w.length < 2) return null;
    this.posing = { who: w, by, t: 0, n: 0 };
    for (const a of w) this.send(a, 'photo');
    return this.posing;
  }

  // ---- every frame
  update(dt) {
    this.clock += dt;
    if (this.working) this.lastWork = this.clock;
    this.staff(dt);
    this.plan(dt);
    this.talk(dt);
    this.tennis.update(dt, this.clock);
    this.machine(dt);
    this.lights(dt);
    if (this.posing) this.pose(dt);
    this.things.update(dt, this.clock);
    const T = this.things,
      tn = this.tune;
    const beat = tn ? Math.max(0, Math.cos(((this.clock * TUNES[tn].bpm) / 60) * 2 * Math.PI)) ** 4 : 0;
    T.playing(dt, this.clock);
    T.meter.emissiveIntensity = damp(T.meter.emissiveIntensity, window.noxdock?.radio() ? 3 : 0.1, 4, dt);
  }
  staff(dt) {
    // people come and go through the door until the number is right
    const n = this.off().length,
      want = this.target();
    if ((this.spawn -= dt) > 0) return;
    const out = cast.crew && this.off().find((a) => !cast.crew.includes(a.want || a.av));
    if (out) {
      this.dismiss(out);
      this.spawn = U(0.6, 1.6);
      return;
    }
    // now and then somebody goes home and another person comes in, so that you meet them all
    if (n && n === want && this.alone && this.program === 'mix' && !this.my && (this.shift -= dt) < 0) {
      this.shift = U(200, 380);
      const id = this.free()[0];
      if (id) this.bring(id);
    }
    if (n < want) {
      if (this.add(false)) this.spawn = U(2, 4.5);
    } else if (n > want && !(this.mode === 'quiet' && !this.working && n <= this.cap)) {
      const L = this.off().sort((a, b) => (a.kind === 'tennis') - (b.kind === 'tennis'));
      this.dismiss(L[0]);
      this.spawn = U(1, 3);
    }
  }
  plan(dt) {
    const quiet = !this.alone;
    this.sound.quiet = damp(this.sound.quiet, quiet && !this.party ? 0.35 : 1, 1, dt);
    if (this.party && (this.partyLeft -= dt) < 0) this.setParty(false, this.partyBy);
    if (quiet && this.program !== 'mix' && this.partyBy !== 'you') {
      if (this.party) this.setParty(false, 'work');
      this.program = 'mix';
      this.film = null;
      this.left = U(60, 100);
    }
    if (this.film && (this.film.t += dt) > this.film.T) this.film = null;
    if ((this.left -= dt) < 0) {
      // the evening has a shape: something shared, then a stretch of everyone doing their own thing
      if (this.program !== 'mix') this.program = 'mix';
      else if (!quiet && this.off().length >= 5) {
        this.bag = this.bag?.length
          ? this.bag
          : ['match', 'dance', 'film', 'meeting', this.calm ? 'match' : 'party', 'match', 'film', 'dance', 'meeting'].sort(() => R() - 0.5);
        if (this.bag[0] === 'party' && this.clock < 240) this.bag.push(this.bag.shift());
        this.program = this.bag.shift();
      }
      const P = this.program;
      this.left = { mix: U(110, 200), match: U(110, 170), dance: U(80, 120), film: 100, meeting: U(90, 130), party: 1e9 }[P];
      this.film = P === 'film' ? { t: 0, T: 98 } : null;
      if (P === 'party') this.setParty(true, 'office');
      if (P !== 'mix') this.stir(5);
      this.onProgram?.(P);
    }
    this.tune =
      this.wantTune !== null
        ? this.wantTune || null
        : this.off().length < 2
          ? null
          : this.party
            ? 'party'
            : this.program === 'dance'
              ? 'groove'
              : 'slow';
    this.sound.play(null); // Noxdock: music comes from a real station, see OfficeSonos.js. The tune only gives dancers their rhythm
    if (!quiet || this.calm) return;
    if ((this.event -= dt) < 0) {
      this.event = U(45, 100);
      const L = this.off().filter((a) => a.there && !a.seat && ['chat', 'window', 'watch'].includes(a.kind)),
        a = pick(L),
        b = pick(
          this.off().filter((o) => o !== a && Math.hypot(o.p.pos.x - (a?.p.pos.x ?? 0), o.p.pos.z - (a?.p.pos.z ?? 0)) > 3.5),
        ),
        k = R();
      if (k < 0.5 && a && b) {
        const h = a.p.B.R_Hand.getWorldPosition(new V()).setY(1.5),
          to = b.p.pos.clone().setY(0.03);
        to.x += U(-0.5, 0.5);
        to.z += U(-0.5, 0.5);
        this.things.throwPlane(h, to);
        a.p.play('wave', { fade: 0.2, rate: 1.4, loop: true });
      } else if (k < 0.75) this.sim.tray.pat();
      else this.startPhoto();
    }
  }
  talk(dt) {
    for (const g of [...this.groups, this.council]) {
      const here = g.who.filter((a) => a.there);
      if (here.length < 2) continue;
      g.t -= dt;
      g.pause = (g.pause ?? 0) - dt;
      g.laugh -= dt;
      if (g.t < 0 || !here.includes(g.speaker)) {
        const o = here.filter((a) => a !== g.speaker);
        g.speaker = pick(o);
        g.t = U(4, 9);
        g.pause = U(0.2, 0.7);
        if (R() < 0.35) g.laugh = U(2.5, 4.5);
      }
    }
  }
  machine(dt) {
    const g = this.game,
      T = this.things,
      mine = this.my === 'arcade';
    if (!mine && !this.player?.there) {
      // nobody plays: the machine shows itself off
      g.skill ??= 0.8;
      if (g.over || g.t > 40) g.reset();
    }
    if (!mine) {
      const o = g.update(dt);
      if (o && this.player?.there) this.sound.fx(o, ARCADE, 0.35);
    }
    if ((this.drawn = (this.drawn || 0) + dt) > 0.05 && this.seen(ARCADE.x, ARCADE.z)) {
      this.drawn = 0;
      const c = T.acv.getContext('2d');
      g.draw(c, 240, 200, !mine && !this.player?.there && Math.floor(this.clock) % 2 ? 'Click to play' : '');
      T.act.needsUpdate = true;
    }
    T.stick.rotation.z = damp(T.stick.rotation.z, -THREE.MathUtils.clamp((g.to - g.x) / 50, -1, 1) * 0.3, 14, dt);
  }
  /** Whether a place is near enough to the camera, and in front of it, to be worth drawing. */
  seen(x, z, far = 9) {
    if (shown() !== 1) return false; // all of this is in the office itself
    const c = this.cam;
    if (!c) return true;
    const dx = x - c.position.x,
      dz = z - c.position.z,
      e = c.matrixWorld.elements;
    return Math.hypot(dx, dz) < far && -(dx * e[8] + dz * e[10]) > -0.5;
  }
  lights(dt) {
    const m = UNI.uMood.value,
      T = this.things,
      on = this.party ? 1 : 0,
      was = this.mood;
    this.mood = Math.abs(on - this.mood) < 0.003 ? on : damp(this.mood, on, on ? 0.9 : 0.7, dt);
    m.x = this.mood * 0.92;
    m.y += this.calm ? 0 : dt;
    T.down = damp(T.down, on, 0.9, dt);
    T.mball.position.y = 3.32 - T.down * 0.92;
    UNI.uBall.value.y = T.mball.position.y;
    m.z = Math.max(0, T.down - 0.6) * 2.5 * 0.9;
    if (T.down > 0.02 && !this.calm) T.mb.rotation.y -= dt * 0.16;
    if (this.mood !== was || (this.mood && (this.relit = (this.relit || 0) + dt) > 0.2)) {
      this.relit = 0;
      T.light();
      for (const s of this.sim.seats) s.lit = 0;
      this.onMood?.(this.mood);
    }
  }
  pose(dt) {
    const c = this.posing;
    c.t += dt;
    const ready = c.who.filter((a) => a.kind === 'photo' && a.there);
    c.who = c.who.filter((a) => a.kind === 'photo');
    if (c.t > 25 && ready.length < 2) return void (this.posing = null);
    if ((ready.length === c.who.length || c.t > 16) && ready.length) {
      c.n += dt;
      if (c.n > 3.2) {
        this.posing = null;
        this.sound.fx('shutter', null, 0.7);
        this.onPhoto?.(c.by);
      }
    }
    this.onPose?.(this.posing, c.n);
  }
  /** Where something is going on, for a camera that follows the fun. */
  scenes() {
    const L = [],
      t = this.tennis,
      air = this.sim.agents.find((a) => a.trip && a.there && this.sim.below(a));
    if (air) L.push({ id: 'outside', w: 1.5, e: [air.p.pos.x - 3.4, -2.5, -air.p.pos.z - 4.2], t: [air.p.pos.x + 0.6, -3.05, -air.p.pos.z] });
    if (t.full && t.state !== 'over')
      L.push(
        { id: 'tennis', w: 3, e: [14.7, 1.7, 10.1], t: [12.75, 0.92, 7.6] },
        { id: 'tennis2', w: 2, e: [10.55, 1.75, 6.75], t: [13.1, 0.92, 7.75] },
      );
    if (this.player?.there) L.push({ id: 'arcade', w: 2, e: [14.6, 1.6, 8.6], t: [16.25, 1.15, 10.3] });
    if (this.dancers.filter((a) => a.there).length)
      L.push({ id: 'dance', w: this.party ? 6 : 3, e: [5.9, 1.6, 2.1], t: [3.0, 0.98, 4.75] });
    if (this.film && this.film.t > 12) L.push({ id: 'film', w: 3, e: [4.75, 1.7, 6.9], t: [2.6, 1.12, 9.6] });
    for (const [i, g] of this.groups.entries())
      if (g.who.filter((a) => a.there).length > 1) {
        const E = [
          [11.2, 1.65, 5.2],
          [8.4, 1.65, 1.0],
          [13.2, 1.6, 1.0],
          [16.6, 1.6, 2.2],
          [6.4, 1.6, 5.4],
        ][i];
        L.push({ id: 'chat' + i, w: 1.2, e: E, t: [g.x, 1.18, -g.z] });
      }
    if (this.council.who.filter((a) => a.there).length > 1) L.push({ id: 'meeting', w: 2.5, e: [4.75, 1.7, 6.9], t: [2.6, 1.05, 9.2] });
    for (const a of this.sim.agents)
      if (a.pc && a.seat) {
        // over the shoulder, from the aisle side
        const f = a.seat.f,
          k = a.p.pos.x < 11 ? 1 : -1;
        L.push({ id: 'desk' + a.i, w: 1, e: [a.p.pos.x + k * 0.95, 1.6, -a.p.pos.z - f[1] * 1.35], t: [a.p.pos.x, 1.02, -a.p.pos.z + f[1] * 0.45] });
      }
    const c = this.sim.coffee,
      p = c?.g.pos;
    if (c?.on && c.now && p.x > 5.6)
      L.push({ id: 'coffee', w: 3, e: p.z < -8.8 ? [8.6, 1.7, 7.35] : [p.x > 9 ? p.x - 2.9 : p.x + 2.9, 1.6, Math.min(9.4, Math.max(0.7, -p.z + (p.z < -5 ? -1.6 : 1.6)))], t: [p.x, 1.02, -p.z] });
    if (this.sim.gear?.using?.off) L.push({ id: 'bench', w: 2, e: [18.75, 1.72, 2.35], t: [19.85, 1.2, 4.2] });
    for (const [i, s] of this.sim.sofas.entries())
      if (s.who?.off && s.who.seat === s)
        L.push({
          id: 'sofa' + i,
          w: 1,
          e: [
            [3.4, 1.35, 1.2],
            [3.0, 1.35, 4.4],
            [14.9, 1.45, 7.9],
          ][i],
          t: [s.x, 0.8, s.y],
        });
    return L;
  }
}
