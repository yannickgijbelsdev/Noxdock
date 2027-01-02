// The task board (server/tasks.mjs): what is to do, what runs, what is done. Tasks come from the New task form in terminal.js.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y || y === 0));
  return e;
};
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** The next time that it is so late: "23:00" as a time in the coming 24 hours. */
export function nextAt(hhmm, now = Date.now()) {
  const m = /^(\d\d):(\d\d)$/.exec(hhmm);
  if (!m) return 0;
  const d = new Date(now);
  d.setHours(+m[1], +m[2], 0, 0);
  if (+d <= now) d.setDate(d.getDate() + 1);
  return +d;
}
/** How a task is doing, in words. */
export const state = (t) =>
  t.state === 'todo' ? '' : t.state === 'run' ? (t.need ? 'Needs you' : t.late ? 'Look at its terminal' : t.step ? `Now with ${t.then[t.step - 1].name}` : 'Working') : { done: 'Done', failed: 'Didn’t work', stopped: 'Stopped' }[t.state];
/** Filters board tasks by tab ('all' | 'todo' | 'run' | 'done') and search query. */
export function filterBoard(list, tab = 'all', query = '') {
  const q = (query || '').trim().toLowerCase();
  return (list || []).filter((t) => {
    if (tab === 'todo' && t.state !== 'todo') return false;
    if (tab === 'run' && t.state !== 'run') return false;
    if (tab === 'done' && ['todo', 'run'].includes(t.state)) return false;
    if (!q) return true;
    const hay = `${t.text || ''} ${t.folder || ''} ${t.name || ''} ${t.dir || ''}`.toLowerCase();
    return hay.includes(q);
  });
}
export class Board {
  /** page: what main.js lends: { key(), say, see(session), terminal(id), task(), changes(task), reuse(task) } */
  constructor(page) {
    this.page = page;
    this.rev = -1;
    this.tab = 'all';
    this.data = { list: [], shift: null };
    $('boardb').onclick = () => this.show();
    $('boardx').onclick = () => $('boardd').close();
    $('boardn').onclick = () => {
      $('boardd').close();
      page.task();
    };
    $('boardq')?.addEventListener('input', () => this.draw());
    for (const b of document.querySelectorAll('#boardf button')) {
      b.onclick = () => {
        this.tab = b.dataset.t || 'all';
        for (const x of document.querySelectorAll('#boardf button')) x.setAttribute('aria-pressed', x === b);
        this.draw();
      };
    }
    $('nightf').onsubmit = (e) => {
      e.preventDefault();
      if (this.data.shift) return this.send('night', { off: true });
      const at = $('nightw').value === 'at' ? nextAt($('nighta').value) : Date.now(),
        until = nextAt($('nightu').value, at);
      this.send('night', { at, until, percent: Number($('nightp').value) });
    };
    $('nightw').onchange = () => ($('nighta').hidden = $('nightw').value !== 'at');
  }
  async ask(what = '', body) {
    let j;
    try {
      const r = await call(`api/tasks${what && `/${what}`}`, { method: body ? 'POST' : 'GET', headers: { 'x-office-key': this.page.key() || '', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store' });
      j = await r.json();
      if (r.ok) return j;
    } catch {
      j = { error: 'The office program isn’t running. Open the office again.' };
    }
    return { error: j.error };
  }
  /** Something on it is different. */
  async take(rev) {
    const key = !!this.page.key();
    $('boardb').hidden = !key;
    if (!key || rev === undefined || (rev === this.rev && !$('boardd').open)) return;
    this.rev = rev;
    await this.load();
  }
  async load() {
    const r = await this.ask();
    if (r.error) return;
    this.data = r;
    const n = r.list.filter((t) => t.state === 'todo').length,
      need = r.list.filter((t) => t.need).length;
    $('boardc').textContent = need ? `${need} waiting` : n || '';
    const mark = JSON.stringify(r);
    if ($('boardd').open && mark !== this.was) {
      this.was = mark;
      this.draw();
    }
  }
  async show() {
    $('boards').textContent = '';
    this.was = '';
    $('boardd').showModal();
    await this.load();
  }
  /** Returns whether it worked. */
  async send(what, body, done = '') {
    $('boards').textContent = 'One moment.';
    for (const b of $('boardd').querySelectorAll('button:not(#boardx)')) b.disabled = true;
    const r = await this.ask(what, body);
    for (const b of $('boardd').querySelectorAll('button')) b.disabled = false;
    $('boards').textContent = r.error || (typeof done === 'function' ? done(r) : done);
    this.was = '';
    await this.load();
    return !r.error;
  }
  draw() {
    const { list, shift } = this.data,
      open = document.activeElement?.closest?.('#boardl li')?.dataset.id,
      part = (title, l) => l.length && el('section', '', el('h3', '', title), el('ul', 'box', ...l.map((t) => this.row(t)))),
      allTodo = list.filter((t) => t.state === 'todo'),
      allRun = list.filter((t) => t.state === 'run'),
      allDone = list.filter((t) => !['todo', 'run'].includes(t.state)),
      q = $('boardq')?.value || '',
      shown = filterBoard(list, this.tab, q),
      todo = shown.filter((t) => t.state === 'todo'),
      run = shown.filter((t) => t.state === 'run'),
      done = shown.filter((t) => !['todo', 'run'].includes(t.state)).sort((a, b) => b.ended - a.ended);
    const bar = $('boardbar');
    if (bar) bar.hidden = !list.length;
    const setTab = (k, label, n) => {
      const b = document.querySelector(`#boardf [data-t="${k}"]`);
      if (b) b.textContent = n ? `${label} (${n})` : label;
    };
    setTab('all', 'All', list.length);
    setTab('todo', 'To do', allTodo.length);
    setTab('run', 'Working', allRun.length);
    setTab('done', 'Finished', allDone.length);
    $('boardl').replaceChildren(...[part('To do', todo), part('Working', run), part('Finished', done)].filter(Boolean));
    if (!list.length) $('boardl').append(el('p', 'soft', 'Nothing here yet. Write a task and start it now, or put it here for later.'));
    else if (!shown.length) $('boardl').append(el('p', 'soft', 'No tasks match this filter.'));
    if (open) $('boardl').querySelector(`[data-id="${open}"] button`)?.focus();
    $('nightf').hidden = !allTodo.length && !shift;
    $('nightset').hidden = !!shift;
    $('nightn').textContent = !shift
      ? ''
      : shift.held || (shift.at > Date.now() ? `At ${clock(shift.at)}, ${count(shift.left, 'task')} will start, one after another. Until ${clock(shift.until)}.` : `One after another, ${shift.left} to go. Nothing new after ${clock(shift.until)}.`);
    $('nightgo').textContent = shift ? 'Switch off' : 'Start them one after another';
  }
  row(t) {
    const b = (text, fn, main) => {
        const x = el('button', main ? 'btn main' : 'btn', text);
        x.type = 'button';
        x.onclick = () => fn(x);
        return x;
      },
      m = t.made,
      where = [`${t.name} in ${t.folder}`, t.copy && (m ? `own copy, ${m.commits ? count(m.commits, 'commit') : 'no commits yet'}${m.open ? `, ${count(m.open, 'file')} not committed` : ''}` : 'in a copy of its own'), ...t.then.map((s) => `then ${s.name}`)].filter(Boolean).join(' · '),
      acts = [];
    if (t.state === 'todo') acts.push(b('Start', () => this.send('start', { id: t.id }), !this.data.shift));
    if (t.session) acts.push(b(t.need ? 'Answer it' : 'See who does it', () => ($('boardd').close(), this.page.see(t.session)), t.need));
    else if (t.term) acts.push(b('Open its terminal', () => ($('boardd').close(), this.page.terminal(t.term)), t.late));
    if (t.state !== 'todo' && (!m || !m.gone)) acts.push(b('Changes', () => ($('boardd').close(), this.page.changes(t))));
    if (m?.commits && t.state !== 'run') acts.push(b(`Bring into ${m.into || 'the project'}`, () => this.send('bring', { id: t.id }, (r) => `${count(r.commits, 'commit')} brought into ${r.into}.`), !m.open));
    if (['failed', 'stopped'].includes(t.state)) acts.push(b('Start again', () => this.send('start', { id: t.id })));
    if (t.state !== 'run' && this.page.reuse) {
      acts.push(
        b('Use again', () => {
          $('boardd').close();
          this.page.reuse(t);
        }),
      );
    }
    acts.push(
      b('Remove', (x) => {
        if (t.state !== 'todo' && !x.dataset.sure) {
          x.dataset.sure = 1;
          x.textContent = t.state === 'run' ? 'End it and remove?' : m ? 'Remove with its copy?' : 'Really remove?';
          return;
        }
        this.send('remove', { id: t.id }, (r) => (r.kept ? `Removed. Its commits stay on the branch ${r.kept}.` : 'Removed.'));
      }),
    );
    const text = el('details', '', el('summary', '', t.text.split('\n')[0]), el('p', '', t.text), ...t.then.map((s) => el('p', '', el('b', '', `Then ${s.name}: `), s.text)), el('p', 'soft', t.dir)),
      li = el('li', t.need || t.late ? 'need' : '', el('div', 'thead', text, el('span', 'tstate', state(t))), el('small', '', where), t.note && el('small', 'tnote', t.note), el('div', 'tacts', ...acts));
    li.dataset.id = t.id;
    return li;
  }
}
