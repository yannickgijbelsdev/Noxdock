// The terminal at the bottom: your own shell, or one of your AI tools in a folder you choose. The server runs it (server/terminal.mjs),
// and only for the page with the key. It goes on when it's hidden or the window is closed. Drawn by xterm.js, loaded on first use.
import { Keys, coded, shortcut, maybeFiles } from './termkeys.js';
import { call, place } from './office.js';
import { SIZES, cleanLook, coloursOf, readLook, keepLook } from './termlook.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.folders',
  PINS = 'agent-office.pins',
  RECIPES = 'agent-office.recipes',
  WHO = 'agent-office.who'; // who got the last task: Ctrl+Enter gives them the next
const DEFAULT_RECIPES = [
  { id: 'review', label: 'Review & test', text: 'Review the uncommitted changes, run the tests, and fix any issues.' },
  { id: 'tests', label: 'Write tests', text: 'Add focused unit tests covering the recent changes and edge cases, then run the test suite.' },
  { id: 'lint', label: 'Fix lint & types', text: 'Check for lint, formatting, or type errors and fix them cleanly.' },
  { id: 'explain', label: 'Explain changes', text: 'Summarize the recent changes, key files touched, and any risks or follow-ups.' },
];
/** A path as you'd type it into a shell. Nothing in a folder's name may start anything. */
export const quoted = (p) => (/^[\p{L}\p{N}_@%+=:,./~-]+$/u.test(p) ? p : /^[a-z]:/i.test(p) ? `"${p}"` : `'${p.replace(/'/g, "'\\''")}'`);
const TAB = 'application/x-office-tab'; // what a dragged tab carries, so that a terminal doesn't take it for words
const FONT = '"MesloLGSDZ Nerd Font"';
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y || y === 0));
  return e;
};
const button = (c, fn, ...x) => {
  const b = el('button', c, ...x);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const DOES = { need: 'Needs you', work: 'Working', think: 'Thinking', idle: 'Finished', failed: 'Stopped by an error', quiet: 'Quiet for a while' };
/** What a tab shows about the session in it. */
export const mood = (a) => (!a ? '' : a.state === 'need' ? 'need' : ['work', 'think'].includes(a.state) ? 'busy' : a.state === 'idle' ? 'done' : a.state === 'failed' ? 'bad' : '');
/** Which terminals show, after one is brought to the front: it takes the place of the one you were in. */
export const beside = (panes, at, id) => (panes.includes(id) ? panes : panes.length > 1 && panes.includes(at) ? panes.map((x) => (x === at ? id : x)) : [id]);
/** Two with the same name in the same folder get a number, which stays while they're open. nums: the ones given so far. */
export const numbered = (list, nums) => {
  const name = (t) => `${t.name}\n${t.folder}`;
  for (const id of [...nums.keys()]) if (!list.some((t) => t.id === id)) nums.delete(id);
  for (const t of list) {
    if (nums.has(t.id)) continue;
    const taken = list.filter((x) => name(x) === name(t)).map((x) => nums.get(x.id));
    let n = 1;
    while (taken.includes(n)) n++;
    nums.set(t.id, n);
  }
  return nums;
};
/** The folders used last, the newest first. They stay in this browser. */
export const recent = (l, add) => [add, ...l.filter((x) => typeof x === 'string' && x !== add)].filter(Boolean).slice(0, 5);
/** Toggles a pinned favorite folder path (up to 8). */
export const togglePin = (l, p) => {
  const clean = (Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x);
  if (!p) return clean.slice(0, 8);
  return clean.includes(p) ? clean.filter((x) => x !== p) : [p, ...clean].slice(0, 8);
};
/** Generates a compact 2-4 word label from a prompt recipe. */
export const makeRecipeLabel = (text) => {
  const words = (text || '').trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  let out = '';
  for (const w of words) {
    if (out && out.length + 1 + w.length > 22) break;
    out = out ? `${out} ${w}` : w;
    if (out.split(' ').length >= 3) break;
  }
  return out || 'Custom recipe';
};
const saved = () => {
  try {
    const l = JSON.parse(localStorage.getItem(place(KEY)) || '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 5) : [];
  } catch {
    return [];
  }
};
const pinned = () => {
  try {
    const l = JSON.parse(localStorage.getItem(place(PINS)) || '[]');
    return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
};
const savePins = (l) => {
  try {
    localStorage.setItem(place(PINS), JSON.stringify(l.slice(0, 8)));
  } catch {
    // private mode
  }
};
const loadRecipes = () => {
  try {
    const l = JSON.parse(localStorage.getItem(place(RECIPES)) || '[]');
    return Array.isArray(l) ? l.filter((x) => x && typeof x.label === 'string' && typeof x.text === 'string').slice(0, 10) : [];
  } catch {
    return [];
  }
};
const saveRecipes = (l) => {
  try {
    localStorage.setItem(place(RECIPES), JSON.stringify(l.slice(0, 10)));
  } catch {
    // private mode
  }
};
/** An address as people write it: a file without file:// and %20. */
export const readable = (url) => {
  if (!/^file:/i.test(url)) return url;
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/^\/(?=[a-z]:)/i, '').replace(/[\p{Cc}\p{Cf}]/gu, '');
  } catch {
    return url;
  }
};
// a file that misses the terminal would open in place of the office
if (typeof document !== 'undefined')
  document.addEventListener('dragover', (e) => {
    if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
export class Terminal {
  /** page: what main.js lends: { key(), opening(), say, find(term): the person who works in that terminal } */
  constructor(page) {
    this.page = page;
    this.list = [];
    this.order = []; // user-reordered tab ids
    this.dragId = '';
    this.at = ''; // the one in front, '' for a new one
    this.views = new Map(); // id: { term, fit, box }
    this.panes = []; // the ones you see, at most two. "at" is the one you type in
    this.who = new Map(); // terminal: the session in it
    this.nums = new Map();
    this.look_ = readLook(); // what you chose on the page
    this.conf = null; // what the settings file says, see server/termconf.mjs
    this.zoom = 0; // the size from Ctrl and + while the file decides it, until the page closes
    this.queue = Promise.resolve();
    this.text = new Map();
    const box = $('term');
    $('termb').onclick = () => (box.hidden ? this.show() : this.hide());
    $('termx').onclick = () => this.hide();
    $('termbig').onclick = () => {
      const on = box.classList.toggle('big');
      $('termbig').setAttribute('aria-pressed', on);
      $('termbig').title = on ? 'Smaller' : 'Larger';
      $('termbig').setAttribute('aria-label', $('termbig').title);
      this.fit();
      this.save();
      this.views.get(this.at)?.term.focus();
    };
    $('termsave').onclick = () => {
      this.choose({ saver: !this.look_.saver });
      this.save();
      this.views.get(this.at)?.term.focus();
    };
    $('termend').onclick = () => this.end();
    $('wasgo').onclick = () => this.carry([this.at]);
    $('wasall').onclick = () => this.carry(this.list.filter((t) => t.was?.can).map((t) => t.id));
    $('waslast').onclick = () => this.last();
    $('wasoff').onclick = () => this.ask('/remove', { id: this.at });
    page.opening().then(() => this.stopped());
    $('termnew').onclick = () => this.go('');
    // what you type here is not for the office: no walking, no shortcuts
    for (const e of ['keydown', 'keyup']) box.addEventListener(e, (x) => x.stopPropagation());
    const f = $('termf');
    let wait = 0;
    f.oninput = () => {
      clearTimeout(wait);
      wait = setTimeout(() => this.look(f.value), 160);
    };
    f.onkeydown = (e) => {
      const first = $('termd').querySelector('button');
      if (e.key === 'ArrowDown') first?.focus();
      else if (e.key === 'Enter') {
        clearTimeout(wait);
        this.look(f.value).then((exact) => exact || $('termd').querySelector('button')?.click());
      } else return;
      e.preventDefault();
    };
    $('termd').onkeydown = (e) => {
      const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
      if (!to) return;
      e.preventDefault();
      let b = document.activeElement[to];
      while (b && b.tagName !== 'BUTTON') b = b[to];
      (b || (e.key === 'ArrowUp' ? f : null))?.focus();
    };
    this.tools();
    new ResizeObserver(() => this.fit()).observe($('termv'));
  }
  get open() {
    return !$('term').hidden;
  }
  async ask(path = '', body) {
    try {
      const r = await call(`api/terminal${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-office-key': this.page.key() || '', ...(body ? { 'content-type': body instanceof Blob ? 'application/octet-stream' : 'application/json' } : {}) },
        ...(body ? { body: body instanceof Blob ? body : JSON.stringify(body) } : {}),
        cache: 'no-store',
      });
      if (r.status === 401 && this.page.key()) this.page.lost?.(); // the office has started again and made a new key
      return await r.json();
    } catch {
      return { error: 'The office program isn’t running. Open the office again.' };
    }
  }
  /** id: a terminal to bring to the front. */
  async show(id) {
    $('term').hidden = false;
    $('termb').setAttribute('aria-expanded', true);
    document.body.classList.add('terming');
    this.save();
    await this.page.opening();
    // the tools are looked up in your own shell, which can take a moment
    if (!this.now && this.page.key()) $('termt').replaceChildren(...[1, 2, 3].map(() => el('div', 'bone')));
    const n = (this.shows = (this.shows || 0) + 1),
      now = await this.ask();
    if (n !== this.shows || !this.open) return; // it was shut again, or asked for once more
    this.now = now;
    const no = this.now.error || (!this.now.on && 'Terminals are switched off. You can switch them on in Settings, Set up.') || this.now.missing || '';
    $('termno').textContent = no;
    $('termno').hidden = !no;
    $('termgo').hidden = !!no;
    if (this.now.error) return this.draw();
    this.heard(this.now.conf);
    this.list = this.sortList(this.now.list);
    if (!this.stream) this.watch();
    this.start();
    if (id && !this.list.some((t) => t.id === id)) {
      this.page.say('That terminal has ended.');
      id = '';
    }
    this.go(id || (this.list.some((t) => t.id === this.at) ? this.at : this.list.at(-1)?.id || ''));
  }
  /** A large terminal covers the room, so nobody needs it drawn: the page's owner stops it, unless you switched that off. */
  save() {
    const big = $('term').classList.contains('big'),
      on = this.look_.saver,
      b = $('termsave');
    b.hidden = !big;
    b.setAttribute('aria-pressed', on);
    b.title = on ? 'Saver is on: the office isn’t drawn while the terminal is large. Click to draw it' : 'Saver is off: the office is drawn behind the terminal. Click to save power';
    this.page.rest?.(this.open && big && on && !document.body.classList.contains('present')); // then the terminal is hidden
  }
  /** The office was locked and is open again: what was shown comes back. */
  again() {
    if (this.open) this.show(this.last);
  }
  /** For a new task: the place to choose a folder and say what to do. */
  async task() {
    await this.show();
    this.go('');
    $('termask').focus({ preventScroll: true });
  }
  /** Some stopped when the office closed: the button says so, because the terminal is shut when the page opens. */
  async stopped() {
    if (!this.page.key() || this.open) return;
    const { n } = await this.ask('/stopped');
    this.count(n);
    if (n && !document.body.classList.contains('present')) this.page.say(`${n === 1 ? 'A terminal' : `${n} terminals`} stopped when the office closed. Click Terminal to carry on.`, 12e3);
  }
  count(n) {
    $('termold').hidden = !n;
    $('termold').textContent = n ? `${n} stopped` : '';
  }
  /** Opens again what you clicked, one after the other. */
  async carry(ids) {
    if (this.carrying) return;
    this.carrying = true;
    this.draw();
    let first = '',
      error = '';
    for (const id of ids) {
      const r = await this.ask('/carry', { id, ...this.space() });
      if (r.error) {
        error = r.error; // that one stays as it is, the others go on
        continue;
      }
      first ||= r.id;
    }
    this.carrying = false;
    if (first) await this.go(first);
    else this.draw();
    if (error) first ? this.page.say(error) : ($('wassaid').textContent = error);
  }
  /** What was said last, so that you know which one it is. */
  async last() {
    const id = this.at,
      r = await this.ask('/last', { id });
    if (this.at !== id || !this.open) return;
    if (r.error) return ($('wassaid').textContent = r.error);
    $('wastext').replaceChildren(...(r.messages.length ? r.messages.map((m) => el('p', '', el('b', '', m.who === 'you' ? 'You: ' : 'It: '), m.text)) : [el('p', '', 'There’s nothing to show.')]));
    $('waslast').hidden = true;
  }
  /** What stands in place of the screen of one that stopped. */
  gone(t) {
    const box = $('termwas');
    box.hidden = !t?.was;
    if (box.hidden) {
      this.wasFor = '';
      $('wastext').replaceChildren(); // nothing of it stays on the page
      return;
    }
    const { can, busy } = t.was,
      more = this.list.filter((x) => x.was?.can).length;
    if (this.wasFor !== t.id) {
      this.wasFor = t.id;
      $('wastext').replaceChildren();
      $('wassaid').textContent = '';
      $('waslast').hidden = !can;
    }
    $('wast').textContent = `${t.name} in ${t.folder} stopped when the office closed`;
    $('wasn').textContent = can
      ? `Your conversation is saved.${busy ? ' It was in the middle of something. Check what it did, then tell it to go on.' : ''}`
      : t.tool
        ? 'I can’t open its conversation from here. You can start it again in the same folder.'
        : 'What ran in it has ended. You can open a new one in the same folder.';
    $('wasgo').textContent = can ? 'Carry on' : t.tool ? 'Start it again' : 'Open a new one';
    $('wasall').hidden = !can || more < 2;
    $('wasall').textContent = `Carry on with all ${more}`;
    $('wasgo').disabled = $('wasall').disabled = $('wasoff').disabled = !!this.carrying;
  }
  hide() {
    $('wastext').replaceChildren();
    this.wasFor = '';
    $('term').hidden = true;
    $('termb').setAttribute('aria-expanded', false);
    document.body.classList.remove('terming');
    this.save();
    $('termb').focus({ preventScroll: true });
  }
  /** What can be started. */
  start() {
    const name = (tool, account) => `${tool}\n${account?.dir || ''}`,
      last = localStorage.getItem(place(WHO));
    const go = (tool, account) => async (e) => {
      if (this.starting) return;
      this.starting = true;
      const mine = e?.currentTarget;
      mine?.classList.add('going');
      $('termsaid').textContent = '';
      for (const b of $('termt').children) b.disabled = true;
      try {
        await run(tool, account);
      } finally {
        this.starting = false;
        mine?.classList.remove('going');
        for (const b of $('termt').children) b.disabled = false;
      }
    };
    const run = async (tool, account) => {
      const cwd = this.cwd || '~',
        task = tool ? $('termask').value.trim() : '',
        again = !!tool && $('termag').checked,
        later = $('termlater').checked,
        more = later || $('termcopy').checked || $('termalso').value || $('termthen').value,
        known = account || this.now.tools.find((t) => t.id === tool),
        // a task with words goes over the board, which sees when it's done. A tool that nobody shows can't be seen there
        board = tool && (more || (task && !again && known?.connected && tool !== 'agy'));
      const r = board
        ? await this.page.add({ tool, account: account?.dir, dir: cwd, text: task, start: !later, copy: $('termcopy').checked, also: $('termalso').value, then: $('termthen').value ? [{ tool: $('termthen').value, text: $('termthent').value }] : [] })
        : await this.ask('/open', { tool, account: account?.dir, cwd, task, again, ...this.space() });
      if (r.term) r.id = r.term;
      $('termsaid').textContent = r.error || '';
      if (r.ids) {
        for (const x of ['termlater', 'termcopy']) $(x).checked = false;
        for (const x of ['termalso', 'termthen']) $(x).value = '';
        this.ways();
        if (!r.id) $('termask').value = '';
        if (later) this.hide(), this.page.board();
      }
      if (!r.id) return;
      if (tool) $('termask').value = '';
      $('termag').checked = false;
      this.ways();
      if (task) this.waiting = r.id; // until its person walks in
      try {
        localStorage.setItem(place(KEY), JSON.stringify(recent(saved(), cwd)));
        localStorage.setItem(place(WHO), name(tool, account));
        mark(name(tool, account));
      } catch {
        // then it isn't remembered
      }
      this.go(r.id);
    };
    const mark = (who) => {
      for (const b of $('termt').children) {
        b.classList.toggle('last', b.dataset.who === who);
        b.title = b.dataset.who === who ? `${/Mac/.test(navigator.platform) ? 'Cmd' : 'Ctrl'}+Enter starts this one` : '';
      }
    };
    const card = (tool, a, title, small) => {
      const logo = el('span', 'tlogo', tool ? title[0] : ''),
        b = button('', go(tool, a), logo, el('b', '', title), el('small', '', small));
      logo.setAttribute('aria-hidden', true);
      if (!tool) logo.innerHTML = '<svg viewBox="0 0 24 24"><path d="m6 8 4 4-4 4M12.500 16h5.500"/></svg>';
      b.dataset.who = name(tool, a);
      return b;
    };
    $('termask').onkeydown = (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
      e.preventDefault();
      const b = $('termt').querySelector('.last');
      b ? b.click() : ($('termsaid').textContent = 'Choose who does it. Next time Ctrl+Enter starts the same one.');
    };
    $('termt').replaceChildren(
      ...(this.now.tools || []).flatMap((t) =>
        (t.accounts?.length ? t.accounts : [null]).map((a) =>
          card(t.id, a, a ? `${t.name}, ${a.name}` : t.name, (a || t).connected ? 'Shows in the office' : 'Works, but nobody shows it. Connect it in Settings'),
        ),
      ),
      card('', null, 'Just a terminal', 'Your own shell'),
    );
    mark(last);
    const can = (this.now.tools || []).filter((t) => t.connected && t.id !== 'agy');
    $('termmore').hidden = !can.length;
    for (const [id, none, word] of [['termalso', 'Second one', 'Also '], ['termthen', 'Hand over', 'Then ']]) {
      const was = $(id).value;
      $(id).replaceChildren(new Option(none, ''), ...can.map((t) => new Option(word + t.name, t.id)));
      $(id).value = can.some((t) => t.id === was) ? was : '';
    }
    // what doesn't go together switches the other off, instead of an error later
    const plain = () => {
        $('termlater').checked = $('termcopy').checked = false;
        $('termalso').value = $('termthen').value = '';
      },
      alone = () => ($('termag').checked = false);
    $('termag').onchange = () => ($('termag').checked && plain(), this.ways());
    $('termlater').onchange = $('termthen').onchange = () => (alone(), this.ways());
    $('termcopy').onchange = () => (alone(), $('termcopy').checked || ($('termalso').value = ''), this.ways());
    $('termalso').onchange = () => (alone(), $('termalso').value && ($('termcopy').checked = true), this.ways());
    const pinBtn = $('termpin');
    if (pinBtn) {
      pinBtn.onclick = () => {
        if (!this.cwd) return;
        const next = togglePin(pinned(), this.cwd);
        savePins(next);
        const on = next.includes(this.cwd);
        pinBtn.setAttribute('aria-pressed', on);
        pinBtn.title = on ? 'Unpin this folder' : 'Pin this folder';
        pinBtn.setAttribute('aria-label', pinBtn.title);
        this.page.say?.(on ? 'Folder pinned.' : 'Folder unpinned.', 2400);
        this.into(this.cwd, true);
      };
    }
    this.drawRecipes();
    this.ways();
    if (!this.cwd) this.into(pinned()[0] || saved()[0] || '~', true);
  }
  getPinned() {
    return pinned();
  }
  getRecent() {
    return saved();
  }
  /** Open terminal tabs for the Command Palette. */
  getTabs() {
    return this.list.map((t) => {
      const a = this.who.get(t.id),
        m = mood(a);
      return {
        id: t.id,
        name: t.name,
        folder: t.folder || '',
        was: !!t.was,
        need: m === 'need',
        status: t.was ? 'Stopped' : m === 'need' ? 'Needs you' : m === 'busy' ? 'Working' : m === 'done' ? 'Finished' : m === 'bad' ? 'Error' : t.tool ? 'Open' : 'Shell',
      };
    });
  }
  async taskAt(path) {
    await this.task();
    if (path) this.into(path, true);
  }
  drawRecipes() {
    const bar = $('termrec');
    if (!bar) return;
    const custom = loadRecipes();
    const chip = (r, isCustom) => {
      const wrap = el('span', `rchip${isCustom ? ' own' : ''}`);
      const b = button('rgo', () => {
        $('termask').value = r.text;
        if (typeof r.copy === 'boolean') $('termcopy').checked = r.copy;
        if (typeof r.later === 'boolean') $('termlater').checked = r.later;
        this.ways();
        $('termask').focus();
      }, r.label);
      b.title = r.text;
      wrap.append(b);
      if (isCustom) {
        const x = button('rx', (e) => {
          e.stopPropagation();
          saveRecipes(loadRecipes().filter((q) => q.id !== r.id));
          this.drawRecipes();
        }, '×');
        x.setAttribute('aria-label', `Remove recipe ${r.label}`);
        wrap.append(x);
      }
      return wrap;
    };
    const add = button('radd', () => {
      const text = $('termask').value.trim();
      if (!text) return this.page.say?.('Write a prompt first, then save it as a recipe.', 2800);
      const list = loadRecipes();
      const label = makeRecipeLabel(text);
      const item = { id: `r${Date.now().toString(36)}`, label, text, copy: $('termcopy').checked, later: $('termlater').checked };
      saveRecipes([item, ...list.filter((q) => q.text !== text)]);
      this.drawRecipes();
      this.page.say?.(`Saved recipe: ${label}`, 2400);
    }, '+ Save');
    add.id = 'termrecs';
    add.title = 'Save the current prompt as a reusable recipe';
    bar.replaceChildren(...custom.map((r) => chip(r, true)), ...DEFAULT_RECIPES.map((r) => chip(r, false)), add);
  }
  /** Shows which ways to start are chosen, and says in words what will happen. */
  ways() {
    const on = (id) => ($(id).type === 'checkbox' ? $(id).checked : $(id).value),
      name = (id) => $(id).selectedOptions[0]?.text.replace(/^(Also|Then) /, ''),
      say = [];
    for (const id of ['termag', 'termlater', 'termcopy', 'termalso', 'termthen']) $(id).parentNode.classList.toggle('on', !!on(id));
    if (on('termag')) say.push('Goes on with the last session in this folder.');
    if (on('termlater')) say.push('Waits on the board until you start it.');
    if (on('termalso')) say.push(`${name('termalso')} gets the same task. Each works in its own copy.`);
    else if (on('termcopy')) say.push(on('termlater') || on('termthen') ? 'It gets a copy from the last commit.' : 'Works in a copy that begins at the last commit. Its changes stay apart until you bring them in.');
    if (on('termthen')) say.push(`Then ${name('termthen')} does what the second field says.`);
    $('termway').textContent = say.join(' ') || 'Starts right away, in this folder.';
    $('termthent').hidden = !on('termthen');
    $('termwhos').textContent = on('termlater') ? 'Click one to put it on the board' : 'Click one to start';
  }
  /** What the field says: a path, or words to search for. Returns whether it's a folder that is there. */
  async look(text) {
    const t = text.trim(),
      n = (this.asked = (this.asked || 0) + 1);
    if (!t) return this.into(this.cwd || '~', true), true;
    if (/^(~|[\\/]|[a-z]:)/i.test(t)) {
      const r = await this.ask(`/folders?at=${encodeURIComponent(t)}`);
      if (n !== this.asked || r.error) return false;
      if (!r.half) return this.show1(r), true;
      this.rows(r.list, 'No folder there begins like that.');
      return false;
    }
    if (!$('termd').querySelector('button')) this.rows([], 'Searching…');
    const r = await this.ask(`/folders?find=${encodeURIComponent(t)}`);
    if (n !== this.asked || r.error) return false;
    this.rows(r.list, 'No folder with that name in your own files. Click through the folders instead, or type its path.', true);
    return false;
  }
  /** Goes into a folder. It's the chosen one from then on. fresh: the ones used last show too. */
  async into(path, fresh) {
    const n = (this.asked = (this.asked || 0) + 1);
    let r = await this.ask(`/folders?at=${encodeURIComponent(path)}`);
    if (!r.error && r.half && path !== '~') r = await this.ask('/folders?at=~'); // it was moved or deleted
    if (n !== this.asked || r.error) return;
    $('termf').value = '';
    this.show1(r, fresh && saved().filter((x) => x !== r.at));
  }
  show1(r, last) {
    this.cwd = r.at;
    const parts = r.at.split(/[\\/]/),
      sep = r.at.includes('\\') ? '\\' : '/',
      crumbs = [];
    parts.forEach((x, i) => {
      if (!x && i) return;
      const to = parts.slice(0, i + 1).join(sep) + (i === 0 && x !== '~' ? sep : '');
      crumbs.push(el('span', '', i ? '›' : ''), button('', () => this.into(to), x === '~' ? 'Home' : x || 'Computer'));
    });
    if (parts[0] === '~') crumbs.unshift(button('', () => this.into(/^[a-z]:/i.test(r.up) ? r.up : '/'), 'Computer'), el('span', '', '›'));
    $('termc').replaceChildren(...crumbs);
    $('termin').textContent = r.at === '~' ? 'your home folder' : parts.filter(Boolean).at(-1) || 'Computer';
    $('termin').title = r.at;
    const pins = pinned();
    const isPin = pins.includes(r.at);
    const pinBtn = $('termpin');
    if (pinBtn) {
      pinBtn.setAttribute('aria-pressed', isPin);
      pinBtn.title = isPin ? 'Unpin this folder' : 'Pin this folder';
      pinBtn.setAttribute('aria-label', pinBtn.title);
    }
    $('termc').scrollLeft = 1e4; // a long path shows its end
    this.rows(r.list, 'No folders in here.');
    const showPins = pins.filter((x) => x !== r.at);
    const showLast = (last || []).filter((x) => !pins.includes(x) && x !== r.at);
    const pre = [];
    if (showPins.length) pre.push(el('h3', '', 'Pinned'), ...showPins.map((x) => this.row({ name: x === '~' ? 'Home' : x.split(/[\\/]/).filter(Boolean).pop() || x, path: x }, true)));
    if (showLast.length) pre.push(el('h3', '', 'Used last'), ...showLast.map((x) => this.row({ name: x === '~' ? 'Home' : x.split(/[\\/]/).filter(Boolean).pop() || x, path: x }, true)));
    if (pre.length) $('termd').prepend(...pre, el('h3', '', r.at === '~' ? 'Your folders' : 'In this folder'));
    this.fresh();
  }
  /** What is new in the list comes in one after the other. */
  fresh() {
    const d = $('termd');
    [...d.children].slice(0, 11).forEach((x, i) => x.style.setProperty('--n', i));
    d.classList.remove('fresh');
    void d.offsetWidth;
    d.classList.add('fresh');
  }
  row(x, where) {
    const isPin = pinned().includes(x.path);
    const b = button('fgo', () => this.into(x.path), el('span', '', x.name), el('small', '', where ? x.path.replace(/[\\/][^\\/]*$/, '') || '/' : x.project ? 'Project' : ''));
    b.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.500 6.500h6l2 2h9v10h-17z"/></svg>');
    b.title = x.path;
    const star = button(`fpin${isPin ? ' on' : ''}`, (e) => {
      e.stopPropagation();
      const next = togglePin(pinned(), x.path);
      savePins(next);
      this.into(this.cwd || '~', true);
    });
    star.setAttribute('aria-pressed', isPin);
    star.setAttribute('aria-label', isPin ? `Unpin ${x.name}` : `Pin ${x.name}`);
    star.title = isPin ? 'Unpin folder' : 'Pin folder';
    star.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.8 2.5 5.1 5.6.8-4.1 4 1 5.6L12 16.6 7 19.3l1-5.6-4.1-4 5.6-.8z"/></svg>';
    return el('div', 'frow', b, star);
  }
  rows(list, none, where) {
    $('termd').replaceChildren(...(list.length ? list.map((x) => this.row(x, where)) : [el('p', 'soft', none)]));
    $('termd').scrollTop = 0;
    this.fresh();
  }
  /** The terminals of this office, as they come. One connection for all of them. */
  async watch() {
    this.stream = true;
    try {
      const r = await call('api/terminal/stream', { headers: { 'x-office-key': this.page.key() || '' }, cache: 'no-store' });
      if (!r.ok) throw 0;
      const from = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { done, value } = await from.read();
        if (done) break;
        const l = (rest + value).split('\n\n');
        rest = l.pop();
        for (const m of l) if (m.startsWith('data: ')) await this.take(JSON.parse(m.slice(6)));
      }
    } catch {
      // below
    }
    this.stream = false;
    if (!this.open) return;
    setTimeout(async () => {
      if (this.stream || !this.open) return;
      const r = await this.ask();
      if (r.error) {
        this.list = [];
        $('termno').textContent = r.error;
        $('termno').hidden = false;
        $('termgo').hidden = true;
        this.go('');
        this.clear();
        await this.page.lost?.();
        if (!this.page.key()) return; // this window can only watch now
      } else if (!$('termno').hidden) return this.show();
      this.watch();
    }, 1500);
  }
  /** Nothing that a terminal showed stays in the page. */
  clear() {
    for (const v of this.views.values()) {
      this.flat(v);
      v.term.dispose();
      v.box.remove();
    }
    this.views.clear();
    this.panes = [];
  }
  async take(m) {
    if (m.conf) return this.heard(m.conf);
    if (m.list) {
      this.list = this.sortList(m.list);
      this.count(m.list.filter((t) => t.was).length);
      for (const [id, v] of this.views)
        if (!m.list.some((t) => t.id === id)) {
          this.flat(v);
          v.term.dispose();
          v.box.remove();
          this.views.delete(id);
        }
      if (this.panes.some((x) => !m.list.some((t) => t.id === x))) {
        this.panes = this.panes.filter((x) => m.list.some((t) => t.id === x));
        if (this.panes.length && !this.panes.includes(this.at) && this.at) return this.go(this.panes[0]);
        this.place();
      }
      if (this.at && !m.list.some((t) => t.id === this.at)) this.go(m.list.at(-1)?.id || '');
      else this.draw();
      return;
    }
    const v = await this.view(m.id);
    if (!m.first) return v.term.write(bytes(m.d));
    // what was shown before. Questions that programs asked the terminal then must not be answered again
    v.still = true;
    v.term.reset();
    v.term.write(bytes(m.d), () => {
      v.still = false;
      this.fit(true);
    });
  }
  /** The screen of one terminal, made when it's first needed. */
  async view(id) {
    if (this.views.has(id)) return this.views.get(id);
    // the letters first: xterm measures them once, when it starts
    this.lib ||= Promise.all([import('../vendor/xterm/xterm.mjs'), import('../vendor/xterm/addon-fit.mjs'), import('../vendor/xterm/addon-search.mjs'), import('../vendor/xterm/addon-web-links.mjs'), import('../vendor/xterm/addon-unicode-graphemes.mjs'), document.fonts.load(`700 13px ${FONT}`).catch(() => {})]);
    const [X, F, S, L, U] = await this.lib;
    if (this.views.has(id)) return this.views.get(id);
    const box = el('div', 'tscreen'),
      term = new X.Terminal({
        ...this.options(),
        cursorWidth: 2,
        minimumContrastRatio: 4.5, // some tools choose colours for another background
        allowProposedApi: true, // marks what a search finds
        windowOptions: { getWinSizePixels: true, getCellSizePixels: true, getWinSizeChars: true },
        linkHandler: { allowNonHttpProtocols: true, activate: (e, url) => this.follow(e, url, true), hover: (e, url) => this.hint(url, true), leave: () => this.hint('') },
      }),
      fit = new F.FitAddon(),
      find = new S.SearchAddon(),
      v = { id, term, fit, find, box, still: false, keys: new Keys(), title: '', rang: false };
    this.views.set(id, v);
    box.hidden = !this.panes.includes(id);
    $('termv').append(box);
    term.loadAddon(fit);
    term.loadAddon(find);
    term.loadAddon(new U.UnicodeGraphemesAddon()); // how wide emoji are, as in other terminals
    term.loadAddon(new L.WebLinksAddon((e, url) => this.follow(e, url), { hover: (e, url) => this.hint(url), leave: () => this.hint('') }));
    find.onDidChangeResults(({ resultIndex: i, resultCount: n }) => id === this.at && ($('termfn').textContent = !$('termfi').value ? '' : n ? `${i + 1 || '?'} of ${n}` : 'Nothing found'));
    term.open(box);
    this.catches(id, box, term);
    this.speaks(v);
    box.addEventListener('contextmenu', (e) => this.menu(e, v), true);
    this.finds(v);
    // a shell or a tool may choose its own background. xterm paints it after this, and the frame follows
    for (const n of [11, 111]) term.parser.registerOscHandler(n, () => (setTimeout(() => this.tint(), 60), false));
    box.addEventListener('focusin', () => this.at !== id && this.panes.includes(id) && this.go(id));
    const low = el('button', 'tlow', 'Latest');
    low.type = 'button';
    low.hidden = true;
    low.onclick = () => (term.scrollToBottom(), term.focus());
    box.append(low);
    term.onRender(() => {
      const b = term.buffer.active;
      low.hidden = b.viewportY >= b.baseY;
    });
    // copy what was marked, when you want that: after the mouse, wherever it was let go
    box.addEventListener('pointerdown', (e) => {
      if (e.button || !this.looks().copy) return;
      const was = term.getSelection();
      addEventListener('pointerup', () => setTimeout(() => term.getSelection() && term.getSelection() !== was && navigator.clipboard?.writeText(term.getSelection()).catch(() => this.page.say("The browser didn't allow copying."))), { once: true });
    });
    term.onData((d) => v.still || this.write(id, d));
    term.onKey(() => box.classList.add('typing')); // the mouse is in the way while you type
    box.addEventListener('pointermove', () => box.classList.remove('typing'));
    term.onBinary((d) => v.still || this.write(id, d));
    term.onResize(({ cols, rows }) => this.ask('/size', { id, cols, rows }));
    term.attachCustomKeyEventHandler((e) => {
      const cmd = (e.ctrlKey || e.metaKey) && !e.altKey,
        k = e.key.toLowerCase();
      if (this.key(e, cmd, k)) {
        e.preventDefault();
        return false;
      }
      if (cmd && k === 'c' && (e.shiftKey || term.hasSelection())) {
        if (e.type === 'keydown' && term.hasSelection()) {
          navigator.clipboard?.writeText(term.getSelection()).catch(() => this.page.say("The browser didn't allow copying."));
          term.clearSelection();
        }
        e.preventDefault();
        return false;
      }
      if (cmd && k === 'v') return false; // the browser pastes
      if (e.shiftKey && k === 'insert') return false; // so it does here
      const s = v.keys.now(term.buffer.active.type) ? coded(e) : e.ctrlKey && !e.altKey && (k === '/' || k === '_') ? '\x1f' : '';
      if (s) {
        e.preventDefault();
        if (e.type === 'keydown') term.input(s);
        return false;
      }
      return true;
    });
    // a picture can't be typed, but tools such as Claude Code fetch it themselves when they get Ctrl+V
    box.addEventListener(
      'paste',
      (e) => {
        if (e.clipboardData && !e.clipboardData.getData('text') && e.clipboardData.files.length) {
          e.preventDefault();
          e.stopPropagation();
          this.write(id, '\x16');
        }
      },
      true,
    );
    setTimeout(() => this.tint(), 60);
    return v;
  }
  /** What a program says to the terminal itself, and not to you. Nothing is answered or copied when old output is only shown again. */
  speaks(v) {
    const { term, keys } = v,
      p = term.parser,
      screen = () => term.buffer.active.type,
      say = (s) => v.still || this.write(v.id, s),
      n = (x) => (Array.isArray(x[0]) ? x[0][0] : x[0]) || 0;
    p.registerCsiHandler({ prefix: '>', final: 'u' }, (x) => (keys.push(screen(), n(x)), true));
    p.registerCsiHandler({ prefix: '<', final: 'u' }, (x) => (keys.pop(screen(), n(x)), true));
    p.registerCsiHandler({ prefix: '=', final: 'u' }, (x) => (keys.set(screen(), n(x), x[1] || 1), true));
    p.registerCsiHandler({ prefix: '?', final: 'u' }, () => (say(`\x1b[?${keys.now(screen())}u`), true));
    p.registerCsiHandler({ prefix: '>', final: 'q' }, () => (say('\x1bP>|xterm.js(6.0.0)\x1b\\'), true));
    p.registerCsiHandler({ prefix: '?', final: 'n' }, (x) => n(x) === 996 && (say(`\x1b[?997;${coloursOf(this.looks()).light ? 2 : 1}n`), true));
    p.registerEscHandler({ final: 'c' }, () => (keys.reset(), false));
    // a program may copy for you, as in other terminals, while you look at it. It never gets to read what you copied
    p.registerOscHandler(52, (d) => {
      const s = d.slice(d.indexOf(';') + 1);
      if (v.still || !s || s === '?' || s.length > 1.4e6 || v.box.hidden || !document.hasFocus()) return true;
      try {
        navigator.clipboard?.writeText(new TextDecoder().decode(bytes(s))).then(() => this.page.say('Copied by the program in the terminal.'), () => {});
      } catch {
        // not what it should be
      }
      return true;
    });
    const ring = () => {
      if (v.still || (!v.box.hidden && this.open && document.hasFocus())) return;
      v.rang = true;
      this.draw();
    };
    term.onBell(ring);
    for (const c of [9, 777]) p.registerOscHandler(c, (d) => (/^4;/.test(d) || ring(), true)); // a notification. Its words stay here
    term.onTitleChange((t) => {
      v.title = t.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 200);
      this.titled ||= setTimeout(() => ((this.titled = 0), this.draw()), 200);
    });
  }
  /** Names of files in what is shown, such as "site/js/terminal.js:12", open with Ctrl+click. Only those that are really there. */
  finds(v) {
    const { term } = v;
    term.registerLinkProvider({
      provideLinks: async (y, done) => {
        const l = term.buffer.active.getLine(y - 1),
          at = []; // the column of each letter: some take two
        let line = '';
        for (let x = 0; l && x < l.length; x++) {
          const c = l.getCell(x);
          if (!c.getWidth()) continue;
          const s = c.getChars() || ' ';
          for (let i = 0; i < s.length; i++) at.push(x);
          line += s;
        }
        const w = maybeFiles(line),
          r = w.length ? await this.ask('/files', { id: v.id, words: w.map((x) => x.text) }) : {},
          hits = w.flatMap(({ at: i, text }, k) => (r.list?.[k] ? [{ i, text, url: r.list[k] }] : []));
        done(
          hits.length
            ? hits.map(({ i, text, url }) => ({
                range: { start: { x: at[i] + 1, y }, end: { x: at[i + text.length - 1] + 1, y } },
                text,
                activate: (e) => (e.ctrlKey || e.metaKey) && this.follow(e, url),
                hover: () => this.hint(url, false, true),
                leave: () => this.hint(''),
              }))
            : undefined,
        );
      },
    });
  }
  /** The right mouse button. A program that uses the mouse gets it, and with Shift you do. */
  menu(e, v) {
    e.preventDefault();
    if (v.term.modes.mouseTrackingMode !== 'none' && !e.shiftKey) return;
    e.stopPropagation();
    if (this.at !== v.id) this.go(v.id);
    const box = $('termmenu'),
      { term } = v,
      url = this.link,
      marked = term.getSelection(),
      copy = (s) => navigator.clipboard?.writeText(s).catch(() => this.page.say("The browser didn't allow copying.")),
      shut = () => {
        box.hidden = true;
        for (const t of ['pointerdown', 'keydown', 'blur', 'wheel']) removeEventListener(t, away, true);
      },
      away = (x) => {
        if (x.type === 'keydown' && ['ArrowUp', 'ArrowDown'].includes(x.key)) {
          const l = [...box.children],
            i = l.indexOf(document.activeElement);
          x.preventDefault();
          x.stopPropagation();
          return l.at((i + (x.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length).focus();
        }
        if (x.type === 'keydown' ? x.key !== 'Escape' && x.key !== 'Tab' : x.target instanceof Node && box.contains(x.target)) return;
        if (x.type === 'keydown') (x.preventDefault(), x.stopPropagation(), term.focus());
        shut();
      },
      item = (name, keys, fn) => button('', () => (shut(), term.focus(), fn()), name, keys && el('small', '', keys));
    box.replaceChildren(
      ...[
        url && item('Open link', '', () => this.web(url)),
        url && item('Copy link', '', () => copy(readable(url))),
        marked && item('Copy', 'Ctrl+Shift+C', () => (copy(marked), term.clearSelection())),
        item('Paste', 'Ctrl+V', () => this.paste(v)),
        item('Select all', 'Ctrl+Shift+A', () => term.selectAll()),
        item('Find', 'Ctrl+Shift+F', () => this.finding(true)),
        item('Clear what is above', '', () => term.clear()),
        item(this.panes.length > 1 ? 'Show only this one' : 'Two next to each other', 'Ctrl+Shift+O', () => this.split()),
      ].filter(Boolean),
    );
    box.hidden = false;
    box.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(e.clientY, innerHeight - box.offsetHeight - 8))}px`;
    box.firstElementChild.focus({ preventScroll: true });
    for (const t of ['pointerdown', 'keydown', 'blur', 'wheel']) addEventListener(t, away, true);
  }
  async paste(v) {
    try {
      const l = await navigator.clipboard.read();
      if (!l.some((x) => x.types.includes('text/plain'))) return l.some((x) => x.types.some((t) => t.startsWith('image/'))) && this.write(v.id, '\x16'); // see "paste" above
      v.term.paste(await navigator.clipboard.readText());
    } catch {
      this.page.say('The browser didn’t allow that. Press Ctrl+V.');
    }
  }
  /** Files and words that you drag onto a terminal. A file is copied for it, and the place of the copy is typed. Nothing is sent. */
  catches(id, box, term) {
    const has = (e) => ['Files', 'text/plain'].some((x) => e.dataTransfer?.types.includes(x)),
      off = () => box.classList.remove('drop');
    box.addEventListener('dragover', (e) => {
      if (!has(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      box.classList.add('drop');
    });
    box.addEventListener('dragleave', (e) => box.contains(e.relatedTarget) || off());
    box.addEventListener('drop', async (e) => {
      off();
      if (!has(e)) return;
      e.preventDefault();
      const all = [...e.dataTransfer.items].filter((x) => x.kind === 'file').map((x) => ({ folder: x.webkitGetAsEntry?.()?.isDirectory, file: x.getAsFile() })),
        uris = (e.dataTransfer.getData('text/uri-list') || '')
          .split(/\r?\n/)
          .filter((l) => l && !l.startsWith('#'))
          .filter((l) => /^file:/i.test(l))
          .map((l) => readable(l.trim()))
          .filter((p) => p && !/^file:/i.test(p)),
        words = e.dataTransfer.getData('text/plain');
      this.go(id);
      if (!all.length) return words && term.paste(words);
      if (all.some((x) => x.folder) && uris.length) {
        term.paste(`${uris.map(quoted).join(' ')} `);
        term.focus();
        return;
      }
      for (const { folder, file } of all) {
        if (folder || !file) {
          this.page.say('The browser doesn’t say where this folder is. Copy its path and paste it here.');
          continue;
        }
        if (file.size > 5e6) this.page.say(`Copying ${file.name}…`);
        const r = await this.ask(`/drop?id=${encodeURIComponent(id)}&name=${encodeURIComponent(file.name)}`, file);
        if (r.error) this.page.say(r.error);
        else if (this.views.get(id)?.term === term) term.paste(`${r.text} `);
      }
      term.focus();
    });
  }
  /**
   * Lines taller or wider than the letters leave gaps in tables and coloured labels, because those are letters too. The graphics card draws
   * them as shapes that fill their place. Only for such a look and what you see: a browser allows few pictures of that kind, and the room is one.
   */
  async shapes(v) {
    const l = this.looks(),
      want = () => !v.box.hidden && this.views.get(v.id) === v && (l.line > 1 || l.spacing > 0);
    if (!want()) return this.flat(v);
    if (v.gl || v.making) return;
    v.making = true;
    try {
      const { WebglAddon } = await import('../vendor/xterm/addon-webgl.mjs');
      if (!want()) return;
      const gl = new WebglAddon();
      gl.onContextLoss(() => v.gl === gl && this.flat(v));
      v.term.loadAddon(gl);
      v.gl = gl;
      this.fit();
    } catch {
      // no graphics card for it: letters, as before
    } finally {
      v.making = false;
    }
  }
  /** Back to letters, and the graphics card gets its memory back at once. */
  flat(v) {
    if (!v.gl) return;
    const l = [...v.box.querySelectorAll('.xterm-screen canvas')].map((c) => c.getContext('webgl2'));
    v.gl.dispose();
    v.gl = null;
    for (const c of l) c?.getExtension('WEBGL_lose_context')?.loseContext();
    if (!v.box.hidden && this.views.get(v.id) === v) this.fit();
  }
  /** Keys go out one after the other, however long each takes. */
  write(id, d) {
    const had = this.text.has(id);
    this.text.set(id, (this.text.get(id) || '') + d);
    if (had) return;
    this.queue = this.queue.then(async () => {
      const all = this.text.get(id);
      this.text.delete(id);
      for (let i = 0; i < all.length; i += 1e5) {
        const r = await this.ask('/write', { id, text: all.slice(i, i + 1e5) });
        if (r.error) return this.page.say(r.error);
      }
    });
  }
  space() {
    // while you choose, the screen has no size yet: it gets the whole room under the tabs
    const v = $('termv').clientWidth ? $('termv') : { clientWidth: $('term').clientWidth, clientHeight: $('term').clientHeight - 90 };
    const l = this.looks(),
      k = l.size / 13;
    return { cols: Math.max(20, Math.floor((v.clientWidth - 24) / (7.85 * k + l.spacing))), rows: Math.max(5, Math.floor((v.clientHeight - 16) / 16 / k / l.line)) };
  }
  /** again: it was drawn for another size, so whatever runs in it should draw itself afresh. */
  fit(again) {
    if (!this.open) return;
    for (const id of this.panes) {
      const v = this.views.get(id);
      if (!v || v.box.hidden) continue;
      const { cols, rows } = v.term;
      v.fit.fit();
      if (again && v.term.cols === cols && v.term.rows === rows && rows > 6)
        this.ask('/size', { id, cols, rows: rows - 1 }).then(() => this.ask('/size', { id, cols: v.term.cols, rows: v.term.rows }));
    }
  }
  async go(id) {
    if (id !== this.at) this.finding(false);
    if (this.list.find((t) => t.id === id)?.was) this.panes = [];
    else if (id) this.panes = beside(this.panes.filter((x) => this.list.some((t) => t.id === x) || x === id), this.at, id);
    this.at = id;
    this.sure = false;
    if (this.views.has(id)) this.views.get(id).rang = false;
    this.draw();
    const t = this.list.find((x) => x.id === id);
    if (!id || t?.was) return;
    const v = await this.view(id);
    if (this.at !== id) return;
    this.place();
    v.term.focus();
  }
  /** Puts the ones you see where they belong. */
  place() {
    for (const [k, x] of this.views) {
      x.box.hidden = !this.panes.includes(k);
      x.box.style.order = this.panes.indexOf(k);
      x.box.classList.toggle('at', k === this.at);
      this.shapes(x);
    }
    $('termv').classList.toggle('two', this.panes.length > 1);
    this.fit();
  }
  /** Two next to each other: the one you were in before, or a new shell in the same folder. Again: only this one. */
  async split() {
    if (this.splitting) return;
    this.splitting = true;
    try {
      await this.half();
    } finally {
      this.splitting = false;
    }
  }
  async half() {
    const t = this.list.find((x) => x.id === this.at);
    if (!t) return;
    if (this.panes.length > 1) {
      this.panes = [this.at];
      this.place();
      this.draw();
      return this.views.get(this.at)?.term.focus();
    }
    let other = this.list.findLast((x) => x.id !== t.id && !x.over && !x.was)?.id;
    if (!other) {
      const r = await this.ask('/open', { cwd: t.dir, ...this.space() });
      if (r.error) return this.page.say(r.error);
      other = r.id;
    }
    this.panes = [t.id, other];
    await this.view(other);
    this.go(other);
  }
  /** Keys that are for the window around it. Returns whether it was one. */
  key(e, cmd, k) {
    const down = e.type === 'keydown';
    if (cmd && e.shiftKey && k === 'f') return down && this.finding(true), true;
    if (cmd && ['+', '=', '-', '0'].includes(k)) {
      if (down) this.size(k === '0' ? 0 : k === '-' ? -1 : 1);
      return true;
    }
    const term = this.views.get(this.at)?.term,
      s = shortcut(e, { tabs: this.list.length, two: this.panes.length > 1, marked: !!term?.hasSelection() });
    if (!s) return false;
    if (down && (!e.repeat || ['tab', 'mark'].includes(s[0]))) this.does(...s);
    return true;
  }
  does(what, n) {
    const term = this.views.get(this.at)?.term,
      l = this.list;
    if (what === 'tab') return l.length > 1 && this.go(l.at((l.findIndex((t) => t.id === this.at) + n) % l.length).id);
    if (what === 'go') return l[n - 1] && this.go(l[n - 1].id);
    if (what === 'half') return this.panes.length > 1 && this.go(this.panes[n < 0 ? 0 : 1]);
    if (what === 'new') return $('termnew').click();
    if (what === 'end') return this.end();
    if (what === 'split') return this.split();
    if (what === 'large') return $('termbig').click();
    if (what === 'all') return term?.selectAll();
    if (what === 'top') return term?.scrollToTop();
    if (what === 'bottom') return term?.scrollToBottom();
    if (what === 'copy') return term?.hasSelection() && navigator.clipboard?.writeText(term.getSelection()).then(() => term.clearSelection(), () => this.page.say("The browser didn't allow copying."));
    if (what === 'mark') {
      const { start, end } = term.getSelectionPosition(),
        from = start.y * term.cols + start.x,
        by = { left: -1, right: 1, up: -term.cols, down: term.cols }[n],
        length = Math.max(1, end.y * term.cols + end.x - from + by);
      term.select(start.x, start.y, length);
    }
  }
  /** The row above the screen, the edge you can drag, and what Settings has for it. */
  tools() {
    const box = $('term'),
      grip = $('termgrip'),
      keep = () => keepLook(this.look_),
      tall = (h) => {
        this.look_.height = h && Math.min(Math.max(180, innerHeight - 300), Math.max(180, Math.round(h)));
        this.dress();
      };
    // Ctrl and the wheel change the letters. Over the whole terminal, so that the browser never enlarges the page instead
    let turned = 0,
      last = 0;
    box.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        e.stopPropagation(); // nothing scrolls meanwhile
        if ($('termv').hidden) return;
        if (e.timeStamp - last > 400 || turned * e.deltaY < 0) turned = 0;
        last = e.timeStamp;
        turned += e.deltaMode ? e.deltaY * 40 : e.deltaY; // a wheel sends about 100 at once, two fingers many small ones
        if (Math.abs(turned) < 40) return;
        this.size(turned < 0 ? 1 : -1);
        turned = 0;
      },
      { passive: false, capture: true },
    );
    $('termsplit').onclick = () => this.split();
    $('termfind').onclick = () => this.finding($('termfb').hidden);
    $('termfb').onsubmit = (e) => (e.preventDefault(), this.seek(1));
    $('termfi').oninput = () => this.seek(0);
    $('termfi').onkeydown = (e) => {
      if (e.key === 'Escape') this.finding(false);
      else if (e.key === 'Enter') this.seek(e.shiftKey ? -1 : 1);
      else return;
      e.preventDefault();
    };
    $('termfp').onclick = () => this.seek(-1);
    $('termfx').onclick = () => this.finding(false);
    grip.onmousedown = (e) => e.preventDefault(); // otherwise the browser starts to drag the tab that's under the edge
    grip.onpointerdown = (e) => {
      const from = box.offsetHeight,
        y = e.clientY;
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove = (m) => tall(from + y - m.clientY);
      grip.onpointerup = grip.onpointercancel = () => {
        grip.onpointermove = null;
        keep();
      };
    };
    grip.ondblclick = () => (tall(0), keep());
    grip.onkeydown = (e) => {
      const d = { ArrowUp: 40, ArrowDown: -40 }[e.key];
      if (!d) return;
      e.preventDefault();
      tall(box.offsetHeight + d);
      keep();
    };
    this.dress();
  }
  /** The frame has the background of the terminal in front, whoever chose it. */
  tint() {
    const t = coloursOf(this.looks()),
      s = $('term').style,
      box = this.views.get(this.at)?.box;
    let c = t.colours.background,
      light = t.light;
    for (const e of box?.querySelectorAll('.xterm-viewport,.xterm-scrollable-element') || []) {
      const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(getComputedStyle(e).backgroundColor);
      if (!m) continue;
      c = m[0];
      light = 0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3] > 140;
    }
    s.setProperty('--tbg', c);
    s.setProperty('--tscheme', light ? 'light' : 'dark');
  }
  /** What counts: the settings file first, then what you chose on the page. */
  looks() {
    const own = this.look_,
      f = this.conf?.look || {};
    return cleanLook({ ...own, ...f, colours: { ...own.colours, ...f.colours }, ...(this.zoom && f.size ? { size: this.zoom } : {}) });
  }
  /** The fonts for a look, the wanted one first. A name can end with how bold it is, but the browser looks for the family. */
  letters({ font }) {
    const [, family, bold] = /^(.*?)( bold)?$/i.exec(font),
      own = font ? [...new Set([font, family])].filter(Boolean).map((x) => `"${x}"`) : [];
    return { own, family: `${own.map((x) => `${x},`).join('')}${FONT},ui-monospace,"Cascadia Mono","SF Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace`, weight: !font || bold ? 700 : 400 }; // the one that comes along is bold
  }
  options() {
    const l = this.looks(),
      { family, weight } = this.letters(l);
    return {
      fontFamily: family,
      fontWeight: weight,
      fontWeightBold: 700,
      fontSize: l.size,
      lineHeight: l.line, // more than 1 leaves gaps in pictures made of block letters
      letterSpacing: l.spacing,
      scrollback: l.history,
      cursorBlink: l.blink && !matchMedia('(prefers-reduced-motion:reduce)').matches,
      cursorStyle: l.cursor,
      theme: coloursOf(l).colours,
    };
  }
  /** Something chosen in Settings. */
  choose(x) {
    this.look_ = cleanLook({ ...this.look_, ...x });
    keepLook(this.look_);
    this.dress();
  }
  /** What the office says about the settings file. */
  heard(c) {
    if (!c || JSON.stringify(c) === JSON.stringify(this.conf)) return;
    if (c.look?.size !== this.conf?.look?.size) this.zoom = 0;
    this.conf = c;
    this.dress();
  }
  /** Brings colours, letters and height up to date everywhere. */
  dress() {
    const l = this.look_;
    l.height ? document.body.style.setProperty('--th', `clamp(180px,${l.height}px,max(180px,100vh - 300px))`) : document.body.style.removeProperty('--th');
    const o = this.options(),
      mark = JSON.stringify(o);
    if (mark !== this.worn) for (const v of this.views.values()) Object.assign(v.term.options, o);
    this.worn = mark;
    for (const v of this.views.values()) this.shapes(v);
    this.dressed?.();
    this.tint();
    setTimeout(() => this.tint(), 60); // xterm paints a little later
    this.fit();
  }
  /** by: a step up or down, 0 for the usual size. When the file decides the size, only until the page closes. */
  size(by) {
    const now = this.looks().size,
      to = by > 0 ? (SIZES.find((n) => n > now) ?? now) : (SIZES.findLast((n) => n < now) ?? now);
    if (!this.conf?.look?.size) return this.choose({ size: by ? to : 13 });
    this.zoom = by ? to : 0;
    this.dress();
  }
  finding(on) {
    const v = this.views.get(this.at);
    if (on && !v) return;
    const was = !$('termfb').hidden;
    $('termfb').hidden = !on;
    $('termfind').setAttribute('aria-pressed', !!on);
    if (on) {
      const s = v.term.getSelection();
      if (s && !s.includes('\n')) $('termfi').value = s;
      $('termfi').focus();
      $('termfi').select();
      this.seek(0);
    } else if (was) {
      v?.find.clearDecorations();
      $('termfn').textContent = '';
      v?.term.focus();
    }
  }
  /** 1: the next one, -1: the one before, 0: while you type. */
  seek(way) {
    const f = this.views.get(this.at)?.find,
      text = $('termfi').value;
    if (!f) return;
    if (!text) return f.clearDecorations(), ($('termfn').textContent = '');
    const o = { incremental: !way, decorations: { matchBackground: '#7a5a1e', activeMatchBackground: '#ffb050', matchOverviewRuler: '#ffb050', activeMatchColorOverviewRuler: '#ffffff' } };
    way < 0 ? f.findPrevious(text, o) : f.findNext(text, o);
  }
  /** A click opens an address that is written there. Words over an address can say anything, so then you see first where they lead. */
  follow(e, url, words) {
    if (!/^(https?|file):\/\//i.test(url) || this.views.get(this.at)?.term.hasSelection()) return; // you were marking text
    const box = $('termlink');
    box.hidden = true;
    if (!words || e.ctrlKey || e.metaKey) return this.web(url);
    $('termlinkt').textContent = readable(url);
    const back = () => this.views.get(this.at)?.term.focus(); // you go on typing
    $('termlinko').onclick = () => ((box.hidden = true), back(), this.web(url));
    $('termlinkc').onclick = () => {
      box.hidden = true;
      back();
      navigator.clipboard?.writeText(readable(url)).then(() => this.page.say('Copied.'), () => this.page.say("The browser didn't allow copying."));
    };
    box.hidden = false;
    box.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(e.clientY + 14, innerHeight - box.offsetHeight - 8))}px`;
    const away = (x) => {
      if (x.type === 'keydown' ? x.key !== 'Escape' : box.contains(x.target)) return;
      if (x.type === 'keydown' && !box.hidden) (x.preventDefault(), x.stopPropagation());
      box.hidden = true;
      for (const t of ['pointerdown', 'keydown']) removeEventListener(t, away, true);
    };
    for (const t of ['pointerdown', 'keydown']) addEventListener(t, away, true);
  }
  async web(url) {
    if (/^file:/i.test(url)) {
      const r = await this.ask('/show', { url });
      if (r.error || r.folder) this.page.say(r.error || 'I opened its folder.');
      return;
    }
    if (!this.page.web?.(url)) window.open(url, '_blank', 'noopener,noreferrer');
  }
  hint(url, words, ctrl) {
    this.words = words;
    this.ctrl = ctrl;
    this.link = url;
    this.foot();
  }
  /** Where this terminal is, and what the session in it does. */
  foot() {
    const t = this.list.find((x) => x.id === this.at),
      a = this.who.get(this.at);
    $('termfoot').hidden = !t;
    if (!t) return;
    $('termdir').textContent = this.link ? `${this.words ? 'Leads to' : this.ctrl ? 'Ctrl+click opens' : 'Click to open'} ${readable(this.link)}` : t.account ? `${t.dir}, account ${t.account}` : t.dir;
    $('termdoes').textContent = t.over ? (t.over.code ? 'Ended with an error' : 'Ended') : a ? (a.state === 'work' && a.text) || DOES[a.state] || '' : '';
    $('termdoes').className = t.over ? '' : mood(a);
    $('termwho').hidden = !a;
  }
  /** The cross on a tab. What still runs asks first, where you can see it. */
  async shut(t) {
    if (t.was) return this.ask('/remove', { id: t.id });
    if (t.over) return this.ask('/close', { id: t.id });
    if (t.id !== this.at) await this.go(t.id);
    if (!this.sure) this.end();
  }
  async end() {
    const t = this.list.find((x) => x.id === this.at);
    if (!t || t.was) return;
    if (!t.over && !this.sure) {
      this.sure = true;
      $('termend').textContent = 'End what runs here?';
      return setTimeout(() => {
        this.sure = false;
        this.draw();
      }, 4000);
    }
    await this.ask('/close', { id: t.id });
  }
  /** The feed: who works in which terminal, and who needs you. */
  agents(list) {
    const a = this.waiting && list.find((x) => x.term === this.waiting && !x.parent);
    if (a) {
      const here = this.open && this.at === this.waiting;
      this.waiting = '';
      // the terminal has shown what it had to ask, such as whether you trust the folder. From here on there's a person for it
      if (here)
        setTimeout(() => {
          this.hide();
          this.page.came(a.id);
        }, 600);
    }
    // one that needs you comes before the others in the same terminal
    this.who = new Map();
    for (const x of list) if (x.term && !x.parent && this.who.get(x.term)?.state !== 'need') this.who.set(x.term, x);
    for (const x of list) if (x.term && x.state === 'need') this.who.set(x.term, x);
    const s = [...this.who].map(([k, x]) => `${k}${mood(x)}`).join();
    if (this.open) s === this.moods ? this.foot() : this.draw();
    this.moods = s;
  }
  /** Keeps the user's custom tab order across live list updates. */
  sortList(list) {
    const by = new Map(list.map((x) => [x.id, x])),
      next = this.order.filter((id) => by.has(id));
    for (const x of list) if (!next.includes(x.id)) next.push(x.id);
    this.order = next;
    return next.map((id) => by.get(id));
  }
  /** Moves tab fromId before or after toId. */
  moveTab(fromId, toId, after) {
    if (!fromId || !toId || fromId === toId) return;
    const ids = this.list.map((x) => x.id),
      fi = ids.indexOf(fromId);
    if (fi < 0) return;
    ids.splice(fi, 1);
    const ti = ids.indexOf(toId);
    if (ti < 0) return;
    ids.splice(after ? ti + 1 : ti, 0, fromId);
    this.order = ids;
    this.list = this.sortList(this.list);
    this.draw();
  }
  /** Live animated status icon for each terminal tab. */
  tabIcon(x, a, m) {
    const ic = el('span', 'tic');
    ic.setAttribute('aria-hidden', 'true');
    if (m === 'need') {
      ic.classList.add('is-need');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><path d="M5 10.5V7a3 3 0 0 1 6 0v3.5l1 1H4zM6.8 13h2.4"/></svg>';
    } else if (a?.state === 'think') {
      ic.classList.add('is-think');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><circle class="ring" cx="8" cy="8" r="5.5"/><path class="arc" d="M8 2.5A5.5 5.5 0 0 1 13.5 8"/></svg>';
    } else if (m === 'busy') {
      ic.classList.add('is-work');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><rect class="b1" x="3" y="4" width="2.4" height="8" rx="1.2"/><rect class="b2" x="6.8" y="3" width="2.4" height="10" rx="1.2"/><rect class="b3" x="10.6" y="5" width="2.4" height="6" rx="1.2"/></svg>';
    } else if (m === 'done') {
      ic.classList.add('is-done');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><path d="m4 8.3 2.7 2.7 5.3-5.8"/></svg>';
    } else if (m === 'bad' || x.over?.code) {
      ic.classList.add('is-bad');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><path d="M8 4.2v4.3"/><circle cx="8" cy="11.3" r=".9" fill="currentColor" stroke="none"/></svg>';
    } else if (x.was || x.over) {
      ic.classList.add('is-was');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><path d="M6 5v6M10 5v6"/></svg>';
    } else {
      ic.classList.add('is-live');
      ic.innerHTML = '<svg viewBox="0 0 16 16"><path d="m4 5.5 2.8 2.5L4 10.5"/><path class="cur" d="M8.5 10.5h3.5"/></svg>';
    }
    return ic;
  }
  draw() {
    if (this.dragId && $('termtabs').querySelector('.dragging')) return void (this.late = true); // a new row would end the drag
    this.late = false;
    const t = this.list.find((x) => x.id === this.at);
    this.tint();
    numbered(this.list, this.nums);
    const clearDrop = () => {
      for (const el of $('termtabs').children) el.classList.remove('dragging', 'drop-before', 'drop-after');
    };
    $('termtabs').replaceChildren(
      ...this.list.map((x, idx) => {
        const n = this.nums.get(x.id),
          folder = n > 1 ? `${x.folder} ${n}` : x.folder;
        const a = x.over ? null : this.who.get(x.id),
          m = mood(a),
          b = button(m, () => this.go(x.id), this.tabIcon(x, a, m), el('b', '', x.name), ` ${folder}`),
          off = button('tx', () => this.shut(x));
        b.setAttribute('aria-pressed', x.id === this.at);
        const w = this.views.get(x.id);
        b.title = `${w?.title ? `${w.title}\n${x.dir}` : x.dir}${this.list.length > 1 ? '\nDrag to reorder tabs (or Alt+Left / Alt+Right)' : ''}`;
        if (w?.rang) b.append(el('small', '', 'rang'));
        if (m) b.append(el('span', 'sr', `, ${DOES[a.state].toLowerCase()}`));
        if (x.over) b.append(el('small', '', x.over.code ? 'ended with an error' : 'ended'));
        if (x.was) b.append(el('small', '', 'stopped'));
        off.innerHTML = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="m3 3 8 8M11 3l-8 8"/></svg>';
        off.setAttribute('aria-label', x.was ? `Remove ${x.name} ${folder}` : x.over ? `Close ${x.name} ${folder}` : `End ${x.name} ${folder}`);
        const s = el('span', `ttab${x.id === this.at ? ' at' : this.panes.length > 1 && this.panes.includes(x.id) ? ' also' : ''}${m === 'need' ? ' t-need' : ''}${x.over ? ' over' : x.was ? ' over was' : ''}`, b, off);
        s.dataset.id = x.id;
        if (this.list.length > 1) {
          s.draggable = true;
          s.addEventListener('dragstart', (e) => {
            if (e.target.closest?.('.tx')) return e.preventDefault();
            this.dragId = x.id;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(TAB, x.id);
            s.classList.add('dragging');
          });
          s.addEventListener('dragend', () => {
            this.dragId = '';
            clearDrop();
            if (this.late) this.draw();
          });
          s.addEventListener('dragover', (e) => {
            if (!this.dragId || this.dragId === x.id) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const r = s.getBoundingClientRect(),
              after = e.clientX > r.left + r.width / 2;
            s.classList.toggle('drop-before', !after);
            s.classList.toggle('drop-after', after);
          });
          s.addEventListener('dragleave', () => s.classList.remove('drop-before', 'drop-after'));
          s.addEventListener('drop', (e) => {
            if (!this.dragId || this.dragId === x.id) return;
            e.preventDefault();
            const r = s.getBoundingClientRect(),
              after = e.clientX > r.left + r.width / 2,
              from = this.dragId;
            this.dragId = '';
            clearDrop();
            this.moveTab(from, x.id, after);
          });
          b.addEventListener('keydown', (e) => {
            if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
            const target = this.list[idx + (e.key === 'ArrowLeft' ? -1 : 1)];
            if (!target) return;
            e.preventDefault();
            this.moveTab(x.id, target.id, e.key === 'ArrowRight');
            $('termtabs').querySelector(`[data-id="${x.id}"] button`)?.focus();
          });
        }
        return s;
      }),
    );
    $('termnew').setAttribute('aria-pressed', !t);
    $('termn').hidden = !!t;
    const runs = t && !t.was;
    this.gone(t);
    $('termv').hidden = !runs;
    $('termend').hidden = !runs;
    $('term').classList.toggle('on', !!runs);
    $('termsplit').hidden = $('termfind').hidden = !runs;
    $('termsplit').setAttribute('aria-pressed', this.panes.length > 1);
    $('termsplit').title = this.panes.length > 1 ? 'Show only this one' : 'Two next to each other';
    $('termsplit').setAttribute('aria-label', $('termsplit').title);
    $('termtabs').querySelector('.at')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.foot();
    if (!this.sure) $('termend').textContent = t?.over ? 'Close it' : 'End';
  }
}
