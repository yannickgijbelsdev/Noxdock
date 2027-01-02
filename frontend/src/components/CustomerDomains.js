import { Fragment, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { card, softBtn, primary, field, Pill } from './bits';
import BrandMark from './BrandMark';
import { Switch } from './ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import { api, ago, errText } from '../lib/api';
import { Plus, Search, Globe, Trash2, Pencil, History, RefreshCw, RotateCcw, AlertTriangle, ChevronDown, ChevronRight, Loader2, Check, X, ArrowRight } from '../lib/icons';

/* A customer's domains and DNS records (in Cloudflare, read and changed through VDC), and the link between their websites and the DNS. */
const TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'SRV', 'CAA', 'NS'];
const HINT = { A: '77.75.48.93', AAAA: '2a01:…', CNAME: 'name.example.com', MX: 'mail.example.com', TXT: 'v=spf1 include:… -all', SRV: 'weight port target: 1 443 sip.example.com', CAA: '0 issue "letsencrypt.org"', NS: 'ns1.example.com' };
const PROXY = ['A', 'AAAA', 'CNAME'];
const TTL = [[1, 'Automatic'], [60, '1 minute'], [300, '5 minutes'], [3600, '1 hour'], [86400, '1 day']];
const ttlText = (t) => (TTL.find(([v]) => v === t) || [0, `${t} s`])[1];
const SITE = {
  ok: ['DNS is right', 'green'], missing: ['No DNS record yet', 'amber'], wrong: ['Points elsewhere', 'red'], conflict: ['Other records on this name', 'amber'],
  vpn: ['VPN only', 'zinc'], no_zone: ['Not in our Cloudflare', 'zinc'], unknown: ['Server address unknown', 'zinc'],
};
const day = (v) => new Date(`${v}T12:00:00`).toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' });
const short = (name, zone) => (name === zone ? '@' : name.endsWith(`.${zone}`) ? name.slice(0, -zone.length - 1) : name);
const value = (r) => (r ? `${r.priority !== undefined && r.priority !== null ? `${r.priority} ` : ''}${r.content}` : '');

function Expiry({ d }) {
  if (!d.expires_at) return null;
  const left = Math.ceil((new Date(`${d.expires_at}T12:00:00`) - Date.now()) / 86400000);
  return <Pill tone={left < 0 ? 'red' : left <= 45 && !d.auto_renew ? 'amber' : 'zinc'}>{left < 0 ? 'Expired' : d.auto_renew ? 'Renews' : 'Expires'} {day(d.expires_at)}</Pill>;
}

function Warnings({ list }) {
  if (!list?.length) return null;
  return (
    <ul className="rounded-2xl bg-amber-500/10 p-3 space-y-2" data-testid="dns-warnings">
      {list.map((w, i) => <li key={i} className="flex gap-2 text-[12.5px] text-amber-800"><AlertTriangle className="w-4 h-4 shrink-0 mt-px" /><span>{w.text}</span></li>)}
    </ul>
  );
}

/* Old and new value next to each other. */
function Compare({ before, after }) {
  const rows = [['Type', (r) => r.type], ['Name', (r) => r.name], ['Value', value], ['TTL', (r) => ttlText(r.ttl)], ['Through Cloudflare', (r) => (PROXY.includes(r.type) ? (r.proxied ? 'Yes' : 'No') : '')], ['Note', (r) => r.comment || '']];
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3 text-[12.5px] grid grid-cols-[96px_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-1.5" data-testid="dns-compare">
      <span /><span className="text-zinc-500">{before ? 'Now' : 'Now: nothing'}</span><span className="text-zinc-500">{after ? 'After saving' : 'After: removed'}</span>
      {rows.map(([label, get]) => {
        const b = before ? get(before) : ''; const a = after ? get(after) : '';
        if (!b && !a) return null;
        return (
          <Fragment key={label}>
            <span className="text-zinc-500">{label}</span>
            <span className={`break-all ${b !== a ? 'text-red-700' : 'text-zinc-600'}`}>{b}</span>
            <span className={`break-all ${b !== a ? 'text-emerald-700 font-medium' : 'text-zinc-600'}`}>{a}</span>
          </Fragment>
        );
      })}
    </div>
  );
}

