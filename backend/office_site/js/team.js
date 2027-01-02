// Sessions with helpers: their rows in the list at the left, and how many of them get a person. The sign over the desk is in teamsign.js.
/** So many helpers of one session get a person. The others are on its sign and in the list. */
export const SEATED = 6;
/** With more helpers than this, they're folded into one row. */
export const FEW = 4;
const busy = (a) => ['work', 'think', 'quiet'].includes(a.state);
export const byKind = (a, b) => (b.state === 'need') - (a.state === 'need') || a.name.localeCompare(b.name); // sort() keeps the order they came in
/** "18 working, 2 done, 1 needs you" */
export function sum(boss, kids) {
  const n = (f) => kids.filter(f).length,
    need = n((a) => a.state === 'need'),
    work = n(busy),
    rest = kids.length - need - work;
  return [need && `${need} ${need > 1 ? 'need' : 'needs'} you`, work && `${work} working`, rest && `${rest} waiting`, boss.helped && `${boss.helped} done`].filter(Boolean).join(', ');
}
/** "Explore 7, reviewer 6" */
export function kinds(kids) {
  const n = new Map();
  for (const k of kids) n.set(k.name, (n.get(k.name) || 0) + 1);
  return [...n].map(([k, x]) => (x > 1 ? `${k} ${x}` : k)).join(', ');
}
/** The rows of the list, from the feed: [{ d }] or [{ fold: session, kids }]. Who needs you comes first, with the whole team, then who has
    finished and is new to you, the longest first. open: the unfolded ones. yours(d): whether it's new, see turn.js. */
export function rows(agents, open = new Set(), chosen = '', yours = () => false) {
  const ids = new Set(agents.map((a) => a.id)),
    kids = new Map(),
    out = [];
  for (const a of agents) if (a.parent && ids.has(a.parent)) kids.set(a.parent, [...(kids.get(a.parent) || []), a]);
  const asks = (a) => a.state === 'need' || (kids.get(a.id) || []).some((b) => b.state === 'need');
  const rank = (a) => (asks(a) ? 2 : yours(a) ? 1 : 0),
    first = (x, y) => rank(y) - rank(x) || (rank(x) === 1 ? x.since - y.since : 0);
  for (const a of agents.filter((x) => !x.parent || !ids.has(x.parent)).sort(first)) {
    const l = kids.get(a.id) || [];
    out.push({ d: a });
    if (l.length <= FEW) out.push(...l.map((d) => ({ d, sub: true })));
    else {
      out.push({ fold: a, kids: l, open: open.has(a.id) });
      // one that needs you, or that you chose, always shows
      out.push(...[...l].sort(byKind).filter((d) => open.has(a.id) || d.state === 'need' || d.id === chosen).map((d) => ({ d, sub: true })));
    }
  }
  return out;
}
