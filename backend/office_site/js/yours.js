// What makes the office yours: moods, what the walls show, pictures, a thing on each project's desk, which alerts you get, hiding
// names while you present, and taking all of it to another browser. Kept in this browser. It never touches a session.
const $ = (i) => document.getElementById(i),
  KEY = 'agent-office.yours';
/** The browser keys that Save my choices takes along. Never the key for answering, which isn't kept there. */
export const KEPT = ['picture', 'people', 'offduty', 'you', 'yours', 'term'].map((k) => `agent-office.${k}`);
export const ITEMS = { '': 'Nothing', plant: 'Plant', duck: 'Rubber duck', trophy: 'Trophy', rocket: 'Rocket', globe: 'Globe' };
export const WALLS = ['usual', 'costs', 'pulls'];
export const APPEARANCES = ['system', 'room', 'light', 'dark'];
export const RULES = { need: true, long: true, stuck: true, done: true, money: true, limit: true, checks: true, longMin: 10, quiet: false, from: 22, to: 7 };
/** What each mood changes. All of it can also be set one by one. */
export const MOODS = {
  focus: { look: { theme: 'hq', weather: 'clear', tags: false, ambience: false, director: false, realtime: false }, day: 1, fun: 'quiet' },
  cozy: { look: { theme: 'hq', weather: 'rain', tags: true, ambience: true, director: false, realtime: false }, day: 0.3, fun: 'always' },
  night: { look: { theme: 'noc', weather: 'clear', tags: true, ambience: true, director: false, realtime: false }, day: 0, fun: 'always' },
};
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}),
  hour = (x, d) => (Number.isInteger(x) && x >= 0 && x < 24 ? x : d);
