// How busy the computer is, top right. The server measures it (server/machine.mjs), and only while this page is in view.
import { call } from './office.js';
const $ = (i) => document.getElementById(i);
const el = (t, c, x) => Object.assign(document.createElement(t), { className: c || '', textContent: x ?? '' });
export const size = (b) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : `${(b / 1e9).toFixed(b < 1e10 ? 1 : 0)} GB`);
const HOT = 90,
  WARM = 75;
/** What is shown: short for the row, long for the list, and a sentence when something is nearly full. */
export function rows(m) {
  const mem = Math.round((100 * m.mem.used) / m.mem.total),
    l = [];
  if (m.cpu !== null) l.push({ k: 'CPU', p: m.cpu, long: `${m.cpu}% of ${m.cores} cores` });
  l.push({ k: 'Memory', p: mem, long: `${size(m.mem.used)} of ${size(m.mem.total)}` });
  if (m.gpu) l.push({ k: 'GPU', p: m.gpu.used, long: `${m.gpu.used}%${m.gpu.name ? `, ${m.gpu.name}` : ''}` });
  if (m.gpu?.mem) l.push({ k: 'GPU memory', p: Math.round((100 * m.gpu.mem.used) / m.gpu.mem.total), long: `${size(m.gpu.mem.used)} of ${size(m.gpu.mem.total)}`, more: true });
  if (m.disk) l.push({ k: 'Disk', p: Math.round(100 * (1 - m.disk.free / m.disk.total)), long: `${size(m.disk.free)} free`, more: true });
  const full = m.disk && m.disk.free < 5e9 ? 'The disk is nearly full.' : mem >= HOT ? 'Memory is nearly full. Close something, or sessions get slow.' : '';
  return { l, full };
}
export function startMachine({ on }) {
  const box = $('mach'),
    b = $('machb'),
    parts = new Map();
  let busy = false,
    there = false;
  b.onclick = () => {
    const open = $('machd').hidden;
    $('machd').hidden = !open;
    b.setAttribute('aria-expanded', open);
  };
  /** The box goes only when the clock (clock.js) and focus sprint are away too. */
  const fit = () => {
    const x = !there && $('machc').hidden && ($('machf')?.hidden ?? true);
    for (const i of ['machp', 'machl', 'machn']) $(i).hidden = !there;
    box.hidden = x;
    document.body.classList.toggle('mon', !x);
  };
  const hide = (x) => {
    there = !x;
    fit();
  };
  const bar = (p) => {
    const d = el('span', 'ubar'),
      i = el('i');
    d.append(i);
    return { d, i, p };
  };
  function draw(m) {
    const { l, full } = rows(m),
      short = l.filter((x) => !x.more);
    if ([...parts.keys()].join() !== short.map((x) => x.k).join()) {
      parts.clear();
      $('machp').replaceChildren(
        ...short.map((x) => {
          const s = el('span', 'mm'),
            v = el('b'),
            g = bar();
          s.append(el('small', '', x.k), v, g.d);
          parts.set(x.k, { v, ...g });
          return s;
        }),
      );
    }
    for (const x of short) {
      const q = parts.get(x.k);
      q.v.textContent = `${x.p}%`;
      q.i.style.transform = `scaleX(${x.p / 100})`;
      q.d.classList.toggle('hot', x.p >= HOT);
    }
    $('machl').replaceChildren(
      ...l.flatMap((x) => {
        const g = el('span', `mbar${x.p >= HOT ? ' hot' : x.p >= WARM ? ' warm' : ''}`),
          f = el('i');
        f.style.transform = `scaleX(${Math.min(1, Math.max(0, x.p / 100))})`;
        g.append(f);
        return [el('dt', '', x.k), el('dd', '', x.long), g];
      }),
    );
    $('machn').textContent = full || m.note || 'The computer this office runs on. The office itself uses some of it.';
    $('machn').classList.toggle('hot', !!full);
    hide(false);
  }
  async function tick() {
    if (!on()) return hide(true);
    if (busy || document.hidden) return;
    busy = true;
    try {
      const r = await call('api/machine', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw 0;
      draw(await r.json());
    } catch {
      hide(true); // an older office program, or none
    }
    busy = false;
  }
  setInterval(tick, 3000);
  tick();
  setTimeout(tick, 1200); // the processor needs two looks
  return { tick, fit };
}
