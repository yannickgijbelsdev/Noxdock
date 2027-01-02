// The focus timer: in the box at the top right, with a small sign beside the clock while it runs. It stays in this browser.
import { place } from './office.js';
const $ = (i) => document.getElementById(i);
const KEY = 'agent-office.sprint';
const DAY_KEY = 'agent-office.sprints';
/** Your own day, not the one in Greenwich. */
export const todayKey = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const readDaily = () => {
  try {
    const d = JSON.parse(localStorage.getItem(place(DAY_KEY)) || 'null');
    return d && d.day === todayKey() ? Math.max(0, +d.count || 0) : 0;
  } catch {
    return 0;
  }
};
const writeDaily = (count) => {
  try {
    localStorage.setItem(place(DAY_KEY), JSON.stringify({ day: todayKey(), count }));
  } catch {
    // ignore
  }
};

/** Formats remaining seconds as MM:SS. */
export function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export class FocusSprint {
  constructor({ say, chime, fit }) {
    this.say = say;
    this.chime = chime;
    this.fit = fit;
    this.kind = 'focus'; // 'focus' | 'deep' | 'break'
    this.total = 25 * 60;
    this.left = this.total;
    this.running = false;
    this.endAt = 0;
    this.turns = 0;
    this.sprintsToday = readDaily();
    this.load();
    this.wire();
    this.draw();
    setInterval(() => this.tick(), 500);
  }
  get active() {
    return this.running || this.left < this.total;
  }
  load() {
    try {
      const s = JSON.parse(sessionStorage.getItem(place(KEY)) || 'null');
      if (!s) return;
      this.kind = ['focus', 'deep', 'break'].includes(s.kind) ? s.kind : 'focus';
      this.total = Math.max(60, Math.min(7200, +s.total || 1500));
      this.turns = Math.max(0, +s.turns || 0);
      if (s.running && s.endAt > Date.now()) {
        this.running = true;
        this.endAt = s.endAt;
        this.left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000));
      } else if (!s.running && s.left > 0 && s.left < this.total) {
        this.left = s.left;
      } else {
        this.left = this.total;
      }
    } catch {
      // sessionStorage may be unavailable
    }
  }
  save() {
    try {
      sessionStorage.setItem(place(KEY), JSON.stringify({ kind: this.kind, total: this.total, left: this.left, running: this.running, endAt: this.endAt, turns: this.turns }));
    } catch {
      // ignore
    }
  }
  wire() {
    for (const b of document.querySelectorAll('#fpreset button')) {
      b.onclick = () => {
        const min = +b.dataset.m || 25;
        this.kind = b.dataset.k || 'focus';
        this.total = min * 60;
        this.left = this.total;
        this.running = false;
        this.endAt = 0;
        this.turns = 0;
        this.save();
        this.draw();
        this.fit?.();
      };
    }
    $('fgo')?.addEventListener('click', () => this.toggle());
    $('freset')?.addEventListener('click', () => this.reset());
  }
  toggle() {
    if (this.running) {
      this.left = Math.max(1, Math.ceil((this.endAt - Date.now()) / 1000));
      this.running = false;
      this.endAt = 0;
    } else {
      if (this.left <= 0) this.left = this.total;
      this.running = true;
      this.endAt = Date.now() + this.left * 1000;
    }
    this.save();
    this.draw();
    this.fit?.();
  }
  reset() {
    this.running = false;
    this.endAt = 0;
    this.left = this.total;
    this.turns = 0;
    this.save();
    this.draw();
    this.fit?.();
  }
  /** Opens the #mach popover and focuses the sprint button. */
  open() {
    const box = $('mach'),
      d = $('machd'),
      b = $('machb');
    if (!box || !d || !b) return;
    box.hidden = false;
    document.body.classList.add('mon');
    d.hidden = false;
    b.setAttribute('aria-expanded', 'true');
    $('fgo')?.focus({ preventScroll: true });
  }
  /** Called whenever a real agent completes a work turn. */
  turnDone() {
    if (!this.running || this.kind === 'break') return;
    this.turns++;
    this.save();
    this.draw();
  }
  tick() {
    if (!this.running) return;
    const rem = Math.ceil((this.endAt - Date.now()) / 1000);
    if (rem <= 0) {
      this.running = false;
      this.endAt = 0;
      const wasBreak = this.kind === 'break',
        n = this.turns;
      if (!wasBreak) {
        this.sprintsToday = readDaily() + 1;
        writeDaily(this.sprintsToday);
      }
      this.chime?.();
      this.say?.(
        wasBreak
          ? 'The break is over.'
          : n
            ? `Focus time is over. ${n === 1 ? 'One session has' : `${n} sessions have`} finished something meanwhile.`
            : 'Focus time is over. Take a short break.',
        6500,
      );
      // Suggest the natural next phase
      this.kind = wasBreak ? 'focus' : 'break';
      this.total = (wasBreak ? 25 : 5) * 60;
      this.left = this.total;
      this.turns = 0;
      this.save();
      this.draw();
      this.fit?.();
      return;
    }
    if (rem !== this.left) {
      this.left = rem;
      this.draw();
    }
  }
  draw() {
    const t = formatClock(this.left),
      pct = this.total ? Math.max(0, Math.min(1, 1 - this.left / this.total)) : 0,
      pill = $('machf');
    if (pill) {
      pill.hidden = !this.active;
      pill.classList.toggle('run', this.running);
      pill.classList.toggle('brk', this.kind === 'break');
      const label = this.kind === 'break' ? `Break ${t}` : t;
      if (pill.textContent !== label) pill.textContent = label;
    }
    const ft = $('ftime');
    if (ft && ft.textContent !== t) ft.textContent = t;
    const fm = $('fmeta');
    if (fm) {
      const done = this.sprintsToday ? `${this.sprintsToday} today` : '';
      const m = this.kind === 'break'
        ? done || 'Short break'
        : this.running
          ? `${this.turns} finished meanwhile`
          : done || 'Not started';
      if (fm.textContent !== m) fm.textContent = m;
    }
    const fb = $('fbar');
    if (fb) fb.style.transform = `scaleX(${pct})`;
    const go = $('fgo');
    if (go) go.textContent = this.running ? 'Pause' : this.left < this.total ? 'Resume' : 'Start';
    for (const b of document.querySelectorAll('#fpreset button')) {
      b.setAttribute('aria-pressed', b.dataset.k === this.kind);
    }
  }
}