/** Only what the office knows, so that a file from somewhere else can't bring in anything different. */
export function cleanYours(x) {
  const j = obj(x),
    r = obj(j.rules),
    rules = { ...RULES };
  for (const k of ['need', 'long', 'stuck', 'done', 'money', 'limit', 'checks', 'quiet']) if (typeof r[k] === 'boolean') rules[k] = r[k];
  if ([5, 10, 20, 30].includes(r.longMin)) rules.longMin = r.longMin;
  rules.from = hour(r.from, RULES.from);
  rules.to = hour(r.to, RULES.to);
  return {
    present: j.present === true,
    brief: j.brief !== false,
    machine: j.machine !== false,
    clock: j.clock !== false,
    appearance: APPEARANCES.includes(j.appearance) ? j.appearance : 'system',
    board: WALLS.includes(j.board) ? j.board : 'usual',
    meet: WALLS.includes(j.meet) ? j.meet : 'usual',
    items: Object.fromEntries(Object.entries(obj(j.items)).filter(([k, v]) => k !== '__proto__' && v && Object.hasOwn(ITEMS, v))),
    art: [0, 1, 2].map((i) => (typeof j.art?.[i] === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(j.art[i]) ? j.art[i] : null)),
    rules,
  };
}
/** Whether it's a time you don't want alerts. The hours may go over midnight. */
export const quietNow = (r, d = new Date()) => {
  const h = d.getHours();
  return r.quiet && r.from !== r.to && (r.from < r.to ? h >= r.from && h < r.to : h >= r.from || h < r.to);
};
const DOES = { edit: 'Editing a file', read: 'Reading', run: 'Running a command', web: 'Reading a web page', plan: 'Planning', delegate: 'Briefing a helper' };
/** Takes everything out of the picture that could tell who a project is for. The same project keeps its number. */
export class Mask {
  constructor() {
    this.n = new Map();
  }
  name(p) {
    if (!this.n.has(p)) this.n.set(p, this.n.size + 1);
    return `Project ${this.n.get(p)}`;
  }
  picture(d) {
    const by = new Map();
    return {
      ...d,
      agents: d.agents.map((a) => {
        const own = a.project || a.name,
          alias = this.name(own),
          k = (by.get(alias) || 0) + (a.parent ? 0 : 1);
        if (!a.parent) by.set(alias, k);
        return {
          ...a,
          key: a.key || own, // for the character and the thing on the desk, never shown
          project: alias,
          name: a.parent ? 'Helper' : k > 1 ? `${alias} (${k})` : alias,
          role: a.parent ? 'Helper' : 'Session',
          job: '',
          account: 'default',
          computer: '',
          text: a.state === 'work' ? DOES[a.kind] || 'Using a tool' : a.state === 'need' ? 'Needs you' : a.state === 'think' ? 'Thinking' : a.text,
          need: a.need ? 'Needs you' : null,
          ask: '',
          log: [],
        };
      }),
    };
  }
}
/** Reads a file made by Save my choices. Returns what to store, or null when it isn't one. */
export function readChoices(text) {
  try {
    const j = JSON.parse(text);
    if (j?.kind !== 'agent-office-choices') return null;
    const out = {};
    for (const k of KEPT) if (j.choices?.[k] && typeof j.choices[k] === 'object') out[k] = j.choices[k];
    if (out[KEY]) out[KEY] = cleanYours(out[KEY]);
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}
export class Yours {
  /** page: what main.js lends: { say, mood(m), changed(what), people } */
  constructor(page) {
    this.page = page;
    let j = null;
    try {
      j = JSON.parse(localStorage.getItem(KEY));
    } catch {
      // private windows may refuse storage; the usual choices then
    }
    this.set = cleanYours(j);
    this.mask = new Mask();
    this.wire();
  }
  save(what) {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.set));
    } catch {
      this.page.say("The browser couldn't keep that. It lasts until you close this page.");
    }
    this.show();
    this.page.changed(what);
  }
  item(key) {
    return this.set.items[key] || '';
  }
  setItem(key, v) {
    if (v) this.set.items[key] = v;
    else delete this.set.items[key];
    this.save('items');
  }
  wire() {
    const s = this.set;
    $('yoursb').onclick = () => {
      this.show();
      $('yours').showModal();
    };
    $('yoursx').onclick = () => $('yours').close();
    $('moods').onclick = (e) => {
      const m = MOODS[e.target.dataset.m];
      if (!m) return;
      this.page.mood(m);
      this.page.say(`${e.target.textContent} is on.`);
    };
    $('yappear').onclick = (e) => {
      const a = e.target.dataset.a;
      if (!APPEARANCES.includes(a)) return;
      s.appearance = a;
      this.save('appearance');
    };
    $('ypresent').onchange = (e) => {
      s.present = e.target.checked;
      this.save('present');
    };
    $('yclock').onchange = (e) => {
      s.clock = e.target.checked;
      this.save('clock');
    };
    $('ymachine').onchange = (e) => {
      s.machine = e.target.checked;
      this.save('machine');
    };
    $('ybrief').onchange = (e) => {
      s.brief = e.target.checked;
      this.save('brief');
    };
    for (const k of ['board', 'meet'])
      $(`y${k}`).onchange = (e) => {
        s[k] = e.target.value;
        this.save('walls');
      };
    for (const b of document.querySelectorAll('#yrules input[type=checkbox]'))
      b.onchange = () => {
        s.rules[b.name] = b.checked;
        this.save('rules');
      };
    for (const k of ['longMin', 'from', 'to'])
      $(`y${k}`).onchange = (e) => {
        s.rules[k] = +e.target.value;
        this.save('rules');
      };
    for (const k of ['from', 'to'])
      $(`y${k}`).replaceChildren(...Array.from({ length: 24 }, (_, h) => new Option(new Date(2026, 0, 1, h).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), h)));
    [...document.querySelectorAll('#yart button')].forEach((b) => {
      const i = +b.dataset.i;
      b.onclick = () => {
        if (s.art[i]) {
          s.art[i] = null;
          this.save('art');
        } else {
          this.slot = i;
          $('yfile').click();
        }
      };
    });
    $('yfile').onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const b = await createImageBitmap(f),
          c = document.createElement('canvas'),
          k = Math.max(520 / b.width, 720 / b.height);
        c.width = 520;
        c.height = 720;
        c.getContext('2d').drawImage(b, (520 - b.width * k) / 2, (720 - b.height * k) / 2, b.width * k, b.height * k);
        s.art[this.slot] = c.toDataURL('image/jpeg', 0.86);
        this.save('art');
      } catch {
        this.page.say("That file isn't a picture this browser can open.");
      }
    };
    $('ysave').onclick = () => {
      const choices = {};
      for (const k of KEPT)
        try {
          const v = JSON.parse(localStorage.getItem(k));
          if (v) choices[k] = v;
        } catch {
          // nothing chosen there yet
        }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'agent-office-choices', v: 1, choices }, null, 1)], { type: 'application/json' }));
      a.download = 'agent-office-choices.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    $('yload').onclick = () => $('yjson').click();
    $('yjson').onchange = async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      const got = f.size < 6e6 && readChoices(await f.text());
      if (!got) return ($('ysaid').textContent = "That file wasn't made by Save my choices.");
      try {
        for (const [k, v] of Object.entries(got)) localStorage.setItem(k, JSON.stringify(v));
        location.reload();
      } catch {
        $('ysaid').textContent = "The browser couldn't keep all of it.";
      }
    };
    this.show();
  }
  show() {
    const s = this.set,
      r = s.rules;
    document.body.classList.toggle('present', s.present);
    $('ypresent').checked = s.present;
    $('ybrief').checked = s.brief;
    $('ymachine').checked = s.machine;
    $('yclock').checked = s.clock;
    $('yboard').value = s.board;
    $('ymeet').value = s.meet;
    for (const b of $('yappear').children) b.setAttribute('aria-pressed', b.dataset.a === s.appearance);
    for (const b of document.querySelectorAll('#yrules input[type=checkbox]')) b.checked = r[b.name];
    for (const k of ['longMin', 'from', 'to']) $(`y${k}`).value = r[k];
    $('yfrom').disabled = $('yto').disabled = !r.quiet;
    for (const b of document.querySelectorAll('#yart button')) {
      const p = s.art[+b.dataset.i];
      b.style.backgroundImage = p ? `url(${p})` : '';
      b.classList.toggle('has', !!p);
      b.textContent = p ? 'Remove' : 'Add a picture';
    }
  }
}
