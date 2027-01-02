// Answering and writing to a session from the page. It only works for sessions connected with --control, and only after you opened
// the link that the office printed at its start: the key in that link stays in this tab. See server/control.mjs.
import { call, place } from './office.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.key',
  SAYS = 'agent-office.says',
  DEFAULT_CHIPS = ['Continue', 'Run the tests', 'Explain what you did', 'Commit this'],
  WAIT = 700; // buttons that let something happen can't be hit by a click meant for something else
const loadChips = () => {
  try {
    const l = JSON.parse(localStorage.getItem(place(SAYS)) || '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string' && x.trim()).slice(0, 8) : [];
  } catch {
    return [];
  }
};
const saveChips = (l) => {
  try {
    localStorage.setItem(place(SAYS), JSON.stringify(l.slice(0, 8)));
  } catch {
    // private mode
  }
};
const el = (t, c, x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  if (x !== undefined) e.textContent = x;
  return e;
};
const button = (text, fn, main) => {
  const b = el('button', main ? 'btn main' : 'btn', text);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
/** The whole request in readable lines. Nothing is left out: you should see what you allow. */
export function request(tool, input) {
  const i = input || {},
    rest = { ...i },
    use = (k) => {
      const v = rest[k];
      delete rest[k];
      return v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v, null, 2);
    },
    out = [];
  let title = `Use ${tool.replace(/^mcp__(.+?)__/, '$1: ').replace(/_/g, ' ')}?`;
  const add = (label, text) => text && out.push([label, text]);
  if (tool === 'Bash' || tool === 'PowerShell') {
    title = 'Run this command?';
    add('', use('command'));
    add('What it says this does', use('description'));
  } else if (tool === 'Write') {
    title = 'Write this file?';
    add('File', use('file_path'));
    add('Text', use('content'));
  } else if (tool === 'Edit') {
    title = 'Change this file?';
    add('File', use('file_path'));
    add('Remove', use('old_string'));
    add('Put in', use('new_string'));
  } else if (tool === 'WebFetch') {
    title = 'Open this page?';
    add('', use('url'));
    add('To find out', use('prompt'));
  } else if (tool === 'ExitPlanMode') {
    title = 'Go ahead with this plan?';
    add('', use('plan'));
  }
  for (const k of Object.keys(rest)) add(k.replace(/_/g, ' '), use(k));
  return { title, parts: out };
}
export class Control {
  constructor({ say }) {
    this.say_ = say;
    this.key = null;
    const once = /[#&]open=([0-9a-f]{20,})/.exec(location.hash);
    const m = /[#&]key=([0-9a-f]{20,})/.exec(location.hash);
    this.own = false; // whether this window has a browser profile of its own, where nobody is signed in
    try {
      if (/[#&]own\b/.test(location.hash)) sessionStorage.setItem(`${KEY}.own`, '1');
      this.own = !!sessionStorage.getItem(`${KEY}.own`);
      if (m) {
        sessionStorage.setItem(KEY, m[1]);
        history.replaceState(null, '', location.pathname + location.search); // not in the history, not on a screenshot
      }
      this.key = m?.[1] || sessionStorage.getItem(KEY);
    } catch {
      this.key = m?.[1] || null;
    }
    this.asks = [];
    this.open = new Set();
    this.rev = '|';
    this.shown = null;
    this.drafts = new Map(); // what you have typed for a session and not sent
    this.saybox();
    this.opening = once ? this.trade(once[1]) : Promise.resolve();
  }
  /** The demo: its invented office takes any key, and yours is left alone. */
  async pretend() {
    await this.opening;
    this.key = 'demo';
    this.own = false;
  }
  /** Some session can be answered from the page, though maybe not from this one. */
  get there() {
    return this.rev !== '|';
  }
  /** Opens a website: from the office's own window in your usual browser. Returns false when the page has to do it. */
  web(url) {
    if (!this.own || !this.key) return false;
    const no = (e) => this.say_(e || 'The office program isn’t running. Open the office again.');
    call('api/setup/web', { method: 'POST', headers: { 'x-office-key': this.key, 'content-type': 'application/json' }, body: JSON.stringify({ url }) }).then(async (r) => r.ok || no((await r.json()).error), () => no());
    return true;
  }
  /** The office's own window comes with a code that works once. */
  async trade(code) {
    try {
      history.replaceState(null, '', location.pathname + location.search);
      const r = await fetch('api/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
      if (!r.ok) return;
      this.key = (await r.json()).key;
      sessionStorage.setItem(KEY, this.key);
    } catch {
      // without a key the page only watches
    }
    if (this.key) this.load();
  }
  /** rev changes whenever a question or a waiting session does. */
  async take(rev, force = false) {
    if (!force && (rev === undefined || rev === this.rev)) return;
    if (rev !== undefined) this.rev = rev;
    this.onChange?.(); // Noxdock: nothing can be answered from here
    return false;
  }
  async load() {
    const key = this.key;
    let authorized = false;
    try {
      const r = await call('api/control', { headers: { 'x-office-key': key }, cache: 'no-store' });
      if (this.key !== key) return false;
      if (r.status === 401) {
        // the office has started again and made a new key
        this.key = null;
        try {
          sessionStorage.removeItem(KEY);
        } catch {
          // it was only in memory
        }
        this.asks = [];
        this.open = new Set();
      } else if (r.ok) {
        const j = await r.json();
        if (this.key !== key) return false;
        this.asks = j.asks;
        this.open = new Set(j.open);
        authorized = true;
      }
    } catch {
      return false; // the office has stopped; its next message brings everything up to date
    }
    this.onChange?.();
    return authorized;
  }
  async send(what, body) {
    try {
      const r = await call(`api/control/${what}`, {
        method: 'POST',
        headers: { 'x-office-key': this.key, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (r.ok) return true;
      const j = await r.json().catch(() => ({}));
      this.say_(j.error || 'That did not work.');
    } catch {
      this.say_('The office program has stopped, so nothing was sent.');
    }
    this.load();
    return false;
  }
  saybox() {
    const f = $('say'),
      t = $('sayt');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const id = this.who,
        text = t.value;
      if (!id || !text.trim() || $('saygo').disabled) return;
      $('saygo').disabled = true;
      const ok = await this.send('say', { session: id, text });
      if (ok) {
        this.drafts.delete(id);
        if (this.who === id) t.value = '';
        this.say_(`Sent to ${this.name}.`);
      }
      this.onChange?.();
    };
    t.oninput = () => this.who && this.drafts.set(this.who, t.value);
    t.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      f.requestSubmit();
    };
    this.drawChips();
  }
  drawChips() {
    const box = $('saychips');
    if (!box) return;
    const custom = loadChips();
    const mk = (text, own) => {
      const w = el('span', `schip${own ? ' own' : ''}`);
      const b = button(text, () => {
        const t = $('sayt'),
          own = t.value.trim();
        t.value = own && own !== text ? `${own} ${text}` : text;
        if (this.who) this.drafts.set(this.who, t.value);
        // what you were writing yourself is never sent by this click
        if ((!own || own === text) && !$('saygo').disabled) $('say').requestSubmit();
        else t.focus();
      });
      b.className = 'sgo';
      b.title = 'Sends this. If you have written something, it is added to that';
      w.append(b);
      if (own) {
        const x = button('×', (e) => {
          e.stopPropagation();
          saveChips(loadChips().filter((c) => c !== text));
          this.drawChips();
        });
        x.className = 'sx';
        x.setAttribute('aria-label', `Remove quick reply ${text}`);
        w.append(x);
      }
      return w;
    };
    const add = button('+ Save', () => {
      const v = $('sayt').value.trim();
      if (!v) return this.say_('Write a short reply first, then save it.');
      if (v.length > 120) return this.say_('A quick reply can have up to 120 letters.');
      const next = [v, ...loadChips().filter((c) => c !== v && !DEFAULT_CHIPS.includes(c))];
      saveChips(next);
      this.drawChips();
      this.say_('Quick reply saved.');
    });
    add.className = 'sadd';
    add.title = 'Keep what you wrote as a quick reply';
    box.replaceChildren(...custom.map((c) => mk(c, true)), ...DEFAULT_CHIPS.map((c) => mk(c, false)), add);
  }
  /** Brings the panel of one session up to date. d: null when nobody is chosen or it isn't a real session. */
  show(d) {
    const box = $('askc'),
      f = $('say');
    // Noxdock: you see what it wants to do, and decide, in Noxdock's own window
    if (d) {
      f.hidden = true;
      $('ask').hidden = !d.need;
      $('askq').hidden = false;
      $('askq').textContent = d.need ? d.text : '';
      box.hidden = !d.need;
      if (this.shown !== d.id) box.replaceChildren(button('Look and decide', () => window.noxdock.open(this.asker), true));
      this.shown = d.id;
      this.asker = d;
      return;
    }
    if (!d) {
      f.hidden = box.hidden = true;
      this.who = this.shown = null;
      box.replaceChildren();
      return;
    }
    const ask = this.key && this.asks.find((a) => a.agent === d.id);
    $('ask').hidden = !d.need && !ask;
    $('askb').hidden = true;
    $('askq').hidden = !!ask;
    box.hidden = !ask;
    if (!ask) {
      this.shown = null;
      box.replaceChildren();
      $('askq').textContent = this.key && d.term
        ? 'Answer it in its terminal.'
        : this.key
        ? 'This one can only be answered where the session is running.'
        : this.there
          ? 'Answer it where this session is running. To answer here, close this window and open the office again.'
          : ['claude-code', 'opencode'].includes(d.source)
            ? 'Answer it where this session is running. Want to answer here? Switch it on in Settings.'
            : 'Answer it where this session is running.';
    } else if (this.shown !== ask.id) this.draw(ask, box);
    // writing to it
    const can = this.key && !d.parent && (this.open.has(d.id) || (d.term && !d.need && ['idle', 'failed'].includes(d.state))),
      may = this.key && !d.parent && !d.computer && (d.term || (['claude-code', 'opencode'].includes(d.source) && this.there));
    f.hidden = !may;
    if (this.who !== d.id) {
      this.who = d.id;
      $('sayt').value = this.drafts.get(d.id) || '';
    }
    this.name = d.name;
    $('saygo').disabled = !can;
    const n = can ? '' : ask ? 'Answer the question first.' : 'You can send when it has finished its turn.';
    if ($('sayn').textContent !== n) $('sayn').textContent = n;
  }
  draw(ask, box) {
    this.shown = ask.id;
    const row = el('div', 'row'),
      go = (body) => async () => {
        for (const b of row.children) b.disabled = true;
        if (await this.send('answer', { id: ask.id, ...body() })) this.say_('Answered.');
        else for (const b of row.children) b.disabled = false;
      };
    let yes;
    if (ask.tool === 'AskUserQuestion') {
      const get = [];
      box.replaceChildren(
        ...(ask.input.questions || []).map((q, n) => {
          const s = el('fieldset');
          s.append(el('legend', '', q.question));
          const all = (q.options || []).map((o, i) => {
            const l = el('label'),
              x = el('input');
            x.type = q.multiSelect ? 'checkbox' : 'radio';
            x.name = `ask${n}`;
            x.value = o.label;
            const w = el('span', '', o.label);
            if (o.description) w.append(el('small', '', o.description));
            l.append(x, w);
            s.append(l);
            return x;
          });
          const own = el('input');
          own.type = 'text';
          own.placeholder = 'Something else';
          own.setAttribute('aria-label', `Something else: ${q.question}`);
          own.oninput = () => {
            if (own.value && !q.multiSelect) for (const x of all) x.checked = false;
          };
          for (const x of all) if (!q.multiSelect) x.onchange = () => (own.value = '');
          s.append(own);
          get.push([q.question, () => [...all.filter((x) => x.checked).map((x) => x.value), own.value.trim()].filter(Boolean).join(', ')]);
          return s;
        }),
      );
      yes = button('Send answer', go(() => ({ allow: true, answers: Object.fromEntries(get.map(([k, f]) => [k, f()])) })), true);
      row.append(yes, button("Don't answer", go(() => ({ allow: false, note: 'The user does not want to answer this.' }))));
    } else {
      const { title, parts } = request(ask.tool, ask.input),
        plan = ask.tool === 'ExitPlanMode',
        note = el('input');
      note.type = 'text';
      note.placeholder = plan ? 'What should change?' : 'Why not, or what to do instead';
      note.setAttribute('aria-label', note.placeholder);
      box.replaceChildren(el('p', '', title));
      for (const [k, v] of parts) {
        if (k) box.append(el('small', '', k));
        const p = el('pre', '', v);
        p.tabIndex = 0;
        box.append(p);
      }
      yes = button('Allow once', go(() => ({ allow: true })), true);
      if (plan) yes.textContent = 'Go ahead';
      row.append(yes, button(plan ? 'Keep planning' : "Don't allow", go(() => ({ allow: false, note: note.value }))));
      box.append(note);
    }
    box.append(row);
    box.onkeydown = (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
      if (yes && !yes.disabled) {
        e.preventDefault();
        yes.click();
      }
    };
    yes.disabled = true;
    yes.classList.add('wait');
    setTimeout(() => {
      yes.disabled = false;
      yes.classList.remove('wait');
    }, WAIT);
  }
}
