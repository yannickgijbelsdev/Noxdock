// The usage view: plan limits, and tokens for subscription and API work side by side, never added together.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y !== null && y !== undefined && y !== ''));
  return e;
};
export const short = (n) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)}B`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)}M`
      : n >= 1e3
        ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)}K`
        : String(Math.round(n));
const usd = (n) => (n > 0 && n < 0.01 ? 'less than $0.01' : `$${n.toFixed(2)}`),
  TOOL = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI', copilot: 'Copilot CLI', qwen: 'Qwen Code', antigravity: 'Antigravity' };
const when = (s) => {
  const d = new Date(s * 1000),
    soon = s * 1000 - Date.now() < 20 * 3600e3;
  return d.toLocaleString(
    [],
    soon ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' },
  );
};
const ago = (t) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60e3));
  return m < 1
    ? 'just now'
    : m < 60
      ? `${m} min ago`
      : m < 1440
        ? `${Math.floor(m / 60)} h ago`
        : `${Math.floor(m / 1440)} days ago`;
};
const PERIOD = [
  ['h5', '5 hours'],
  ['today', 'Today'],
  ['d7', '7 days'],
];
let now = null,
  period = 'today',
  demo = false;

const activeLimits = () =>
  (now?.limits || [])
    .map((l) => ({ ...l, windows: l.windows.filter((w) => !w.over) }))
    .filter((l) => l.windows.length)
    .sort((a, b) => Math.max(...b.windows.map((w) => w.used)) - Math.max(...a.windows.map((w) => w.used)));
/** The limit closest to its cap, for the meeting room screen. */
export const nearest = () => activeLimits()[0];
/** One summary per connected tool (Claude Code, Antigravity, Codex) for the sidebar corner. */
const perTool = () => {
  const seen = new Set();
  return activeLimits().filter((l) => !seen.has(l.source) && seen.add(l.source));
};
export const tokensOf = (id) => now?.agents?.[id];
const bar = (w) => {
  const i = el('i');
  i.style.width = `${w.used}%`;
  return el('div', `ubar${w.used >= 90 ? ' hot' : ''}`, i);
};
const whose = (l) => (TOOL[l.source] || l.source) + (l.account && l.account !== 'default' ? `, ${l.account}` : '');

function corner() {
  const list = perTool(),
    b = $('use'),
    all = Object.values(now?.groups || {}).reduce((n, g) => n + g.total.today.in + g.total.today.out + g.total.today.write, 0),
    showHead = list.length > 1 || (list[0] && list[0].source !== 'claude-code');
  b.replaceChildren(
    ...(list.length
      ? list.flatMap((l) => [
          ...(showHead ? [el('small', 'uh', whose(l))] : []),
          ...l.windows.slice(0, 2).map((w) => el('span', 'uw', el('b', '', w.name), bar(w), el('em', '', `${Math.round(w.used)}%`))),
        ])
      : [el('span', '', all ? `Usage: ${short(all)} tokens today` : 'Usage')]),
  );
  b.setAttribute(
    'aria-label',
    list.length
      ? list.map((l) => `${whose(l)}: ${l.windows.map((w) => `${w.name} ${Math.round(w.used)}%`).join(', ')}`).join('. ')
      : 'Usage',
  );
}
const table = (title, rows) =>
  rows.length
    ? el(
        'table',
        '',
        el('caption', '', title),
        el('thead', '', el('tr', '', ...['', 'New input', 'Output', 'Reused'].map((x) => el('th', '', x)))),
        el(
          'tbody',
          '',
          ...rows.map(([n, note, t]) =>
            el(
              'tr',
              '',
              el('th', '', n, note ? el('small', '', note) : ''),
              ...[t.in + t.write, t.out, t.read].map((x) => el('td', '', short(x))),
            ),
          ),
        ),
      )
    : null;
const sums = (t) =>
  el(
    'div',
    'usum',
    ...[
      ['New input', t.in + t.write],
      ['Output', t.out],
      ['Reused from cache', t.read],
    ].map(([k, v]) => el('div', '', el('b', '', short(v)), el('span', '', k))),
  );
function group(title, note, g) {
  if (!g) return null;
  const t = g.total[period];
  if (!t.n) return el('section', '', el('h3', '', title), el('p', 'soft', 'Nothing in this period.'));
  return el(
    'section',
    '',
    el('h3', '', title),
    note ? el('p', 'soft', note) : '',
    sums(t),
    t.cost && title.startsWith('API')
      ? el('p', '', `About ${usd(t.cost)} for the Claude models here, estimated by Claude Code from list prices.`)
      : '',
    table(
      'By model',
      g.models.filter((m) => m[period].n).map((m) => [m.name, m.provider, m[period]]),
    ),
    table(
      'By session, helpers included',
      g.sessions
        .filter((s) => s[period].n)
        .slice(0, 8)
        .map((s) => [s.name, s.account && s.account !== 'default' ? s.account : '', s[period]]),
    ),
  );
}
function limits() {
  const s = el('section', '', el('h3', '', 'Plan limits'));
  for (const l of now.limits)
    s.append(
      el(
        'div',
        'ulim',
        el('p', '', el('b', '', whose(l)), el('small', '', `updated ${ago(l.at)}`)),
        ...l.windows.map((w) =>
          el(
            'div',
            'uw',
            el('b', '', w.name),
            w.over ? el('div', 'ubar') : bar(w),
            el('em', '', w.over ? '' : `${Math.round(w.used)}%`),
            el(
              'small',
              '',
              w.over
                ? 'This limit has reset. A new number comes with the next answer.'
                : w.resets
                  ? `${w.full ? `at this pace used up around ${when(w.full / 1000)}, ` : ''}resets ${when(w.resets)}`
                  : '',
            ),
          ),
        ),
      ),
    );
  if (!now.limits.length)
    s.append(
      el(
        'p',
        'soft',
        "Plan limits aren't available yet. Claude Code gives them after the first answer on a Claude subscription; Antigravity gives them when signed in with agy.",
      ),
    );
  for (const c of [].concat(now.codex || [])) if (c.state === 'error') s.append(el('p', 'soft', `Codex: ${c.message}`));
  if (now.agy?.state === 'error') s.append(el('p', 'soft', `Antigravity: ${now.agy.message}`));
  return s;
}
function lite() {
  const x = now.litellm;
  if (!x) return null;
  const s = el('section', '', el('h3', '', 'API usage from LiteLLM'));
  if (x.state !== 'ok') return (s.append(el('p', 'soft', x.message)), s);
  if (period === 'h5') return (s.append(el('p', 'soft', 'LiteLLM counts by day. Choose Today or 7 days.')), s);
  const t = x.total[period];
  s.append(el('p', 'soft', `Updated ${ago(x.at)}`));
  if (!t.n) return (s.append(el('p', 'soft', 'Nothing in this period.')), s);
  s.append(sums(t), el('p', '', `About ${usd(t.cost)}, estimated by LiteLLM.`));
  const m = table(
    'By model',
    x.models.filter((y) => y[period].n).map((y) => [y.name, usd(y[period].cost), y[period]]),
  );
  if (m) s.append(m);
  return s;
}
function codex() {
  const l = [].concat(now.codex || []).filter((c) => c.state === 'ok' && c.d7 !== undefined);
  if (!l.length || period === 'h5') return null;
  return el(
    'section',
    '',
    el('h3', '', 'Codex plan'),
    ...l.map((c) =>
      el('p', '', `${c.account !== 'default' ? `${c.account}: ` : ''}${short(c[period])} tokens. Codex gives one total per day.`),
    ),
  );
}
function body() {
  const g = now.groups,
    out = [
      limits(),
      group('Claude subscription', '', g.plan),
      group(
        'API keys and other services',
        g.litellm ? 'Sessions that go through LiteLLM are counted below, not here.' : '',
        g.api,
      ),
      lite(),
      codex(),
      group(
        'Signed in, plan not confirmed',
        "These sessions haven't reported limits yet, so the office can't tell how they are paid for.",
        g.unknown,
      ),
    ].filter(Boolean);
  if (!Object.keys(g).length && !now.litellm)
    out.push(el('p', 'soft', 'No tokens counted yet. Sessions you start from now on are counted.'));
  if (demo) out.unshift(el('p', 'soft', 'This is the demo. The numbers are made up.'));
  $('ubody').replaceChildren(...out);
  $('unote').textContent = now.since
    ? `Counted on this computer since ${new Date(now.since).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Work elsewhere isn't included, but plan limits are for the whole account.`
    : '';
  document.querySelectorAll('#uper button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.p === period));
}
const draw = () => {
  if (!now) return;
  corner();
  if ($('usage').open) body();
};
/** Starts the view. In the live office it reads api/usage; the demo shows made-up numbers. */
export function startUsage(live) {
  demo = !live;
  $('uper').replaceChildren(
    ...PERIOD.map(([p, n]) => {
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
  const read = async () => {
    if (document.hidden) return;
    try {
      const r = await call('api/usage', { cache: 'no-store' });
      if (r.ok) {
        now = await r.json();
        draw();
      }
    } catch {
      /* the header already says when the office is closed */
    }
  };
  if (live) {
    read();
    setTimeout(read, 2500);
    setInterval(read, 15e3);
  } else now = sample();
  $('use').onclick = () => {
    $('usage').showModal();
    if (now) body();
    if (live) {
      read();
      setTimeout(read, 2500);
    }
  };
  $('usex').onclick = () => $('usage').close();
  draw();
}
function sample() {
  const t = (n) => ({ in: 9100 * n, out: 14300 * n, read: 910000 * n, write: 61000 * n, n: 40 * n, cost: 0 }),
    spans = (n) => ({ h5: t(n), today: t(n * 2.2), d7: t(n * 11) }),
    s = Date.now() / 1000;
  return {
    now: Date.now(),
    since: null,
    agents: Object.fromEntries([1.8, 0.3, 0.2, 1.2, 0.9, 0.7, 0.8, 0.5, 0.6, 0.4].map((n, i) => [`pretend-${i + 1}`, t(n)])),
    limits: [
      {
        source: 'claude-code',
        account: 'default',
        at: Date.now() - 120e3,
        windows: [
          { id: 'five_hour', name: '5 hours', used: 38, resets: s + 7900 },
          { id: 'seven_day', name: 'Week', used: 21, resets: s + 3.4 * 86400 },
        ],
      },
    ],
    groups: {
      plan: {
        total: spans(3),
        models: [{ name: 'Sample model', provider: '', ...spans(3) }],
        sessions: [
          { name: 'shop-api', ...spans(1.8) },
          { name: 'website', ...spans(1.2) },
        ],
      },
      api: {
        total: spans(0.4),
        models: [{ name: 'deepseek-flash', provider: 'DeepSeek', ...spans(0.4) }],
        sessions: [{ name: 'Folder helper', ...spans(0.4) }],
      },
    },
  };
}
