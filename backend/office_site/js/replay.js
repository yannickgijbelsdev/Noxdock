// The last hours again in about a minute. People act out saved events, faster than life, and the bar says that it's a replay. The
// real feed keeps running behind it: a new session, or one that needs you, ends the replay at once.
import { call } from './office.js';
const $ = (i) => document.getElementById(i),
  LONG = 60e3; // how long a full one takes
export class Replay {
  /** page: what main.js lends: { say, now(), clear(), show(frame), back() } */
  constructor(page) {
    this.page = page;
    this.on = false;
    $('replayb').onclick = () => (this.on ? this.stop() : this.start());
    $('replayx').onclick = () => this.stop();
  }
  async start() {
    let j;
    $('replayb').disabled = true;
    try {
      if (this.page.demo()) j = { frames: sample() };
      else {
        const r = await call('api/replay', { cache: 'no-store' });
        if (!r.ok) throw 0;
        j = await r.json();
      }
    } catch {
      return this.page.say('Restart the office program to see this. It is closed or still an older version.');
    } finally {
      $('replayb').disabled = false;
    }
    if (j.frames.length < 3) return this.page.say('Not enough has happened in the last 12 hours for a replay.');
    await this.page.clear();
    this.frames = j.frames;
    this.i = -1;
    this.on = true;
    this.note(this.page.now()); // what is really going on as it starts
    $('replay').hidden = false;
    document.body.classList.add('replaying');
    $('replayb').textContent = 'Stop replay';
    this.next();
    this.t = setInterval(() => this.next(), Math.min(2500, Math.max(500, LONG / this.frames.length)));
  }
  next() {
    const f = this.frames[++this.i];
    if (!f) return this.stop('That was the replay. This is now.');
    const d = new Date(f.ts);
    $('replayt').textContent = `Replay${this.page.demo() ? ' of a made-up day' : ''}, ${d.toDateString() === new Date().toDateString() ? 'today' : 'yesterday'} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    $('replayi').style.width = `${((this.i + 1) / this.frames.length) * 100}%`;
    this.page.show(f);
  }
  /** The real picture, while a replay runs. */
  real(agents) {
    if (!this.on) return;
    const need = agents.find((a) => a.state === 'need' && !this.needs.has(a.id)),
      fresh = agents.find((a) => !a.parent && !this.known.has(a.id));
    this.note(agents);
    if (need) this.stop(`Replay stopped. ${need.name} needs you.`);
    else if (fresh) this.stop(`Replay stopped. ${fresh.name} has started.`);
  }
  note(agents) {
    this.known = new Set(agents.map((a) => a.id));
    this.needs = new Set(agents.filter((a) => a.state === 'need').map((a) => a.id));
  }
  stop(why) {
    if (!this.on) return;
    clearInterval(this.t);
    this.on = false;
    $('replay').hidden = true;
    document.body.classList.remove('replaying');
    $('replayb').textContent = 'Replay';
    this.page.back();
    if (why) this.page.say(why, 6000);
  }
}
/** A made-up working day for the demo: [minute, who, state, kind of work, text]. */
const DAY = [
  [0, 0, 'think', null, 'Thinking'],
  [2, 0, 'work', 'read', 'Reading orders.ts'],
  [5, 1, 'think', null, 'Thinking'],
  [8, 0, 'work', 'edit', 'Editing orders.ts'],
  [10, 1, 'work', 'web', 'Searching the web'],
  [14, 0, 'work', 'run', 'Running npm'],
  [18, 1, 'work', 'edit', 'Editing pricing.html'],
  [21, 0, 'need', null, 'Needs permission: running git'],
  [30, 0, 'work', 'run', 'Running git'],
  [33, 2, 'think', null, 'Thinking'],
  [36, 2, 'work', 'read', 'Searching the files'],
  [40, 0, 'idle', null, 'Finished, waiting for your next message'],
  [44, 1, 'work', 'edit', 'Editing header.css'],
  [48, 2, 'work', 'edit', 'Editing tuner.py'],
  [55, 0, 'think', null, 'Thinking'],
  [58, 0, 'work', 'edit', 'Editing refunds.ts'],
  [63, 1, 'need', null, 'Has a question for you'],
  [78, 1, 'work', 'edit', 'Editing pricing.html'],
  [82, 2, 'work', 'run', 'Running python3'],
  [90, 2, 'idle', null, 'Finished, waiting for your next message'],
  [94, 0, 'work', 'run', 'Running npm'],
  [99, 1, 'idle', null, 'Finished, waiting for your next message'],
  [104, 0, 'idle', null, 'Finished, waiting for your next message'],
];
function sample() {
  const names = ['shop-api', 'website', 'radio-tools'],
    from = new Date().setHours(9, 30, 0, 0) - (new Date().getHours() < 12 ? 864e5 : 0),
    now = new Map();
  return DAY.map(([m, who, state, kind, text]) => {
    const ts = from + m * 60e3,
      was = now.get(who);
    now.set(who, {
      id: `sample-${who}`, parent: null, source: 'claude-code', account: 'default', computer: '', project: names[who], name: names[who], role: 'Session', job: '', model: '', provider: '',
      state, kind, text, need: state === 'need' ? text : null, ask: '', stuck: '', running: 0, helpers: 0, turns: 1, tools: (was?.tools || 0) + (state === 'work'), errors: 0, tasks: 0, done: 0,
      first: was?.first || ts, ts, since: ts, order: who, log: [{ ts, type: 'sample', text }],
    });
    return { ts, agents: [...now.values()] };
  });
}
