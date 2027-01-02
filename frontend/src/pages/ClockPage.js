import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import { card, softBtn, primary, field, Avatar, Empty, Pill } from '../components/bits';
import { Switch } from '../components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import FixShift from '../components/FixShift';
import { useConfirm } from '../components/ConfirmDialog';
import { api, API, ago, clockChanged, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { hasNfc, useNfcReader, useUsbReader, writeTag } from '../lib/badgeReader';
import { addDays, clockTime, dayName, DONE, fromLocal, hm, today, toLocal } from '../lib/clock';
import { useAuth } from '../contexts/AuthContext';
import { AlertTriangle, Check, Clock, Coffee, Contactless, Copy, Download, IdBadge, Loader2, LogIn, LogOut, Pencil, Plus, Smartphone, Tablet, Trash2, Users, X } from '../lib/icons';

/* Time clock: clock in and out, your hours, and for admins everyone's hours, badges, time clocks and tags. */
const dialog = 'bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6 max-h-[90dvh] overflow-y-auto';
const trigger = 'h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]';
const iconBtn = 'w-9 h-9 shrink-0 rounded-full bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 flex items-center justify-center';
const VIA = { web: 'Noxdock', badge: 'Badge', tag: 'Phone', admin: 'By hand' };
const STATE = { in: ['Working', 'green'], break: ['On a break', 'amber'], out: ['Not clocked in', 'zinc'] };

/* ── your own clock ───────────────────────────────────────────────────── */
function MyClock() {
  const [me, setMe] = useState(null);
  const [got, setGot] = useState(0);
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/clock/me').then(({ data }) => { setMe(data); setGot(Date.now()); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 10000); return () => clearInterval(t); }, []);
  useLive(useCallback((m) => { if (m.t === 'clock.changed' || m.t === 'live.connected') load(); }, [load]));
  const act = async (action) => {
    setBusy(true);
    try { await api.post('/clock/me', { action }); toast.success(DONE[action][0]); if (action === 'in' || action === 'out') clockChanged(); } catch (e) { toast.error(errText(e)); }
    await load(); setBusy(false);
  };
  if (!me) return <div className="h-44 rounded-[28px] clara-skel mb-5" />;
  const extra = me.state === 'in' ? Math.floor((Date.now() - got) / 1000) : 0;
  const [label, tone] = STATE[me.state];
  const br = me.state === 'break' ? me.entry.breaks[me.entry.breaks.length - 1] : null;
  return (
    <div className={`${card} mb-5 flex flex-wrap items-center gap-5`} data-testid="my-clock">
      <div className="flex-1 min-w-[220px]">
        <Pill tone={tone}>{label}</Pill>
        <p className="mt-2 font-display text-[34px] leading-none font-bold tracking-tight text-zinc-900 tabular-nums" data-testid="clock-today">{hm(me.today + extra)}</p>
        <p className="mt-1.5 text-[12.5px] text-zinc-500">
          today · {hm(me.week + extra)} this week
          {me.entry ? ` · in since ${clockTime(me.entry.start)}` : ''}{br ? ` · break since ${clockTime(br.start)}` : ''}
        </p>
      </div>
      {me.ways.web ? (
        <div className="flex flex-wrap gap-2">
          {me.state === 'out' && <button type="button" disabled={busy} onClick={() => act('in')} className={`${primary} h-12 px-6 text-[14.5px]`} data-testid="clock-in"><LogIn className="w-5 h-5" />Clock in</button>}
          {me.state === 'in' && <button type="button" disabled={busy} onClick={() => act('break_start')} className={`${softBtn} h-12 px-5 text-[14px]`} data-testid="clock-break"><Coffee className="w-5 h-5" />Take a break</button>}
          {me.state === 'break' && <button type="button" disabled={busy} onClick={() => act('break_end')} className={`${primary} h-12 px-6 text-[14.5px]`} data-testid="clock-back"><LogIn className="w-5 h-5" />Back to work</button>}
          {me.state !== 'out' && <button type="button" disabled={busy} onClick={() => act('out')} className={`${me.state === 'in' ? primary : softBtn} h-12 px-6 text-[14.5px]`} data-testid="clock-out"><LogOut className="w-5 h-5" />Clock out</button>}
        </div>
      ) : <p className="text-[13px] text-zinc-500 max-w-[260px]">Clock in with {me.ways.badge ? 'your badge' : ''}{me.ways.badge && me.ways.tag ? ' or ' : ''}{me.ways.tag ? 'the tag on the wall and your phone' : ''}.</p>}
    </div>
  );
}

/* ── hours ────────────────────────────────────────────────────────────── */
function period(kind) {
  const t = today();
  const monday = addDays(t, -((new Date(`${t}T12:00:00Z`).getUTCDay() + 6) % 7));
  if (kind === 'week') return [monday, t];
  if (kind === 'lastweek') return [addDays(monday, -7), addDays(monday, -1)];
  const first = `${t.slice(0, 7)}-01`;
  if (kind === 'month') return [first, t];
  const end = addDays(first, -1);
  return [`${end.slice(0, 7)}-01`, end];
}
const PERIODS = [['week', 'This week'], ['lastweek', 'Last week'], ['month', 'This month'], ['lastmonth', 'Last month']];

function Hours({ admin, staff }) {
  const confirm = useConfirm();
  const [[start, end], setRange] = useState(period('week'));
  const [who, setWho] = useState('');
  const [data, setData] = useState(null);
  const [inNow, setInNow] = useState([]);
  const [edit, setEdit] = useState(null);
  const [onlyCorrected, setOnlyCorrected] = useState(false);
  const load = useCallback(() => {
    if (start && end) api.get('/clock/hours', { params: { start, end, staff_id: who } }).then(({ data: d }) => setData(d)).catch((e) => toast.error(errText(e)));
    if (admin) api.get('/clock/now').then(({ data: d }) => setInNow(d.people)).catch(() => {});
  }, [start, end, who, admin]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'clock.changed') load(); }, [load]));
  const remove = async (e) => {
    if (!(await confirm({ title: 'Remove these hours?', description: `${e.staff_name}, ${dayName(e.day)}, ${clockTime(e.start)} – ${e.end ? clockTime(e.end) : '…'}. The removal is kept in the audit log.`, confirmLabel: 'Remove', destructive: true }))) return;
    try { await api.delete(`/clock/entries/${e.id}`); toast.success('Removed'); load(); } catch (err) { toast.error(errText(err)); }
  };
  const all = data?.entries || [];
  const corrected = all.filter((e) => e.corrected).length;
  const rows = onlyCorrected ? all.filter((e) => e.corrected) : all;
  const missing = all.filter((e) => e.missing).length;
  const total = (data?.people || []).reduce((n, p) => n + p.work, 0);
  return (
    <>
      {admin && (
        <div className={`${card} mb-5`} data-testid="in-now">
          <p className="text-[14px] font-semibold text-zinc-900 mb-3">Clocked in now</p>
          {inNow.length === 0 ? <p className="text-[13px] text-zinc-400">Nobody is clocked in.</p> : (
            <div className="flex flex-wrap gap-2">
              {inNow.map((p) => {
                const s = staff.find((x) => x.id === p.staff_id);
                return <span key={p.id} className="inline-flex items-center gap-2 rounded-full bg-zinc-100 pl-1 pr-3 py-1 text-[12.5px] text-zinc-700"><Avatar name={p.staff_name} src={s?.avatar} color={s?.avatar_color} size="w-7 h-7 text-[11px]" />{p.staff_name}
                  <span className={p.state === 'break' ? 'text-amber-700' : 'text-zinc-500'}>{p.state === 'break' ? 'on a break' : `since ${clockTime(p.start)}`}</span></span>;
              })}
            </div>
          )}
        </div>
      )}
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {PERIODS.map(([k, l]) => { const [a, b] = period(k); const on = a === start && b === end; return (
            <button key={k} type="button" onClick={() => setRange([a, b])} className={`h-8 px-3 rounded-full text-[12.5px] ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{l}</button>); })}
          <input type="date" aria-label="From" className={`${field} !w-[140px] !h-8 !px-3`} value={start} max={end} onChange={(e) => setRange([e.target.value, end])} />
          <input type="date" aria-label="Until" className={`${field} !w-[140px] !h-8 !px-3`} value={end} min={start} onChange={(e) => setRange([start, e.target.value])} />
          {admin && (
            <Select value={who || 'all'} onValueChange={(v) => setWho(v === 'all' ? '' : v)}>
              <SelectTrigger className={`${trigger} !h-8 w-[170px] rounded-full`} data-testid="hours-who"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="all">Everyone</SelectItem>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <span className="ml-auto flex gap-2">
            <a className={softBtn} href={`${API}/api/clock/hours.csv?${new URLSearchParams({ start, end, staff_id: who })}`} data-testid="hours-csv"><Download className="w-4 h-4" />Excel (CSV)</a>
            {admin && <button type="button" className={softBtn} onClick={() => setEdit({ staff_id: who })} data-testid="add-hours"><Plus className="w-4 h-4" />Add hours</button>}
          </span>
        </div>
        {missing > 0 && (
          <p className="mb-4 rounded-2xl bg-amber-500/10 px-4 py-3 text-[13px] text-amber-800 flex items-center gap-2" data-testid="missing">
            <AlertTriangle className="w-4 h-4 shrink-0" />{missing === 1 ? 'One clock-out is missing' : `${missing} clock-outs are missing`} and doesn't count yet. {admin ? 'Fill in when the work ended, or leave it: they have to do it themselves before they can clock in again.' : 'You fill it in before you clock in again.'}
          </p>
        )}
        {data && data.people.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
            {data.people.length > 1 && <StatTile icon={Clock} label="Everyone" value={hm(total)} sub={`${data.people.length} colleagues`} />}
            {data.people.map((p) => <StatTile key={p.staff_id} label={p.name} value={hm(p.work)} sub={`${p.days} day${p.days === 1 ? '' : 's'} · ${hm(p.break)} break`} tone={p.missing ? 'warn' : 'default'} onClick={admin ? () => setWho(who ? '' : p.staff_id) : undefined} />)}
          </div>
        )}
        {(corrected > 0 || onlyCorrected) && (
          <button type="button" aria-pressed={onlyCorrected} onClick={() => setOnlyCorrected(!onlyCorrected)} data-testid="only-corrected"
            className={`h-8 px-3 mb-2 rounded-full text-[12.5px] ${onlyCorrected ? 'bg-violet-600 text-white' : 'bg-violet-500/[0.12] text-violet-700'}`}>Corrected afterwards · {corrected}</button>)}
        {!data ? <div className="h-40 rounded-2xl clara-skel" /> : rows.length === 0 ? <Empty icon={Clock} title="No hours in this period" /> : (
          <ul className="divide-y divide-zinc-100" data-testid="hours-list">
            {rows.map((e) => (
              <li key={e.id} className="py-3 flex items-center gap-x-4 gap-y-1 flex-wrap" title={e.events.map((x) => `${toLocal(x.at).replace('T', ' ')} ${x.by}: ${x.text}${x.place ? ` (${x.place})` : ''}`).join('\n')}>
                <span className="w-[92px] text-[12.5px] text-zinc-500">{dayName(e.day)}</span>
                {admin && <span className="w-[150px] truncate text-[13px] font-medium text-zinc-900">{e.staff_name}</span>}
                <span className="w-[120px] text-[13px] text-zinc-800 tabular-nums">{clockTime(e.start)} – {e.end ? clockTime(e.end) : e.missing ? '?' : 'now'}</span>
                <span className="w-[90px] text-[12px] text-zinc-500 tabular-nums">{e.break ? `${hm(e.break)} break` : 'no break'}</span>
                <span className="flex-1 min-w-[140px] flex flex-wrap items-center gap-1.5">
                  {e.missing && <Pill tone="amber">Clock-out missing</Pill>}{e.open && <Pill tone="green">Running</Pill>}{e.corrected && <Pill tone="violet">{e.corrected_by ? `Corrected by ${e.corrected_by}` : 'Corrected'}</Pill>}
                  <span className="text-[11.5px] text-zinc-400">{VIA[e.via]}{e.place ? ` · ${e.place}` : ''}</span>{e.note && <span className="text-[12px] text-zinc-500">{e.note}</span>}
                </span>
                <span className="text-[14px] font-semibold text-zinc-900 tabular-nums">{e.missing ? '–' : hm(e.work)}</span>
                {admin && <span className="flex gap-1.5"><button type="button" className={iconBtn} aria-label="Correct" onClick={() => setEdit(e)} data-testid="edit-hours"><Pencil className="w-4 h-4" /></button><button type="button" className={iconBtn} aria-label="Remove" onClick={() => remove(e)}><Trash2 className="w-4 h-4" /></button></span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {edit && <EntryDialog entry={edit} staff={staff} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </>
  );
}

function EntryDialog({ entry, staff, onClose, onDone }) {
  const isNew = !entry.id;
  const running = !!entry.open;
  const [f, setF] = useState({ staff_id: entry.staff_id || '', start: isNew ? `${today()}T09:00` : toLocal(entry.start), end: isNew ? `${today()}T17:00` : toLocal(entry.end), note: entry.note || '',
    breaks: (entry.breaks || []).filter((b) => b.end).map((b) => ({ start: toLocal(b.start), end: toLocal(b.end) })) });
  const [busy, setBusy] = useState(false);
  const setBreak = (i, patch) => setF({ ...f, breaks: f.breaks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });
  // a time that was not touched keeps its seconds
  const keep = (local, iso) => (iso && local === toLocal(iso) ? iso : fromLocal(local));
  const save = async (e) => {
    e.preventDefault(); setBusy(true);
    const old = (entry.breaks || []).filter((b) => b.end);
    const body = { staff_id: f.staff_id || null, start: keep(f.start, entry.start), end: f.end ? keep(f.end, entry.end) : null, note: f.note,
      breaks: f.breaks.map((b) => { const o = old.find((x) => toLocal(x.start) === b.start) || {}; return { start: keep(b.start, o.start), end: keep(b.end, o.end) }; }) };
    try { if (isNew) await api.post('/clock/entries', body); else await api.put(`/clock/entries/${entry.id}`, body); toast.success('Saved'); onDone(); }
    catch (err) { toast.error(errText(err)); setBusy(false); }
  };
  const label = 'block text-[12px] font-medium text-zinc-500 mb-1 px-1';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialog}>
        <DialogHeader><DialogTitle className="font-display text-xl">{isNew ? 'Add hours' : `Correct the hours of ${entry.staff_name}`}</DialogTitle>
          <DialogDescription className="text-zinc-500">Times are in Brussels time. The old times stay visible in the audit log.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          {isNew && (
            <Select value={f.staff_id} onValueChange={(v) => setF({ ...f, staff_id: v })}>
              <SelectTrigger className={trigger} data-testid="entry-staff"><SelectValue placeholder="Colleague" /></SelectTrigger>
              <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <label><span className={label}>In</span><input type="datetime-local" className={field} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} required data-testid="entry-start" /></label>
            <label><span className={label}>Out{running ? ' (empty: still working)' : ''}</span><input type="datetime-local" className={field} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} required={!running} data-testid="entry-end" /></label>
          </div>
          {f.breaks.map((b, i) => (
            <div key={i} className="flex items-end gap-2">
              <label className="flex-1 min-w-0"><span className={label}>Break from</span><input type="datetime-local" className={field} value={b.start} onChange={(e) => setBreak(i, { start: e.target.value })} required /></label>
              <label className="flex-1 min-w-0"><span className={label}>until</span><input type="datetime-local" className={field} value={b.end} onChange={(e) => setBreak(i, { end: e.target.value })} required /></label>
              <button type="button" className={iconBtn} aria-label="Remove this break" onClick={() => setF({ ...f, breaks: f.breaks.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>
            </div>
          ))}
          <button type="button" className="text-[12.5px] text-[#5f6ca3] hover:underline px-1" onClick={() => setF({ ...f, breaks: [...f.breaks, { start: `${f.start.slice(0, 10)}T12:00`, end: `${f.start.slice(0, 10)}T12:30` }] })}>+ Add a break</button>
          <input className={field} value={f.note} maxLength={300} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Note (optional)" />
          <div className="flex justify-end gap-2 pt-1"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primary} disabled={busy || (isNew && !f.staff_id)} data-testid="entry-save"><Check className="w-4 h-4" />Save</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── badges, time clocks and tags ─────────────────────────────────────── */
const WAYS = [
  ['tag', Smartphone, 'Everyone’s own phone', 'Hold the phone against an NFC tag on the wall. iPhone and Android, signed in to Noxdock on that phone.'],
  ['badge', Tablet, 'Badge on a tablet or fixed reader', 'Everyone has an NFC badge. An Android tablet reads it itself, or a USB reader on any PC or tablet.'],
  ['web', Clock, 'Buttons in Noxdock', 'Clock in, Break and Clock out on this page.'],
];
const READER = { both: 'Tablet NFC or USB reader', nfc: 'The tablet’s own NFC', usb: 'USB reader' };

function Setup({ staff }) {
  const confirm = useConfirm();
  const [s, setS] = useState(null);
  const [badge, setBadge] = useState(null);
  const [dev, setDev] = useState(null);         // {kind, name, reader} while making one
  const [made, setMade] = useState(null);       // the new link, shown once
  const load = useCallback(() => api.get('/clock/setup').then(({ data }) => setS(data)).catch((e) => toast.error(errText(e))), []);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const run = async (fn, ok) => { try { await fn(); if (ok) toast.success(ok); } catch (e) { toast.error(errText(e)); } load(); };
  const setWay = (k, v) => { const w = { ...s.ways, [k]: v }; setS({ ...s, ways: w }); run(() => api.put('/clock/ways', w), 'Saved'); };
  const removeBadge = async (b) => { if (await confirm({ title: `Remove the badge of ${b.staff_name}?`, description: 'It stops working right away. The hours stay.', confirmLabel: 'Remove', destructive: true })) run(() => api.delete(`/clock/badges/${b.id}`), 'Badge removed'); };
  const removeDev = async (d) => { if (await confirm({ title: `Remove “${d.name}”?`, description: d.kind === 'kiosk' ? 'This time clock stops working right away. The hours stay.' : 'The tag stops working right away. The hours stay.', confirmLabel: 'Remove', destructive: true })) run(() => api.delete(`/clock/devices/${d.id}`), 'Removed'); };
  const make = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post('/clock/devices', dev); setDev(null); setMade(data); load(); } catch (err) { toast.error(errText(err)); }
  };
  if (!s) return <div className="h-60 rounded-[28px] clara-skel" />;
  const list = (kind, Icon, empty) => {
    const rows = s.devices.filter((d) => d.kind === kind);
    return rows.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">{empty}</p> : (
      <ul className="divide-y divide-zinc-100">{rows.map((d) => (
        <li key={d.id} className="py-3 flex items-center gap-3 flex-wrap"><Icon className="w-5 h-5 text-zinc-400" />
          <span className="flex-1 min-w-[120px]"><span className="block text-[13.5px] font-medium text-zinc-900">{d.name}</span><span className="block text-[12px] text-zinc-500">{d.last_used ? `Last used ${ago(d.last_used)}` : 'Not used yet'}</span></span>
          {kind === 'kiosk' && (
            <Select value={d.reader || 'both'} onValueChange={(v) => run(() => api.patch(`/clock/devices/${d.id}`, { reader: v }), 'Saved: the time clock follows within a minute')}>
              <SelectTrigger className={`${trigger} !h-9 w-[190px] rounded-full`}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(READER).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
            </Select>)}
          <button type="button" className={iconBtn} aria-label={`Remove ${d.name}`} onClick={() => removeDev(d)}><Trash2 className="w-4 h-4" /></button></li>))}</ul>);
  };
  const Head = ({ title, text, action }) => (
    <div className="flex items-start justify-between gap-3 mb-2"><div><p className="text-[15px] font-semibold text-zinc-900">{title}</p><p className="text-[12.5px] text-zinc-500 mt-0.5">{text}</p></div>{action}</div>);
  return (
    <div className="space-y-5" data-testid="clock-setup">
      <div className={card}>
        <Head title="How people can clock in" text="Choose one or more." />
        <ul className="divide-y divide-zinc-100">{WAYS.map(([k, Icon, title, text]) => (
          <li key={k}><label className="flex items-center gap-4 py-3 cursor-pointer"><Icon className="w-6 h-6 text-[#7380b6] shrink-0" />
            <span className="flex-1"><span className="block text-[13.5px] font-medium text-zinc-900">{title}</span><span className="block text-[12.5px] text-zinc-500">{text}</span></span>
            <Switch checked={s.ways[k]} onCheckedChange={(v) => setWay(k, v)} data-testid={`way-${k}`} /></label></li>))}</ul>
      </div>
      <RemindCard value={s.remind} onSaved={load} />
      <div className="grid lg:grid-cols-2 gap-5 items-start">
        {s.ways.tag && (
          <div className={card}>
            <Head title="Tags on the wall" text="For everyone’s own phone. Any NTAG sticker will do."
              action={<button type="button" className={`${softBtn} shrink-0`} onClick={() => setDev({ kind: 'tag', name: '', reader: 'both' })} data-testid="add-tag"><Plus className="w-4 h-4" />Tag</button>} />
            {list('tag', Contactless, 'No tags yet.')}
          </div>
        )}
        {s.ways.badge && (
          <div className={card}>
            <Head title="Time clocks" text="A tablet or PC that stands by the door and reads badges."
              action={<button type="button" className={`${softBtn} shrink-0`} onClick={() => setDev({ kind: 'kiosk', name: '', reader: 'both' })} data-testid="add-kiosk"><Plus className="w-4 h-4" />Time clock</button>} />
            {list('kiosk', Tablet, 'No time clocks yet.')}
          </div>
        )}
        {s.ways.badge && (
          <div className={card}>
            <Head title="Badges" text="Which badge belongs to whom. Someone can have more than one."
              action={<button type="button" className={`${softBtn} shrink-0`} onClick={() => setBadge({})} data-testid="add-badge"><Plus className="w-4 h-4" />Badge</button>} />
            {s.unknown.map((u) => (
              <div key={u.id} className="mb-2 rounded-2xl bg-amber-500/10 px-4 py-2.5 flex items-center gap-3 text-[12.5px] text-amber-800">
                <span className="flex-1">Unknown badge {u.tail} at {u.device}, {ago(u.at)}</span>
                <button type="button" className="font-medium hover:underline" onClick={() => setBadge({ unknown_id: u.id, tail: u.tail })} data-testid="link-unknown">Link it</button>
              </div>))}
            {s.badges.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">No badges yet.</p> : (
              <ul className="divide-y divide-zinc-100">{s.badges.map((b) => (
                <li key={b.id} className="py-3 flex items-center gap-3"><IdBadge className="w-5 h-5 text-zinc-400" />
                  <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-medium text-zinc-900 truncate">{b.staff_name}</span><span className="block text-[12px] text-zinc-500 truncate">{b.label ? `${b.label} · ` : ''}{b.tail} · {b.last_used ? `used ${ago(b.last_used)}` : 'not used yet'}</span></span>
                  <button type="button" className={iconBtn} aria-label={`Remove the badge of ${b.staff_name}`} onClick={() => removeBadge(b)}><Trash2 className="w-4 h-4" /></button></li>))}</ul>)}
          </div>
        )}
      </div>
      {badge && <BadgeDialog start={badge} staff={staff} onClose={() => setBadge(null)} onDone={() => { setBadge(null); load(); }} />}
      <Dialog open={!!dev} onOpenChange={(o) => !o && setDev(null)}>
        <DialogContent className={dialog}>
          <DialogHeader><DialogTitle className="font-display text-xl">{dev?.kind === 'tag' ? 'New tag' : 'New time clock'}</DialogTitle>
            <DialogDescription className="text-zinc-500">Give it the name of the place; it is shown with the hours.</DialogDescription></DialogHeader>
          {dev && (
            <form onSubmit={make} className="space-y-3 mt-2">
              <input className={field} value={dev.name} onChange={(e) => setDev({ ...dev, name: e.target.value })} placeholder="e.g. Front door" required minLength={2} maxLength={60} autoFocus data-testid="device-name" />
              {dev.kind === 'kiosk' && (
                <Select value={dev.reader} onValueChange={(v) => setDev({ ...dev, reader: v })}><SelectTrigger className={trigger} data-testid="device-reader"><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(READER).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>)}
              <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setDev(null)}>Cancel</button><button type="submit" className={primary} data-testid="device-save"><Plus className="w-4 h-4" />Make</button></div>
            </form>)}
        </DialogContent>
      </Dialog>
      {made && <LinkDialog made={made} onClose={() => setMade(null)} />}
    </div>
  );
}

function RemindCard({ value, onSaved }) {
  const [f, setF] = useState(value);
  const save = async (patch) => {
    const next = { ...f, ...patch };
    setF(next);
    if (!next.end || !next.hours || !next.every) return;
    try { await api.put('/clock/reminders', { ...next, hours: Number(next.hours), every: Number(next.every) }); toast.success('Saved'); onSaved(); }
    catch (e) { toast.error(errText(e)); setF(value); }
  };
  const label = 'block text-[12px] font-medium text-zinc-500 mb-1 px-1';
  const blur = (k) => (e) => { if (String(e.target.value) !== String(value[k])) save({ [k]: e.target.value }); };
  const input = (k, rest) => <input className={field} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} onBlur={blur(k)} data-testid={`remind-${k}`} {...rest} />;
  return (
    <div className={card} data-testid="remind-card">
      <label className="flex items-center gap-4 cursor-pointer"><LogOut className="w-6 h-6 text-[#7380b6] shrink-0" />
        <span className="flex-1"><span className="block text-[15px] font-semibold text-zinc-900">Remind people to clock out</span><span className="block text-[12.5px] text-zinc-500">A popup in Noxdock for whoever is still clocked in. It comes back until they clock out.</span></span>
        <Switch checked={f.on} onCheckedChange={(v) => save({ on: v })} data-testid="remind-on" /></label>
      {f.on && (
        <div className="grid sm:grid-cols-3 gap-3 mt-4">
          <label><span className={label}>From this time</span>{input('end', { type: 'time' })}</label>
          <label><span className={label}>Or after this many hours</span>{input('hours', { type: 'number', min: 1, max: 15 })}</label>
          <label><span className={label}>Again every (minutes)</span>{input('every', { type: 'number', min: 5, max: 240, step: 5 })}</label>
        </div>)}
    </div>
  );
}

function LinkDialog({ made, onClose }) {
  const [copied, setCopied] = useState(false);
  const [write, setWrite] = useState('');
  const tag = made.kind === 'tag';
  const put = async () => {
    setWrite('Hold the tag against the back of this phone…');
    try { await writeTag(made.url); setWrite('Done: the tag is ready. Try it with your phone.'); }
    catch (e) { setWrite(e.name === 'NotAllowedError' ? 'NFC is not allowed for this page.' : 'That didn’t work. Hold the tag still against the phone and try again.'); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialog}>
        <DialogHeader><DialogTitle className="font-display text-xl">{tag ? `Put this link on the tag “${made.name}”` : `Open this link on “${made.name}”`}</DialogTitle>
          <DialogDescription className="text-zinc-500">{tag ? 'On Android, open this page in Chrome to write the tag here. Or write it as a link (URL) with an app such as NFC Tools. After that, lock the tag so nobody can change it.'
            : 'Open it once in the browser of the tablet or PC. That device must also be in both VPNs. It remembers the link.'} The link is shown only now.</DialogDescription></DialogHeader>
        <div className="mt-2 rounded-2xl bg-zinc-100 p-3 font-mono text-[12.5px] break-all select-all" data-testid="device-url">{made.url}</div>
        {write && <p className="text-[13px] text-zinc-600">{write}</p>}
        <div className="flex justify-end gap-2">
          {tag && hasNfc && <button type="button" className={softBtn} onClick={put}><Contactless className="w-4 h-4" />Write the tag now</button>}
          <button type="button" className={primary} onClick={() => { navigator.clipboard?.writeText(made.url); setCopied(true); }}>{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BadgeDialog({ start, staff, onClose, onDone }) {
  const [f, setF] = useState({ staff_id: '', label: '', uid: '' });
  const got = (uid) => setF((x) => ({ ...x, uid }));
  useUsbReader(!start.unknown_id, got);
  const nfc = useNfcReader(!start.unknown_id, got);
  const save = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post('/clock/badges', { staff_id: f.staff_id, label: f.label, uid: start.unknown_id ? null : f.uid, unknown_id: start.unknown_id || null }); toast.success(`Badge ${data.tail} belongs to ${data.staff_name}`); onDone(); }
    catch (err) { toast.error(errText(err)); }
  };
  const has = start.unknown_id || f.uid;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={dialog}>
        <DialogHeader><DialogTitle className="font-display text-xl">Link a badge</DialogTitle>
          <DialogDescription className="text-zinc-500">{start.unknown_id ? `Badge ${start.tail}, just held against a time clock.` : 'Scan it here with a USB reader or an Android phone. Or hold it against a time clock: it then appears in the list by itself.'}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          {!start.unknown_id && (
            <div className={`rounded-2xl px-4 py-4 text-center text-[13px] ${f.uid ? 'bg-emerald-500/10 text-emerald-700' : 'bg-zinc-100 text-zinc-500'}`} data-testid="badge-scan">
              {f.uid ? `Badge …${f.uid.replace(/[^0-9a-f]/gi, '').slice(-4).toUpperCase()} scanned` : 'Waiting for a badge…'}
              {!f.uid && ['ask', 'error'].includes(nfc.state) && <button type="button" onClick={nfc.start} className="block mx-auto mt-2 text-[#5f6ca3] hover:underline">Use this phone's NFC</button>}
              {nfc.error && <span className="block mt-1 text-red-600">{nfc.error}</span>}
            </div>)}
          <Select value={f.staff_id} onValueChange={(v) => setF({ ...f, staff_id: v })}>
            <SelectTrigger className={trigger} data-testid="badge-staff"><SelectValue placeholder="Colleague" /></SelectTrigger>
            <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
          <input className={field} value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Description, e.g. blue key fob (optional)" />
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button><button type="submit" className={primary} disabled={!has || !f.staff_id} data-testid="badge-save"><Check className="w-4 h-4" />Link</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ── the page ─────────────────────────────────────────────────────────── */
export default function ClockPage() {
  const { staff: me } = useAuth();
  const admin = ['owner', 'admin'].includes(me?.role) || !!me?.manager;
  const [tab, setTab] = useState('hours');
  const [staff, setStaff] = useState([]);
  useEffect(() => { if (admin) api.get('/staff').then(({ data }) => setStaff(data.staff.filter((s) => !s.disabled))).catch(() => {}); }, [admin]);
  return (
    <div data-testid="clock-page">
      <PageHeader title="Time clock" subtitle={admin ? 'Clock in and out, everyone’s hours, badges and tags.' : 'Clock in and out, and see your hours.'}
        actions={admin && [['hours', 'Hours', Users], ['setup', 'NFC and settings', Contactless]].map(([k, l, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k} data-testid={`tab-${k}`}
            className={`h-10 px-4 rounded-full text-[13px] inline-flex items-center gap-2 ${tab === k ? 'bg-zinc-900 text-white' : 'bg-white clara-soft text-zinc-700 hover:bg-zinc-50'}`}><Icon className="w-4 h-4" />{l}</button>))} />
      {tab === 'setup' && admin ? <Setup staff={staff} /> : <><MyClock /><Hours admin={admin} staff={staff} /></>}
    </div>
  );
}

/* Opened by the tag on the wall (/clock/tap#token): clocks once, and forgets the token so a refresh does nothing. */
export function TapPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => location.hash.slice(1));
  const sent = useRef(false);
  const [r, setR] = useState(null);
  const tap = () => api.post('/clock/tap', { token }).then(({ data }) => setR({ ok: true, ...data })).catch((e) => setR({ ok: false, text: errText(e, 'No connection: you are not registered. Tap again.') }));
  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    navigate('/clock/tap', { replace: true });
    tap();
  }, [token, navigate]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!token) return <Navigate to="/clock" replace />;
  if (r?.done === 'fix') return (
    <div className="max-w-md mx-auto mt-6 rounded-[32px] bg-white clara-soft px-7 py-9 text-center">
      <FixShift key={r.fix.id} fix={r.fix} save={async (body) => { await api.post('/clock/me/fix', { id: r.fix.id, ...body }); await tap(); }} />
    </div>);
  const [title, sub] = r?.ok ? DONE[r.done] : [];
  const tone = !r ? 'bg-white clara-soft text-zinc-900' : !r.ok ? 'bg-red-500 text-white' : r.done === 'out' ? 'bg-zinc-900 text-white' : 'bg-emerald-500 text-white';
  return (
    <div className="max-w-md mx-auto pt-6" data-testid="tap-page">
      <div className={`rounded-[32px] px-7 py-10 text-center ${tone}`}>
        {!r ? <Loader2 className="w-10 h-10 mx-auto animate-spin text-zinc-400" /> : (
          <>
            {r.ok ? <Check className="w-14 h-14 mx-auto" /> : <X className="w-14 h-14 mx-auto" />}
            <p className="mt-4 text-[26px] leading-tight font-bold" data-testid="tap-result">{r.ok ? title : r.text}</p>
            {r.ok && <p className="mt-2 text-[16px] opacity-90">{r.done === 'already' ? sub : `${clockTime(r.at)} · ${r.place}`}</p>}
            {r.ok && r.today > 0 && <p className="mt-1 text-[14px] opacity-80">{hm(r.today)} worked today</p>}
          </>)}
      </div>
      {r && r.state !== 'out' && <button type="button" className={`${softBtn} mt-5 mx-auto !flex`} onClick={() => navigate('/clock')}>{r.ok ? 'Breaks and hours' : 'Open Noxdock'}</button>}
    </div>
  );
}