/* Add, change or delete: fill in → look at the old and the new value → save. */
function RecordDialog({ zone, edit, onClose, onSaved }) {
  const [f, setF] = useState(null);
  const [look, setLook] = useState(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const body = useCallback((x) => ({ action: edit.action, record_id: edit.record?.id, seen: edit.record || undefined,
    record: edit.action === 'delete' ? undefined : { ...x, priority: ['MX', 'SRV'].includes(x.type) ? Number(x.priority) || 0 : undefined } }), [edit]);
  const check = useCallback(async (x) => {
    setBusy(true); setErr('');
    try { const { data } = await api.post(`/domains/${zone}/preview`, body(x)); setLook(data); setSure(false); }
    catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  }, [zone, body]);
  useEffect(() => {
    if (!edit) { setF(null); return; }
    setLook(null); setErr(''); setSure(false);
    const r = edit.record;
    const x = r ? { type: r.type, name: short(r.name, zone), content: r.content, ttl: r.ttl, proxied: r.proxied, priority: r.priority ?? 10, comment: r.comment || '' }
      : { type: 'A', name: '', content: '', ttl: 1, proxied: false, priority: 10, comment: '' };
    setF(x);
    if (edit.action === 'delete') check(x);
  }, [edit, zone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!edit || !f) return null;
  const del = edit.action === 'delete';
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await api.post(`/domains/${zone}/change`, { ...body(f), confirmed: sure });
      toast.success(del ? 'Record deleted' : 'Saved in Cloudflare'); onSaved(); onClose();
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const label = 'block text-[12px] font-medium text-zinc-500 mb-1 px-1';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-xl max-h-[90vh] overflow-y-auto rounded-[28px] p-6 [&>*]:min-w-0" data-testid="dns-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">{del ? 'Delete record' : edit.action === 'add' ? 'New DNS record' : 'Change DNS record'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{zone}</DialogDescription></DialogHeader>
        {!look && !del && (
          <form className="space-y-3 mt-2" onSubmit={(e) => { e.preventDefault(); check(f); }}>
            <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
              <div><span className={label}>Type</span>
                <Select value={f.type} onValueChange={(v) => setF({ ...f, type: v })}>
                  <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="dns-type"><SelectValue /></SelectTrigger>
                  <SelectContent>{TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select></div>
              <label><span className={label}>Name (@ is {zone} itself)</span>
                <input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="www" data-testid="dns-name" /></label>
            </div>
            <div className={['MX', 'SRV'].includes(f.type) ? 'grid grid-cols-[110px_minmax(0,1fr)] gap-3' : ''}>
              {['MX', 'SRV'].includes(f.type) && <label><span className={label}>Priority</span>
                <input className={field} type="number" min={0} max={65535} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} /></label>}
              <label className="block"><span className={label}>Value</span>
                {f.type === 'TXT' ? <textarea className="w-full rounded-2xl bg-zinc-100 px-4 py-2.5 text-[13px] text-zinc-800 outline-none focus:ring-1 focus:ring-[#7380b6]" rows={3} value={f.content} placeholder={HINT.TXT}
                  onChange={(e) => setF({ ...f, content: e.target.value.replace(/[\r\n]+/g, '') })} data-testid="dns-value" />
                  : <input className={field} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} placeholder={HINT[f.type]} required data-testid="dns-value" />}</label>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><span className={label}>TTL (how long others remember it)</span>
                <Select value={String(f.proxied && PROXY.includes(f.type) ? 1 : f.ttl)} onValueChange={(v) => setF({ ...f, ttl: Number(v) })} disabled={f.proxied && PROXY.includes(f.type)}>
                  <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
                  <SelectContent>{[...TTL, ...(TTL.some(([v]) => v === f.ttl) ? [] : [[f.ttl, ttlText(f.ttl)]])].map(([v, l]) => <SelectItem key={v} value={String(v)}>{l}</SelectItem>)}</SelectContent>
                </Select></div>
              <label><span className={label}>Note (optional)</span>
                <input className={field} maxLength={100} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></label>
            </div>
            {PROXY.includes(f.type) && (
              <label className="flex items-center justify-between gap-3 rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-3 text-[13px]">
                <span><span className="block font-medium text-zinc-800">Traffic through Cloudflare</span><span className="block text-[11.5px] text-zinc-500">Hides the address of the server. Leave it off for mail and for websites in the VDC.</span></span>
                <Switch checked={f.proxied} onCheckedChange={(v) => setF({ ...f, proxied: v })} /></label>
            )}
            {err && <p className="text-[12.5px] text-red-600" role="alert">{err}</p>}
            <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
              <button type="submit" className={primary} disabled={busy} data-testid="dns-check">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}Look at the change</button></div>
          </form>
        )}
        {(look || del) && (
          <div className="space-y-3 mt-2">
            {look ? <><Compare before={look.before} after={look.after} /><Warnings list={look.warnings} /></> : busy && <div className="h-28 rounded-2xl clara-skel" />}
            {look?.warnings?.length > 0 && <label className="flex items-center gap-2 text-[13px] text-zinc-800 cursor-pointer px-1">
              <input type="checkbox" className="accent-[#7380b6]" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid="dns-sure" />I have read this and want to go on</label>}
            {err && <p className="text-[12.5px] text-red-600" role="alert">{err}</p>}
            <div className="flex justify-end gap-2">
              {!del && <button type="button" className={softBtn} onClick={() => { setLook(null); setErr(''); }}>Back</button>}
              {del && <button type="button" className={softBtn} onClick={onClose}>Cancel</button>}
              <button type="button" className={del ? `${primary} !bg-red-600 hover:!bg-red-700` : primary} disabled={busy || !look || (look.warnings.length > 0 && !sure)} onClick={save} data-testid="dns-save">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : del ? <Trash2 className="w-4 h-4" /> : <Check className="w-4 h-4" />}{del ? 'Delete' : 'Save in Cloudflare'}</button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const DID = { added: 'added', changed: 'changed', deleted: 'deleted' };
function HistoryDialog({ zone, canChange, onClose, onDone }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const confirm = useConfirm();
  const load = useCallback(() => api.get(`/domains/${zone}/history`).then(({ data }) => setRows(data.history)).catch((e) => { setRows([]); setErr(errText(e)); }), [zone]);
  useEffect(() => { load(); }, [load]);
  const undo = async (h, confirmed = false) => {
    const r = h.after || h.before;
    if (!confirmed && !(await confirm({ title: `Put ${r.type} ${r.name} back?`, description: h.before ? `It becomes: ${value(h.before)}` : 'The record that was added is deleted again.', confirmLabel: 'Put back' }))) return;
    try { await api.post(`/domains/${zone}/undo`, { id: h.id, confirmed }); toast.success('Put back'); load(); onDone(); }
    catch (e) {
      if (e?.response?.status === 428 && !confirmed) { if (await confirm({ title: 'Are you sure?', description: errText(e), confirmLabel: 'Put back', destructive: true })) undo(h, true); } else toast.error(errText(e));
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-2xl max-h-[85vh] overflow-y-auto rounded-[28px] p-6 [&>*]:min-w-0" data-testid="dns-history">
        <DialogHeader><DialogTitle className="font-display text-xl">History of {zone}</DialogTitle>
          <DialogDescription className="text-zinc-500">Changes made here or by the link with the VDC. Changes made in Cloudflare itself are not in this list.</DialogDescription></DialogHeader>
        {err && <p className="text-[13px] text-red-600">{err}</p>}
        {!rows ? <div className="h-28 rounded-2xl clara-skel" /> : rows.length === 0 ? !err && <p className="text-[13px] text-zinc-500 py-3">Nothing changed yet.</p> : (
          <ul className="divide-y divide-zinc-100">
            {rows.map((h) => {
              const r = h.after || h.before;
              return (
                <li key={h.id} className="py-3 flex gap-3 items-start text-[13px]">
                  <div className="flex-1 min-w-0">
                    <p className="text-zinc-900"><b className="font-medium">{r.type} {r.name}</b> {h.note === 'put back' ? 'put back' : DID[h.action]}</p>
                    <p className="text-[12px] break-all">{h.before && <span className="text-red-700">{value(h.before)}</span>}{h.before && h.after && ' → '}{h.after && <span className="text-emerald-700">{value(h.after)}</span>}</p>
                    <p className="text-[11.5px] text-zinc-500">{h.by} · {ago(h.at)}{h.note && h.note !== 'put back' ? ` · ${h.note}` : ''}{h.undone_at ? ` · put back by ${h.undone_by}` : ''}</p>
                  </div>
                  {canChange && !h.undone_at && <button type="button" className={`${softBtn} !h-8 !px-3 !text-[12px] shrink-0`} onClick={() => undo(h)}><RotateCcw className="w-3.5 h-3.5" />Put back</button>}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Records({ zone, canChange, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const [hist, setHist] = useState(false);
  const load = useCallback(() => api.get(`/domains/${zone}/records`).then(({ data }) => { setD(data); setErr(''); }).catch((e) => setErr(errText(e))), [zone]);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="text-[13px] text-red-600 py-2">{err}</p>;
  if (!d) return <div className="h-28 rounded-2xl clara-skel" />;
  const words = q.trim().toLowerCase();
  const rows = d.records.filter((r) => !words || `${r.type} ${r.name} ${r.content}`.toLowerCase().includes(words))
    .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.name.localeCompare(b.name));
  const done = () => { load(); onChanged(); };
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3" data-testid={`dns-records-${zone}`}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <label className="flex items-center gap-2 h-9 px-3 rounded-full bg-white flex-1 min-w-[160px]"><Search className="w-4 h-4 text-zinc-400" />
          <input className="bg-transparent outline-none text-[13px] w-full" placeholder={`Search ${d.records.length} records`} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <button type="button" className={`${softBtn} !h-9`} onClick={load} title="Read again from Cloudflare" aria-label="Refresh"><RefreshCw className="w-4 h-4" /></button>
        <button type="button" className={`${softBtn} !h-9`} onClick={() => setHist(true)} data-testid="dns-history-open"><History className="w-4 h-4" />History</button>
        {canChange && <button type="button" className={`${primary} !h-9`} onClick={() => setEdit({ action: 'add' })} data-testid="dns-add"><Plus className="w-4 h-4" />Record</button>}
      </div>
      {rows.length === 0 ? <p className="text-[13px] text-zinc-500 py-3 px-1">{words ? 'No records found.' : 'No records yet.'}</p> : (
        <ul className="divide-y divide-zinc-200/70">
          {rows.map((r) => (
            <li key={r.id} className="py-2 px-1 grid grid-cols-[52px_minmax(0,1fr)_auto] md:grid-cols-[52px_minmax(0,1fr)_minmax(0,1.6fr)_auto] gap-x-3 items-center text-[13px]" data-testid="dns-row">
              <span className="text-[12px] font-semibold text-[#4f5c95]">{r.type}</span>
              <span className="min-w-0 truncate text-zinc-900" title={r.name}>{short(r.name, zone)}</span>
              <span className="col-start-2 row-start-2 md:col-start-3 md:row-start-1 min-w-0">
                <span className="block truncate text-zinc-600" title={value(r)}>{value(r)}</span>
                <span className="flex flex-wrap gap-1 empty:hidden">{r.site && <Pill tone="blue">Website in VDC</Pill>}{r.mail && <Pill tone="violet">E-mail</Pill>}{r.proxied && <Pill tone="amber">Through Cloudflare</Pill>}</span>
              </span>
              <span className="col-start-3 row-start-1 row-span-2 md:col-start-4 md:row-span-1 flex gap-1">
                {canChange && r.editable && <>
                  <button type="button" className="w-9 h-9 rounded-full hover:bg-white text-zinc-500 inline-flex items-center justify-center" aria-label={`Change ${r.type} ${r.name}`} title="Change" onClick={() => setEdit({ action: 'change', record: r })} data-testid="dns-edit"><Pencil className="w-4 h-4" /></button>
                  <button type="button" className="w-9 h-9 rounded-full hover:bg-white text-zinc-500 hover:text-red-600 inline-flex items-center justify-center" aria-label={`Delete ${r.type} ${r.name}`} title="Delete" onClick={() => setEdit({ action: 'delete', record: r })} data-testid="dns-delete"><Trash2 className="w-4 h-4" /></button>
                </>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {d.name_servers.length > 0 && <p className="text-[11.5px] text-zinc-500 mt-2 px-1">Nameservers: {d.name_servers.join(', ')}</p>}
      <RecordDialog zone={zone} edit={edit} onClose={() => setEdit(null)} onSaved={done} />
      {hist && <HistoryDialog zone={zone} canChange={canChange} onClose={() => setHist(false)} onDone={done} />}
    </div>
  );
}

/* One website in VDC and its DNS. On: VDC makes the record and keeps it right. */
function Site({ s, customerId, canChange, onDone }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [text, tone] = SITE[s.state] || SITE.unknown;
  const main = s.records[0];
  const can = s.follow || (s.live && ['ok', 'missing', 'wrong'].includes(s.state));
  const toggle = async (on) => {
    const will = s.records.filter((r) => r.state === 'wrong' || (r.state === 'missing' && r.role === 'primary'));
    if (!(await confirm(on ? {
      title: `Link the DNS of ${s.domain} to the VDC?`, confirmLabel: 'Link', destructive: will.some((r) => r.state === 'wrong'),
      description: `${will.length ? `This changes in Cloudflare now:\n${will.map((r) => `${r.name}: ${r.now || 'nothing'} → ${r.want}`).join('\n')}` : 'The records are right already, so nothing changes now.'}\n\nAfter this the VDC keeps them right, also when the website moves to another server.`,
    } : { title: `Stop the link for ${s.domain}?`, description: 'The records stay as they are. The VDC no longer puts them right.', confirmLabel: 'Stop the link' }))) return;
    setBusy(true);
    try {
      const { data } = await api.put(`/customers/${customerId}/sites/${s.tenant_id}/dns`, { on, seen: Object.fromEntries(s.records.map((r) => [r.name, r.now])) });
      toast.success(on ? (data.done?.length ? 'Linked, and the DNS is right now' : 'Linked') : 'Link stopped');
      if (data.problem) toast.warning(data.problem);
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); onDone(); }
  };
  return (
    <li className="py-3 flex items-center gap-3 flex-wrap" data-testid="dns-site">
      <div className="flex-1 min-w-[200px]">
        <p className="text-[13.5px] text-zinc-900 flex items-center gap-2 flex-wrap"><a href={`https://${s.domain}`} target="_blank" rel="noopener noreferrer" className="font-medium hover:text-[#5f6ca3]">{s.domain}</a>
          <Pill tone={tone}>{text}</Pill>{s.on_standby && <Pill tone="amber">On the standby server</Pill>}</p>
        <p className="text-[12px] text-zinc-500 break-words">
          {!s.live ? 'Not deployed yet, or an update is running now. The VDC links a new website by itself after its first deploy.' : s.state === 'wrong' ? `Now ${main.now}, should be ${main.want}.` : s.state === 'conflict' ? `Now ${main.now}. Change that in the records below first.`
            : s.follow ? 'The VDC keeps this right by itself.' : 'Not linked: nobody puts this right when it changes.'}
          {s.problem && s.state === 'ok' ? ` ${s.problem}.` : ''}</p>
      </div>
      <label className="flex items-center gap-2 text-[12.5px] text-zinc-600">{busy && <Loader2 className="w-4 h-4 animate-spin" />}Linked to the VDC
        <Switch checked={s.follow} disabled={busy || !canChange || !can} onCheckedChange={toggle} data-testid="dns-follow" aria-label={`Link the DNS of ${s.domain} to the VDC`} /></label>
    </li>
  );
}

function GiveDomain({ customer, onClose, onDone }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const confirm = useConfirm();
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => api.get('/domains', { params: { q } }).then(({ data }) => on && setRows(data.domains)).catch((e) => { toast.error(errText(e)); if (on) setRows([]); }), q ? 200 : 0);
    return () => { on = false; clearTimeout(t); };
  }, [q]);
  const pick = async (d) => {
    if (d.customer_id && !(await confirm({ title: `Move ${d.name} to ${customer.name}?`, description: `It belongs to ${d.customer_name || 'another customer'} now. Nothing changes in Cloudflare.`, confirmLabel: 'Move' }))) return;
    try { await api.post(`/customers/${customer.id}/domains`, { name: d.name }); toast.success(`${d.name} is with ${customer.name} now`); onDone(); onClose(); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-lg max-h-[85vh] rounded-[28px] p-6 flex flex-col overflow-hidden" data-testid="domain-picker">
        <DialogHeader><DialogTitle className="font-display text-xl">Domain of {customer.name}</DialogTitle>
          <DialogDescription className="text-zinc-500">All domains in Koodh's Cloudflare. Choosing one only shows it with this customer.</DialogDescription></DialogHeader>
        <label className="mt-2 flex items-center gap-2 h-10 px-3 rounded-2xl bg-zinc-100 shrink-0"><Search className="w-4 h-4 text-zinc-400" />
          <input autoFocus className="flex-1 bg-transparent outline-none text-[13.5px]" placeholder="Search a domain" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <ul className="flex-1 min-h-[140px] overflow-y-auto rounded-2xl bg-zinc-50 vdc-soft-panel p-1">
          {rows === null ? <li className="h-20 rounded-xl clara-skel" /> : rows.length === 0 ? <li className="p-3 text-[12.5px] text-zinc-500">Nothing found.</li> : rows.map((d) => (
            <li key={d.name}><button type="button" disabled={d.customer_id === customer.id} onClick={() => pick(d)} className="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-white disabled:opacity-60 text-[13px]">
              <span className="flex-1 min-w-0 truncate text-zinc-900">{d.name}</span><span className="text-[11.5px] text-zinc-500 truncate">{d.customer_id === customer.id ? 'already here' : d.customer_name || ''}</span></button></li>))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

export default function CustomerDomains({ customer }) {
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const [give, setGive] = useState(false);
  const confirm = useConfirm();
  const sitesKey = (customer.platforms || []).filter((p) => p.platform === 'vdc').map((p) => p.tenant_id).join();
  const load = useCallback(() => api.get(`/customers/${customer.id}/domains`).then(({ data }) => setD(data)).catch((e) => setD({ domains: [], sites: [], error: errText(e) })), [customer.id]);
  useEffect(() => { load(); }, [load, sitesKey]);
  useEffect(() => { setOpen(null); }, [customer.id]);
  if (!d) return <div className={`${card} h-32 clara-skel`} />;
  const drop = async (x) => {
    if (!(await confirm({ title: `Take ${x.name} away from ${customer.name}?`, description: 'Only the link in Noxdock goes. Nothing changes in Cloudflare.', confirmLabel: 'Take away' }))) return;
    try { await api.delete(`/customers/${customer.id}/domains/${x.name}`); load(); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div className={card} data-testid="customer-domains">
      <div className="flex items-center gap-2 mb-2"><p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-900 flex-1">Domains and DNS<BrandMark brand="cloudflare" className="h-4 w-auto" /></p>
        {d.can_change && <button type="button" className={softBtn} onClick={() => setGive(true)} data-testid="domain-give"><Plus className="w-4 h-4" />Domain</button>}</div>
      {d.error && <p className="text-[12.5px] text-amber-700 mb-2">{d.error}</p>}
      {!d.can_change && d.why_not && (d.domains.length > 0 || d.sites.length > 0) && <p className="text-[12px] text-zinc-500 mb-1">{d.why_not}.</p>}
      {d.sites.length > 0 && <><p className="text-[12px] font-medium text-zinc-500 mt-1">Websites in the VDC</p>
        <ul className="divide-y divide-zinc-100 mb-3">{d.sites.map((s) => <Site key={s.app_id} s={s} customerId={customer.id} canChange={d.can_change} onDone={load} />)}</ul></>}
      {d.domains.length > 0 ? <><p className="text-[12px] font-medium text-zinc-500">Domains</p>
        <ul className="divide-y divide-zinc-100">
          {d.domains.map((x) => (
            <li key={x.name} className="py-2" data-testid="domain-row">
              <div className="flex items-center gap-2 group">
                <button type="button" className="flex-1 min-w-0 flex items-center gap-2 min-h-[40px] text-left text-[13.5px] font-medium text-zinc-900" aria-expanded={open === x.name} onClick={() => setOpen(open === x.name ? null : x.name)}>
                  {open === x.name ? <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />}<Globe className="w-4 h-4 text-zinc-400 shrink-0" /><span className="truncate">{x.name}</span></button>
                <Expiry d={x} />
                {x.status && x.status !== 'active' && <Pill tone="amber">{x.status === 'gone' ? 'Not in Cloudflare any more' : `Cloudflare: ${x.status}`}</Pill>}
                {d.can_change && <button type="button" className="w-8 h-8 rounded-full inline-flex items-center justify-center text-zinc-400 hover:text-red-600" aria-label={`Take ${x.name} away from this customer`} title="Take away from this customer" onClick={() => drop(x)}><X className="w-3.5 h-3.5" /></button>}
              </div>
              {open === x.name && <Records zone={x.name} canChange={d.can_change} onChanged={load} />}
            </li>
          ))}
        </ul></> : !d.error && <p className="text-[13px] text-zinc-500 py-2">No domains with this customer yet.{d.can_change ? ' Use "Domain" to choose one from Cloudflare.' : ''}</p>}
      {give && <GiveDomain customer={customer} onClose={() => setGive(false)} onDone={load} />}
    </div>
  );
}
