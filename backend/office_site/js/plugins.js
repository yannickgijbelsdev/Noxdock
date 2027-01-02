// Plugins on the page: which there are, which you allowed, and the window that shows one. They run in a sealed frame, see
// server/plugins.mjs. Your yes is for one exact version and stays in this browser, not in a file that an agent could write.
import { call, place } from './office.js';
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.plugins';
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter(Boolean));
  return e;
};
const button = (text, fn, main) => {
  const b = el('button', main ? 'btn main' : 'btn', text);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
/** What a plugin gets: what everybody in the room can see. No ids, accounts, folders or questions. */
export const view = (d) => ({
  now: d.now,
  agents: (d.agents || []).map((a) => ({ name: a.name, project: a.project, role: a.role, state: a.state, text: a.text, since: a.since, tool: a.source, helper: !!a.parent })),
});
export class Plugins {
  /** page: what main.js lends: { key(), opening(), present() } */
  constructor(page) {
    this.page = page;
    this.list = [];
    try {
      const j = JSON.parse(localStorage.getItem(KEY) || '{}');
      this.may = Object.fromEntries(Object.entries(j && typeof j === 'object' ? j : {}).filter(([, v]) => typeof v === 'string'));
    } catch {
      this.may = {};
    }
    $('plugsb').onclick = () => this.show();
    $('plugsx').onclick = () => $('plugs').close();
    $('plugx').onclick = () => $('plugd').close();
    $('plugd').onclose = () => $('plugf').replaceChildren(); // it ends with its window
    $('plugv').onclick = () => (this.on.length === 1 ? this.open(this.on[0]) : this.show());
    addEventListener('message', (e) => {
      const f = $('plugf').firstChild;
      if (f && e.source === f.contentWindow && e.data === 'ready') this.send();
    });
  }
  get on() {
    return this.list.filter((p) => this.may[p.id] === p.mark);
  }
  async load() {
    await this.page.opening();
    let j = {};
    try {
      const r = await call('api/plugins', { headers: { 'x-office-key': this.page.key() || '' }, cache: 'no-store' });
      j = await r.json();
    } catch {
      j = { error: 'The office program isn’t running. Open the office again.' };
    }
    this.list = j.list || [];
    $('plugv').hidden = !this.on.length;
    return j;
  }
  async show() {
    const j = await this.load();
    $('plugsn').textContent = j.error || (this.list.length ? '' : 'There are none yet.');
    $('plugsf').textContent = j.folder || '';
    $('plugsh').hidden = !j.folder;
    this.draw();
    if (!$('plugs').open) $('plugs').showModal();
  }
  draw() {
    $('plugsl').replaceChildren(
      ...this.list.map((p) => {
        const on = this.may[p.id] === p.mark,
          was = !on && this.may[p.id];
        return el(
          'li',
          on ? 'on' : '',
          el('b', '', p.name),
          el('small', '', was ? 'It has changed since you allowed it. Look at it again before you allow the new version.' : p.about || p.id),
          el('div', 'acts2', on && button('Show', () => this.open(p), true), on ? button('Take back', () => this.allow(p, false)) : button('Allow', () => this.allow(p, true))),
        );
      }),
    );
    $('plugsl').hidden = !this.list.length;
    $('plugv').hidden = !this.on.length;
  }
  allow(p, yes) {
    if (yes) this.may[p.id] = p.mark;
    else delete this.may[p.id];
    try {
      localStorage.setItem(place(KEY), JSON.stringify(this.may));
    } catch {
      // it lasts until the page closes
    }
    this.draw();
  }
  open(p) {
    if (this.may[p.id] !== p.mark || this.page.present()) return;
    $('plugs').close();
    $('plugt').textContent = p.name;
    const f = el('iframe');
    f.setAttribute('sandbox', 'allow-scripts'); // and so without the office's own address: no key, no storage, no requests
    f.title = p.name;
    f.src = `plugin?id=${encodeURIComponent(p.id)}&mark=${p.mark}`;
    $('plugf').replaceChildren(f);
    if (!$('plugd').open) $('plugd').showModal();
  }
  /** The feed. */
  take(d) {
    this.last = d;
    if (this.page.present() && $('plugd').open) $('plugd').close();
    this.send();
  }
  send() {
    if (this.last && !this.page.present()) $('plugf').firstChild?.contentWindow.postMessage(view(this.last), '*');
  }
}
