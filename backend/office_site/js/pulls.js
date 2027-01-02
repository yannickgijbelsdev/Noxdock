// Pull requests of the repositories you listed with "github": a view with links, and the same on a wall. The server asks GitHub
// (server/github.mjs) and only reads.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, ...x) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  e.append(...x.filter((y) => y !== null && y !== undefined && y !== ''));
  return e;
};
const CHECKS = { failed: 'Checks failed', running: 'Checks running', passed: 'Checks passed', none: 'No checks' },
  COLOR = { failed: '#dc3e30', running: '#4288e6', passed: '#24b082', none: '#8d9594' },
  ORDER = ['failed', 'running', 'passed', 'none'],
  many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const state = (p) => [p.draft ? 'Draft' : '', CHECKS[p.checks], p.review === 'approved' ? 'approved' : p.review === 'changes' ? 'changes asked for' : ''].filter(Boolean).join(', ');
/** Every open pull request, the ones with failed checks first. */
export const openOnes = (r) =>
  (r?.repos || []).flatMap((x) => x.open.map((p) => ({ ...p, repo: x.repo.split('/')[1] }))).sort((a, b) => ORDER.indexOf(a.checks) - ORDER.indexOf(b.checks) || (b.at || 0) - (a.at || 0));
let now = null,
  demo = false,
  hidden = () => false;
function body() {
  if (!$('pulls').open || !now) return;
  const out = [];
  if (demo) out.push(el('p', 'soft', 'This is the demo. These pull requests are made up.'));
  if (now.state === 'wait') out.push(el('p', 'soft', 'Asking GitHub for the first time.'));
  for (const r of now.repos || []) {
    const row = (p, text) => {
      const a = el(p.url ? 'a' : 'span', '', p.title);
      if (p.url) Object.assign(a, { href: p.url, target: '_blank', rel: 'noopener noreferrer' });
      const i = el('i');
      i.style.background = COLOR[p.checks] || '#8a63c9';
      return el('li', '', i, a, el('small', '', `#${p.n}, ${text}`));
    };
    out.push(el('h3', '', r.repo));
    if (r.error) out.push(el('p', '', r.error));
    else if (!r.open.length) out.push(el('p', 'soft', 'No open pull requests.'));
    else out.push(el('ul', 'plist', ...openOnes({ repos: [r] }).map((p) => row(p, state(p)))));
    if (r.merged.length) out.push(el('p', 'soft', 'Merged last'), el('ul', 'plist', ...r.merged.slice(0, 3).map((p) => row(p, new Date(p.at).toLocaleDateString([], { month: 'short', day: 'numeric' })))));
  }
  $('pullb').replaceChildren(...out);
}
export function startPulls(live, changed, masked) {
  demo = !live;
  hidden = masked;
  const show = () => {
      const l = openOnes(now),
        bad = l.filter((p) => p.checks === 'failed').length;
      $('pullv').hidden = !now || now.state === 'none';
      $('pullv').children[0].textContent = bad ? `${bad} failed` : l.length ? `${l.length} open` : now?.repos?.some((r) => r.error) ? 'No answer' : 'None open';
    },
    read = async () => {
      try {
        const r = await call('api/github', { cache: 'no-store' });
        if (!r.ok) return;
        now = await r.json();
        show();
        body();
        changed();
        if (now.state === 'wait') setTimeout(read, 4000);
      } catch {
        // the header already says when the office is closed
      }
    };
  if (demo) {
    now = sample();
    show();
  } else {
    read();
    setInterval(read, 60e3);
  }
  $('pullv').onclick = () => {
    $('pulls').showModal();
    body();
  };
  $('pullx').onclick = () => $('pulls').close();
}
export function drawPulls(c, W, H, th) {
  const dark = th !== 'hq',
    ink = dark ? '#eef4f6' : '#16211f',
    soft = dark ? '#8ba5b0' : '#5c6a67',
    well = dark ? '#16252b' : '#e9ece8',
    put = (t, x, y, s, col, w = 500, max) => {
      c.font = `${w} ${s}px "Instrument Sans", system-ui, sans-serif`;
      c.fillStyle = col;
      if (max && c.measureText(t).width > max) {
        while (t.length > 1 && c.measureText(`${t}…`).width > max) t = t.slice(0, -1);
        t += '…';
      }
      c.fillText(t, x, y);
    },
    m = 80,
    l = openOnes(now);
  c.textAlign = 'left';
  c.fillStyle = dark ? '#0e191c' : '#f7f7f4';
  c.fillRect(0, 0, W, H);
  put(demo ? 'Pull requests (sample)' : 'Pull requests', m, 96, 46, ink, 600);
  if (!now || now.state === 'none') return put('No repositories yet', m, 170, 28, soft);
  if (now.state === 'wait') return put('Asking GitHub', m, 170, 28, soft);
  if (!l.length) return put(now.repos.some((r) => r.error) ? "GitHub didn't answer for every repository" : 'Nothing is open', m, 170, 28, soft);
  if (hidden()) {
    // for a shared screen: how many, and nothing that says what they are
    ORDER.map((k) => [k, l.filter((p) => p.checks === k).length])
      .filter((x) => x[1])
      .forEach(([k, n], i) => {
        c.fillStyle = COLOR[k];
        c.fillRect(m, 170 + i * 110, 10, 80);
        put(String(n), m + 40, 232 + i * 110, 60, ink, 600);
        put(CHECKS[k], m + 160, 228 + i * 110, 34, soft);
      });
    return;
  }
  const fits = Math.floor((H - 180) / 92);
  l.slice(0, fits).forEach((p, i) => {
    const y = 134 + i * 92;
    c.fillStyle = well;
    c.beginPath();
    c.roundRect(m, y, W - 2 * m, 80, 10);
    c.fill();
    c.fillStyle = COLOR[p.checks];
    c.fillRect(m, y, 8, 80);
    put(p.title, m + 30, y + 35, 27, ink, 600, W - 2 * m - 60);
    put(`${p.repo} #${p.n}, ${state(p)}`, m + 30, y + 65, 20, soft, 500, W - 2 * m - 60);
  });
  if (l.length > fits) put(`and ${many(l.length - fits, 'more')}`.replace('mores', 'more'), m, H - 24, 22, soft);
}
function sample() {
  const p = (n, title, checks, x) => ({ n, title, checks, url: '', draft: false, review: '', at: Date.now() - n * 1e6, ...x });
  return {
    state: 'ok',
    now: Date.now(),
    at: Date.now(),
    repos: [
      { repo: 'sample/shop-api', error: null, open: [p(48, 'Faster checkout totals', 'passed', { review: 'approved' }), p(51, 'Retry failed payments', 'failed')], merged: [{ n: 47, title: 'Fix rounding in refunds', url: '', at: Date.now() - 86400e3 }] },
      { repo: 'sample/website', error: null, open: [p(12, 'New pricing page', 'running'), p(13, 'Try a darker header', 'none', { draft: true })], merged: [] },
    ],
  };
}
