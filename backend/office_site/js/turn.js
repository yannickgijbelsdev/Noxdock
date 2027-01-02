// Whose turn it is: sessions that have finished and that you haven't looked at since. They come right after those that need you, in the
// list and with N. What they did shows in their panel, see recap() in session.js.
import { place } from './office.js';
const KEY = 'agent-office.looked';
/** The session has done what you asked, or was stopped by an error. One that you stopped yourself, or that waits for a helper, hasn't. */
export const finished = (d) => !!d && !d.parent && !d.need && !d.helpers && (d.state === 'failed' || (d.state === 'idle' && d.turns > 0 && !/^Stopped/.test(d.text)));
/** Remembers, in this browser, which finished turns you have looked at: a session's id and when it finished, until it's gone. */
export class Looked {
  constructor(store = globalThis.localStorage) {
    this.store = store;
    this.at = null;
    this.held = ''; // the one you're looking at keeps its place in the list, or the rows would move under the mouse
  }
  load() {
    if (this.at) return;
    this.at = new Map();
    try {
      const l = JSON.parse(this.store.getItem(place(KEY)));
      if (Array.isArray(l)) this.at = new Map(l.filter((x) => Array.isArray(x) && typeof x[0] === 'string'));
    } catch {
      // then they count as new once more
    }
  }
  save() {
    try {
      this.store.setItem(place(KEY), JSON.stringify([...this.at]));
    } catch {
      // private windows may refuse storage
    }
  }
  /** Finished, and not looked at. */
  fresh(d) {
    this.load();
    return finished(d) && this.at.get(d.id) !== d.since;
  }
  /** What stands among the new ones in the list. */
  yours(d) {
    return this.fresh(d) || (finished(d) && this.held === `${d.id} ${d.since}`);
  }
  /** You see it now. hold: it's the one whose panel is open. */
  look(d, hold) {
    if (hold) this.held = `${d.id} ${d.since}`;
    this.at.set(d.id, d.since);
    this.save();
  }
  /** chosen: the id of the session whose panel is open. */
  let(chosen) {
    if (this.held && !this.held.startsWith(`${chosen} `)) this.held = '';
  }
  /** Sessions that are gone aren't remembered. */
  take(agents) {
    this.load();
    const n = this.at.size,
      ids = new Set(agents.map((a) => a.id));
    for (const k of this.at.keys()) if (!ids.has(k)) this.at.delete(k);
    if (this.at.size !== n) this.save();
  }
}
