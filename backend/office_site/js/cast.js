// Everybody who can be in the office, and who you want to see there. Your choice stays in this browser and changes looks only.
//
// Each line: file in site/people, first name, group, what they wear. The first ten are the demo's cast.
import { parse, idOf } from './look.js';
export const GROUPS = { all: 'All', everyday: 'Everyday', business: 'Business', lab: 'Lab and outdoors', uniform: 'Uniforms' };
const L = `
Female_Adult_09|Mira|everyday|Long grey cardigan
Male_Adult_12|Idris|everyday|Denim jacket
Female_Adult_14|Hana|everyday|Beige cardigan
Male_Adult_08|Tom|everyday|Light blue shirt
Female_Adult_05|Lena|everyday|Pink jacket
Male_Adult_02|Omar|everyday|Beige sweater
Female_Adult_15|Priya|everyday|Blue blouse
Male_Adult_14|Ben|everyday|Grey shirt
Female_Adult_03|Mei|everyday|Purple top
Female_Adult_07|Clara|everyday|Dark brown jacket
Female_Adult_08|Sofia|everyday|Grey T-shirt
Female_Adult_11|Paula|everyday|Brown dress
Female_Adult_12|Yuki|everyday|Black hoodie, shorts
Female_Adult_13|Astrid|everyday|Grey waistcoat
Female_Adult_17|Nora|everyday|Green T-shirt
Male_Adult_03|Henrik|everyday|Tweed jacket
Male_Adult_07|Emre|everyday|Grey jacket
Male_Adult_17|Rafael|everyday|Blue and white hoodie
Male_Adult_18|Kofi|everyday|Grey hoodie
Male_Adult_20|Luca|everyday|Brown hoodie
Business_Female_01|Zola|business|Black trouser suit
Business_Female_03|Naomi|business|Brown skirt suit
Business_Female_04|Carmen|business|Pinstripe suit
Business_Male_02|Hiro|business|Blue suit
Business_Male_03|Martin|business|Grey suit
Business_Male_04|Viktor|business|Grey waistcoat
Business_Male_07|Frank|business|White shirt, tie and jeans
Gardener_Male_01|George|lab|Brown work clothes
Wood_Male_01|Samir|lab|Denim shirt, cap
Chef_Female_01|Lin|uniform|Chef`;
export const PEOPLE = L.trim()
  .split('\n')
  .map((l) => {
    const [id, name, group, wears] = l.split('|');
    return { id, name, group, wears };
  });
const BY = Object.fromEntries(PEOPLE.map((p) => [p.id, p]));
const plain = (id) => typeof id === 'string' && Object.hasOwn(BY, id);
/** Somebody from the list, or one put together from them (look.js). */
export const known = (id) => plain(id) && true || (typeof id === 'string' && /[+#]/.test(id) && plain(parse(id).body) && plain(parse(id).head));
/** What Noxdock keeps about how somebody looks, as the id of a person. Null: nothing chosen. */
export const lookId = (d) => {
  const id = idOf(d?.look, plain);
  if (id && d.look.face) faces.set(id, d.look.face);
  return id;
};
const faces = new Map();
/** The first name somebody has off duty. */
export const nameOf = (id) => BY[id && parse(id).head]?.name || '';
export const wearsOf = (id) => BY[id && parse(id).body]?.wears || '';
export const face = (id) => faces.get(id) || `people/${id && parse(id).head}_face.webp`;
/** People who may turn up without being chosen. Uniforms only come when you pick them. */
const USUAL = PEOPLE.filter((p) => p.group !== 'uniform').map((p) => p.id);
export const hash = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
/** The same list in another order, which depends only on the word. */
const orders = new Map(),
  mixed = (list, word) => {
    const k = word + list.length + list[0];
    if (orders.size > 60) orders.clear();
    if (!orders.has(k) || orders.get(k).of !== list) orders.set(k, { of: list, l: [...list].sort((a, b) => hash(word + a) - hash(word + b)) });
    return orders.get(k).l;
  };

const KEY = 'agent-office.people';
/** Who a choice belongs to: a project, a kind of helper, or a person of the demo. Only names that are on the page anyway. */
export const keyOf = (a) => (a.d?.parent ? (a.d.id?.startsWith?.('pretend-') ? 'pretend:' : '') + 'helper:' + a.d.name.replace(/ \d+$/, '') : a.real ? (a.d.id?.startsWith?.('pretend-') ? 'pretend:' : 'project:') + (a.d.key || a.d.project || a.d.name) : 'demo:' + a.name);
/** The demo's choices and the ones for real sessions don't get in each other's way. */
const world = (k) => /^(demo|pretend):/.exec(k)?.[1] || 'real';

class Cast {
  constructor() {
    this.crew = null; // null: anyone; otherwise the ids you want to see in the office
    this.by = {}; // key: ids, in the order you chose them
    this.day = new Date().toDateString(); // each day brings other people in
    try {
      const j = JSON.parse(localStorage.getItem(KEY)) || {};
      if (Array.isArray(j.crew)) this.crew = [...new Set(j.crew.filter(known))];
      if (!this.crew?.length) this.crew = null;
      for (const [k, v] of Object.entries(j.by || {})) {
        const l = Array.isArray(v) ? v.filter(known) : [];
        if (l.length) this.by[k] = l;
      }
    } catch {
      // private windows may refuse storage; choices then last until the page closes
    }
  }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ crew: this.crew, by: this.by }));
    } catch {
      /* see above */
    }
    this.onChange?.();
  }
  /** The look you chose for this session, unless somebody else with the same name already has it. */
  wanted(key, used = new Set()) {
    return (this.by[key] || []).find((id) => !used.has(id)) || null;
  }
  chosen(key, id) {
    return !!this.by[key]?.includes(id);
  }
  /** Remembers a look for a key, in place of the one it had. id null: any look will do. A look belongs to one key of the same kind. */
  choose(key, id, old = null) {
    for (const k of Object.keys(this.by)) {
      if (world(k) !== world(key)) continue;
      if (id) this.by[k] = this.by[k].filter((x) => x !== id || k === key);
      if (!this.by[k].length) delete this.by[k];
    }
    const l = (this.by[key] || []).filter((x) => x !== id),
      i = l.indexOf(old);
    if (i >= 0) l.splice(i, 1, ...(id ? [id] : []));
    else if (id) l.push(id);
    if (l.length) this.by[key] = l;
    else delete this.by[key];
    this.save();
  }
  setCrew(ids) {
    this.crew = ids?.length ? PEOPLE.map((p) => p.id).filter((x) => ids.includes(x)) : null;
    this.save();
  }
  /** Looks to give away, best first: who you chose for the office, then anyone else unless strict. */
  order(word = this.day, strict = false) {
    const pinned = new Set(Object.entries(this.by).flatMap(([k, v]) => (world(k) === 'real' ? v : []))),
      free = mixed(USUAL, word).filter((x) => !pinned.has(x)); // kept for the session you chose them for
    if (!this.crew) return free;
    return [...mixed(this.crew, word), ...(strict ? [] : free.filter((x) => !this.crew.includes(x)))];
  }
}
export const cast = new Cast();
