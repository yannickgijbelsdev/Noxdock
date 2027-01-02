// The activity feed: what sessions did since this page was opened, and how long they waited for you. Only from the real feed, only in memory.
const $ = (i) => document.getElementById(i);
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};

const MAX_ITEMS = 120;

/** Crisp short duration for timers and feed badges (e.g. "14s", "3m", "1h 12m"). */
export function formatDuration(ms) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const rem = min % 60;
  return rem ? `${hr}h ${rem}m` : `${hr}h`;
}

/** Formats the recorded activity feed into a clean standup-ready Markdown summary. */
export function toMarkdown(items, { doneCount = 0, avgWaitMs = 0, sprintsToday = 0 } = {}) {
  const lines = ['# What the agents did', ''];
  const summary = [`- Finished: **${doneCount}**`];
  if (avgWaitMs > 0) summary.push(`- They waited for an answer, on average: **${formatDuration(avgWaitMs)}**`);
  if (sprintsToday > 0) summary.push(`- Focus times today: **${sprintsToday}**`);
  lines.push(...summary, '');
  const list = (items || []).slice(0, 30);
  if (list.length) {
    lines.push('## Timeline');
    for (const x of list) {
      const t = new Date(x.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      lines.push(`- **${t}** · \`${x.name}\` — ${x.detail}`);
    }
  } else {
    lines.push('Nothing yet.');
  }
  return lines.join('\n');
}

export class ActivityFeed {
  constructor({ select, present, onDone, sprints, say }) {
    this.select = select;
    this.present = present;
    this.onDone = onDone;
    this.sprints = sprints;
    this.say = say;
    this.prev = new Map(); // id -> { state, name, text, since, needAt, workAt }
    this.ready = false;
    this.items = []; // newest first: { ts, kind, id, name, detail, dur }
    this.waitSamples = []; // ms waited before user answered a 'need'
    this.doneCount = 0;
    this.waitingNow = 0;
    this.filter = 'all';
    this.wire();
  }
  wire() {
    $('feedb')?.addEventListener('click', () => this.open());
    $('feedx')?.addEventListener('click', () => $('feedd')?.close());
    $('feedclear')?.addEventListener('click', () => {
      this.items = [];
      this.render();
    });
    $('feedcopy')?.addEventListener('click', async () => {
      const avg = this.waitSamples.length ? this.waitSamples.reduce((s, x) => s + x, 0) / this.waitSamples.length : 0;
      const md = toMarkdown(this.items, { doneCount: this.doneCount, avgWaitMs: avg, sprintsToday: this.sprints?.() || 0 });
      try {
        await navigator.clipboard.writeText(md);
        this.say?.('Copied.', 2600);
      } catch {
        this.say?.('The browser didn’t allow copying.', 2600);
      }
    });
    for (const b of document.querySelectorAll('#feedf button')) {
      b.onclick = () => {
        this.filter = b.dataset.f || 'all';
        for (const x of document.querySelectorAll('#feedf button')) x.setAttribute('aria-pressed', x === b);
        this.render();
      };
    }
  }
  open() {
    if (this.present?.()) return;
    this.render();
    const d = $('feedd');
    if (d && !d.open) d.showModal();
  }
  close() {
    const d = $('feedd');
    if (d?.open) d.close();
  }
  /** Resets tracked state when switching between demo modes or presenting. */
  reset() {
    this.prev.clear();
    this.ready = false;
    this.waitingNow = 0;
  }
  push(entry) {
    this.items.unshift(entry);
    if (this.items.length > MAX_ITEMS) this.items.length = MAX_ITEMS;
  }
  /** Ingests the current masked feed snapshot. */
  take(agents, now = Date.now()) {
    const list = agents || [];
    this.waitingNow = list.filter((a) => a.state === 'need').length;
    const seen = new Set();
    for (const a of list) {
      seen.add(a.id);
      const p = this.prev.get(a.id);
      const st = a.state || 'idle';
      if (!p) {
        this.prev.set(a.id, {
          state: st,
          helper: !!a.parent,
          name: a.name,
          text: a.text || '',
          since: a.since || now,
          needAt: st === 'need' ? a.since || now : 0,
          workAt: st === 'work' || st === 'think' ? a.since || now : 0,
        });
        if (this.ready && !a.parent) {
          this.push({ ts: now, kind: st === 'need' ? 'need' : 'start', id: a.id, name: a.name, detail: st === 'need' ? 'Waiting for your answer' : a.text || 'Started a session' });
        }
        continue;
      }
      // Track wait response time when transitioning out of 'need'
      if (p.state === 'need' && st !== 'need' && p.needAt) {
        const waited = Math.max(0, now - p.needAt);
        if (waited < 4 * 3600e3) this.waitSamples.push(waited);
        p.needAt = 0;
      }
      if (st !== p.state) {
        if (st === 'need') {
          p.needAt = now;
          this.push({ ts: now, kind: 'need', id: a.id, name: a.name, detail: a.text || 'Needs your answer' });
        } else if ((p.state === 'work' || p.state === 'think') && st === 'idle') {
          const dur = p.workAt ? Math.max(0, now - p.workAt) : 0;
          if (!p.helper) {
            this.doneCount++;
            this.push({ ts: now, kind: 'done', id: a.id, name: a.name, detail: dur >= 5000 ? `Finished after ${formatDuration(dur)}` : 'Finished', dur });
            this.onDone?.(a, dur);
          }
          p.workAt = 0;
        } else if (st === 'failed') {
          this.push({ ts: now, kind: 'bad', id: a.id, name: a.name, detail: a.text || 'Stopped with an error' });
          p.workAt = 0;
        } else if (st === 'work' || st === 'think') {
          if (!p.workAt) p.workAt = now;
        }
        p.state = st;
        p.since = a.since || now;
      }
      p.name = a.name;
      p.text = a.text || '';
    }
    for (const [id, p] of this.prev) {
      if (!seen.has(id)) {
        if (this.ready && !p.helper) this.push({ ts: now, kind: 'left', id, name: p.name, detail: 'Session ended' });
        this.prev.delete(id);
      }
    }
    this.ready = true;
    if ($('feedd')?.open) this.render();
  }
  render() {
    const avg = this.waitSamples.length ? this.waitSamples.reduce((s, x) => s + x, 0) / this.waitSamples.length : 0;
    const stats = $('feeds');
    if (stats) {
      stats.replaceChildren(
        this.tile(String(this.doneCount), 'Finished'),
        this.tile(avg ? formatDuration(avg) : '—', 'They waited, on average'),
        this.tile(String(this.waitingNow), 'Waiting now', this.waitingNow > 0),
      );
    }
    const ul = $('feedl');
    if (!ul) return;
    const list = this.items.filter((x) => this.filter === 'all' || (this.filter === 'need' ? x.kind === 'need' : x.kind === 'done'));
    if (!list.length) {
      ul.replaceChildren(el('li', 'feedempty', this.items.length ? 'Nothing of this kind yet.' : 'Nothing yet. When a session starts, asks something or finishes, it shows here.'));
      return;
    }
    const fmt = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    ul.replaceChildren(
      ...list.map((x) => {
        const li = el('li', `f-${x.kind}`),
          b = el('button');
        b.type = 'button';
        b.append(el('i'), el('b', '', x.name), el('span', '', x.detail), el('time', '', fmt(x.ts)));
        b.onclick = () => {
          this.close();
          this.select?.(x.id);
        };
        li.append(b);
        return li;
      }),
    );
  }
  tile(val, label, hot = false) {
    const d = el('div', hot ? 'hot' : '');
    d.append(el('b', '', val), el('span', '', label));
    return d;
  }
}
