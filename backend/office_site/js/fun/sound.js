// Sound and music, all made here from oscillators and noise: no recordings, nothing to download.
// Silent until the person switches it on, because browsers only allow sound after a click and an office page should be quiet.
const rnd = Math.random;
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// chords as note numbers; drums as sixteen steps. Written for this office.
export const TUNES = {
  slow: {
    name: 'Slow afternoon',
    bpm: 76,
    swing: 0.16,
    chords: [
      [50, 65, 69, 72, 76],
      [55, 65, 69, 71, 74],
      [48, 64, 67, 71, 74],
      [45, 64, 67, 72, 74],
    ],
    kick: 'x.....x...x.....',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.xx',
    bass: 'x.....x.........',
    lead: [76, 0, 0, 74, 0, 72, 0, 0, 69, 0, 0, 0, 72, 0, 74, 0],
    keys: 0.5,
    dust: 1,
  },
  groove: {
    name: 'Corner table',
    bpm: 104,
    swing: 0.1,
    chords: [
      [45, 60, 64, 67, 71],
      [50, 60, 65, 69, 72],
      [43, 59, 62, 65, 69],
      [48, 59, 64, 67, 71],
    ],
    kick: 'x..x..x...x..x..',
    snare: '....x..x....x...',
    hat: 'xxxxxxxxxxxxxxxx',
    bass: 'x..x..x.x..x..x.',
    lead: [0, 0, 71, 0, 0, 72, 0, 67, 0, 0, 69, 0, 64, 0, 0, 0],
    keys: 0.42,
    dust: 0,
  },
  party: {
    name: 'After hours',
    bpm: 124,
    swing: 0,
    chords: [
      [41, 60, 65, 68, 72],
      [44, 60, 63, 68, 72],
      [39, 58, 63, 67, 70],
      [46, 61, 65, 70, 73],
    ],
    kick: 'x...x...x...x...',
    snare: '....x.......x..x',
    hat: '..x...x...x...x.',
    bass: '..x.x.x...x.x.xx',
    lead: [72, 0, 0, 75, 0, 0, 72, 0, 77, 0, 75, 0, 72, 0, 70, 0],
    keys: 0.36,
    dust: 0,
    saw: 1,
  },
};

