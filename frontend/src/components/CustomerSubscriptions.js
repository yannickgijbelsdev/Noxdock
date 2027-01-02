import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { card, softBtn, primary, field, Pill, PlatformPill } from './bits';
import { Switch } from './ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import ProductSearch from './ProductSearch';
import EnvironmentPicker from './EnvironmentPicker';
import { Plus, X, Send, AlertTriangle, Loader2, Check, Globe } from '../lib/icons';

/* Subscriptions of a customer: what they pay for every month, quarter or year, the invoices that come out of it, and their domain names. */
const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
const PERIODS = [['monthly', 'Month'], ['quarterly', 'Quarter'], ['yearly', 'Year']];
const PER = { monthly: '/ month', quarterly: '/ quarter', yearly: '/ year' };
const WORD = { monthly: 'month', quarterly: 'quarter', yearly: 'year' };
const nlDay = (v) => (v ? new Date(`${v.slice(0, 10)}T12:00:00`).toLocaleDateString('nl-BE') : '');
const short = (n) => String(n || '').replace(/^\[[^\]]*\]\s*/, '');
const STATE = { waiting: ['Waiting for your OK', 'amber'], running: ['Being sent', 'blue'], failed: ['Not sent', 'red'], check: ['Check in Odoo', 'red'], sent: ['Sent', 'green'], skipped: ['Skipped', 'zinc'] };
const lineKey = (x) => `${x.product_id}|${x.platform}|${x.tenant_id}`;

