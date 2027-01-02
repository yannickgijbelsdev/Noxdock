// Tells you that a session needs you or is finished while you look at something else: a number in the tab's title, and a
// message from the browser if you switched that on. It only points at a session. You never answer in the alert itself.
import { RULES, quietNow } from './yours.js';
import { place } from './office.js';
const KEY = 'agent-office.alerts',
  TOLD = 'agent-office.told',
  LONG = 60e3; // a short turn ends while you're still looking
export class Alerts {
  /** open(id) shows a session in the room, say(text) puts a line on the page, rules() is what you chose under Yours. */
  constructor({ button, open, say, rules = () => RULES }) {
    Object.assign(this, { button, open, say, rules });
    this.long = new Set(); // who was told about for waiting long
    this.told = [];
    try {
      const l = JSON.parse(localStorage.getItem(place(TOLD)));
      if (Array.isArray(l)) this.told = l;
    } catch {
      // then it may tell something twice
    }
    this.title = document.title;
    this.was = null;
    this.shown = new Map();
    this.on = false;
    try {
      this.on = localStorage.getItem(place(KEY)) === 'on' && globalThis.Notification?.permission === 'granted';
    } catch {
      // without storage they start switched off
    }
    button.onclick = () => this.set(!this.on);
    this.draw();
  }
  /** The demo: off until you switch it on, and only for this visit. */
  pretend() {
    this.on = false;
    this.told = [];
    this.draw();
  }
  draw() {
    this.button.setAttribute('aria-pressed', this.on);
    this.button.title = this.on
      ? 'Alerts are on. Click to turn them off'
      : 'Alert me when a session needs me or is finished';
  }
  async set(on) {
    if (on) {
      if (!globalThis.Notification) return this.say("This browser can't show alerts. The tab's title still counts who needs you.");
      const p = await Notification.requestPermission();
      if (p !== 'granted') return this.say('The browser blocks alerts from this page. You can allow them in its site settings.');
    }
    this.on = on;
    try {
      localStorage.setItem(place(KEY), on ? 'on' : 'off');
    } catch {
      // see above
    }
    if (!on) for (const id of [...this.shown.keys()]) this.close(id);
    this.draw();
    this.say(on ? "Alerts are on. You'll hear when a session needs you or is finished." : 'Alerts are off.');
  }
  close(id) {
    this.shown.get(id)?.close();
    this.shown.delete(id);
  }
  /** The latest picture from the feed. The first one only sets the start. */
  take(agents) {
    const need = agents.filter((a) => a.state === 'need').length;
    document.title = need ? `(${need}) ${need > 1 ? 'need' : 'needs'} you - ${this.title}` : this.title;
    const now = new Map(),
      rules = this.rules();
    for (const a of agents) {
      const old = this.was?.get(a.id),
        busy = a.state === 'work' || a.state === 'think' || a.state === 'need' || (a.state === 'idle' && a.helpers > 0),
        start = busy ? (old?.start ?? Date.now()) : null,
        boss = agents.find((x) => x.id === a.parent);
      now.set(a.id, { state: a.state, start, stuck: a.stuck });
      if (a.state !== old?.state) this.close(a.id);
      if (this.was && a.stuck && a.stuck !== old?.stuck && rules.stuck) {
        const who = boss ? `${boss.name}, ${a.name}` : a.name,
          why = a.stuck === 'quiet' ? 'There is no news from it.' : 'The same kind of step keeps failing.';
        if (document.hasFocus()) !quietNow(rules) && this.say(`${who} may be stuck. ${why}`, 8000);
        else this.tell(a.id, `${who} may be stuck`, why);
      }
      if (!this.was || a.state === old?.state) continue;
      const name = boss ? `${boss.name}, ${a.name}` : a.name;
      if (a.state === 'need') rules.need && this.tell(a.id, `${name} needs you`, 'Click to see who.');
      else if (a.parent || !old || !rules.done) continue;
      else if (a.state === 'failed') this.tell(a.id, `${name} was stopped by an error`, 'Look at that session.');
      else if (a.state === 'idle' && !busy && !/^Stopped/.test(a.text) && old.start && Date.now() - old.start > LONG)
        this.tell(a.id, `${name} is finished`, "It's waiting for your next message.");
    }
    for (const id of [...this.shown.keys()]) if (!now.has(id)) this.close(id);
    this.was = now;
    this.agents = agents;
    for (const k of this.long) if (!agents.some((a) => k === `${a.id} ${a.since}` && a.state === 'need')) this.long.delete(k);
  }
  /** Call now and then: somebody who has waited long gets a second alert that stays until you see it. */
  tick(now = Date.now()) {
    const r = this.rules();
    if (!r.long) return;
    for (const a of this.agents || []) {
      const k = `${a.id} ${a.since}`;
      if (a.state !== 'need' || this.long.has(k) || now - a.since < r.longMin * 60e3) continue;
      if (!this.on || document.hasFocus() || quietNow(r)) continue;
      this.long.add(k);
      this.close(a.id);
      this.tell(a.id, `${a.name} has waited ${Math.round((now - a.since) / 60e3)} minutes for you`, 'Click to see who.', true);
    }
  }
  /** Budgets, unusual costs and limits, from api/notices. Each is told once: as an alert, or on the page while you look at it. */
  notices(list) {
    const r = this.rules();
    for (const n of list) {
      if (this.told.includes(n.id) || !r[{ limit: 'limit', checks: 'checks' }[n.kind] || 'money'] || quietNow(r)) continue;
      const [title, body] = noticeText(n);
      if (document.hasFocus()) this.say(title, 9000);
      else if (this.on) this.tell(n.id, title, body);
      else continue;
      this.told = [...this.told, n.id].slice(-200);
      try {
        localStorage.setItem(place(TOLD), JSON.stringify(this.told));
      } catch {
        // see above
      }
      return; // one at a time
    }
  }
  /** Locked: what is on screen goes, and nothing with a name comes. */
  hush(on) {
    this.quiet = on;
    if (on) for (const id of [...this.shown.keys()]) this.close(id);
  }
  /** Locked, and one more session waits. */
  nameless() {
    if (!this.rules().need) return;
    this.quiet = false;
    this.close('lock');
    this.tell('lock', 'A session needs you', 'Unlock the office to see which.');
    this.quiet = true;
  }
  tell(id, title, body, stay = false) {
    if (this.quiet) return;
    if (!this.on || document.hasFocus() || quietNow(this.rules())) return;
    try {
      const n = new Notification(title, { body, tag: `agent-office ${id}`, requireInteraction: stay });
      n.onclick = () => {
        window.focus();
        this.open(id);
        n.close();
      };
      this.shown.set(id, n);
    } catch {
      // some phones allow this only for installed pages
    }
  }
}
const TOOL = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI', copilot: 'Copilot CLI', qwen: 'Qwen Code', antigravity: 'Antigravity' };
/** The words for a notice. It can show on a shared screen, so it names no project and no amount. */
export function noticeText(n) {
  const at = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (n.kind === 'budget')
    return [n.level >= 100 ? `API costs have used up ${n.period === 'day' ? "today's" : "this month's"} budget` : `API costs passed ${n.level}% of ${n.period === 'day' ? "today's" : "this month's"} budget`, 'Nothing is stopped. Open the costs to see why.'];
  if (n.kind === 'checks') return ['Checks failed on a pull request', 'Open Pull requests to see which.'];
  if (n.kind === 'forecast') return ["At this pace, API costs will pass this month's budget", 'An estimate. Open the costs to see why.'];
  if (n.kind === 'spike') return [`API costs since ${at(n.from)} are much higher than usual`, 'Open the costs to see why.'];
  return [`${TOOL[n.source] || n.source}: at this pace the ${n.window === 'Week' ? 'weekly' : n.window === '5 hours' ? '5-hour' : 'spend'} limit is used up around ${at(n.at)}`, 'An estimate from the last hour and a half.'];
}
