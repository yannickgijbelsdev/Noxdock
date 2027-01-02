// What you can do with one session from its card: read the conversation and write to it, see what changed in its folder, stop it.
// Only for the page with the key. The server reads all of it when you open it (server/talk.mjs, server/changes.mjs), nothing is kept.
import { call } from './office.js';
import { finished } from './turn.js';
import { Notes } from './notes.js';
import { formatDuration } from './activity.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y || y === 0));
  return e;
};
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Messages with the steps between them put together: [{ who, text } | { steps: [text] }] */
export function together(l) {
  const out = [];
  for (const m of l) {
    if (m.who !== 'step') out.push(m);
    else if (out.at(-1)?.steps) out.at(-1).steps.push(m.text);
    else out.push({ steps: [m.text] });
  }
  return out;
}
/** A text with its blocks of code: [[isCode, text]] */
export const blocks = (t) =>
  t
    .split(/^[ \t]*```[^\n]*\n?/m)
    .map((x, i) => [i % 2 === 1, x.replace(/^\n+|\s+$/g, '')])
    .filter(([, x]) => x);
/** Total added and removed lines across the currently selected files. */
export const totalDelta = (files) => {
  let plus = 0,
    minus = 0;
  for (const f of files || []) {
    if (!f.on) continue;
    plus += f.plus || 0;
    minus += f.minus || 0;
  }
  return { plus, minus };
};
export class Session {
  /** page: what main.js lends: { control, say, find(id): what the feed says about a session, locked(): the lock covers the page } */
  constructor(page) {
    this.page = page;
    $('ptalk').onclick = () => this.talk();
    $('pchg').onclick = () => window.noxdock.open(this.d);
    $('pwork').onclick = () => window.noxdock.work(this.d);
    const go = this.ask.bind(this);
    // the same window for a session and for a task of the board
    this.folderAsk = (what, body, id, where) => go(what, { ...body, ...(this.task && { task: this.task.id }) }, id, where);
    $('pstop').onclick = async () => (await this.ask('stop', {}, this.d?.id)) && page.say('Told it to stop.');
    $('talkx').onclick = () => $('talkd').close();
    $('chgx').onclick = () => $('chgd').close();
    $('talkd').onclose = () => {
      clearTimeout(this.again);
      this.id = null;
      this.lastMsgs = [];
      if ($('talkq')) $('talkq').value = '';
      $('talkl').replaceChildren(); // nothing of it stays on the page
    };
    $('talkq')?.addEventListener('input', () => this.draw(this.lastMsgs || [], false));
    $('chgall')?.addEventListener('click', () => {
      const selectable = (this.files || []).filter((f) => f.state !== 'conflict');
      const allOn = selectable.every((f) => f.on);
      for (const f of selectable) f.on = !allOn;
      for (const inp of $('chgl').querySelectorAll('input[type=checkbox]:not(:disabled)')) inp.checked = !allOn;
      this.chosen();
    });
    this.notes = new Notes({
      to: () => page.find(this.task ? this.task.session : this.folder),
      why: (d) => this.why(d),
      send: (text, id) => this.ask('say', { text }, id, $('notesaid')),
      say: page.say,
    });
    $('chgd').onclose = () => {
      this.notes.open('');
      this.folder = null;
      $('chgl').replaceChildren();
    };
    $('talkf').onsubmit = async (e) => {
      e.preventDefault();
      const t = $('talkt'),
        id = this.id,
        text = t.value;
      if (!text.trim() || $('talkgo').disabled) return;
      $('talkgo').disabled = true;
      $('talkn').textContent = 'Sending…';
      const ok = await this.ask('say', { text }, id);
      if (ok) {
        page.control.drafts.delete(id);
        t.value = '';
      }
      this.state();
      this.load();
    };
    $('talkt').oninput = () => page.control.drafts.set(this.id, $('talkt').value);
    $('talkt').onkeydown = (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      $('talkf').requestSubmit();
    };
    $('talkask').onclick = () => $('talkd').close();
    $('chgf').onsubmit = (e) => {
      e.preventDefault();
      this.commit();
    };
    $('chgu').onclick = () => this.undo();
    $('chgb').onclick = () => this.back();
    $('chga').onclick = () => this.look();
  }
  /** Brings the card up to date. d: null when there's no real session to do something with. */
  card(d) {
    const may = !!(d?.open || d?.work); // Noxdock: there is a run or a flow to show, or you can give work
    this.d = may ? d : null;
    $('pdo').hidden = !may;
    if (!may) return;
    $('pwork').hidden = !d.work;
    $('pchg').hidden = !d.open;
    $('pterm').hidden = !d.term;
    $('pstop').hidden = !d.term || !['work', 'think'].includes(d.state);
  }
  /** Returns the answer, or null after saying what's wrong. where: an element for that. */
  async ask(what, body, id, where) {
    let j;
    try {
      const r = await call(`api/control/${what}`, { method: 'POST', headers: { 'x-office-key': this.page.control.key || '', 'content-type': 'application/json' }, body: JSON.stringify({ session: id, ...body }), cache: 'no-store' });
      j = await r.json();
      if (r.ok) return j;
    } catch {
      j = { error: 'The office program isn’t running. Open the office again.' };
    }
    if (where) where.textContent = j.error;
    else this.page.say(j.error);
    return null;
  }
  /** What it did in the turn that is over: what you asked, its last words, and the numbers. Read once, when its panel opens, and gone with it. */
  async recap(d) {
    const key = d && finished(d) && !this.page.locked() ? `${d.id} ${d.since}` : '',
      box = $('pdid');
    if (key === this.told) return;
    this.told = key;
    box.hidden = !key;
    box.replaceChildren();
    if (!key) return;
    const wait = el('p', 'soft', 'One moment.');
    box.append(el('h3', '', 'What happened'), wait);
    let r;
    for (let i = 0; i < 2; i++) {
      r = await this.ask('last', {}, d.id, wait);
      if (this.told !== key) return;
      if (!r || r.said) break;
      await new Promise((ok) => setTimeout(ok, 1500)); // the tool may still be writing its last words down
      if (this.told !== key) return;
    }
    if (!r) return;
    const n = r.did,
      said = el('div', 'said', ...(r.said ? blocks(r.said).map(([code, t]) => el(code ? 'pre' : 'p', '', t)) : [el('p', 'soft', 'It said nothing at the end.')]));
    said.tabIndex = 0;
    said.setAttribute('role', 'group');
    said.setAttribute('aria-label', 'Its last message');
    wait.remove();
    if (n) box.append(el('p', 'nums', [count(n.steps, 'step'), n.files && `${count(n.files, 'file')} changed`, formatDuration(n.ms)].filter(Boolean).join(', ')));
    if (r.asked) box.append(el('small', '', 'You asked'), el('p', 'asked', r.asked));
    box.append(el('small', '', 'It said'), said);
  }
  // the conversation
  talk() {
    if (!this.d) return;
    this.id = this.d.id;
    this.was = '';
    $('talkh').textContent = this.d.name;
    $('talkt').value = this.page.control.drafts.get(this.id) || '';
    $('talkl').replaceChildren(el('p', 'soft', 'One moment.'));
    this.state();
    $('talkd').showModal();
    this.load(true);
  }
  /** Why a session can't take a message from here right now, or ''. */
  why(d) {
    if (!d) return 'This session has ended.';
    if (this.page.control.open.has(d.id) || (d.term && ['idle', 'failed'].includes(d.state))) return '';
    if (d.need) return 'Answer its question first.';
    return ['idle', 'failed'].includes(d.state)
      ? 'You can write to it where it’s running. To write here, start it with New task, or switch on “Answer from this page” in Settings.'
      : 'You can send when it has finished its turn.';
  }
  state() {
    const d = this.page.find(this.id),
      why = this.why(d);
    $('talks').textContent = d ? d.text : 'This session has ended';
    $('talkask').hidden = !d?.need;
    $('talkgo').disabled = !!why;
    $('talkn').textContent = d ? why : ''; // the line above says that it has ended
  }
  async load(first) {
    const id = this.id;
    clearTimeout(this.again);
    if (!id) return;
    const r = await this.ask('talk', {}, id, $('talksaid'));
    if (this.id !== id) return;
    if (r) {
      $('talksaid').textContent = r.more ? 'Only the last part shows here.' : '';
      const mark = JSON.stringify(r.messages);
      if (mark !== this.was) {
        this.was = mark;
        this.draw(r.messages, first);
      }
    } else if (first) $('talkl').replaceChildren();
    const d = this.page.find(id);
    this.again = setTimeout(() => this.load(), d && ['work', 'think'].includes(d.state) ? 2000 : 6000);
  }
  draw(l, first) {
    this.lastMsgs = l;
    const box = $('talkl'),
      view = box.parentElement,
      q = ($('talkq')?.value || '').trim().toLowerCase(),
      end = first || (!q && view.scrollHeight - view.scrollTop - view.clientHeight < 60),
      open = new Set([...box.querySelectorAll('details[open]')].map((x) => x.dataset.n));
    const items = together(l).filter((m) => {
      if (!q) return true;
      if (m.steps) return m.steps.some((s) => s.toLowerCase().includes(q));
      return (m.text || '').toLowerCase().includes(q);
    });
    box.replaceChildren(
      ...items.map((m, n) => {
        if (m.steps) {
          const s = el('details', 'steps', el('summary', '', count(m.steps.length, 'step')), el('ul', '', ...m.steps.map((t) => el('li', '', t))));
          s.dataset.n = n;
          s.open = open.has(String(n)) || !!q;
          return s;
        }
        return el(
          'article',
          m.who,
          el('h3', '', m.who === 'you' ? 'You' : $('talkh').textContent),
          ...blocks(m.text).map(([code, t]) => {
            if (!code) return el('p', '', t);
            const pre = el('pre', '', t),
              cp = el('button', 'cpbtn', 'Copy');
            cp.type = 'button';
            cp.onclick = () => {
              navigator.clipboard?.writeText(t).then(
                () => {
                  cp.textContent = 'Copied';
                  setTimeout(() => (cp.textContent = 'Copy'), 1500);
                },
                () => this.page.say?.('The browser didn’t allow copying.'),
              );
            };
            return el('div', 'codewrap', cp, pre);
          }),
        );
      }),
    );
    if (!l.length) box.append(el('p', 'soft', 'Nothing was said yet.'));
    else if (!items.length) box.append(el('p', 'soft', `No messages match “${$('talkq')?.value.trim()}”.`));
    if (end) view.scrollTop = view.scrollHeight;
  }
  /** The feed has something new. */
  news() {
    if ($('talkd').open) this.state();
    if ($('chgd').open) this.notes.state();
  }
  // what changed in its folder
  /** task: one from the board, instead of the chosen session. */
  changes(task) {
    if (!task && !this.d) return;
    this.task = task || null;
    this.folder = task ? task.id : this.d.id;
    this.undone = null;
    $('chgm').value = '';
    $('chgp').textContent = 'One moment.';
    for (const x of ['chgf', 'chgb', 'chga']) $(x).hidden = true;
    $('chgsaid').textContent = '';
    $('chgl').replaceChildren();
    $('chgd').showModal();
    this.notes.open(this.folder);
    this.look();
  }
  async look() {
    const id = this.folder,
      off = new Set((this.files || []).filter((f) => !f.on).map((f) => f.path)),
      r = await this.folderAsk('changes', {}, id, $('chgp'));
    if (this.folder !== id) return;
    this.sure = false;
    this.files = (r?.files || []).map((f) => ({ ...f, on: f.state !== 'conflict' && !off.has(f.path) }));
    $('chga').hidden = !r || !!r.none;
    $('chgb').hidden = !this.undone;
    $('chgf').hidden = !this.files.length;
    $('chgl').hidden = !this.files.length;
    if ($('chgbar')) $('chgbar').hidden = !this.files.length;
    if (!r) return;
    $('chgp').textContent =
      r.none ||
      (this.files.length
        ? `Different from the last commit${r.branch ? `, on the branch ${r.branch}` : ''}. Changes that you or others made in this folder are in here too.${r.more ? ` ${count(r.more, 'more file')} not shown.` : ''}`
        : 'Everything is committed. There’s nothing new in this folder.');
    this.notes.put(); // the field goes with the old lines
    $('chgl').replaceChildren(...this.files.map((f) => this.row(f)));
    this.chosen();
  }
  row(f) {
    const box = el('input'),
      view = el('div', 'diff'),
      cut = f.path.lastIndexOf('/') + 1,
      stat = f.plus || f.minus ? el('small', 'num', f.plus ? el('span', 'add', `+${f.plus}`) : '', f.minus ? el('span', 'del', `−${f.minus}`) : '') : el('small', 'num'),
      name = el('button', '', el('span', '', el('b', '', f.path.slice(cut)), el('small', '', f.path.slice(0, cut))), el('small', '', { new: 'New', deleted: 'Deleted', conflict: 'Conflict' }[f.state] || ''), stat);
    box.type = 'checkbox';
    box.checked = f.on;
    box.disabled = f.state === 'conflict';
    box.setAttribute('aria-label', f.path);
    box.onchange = () => {
      f.on = box.checked;
      this.chosen();
    };
    name.type = 'button';
    name.setAttribute('aria-expanded', false);
    view.hidden = true;
    name.onclick = async () => {
      view.hidden = !view.hidden;
      name.setAttribute('aria-expanded', !view.hidden);
      if (view.hidden) return void (view.contains(this.notes.now?.box) && this.notes.put());
      view.textContent = 'One moment.';
      const r = await this.folderAsk('changes', { file: f.path }, this.folder, view);
      if (!r) return;
      if (r.mark !== f.mark) return (view.textContent = 'This file has just changed. Look again.');
      if (r.note) return void view.replaceChildren(el('p', 'soft', r.note));
      const cp = el('button', 'cpbtn', 'Copy diff');
      cp.type = 'button';
      cp.onclick = () => {
        navigator.clipboard?.writeText(r.text).then(
          () => {
            cp.textContent = 'Copied';
            setTimeout(() => (cp.textContent = 'Copy diff'), 1500);
          },
          () => this.page.say?.('The browser didn’t allow copying.'),
        );
      };
      view.replaceChildren(el('div', 'codewrap', cp, this.notes.pre(f.path, r.text)));
    };
    return el('li', '', box, name, view);
  }
  chosen() {
    const n = this.files.filter((f) => f.on).length,
      selectable = this.files.filter((f) => f.state !== 'conflict'),
      allOn = selectable.length > 0 && selectable.every((f) => f.on),
      { plus, minus } = totalDelta(this.files);
    this.sure = false;
    $('chgc').textContent = n ? `Commit ${count(n, 'file')}` : 'Commit';
    $('chgu').textContent = n ? `Undo ${count(n, 'file')}` : 'Undo';
    $('chgc').disabled = $('chgu').disabled = !n;
    if ($('chgall')) $('chgall').textContent = allOn ? 'Select none' : 'Select all';
    const tot = $('chgtot');
    if (tot) {
      tot.replaceChildren(
        el('span', '', `${count(n, 'file')} selected`),
        plus ? el('span', 'add', `+${plus}`) : '',
        minus ? el('span', 'del', `−${minus}`) : '',
      );
    }
  }
  want() {
    return this.files.filter((f) => f.on).map(({ path, mark }) => ({ path, mark }));
  }
  async do(what, body, done) {
    for (const x of ['chgc', 'chgu', 'chgb']) $(x).disabled = true;
    $('chgsaid').textContent = 'One moment.';
    const r = await this.folderAsk(what, body, this.folder, $('chgsaid'));
    $('chgb').disabled = false;
    if (r) {
      done(r);
      await this.look();
    } else this.chosen();
  }
  commit() {
    if (!$('chgm').value.trim()) return ($('chgsaid').textContent = 'Write what this change does first.'), $('chgm').focus();
    this.do('commit', { files: this.want(), message: $('chgm').value }, (r) => {
      $('chgm').value = '';
      $('chgsaid').textContent = `Committed as ${r.commit}. It’s on this computer only, until you push it.`;
    });
  }
  undo() {
    if (!this.sure) {
      this.sure = true;
      $('chgu').textContent = 'Really undo?';
      return;
    }
    this.do('undo', { files: this.want() }, (r) => {
      this.undone = r.undone;
      $('chgsaid').textContent = 'Undone. You can bring it back, here or later with “git stash”.';
    });
  }
  back() {
    this.do('back', { id: this.undone }, () => {
      this.undone = null;
      $('chgsaid').textContent = 'It’s back.';
    });
  }
}
