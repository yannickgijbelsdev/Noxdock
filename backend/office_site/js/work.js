// The Work view: how long agents worked on each project, how long they waited for you, and what that used. Made to be copied into
// an invoice or a message to a client, so one project can be picked alone: nothing about another client goes along.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y !== null && y !== undefined && y !== ''));
  return e;
};
const pad = (n) => String(n).padStart(2, '0'),
  key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
  many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const time = (ms) => {
  if (ms === null) return '–';
  const m = Math.round(ms / 60e3);
  return m < 1 ? (ms > 0 ? 'under 1 min' : '0 min') : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
const usd = (n) => (n < 0.01 ? 'less than $0.01' : `$${n.toFixed(2)}`),
  short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
export const PERIODS = [
  ['today', 'Today'],
  ['week', '7 days'],
  ['month', 'This month'],
  ['last', 'Last month'],
  ['weeks', 'Two weeks'],
];
/** First and last day of a period, as on the calendar. */
export function range(period, now = new Date()) {
  const d = (y, m, x) => key(new Date(y, m, x)),
    [y, m, x] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (period === 'weeks') return [d(y, m, x - 13), d(y, m, x)];
  return period === 'today'
    ? [d(y, m, x), d(y, m, x)]
    : period === 'week'
      ? [d(y, m, x - 6), d(y, m, x)]
      : period === 'month'
        ? [d(y, m, 1), d(y, m, x)]
        : [d(y, m - 1, 1), d(y, m, 0)];
}
const plus = (a, b) => (b === null || b === undefined ? a : (a ?? 0) + b);
/** Adds up the days of a period: the whole office, or one project. Unknown stays null. */
export function sum(report, [from, to], only = '') {
  const all = { work: null, wait: null, asks: null, days: 0 },
    by = new Map();
  for (const d of report.days) {
    if (d.day < from || d.day > to) continue;
    const L = d.projects.filter((p) => !only || p.name === only);
    for (const p of L) {
      const o = by.get(p.name) || by.set(p.name, { name: p.name, work: null, wait: null, asks: null, days: 0, tokens: {} }).get(p.name);
      for (const k of ['work', 'wait', 'asks']) o[k] = plus(o[k], p[k]);
      if (p.work) o.days++;
      for (const [g, t] of Object.entries(p.tokens || {})) {
        const s = (o.tokens[g] ??= { tokens: 0, cost: 0 });
        s.tokens += t.tokens;
        s.cost += t.cost;
      }
    }
    const x = only ? L[0] : L.some((p) => p.work !== null) ? d : null;
    if (x) for (const k of ['work', 'wait', 'asks']) all[k] = plus(all[k], x[k]);
    if (x?.work) all.days++;
  }
  return { all, projects: [...by.values()].sort((a, b) => (b.work ?? -1) - (a.work ?? -1)) };
}
/** The last 7 days and the 7 before, per project. A week that wasn't counted from its first day is null, not less. */
export function weekly(report, only = '', now = new Date()) {
  const d = (n) => key(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n)),
    spans = [
      [d(6), d(0)],
      [d(13), d(7)],
    ],
    full = !report.since || key(new Date(report.since)) <= spans[1][0],
    [a, b] = spans.map((s) => sum(report, s, only).projects),
    paid = (n, [f, t]) => {
      const l = (report.litellm || []).filter((x) => x.project === n && x.day >= f && x.day <= t);
      return l.length ? l.reduce((k, x) => k + x.cost, 0) : null;
    },
    all = new Set([...a, ...b].map((p) => p.name));
  for (const x of report.litellm || []) if (x.day >= spans[1][0] && (!only || x.project === only)) all.add(x.project);
  return {
    spans,
    full,
    projects: [...all]
      .map((name) => {
        const p = a.find((x) => x.name === name),
          q = b.find((x) => x.name === name),
          work = p ? p.work : 0,
          before = full ? (q ? q.work : 0) : null;
        return { name, work, before, asks: p ? p.asks : 0, asksBefore: full ? (q ? q.asks : 0) : null, cost: paid(name, spans[0]), costBefore: paid(name, spans[1]) };
      })
      .sort((x, y) => (y.work ?? -1) - (x.work ?? -1)),
  };
}
const change = (a, b) => (a === null || b === null ? '–' : Math.abs(a - b) < 60e3 ? 'same' : `${time(Math.abs(a - b))} ${a > b ? 'more' : 'less'}`),
  paidText = (p) => (p.cost === null && p.costBefore === null ? '' : `through LiteLLM about ${p.cost === null ? 'nothing' : usd(p.cost)}${p.costBefore === null ? '' : `, ${usd(p.costBefore)} the week before`}`);
