// Notes on lines of a change, in the Changes window. They go to the session as one message, when you send it, and the whole message
// shows before. Until then they are only in this page's memory.
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y || y === 0));
  return e;
};
const MOST = 20000; // what a session takes in one message
/** Which kind of line it is in a change. */
export const kind = (l) => (l.startsWith('+') ? 'plus' : l.startsWith('-') ? 'minus' : l.startsWith('@@') ? 'at' : '');
/** The lines of a change: [{ text, n: its number, gone: it was removed }]. n is 0 for what isn't a line of the file. */
export function numbered(diff) {
  let was = 0,
    now = diff.startsWith('+') ? 1 : 0; // a new file is all plus, without a heading
  return diff.split('\n').map((text) => {
    const at = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text),
      c = text[0];
    if (at) [was, now] = [Number(at[1]), Number(at[2])];
    else if (c === '-' && was) return { text, n: was++, gone: true };
    else if (c === '+' && now) return { text, n: now++, gone: false };
    else if (c === ' ' && now) return was++, { text, n: now++, gone: false };
    return { text, n: 0, gone: false };
  });
}
/** What the session gets. notes: [{ path, n, gone, text: the line, note }] */
export const message = (notes) =>
  notes.length
    ? `Notes on the changes in this folder:\n\n${notes
        .map((x, i) => {
          const line = x.text.slice(1).trim();
          return `${i + 1}. ${x.path}, line ${x.n}${x.gone ? ' before the change, which was removed' : ''}${line ? `:\n   > ${line.length > 200 ? `${line.slice(0, 200)}…` : line}` : ' (empty)'}\n   ${x.note.replace(/\n/g, '\n   ')}`;
        })
        .join('\n\n')}`
    : '';
