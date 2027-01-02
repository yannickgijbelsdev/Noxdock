// The time and the date, top right, before how busy the computer is.
const $ = (i) => document.getElementById(i);
export const PLACES = [['Kuala Lumpur', 'Asia/Kuala_Lumpur'], ['London', 'Europe/London'], ['San Francisco', 'America/Los_Angeles'], ['Tokyo', 'Asia/Tokyo']];
/** Short for the bar, long for the list. The way you write a time comes from your browser. */
export function times(d, lang, zone) {
  const f = (o) => new Intl.DateTimeFormat(lang, { ...(zone ? { timeZone: zone } : {}), ...o }).format(d),
    here = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    time: f({ hour: 'numeric', minute: '2-digit' }),
    date: f({ weekday: 'short', day: 'numeric', month: 'short' }),
    long: f({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    there: PLACES.filter(([, z]) => z !== here).map(([name, z]) => [name, new Intl.DateTimeFormat(lang, { timeZone: z, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(d)]),
  };
}
const el = (t, x) => Object.assign(document.createElement(t), { textContent: x });
export function startClock({ on, changed }) {
  let was = '';
  function tick() {
    const show = on();
    if ($('machc').hidden === show) {
      $('machc').hidden = $('machz').hidden = !show;
      changed();
    }
    if (!show) return (was = '');
    const t = times(new Date()),
      all = JSON.stringify(t);
    if (all === was) return;
    was = all;
    $('clockt').textContent = t.time;
    $('clockd').textContent = t.date;
    $('machz').replaceChildren(el('dt', 'Today'), el('dd', t.long), ...t.there.flatMap(([n, x]) => [el('dt', n), el('dd', x)]));
  }
  setInterval(tick, 1000);
  tick();
  return { tick };
}