export function weeklyText(report, only, demo, now) {
  const w = weekly(report, only, now);
  return [
    ...(demo ? ['Sample from the demo, all numbers are made up'] : []),
    `${dates(w.spans[0])}, compared with the 7 days before`,
    ...w.projects.map((p) => `${p.name}: AI agents worked ${time(p.work)}${p.before === null ? '' : ` (${time(p.before)} before)`}, ${p.asks === null ? 'requests not known' : many(p.asks, 'request')}${paidText(p) ? `, ${paidText(p)} (estimate)` : ''}`),
  ].join('\n');
}
const GROUP = { plan: 'on a subscription', api: 'on an API key', unknown: 'plan not confirmed' };
const used = (p) =>
  Object.keys(GROUP)
    .filter((g) => p.tokens[g]?.tokens)
    .map((g) => `${short(p.tokens[g].tokens)} tokens ${GROUP[g]}${g === 'api' && p.tokens.api.cost ? `, about ${usd(p.tokens.api.cost)}` : ''}`);
const nice = (k) => new Date(`${k}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }),
  dates = ([a, b]) => (a === b ? nice(a) : `${nice(a)} to ${nice(b)}`);
/** Plain text for a message or an invoice. */
export function summary(report, days, only, demo) {
  const { projects } = sum(report, days, only);
  return [
    ...(demo ? ['Sample from the demo, all numbers are made up'] : []),
    dates(days),
    ...projects.map((p) =>
      [
        `${p.name}: `,
        p.work === null ? 'time not known' : `AI agents worked ${time(p.work)} on ${many(p.days, 'day')}, ${many(p.asks, 'request')}`,
        p.tokens.api?.cost ? `, about ${usd(p.tokens.api.cost)} for the API (estimate)` : '',
      ].join(''),
    ),
  ].join('\n');
}
const cell = (v) => {
    if (v === null || v === undefined) return '';
    let s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = `'${s}`; // a spreadsheet would run this as a formula
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  },
  min = (ms) => (ms === null ? null : Math.round(ms / 6e3) / 10);
/** Two lines per project, one for each week. */
export function weeklyCsv(report, only, now) {
  const w = weekly(report, only, now),
    fix = (n) => (n === null ? null : +n.toFixed(4)),
    line = (p, [f, t], ...x) => [f, t, cell(p.name), ...x.map(cell)].join(',');
  return (
    ['from,to,project,agents_worked_minutes,requests,litellm_cost_estimate_usd', ...w.projects.flatMap((p) => [line(p, w.spans[0], min(p.work), p.asks, fix(p.cost)), line(p, w.spans[1], min(p.before), p.asksBefore, fix(p.costBefore))])].join('\r\n') +
    '\r\n'
  );
}
/** One line per day and project, for a spreadsheet. An empty cell means not known. */
export function csv(report, [from, to], only) {
  const head = 'date,project,agents_worked_minutes,waited_for_you_minutes,requests,sessions,tokens_subscription,tokens_api,tokens_plan_not_confirmed,api_cost_estimate_usd';
  const rows = [...report.days]
    .reverse()
    .filter((d) => d.day >= from && d.day <= to)
    .flatMap((d) =>
      d.projects
        .filter((p) => !only || p.name === only)
        .map((p) => {
          const t = p.tokens || {};
          return [d.day, p.name, min(p.work), min(p.wait), p.asks, p.sessions, t.plan?.tokens, t.api?.tokens, t.unknown?.tokens, t.api?.cost ? +t.api.cost.toFixed(4) : null]
            .map((v, i) => (i === 0 ? v : cell(v)))
            .join(',');
        }),
    );
  return [head, ...rows].join('\r\n') + '\r\n';
}

let now = null,
  period = 'week',
  only = '',
  demo = false;