const same = (a, b) => a.path === b.path && a.n === b.n && a.gone === b.gone && a.text === b.text;
export class Notes {
  /** page: { to(): the session that gets them or undefined, why(d): why it can't take a message now or '', send(text, id): whether it went, say } */
  constructor(page) {
    this.page = page;
    this.all = new Map(); // folder or task: its notes
    this.key = '';
    $('notego').onclick = () => this.send();
    $('noteb').onclick = () => $('notes').scrollIntoView({ block: 'nearest' });
    $('notecp').onclick = () => {
      this.put();
      navigator.clipboard?.writeText(message(this.list())).then(
        () => this.page.say('Copied.'),
        () => this.page.say('The browser didn’t allow copying.'),
      );
    };
  }
  list() {
    return this.all.get(this.key) || [];
  }
  /** The window shows another folder. '': it's closed. */
  open(key) {
    this.put();
    this.key = key;
    $('notesaid').textContent = '';
    this.draw();
  }
  /** The change of one file as text that you can write on. */
  pre(path, diff) {
    const rows = numbered(diff).map((l) => ({ ...l, path })),
      pre = el('pre', 'lines'),
      pick = (i) => {
        pre.querySelector('.here')?.classList.remove('here');
        const e = pre.querySelector(`[data-i="${i}"]`);
        e?.classList.add('here');
        e?.scrollIntoView({ block: 'nearest' });
      };
    pre.append(
      ...rows.map((l, i) => {
        const e = el('span', `${kind(l.text)}${l.n ? ' can' : ''}`.trim(), l.text + '\n');
        if (l.n) [e.dataset.n, e.dataset.i, e.title] = [l.n, i, 'Click to write a note'];
        return e;
      }),
    );
    pre.tabIndex = 0;
    pre.setAttribute('role', 'group');
    pre.setAttribute('aria-label', `Changes in ${path}. Up and down choose a line, Enter writes a note`);
    pre.onclick = (e) => {
      const s = e.target.closest('.can');
      if (!s || String(getSelection())) return; // you marked some text
      pick(s.dataset.i);
      this.write(rows[s.dataset.i], s);
    };
    pre.onkeydown = (e) => {
      if (e.target !== pre) return;
      const here = pre.querySelector('.here'),
        can = [...pre.querySelectorAll('.can')],
        k = can.indexOf(here);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') pick((can[k + (e.key === 'ArrowDown' ? 1 : -1)] || here || can[0])?.dataset.i);
      else if (e.key === 'Enter' && here) this.write(rows[here.dataset.i], here);
      else return;
      e.preventDefault();
    };
    pre.mark = () => {
      for (const s of pre.querySelectorAll('.can')) s.classList.toggle('noted', this.list().some((x) => same(x, rows[s.dataset.i])));
    };
    pre.mark();
    return pre;
  }
  /** The field under a line. Whatever is in it is kept when you go elsewhere. */
  write(line, after) {
    this.put();
    const old = this.list().find((x) => same(x, line)),
      t = el('textarea'),
      ok = el('button', 'btn main', old ? 'Save' : 'Add note'),
      no = el('button', 'btn', old ? 'Remove' : 'Cancel'),
      box = el('div', 'note', t, el('div', 'row', ok, no)),
      pre = after.parentElement,
      back = () => pre.focus({ preventScroll: true });
    t.rows = 2;
    t.maxLength = 4000;
    t.value = old?.note || '';
    t.placeholder = 'What should be different here?';
    t.setAttribute('aria-label', `Note on line ${line.n}`);
    ok.type = no.type = 'button';
    ok.onclick = () => (this.put(), back());
    no.onclick = () => ((t.value = ''), this.put(), back());
    t.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') this.drop();
      else if (e.key === 'Enter' && !e.shiftKey) this.put();
      else return;
      e.preventDefault(); // Esc would close the window
      e.stopPropagation();
      back();
    };
    after.after(box);
    this.now = { line, t, box };
    t.focus();
  }
  drop() {
    this.now?.box.remove();
    this.now = null;
  }
  /** Takes over what is in the open field. Empty: no note on this line. */
  put() {
    if (!this.now) return;
    const { line, t } = this.now,
      note = t.value.trim(),
      l = this.list().filter((x) => !same(x, line));
    this.drop();
    if (note) l.push({ path: line.path, n: line.n, gone: line.gone, text: line.text, note });
    this.keep(l);
  }
  keep(l) {
    l.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.n - b.n || b.gone - a.gone));
    l.length ? this.all.set(this.key, l) : this.all.delete(this.key);
    $('notesaid').textContent = '';
    this.draw();
  }
  draw() {
    const l = this.list();
    $('notes').hidden = $('noteb').hidden = !l.length;
    $('noteb').textContent = `${l.length} note${l.length === 1 ? '' : 's'}`;
    for (const p of document.querySelectorAll('#chgl pre.lines')) p.mark();
    $('notel').replaceChildren(
      ...l.map((x) => {
        const b = el('button', 'btn', 'Remove');
        b.type = 'button';
        b.setAttribute('aria-label', `Remove the note on ${x.path}, line ${x.n}`);
        b.onclick = () => this.keep(this.list().filter((y) => y !== x));
        return el('li', '', el('span', '', el('small', '', `${x.path}, line ${x.n}${x.gone ? ', removed' : ''}`), x.note), b);
      }),
    );
    $('notem').textContent = message(l);
    $('notego').textContent = `Send ${l.length} note${l.length === 1 ? '' : 's'}`;
    this.state();
  }
  /** Whether it can take them now. */
  state() {
    if (!this.key || this.sending) return;
    const long = message(this.list()).length > MOST,
      why = long ? 'That is too long for one message. Send fewer notes at once.' : this.page.why(this.page.to());
    $('notego').disabled = !!why;
    $('notewhy').textContent = why;
  }
  async send() {
    if (this.now) return this.put(); // it joins the message first, so that you see all of it
    const key = this.key,
      l = this.list(),
      to = this.page.to();
    if (!l.length || !to || this.sending) return;
    this.sending = true;
    $('notego').disabled = true;
    $('notewhy').textContent = 'Sending…';
    const ok = await this.page.send(message(l), to.id);
    this.sending = false;
    if (ok) {
      // a note that you wrote meanwhile stays
      const left = (this.all.get(key) || []).filter((x) => !l.includes(x));
      left.length ? this.all.set(key, left) : this.all.delete(key);
    }
    if (this.key === key) {
      this.draw();
      if (ok) $('notesaid').textContent = `Sent to ${to.name}. Look again when it has finished.`;
    }
  }
}
