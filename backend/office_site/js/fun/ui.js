import { weatherLine } from '../weather.js';
// The off-duty part of the page: the Off duty card with its settings, your own games, the photo, and a camera that follows the fun.
import { TUNES } from './sound.js';
import { Radio } from './radio.js';
import { TABLE } from './things.js';
import { PHOTO } from './fun.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.offduty',
  R = Math.random;
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    return {}; // private windows may refuse storage; the page then simply starts with the usual choices
  }
};
export class FunUI {
  /** page: what main.js lends: { look, cut, snap, select, calm, coarse, day(), setDay(v), closePanel() } */
  constructor(page, sound) {
    this.page = page;
    this.sound = sound;
    this.set = { mode: 'always', volume: 0.7, tune: 'auto', best: 0, coffee: true, mix: { rain: 0, keys: 0, cafe: 0 }, ...load() };
    this.set.coffee = this.set.coffee !== false;
    this.set.mix = { rain: 0, keys: 0, cafe: 0, ...(this.set.mix || {}) };
    for (const k of ['rain', 'keys', 'cafe']) sound.setMix(k, this.set.mix[k]);
    if (!['always', 'quiet', 'off'].includes(this.set.mode)) this.set.mode = 'always';
    if (this.set.tune !== 'auto' && this.set.tune !== '' && !TUNES[this.set.tune]) this.set.tune = 'auto';
    this.follow = false;
    this.sceneT = 0;
    this.keys = {};
    this.radio = new Radio({
      key: page.key,
      set: this.set,
      save: () => this.save(),
      start: () => {
        this.quietBefore = !sound.on;
        sound.radio = true;
        this.setSound(true);
        this.radio.volume(this.set.volume);
      },
      stopped: () => {
        const back = sound.radio && this.quietBefore;
        sound.radio = false;
        if (back) this.setSound(false); // as it was before
      },
    });
    this.wire();
    this.show();
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.set));
    } catch {
      /* see load() */
    }
  }
  /** Connects a room. fun: null while the demo shows a working day. */
  attach(fun, sim) {
    this.stop();
    this.thing(null);
    this.fun = fun;
    this.sim = sim;
    document.body.classList.toggle('hasfun', !!fun);
    if (!fun) return;
    fun.calm = fun.tennis.calm = this.page.calm;
    fun.mode = this.set.mode;
    fun.setTune(this.set.tune === 'auto' ? null : this.set.tune);
    fun.onParty = (on, by) => this.party(on, by);
    fun.onMine = (won, score) => this.result(won, score);
    fun.onScore = () => this.hud();
    fun.onPose = (c, n) => this.count(c, n);
    fun.onPhoto = (by) => this.picture(by);
    this.show();
  }
  wire() {
    $('funb').onclick = () => this.open($('fun').hidden);
    $('funx').onclick = () => {
      this.open(false);
      $('funb').focus();
    };
    for (const b of document.querySelectorAll('#funmode input'))
      b.onchange = () => {
        this.set.mode = b.value;
        this.save();
        if (this.fun) this.fun.mode = b.value;
        this.show();
      };
    $('cofon').onchange = (e) => this.setCoffee(e.target.checked);
    $('jtennis').onclick = () => this.tennis();
    $('jarcade').onclick = () => this.arcade();
    $('jparty').onclick = () => this.fun?.setParty(!this.fun.party);
    $('jphoto').onclick = () => this.photo();
    $('jrobot').onclick = () => this.robot();
    $('jfollow').onclick = () => this.setFollow(!this.follow);
    $('tune').onchange = (e) => {
      this.set.tune = e.target.value;
      this.save();
      this.fun?.setTune(this.set.tune === 'auto' ? null : this.set.tune);
    };
    $('snd').onclick = () => this.setSound(!this.sound.on);
    $('sndq').onclick = () => this.setSound(!this.sound.on);
    $('vol').oninput = (e) => {
      this.set.volume = +e.target.value / 100;
      this.sound.setVolume(this.set.volume);
      this.radio.volume(this.set.volume);
      this.save();
    };
    const applyMix = (k, val) => {
      this.set.mix[k] = val;
      if (val > 0 && !this.sound.on) this.setSound(true);
      this.sound.setMix(k, val);
      this.save();
      this.show();
    };
    for (const [id, k] of [['mixrain', 'rain'], ['mixkeys', 'keys'], ['mixcafe', 'cafe']]) {
      $(id)?.addEventListener('input', (e) => applyMix(k, +e.target.value / 100));
    }
    for (const b of document.querySelectorAll('#mixpre button')) {
      b.onclick = () => {
        const p = {
          off: { rain: 0, keys: 0, cafe: 0 },
          rain: { rain: 0.65, keys: 0.25, cafe: 0 },
          cafe: { rain: 0.2, keys: 0.2, cafe: 0.6 },
        }[b.dataset.p];
        if (!p) return;
        this.set.mix = { ...p };
        if (Object.values(p).some((v) => v > 0) && !this.sound.on) this.setSound(true);
        for (const [k, v] of Object.entries(p)) this.sound.setMix(k, v);
        this.save();
        this.show();
      };
    }
    $('hudx').onclick = () => this.stop();
    const d = $('arcd'),
      c = $('arcc');
    d.addEventListener('close', () => this.fun?.stopArcade());
    $('arcx').onclick = () => d.close();
    $('arcgo').onclick = () => {
      this.fun?.game.reset();
      $('arcgo').hidden = true;
      c.focus();
    };
    const steer = (e) => {
      const r = c.getBoundingClientRect(),
        g = this.fun?.game;
      if (g) g.to = Math.min(224, Math.max(16, ((e.clientX - r.left) / r.width) * 240));
    };
    c.addEventListener('pointermove', steer);
    c.addEventListener('pointerdown', steer);
    d.addEventListener('keydown', (e) => this.key(e, 1));
    d.addEventListener('keyup', (e) => this.key(e, 0));
    for (const [id, k] of [
      ['arcl', -1],
      ['arcr', 1],
    ]) {
      const b = $(id);
      b.onpointerdown = (e) => {
        b.setPointerCapture(e.pointerId);
        this.hold = k;
      };
      b.onpointerup = b.onpointercancel = () => (this.hold = 0);
    }
    $('photox').onclick = () => $('photo').close();
    if (self !== top) [$('photos').hidden, $('photon').hidden] = [true, false]; // a page shown inside another may not save files
    $('thingx').onclick = () => this.thing(null);
    addEventListener('pointermove', (e) => {
      if (this.fun?.my === 'tennis') this.aim(e);
    });
    addEventListener('pointerdown', (e) => {
      if (this.fun?.my === 'tennis' && !e.target.closest?.('button,dialog')) this.aim(e);
    });
    addEventListener('keydown', (e) => {
      if (this.fun?.my !== 'tennis') return;
      if (e.key === 'Escape') this.stop();
      else this.key(e, 1);
    });
    addEventListener('keyup', (e) => this.key(e, 0));
    addEventListener('blur', () => (this.keys = {}));
  }
  key(e, on) {
    const k = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r' }[e.key];
    if (!k) return;
    this.keys[k] = on;
    if (on) e.preventDefault();
  }
  get dir() {
    return (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0) || this.hold || 0;
  }
  aim(e) {
    // across the middle of the window from one edge of the table to the other
    this.ax = Math.max(-1, Math.min(1, ((e.clientX / innerWidth) * 2 - 1) * (innerWidth < 700 ? 1.35 : 2.1)));
  }
  open(on) {
    $('fun').hidden = !on;
    $('funb').setAttribute('aria-expanded', !!on);
    document.body.classList.toggle('funopen', !!on);
    if (on) {
      this.page.select(null);
      this.thing(null);
      document.body.classList.remove('roster');
      this.show();
      $('funx').focus({ preventScroll: true });
    }
  }
  setSound(on) {
    if (!on && this.radio.on) this.radio.stop();
    this.sound.volume = this.set.volume;
    this.sound.enable(on);
    this.show();
  }
  /** Turns the coffee service on or off. The robot finishes what it is carrying. */
  setCoffee(on) {
    this.set.coffee = on;
    this.save();
    this.sim?.coffee?.setOn(on);
    this.show();
  }
  setFollow(on) {
    this.follow = on;
    this.sceneT = 0;
    this.show();
  }
  /** Brings the card in line with what is going on. */
  show() {
    const f = this.fun,
      n = f ? f.off().length : 0,
      m = this.set.mode,
      w = f?.sim.agents.filter((a) => !a.off).length || 0,
      txt = (i, t) => {
        const e = $(i);
        if (e.textContent !== t) e.textContent = t;
      };
    for (const b of document.querySelectorAll('#funmode input')) b.checked = b.value === m;
    txt(
      'funnow',
      !f
        ? 'The demo is showing a working day. Switch it to Off duty to join in.'
        : m === 'off'
          ? 'The office stays empty when nothing is running.'
          : n
            ? `${n} ${n > 1 ? 'people are' : 'person is'} relaxing${w ? `, ${w} ${w > 1 ? 'have' : 'has'} a session` : '. No session is running'}.`
            : 'Nobody is off duty right now.',
    );
    txt('jparty', f?.party ? 'End the party' : 'Throw a party');
    $('jfollow').setAttribute('aria-pressed', this.follow);
    for (const i of ['jtennis', 'jphoto']) $(i).disabled = !f || n < (i === 'jphoto' ? 2 : 1);
    $('cofon').checked = this.set.coffee;
    for (const i of ['jarcade', 'jparty', 'jfollow']) $(i).disabled = !f;
    $('tune').value = this.set.tune;
    txt('snd', this.sound.on ? 'Sound is on' : 'Turn sound on');
    $('snd').setAttribute('aria-pressed', this.sound.on);
    $('sndq').setAttribute('aria-pressed', this.sound.on);
    $('sndq').setAttribute('aria-label', this.sound.on ? 'Turn sound off' : 'Turn sound on');
    $('sndq').title = this.sound.on ? 'Turn sound off' : 'Turn sound on';
    $('vol').value = Math.round(this.set.volume * 100);
    $('vol').disabled = !this.sound.on;
    for (const [id, k] of [['mixrain', 'rain'], ['mixkeys', 'keys'], ['mixcafe', 'cafe']]) {
      const s = $(id);
      if (s) s.value = Math.round((this.set.mix[k] || 0) * 100);
      const out = $(`${id}v`);
      if (out) out.textContent = `${Math.round((this.set.mix[k] || 0) * 100)}%`;
    }
  }
  say(t, ms = 4200) {
    const e = $('toast');
    e.textContent = t;
    clearTimeout(this.sayT);
    if (e.showPopover) {
      // on top of whatever window is open
      if (e.matches(':popover-open')) e.hidePopover();
      e.showPopover();
    }
    e.classList.add('on');
    this.sayT = setTimeout(() => {
      e.classList.remove('on');
      this.sayT = setTimeout(() => e.hidePopover?.(), 300);
    }, ms);
  }
  // ---- things in the room
  label(id) {
    return { tennis: 'Table tennis', arcade: 'Bean Drop', music: 'Sonos speakers', robot: 'Tray robot', coffee: 'Coffee robot', fleet: 'Weather', bench: 'Electronics bench', hood: 'Fume hood', probe: 'Test table' }[id];
  }
  thing(id, x, y) {
    const e = $('thing');
    e.hidden = !id;
    this.shown = id;
    if (!id || !this.sim) return void (e.hidden = true);
    if (id === 'robot') {
      const t = this.sim.tray;
      t.pat();
      const acts = [
        ['Pat', () => t.pat()],
        ['Follow', () => this.page.followTray?.()],
        ['Get new snacks', () => {
          t.restock();
          this.say('It gets new snacks from the kitchen.', 2600);
          this.thing(null);
        }],
      ];
      return this.card('Tray robot', this.robotLine('robot'), acts, x, y);
    }
    const f = this.fun,
      t = f?.tennis,
      top = f?.best[0],
      line = this.robotLine(id) || {
        tennis: t?.full ? `${t.names[0]} ${t.score[0]} : ${t.score[1]} ${t.names[1]}` : 'Nobody is playing.',
        arcade: top ? `Best today: ${top.n}, ${top.s} points.` : 'Catch the beans, let the bugs fall.',
        music: window.noxdock?.radio() ? `${window.noxdock.radio()} is playing${window.noxdock.station().here ? ', only for you' : ' on the speakers'}.` : 'Nothing is playing.',
      }[id],
      acts = {
        coffee: [
          ['Order something', () => this.onOrder?.()],
          ['Follow', () => this.page.followRobot()],
          [this.set.coffee ? 'Stop service' : 'Start service', () => this.setCoffee(!this.set.coffee)],
        ],
        fleet: [
          ['Look closer', () => this.page.view('fleet')],
          [window.noxdock?.town().name ? 'Change location' : 'Choose your location', () => window.noxdock?.place()],
        ],
        bench: [['Look closer', () => this.page.view('bench')]],
        hood: [['Look closer', () => this.page.view('hood')]],
        probe: [['Look closer', () => this.page.view('probe')]],
        tennis: [
          ['Play', () => this.tennis()],
          ['Watch', () => this.goto('tennis')],
        ],
        arcade: [
          ['Play', () => this.arcade()],
          ['Watch', () => this.goto('arcade')],
        ],
        music: [
          ['Choose a station', () => window.noxdock?.sonos()],
          ...(window.noxdock?.radio() && window.noxdock.station().here ? [['Stop', () => window.noxdock.silence()]] : []),
        ],
      }[id];
    this.card(this.label(id), line, (this.page.you()?.on && this.page.you().acts(id)) || acts, x, y);
  }
  /** A small card with a name, a line and some buttons where you clicked. */
  card(name, line, acts, x = innerWidth / 2, y = innerHeight / 2) {
    const e = $('thing');
    e.hidden = false;
    $('thingt').textContent = name;
    $('thingl').textContent = line;
    $('thingl').hidden = !line;
    $('thingb').hidden = !acts.length;
    $('thingb').replaceChildren(
      ...acts.map(([n, fn]) => {
        const b = el('button', '', n);
        b.type = 'button';
        b.onclick = () => {
          this.thing(null);
          fn();
        };
        return b;
      }),
    );
    e.style.left = Math.max(12, Math.min(innerWidth - 248, x - 118)) + 'px';
    e.style.top = Math.max(12, Math.min(innerHeight - 220, y + 14)) + 'px';
  }
  /** What the card of the coffee robot, the fleet screen or the bench says. */
  robotLine(id) {
    if (id === 'robot') {
      const t = this.sim.tray;
      return [`${t.job}.`, `${t.snacks} of 9 snacks left.`, t.fault && `Note: ${t.fault.toLowerCase()}.`, `Battery ${Math.round(t.battery * 100)}%.`, 'Simulated, not a real robot.'].filter(Boolean).join(' ');
    }
    const c = this.sim.coffee;
    if (id === 'coffee') {
      if (!c) return 'The coffee robot is on its way.';
      const n = c.queue.length;
      return [`${c.job}.`, c.fault && `Fault: ${c.fault.toLowerCase()}.`, `Battery ${Math.round(c.battery * 100)}%.`, n ? `${n} more ${n > 1 ? 'orders' : 'order'} waiting.` : '', 'Simulated, not a real robot.']
        .filter(Boolean)
        .join(' ');
    }
    if (id === 'fleet') return weatherLine();
    if (id === 'bench') return this.sim.gear.using ? `${this.sim.gear.using.name} is soldering.` : 'Oscilloscope, signal generator, power supply, spectrum analyser, microscope, soldering and hot air. Nobody is using it.';
    if (id === 'hood') return 'For cleaning boards and other work with fumes. Its pipe leads the air outside.';
    if (id === 'probe') return 'Logic analyser, signal generator and a robot joint under test.';
    return '';
  }
  next() {
    const L = Object.keys(TUNES),
      n = L[(L.indexOf(this.fun.tune) + 1) % L.length];
    this.set.tune = n;
    this.save();
    this.fun.setTune(n);
    this.say(
      this.sound.on ? `Now playing: ${TUNES[n].name}` : `${TUNES[n].name} is on the record player. Turn the sound on to hear it.`,
    );
    this.show();
  }
  goto(id) {
    const E = {
      tennis: [
        [14.7, 1.7, 10.1],
        [12.75, 0.92, 7.6],
      ],
      arcade: [
        [14.6, 1.6, 8.6],
        [16.25, 1.15, 10.3],
      ],
      party: [
        [6.1, 1.6, 2.0],
        [3.0, 1.05, 4.75],
      ],
    }[id];
    this.setFollow(false);
    this.page.look(...E, 1.8);
  }
  robot() {
    // it comes to where you are looking
    const p = this.page.spot();
    this.sim?.tray.call(p.x, p.z);
    this.say('The tray robot is on its way.', 2200);
  }
  // ---- table tennis against somebody
  tennis(who) {
    const f = this.fun;
    if (!f || f.my) return;
    if (f.mode === 'off' && !f.off().length) return this.say('Nobody is off duty to play with.');
    const o = f.playTennis(who);
    if (!o) return this.say('Everyone has a session right now, so nobody can play.');
    this.open(false);
    this.page.select(null);
    this.setFollow(false);
    this.ax = 0;
    this.rival = o.person;
    $('hud').hidden = false;
    document.body.classList.add('playing');
    this.hud();
    $('hudx').focus({ preventScroll: true });
  }
  hud() {
    const f = this.fun,
      t = f?.tennis;
    if (f?.my !== 'tennis') return;
    $('huds').textContent = t.full ? `You ${t.score[0]} : ${t.score[1]} ${t.names[1]}` : `${this.rival} is coming to the table`;
    $('hudh').textContent = t.full
      ? this.page.coarse
        ? 'Slide your finger to move the bat. First to 7.'
        : 'Move the mouse or use the arrow keys. First to 7.'
      : 'Get ready.';
  }
  result(won, score) {
    $('hud').hidden = true;
    document.body.classList.remove('playing');
    this.page.release();
    this.say(
      won
        ? `You won ${score[0]} : ${score[1]} against ${this.rival}.`
        : `${this.rival} won ${score[1]} : ${score[0]}. Another go?`,
      6000,
    );
    this.sound.fx(won ? 'win' : 'over');
    this.goto('tennis');
    $('funb').focus({ preventScroll: true });
  }
  stop() {
    if (!this.fun) return;
    if (this.fun.my === 'tennis') {
      this.fun.stopTennis();
      this.page.release();
      this.goto('tennis');
    }
    if ($('arcd').open) $('arcd').close();
    $('hud').hidden = true;
    document.body.classList.remove('playing');
  }
  // ---- Bean Drop on your own screen
  arcade() {
    const f = this.fun;
    if (!f || f.my) return;
    this.open(false);
    this.setFollow(false);
    this.page.look([14.9, 1.6, 8.9], [16.2, 1.2, 10.4], 2);
    f.playArcade();
    $('arcgo').hidden = true;
    this.scores();
    $('arcd').showModal();
    $('arcc').focus();
  }
  scores() {
    const L = [...(this.fun?.best || [])];
    if (this.set.best) L.push({ n: 'You', s: this.set.best });
    $('arcs').parentNode.hidden = !L.length;
    $('arcs').replaceChildren(
      ...L.sort((a, b) => b.s - a.s)
        .slice(0, 5)
        .map((x) => {
          const li = el('li');
          li.append(el('span', '', x.n), el('b', '', String(x.s)));
          return li;
        }),
    );
  }
  play(dt) {
    const g = this.fun.game,
      c = $('arcc');
    g.dir = this.dir;
    const was = g.over,
      o = g.update(dt);
    if (o) this.sound.fx(o);
    if (g.over && !was) {
      if (g.score > this.set.best) {
        this.set.best = g.score;
        this.save();
      }
      this.scores();
      $('arcgo').hidden = false;
      $('arcgo').focus();
    }
    const k = Math.min(3, Math.max(1.5, (c.clientWidth * (devicePixelRatio || 1)) / 240)),
      w = Math.round(240 * k);
    if (c.width !== w) {
      c.width = w;
      c.height = Math.round(200 * k);
    }
    g.draw(c.getContext('2d'), c.width, c.height);
  }
  // ---- party and photo
  party(on, by) {
    if (this.fun.calm) {
      // no moving colours for someone who asked for less motion; the light just goes down
    }
    if (on) {
      this.day = this.page.day();
      this.dim = 1;
      if (by === 'you') {
        this.open(false);
        if (!this.follow) this.goto('party');
        this.say(this.sound.on ? 'Party time.' : 'Party time. Turn the sound on to hear the music.');
      }
    } else if (this.day !== undefined) this.dim = -1;
    this.show();
  }
  photo() {
    const c = this.fun?.startPhoto('you');
    if (!c) return this.say('Not enough people are free for a photo just now.');
    this.open(false);
    this.setFollow(false);
    this.page.look([...PHOTO.from], [...PHOTO.to], 1.6);
    this.say('Everyone gather round.', 5000);
  }
  count(c, n) {
    if (c?.by !== 'you') return;
    const k = n > 0 ? Math.max(1, Math.ceil(3 - n)) : 0;
    if (k && k !== this.k) this.say(String(k), 1100);
    this.k = k;
  }
  picture(by) {
    const shot = this.page.snap(PHOTO.from, PHOTO.to);
    if (!shot) return;
    this.fun.album = shot;
    if (by !== 'you') return;
    $('flash').classList.add('on');
    setTimeout(() => $('flash').classList.remove('on'), 60);
    setTimeout(() => {
      const u = shot.toDataURL('image/jpeg', 0.92);
      $('photoi').src = u;
      $('photos').href = u;
      $('photo').showModal();
    }, 500);
  }
  // ---- every frame
  update(dt) {
    const f = this.fun;
    if (!$('thing').hidden && (this.lineT = (this.lineT || 0) - dt) < 0) {
      this.lineT = 0.4;
      const l = this.robotLine(this.shown);
      if (l && $('thingl').textContent !== l) $('thingl').textContent = l;
    }
    if (!f) return;
    if (f.my === 'arcade') this.play(dt);
    if (f.my === 'tennis') {
      if (this.dir) this.ax = Math.max(-1, Math.min(1, this.ax + this.dir * dt * 2.6));
      f.tennis.aim(this.ax);
      this.page.hold([15.22, 1.66, TABLE.z], [12.4, 0.7, TABLE.z], f.tennis.batZ - TABLE.z);
    }
    if (this.dim) {
      // the room gets darker in a few steps, because each one also redraws the reflections
      this.dimT = (this.dimT || 0) + dt;
      if (this.dimT > 0.28) {
        this.dimT = 0;
        const to = this.dim > 0 ? Math.min(this.day, 0.06) : this.day,
          v = this.page.day(),
          n = v + Math.sign(to - v) * Math.min(Math.abs(to - v), 0.16);
        this.page.setDay(n);
        if (Math.abs(n - to) < 0.001) {
          if (this.dim < 0) this.day = undefined;
          this.dim = 0;
        }
      }
    }
    if ((this.t = (this.t || 0) + dt) > 0.5) {
      this.t = 0;
      if (!$('fun').hidden) this.show();
    }
    if (this.follow && !f.my && (this.sceneT -= dt) < 0) this.direct();
  }
  direct() {
    // cuts from one thing to the next like a small film, staying longer where more happens
    const L = this.fun.scenes().filter((s) => s.id !== this.scene);
    if (!L.length) return void (this.sceneT = 3);
    let r = R() * L.reduce((n, s) => n + s.w, 0),
      s = L[0];
    for (const x of L)
      if ((r -= x.w) < 0) {
        s = x;
        break;
      }
    this.scene = s.id;
    this.sceneT = 11 + R() * 7;
    this.page.cut(s.e, s.t);
  }
}
