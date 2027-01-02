// The demo's office program: invented sessions, terminals, tasks and settings, all in this page. It answers like server/server.mjs,
// so the demo runs the same code as the live office. Nothing in here starts a program, reads a file or asks a server.
import { VERSION } from './update.js';
import { cleanLook } from './termlook.js';
const HOME = '~/projects',
  NO = 'Not in the demo. Get the office for your own computer to use this.',
  SOURCE = { claude: 'claude-code', codex: 'codex', opencode: 'opencode' },
  NAME = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' },
  U = (a, b) => a + Math.random() * (b - a);
const bash = (command, description) => ({ tool: 'Bash', input: { command, description }, text: `Needs permission: running ${command.split(' ')[0]}` });
/** What a session does, over and over: [state, kind, text], or a question. */
const WORK = (file, test, cmd) => [
  ['think', null, 'Thinking'],
  ['work', 'read', `Reading ${file}`],
  ['work', 'edit', `Editing ${file}`],
  ['work', 'run', `Running ${cmd}`],
  ['think', null, 'Thinking'],
  ['work', 'edit', `Editing ${test}`],
  ['work', 'run', `Running ${cmd}`],
  ['idle', null, 'Finished, waiting for your next message'],
];
const PEOPLE = [
  { name: 'shop-api', tool: 'claude', term: true, tasks: 5, done: 3, at: 2, steps: WORK('cart.ts', 'cart.test.ts', 'npm') },
  { name: 'Explore', of: 'shop-api', at: 0, steps: [['work', 'read', 'Searching the files'], ['work', 'read', 'Reading orders.ts'], ['think', null, 'Thinking']] },
  { name: 'test-runner', of: 'shop-api', at: 0, steps: [['work', 'run', 'Running npm'], ['think', null, 'Thinking'], ['work', 'read', 'Reading cart.test.ts']] },
  {
    name: 'website', tool: 'claude', at: 0,
    steps: [bash('git push origin pricing-page', 'Sends the new pricing page to GitHub'), ...WORK('pricing.html', 'header.css', 'npm')],
  },
  { name: 'radio-tools', tool: 'claude', job: 'electronics', at: 3, steps: WORK('tuner.py', 'test_tuner.py', 'pytest') },
  { name: 'firmware', tool: 'codex', job: 'embedded', at: 1, steps: WORK('uart.c', 'test_uart.c', 'make') },
  {
    name: 'fleet-planner', tool: 'claude', job: 'fleet', at: 2,
    steps: [
      ...WORK('charging.ts', 'charging.test.ts', 'npm').slice(0, 7),
      { tool: 'AskUserQuestion', text: 'Has a question for you', input: { questions: [{ question: 'The new charging plan works in the simulation. Should both robots use it?', options: [{ label: 'Both', description: 'They charge at different times' }, { label: 'One first', description: 'Try it for a day' }] }] } },
      ['idle', null, 'Finished, waiting for your next message'],
    ],
  },
  { name: 'docs', tool: 'claude', at: 7, steps: WORK('quick-start.md', 'examples.md', 'npm') },
  { name: 'search', tool: 'opencode', at: 4, steps: WORK('index.go', 'index_test.go', 'go') },
  { name: 'billing', tool: 'claude', at: 1, steps: WORK('invoice.ts', 'invoice.test.ts', 'npm') },
];
const MORE = ['website', 'mobile-app', 'search', 'api', 'docs', 'billing'];
const DIFF = [
  { path: 'src/cart.ts', state: 'changed', plus: 3, text: '@@ -12,6 +12,8 @@ export function total(items) {\n   let sum = 0;\n-  for (const i of items) sum += i.price;\n+  for (const i of items) {\n+    sum += i.price * i.count;\n+  }\n   return sum;\n }' },
  { path: 'test/cart.test.ts', state: 'new', text: "@@ -0,0 +1,3 @@\n+test('counts every item', () => {\n+  assert.equal(total([{ price: 5, count: 2 }]), 10);\n+});" },
];
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))),
  json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } }),
  dim = (s) => `\x1b[90m${s}\x1b[0m`,
  id = () => Math.random().toString(16).slice(2, 14);
