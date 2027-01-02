// What you see while the office loads: the empty office, where the lights come on and the morning arrives. The page is too busy
// then to draw, so everything that moves is a CSS animation of opacity or transform: those go on by themselves. How long they
// take comes from the last start in this browser. Nothing here holds the office back: once it's ready, the picture gives way.
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.opening';
let began = performance.now();
const TIPS = [
  ['Someone waves? That one needs your approval.'],
  ['Click a person to see what they are working on.'],
  ['Choose Walk to stroll through the office yourself.'],
  ['People with a light name tag are off duty. They aren’t agents.'],
  ['Click someone at work and choose Bring coffee. The robot takes it over.'],
  ['Drag to look around, scroll to come closer.'],
];
const STEPS = ['Unlocking the door', 'Switching on the lights', 'Setting up the desks', 'Raising the blinds'];
/** Lets the browser show what has changed before the next long piece of work. */
const breath = () =>
  new Promise((ok) => {
    const x = setTimeout(ok, 60); // a hidden page draws no frames
    requestAnimationFrame(() => setTimeout(() => (clearTimeout(x), ok()), 0));
  });
/** One line about the sessions, from the real feed. Numbers only. */
export function atWork(agents) {
  const need = agents.filter((a) => a.state === 'need').length,
    busy = agents.filter((a) => a.state === 'work' || a.state === 'think').length,
    n = (k, one, many) => (k === 1 ? `1 agent ${one}` : `${k} agents ${many}`);
  return { need, text: [need && n(need, 'needs you', 'need you'), busy && (need ? `${busy} at work` : n(busy, 'is at work', 'are at work'))].filter(Boolean).join(', ') };
}
export class Opening {
  constructor() {
    this.at = -1;
    this.live = false;
    this.tip = Math.floor(Math.random() * TIPS.length);
    this.timer = setInterval(() => this.next(), 7000);
    this.first = setTimeout(() => this.next(), 1500);
    this.late = setTimeout(() => ($('msg').textContent = 'This takes longer than usual. It’s still working.'), 40e3);
  }
  /** On a website: says how much there is to load, and waits for a click. Many only have a quick look. */
  async ask() {
    $('loadnow').textContent = 'A sample office. Everyone in it is invented.';
    $('loadsize').textContent = 'About 17 MB to load, once.';
    $('loadsize').hidden = false;
    // a phone that runs out of memory closes the page without a word, and often opens it again
    const mark = 'agent-office.loading';
    let cut = false;
    try {
      cut = !!sessionStorage.getItem(mark);
      sessionStorage.removeItem(mark);
    } catch {
      // private windows may refuse storage
    }
    if (cut) $('loadsize').textContent = 'Loading stopped last time. Close other tabs and apps and try again, or open this page on a computer.';
    this.loading = (on) => {
      try {
        on ? sessionStorage.setItem(mark, '1') : sessionStorage.removeItem(mark);
      } catch {
        // as above
      }
    };
    addEventListener('pagehide', () => this.loading(false)); // left on purpose
    clearTimeout(this.late);
    document.body.classList.add('asking');
    $('loadgo').textContent = 'Load the office';
    $('loadgo').hidden = false;
    await new Promise((ok) => ($('loadgo').onclick = ok));
    $('loadgo').hidden = true;
    document.body.classList.remove('asking');
    this.loading(true);
    began = performance.now();
    this.late = setTimeout(() => ($('msg').textContent = 'This takes longer than usual. It’s still working.'), 40e3);
  }
  next() {
    let t;
    do t = TIPS[this.tip++ % TIPS.length];
    while (t[1] === 'live' && !this.live);
    const e = $('tip').cloneNode();
    e.textContent = t[0];
    $('tip').replaceWith(e); // a new one starts its animation again
  }
  /** What the feed says, or null for the demo. */
  known(agents) {
    this.live = !!agents;
    const w = agents ? atWork(agents) : { text: 'A sample office. Everyone in it is invented.' };
    $('loadnow').textContent = w.text;
    $('loadnow').classList.toggle('need', !!w.need);
  }
  /** Steps only go forward. */
  step(i) {
    if (i <= this.at) return breath();
    this.at = i;
    $('msg').textContent = STEPS[i];
    return breath();
  }
  async done() {
    setTimeout(() => this.loading?.(false), 8000); // the first seconds need the most memory
    clearInterval(this.timer);
    clearTimeout(this.first);
    clearTimeout(this.late);
    try {
      // half of the last time and half of this one, so that one slow start doesn't count for long
      const last = Number(localStorage.getItem(KEY)) || 0,
        now = performance.now() - began;
      localStorage.setItem(KEY, Math.round(last ? (last + now) / 2 : now));
    } catch {
      // then it takes the usual time
    }
    const b = $('bar');
    b.style.transform = getComputedStyle(b).transform;
    b.style.animation = 'none';
    b.getBoundingClientRect();
    b.style.transform = 'none';
  }
}
