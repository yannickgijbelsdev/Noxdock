import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, API, errText } from '../lib/api';
import { toast } from 'sonner';
import { softBtn } from './bits';
import { Check, Plus, X } from '../lib/icons';

/* Make a character of your own, for yourself or for an agent you made. What you choose shows at once on somebody who stands in the
   office behind this window (office_site/js/dress.js). It is kept in Noxdock, so everybody sees you the same. */
const SKIN = ['f6d7c3', 'edc2a4', 'dca884', 'c68f66', 'a9714a', '8a5636', '6b4028', '4a2b1b'];
const HAIR = ['17120f', '3a2417', '5f3b22', '8b5a32', 'b88a52', 'dcc08a', 'a8441f', '7c2d2b', '8f8f8f', 'dedbd5', '3e5a99', 'b0578d'];
const CLOTH = ['ffffff', 'd9d4c7', '9aa0a6', '4a4f57', '15181c', '1c2b4a', '2f5fa8', '7ea6d8', '7380b6', '1f5a52', '5f7d4e', 'd9a33a', 'd4683a', 'a5282c', '7a2e4d', '6b4a34'];
const BEARD = ['None', 'Stubble', 'Moustache', 'Goatee', 'Short beard', 'Full beard'];
const GLASSES = ['None', 'Round', 'Square', 'Large', 'Sunglasses'];
const TABS = [['all', 'Ready-made'], ['face', 'Face'], ['clothes', 'Clothes'], ['details', 'Details']];
const OWN = ['skin', 'hair', 'top', 'low', 'shoe'];
const pic = (id, kind) => `${API}/api/office/app/people/${id}_${kind}.webp`;
const pill = (on) => `h-9 px-3.5 rounded-full text-[13px] whitespace-nowrap ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'}`;

function Colours({ label, list, value, onChange }) {
  const own = value && !list.includes(value);
  return (
    <div className="mt-4">
      <p className="text-[12.5px] text-zinc-500 mb-2">{label}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={`h-8 px-3 rounded-full text-[12px] ${!value ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`} aria-pressed={!value} onClick={() => onChange(null)}>As it is</button>
        {list.map((c) => <button key={c} type="button" aria-label={`${label} #${c}`} aria-pressed={value === c} onClick={() => onChange(c)} style={{ background: `#${c}` }}
          className={`w-8 h-8 rounded-full ring-1 ring-inset ring-black/10 ${value === c ? 'outline outline-2 outline-offset-2 outline-[#7380b6]' : ''}`} />)}
        <label className={`relative w-8 h-8 rounded-full inline-flex items-center justify-center cursor-pointer ring-1 ring-inset ring-black/10 ${own ? 'outline outline-2 outline-offset-2 outline-[#7380b6]' : 'bg-zinc-100 text-zinc-600'}`} style={own ? { background: `#${value}` } : undefined} title="Your own colour">
          {!own && <Plus className="w-4 h-4" />}
          <input type="color" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" aria-label={`${label}: your own colour`} value={`#${value || list[0]}`} onChange={(e) => onChange(e.target.value.slice(1).toLowerCase())} />
        </label>
      </div>
    </div>
  );
}

function Grid({ list, on, kind, label, onPick }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {list.map((p) => (
        <button key={p.id} type="button" onClick={() => onPick(p)} aria-pressed={on === p.id} title={`${p.name}, ${p.wears}`} data-testid={`look-${kind}-${p.id}`}
          className={`relative rounded-2xl overflow-hidden bg-zinc-100 text-left ${on === p.id ? 'outline outline-2 outline-[#7380b6]' : 'hover:bg-zinc-200/70'}`}>
          <img src={pic(p.id, kind)} alt="" loading="lazy" className="w-full aspect-square object-cover" />
          <span className="block px-2 py-1 text-[11px] leading-tight text-zinc-700 truncate">{label(p)}</span>
          {on === p.id && <Check className="absolute right-1.5 top-1.5 w-4 h-4 p-0.5 rounded-full bg-[#7380b6] text-white" />}
        </button>))}
    </div>
  );
}