/* ── invoices that wait ─────────────────────────────────────────────────── */
export function SubInvoices({ rows, mayChange, onDone, showCustomer = false }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState('');
  const act = async (i, action) => {
    const ask = {
      send: { title: `Send this invoice to ${i.customer_name}?`, description: `${eur(i.total)} without VAT. Noxdock makes it in Odoo, posts it and Odoo mails it to the customer. A posted invoice can only be undone with a credit note.`, confirmLabel: 'Send' },
      again: { title: 'Mail it again?', description: 'Only when Odoo shows that the customer did not get it.', confirmLabel: 'Mail again' },
      skip: { title: 'Skip this invoice?', description: `${i.customer_name} isn't charged for this (${eur(i.total)}). The next one comes as planned.`, confirmLabel: 'Skip', destructive: true },
    }[action];
    if (ask && !(await confirm(ask))) return;
    setBusy(i.id);
    try { await api.post(`/subscription-invoices/${i.id}`, { action }); toast.success({ send: `Sent to ${i.customer_name}`, again: `Sent to ${i.customer_name}`, skip: 'Skipped', sent: 'Marked as sent' }[action], { id: `sub-${i.id}` }); }
    catch (e) { toast.error(errText(e), { id: `sub-${i.id}`, duration: 12000 }); } finally { setBusy(''); onDone?.(); }
  };
  return (
    <ul className="divide-y divide-zinc-100" data-testid="sub-invoices">
      {rows.map((i) => {
        const st = STATE[i.status] || STATE.waiting;
        return (
          <li key={i.id} className="py-3" data-testid={`sub-invoice-${i.status}`}>
            <div className="flex items-center gap-x-3 gap-y-2 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <p className="text-[13.5px] font-medium text-zinc-900">{showCustomer ? <Link to={`/customers/${i.customer_id}?tab=subscriptions`} className="hover:text-[#5f6ca3]">{i.customer_name}</Link> : i.kind === 'domains' ? 'Domain names' : i.name}
                  <span className="ml-2 font-normal text-[12.5px] text-zinc-500">{i.number || `${nlDay(i.from)} – ${nlDay(i.to)}`}</span></p>
                <p className="text-[12px] text-zinc-500">{i.lines.map((x) => x.domain || `${x.qty > 1 ? `${x.qty} × ` : ''}${x.tenant_name || short(x.product_name)}`).join(', ')}</p>
              </div>
              <span className="text-[13.5px] tabular-nums text-zinc-900">{eur(i.total)}</span>
              <Pill tone={st[1]}>{st[0]}</Pill>
              {mayChange && ['waiting', 'failed'].includes(i.status) && <>
                {!i.odoo_id && <button type="button" className={softBtn} disabled={!!busy} onClick={() => act(i, 'skip')}>Skip</button>}
                <button type="button" className={primary} disabled={!!busy} onClick={() => act(i, 'send')} data-testid="sub-send">{busy === i.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{i.status === 'failed' ? 'Try again' : 'Send'}</button>
              </>}
              {mayChange && i.status === 'check' && <>
                <button type="button" className={softBtn} disabled={!!busy} onClick={() => act(i, 'sent')}><Check className="w-4 h-4" />The customer got it</button>
                <button type="button" className={softBtn} disabled={!!busy} onClick={() => act(i, 'again')}>Mail again</button>
              </>}
            </div>
            {i.note && !['sent', 'skipped'].includes(i.status) && <p className="mt-1.5 text-[12px] text-red-600 flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{i.note}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/* ── make or change one ─────────────────────────────────────────────────── */
function SubDialog({ customer, sub, open, onClose, onDone }) {
  const [f, setF] = useState(null);
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(null);        // 'new' or the place of the line whose product is being chosen
  const [envOpen, setEnvOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    let on = true;
    setF(null); setErr(''); setPicking(null);
    api.get(`/customers/${customer.id}/subscriptions/suggest`).then(({ data }) => {
      if (!on) return;
      setInfo(data);
      if (sub) {
        setF({ name: sub.name, period: sub.period, next_date: sub.next_date, domains: sub.domains, domain_days: sub.domain_days, auto_send: sub.auto_send,
          lines: [...sub.lines.map((x) => ({ ...x, on: true })), ...data.lines.map((x) => ({ ...x, on: false }))] });
        return;
      }
      const count = {};
      data.lines.forEach((x) => { if (x.period) count[x.period] = (count[x.period] || 0) + 1; });
      const period = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] || 'monthly';
      const lines = data.lines.map((x) => ({ ...x, on: x.period ? x.period === period : !!x.product_id }));
      const dates = lines.filter((x) => x.on && x.next_invoice >= data.today).map((x) => x.next_invoice).sort();
      setF({ name: '', period, next_date: dates[0] || data.today, domains: true, domain_days: 60, auto_send: false, lines });
    }).catch((e) => on && setErr(errText(e)));
    return () => { on = false; };
  }, [open, sub, customer.id]);

  const line = (n, upd) => setF((x) => ({ ...x, lines: x.lines.map((l, i) => (i === n ? { ...l, ...upd } : l)) }));
  const chosen = (f?.lines || []).filter((x) => x.on);
  const total = chosen.reduce((n, x) => n + (Number(x.price) || 0) * (Number(x.qty) || 0), 0);
  const ready = chosen.length > 0 && chosen.every((x) => x.product_id && x.price !== '' && x.price != null && Number(x.qty) > 0) && total > 0;
  const period = (p) => setF((x) => ({ ...x, period: p, lines: x.lines.map((l) => (l.why === 'service' && l.period ? { ...l, on: l.period === p } : l)) }));
  const product = (p) => {
    if (picking === 'new') setF((x) => ({ ...x, lines: [...x.lines, { product_id: p.odoo_id, product_name: p.name, price: p.price, qty: 1, platform: '', tenant_id: '', tenant_name: '', on: true }] }));
    else line(picking, { product_id: p.odoo_id, product_name: p.name, price: p.price, on: true });
    setPicking(null);
  };
  const environment = async (env) => {
    try {
      if (!(customer.platforms || []).some((p) => p.platform === env.platform && p.tenant_id === env.tenant_id)) await api.post(`/customers/${customer.id}/platforms`, env);
      const same = f.lines.find((x) => x.platform === env.platform && x.product_id);
      setF((x) => ({ ...x, lines: [...x.lines, { ...env, product_id: same?.product_id || null, product_name: same?.product_name || null, price: same?.price ?? '', qty: 1, on: true, why: 'environment' }] }));
      setEnvOpen(false);
    } catch (e) { toast.error(errText(e)); }
  };
  const save = async () => {
    setBusy(true);
    const body = { name: f.name, period: f.period, next_date: f.next_date, domains: f.domains, domain_days: f.domain_days, auto_send: f.auto_send,
      lines: chosen.map((x) => ({ id: x.id || null, product_id: x.product_id, qty: Number(x.qty), price: Number(x.price), platform: x.platform || '', tenant_id: x.tenant_id || '', tenant_name: x.tenant_name || '', service_id: x.service_id || null })) };
    try {
      if (sub) await api.put(`/subscriptions/${sub.id}`, body); else await api.post(`/customers/${customer.id}/subscriptions`, body);
      toast.success(sub ? 'Subscription changed' : 'Subscription started'); onDone(); onClose();
    } catch (e) { toast.error(errText(e), { duration: 10000 }); } finally { setBusy(false); }
  };
  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-2xl rounded-[28px] p-6 max-h-[90vh] overflow-y-auto" data-testid="sub-dialog">
          <DialogHeader><DialogTitle className="font-display text-xl">{sub ? 'Change subscription' : `Subscription for ${customer.name}`}</DialogTitle>
            <DialogDescription className="text-zinc-500">Noxdock already put what this customer uses on it. Switch off what shouldn't be charged.</DialogDescription></DialogHeader>
          {err ? <p className="text-[13px] text-red-600 py-4">{err}</p> : !f ? <div className="h-64 rounded-2xl clara-skel" /> : picking !== null ? (
            <div className="space-y-3">
              <div className="flex items-center"><p className="text-[13px] font-medium text-zinc-800 flex-1">{picking === 'new' ? 'Choose a product' : `What does ${f.lines[picking].tenant_name || 'this line'} pay for?`}</p>
                <button type="button" className={softBtn} onClick={() => setPicking(null)}>Back</button></div>
              <ProductSearch onPick={product} autoFocus height="max-h-[46vh]" testid="sub-product" />
            </div>
          ) : (
            <div className="space-y-4 min-w-0">
              <div className="grid sm:grid-cols-[1.3fr_1fr] gap-3">
                <div><p className="text-[12px] text-zinc-500 mb-1">Invoice every</p>
                  <div className="grid grid-cols-3 gap-1 rounded-2xl bg-zinc-100 p-1 text-[12.5px]">
                    {PERIODS.map(([k, l]) => <button key={k} type="button" onClick={() => period(k)} aria-pressed={f.period === k} className={`h-8 rounded-xl ${f.period === k ? 'bg-[#7380b6] text-white' : 'text-zinc-600'}`} data-testid={`sub-period-${k}`}>{l}</button>)}
                  </div></div>
                <label className="text-[12px] text-zinc-500">{sub ? 'Next invoice' : 'First invoice'}
                  <input type="date" min={sub ? undefined : info.today} value={f.next_date} onChange={(e) => setF({ ...f, next_date: e.target.value })} className={`${field} mt-1`} data-testid="sub-date" /></label>
              </div>
              <div>
                <p className="text-[12px] text-zinc-500 mb-1">On the invoice <span className="text-zinc-400">(prices per {WORD[f.period]}, without VAT)</span></p>
                {f.lines.length === 0 && <p className="text-[12.5px] text-zinc-400 py-2">Nothing linked to this customer yet. Add an environment or a product.</p>}
                <ul className="space-y-1.5" data-testid="sub-lines">
                  {f.lines.map((x, n) => (
                    <li key={`${n}-${lineKey(x)}`} className={`rounded-2xl bg-zinc-50 vdc-soft-panel px-3 py-2.5 flex items-center gap-x-3 gap-y-2 flex-wrap ${x.on ? '' : 'opacity-60'}`}>
                      <Switch checked={x.on} onCheckedChange={(v) => (v && !x.product_id ? setPicking(n) : line(n, { on: v }))} aria-label={`Charge ${x.tenant_name || x.product_name || 'this line'}`} />
                      <div className="flex-1 min-w-[170px]">
                        {x.tenant_name && <p className="flex items-center gap-1.5 min-w-0"><span className="text-[13px] font-medium text-zinc-900 truncate">{x.tenant_name}</span><PlatformPill platform={x.platform} /></p>}
                        <button type="button" onClick={() => setPicking(n)} className={`block max-w-full truncate text-left hover:underline ${x.tenant_name ? 'text-[12px]' : 'text-[13px] font-medium'} ${x.product_id ? (x.tenant_name ? 'text-zinc-500' : 'text-zinc-900') : 'text-[#5f6ca3] font-medium'}`}>{x.product_id ? short(x.product_name) : 'Choose a product'}</button>
                        {x.why === 'service' && x.period !== f.period && <p className="text-[11.5px] text-amber-700">Is now {eur(x.price)} {PER[x.period]}{x.on ? '. Check the price' : ''}</p>}
                      </div>
                      <input type="number" min="1" step="1" value={x.qty} onChange={(e) => line(n, { qty: e.target.value })} className={`${field} !w-[62px] !px-2.5 text-center`} aria-label="Number" />
                      <input type="number" step="0.01" value={x.price ?? ''} onChange={(e) => line(n, { price: e.target.value })} className={`${field} !w-[104px] text-right`} aria-label="Price" placeholder="0,00" />
                      {!x.why && <button type="button" onClick={() => setF({ ...f, lines: f.lines.filter((_, i) => i !== n) })} className="text-zinc-400 hover:text-red-600" aria-label="Take off"><X className="w-4 h-4" /></button>}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 mt-2 flex-wrap">
                  <button type="button" className={softBtn} onClick={() => setEnvOpen(true)} data-testid="sub-add-env"><Plus className="w-4 h-4" />Clara, Frames or Campaigns</button>
                  <button type="button" className={softBtn} onClick={() => setPicking('new')} data-testid="sub-add-product"><Plus className="w-4 h-4" />Product</button>
                </div>
                {info.odoo.length > 0 && <p className="mt-2 text-[12px] text-amber-700 flex gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />Odoo already invoices {info.odoo.map((x) => `${short(x.product_name)} (${x.order})`).join(', ')} itself, so that isn't offered here.</p>}
              </div>
              <div className="rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100">
                <label className="flex items-center gap-3 px-3.5 py-3 cursor-pointer">
                  <span className="flex-1"><span className="block text-[13px] font-medium text-zinc-900">Add domain names that nearly expire</span>
                    <span className="block text-[12px] text-zinc-500">They come on the invoice up to {f.domain_days} days before they expire.</span></span>
                  <Switch checked={f.domains} onCheckedChange={(v) => setF({ ...f, domains: v })} data-testid="sub-domains" /></label>
                <label className="flex items-center gap-3 px-3.5 py-3 cursor-pointer">
                  <span className="flex-1"><span className="block text-[13px] font-medium text-zinc-900">Send without my OK</span>
                    <span className="block text-[12px] text-zinc-500">{f.auto_send ? `Every invoice goes to ${info.email || 'the customer'} by itself on the day, from 8:00. Nobody checks it first.` : 'Each invoice waits for an admin. Switch this on and it goes out by itself.'}</span></span>
                  <Switch checked={f.auto_send} onCheckedChange={(v) => setF({ ...f, auto_send: v })} data-testid="sub-auto" /></label>
              </div>
              {!info.in_odoo && <p className="text-[12.5px] text-red-600">This customer isn't in Odoo yet, so nothing can be invoiced.</p>}
              <div className="flex items-center gap-3 flex-wrap">
                <p className="flex-1 min-w-[160px] text-[13px] text-zinc-500"><span className="text-[19px] font-bold tabular-nums text-zinc-900">{eur(total)}</span> {PER[f.period]}</p>
                <button type="button" className={softBtn} onClick={onClose}>Cancel</button>
                <button type="button" className={primary} disabled={!ready || busy || !info.in_odoo} onClick={save} data-testid="sub-save">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{sub ? 'Save' : 'Start subscription'}</button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <EnvironmentPicker open={envOpen} platform="clara" linked={(f?.lines || []).filter((x) => x.tenant_id)} onClose={() => setEnvOpen(false)} onPick={environment} title="What does this customer use?" />
    </>
  );
}

/* ── domain names ───────────────────────────────────────────────────────── */
const SOURCE = { cloudflare: 'from Cloudflare', registry: 'from the registry', manual: 'filled in by hand', estimated: 'estimated from the day it was registered' };

function DomainRow({ d, customerId, mayChange, onSaved }) {
  const [edit, setEdit] = useState(null);
  const [pick, setPick] = useState(false);
  const save = async (body) => {
    try { const { data } = await api.put(`/customers/${customerId}/domains/${encodeURIComponent(d.name)}/renewal`, body); onSaved(data.domains); setEdit(null); setPick(false); } catch (e) { toast.error(errText(e)); }
  };
  const soon = d.days !== null && d.days <= 60;
  const fixed = ['cloudflare', 'registry'].includes(d.source);
  return (
    <li className="py-2.5" data-testid={`domain-${d.name}`}>
      <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
        <div className="flex-1 min-w-[190px]"><p className="text-[13.5px] font-medium text-zinc-900">{d.name}</p>
          <p className="text-[12px] text-zinc-500">{d.expires ? `Expires ${nlDay(d.expires)}, ${SOURCE[d.source]}` : 'Nobody knows yet when it expires'}</p></div>
        {d.expires && soon && (d.invoiced ? <Pill tone="green">On an invoice</Pill> : <Pill tone={d.days < 15 ? 'red' : 'amber'}>{d.days < 0 ? 'Expired' : `${d.days} day${d.days === 1 ? '' : 's'} left`}</Pill>)}
        {!d.expires && d.bill && <Pill tone="amber">Fill in the date</Pill>}
        {d.expires && d.bill && !d.product_id && <Pill tone="amber">No product chosen</Pill>}
        {d.unsure && mayChange ? <button type="button" className={softBtn} onClick={() => save({ bill: true })} title="Linked because their e-mail addresses are on it">It's theirs, charge it</button> : !d.bill ? <Pill>Not charged</Pill> : d.price != null && <span className="text-[13px] tabular-nums text-zinc-800">{eur(d.price)} <span className="text-zinc-400 text-[12px]">/ year</span></span>}
        {mayChange && <button type="button" className={softBtn} onClick={() => setEdit(edit ? null : { expires: d.expires || '', price: d.own_price ? d.price : '', bill: d.bill })} data-testid="domain-edit">Change</button>}
      </div>
      {edit && (
        <form className="mt-2 rounded-2xl bg-zinc-50 vdc-soft-panel p-3 space-y-3" onSubmit={(e) => { e.preventDefault(); save({ ...(fixed ? {} : { expires: edit.expires || null }), price: edit.price === '' ? null : Number(edit.price), bill: edit.bill }); }}>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-[12px] text-zinc-500">Expires on
              <input type="date" disabled={fixed} value={edit.expires} onChange={(e) => setEdit({ ...edit, expires: e.target.value })} className={`${field} mt-1 disabled:opacity-60`} /></label>
            <label className="text-[12px] text-zinc-500">Price per year, without VAT
              <input type="number" min="0" step="0.01" value={edit.price} placeholder={d.price != null ? String(d.price) : 'Price of the product'} onChange={(e) => setEdit({ ...edit, price: e.target.value })} className={`${field} mt-1`} /></label>
          </div>
          <button type="button" className="text-[12.5px] text-[#5f6ca3] hover:underline" onClick={() => setPick(!pick)}>{d.product_name ? `Product: ${short(d.product_name)}` : 'Choose the product in Odoo'}</button>
          {pick && <ProductSearch onPick={(p) => save({ product_id: p.odoo_id })} selected={d.product_id ? [d.product_id] : []} testid="domain-product" />}
          <div className="flex items-center gap-3 flex-wrap">
            <label className="flex items-center gap-2 text-[12.5px] text-zinc-700 flex-1 min-w-[200px] cursor-pointer"><Switch checked={edit.bill} onCheckedChange={(v) => setEdit({ ...edit, bill: v })} />Charge the customer when it's renewed</label>
            <button type="submit" className={primary}>Save</button></div>
        </form>
      )}
    </li>
  );
}

function Domains({ customerId, rows, mayChange, covered, onSaved }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    const n = name.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
    if (!n) return;
    setBusy(true);
    try { const { data } = await api.put(`/customers/${customerId}/domains/${encodeURIComponent(n)}/renewal`, {}); onSaved(data.domains); setName(''); } catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  return (
    <div className={card} data-testid="sub-domain-list">
      <p className="text-[14px] font-semibold text-zinc-900">Domain names</p>
      <p className="text-[12.5px] text-zinc-500">{covered ? 'They come on the subscription by themselves when they nearly expire.' : 'They only get charged once this customer has a subscription that adds domain names.'}</p>
      {rows.length === 0 ? <p className="text-[13px] text-zinc-400 py-3">No domain names yet.</p> : <ul className="divide-y divide-zinc-100 mt-1">{rows.map((d) => <DomainRow key={d.name} d={d} customerId={customerId} mayChange={mayChange} onSaved={onSaved} />)}</ul>}
      {mayChange && (
        <form onSubmit={add} className="flex gap-2 mt-2"><div className="relative flex-1"><Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a domain name, like koodh.com" className={`${field} pl-10`} data-testid="domain-add" /></div>
          <button type="submit" className={softBtn} disabled={busy || !name.trim()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}Add</button></form>
      )}
    </div>
  );
}

/* ── the tab ────────────────────────────────────────────────────────────── */
function SubCard({ s, mayChange, onEdit, onDone }) {
  const confirm = useConfirm();
  const put = async (path, body, ok) => { try { await api.put(`/subscriptions/${s.id}/${path}`, body); toast.success(ok); onDone(); } catch (e) { toast.error(errText(e)); } };
  const auto = async (v) => {
    if (v && !(await confirm({ title: `Send the invoices of “${s.name}” without your OK?`, confirmLabel: 'Switch on',
      description: `From now on every invoice of this subscription goes to ${s.customer_name} by itself, now ${eur(s.upcoming?.total)} on ${nlDay(s.upcoming?.date)}. Domain names that nearly expire are on it too. What already waits still asks for your OK.` }))) return;
    put('auto', { auto_send: v }, v ? 'Invoices go out by themselves' : 'Every invoice waits for your OK');
  };
  const stop = async () => { if (await confirm({ title: `Stop “${s.name}”?`, description: 'No more invoices come from it. The services themselves keep running; stop those under Overview.', confirmLabel: 'Stop', destructive: true })) put('state', { status: 'stopped' }, 'Stopped'); };
  const total = s.lines.reduce((n, x) => n + x.price * x.qty, 0);
  if (s.status === 'stopped') return <div className="px-2 text-[12.5px] text-zinc-400">{s.name} · {eur(total)} {PER[s.period]} · stopped {ago(s.updated_at)}</div>;
  return (
    <div className={card} data-testid="sub-card">
      <div className="flex items-start gap-3 flex-wrap">
        <div className="flex-1 min-w-[200px]">
          <p className="text-[15px] font-semibold text-zinc-900 flex items-center gap-2">{s.name}{s.status === 'paused' && <Pill tone="amber">Paused</Pill>}</p>
          <p className="text-[12.5px] text-zinc-500">{s.status === 'paused' ? 'No invoices while it is paused.' : <>Next invoice on {nlDay(s.upcoming.date)}: <span className="text-zinc-800 tabular-nums">{eur(s.upcoming.total)}</span>{s.upcoming.lines.length > s.lines.length ? ', domain names included' : ''}</>}</p>
        </div>
        <p className="text-[19px] font-bold tabular-nums text-zinc-900">{eur(total)} <span className="text-[12.5px] font-normal text-zinc-400">{PER[s.period]}</span></p>
      </div>
      <ul className="mt-2 divide-y divide-zinc-100">
        {(s.status === 'paused' ? s.lines : s.upcoming.lines).map((x, n) => (
          <li key={n} className="py-2 flex items-center gap-2 text-[13px]">
            {x.domain ? <Globe className="w-4 h-4 text-zinc-400 shrink-0" /> : null}
            <span className="min-w-0 truncate text-zinc-800">{x.domain || x.tenant_name || short(x.product_name)}</span>
            {x.domain ? <Pill tone="amber">expires {nlDay(x.expires)}</Pill> : <PlatformPill platform={x.platform} />}
            {x.tenant_name && !x.domain && <span className="hidden md:inline text-[12px] text-zinc-400 truncate">{short(x.product_name)}</span>}
            <span className="ml-auto tabular-nums shrink-0">{x.qty > 1 ? <span className="text-zinc-400">{x.qty} × </span> : ''}{eur(x.price)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 pt-3 border-t border-zinc-100 flex items-center gap-2 flex-wrap">
        <label className={`flex items-center gap-2.5 flex-1 min-w-[230px] ${mayChange ? 'cursor-pointer' : ''}`}>
          <Switch checked={s.auto_send} disabled={!mayChange} onCheckedChange={auto} data-testid="sub-card-auto" />
          <span className="text-[12.5px] text-zinc-700">{s.auto_send ? 'Invoices go out by themselves' : 'Every invoice waits for your OK'}</span></label>
        {mayChange && <>
          <button type="button" className={softBtn} onClick={onEdit} data-testid="sub-edit">Change</button>
          <button type="button" className={softBtn} onClick={() => put('state', { status: s.status === 'paused' ? 'active' : 'paused' }, s.status === 'paused' ? 'On again' : 'Paused')}>{s.status === 'paused' ? 'Switch on' : 'Pause'}</button>
          <button type="button" className="text-[12px] text-red-600 hover:underline px-2" onClick={stop}>Stop</button></>}
      </div>
    </div>
  );
}

export default function CustomerSubscriptions({ customer, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [dialog, setDialog] = useState(null);        // 'new' or a subscription
  const load = useCallback(() => api.get(`/customers/${customer.id}/subscriptions`).then(({ data }) => { setD(data); setErr(''); }).catch((e) => setErr(errText(e))), [customer.id]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if ((m.t === 'subscription.invoice' && m.customer_id === customer.id) || m.t === 'odoo.synced') load(); }, [load, customer.id]));
  const waiting = useMemo(() => (d?.invoices || []).filter((i) => !['sent', 'skipped'].includes(i.status)), [d]);
  const done = useMemo(() => (d?.invoices || []).filter((i) => ['sent', 'skipped'].includes(i.status)), [d]);
  const changed = () => { load(); onChanged?.(); };
  if (err) return <div className={card}><p className="text-[13px] text-red-600">{err}</p></div>;
  if (!d) return <div className={`${card} h-60 clara-skel`} />;
  const running = d.subscriptions.filter((s) => s.status !== 'stopped');
  return (
    <div className="space-y-5" data-testid="customer-subscriptions">
      {waiting.length > 0 && <div className={`${card} ring-1 ring-amber-200`}><p className="text-[14px] font-semibold text-zinc-900">Waiting for you</p><SubInvoices rows={waiting} mayChange={d.may_change} onDone={load} /></div>}
      {running.length === 0 ? (
        <div className={`${card} text-center py-10`}>
          <p className="text-[15px] font-semibold text-zinc-900">No subscription yet</p>
          <p className="text-[13px] text-zinc-500 max-w-md mx-auto mt-1">Charge Clara, Clara Frames, Clara Campaigns and domain names every month, quarter or year. Noxdock makes the invoice in Odoo on the right day.</p>
          {d.may_change && <button type="button" className={`${primary} mt-4`} onClick={() => setDialog('new')} data-testid="sub-new"><Plus className="w-4 h-4" />Set up a subscription</button>}
        </div>
      ) : d.may_change && <div className="flex justify-end -mb-2"><button type="button" className={softBtn} onClick={() => setDialog('new')} data-testid="sub-new"><Plus className="w-4 h-4" />Another subscription</button></div>}
      {d.subscriptions.map((s) => <SubCard key={s.id} s={s} mayChange={d.may_change} onEdit={() => setDialog(s)} onDone={changed} />)}
      <Domains customerId={customer.id} rows={d.domains} mayChange={d.may_change} covered={running.some((s) => s.domains && s.status === 'active')} onSaved={load} />
      {done.length > 0 && <div className={card}><p className="text-[14px] font-semibold text-zinc-900">Earlier invoices of subscriptions</p>
        <ul className="divide-y divide-zinc-100">{done.slice(0, 24).map((i) => (
          <li key={i.id} className="py-2 flex items-center gap-3 text-[13px] flex-wrap"><span className="font-mono text-[12px] text-zinc-500 w-[120px]">{i.number || '–'}</span><span className="flex-1 min-w-[120px] text-zinc-600">{nlDay(i.from)} – {nlDay(i.to)}{i.by ? ` · ${i.by}` : ''}</span>
            <span className="tabular-nums">{eur(i.total)}</span><Pill tone={STATE[i.status][1]}>{STATE[i.status][0]}</Pill></li>))}</ul></div>}
      <SubDialog customer={customer} sub={dialog && dialog !== 'new' ? dialog : null} open={!!dialog} onClose={() => setDialog(null)} onDone={changed} />
    </div>
  );
}