export class Sound {
  constructor() {
    this.on = false;
    this.ambienceOn = true;
    this.volume = 0.7;
    this.quiet = 1; // lower while people work
    this.near = 1; // how close the camera is to the speakers
    this.tune = null;
    this.ear = { x: 0, z: 0 };
    this.mix = { rain: 0, keys: 0, cafe: 0 }; // user Focus soundscape levels (0..1)
    this._focusKeyT = 0;
  }
  /** Must be called from a click. */
  enable(on) {
    this.on = on;
    if (on && !this.x) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return (this.on = false);
      const x = (this.x = new C());
      this.out = x.createGain();
      this.out.gain.value = 0;
      const c = x.createDynamicsCompressor();
      this.out.connect(c).connect(x.destination);
      this.music = x.createGain();
      this.music.gain.value = 0;
      this.tone = x.createBiquadFilter();
      this.tone.type = 'lowpass';
      this.tone.frequency.value = 5000;
      this.music.connect(this.tone).connect(this.out);
      const n = (this.noise = x.createBuffer(1, x.sampleRate, x.sampleRate)),
        d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
      // a small room
      const r = x.createBuffer(2, x.sampleRate * 0.7, x.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const q = r.getChannelData(ch);
        for (let i = 0; i < q.length; i++) q[i] = (rnd() * 2 - 1) * Math.exp((-i / x.sampleRate) * 9);
      }
      this.room = x.createConvolver();
      this.room.buffer = r;
      const wet = x.createGain();
      wet.gain.value = 0.16;
      this.room.connect(wet).connect(this.out);
      // subtle continuous office room tone (quiet ventilation air)
      const airBuf = x.createBuffer(1, x.sampleRate * 3, x.sampleRate),
        ad = airBuf.getChannelData(0);
      let b0 = 0,
        b1 = 0,
        b2 = 0;
      for (let i = 0; i < ad.length; i++) {
        const w = rnd() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.95 * b2 + w * 0.048;
        ad[i] = (b0 + b1 + b2) * 0.6;
      }
      const air = x.createBufferSource();
      air.buffer = airBuf;
      air.loop = true;
      const af = x.createBiquadFilter();
      af.type = 'lowpass';
      af.frequency.value = 230;
      this.roomTone = x.createGain();
      this.roomTone.gain.value = 0;
      air.connect(af).connect(this.roomTone).connect(this.out);
      air.start();
      // espresso machine pour / steam hiss in the kitchen
      const brew = x.createBufferSource();
      brew.buffer = n;
      brew.loop = true;
      const bf = x.createBiquadFilter();
      bf.type = 'bandpass';
      bf.frequency.value = 2400;
      bf.Q.value = 0.7;
      this.brewGain = x.createGain();
      this.brewGain.gain.value = 0;
      brew.connect(bf).connect(this.brewGain).connect(this.out);
      brew.start();
      // soft muffled rain on the glass facade
      const rain = x.createBufferSource();
      rain.buffer = n;
      rain.loop = true;
      const rf = x.createBiquadFilter();
      rf.type = 'bandpass';
      rf.frequency.value = 920;
      rf.Q.value = 0.45;
      this.rainGain = x.createGain();
      this.rainGain.gain.value = 0;
      rain.connect(rf).connect(this.rainGain).connect(this.out);
      rain.start();
      // procedural Focus soundscape: warm rain on glass & cozy café murmur
      const fRain = x.createBufferSource();
      fRain.buffer = n;
      fRain.loop = true;
      const frf = x.createBiquadFilter();
      frf.type = 'bandpass';
      frf.frequency.value = 1150;
      frf.Q.value = 0.52;
      this.mixRainGain = x.createGain();
      this.mixRainGain.gain.value = 0;
      fRain.connect(frf).connect(this.mixRainGain).connect(this.out);
      fRain.start();
      const fCafe = x.createBufferSource();
      fCafe.buffer = airBuf;
      fCafe.loop = true;
      const fcf = x.createBiquadFilter();
      fcf.type = 'bandpass';
      fcf.frequency.value = 420;
      fcf.Q.value = 0.7;
      this.mixCafeGain = x.createGain();
      this.mixCafeGain.gain.value = 0;
      fCafe.connect(fcf).connect(this.mixCafeGain).connect(this.out);
      fCafe.start();
    }
    if (!this.x) return false;
    if (on) this.x.resume?.();
    else (clearTimeout(this.sleep), (this.sleep = setTimeout(() => !this.on && this.x.suspend?.(), 400)));
    this.out.gain.setTargetAtTime(on ? this.volume : 0, this.x.currentTime, 0.06);
    this.step = 0;
    this.next = this.x.currentTime + 0.1;
    return on;
  }
  setVolume(v) {
    this.volume = v;
    if (this.x && this.on) this.out.gain.setTargetAtTime(v, this.x.currentTime, 0.05);
  }
  setMix(kind, v) {
    if (!(kind in this.mix)) return;
    this.mix[kind] = Math.max(0, Math.min(1, +v || 0));
    if (!this.x || !this.on) return;
    const t = this.x.currentTime;
    if (this.mixRainGain) this.mixRainGain.gain.setTargetAtTime(this.mix.rain * 0.14, t, 0.18);
    if (this.mixCafeGain) this.mixCafeGain.gain.setTargetAtTime(this.mix.cafe * 0.24, t, 0.18);
  }
  play(name) {
    if (this.tune === name) return;
    this.tune = name;
    this.step = 0;
    if (this.x) this.next = this.x.currentTime + 0.15;
  }
  /** Called every frame: keeps a little music scheduled ahead. */
  update(ear, speaker) {
    this.ear = ear;
    if (!this.on || !this.x || this.x.state !== 'running') return;
    const t = this.x.currentTime,
      d = Math.hypot(ear.x - speaker.x, ear.z - speaker.z),
      near = 1 / (1 + (d / 6) ** 2),
      tune = this.radio ? '' : this.tune; // the record player makes room for the radio
    this.music.gain.setTargetAtTime(tune ? 0.85 * this.quiet * (0.3 + 0.7 * near) : 0, t, 0.25);
    this.tone.frequency.setTargetAtTime(1400 + 9000 * near, t, 0.25);
    if (!tune) return;
    const T = TUNES[this.tune],
      s = 60 / T.bpm / 4;
    if (this.next < t - 0.3) this.next = t + 0.05; // the page was in the background
    while (this.next < t + 0.22) {
      this.beat(T, this.step, this.next + (this.step % 2 ? s * T.swing : 0), s);
      this.next += s;
      this.step++;
    }
  }
  beat(T, n, t, s) {
    const i = n % 16,
      bar = Math.floor(n / 16),
      c = T.chords[bar % 4],
      full = bar % 8 < 7,
      m = this.music;
    if (T.kick[i] === 'x' && full) this.thump(t, 0.5, m);
    if (T.snare[i] === 'x') this.hiss(t, 0.13, 1800, 0.2, m);
    if (T.hat[i] === 'x' && bar > 0) this.hiss(t, 0.035, 8000, i % 4 ? 0.09 : 0.14, m);
    if (T.bass[i] === 'x') this.note(t, c[0], s * 1.7, 0.24, 'triangle', m, 480);
    if (i === 0 || (i === 10 && T.bpm > 80) || (T.saw && i % 4 === 2))
      for (const k of c.slice(1))
        this.note(
          t + rnd() * 0.012,
          k,
          T.saw ? s * 1.6 : i ? s * 5 : s * 9,
          0.32 * T.keys,
          T.saw ? 'sawtooth' : 'sine',
          m,
          T.saw ? 1500 : 2400,
          !T.saw,
        );
    // the tune rests for some bars and never plays the very same line twice
    if (bar % 4 > 1 && T.lead[i] && rnd() < 0.82)
      this.note(t, T.lead[(i + (bar % 3) * 5) % 16] || T.lead[i], s * 2.4, 0.15, 'triangle', m, 3200, true);
    if (T.dust && rnd() < 0.25) this.hiss(t + rnd() * s, 0.006, 3000, 0.05 * rnd(), m);
  }
  env(g, t, v, len, a = 0.006) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  }
  note(t, n, len, v, type, to, cut = 4000, bell = false) {
    const x = this.x,
      o = x.createOscillator(),
      g = x.createGain(),
      f = x.createBiquadFilter();
    o.type = type;
    o.frequency.value = hz(n);
    o.detune.value = (rnd() - 0.5) * 8;
    f.type = 'lowpass';
    f.frequency.value = cut;
    this.env(g, t, v, len, 0.01);
    o.connect(f).connect(g).connect(to);
    o.start(t);
    o.stop(t + len + 0.05);
    if (bell) {
      const b = x.createOscillator(),
        h = x.createGain();
      b.type = 'sine';
      b.frequency.value = hz(n) * 4;
      this.env(h, t, v * 0.22, Math.min(0.25, len), 0.004);
      b.connect(h).connect(to);
      b.start(t);
      b.stop(t + 0.3);
    }
  }
  thump(t, v, to, f0 = 120) {
    const o = this.x.createOscillator(),
      g = this.x.createGain();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, v, 0.24, 0.003);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + 0.3);
  }
  hiss(t, len, freq, v, to, q = 0.8) {
    const s = this.x.createBufferSource(),
      f = this.x.createBiquadFilter(),
      g = this.x.createGain();
    s.buffer = this.noise;
    f.type = freq > 5000 ? 'highpass' : 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    this.env(g, t, v, len + 0.02, 0.002);
    s.connect(f).connect(g).connect(to);
    s.start(t, rnd() * 0.8, len + 0.05);
  }
  /** Spatial real-office sounds: quiet room air, typing at desks, mouse clicks, coffee pour. */
  office(dt, ear, sim) {
    this.ear = ear;
    if (!this.on || !this.x || this.x.state !== 'running') return;
    const t = this.x.currentTime,
      amb = this.ambienceOn;
    this.roomTone?.gain.setTargetAtTime(amb ? 0.05 : 0, t, 0.4);
    const pour = amb && sim.gear?.stream?.visible;
    if (this.brewGain) {
      const d = Math.hypot(ear.x - 7.11, ear.z + 10.49),
        g = pour ? 0.085 / (1 + (d / 3.2) ** 2) : 0;
      this.brewGain.gain.setTargetAtTime(g, t, 0.18);
    }
    if (this.rainGain) {
      const winD = Math.max(0, -ear.z),
        rg = amb && this.rainLevel ? (0.042 + 0.065 / (1 + (winD / 4.2) ** 2)) * this.rainLevel : 0;
      this.rainGain.gain.setTargetAtTime(rg, t, 0.35);
    }
    if (this.mixRainGain) this.mixRainGain.gain.setTargetAtTime(this.mix.rain * 0.14, t, 0.25);
    if (this.mixCafeGain) this.mixCafeGain.gain.setTargetAtTime(this.mix.cafe * 0.24, t, 0.25);
    if (this.mix.keys > 0.02) {
      this._focusKeyT -= dt;
      if (this._focusKeyT <= 0) {
        this._focusKeyT = 0.08 + rnd() * 0.13 + (rnd() < 0.16 ? 0.18 : 0);
        const g = this.x.createGain();
        g.gain.value = this.mix.keys * 0.42;
        g.connect(this.out);
        g.connect(this.room);
        setTimeout(() => g.disconnect(), 260);
        this.hiss(t, 0.01, 2500 + rnd() * 700, 0.12, g, 1.4);
        this.thump(t, 0.065, g, 240 + rnd() * 55);
      }
    }
    if (!amb) return;
    for (const a of sim.agents) {
      const p = a.p;
      if (!p.root.visible) continue;
      if (p.typing && p.ik > 0.5 && (p.burst ?? 1) > 0.22) {
        a._keyT = (a._keyT ?? rnd() * 0.15) - dt;
        if (a._keyT <= 0) {
          a._keyT = 0.075 + rnd() * 0.105 + (rnd() < 0.12 ? 0.08 : 0);
          this.key(p.pos, a.i, false);
        }
      } else if (p.mouse && p.ik > 0.5) {
        a._mouseT = (a._mouseT ?? 1.5 + rnd() * 3) - dt;
        if (a._mouseT <= 0) {
          a._mouseT = 2.4 + rnd() * 4.5;
          this.key(p.pos, a.i, true);
        }
      }
    }
  }
  key(p, id, mouse) {
    const d = Math.hypot(this.ear.x - p.x, this.ear.z - p.z);
    if (d > 11) return;
    const t = this.x.currentTime,
      att = 1 / (1 + (d / 2.6) ** 2),
      g = this.x.createGain();
    g.gain.value = (mouse ? 0.42 : 0.65) * att;
    g.connect(this.out);
    g.connect(this.room);
    setTimeout(() => g.disconnect(), 300);
    // crisp switch click + subtle desk thock
    const pitch = ((id * 73) % 400) - 200;
    this.hiss(t, mouse ? 0.007 : 0.011, (mouse ? 4200 : 2800) + pitch + rnd() * 500, mouse ? 0.12 : 0.14, g, mouse ? 2.4 : 1.5);
    if (!mouse) this.thump(t, 0.075, g, 260 + (id % 5) * 18 + rnd() * 35);
  }
  /** A place in the room as an output: quieter when far away, with a little echo. */
  at(p, v = 1) {
    const g = this.x.createGain(),
      d = p ? Math.hypot(this.ear.x - p.x, this.ear.z - p.z) : 0;
    g.gain.value = (1.5 * v * (0.5 + 0.5 * this.quiet)) / (1 + (d / 3.5) ** 2);
    g.connect(this.out);
    g.connect(this.room);
    setTimeout(() => g.disconnect(), 3000);
    return g;
  }
  fx(name, p, k = 1) {
    if (!this.on || !this.x || this.x.state !== 'running') return;
    const t = this.x.currentTime,
      o = this.at(p, k);
    const N = (n, dt, len, v, type = 'square', cut = 2600) => this.note(t + dt, n, len, v, type, o, cut);
    if (name === 'bat') (this.note(t, 88 + rnd() * 2, 0.05, 0.5, 'triangle', o), this.hiss(t, 0.02, 2600, 0.5, o));
    else if (name === 'table') (this.note(t, 80 + rnd() * 2, 0.045, 0.45, 'sine', o), this.hiss(t, 0.012, 1700, 0.35, o));
    else if (name === 'floor') this.note(t, 74, 0.05, 0.25, 'sine', o);
    else if (name === 'net') this.hiss(t, 0.09, 900, 0.3, o);
    else if (name === 'good') (N(79, 0, 0.09, 0.1), N(84, 0.07, 0.14, 0.1));
    else if (name === 'bad') N(52, 0, 0.2, 0.14, 'sawtooth', 900);
    else if (name === 'over') (N(67, 0, 0.16, 0.1), N(63, 0.15, 0.16, 0.1), N(58, 0.3, 0.4, 0.1));
    else if (name === 'win') [67, 71, 74, 79].forEach((n, i) => N(n, i * 0.09, 0.22, 0.1, 'triangle', 4000));
    else if (name === 'robot') [84, 91, 88].forEach((n, i) => N(n + Math.round(rnd() * 3), i * 0.09, 0.1, 0.09, 'sine', 5000));
    else if (name === 'pop') (this.hiss(t, 0.05, 1200, 0.9, o), this.thump(t, 0.5, o, 260));
    else if (name === 'shutter') (this.hiss(t, 0.02, 4000, 0.6, o), this.hiss(t + 0.07, 0.025, 2600, 0.5, o));
    else if (name === 'clap')
      for (let i = 0; i < 26 * k; i++) this.hiss(t + rnd() * 1.6, 0.018, 1100 + rnd() * 900, 0.22 * rnd() + 0.05, o, 1.6);
    else if (name === 'hop') (N(72, 0, 0.06, 0.12, 'triangle'), N(79, 0.05, 0.1, 0.12, 'triangle'));
    else if (name === 'lift') (this.note(t, 76, 0.45, 0.12, 'sine', o, 4000, true), this.note(t + 0.18, 72, 0.65, 0.11, 'sine', o, 4000, true));
    else if (name === 'need') (this.note(t, 74, 0.28, 0.085, 'sine', o, 3200, true), this.note(t + 0.14, 79, 0.42, 0.095, 'sine', o, 3600, true));
    else if (name === 'done') [72, 76, 79].forEach((n, i) => this.note(t + i * 0.095, n, 0.38, 0.075, 'sine', o, 3800, true));
    else if (name === 'step') {
      // soft realistic footstep: k < 0.6 = muffled carpet, >= 0.6 = oak plank tap
      this.thump(t, 0.14 * k, o, k < 0.6 ? 88 : 135);
      this.hiss(t, 0.022, k < 0.6 ? 680 : 1650, 0.08 * k, o, 1.2);
    }
  }
}
