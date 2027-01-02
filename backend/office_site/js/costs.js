// What LiteLLM says work has cost: a view with blocks of a few hours, budgets and projects, and the same on a wall. The server
// collects it (server/costs.mjs), so there are no gaps when this page is closed. Never added to a subscription.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y !== null && y !== undefined && y !== ''));
  return e;
};
export const usd = (n) => (n === null || n === undefined ? '–' : n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: n < 1000 ? 2 : 0, maximumFractionDigits: n < 1000 ? 2 : 0 })}`);
const HOUR = 3600e3,
  DAY = 24 * HOUR,
  clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
  date = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }),
  midnight = (t, n = 0) => {
    const d = new Date(t);
    return +new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  };
let now = null,
  demo = false,
  mode = 'hours',
  redraw = null;
export const costs = () => now;
/** Bars for the view and the wall. Hours: the last three days. Days: the last 31. */
export function bars(r, kind) {
  if (kind === 'days') {
    const from = midnight(r.now, -30),
      by = new Map(r.days.map((d) => [d.day, d.cost])),
      out = [];
    for (let i = -30; i <= 0; i++) {
      const f = midnight(r.now, i),
        d = new Date(f),
        k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (by.has(k)) out.push({ f, t: midnight(r.now, i + 1), cost: by.get(k), name: date(f) });
    }
    return { from, to: midnight(r.now, 1), list: out };
  }
  const from = midnight(r.now, -2),
    every = r.settings.every * HOUR;
  return {
    from,
    to: midnight(r.now, 1),
    list: r.blocks
      .filter((b) => b.t > from)
      .map((b) => ({
        ...b,
        f0: b.f,
        f: Math.max(b.f, from),
        long: b.t - b.f > every * 1.25,
        name: `${date(b.f)}, ${clock(b.f)} to ${midnight(b.f) === midnight(b.t) ? '' : `${date(b.t)}, `}${clock(b.t)}`,
      })),
  };
}
/** A round number at or above the highest bar. */
export const topOf = (n) => {
  if (!(n > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 5, 10].map((k) => k * p).find((k) => k >= n * 0.999);
};
function chart(r) {
  const { from, to, list } = bars(r, mode),
    top = topOf(Math.max(0, ...list.map((b) => b.cost))),
    tip = el('div', 'ctip'),
    plot = el('div', 'cplot'),
    x = (t) => ((t - from) / (to - from)) * 100;
  tip.hidden = true;
  for (const v of [top, top / 2]) {
    const g = el('i', 'cgrid', el('span', '', usd(v)));
    g.style.bottom = `${(v / top) * 100}%`;
    plot.append(g);
  }
  for (const b of list) {
    const e = el('button', `cbar${b.long ? ' long' : ''}`, el('i')),
      say = `${b.name}: ${usd(b.cost)}${b.long ? ', checked late, so it is one longer block' : ''}`;
    e.type = 'button';
    e.setAttribute('aria-label', say);
    e.style.left = `${x(b.f)}%`;
    e.style.width = `${x(b.t) - x(b.f)}%`;
    e.firstChild.style.height = `${(b.cost / top) * 100}%`;
    const on = () => {
      tip.replaceChildren(el('b', '', usd(b.cost)), el('span', '', b.name), b.long ? el('span', '', 'Checked late: one longer block') : '');
      tip.hidden = false;
      tip.style.left = `${Math.min(80, Math.max(20, (x(b.f) + x(b.t)) / 2))}%`;
    };
    e.onpointerenter = e.onfocus = e.onclick = on;
    e.onpointerleave = e.onblur = () => (tip.hidden = true);
    plot.append(e);
  }
  const axis = el('div', 'caxis');
  for (let i = 0; mode === 'hours' ? i < 3 : i <= 30; i += mode === 'hours' ? 1 : 7) {
    const t = mode === 'hours' ? midnight(from, i) : midnight(from, i),
      s = el('span', '', date(t));
    s.style.left = `${x(t)}%`;
    axis.append(s);
  }
  const rows = [...list].reverse();
  return el(
    'div',
    '',
    el('div', 'cbox', plot, tip),
    axis,
    list.length ? '' : el('p', 'soft', mode === 'hours' ? `The first block shows after the next check. LiteLLM gives totals per day, so it takes two checks to know what a few hours cost.` : 'No costs yet.'),
    rows.length
      ? el(
          'details',
          '',
          el('summary', '', 'As a table'),
          el('table', '', el('tbody', '', ...rows.map((b) => el('tr', '', el('th', '', b.name), el('td', '', usd(b.cost)))))),
        )
      : '',
  );
}
const meter = (name, used, max) => {
  const i = el('i'),
    p = used === null ? 0 : (used / max) * 100;
  i.style.width = `${Math.min(100, p)}%`;
  return el('div', 'uw', el('b', '', name), el('div', `ubar${p >= 80 ? ' hot' : ''}`, i), el('em', '', used === null ? '–' : `${Math.round(p)}%`), el('small', '', `${usd(used)} of ${usd(max)}`));
};
/** Today against a usual day, in words. */
export function compared(r) {
  if (r.today === null || !r.usual) return '';
  const k = r.today / r.usual;
  return k > 1.25 ? `Today is already ${k >= 2 ? `${k.toFixed(1)} times` : `${Math.round((k - 1) * 100)}% above`} a usual full day (${usd(r.usual)}).` : `A usual full day is ${usd(r.usual)}.`;
}
async function post(what, body) {
  if (demo) return;
  try {
    const r = await call(`api/costs/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw 0;
    now = await r.json();
    $('costsaid').textContent = what === 'check' ? (now.message ? '' : 'Up to date.') : 'Saved.';
  } catch {
    $('costsaid').textContent = "That didn't work. Is the office program still running?";
  }
  body_();
  redraw?.();
}
function body_() {
  const r = now;
  if (!r || !$('costs').open) return;
  const out = [];
  if (demo) out.push(el('p', 'soft', 'This is the demo. The numbers are made up.'));
  if (r.message) out.push(el('p', '', r.message));
  if (r.state !== 'ok') out.push(el('p', 'soft', r.state === 'wait' ? 'Asking LiteLLM for the first time.' : 'It tries again every 10 minutes.'));
  else {
    out.push(el('div', 'usum', el('div', '', el('b', '', usd(r.today)), el('span', '', 'today so far')), el('div', '', el('b', '', usd(r.month)), el('span', '', 'this month')), el('div', '', el('b', '', r.guess === null ? '–' : usd(r.guess)), el('span', '', 'by the end of the month, at this pace'))));
    if (compared(r)) out.push(el('p', '', compared(r)));
    const b = el('div', 'ulim', r.settings.day ? meter('Today', r.today, r.settings.day) : '', r.settings.month ? meter('Month', r.month, r.settings.month) : '');
    if (b.children.length) out.push(b);
    const seg = el('div', 'seg');
    for (const [k, n] of [
      ['hours', r.settings.every === 24 ? 'Checks' : `Every ${r.settings.every === 1 ? 'hour' : `${r.settings.every} hours`}`],
      ['days', 'Days'],
    ]) {
      const q = el('button', '', n);
      q.type = 'button';
      q.setAttribute('aria-pressed', mode === k);
      q.onclick = () => {
        mode = k;
        body_();
      };
      seg.append(q);
    }
    out.push(el('div', 'sheeth', el('h3', '', 'Cost over time'), seg), chart(r));
    if (r.models.length)
      out.push(
        el(
          'table',
          '',
          el('caption', '', 'By model, this month'),
          el('tbody', '', ...r.models.map((m) => el('tr', '', el('th', '', m.name), el('td', '', m.n ? String(m.n) : '–', el('small', '', m.n === 1 ? ' request' : ' requests')), el('td', '', m.cost || !m.n ? usd(m.cost) : 'no price')))),
        ),
      );
    if (r.keys.length) {
      const by = {};
      for (const k of r.keys) if (k.project) by[k.project] = (by[k.project] || 0) + k.cost;
      const L = Object.entries(by).sort((a, b) => b[1] - a[1]);
      if (L.length) out.push(el('table', '', el('caption', '', 'By project, this month'), el('tbody', '', ...L.map(([n, c]) => el('tr', '', el('th', '', n), el('td', '', usd(c)))))));
      out.push(
        el(
          'table',
          'ckeys',
          el('caption', '', 'By LiteLLM key, this month. Say which project a key belongs to, and costs are added up for it.'),
          el(
            'tbody',
            '',
            ...r.keys.map((k) => {
              const i = el('input');
              i.value = k.project;
              i.maxLength = 80;
              i.placeholder = 'Project';
              i.dataset.key = k.id;
              i.setAttribute('aria-label', `Project of ${k.name}`);
              i.disabled = demo;
              i.onchange = () => post('settings', { projects: { [k.id]: i.value.trim() } });
              return el('tr', '', el('th', '', k.name), el('td', '', i), el('td', '', usd(k.cost)));
            }),
          ),
        ),
      );
    }
  }
  $('costb').replaceChildren(...out);
  $('costn').textContent = `LiteLLM's estimate from list prices.${r.at ? ` Last checked ${date(r.at)}, ${clock(r.at)}. Next check around ${clock(Math.max(r.next, r.now))}.` : ''} It counts by day, and its day may start at another hour than yours.`;
  if (!$('costset').contains(document.activeElement)) {
    $('cevery').value = r.settings.every;
    $('cday').value = r.settings.day ?? '';
    $('cmonth').value = r.settings.month ?? '';
  }
}
export function startCosts(live, changed) {
  demo = !live;
  redraw = changed;
  const show = () => {
      $('costv').hidden = !now || now.state === 'none';
      if (now) $('costv').children[0].textContent = now.today === null || now.today === undefined ? 'LiteLLM' : `${usd(now.today)} today`;
    },
    read = async () => {
      try {
        const r = await call('api/costs', { cache: 'no-store' });
        if (!r.ok) return;
        now = await r.json();
        show();
        // what you're typing stays
        if (!$('costb').contains(document.activeElement)) body_();
        changed?.();
      } catch {
        /* the header already says when the office is closed */
      }
    };
  if (demo) now = sample();
  else {
    read();
    setTimeout(read, 4000);
    setInterval(read, 60e3);
  }
  show();
  $('costv').onclick = () => {
    $('costsaid').textContent = '';
    $('costs').showModal();
    body_();
  };
  $('costx').onclick = () => $('costs').close();
  $('costgo').onclick = () => {
    $('costsaid').textContent = 'Asking LiteLLM.';
    post('check');
  };
  $('costset').onsubmit = (e) => {
    e.preventDefault();
    document.activeElement?.blur();
    post('settings', { every: +$('cevery').value, day: $('cday').value, month: $('cmonth').value });
  };
  $('costgo').disabled = $('costsave').disabled = demo;
}
/** The same numbers on a wall. It names no project or key, so it can hang where others see it. */
export function drawCosts(c, W, H, th) {
  const r = now,
    dark = th !== 'hq',
    ink = dark ? '#eef4f6' : '#16211f',
    soft = dark ? '#8ba5b0' : '#5c6a67',
    well = dark ? '#1a2a32' : '#dfe4e1',
    fill = th === 'noc' ? '#38b5e6' : '#1b9986',
    F = (s, w = 500) => (c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`),
    put = (t, x, y, s, col, w) => {
      F(s, w);
      c.fillStyle = col;
      c.fillText(t, x, y);
    },
    m = 80;
  c.textAlign = 'left';
  c.fillStyle = dark ? '#0e191c' : '#f7f7f4';
  c.fillRect(0, 0, W, H);
  put(demo ? 'API costs (sample)' : 'API costs', m, 96, 46, ink, 600);
  if (!r || r.state !== 'ok') return put(!r || r.state === 'none' ? "LiteLLM isn't connected" : r.state === 'wait' ? 'Asking LiteLLM' : "LiteLLM didn't answer", m, 170, 28, soft);
  [
    [usd(r.today), 'today so far'],
    [usd(r.month), 'this month'],
    [r.guess === null ? '–' : usd(r.guess), 'by the end of the month'],
  ].forEach(([v, k], i) => {
    const x = m + (i * (W - 2 * m)) / 3;
    put(v, x, 184, 54, ink, 600);
    put(k, x, 220, 23, soft);
  });
  const { from, to, list } = bars(r, 'hours'),
    top = topOf(Math.max(0, ...list.map((b) => b.cost))),
    budget = r.settings.day || r.settings.month,
    y0 = budget ? H - 160 : H - 96,
    h = y0 - 290,
    x = (t) => m + ((t - from) / (to - from)) * (W - 2 * m);
  c.fillStyle = well;
  for (const k of [0, 0.5, 1]) c.fillRect(m, y0 - h * k, W - 2 * m, 2);
  put(`${usd(top)} in a block`, m, y0 - h - 12, 20, soft);
  for (const b of list) {
    const bh = Math.max(b.cost > 0 ? 3 : 0, (h * b.cost) / top);
    c.fillStyle = fill;
    c.globalAlpha = b.long ? 0.55 : 1;
    c.beginPath();
    c.roundRect(x(b.f) + 2, y0 - bh, Math.max(2, x(b.t) - x(b.f) - 4), bh, [Math.min(6, bh), Math.min(6, bh), 0, 0]);
    c.fill();
    c.globalAlpha = 1;
  }
  for (let i = 0; i < 3; i++) put(date(midnight(from, i)), x(midnight(from, i)), y0 + 32, 21, soft);
  if (budget) {
    const day = !!r.settings.day,
      used = day ? r.today : r.month,
      p = (used || 0) / budget,
      y = H - 62;
    put(day ? "Today's budget" : "This month's budget", m, y, 24, soft);
    c.fillStyle = well;
    c.fillRect(m + 260, y - 17, W - 2 * m - 400, 18);
    c.fillStyle = p >= 0.8 ? '#e08a1d' : fill;
    c.fillRect(m + 260, y - 17, (W - 2 * m - 400) * Math.min(1, p), 18);
    put(used === null ? '–' : `${Math.round(p * 100)}%`, W - m - 110, y, 24, ink, 600);
  }
}
function sample() {
  const t = Date.now(),
    blocks = [],
    days = [],
    S = [0.2, 0.05, 0.9, 1.7, 1.2, 0.4];
  for (let i = -2; i <= 0; i++)
    for (let k = 0; k < 6; k++) {
      const f = midnight(t, i) + k * 4 * HOUR;
      if (f < t) blocks.push({ f, t: Math.min(t, f + 4 * HOUR), cost: S[k] * (1 + ((i + 2) * 3 + k) * 0.05), n: 9 });
    }
  for (let i = 30; i >= 0; i--) {
    const d = new Date(midnight(t, -i));
    days.push({ day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, cost: d.getDay() % 6 ? 3 + ((i * 7) % 5) * 0.6 : 0.4 });
  }
  const today = blocks.filter((b) => b.f >= midnight(t)).reduce((n, b) => n + b.cost, 0);
  days.at(-1).cost = today;
  return {
    state: 'ok',
    now: t,
    at: t,
    next: t + 2 * HOUR,
    today,
    usual: 4.1,
    month: 61.4,
    guess: 92,
    blocks,
    days,
    models: [
      { name: 'sample-model-large', cost: 48.2, n: 612 },
      { name: 'sample-model-small', cost: 13.2, n: 2210 },
    ],
    keys: [
      { id: 'a', name: 'shop', project: 'shop-api', cost: 39.1 },
      { id: 'b', name: 'web', project: 'website', cost: 22.3 },
    ],
    settings: { every: 4, day: 8, month: 120 },
  };
}