/** people: who you may dress ({ id, name, role, look }). cast: the characters. tell: to the office. hear: a ref that gets what it says back. */
export default function OfficeLook({ who, people, cast, tell, hear, top = 0, onWho, onClose, onSaved }) {
  const me = people.find((p) => p.id === who) || people[0];
  const box = useRef(null);
  const [tab, setTab] = useState('all');
  const [look, setLook] = useState(null);
  const [busy, setBusy] = useState(false);
  const [here, setHere] = useState(false);        // somebody stands there
  const first = useMemo(() => cast.find((c) => c.sex === 'm')?.id, [cast]);
  const saved = JSON.stringify(me?.look || null);
  useEffect(() => { const l = JSON.parse(saved); if (l) delete l.face; setLook(l); }, [me?.id, saved]);
  const now = look || (first ? { body: first } : null);
  const size = () => { const r = box.current?.getBoundingClientRect(); return !r ? {} : r.width > window.innerWidth * 0.8 ? { bottom: window.innerHeight - r.top } : { right: window.innerWidth - r.left }; };
  const text = JSON.stringify(now);
  const close = tab === 'face' || tab === 'details';
  const show = useCallback((photo) => tell({ t: 'dress', look: JSON.parse(text), close, photo, ...size() }), [tell, text, close]);
  useEffect(() => { const t = setTimeout(() => show(), 80); return () => clearTimeout(t); }, [show]);
  useEffect(() => { hear.current = () => setHere(true); return () => { hear.current = null; tell({ t: 'dress' }); }; }, [tell, hear]);
  useEffect(() => { const f = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  if (!me) return null;
  const sex = cast.find((c) => c.id === now?.body)?.sex || 'm';
  const head = now?.head || now?.body;
  const same = cast.filter((c) => c.sex === sex);
  const put = (x) => setLook((l) => { const n = { ...(l || now), ...x }; Object.keys(n).forEach((k) => { if (!n[k]) delete n[k]; }); return n; });
  const swap = (s) => { const c = cast.find((x) => x.sex === s); if (c && s !== sex) setLook({ ...OWN.reduce((o, k) => (now[k] ? { ...o, [k]: now[k] } : o), {}), body: c.id, ...(now.glasses ? { glasses: now.glasses } : {}) }); };
  const photo = () => new Promise((ok) => {
    const t = setTimeout(() => ok(undefined), 5000);
    hear.current = (m) => { if (m.photo) { clearTimeout(t); ok(m.photo); } };
    show(true);
  });
  const save = async (any) => {
    setBusy(true);
    try {
      const face = any ? undefined : await photo();
      await api.put('/office/look', { who: me.id, look: any ? null : { ...now, ...(face && face.length < 12000 ? { face } : {}) } });
      toast.success(any ? `${me.name} gets a character that is free` : me.id === 'agent' ? 'This is you now, for everybody in the office' : `${me.name} looks like this now`);
      onSaved();
      onClose();
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <section ref={box} style={{ '--top': `${top + 12}px` }} role="dialog" aria-label="Character" data-testid="office-look"
      className="absolute z-10 bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.25)] flex flex-col text-zinc-900 inset-x-0 bottom-0 h-[58%] rounded-t-[28px] md:inset-x-auto md:right-[92px] md:top-[var(--top)] md:bottom-4 md:h-auto md:w-[420px] md:rounded-[28px]">
      <header className="px-6 pt-5 pb-3">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0"><h2 className="font-display text-xl">{me.id === 'agent' ? 'Your character' : `Character of ${me.name}`}</h2>
            <p className="text-[12.5px] text-zinc-500 mt-0.5">{!here ? 'The character is on its way' : me.id === 'agent' ? 'At your desk and when you walk around. Colleagues see it too.' : 'Everybody in the office sees it.'}</p></div>
          <button type="button" className="w-9 h-9 -mr-2 rounded-full hover:bg-zinc-100 inline-flex items-center justify-center" aria-label="Close" onClick={onClose}><X className="w-4 h-4" /></button>
        </div>
        {people.length > 1 && (
          <select value={me.id} onChange={(e) => onWho(e.target.value)} aria-label="Who" data-testid="look-who" className="mt-3 w-full h-10 px-3 rounded-xl bg-zinc-100 text-[13px]">
            {people.map((p) => <option key={p.id} value={p.id}>{p.id === 'agent' ? `${p.name} (you)` : `${p.name}, ${p.role.toLowerCase()}`}</option>)}</select>)}
        <div className="flex gap-1.5 mt-3 overflow-x-auto -mx-1 px-1 pb-0.5" role="tablist">{TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={pill(tab === k)} onClick={() => setTab(k)} data-testid={`look-tab-${k}`}>{l}</button>)}</div>
      </header>
      <div className="flex-1 overflow-y-auto px-6 pb-4 pt-1">
        {!now ? <p className="text-[13px] text-zinc-500">Loading</p> : (<>
          {tab !== 'details' && <div className="flex gap-1.5 mb-3">{[['m', 'Man'], ['f', 'Woman']].map(([k, l]) => <button key={k} type="button" aria-pressed={sex === k} className={pill(sex === k)} onClick={() => swap(k)} data-testid={`look-sex-${k}`}>{l}</button>)}</div>}
          {tab === 'all' && <Grid list={same} kind="wear" on={head === now.body && !OWN.some((k) => now[k]) ? now.body : ''} label={(p) => p.name} onPick={(p) => setLook({ body: p.id, ...(now.glasses ? { glasses: now.glasses } : {}) })} />}
          {tab === 'face' && (<><Grid list={same} kind="face" on={head} label={(p) => p.name} onPick={(p) => put({ head: p.id === now.body ? null : p.id })} />
            <Colours label="Skin" list={SKIN} value={now.skin} onChange={(skin) => put({ skin })} />
            <Colours label="Hair" list={HAIR} value={now.hair} onChange={(hair) => put({ hair })} /></>)}
          {tab === 'clothes' && (<><Grid list={same} kind="wear" on={now.body} label={(p) => p.wears} onPick={(p) => put({ body: p.id, head: head === p.id ? null : head, top: null, low: null, shoe: null })} />
            <Colours label="Top" list={CLOTH} value={now.top} onChange={(top) => put({ top })} />
            <Colours label="Trousers or skirt" list={CLOTH} value={now.low} onChange={(low) => put({ low })} />
            <Colours label="Shoes" list={CLOTH} value={now.shoe} onChange={(shoe) => put({ shoe })} /></>)}
          {tab === 'details' && [['beard', 'Beard', BEARD], ['glasses', 'Glasses', GLASSES]].filter(([k]) => k !== 'beard' || sex === 'm').map(([k, l, list]) => (
            <div key={k} className="mb-5"><p className="text-[12.5px] text-zinc-500 mb-2">{l}</p>
              <div className="flex flex-wrap gap-1.5">{list.map((x, i) => <button key={x} type="button" aria-pressed={(now[k] || 0) === i} className={pill((now[k] || 0) === i)} onClick={() => put({ [k]: i })} data-testid={`look-${k}-${i}`}>{x}</button>)}</div>
              {k === 'beard' && <Colours label="Hair and beard" list={HAIR} value={now.hair} onChange={(hair) => put({ hair })} />}</div>))}
        </>)}
      </div>
      <footer className="px-6 py-4 flex items-center gap-2">
        {me.look && <button type="button" className={softBtn} disabled={busy} onClick={() => save(true)}>Surprise me</button>}
        <span className="flex-1" />
        <button type="button" className={softBtn} disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="h-10 px-5 rounded-full bg-zinc-900 text-white text-[13px] font-medium disabled:opacity-50" disabled={busy || !now} onClick={() => save(false)} data-testid="look-save">{busy ? 'Saving' : 'Save'}</button>
      </footer>
    </section>
  );
}