const card = (v, k) => el('div', '', el('b', '', v), el('span', '', k));
function body() {
  if (!now) return;
  const days = range(period),
    names = [...new Set(now.days.flatMap((d) => d.projects.map((p) => p.name)))].sort((a, b) => a.localeCompare(b));
  if (only && !names.includes(only)) only = '';
  const pick = $('workp');
  if (pick.dataset.names !== JSON.stringify(names)) {
    pick.dataset.names = JSON.stringify(names);
    pick.replaceChildren(new Option('All projects', ''), ...names.map((n) => new Option(n, n)));
  }
  pick.value = only;
  const { all, projects } = sum(now, days, only),
    out = [];
  if (period === 'weeks') return weeks(out);
  if (demo) out.push(el('p', 'soft', 'This is the demo. The numbers are made up.'));
  if (!projects.length)
    out.push(el('p', 'soft', now.days.length ? 'Nothing in this period.' : 'Nothing yet. Work you start from now on is counted, as long as the office is open.'));
  else {
    out.push(
      el('div', 'usum', card(time(all.work), 'agents worked'), card(time(all.wait), 'waited for you'), card(all.asks ?? '–', 'requests from you')),
    );
    out.push(
      el(
        'table',
        '',
        el('thead', '', el('tr', '', ...['', 'Worked', 'Waited', 'Requests'].map((x) => el('th', '', x)))),
        el(
          'tbody',
          '',
          ...projects.map((p) =>
            el(
              'tr',
              '',
              el('th', '', p.name, ...used(p).map((x) => el('small', '', x))),
              ...[time(p.work), time(p.wait), p.asks ?? '–'].map((x) => el('td', '', String(x))),
            ),
          ),
        ),
      ),
    );
  }
  $('workb').replaceChildren(...out);
  foot(!projects.length);
}
function foot(none) {
  for (const b of $('workper').children) b.setAttribute('aria-pressed', b.dataset.p === period);
  $('workc').disabled = $('works').disabled = none;
  $('workn').textContent =
    "Worked is the agents' time, not yours. Sessions that work side by side count once. Time without news isn't counted. Costs are estimates." +
    (now.since ? ` Counted on this computer since ${nice(key(new Date(now.since)))}.` : '');
}
function weeks(out) {
  const w = weekly(now, only);
  if (demo) out.push(el('p', 'soft', 'This is the demo. The numbers are made up.'));
  if (!w.projects.length) out.push(el('p', 'soft', 'Nothing in these two weeks.'));
  else
    out.push(
      el(
        'table',
        'weeks',
        el('thead', '', el('tr', '', ...['', 'Last 7 days', '7 days before', 'Change'].map((x) => el('th', '', x)))),
        el(
          'tbody',
          '',
          ...w.projects.map((p) => el('tr', '', el('th', '', p.name, el('small', '', paidText(p))), ...[time(p.work), time(p.before), change(p.work, p.before)].map((x) => el('td', '', x)))),
        ),
      ),
    );
  if (w.projects.length && !w.full) out.push(el('p', 'soft', "The week before wasn't counted from its first day, so there is nothing to compare with yet."));
  $('workb').replaceChildren(...out);
  foot(!w.projects.length);
}
/** Opens the view on a period, for the brief. */
export function openWork(p) {
  period = p;
  $('workv').onclick();
}
export function startWork(live) {
  demo = !live;
  if (demo) now = sample();
  const read = async () => {
    if (!live || !$('work').open) return;
    try {
      const r = await call('api/work', { cache: 'no-store' });
      if (r.ok) {
        now = await r.json();
        body();
      } else if (r.status !== 423) $('workb').replaceChildren(el('p', 'soft', 'Restart the office program to see this. It is still running an older version.'));
    } catch {
      /* the header already says when the office is closed */
    }
  };
  $('workper').replaceChildren(
    ...PERIODS.map(([p, n]) => {
      const b = el('button', '', n);
      b.type = 'button';
      b.dataset.p = p;
      b.onclick = () => {
        period = p;
        body();
      };
      return b;
    }),
  );
  $('workp').onchange = (e) => {
    only = e.target.value;
    body();
  };
  const said = (t) => {
    $('workd').textContent = t;
  };
  $('workc').onclick = async () => {
    try {
      await navigator.clipboard.writeText(period === 'weeks' ? weeklyText(now, only, demo) : summary(now, range(period), only, demo));
      said('Copied.');
    } catch {
      said("The browser didn't allow copying. Save as CSV instead.");
    }
  };
  $('works').onclick = () => {
    const a = el('a'),
      days = range(period);
    a.href = URL.createObjectURL(new Blob(['\ufeff', period === 'weeks' ? weeklyCsv(now, only) : csv(now, days, only)], { type: 'text/csv' }));
    a.download = `${demo ? 'sample-' : ''}work${only ? `-${only.replace(/[^\p{L}\p{N}]+/gu, '-')}` : ''}-${days[0]}-to-${days[1]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    said('');
  };
  $('workv').onclick = () => {
    said('');
    $('work').showModal();
    body();
    read();
  };
  $('workx').onclick = () => $('work').close();
  setInterval(read, 15e3);
}
/** Made-up work for the demo: the last weeks of somebody with three clients. */
function sample() {
  const P = [
      ['shop-api', 'plan', 95],
      ['website', 'plan', 60],
      ['radio-tools', 'api', 35],
    ],
    days = [];
  for (let i = 0; i < 60; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    if (i && d.getDay() % 6 === 0) continue;
    const L = P.filter((_, j) => (i + j) % 4 || !i).map(([name, g, m], j) => {
      const work = m * (0.6 + ((i * 7 + j * 5) % 9) / 10) * 60e3;
      return {
        name,
        work,
        wait: work * (0.08 + ((i + j) % 3) * 0.05),
        asks: 3 + ((i * 3 + j) % 6),
        sessions: 1 + ((i + j) % 2),
        tokens: { [g]: { tokens: Math.round(work / 25), cost: g === 'api' ? work / 4e6 : 0 } },
      };
    });
    const top = Math.max(...L.map((p) => p.work)),
      all = L.reduce((n, p) => n + p.work, 0);
    days.push({ day: key(d), work: top + (all - top) * 0.5, wait: L.reduce((n, p) => n + p.wait, 0) * 0.8, asks: L.reduce((n, p) => n + p.asks, 0), projects: L });
  }
  const litellm = days.flatMap((d) => d.projects.filter((p) => p.name === 'radio-tools').map((p) => ({ day: d.day, project: p.name, cost: p.tokens.api.cost })));
  return { now: Date.now(), since: null, days, litellm };
}
