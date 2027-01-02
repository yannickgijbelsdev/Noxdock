// The brief: what happened since you last looked. Somebody who's off duty walks up as the office manager while it's open. The card
// is there at once and doesn't wait for them, and every number comes from the server's counts (server/brief.mjs).
import { call } from './office.js';
import { time } from './work.js';
import { usd, costs } from './costs.js';
import { face, nameOf } from './cast.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.seen',
  H = 3600e3;
const today = (d = new Date()) => d.toDateString(),
  many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`,
  names = (l) => (l.length < 3 ? l.join(' and ') : `${l.slice(0, 2).join(', ')} and ${l.length - 2} more`);
/** The brief in plain sentences, most important first. */
export function lines(b) {
  const out = [];
  if (b.waiting.length) out.push({ need: true, text: `${names(b.waiting)} ${b.waiting.length > 1 ? 'are' : 'is'} waiting for you.` });
  if (b.stuck?.length) out.push({ need: true, text: `${names(b.stuck)} may be stuck.` });
  if (b.tasks?.done || b.tasks?.failed) out.push({ text: `From your board: ${many(b.tasks.done, 'task')} done${b.tasks.failed ? `, ${b.tasks.failed} failed` : ''}.` });
  if (b.failed) out.push({ text: `${many(b.failed, 'request')} stopped by an error.` });
  if (b.finished) out.push({ text: `${many(b.finished, 'request')} finished.` });
  if (b.working) out.push({ text: `${many(b.working, 'session')} working right now.` });
  if (b.spent) {
    const y = b.spent.yesterday,
      t = b.spent.today;
    // a day that isn't known is left out, and only a day that is known can have cost nothing
    if (y) out.push({ text: `Through LiteLLM, yesterday cost about ${usd(y)}${t === null ? '' : ` and today about ${usd(t)} so far`}.` });
    else if (t) out.push({ text: `Through LiteLLM, today has cost about ${usd(t)} so far${y === 0 ? ', and yesterday nothing' : ''}.` });
  }
  if (b.week.waited) out.push({ text: `${b.week.waited.project} waited ${time(b.week.waited.ms)} for you in the last 7 days, the most of all projects.` });
  if (b.week.before) {
    const d = b.week.work - b.week.before;
    if (Math.abs(d) > H) out.push({ text: `Agents worked ${time(b.week.work)} in the last 7 days, ${time(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than in the 7 days before.` });
  }
  return out;
}
export const markText = (m) => (m.kind === 'merge' ? `${m.project}: a pull request was merged.` : m.kind === 'asks' ? `${m.project} has reached ${m.n} requests.` : 'Yesterday no session waited 10 minutes for you.');
export class Brief {
  /** page: what main.js lends: { live, sim(), say, select, free(), set, party(text), changed } */
  constructor(page) {
    this.page = page;
    this.mem = { seen: 0, day: '', since: 0, told: [] };
    try {
      Object.assign(this.mem, JSON.parse(localStorage.getItem(KEY)));
    } catch {
      // then every visit is the first
    }
    if (!Array.isArray(this.mem.told)) this.mem.told = [];
    $('briefb').onclick = () => (this.open ? this.close() : this.show());
    $('briefx').onclick = () => this.close();
    $('briefweek').onclick = () => this.page.week();
  }
  get open() {
    return !$('brief').hidden;
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.mem));
    } catch {
      // see above
    }
  }
  /** Runs while the office is open. The first look of a day opens the brief by itself. */
  start() {
    const look = async () => {
      if (document.hidden) return;
      const m = this.mem,
        first = !m.seen,
        now = Date.now();
      if (m.day !== today() && new Date().getHours() >= 5) {
        m.since = Math.min(m.seen || now - 24 * H, now - 12 * H);
        m.day = today();
        if (!first && this.page.set().brief && !this.page.set().present) await this.show(true);
      }
      m.seen = now;
      this.save();
      this.marks();
    };
    look();
    setInterval(look, 60e3);
    document.addEventListener('visibilitychange', look);
  }
  async get() {
    if (this.page.demo()) return sample();
    const r = await call(`api/brief?since=${this.mem.since || ''}`, { cache: 'no-store' });
    if (!r.ok) throw 0;
    return r.json();
  }
  async show(byItself) {
    let b;
    try {
      b = await this.get();
    } catch {
      if (!byItself) this.page.say('Restart the office program to see this. It is closed or still an older version.');
      return;
    }
    const L = lines(b);
    if (byItself && (!L.length || document.querySelector('dialog[open]') || !this.page.free())) return;
    if (!byItself) this.page.clear();
    const a = this.page.sim()?.fun?.report(), // may be nobody: the brief is there anyway
      who = a && nameOf(a.want || a.av);
    $('brieff').hidden = !a;
    if (a) $('brieff').style.backgroundImage = `url(${face(a.want || a.av)})`;
    $('briefs').hidden = !who;
    $('brieft').textContent = who ? `${who} has the news` : 'The news';
    $('briefs').textContent = who ? 'Office manager for a minute, not a session' : '';
    const from = new Date(b.since);
    $('briefw').textContent = `${this.page.demo() ? 'Made up for the demo, since' : 'Since'} ${from.toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`;
    $('briefl').replaceChildren(
      ...(L.length ? L : [{ text: 'Nothing new. No request has finished since then.' }]).map((x) => {
        const li = document.createElement('li');
        li.textContent = x.text;
        li.classList.toggle('need', !!x.need);
        return li;
      }),
    );
    $('brief').hidden = false;
    this.page.changed(true);
  }
  close() {
    $('brief').hidden = true;
    this.page.sim()?.fun?.reported();
    this.page.changed(false);
  }
  /** A small celebration for something that really happened, once, and never while a session needs you. */
  async marks() {
    let b;
    try {
      b = await this.get();
    } catch {
      return;
    }
    if (b.waiting.length || this.page.set().present) return;
    const m = b.marks.find((x) => !this.mem.told.includes(x.id));
    if (!m) return;
    this.mem.told = [...this.mem.told, m.id].slice(-100);
    this.save();
    this.page.party(markText(m));
  }
}
/** Made-up news for the demo. */
const sample = () => ({
  since: Date.now() - 15 * H,
  finished: 14,
  failed: 1,
  waiting: ['website'],
  stuck: [],
  working: 2,
  spent: { yesterday: 3.6, today: costs()?.today ?? null },
  week: { work: 31 * H, before: 26 * H, waited: { project: 'website', ms: 1.4 * H } },
  marks: [],
});
