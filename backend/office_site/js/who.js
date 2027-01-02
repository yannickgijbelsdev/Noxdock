// The window where you choose characters: who is in the office, or who stands for one session.
import { PEOPLE, GROUPS, cast, face, keyOf, nameOf } from './cast.js';
const $ = (i) => document.getElementById(i);
const el = (t, x) => {
  const e = document.createElement(t);
  if (x !== undefined) e.textContent = x;
  return e;
};
export class Who {
  /** room: gives the current room, because the demo can switch to another one. */
  constructor(room) {
    this.room = room;
    this.a = null; // the agent to choose for; null: the office
    this.group = 'all';
    this.tiles = new Map();
    for (const [k, name] of Object.entries(GROUPS)) {
      const b = el('button', name);
      b.type = 'button';
      b.onclick = () => {
        this.group = k;
        $('whol').scrollTop = 0;
        this.show();
      };
      $('whog').append(b);
      b.dataset.g = k;
    }
    const tile = (id, name, small) => {
      const b = el('button'),
        i = el('img');
      b.type = 'button';
      if (id) {
        i.src = face(id);
        i.loading = 'lazy';
        i.alt = '';
        b.append(i);
      } else {
        const s = el('i');
        s.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3.500c5 0 4 10 9 10H20M4 17h3.500c1.600 0 2.600-1 3.300-2.300M13.200 9.300C13.900 8 14.900 7 16.500 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500"/></svg>';
        b.append(s);
      }
      b.append(el('b', name), el('small', small), el('em'));
      b.onclick = () => this.pick(id);
      $('whol').append(b);
      this.tiles.set(id, b);
    };
    tile(null, 'Automatic', 'Somebody who is free');
    for (const p of PEOPLE) tile(p.id, p.name, p.wears);
    $('whox').onclick = () => $('who').close();
    $('whom').onclick = (e) => {
      const m = e.target.dataset.m;
      if (m === 'any') cast.setCrew(null);
      else if (m && !cast.crew) cast.setCrew(this.here());
    };
    // the arrow keys move through the pictures, so that Tab doesn't have to pass all of them
    $('whol').addEventListener('keydown', (e) => {
      const L = [...$('whol').children].filter((b) => !b.hidden),
        i = L.indexOf(document.activeElement),
        w = L.filter((b) => b.offsetTop === L[0].offsetTop).length,
        to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + w, ArrowUp: i - w, Home: 0, End: L.length - 1 }[e.key];
      if (i < 0 || to === undefined) return;
      e.preventDefault();
      if (L[to]) this.focus(L[to]);
    });
  }
  focus(b) {
    for (const x of this.tiles.values()) x.tabIndex = x === b ? 0 : -1;
    b.focus();
  }
  here() {
    return this.room()
      .agents.filter((a) => a.off && !a.going)
      .map((a) => a.want || a.av);
  }
  open(a) {
    this.a = a;
    this.group = 'all';
    this.said = '';
    this.show(true);
    if (!$('who').open) $('who').showModal();
    $('whol').scrollTop = 0;
    const on = [...this.tiles.values()].find((b) => !b.hidden && b.tabIndex === 0);
    if (a) on?.scrollIntoView({ block: 'center' });
  }
  pick(id) {
    const S = this.room(),
      a = this.a;
    if (a) {
      if (a.you ? S.you !== a : !S.agents.includes(a) || a.off || a.leaving) return $('who').close();
      const old = a.want || a.av,
        key = keyOf(a);
      let to = id;
      if (a.you) this.onYou?.(id);
      else cast.choose(key, id, old);
      if (!id) {
        const used = S.looks(a);
        to = cast.order(a.d.id || 'you').find((x) => !used.has(x) && x !== old);
      }
      if (!to || to === old) return this.show();
      // two people never look the same: whoever has this look takes the old one
      const o = S.agents.find((x) => x !== a && (x.want || x.av) === to);
      if (o) S.look(o, old);
      if (o?.off) S.fun.stop(o);
      if (a.playing) a.playing = 'end';
      S.look(a, to);
      this.said = id ? a.you ? `You look like ${nameOf(id)} now.` : `${a.name} is ${nameOf(id)} now.` : a.you ? 'You get a look that is free.' : `${a.name} gets whoever is free.`;
      return this.show();
    }
    const L = cast.crew || this.here(),
      on = !L.includes(id);
    this.said = '';
    cast.setCrew(on ? [...L, id] : L.filter((x) => x !== id));
    if (on && S.fun) {
      S.fun.bring(id);
      if (S.fun.mode !== 'off') this.said = `${nameOf(id)} is coming in.`;
    }
    this.show();
  }
  /** Brings the window up to date. It costs nothing while it's closed. */
  show(force) {
    if (!force && !$('who').open) return;
    const S = this.room(),
      a = this.a,
      key = a && keyOf(a),
      now = a && (a.want || a.av),
      own = a?.you ? this.yours?.() === now : now && cast.chosen(key, now),
      crew = cast.crew || this.here(),
      users = new Map(S.agents.filter((x) => !x.off && x !== a).map((x) => [x.want || x.av, x.name]));
    $('whot').textContent = a?.you ? 'Who are you?' : a ? `Who is ${a.name}?` : 'Who is in the office?';
    $('whos').textContent = !a
      ? `Pick the people you like to see. Up to ${S.fun?.cap === 7 ? 'seven' : 'ten'} are here at once, and the others take turns. New sessions get them first.`
      : a.you
        ? "Choose how you look when you walk around. You aren't a session, and never count as one."
        : a.d.parent
          ? 'Choose a character. Helpers with this name get it from now on.'
          : `Choose a character. Sessions in ${a.d.project || a.name} get it from now on.`;
    $('whom').hidden = !!a;
    for (const b of $('whom').children) b.setAttribute('aria-pressed', (b.dataset.m === 'any') === !cast.crew);
    for (const b of $('whog').children) b.setAttribute('aria-pressed', b.dataset.g === this.group);
    let first = null,
      on = null;
    for (const [id, b] of this.tiles) {
      const p = PEOPLE.find((x) => x.id === id),
        sel = a ? (id ? own && id === now : !own) : crew.includes(id);
      b.hidden = id ? this.group !== 'all' && p.group !== this.group : !a;
      b.setAttribute('aria-pressed', !!sel);
      b.tabIndex = -1;
      const tag = id && a && !own && id === now ? 'Now' : users.get(id) || '';
      b.lastChild.textContent = tag;
      b.lastChild.hidden = !tag;
      if (b.hidden) continue;
      first ??= b;
      if (sel) on ??= b;
      if (b === document.activeElement) on = b;
    }
    (on || first).tabIndex = 0;
    $('whon').textContent =
      this.said ||
      (a
        ? ''
        : cast.crew
          ? `${cast.crew.length} chosen`
          : S.fun?.mode === 'off'
            ? 'Nobody stays off duty right now. See Off duty.'
            : '');
  }
}