/** What the demo's shell answers. null: it doesn't know that one. */
export function shell(line, folder) {
  const [cmd, ...rest] = line.trim().split(/\s+/),
    all = line.trim();
  if (!cmd) return '';
  if (cmd === 'echo') return rest.join(' ').replace(/^(["'])(.*)\1$/, '$2');
  if (cmd === 'pwd') return `/home/you/projects/${folder}`;
  if (cmd === 'whoami') return 'you';
  if (cmd === 'date') return new Date().toString();
  if (cmd === 'ls') return '\x1b[34msrc\x1b[0m  \x1b[34mtest\x1b[0m  package.json  README.md';
  if (/^git (status|diff)/.test(all)) return 'On branch main\nChanges not committed yet:\n  \x1b[31mmodified:  src/cart.ts\n  new file:  test/cart.test.ts\x1b[0m';
  if (/^(npm|node) (run )?(--)?test/.test(all)) return '\x1b[32m✔\x1b[0m adds up the basket\n\x1b[32m✔\x1b[0m counts every item\n\n2 passed, 0 failed';
  if (cmd === 'help') return 'Try: ls, pwd, whoami, date, echo, git status, npm test, clear, exit';
  return null;
}
export class DemoOffice {
  constructor(day) {
    this.n = 0;
    this.list = [];
    this.terms = new Map();
    this.pages = new Set();
    this.rev = 0;
    this.shift = null;
    this.changed = new Map();
    this.set = {
      tools: [
        { id: 'claude', name: 'Claude Code', found: true, connected: true, control: true, usage: true, detail: false, list: [], accounts: 1 },
        { id: 'codex', name: 'Codex', found: true, connected: true, list: [], accounts: 1 },
        { id: 'opencode', name: 'OpenCode', found: true, connected: true, control: true, list: [], accounts: 1 },
        { id: 'gemini', name: 'Gemini CLI', found: false, connected: false, list: [], accounts: 0 },
      ],
      lost: '', terminal: true, autostart: { on: false }, hasTray: true, tray: true, quit: true, terminals: 0, phone: null, remote: { on: false }, computers: [], github: { repos: ['sample/shop-api', 'sample/website'], gh: 'ok' },
    };
    this.conf = { path: '~/.agent-office/terminal.conf', look: null, left: [], bad: false, ghostty: true };
    this.lock = { on: false, locked: false, pass: '', seen: 0, minutes: 10, start: true, count: true, hint: '' };
    this.news = { on: true, version: VERSION, at: Date.now() - 4 * 60e3 };
    const T = (text, x) => ({ id: id(), text, tool: 'claude', name: 'Claude Code', dir: `${HOME}/shop-api`, folder: 'shop-api', then: [], step: 0, state: 'todo', note: '', at: Date.now(), ended: 0, copy: false, made: null, session: '', term: '', need: false, late: false, ...x });
    this.board = [
      T('Show shipping costs in the basket'),
      T('Write down how to set up the project', { dir: `${HOME}/docs`, folder: 'docs', tool: 'codex', name: 'Codex' }),
      T('Count every item in the basket, not only the first', { state: 'run', who: 'shop-api' }),
      T('Fix the rounding in refunds', { state: 'done', ended: Date.now() - 50 * 60e3 }),
    ];
    this.day(day);
  }
  // ---- the sessions
  make(p) {
    const n = ++this.n,
      boss = p.of && this.list.find((a) => a.name === p.of),
      now = Date.now(),
      source = boss?.source || SOURCE[p.tool || 'claude'];
    let name = p.name;
    for (let i = 2; !boss && this.list.some((a) => a.name === name); i++) name = `${p.name} ${i}`;
    const a = {
      id: `pretend-${n}`, parent: boss?.id || null, source, account: 'default', computer: '', project: boss?.project || p.name, name, role: boss ? 'Helper' : 'Session', job: p.job || '',
      model: 'Sample model', provider: { codex: 'OpenAI' }[source] || 'Anthropic', state: 'think', kind: null, text: 'Thinking', need: null, ask: '', stuck: '', running: 0, turns: 1, tools: p.at || 0, errors: 0,
      tasks: p.tasks || 0, done: p.done || 0, first: now, since: now, ts: now, order: n, term: '', log: [],
      my: { steps: p.steps, k: p.at || 0, once: !!p.once, said: p.said ? [p.said] : [], next: 0 },
    };
    this.list.push(a);
    return a;
  }
  /** Goes to a step of its work. */
  step(a, k = a.my.k + 1) {
    const s = a.my.steps[k % a.my.steps.length],
      [state, kind, text] = Array.isArray(s) ? s : ['need', null, s.text],
      now = Date.now();
    a.my.k = k % a.my.steps.length;
    a.my.ask = state === 'need' ? { id: id(), agent: a.id, tool: s.tool, input: s.input } : null;
    if (state === 'think' && a.state === 'idle') a.turns++;
    if (a.tasks) a.done = state === 'idle' ? a.tasks : a.state === 'idle' ? 1 : Math.min(a.tasks, a.done + (kind === 'edit'));
    Object.assign(a, { state, kind, text, need: state === 'need' ? text : null, since: now, ts: now });
    if (state === 'work') a.tools++;
    a.my.next = state === 'need' ? Infinity : now + 1000 * (state === 'idle' ? (a.my.once ? 20 : U(35, 70)) : state === 'think' ? U(4, 9) : U(8, 22));
    a.log.unshift({ ts: now, type: 'sample', text });
    a.log.length = Math.min(a.log.length, 24);
    const t = this.terms.get(a.term);
    if (t) this.out(t, state === 'idle' ? `\r\n\x1b[32m●\x1b[0m Done.\r\n\r\n> ` : state === 'need' ? `\r\n\x1b[33m●\x1b[0m ${text}\r\n` : state === 'work' ? `\r\n\x1b[33m●\x1b[0m ${text}` : `\r\n${dim('Thinking…')}`);
    if (state === 'idle') this.finish(a);
  }
  finish(a) {
    const t = this.board.find((x) => x.state === 'run' && this.doer(x) === a);
    if (!t || t.who) return; // the task that is always being worked on stays
    Object.assign(t, { state: 'done', ended: Date.now() });
    this.rev++;
  }
  doer(t) {
    return this.list.find((a) => (t.who ? a.name === t.who : t.session && a.id === t.session));
  }
  leave(a) {
    this.list = this.list.filter((x) => x !== a && x.parent !== a.id);
    for (const t of this.board)
      if (t.state === 'run' && t.session === a.id) {
        Object.assign(t, { state: 'stopped', note: 'Its terminal was closed.', ended: Date.now() });
        this.rev++;
      }
  }
  /** 'work': a busy day. 'off': no session runs, until you start one. */
  day(kind) {
    this.kind = kind;
    this.list = [];
    this.terms.clear();
    this.shift = null;
    if (kind === 'work')
      for (const p of PEOPLE) {
        const a = this.make(p);
        if (p.term) this.open({ tool: p.tool, cwd: `${HOME}/${p.name}`, a });
        this.step(a, p.at);
      }
    this.rev++;
    this.tell({ list: this.tabs() });
    this.send();
  }
  tick() {
    const now = Date.now();
    if (this.lock.on && !this.lock.locked && this.lock.minutes && now - this.lock.seen >= this.lock.minutes * 60e3) this.lock.locked = true;
    for (const a of [...this.list]) {
      if (now < a.my.next || !this.list.includes(a)) continue;
      if (a.state === 'idle' && a.my.once) this.leave(a);
      else if (a.state !== 'idle' || !a.my.own) this.step(a);
    }
    const s = this.shift;
    if (s && now >= s.at && !this.board.some((t) => t.state === 'run' && !t.who)) {
      const t = this.board.find((x) => x.state === 'todo');
      if (t && now < s.until) this.begin(t);
      else this.shift = null;
      this.rev++;
    }
    this.send();
  }
  /** Somebody else who starts by themselves, and goes home after their work. */
  add() {
    const name = MORE.find((x) => !this.list.some((a) => a.name === x));
    if (!name) return;
    const a = this.make({ name, tool: 'claude', once: true, steps: WORK('routes.ts', 'routes.test.ts', 'npm') });
    this.step(a, 0);
    this.send();
  }
  end() {
    const a = this.list.find((x) => !x.parent);
    if (a) this.leave(a);
    this.send();
  }
  picture() {
    if (this.lock.locked) return { now: Date.now(), lock: true, locked: true, agents: [] };
    const helpers = (a) => this.list.filter((b) => b.parent === a.id).length;
    return {
      now: Date.now(),
      events: 1,
      control: this.list.map((a) => (a.my.ask ? a.my.ask.id : a.state === 'idle' ? a.id : '')).join() || 'none',
      tasks: this.rev,
      lock: this.lock.on,
      agents: this.list.map(({ my, ...a }) => ({ ...a, helpers: helpers(a), log: [...a.log] })),
    };
  }
  send() {
    this.take?.(this.picture());
  }
  /** Like officeFeed() in feed.js. */
  start({ onData, onStatus }) {
    this.take = onData;
    onStatus('live');
    this.send();
    this.timer = setInterval(() => this.tick(), 1000);
    return () => clearInterval(this.timer);
  }
  // ---- terminals
  tabs() {
    return [...this.terms.values()].map(({ id, tool, name, folder, dir, at, over }) => ({ id, tool, name, account: '', folder, dir, at, over }));
  }
  tell(m) {
    for (const p of this.pages) p.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(m)}\n\n`));
  }
  out(t, s) {
    t.buf = (t.buf + s).slice(-20000);
    this.tell({ id: t.id, d: b64(s) });
  }
  prompt(t) {
    this.out(t, `\x1b[36m${t.folder}\x1b[0m \x1b[90mmain\x1b[0m ❯ `);
  }
  open({ tool = '', cwd = '~', task = '', a }) {
    if (this.terms.size >= 8) return { error: 'There are already 8 terminals. Close one first.' };
    const folder = cwd.split('/').pop().replace('~', 'you'),
      t = { id: id(), tool, name: tool ? NAME[tool] : 'Terminal', folder, dir: cwd, at: Date.now(), over: null, buf: '', line: '' };
    this.terms.set(t.id, t);
    this.tell({ list: this.tabs() });
    this.out(t, `${dim(`This is the demo. Nothing runs on your computer.${tool ? '' : ' Type help to see what works here.'}`)}\r\n\r\n`);
    if (!tool) this.prompt(t);
    else {
      this.out(t, `\x1b[1m${t.name}\x1b[0m in ${cwd}\r\n\r\n> ${task ? `${task}\r\n` : ''}`);
      if (a) a.term = t.id;
      else {
        const s = this.make({ name: folder, tool, said: task, steps: WORK('index.ts', 'index.test.ts', 'npm') });
        s.term = t.id;
        s.my.own = true; // it waits for you afterwards
        this.step(s, task ? 0 : 7);
        this.send();
        return { id: t.id, session: s.id };
      }
    }
    return { id: t.id };
  }
  write(t, text) {
    if (!t || t.over) return;
    if (text.startsWith('\x1b')) return; // arrows and the like
    for (const c of text) {
      if (c === '\x7f') {
        if (t.line) (t.line = t.line.slice(0, -1)), this.out(t, '\b \b');
      } else if (c === '\x03') {
        t.line = '';
        this.out(t, '^C\r\n');
        t.tool ? this.out(t, '> ') : this.prompt(t);
      } else if (c === '\r' || c === '\n') {
        const line = t.line;
        t.line = '';
        this.out(t, '\r\n');
        if (t.tool) {
          const a = this.list.find((x) => x.term === t.id);
          if (a && line.trim()) this.say(a, line);
          else this.out(t, '> ');
        } else this.run(t, line);
        if (t.over) return;
      } else if (c >= ' ') {
        t.line += c;
        this.out(t, c);
      }
    }
  }
  run(t, line) {
    if (/^\s*exit\b/.test(line)) return t.tool ? this.over(t) : this.shut(t);
    if (/^\s*clear\b/.test(line)) this.out(t, '\x1b[2J\x1b[3J\x1b[H');
    else {
      const r = shell(line, t.folder);
      if (r !== '') this.out(t, `${r ?? 'This is the demo, and only a few commands work here. Type help.'}\n`.replace(/\n/g, '\r\n'));
    }
    this.prompt(t);
  }
  over(t) {
    t.over = { code: 0 };
    this.tell({ list: this.tabs() });
  }
  shut(t) {
    if (!t) return;
    this.terms.delete(t.id);
    const a = this.list.find((x) => x.term === t.id);
    if (a) this.leave(a);
    this.tell({ list: this.tabs() });
    this.send();
  }
  folders(url) {
    const names = [...new Set([...PEOPLE.filter((p) => !p.of).map((p) => p.name), 'mobile-app'])].sort(),
      all = names.map((n) => ({ name: n, path: `${HOME}/${n}`, project: true })),
      find = url.searchParams.get('find');
    if (find !== null) return { list: all.filter((x) => x.name.includes(find.toLowerCase())) };
    const at = (url.searchParams.get('at') || '~').replace(/\/+$/, '') || '~';
    if (at === '~') return { at, up: '', list: [{ name: 'projects', path: HOME }], half: false };
    if (at === HOME) return { at, up: '~', list: all, half: false };
    if (all.some((x) => x.path === at)) return { at, up: HOME, list: ['src', 'test'].map((n) => ({ name: n, path: `${at}/${n}` })), half: false };
    if (/^~\/projects\/[^/]+\/(src|test)$/.test(at)) return { at, up: at.replace(/\/[^/]+$/, ''), list: [], half: false };
    return { at: '~', up: '', list: [{ name: 'projects', path: HOME }, ...all].filter((x) => x.path.startsWith(at)), half: true };
  }
  stream() {
    let page;
    return new Response(
      new ReadableStream({
        start: (c) => {
          page = c;
          this.pages.add(c);
          c.enqueue(new TextEncoder().encode([{ list: this.tabs() }, ...[...this.terms.values()].map((t) => ({ id: t.id, first: true, d: b64(t.buf) }))].map((m) => `data: ${JSON.stringify(m)}\n\n`).join('')));
        },
        cancel: () => this.pages.delete(page),
      }),
    );
  }
  // ---- the board
  tasks() {
    const list = this.board.map((t) => {
      const a = this.doer(t);
      return { ...t, state: t.who && !a ? 'done' : t.state, ended: t.ended || t.at, session: a?.id || '', term: a?.term || (this.terms.has(t.term) ? t.term : ''), need: !!a?.need };
    });
    const s = this.shift;
    return { list, shift: s && { ...s, held: '', left: list.filter((t) => t.state === 'todo').length } };
  }
  begin(t) {
    const r = this.open({ tool: t.tool, cwd: t.dir, task: t.text });
    if (r.error) return r;
    Object.assign(t, { state: 'run', note: '', ended: 0, term: r.id, session: r.session, who: '' });
    return { term: r.id };
  }
  job(what, b) {
    const t = this.board.find((x) => x.id === b.id);
    this.rev++;
    if (what === 'add') {
      if (!b.text?.trim()) return { error: 'Write what it should do first.' };
      const got = [b.tool, b.also].filter(Boolean).map((tool) => {
        const x = { id: id(), text: b.text, tool, name: NAME[tool], dir: b.dir, folder: b.dir.split('/').pop(), then: (b.then || []).map((s) => ({ ...s, name: NAME[s.tool] })), step: 0, state: 'todo', note: '', at: Date.now(), ended: 0, copy: !!(b.copy || b.also), made: null, session: '', term: '', late: false };
        this.board.unshift(x);
        return x;
      });
      const run = b.start ? got.map((x) => this.begin(x)) : [];
      return { ids: got.map((x) => x.id), term: run[0]?.term, error: run.find((x) => x.error)?.error };
    }
    if (what === 'night') {
      if (b.off) this.shift = null;
      else if (!(b.until > b.at)) return { error: 'Choose a time within a day.' };
      else this.shift = { at: b.at, until: b.until, percent: b.percent };
      return {};
    }
    if (!t) return { error: 'This task isn’t on the board any more.' };
    if (what === 'start') return this.begin(t);
    if (what === 'remove') {
      this.board = this.board.filter((x) => x !== t);
      if (t.state === 'run') this.shut(this.terms.get(t.term || this.doer(t)?.term));
      return { kept: '' };
    }
    return { error: NO };
  }
  // ---- one session
  say(a, text) {
    a.my.said.push(text);
    a.my.k = -1;
    this.step(a, a.my.steps.findIndex((s) => s[0] === 'think'));
    this.send();
  }
  talk(a) {
    const l = [
      { who: 'you', text: a.my.said[0] || 'Count every item in the basket, not only the first. Add a test for it.' },
      { who: 'agent', text: 'I’ll look at how the total is made first, then change it and add a test.' },
      ...[...a.log].reverse().filter((x) => /^(Reading|Editing|Running|Searching)/.test(x.text)).map((x) => ({ who: 'step', text: x.text })),
    ];
    for (const text of a.my.said.slice(1)) l.push({ who: 'you', text });
    if (a.state === 'idle') l.push({ who: 'agent', text: 'Done. The total counts every item now:\n```\nsum += i.price * i.count;\n```\nBoth tests pass.' });
    return { messages: l, more: false };
  }
  session(what, b) {
    if (what === 'answer') {
      const a = this.list.find((x) => x.my.ask?.id === b.id);
      if (!a) return { error: 'This question is already answered.' };
      this.step(a);
      this.send();
      return {};
    }
    const key = b.task || b.session,
      a = this.list.find((x) => x.id === b.session),
      files = this.changed.get(key) || DIFF;
    if (what === 'changes') {
      const mark = (f) => ({ path: f.path, state: f.state, mark: f.path }),
        f = b.file && files.find((x) => x.path === b.file);
      if (b.file) return f ? { mark: f.path, text: f.text } : { error: 'This file isn’t changed any more.' };
      return { branch: 'main', files: files.map(mark), more: 0 };
    }
    if (what === 'commit' || what === 'undo') {
      const want = new Set((b.files || []).map((f) => f.path));
      this.changed.set(key, files.filter((f) => !want.has(f.path)));
      if (what === 'undo') this.undone = [key, files];
      return what === 'commit' ? { commit: id().slice(0, 7) } : { undone: 'sample' };
    }
    if (what === 'back') {
      if (this.undone) this.changed.set(...this.undone);
      return {};
    }
    if (!a) return { error: 'This session has ended.' };
    if (what === 'talk') return this.talk(a);
    if (what === 'last') {
      const l = this.talk(a).messages,
        said = l.at(-1);
      return { asked: l.findLast((m) => m.who === 'you').text, said: said.who === 'agent' ? said.text : '', did: { steps: 9, files: 2, ms: 260e3 } };
    }
    if (what === 'say') {
      const t = this.terms.get(a.term);
      if (t) this.out(t, `${b.text}\r\n`);
      this.say(a, b.text);
      return {};
    }
    if (what === 'stop') {
      a.my.steps.findIndex((s) => s[0] === 'idle') >= 0 && this.step(a, a.my.steps.findIndex((s) => s[0] === 'idle'));
      this.send();
      return {};
    }
    return { error: NO };
  }
  // ---- the lock. Its password is only in this page, and gone when you leave it
  locks(what, b) {
    const l = this.lock,
      no = { error: 'That isn’t the password.' },
      view = () => (l.locked ? { on: true, locked: true, need: l.count ? this.list.filter((a) => a.state === 'need').length : 0, hint: l.hint, wait: 0 } : { on: l.on, locked: false, minutes: l.minutes, start: l.start, count: l.count, hint: l.hint, wait: 0 });
    if (what === 'here') l.seen = Date.now();
    else if (what === 'now') l.locked = l.on;
    else if (what === 'open') {
      if (b.password !== l.pass) return no;
      Object.assign(l, { locked: false, seen: Date.now() });
    } else if (what === 'set') {
      if (l.on && ('password' in b || b.on === false) && b.current !== l.pass) return no;
      if (b.hint && b.hint.includes(b.password ?? l.pass)) return { error: 'The reminder contains the password. Everybody who sees the lock screen can read it.' };
      for (const k of ['minutes', 'start', 'count', 'hint']) if (k in b) l[k] = b[k];
      if ('password' in b) Object.assign(l, { on: true, pass: b.password, seen: Date.now() });
      if (b.on === false) Object.assign(l, { on: false, pass: '', hint: '' });
    }
    if (what && what !== 'here') this.send();
    return view();
  }
  // ---- settings
  setup(what, b) {
    const s = this.set,
      t = s.tools.find((x) => x.id === b.tool);
    if (what === 'connect' || what === 'disconnect') t.connected = what === 'connect';
    else if (what === 'options') for (const k of ['control', 'usage', 'detail']) k in b && (t[k] = b[k]);
    else if (what === 'terminal') s.terminal = b.on;
    else if (what === 'autostart') s.autostart.on = b.on;
    else if (what === 'tray') s.tray = b.on;
    else if (what === 'github') s.github.repos = b.repos;
    else if (what === 'updates') this.news.on = b.on;
    else if (what === 'update-check') this.news.at = Date.now();
    else return { error: NO };
    return structuredClone(s);
  }
  /** Numbers that move a little, for a computer that doesn't exist. */
  machine() {
    const w = Math.sin(Date.now() / 9000),
      G = 1e9;
    return {
      cpu: Math.round(34 + 9 * w), cores: 16, mem: { used: (19 + w) * G, total: 32 * G }, gpu: { used: Math.round(41 + 6 * w), name: 'Sample graphics card', mem: { used: 5 * G, total: 12 * G } }, disk: { free: 412 * G, total: 1000 * G },
      note: 'Made up for the demo. In your own office, this is your computer.',
    };
  }
  /** Answers what the office program would. */
  async fetch(to, init = {}) {
    const url = new URL(to, 'http://demo/'),
      [, , part, what = ''] = url.pathname.split('/'),
      post = init.method === 'POST',
      b = typeof init.body === 'string' ? JSON.parse(init.body) : {}, // a dropped file is only named
      say = (r) => json(r, r.error && !r.ids ? 400 : 200);
    if (part === 'lock') return say(this.locks(what, b));
    if (this.lock.locked) return json({ error: 'The office is locked.' }, 423);
    if (part === 'terminal') {
      if (!post) {
        if (what === 'stream') return this.stream();
        if (what === 'folders') return json(this.folders(url));
        if (what === 'settings') return json(this.conf);
        return json({ on: this.set.terminal, missing: '', tools: this.set.terminal ? this.set.tools.filter((t) => t.found).map(({ id, name, connected }) => ({ id, name, connected, accounts: [] })) : [], list: this.tabs(), conf: this.conf });
      }
      if (what === 'ghostty') return json({ look: { theme: 'midnight', size: 14, cursor: 'block', colours: { background: '#1d1f2b' } }, left: ['window-padding-x', 'background-blur'] });
      if (what === 'settings') {
        this.conf = { ...this.conf, look: cleanLook(b.look) };
        return json(this.conf);
      }
      const t = this.terms.get(b.id);
      if (what === 'open') return say(this.open(b));
      if (what === 'write') this.write(t, String(b.text || ''));
      if (what === 'close') this.shut(t);
      if (what === 'drop') return json({ text: `~/dropped/${url.searchParams.get('name').replace(/[^\p{L}\p{N}._-]+/gu, '-')}` });
      if (what === 'files') return json({ list: [] });
      if (what === 'show') return say({ error: 'The demo has no real files to open.' });
      return json({});
    }
    if (part === 'tasks') {
      if (!post) return json(this.tasks());
      const r = this.job(what, b);
      this.send();
      return say(r);
    }
    if (part === 'control') return post ? say(this.session(what, b)) : json({ asks: this.list.map((a) => a.my.ask).filter(Boolean), open: this.list.filter((a) => a.state === 'idle' && !a.parent).map((a) => a.id) });
    if (part === 'setup') return post ? say(this.setup(what, b)) : json({ ...structuredClone(this.set), terminals: [...this.terms.values()].filter((t) => !t.over).length });
    if (part === 'machine') return json(this.machine());
    if (part === 'plugins') return json({ folder: '~/.agent-office/plugins', list: [] });
    if (part === 'update') return json(this.news);
    if (part === 'notices') return json([]);
    return json({ error: NO }, 404);
  }
}
