import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import { card, softBtn, primary, ghostBtn, iconBtn, field, Empty, Pill, PlatformPill } from '../components/bits';
import { Switch } from '../components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { useConfirm } from '../components/ConfirmDialog';
import { api, ago, errText, PLATFORM_LABEL } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useLive } from '../lib/live';
import { Plus, Search, Users, Check, Ticket, X, ExternalLink, Download, Paperclip, Send, NotePencil, Lock, Loader2, ChevronDown } from '../lib/icons';
import BrandMark from '../components/BrandMark';
import ProductPicker from '../components/ProductPicker';
import ProductSearch from '../components/ProductSearch';
import EnvironmentPicker from '../components/EnvironmentPicker';
import TemplatePicker from '../components/TemplatePicker';
import CustomerDomains from '../components/CustomerDomains';
import PrintButton, { FilePrint } from '../components/PrintButton';
import LateNotice from '../components/LateInvoices';
import CustomerSubscriptions from '../components/CustomerSubscriptions';

/* Customers: made here, visible in Odoo; platforms and services (Odoo products) per customer; their invoices. */
export const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
export const PAY = { paid: ['Paid', 'green'], open: ['Open', 'blue'], late: ['Late', 'red'] };
/* "[KDH-CLR-CAMPAIGNS] Koodh Clara Campaigns – nieuwsbrieven & campagnes (add-in)" → "Clara Campaigns" */
const shortName = (n) => String(n || '').replace(/^\[[^\]]*\]\s*/, '').replace(/^Koodh\s+/i, '').split(/\s+[–—-]\s+/)[0].replace(/\s*\([^)]*\)\s*$/, '').trim() || n;
const PERIOD_SHORT = { monthly: '/ month', quarterly: '/ quarter', yearly: '/ year', once: 'once' };
const DOT = { green: 'bg-emerald-500', amber: 'bg-amber-500', zinc: 'bg-zinc-300', violet: 'bg-violet-500', red: 'bg-red-500' };
const nlDay = (v) => (v ? new Date(v.length === 10 ? `${v}T12:00:00` : v).toLocaleDateString('nl-BE') : '');
const svcSince = (s) => nlDay(s.starts_on || s.since);
/* Until: the day before the next invoice (paid up to then); a stopped service: the day it stopped. */
const svcUntil = (s) => {
  if (s.status === 'stopped') return nlDay([...(s.history || [])].reverse().find((h) => h.status === 'stopped')?.at || s.since);
  if (!s.next_invoice) return '';
  const d = new Date(`${s.next_invoice}T12:00:00`);
  d.setDate(d.getDate() - 1);
  return d.toLocaleDateString('nl-BE');
};
const SVC = { active: ['Active', 'green'], paused: ['Paused', 'amber'], stopped: ['Stopped', 'zinc'], quoted: ['On quote', 'violet'] };
const PERIOD = { monthly: 'per month', quarterly: 'per quarter', yearly: 'per year', once: 'once' };
const blank = { name: '', kind: '', company: true, email: '', phone: '', vat: '', street: '', zip: '', city: '', country: 'BE', platforms: [], no_auto_actions: false, products: [] };

function CustomerForm({ value, onClose, onSaved }) {
  const [f, setF] = useState(null);
  const [link, setLink] = useState({ q: '', rows: null, picked: null });
  const [look, setLook] = useState(null);   // result of the VAT lookup
  const [envFor, setEnvFor] = useState(null);   // which environment row the picker fills ("new" = add one)
  useEffect(() => { setF(value ? { ...blank, ...value } : null); setLink({ q: '', rows: null, picked: null }); setLook(null); }, [value]);
  if (!f) return null;
  const save = async (e) => {
    e.preventDefault();
    if (!f.kind) { toast.error('Choose: private or business customer'); return; }
    try {
      const body = { ...f, odoo_partner_id: link.picked?.id || null, products: f.id ? [] : (f.products || []).map((p) => ({ odoo_id: p.odoo_id, qty: Number(p.qty) || 1 })) };
      const { data } = f.id ? await api.put(`/customers/${f.id}`, body) : await api.post('/customers', body);
      toast[data.odoo_error ? 'warning' : 'success'](data.odoo_error ? `Saved in Noxdock — Odoo said: ${data.odoo_error}` : data.odoo_partner_id ? 'Saved — also in Odoo' : 'Saved');
      onSaved(data); onClose();
    } catch (err) { toast.error(errText(err)); }
  };
  const lookup = async () => {
    if (!f.vat || f.vat.replace(/[^0-9]/g, '').length < 8) return;
    setLook({ busy: true });
    try {
      const { data } = await api.get('/company-lookup', { params: { vat: f.vat, country: f.country || 'BE' } });
      setLook(data);
      const v = data.found?.valid ? data.found : null;
      // fill in only what is still empty
      setF((x) => ({ ...x, vat: data.vat, country: data.country || x.country, company: true, kind: 'business',
        name: x.name || v?.name || data.odoo[0]?.name || '', street: x.street || v?.street || '', zip: x.zip || v?.zip || '', city: x.city || v?.city || data.odoo[0]?.city || '',
        email: x.email || data.odoo[0]?.email || '' }));
      if (data.odoo.length === 1 && !link.picked) setLink((l) => ({ ...l, picked: data.odoo[0] }));
    } catch (e) { setLook({ error: errText(e) }); }
  };
  const findOdoo = async () => { try { const { data } = await api.get('/odoo/partners', { params: { q: link.q } }); setLink({ ...link, rows: data.partners }); } catch (e) { toast.error(errText(e)); } };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-xl rounded-[28px] p-6 max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display text-xl">{f.id ? f.name : 'New customer'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{f.id ? 'Changes go to the Odoo contact too.' : 'Made in Noxdock and in Odoo as a contact — or link a contact that is already in Odoo.'}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2 min-w-0">
          {!f.id && (
            <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3" data-testid="vat-lookup">
              <p className="text-[12px] font-medium text-zinc-500 mb-1.5">VAT number — Noxdock fills in the rest</p>
              <div className="flex gap-2">
                <input className={`${field} bg-white`} value={f.vat} onChange={(e) => { setF({ ...f, vat: e.target.value }); setLook(null); }} onBlur={lookup}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(); } }} placeholder="BE0123456789" data-testid="customer-vat" />
                <button type="button" className={`${softBtn} bg-white whitespace-nowrap shrink-0`} onClick={lookup} disabled={look?.busy}>{look?.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}Look up</button>
              </div>
              {look?.error && <p className="mt-1.5 text-[12px] text-red-600">{look.error}</p>}
              {look && !look.busy && !look.error && (
                <div className="mt-2 space-y-1.5 text-[12.5px]">
                  {look.noxdock && <p className="text-red-700">Already a customer in Noxdock: <Link className="underline" to={`/customers/${look.noxdock.id}`} onClick={onClose}>{look.noxdock.name}</Link></p>}
                  {look.found?.valid ? <p className="text-zinc-700"><Pill tone="green">VIES</Pill> {look.found.name}{look.found.city ? ` · ${look.found.street}, ${look.found.zip} ${look.found.city}` : ''}</p>
                    : look.found ? <p className="text-amber-700">The EU VAT register says this number is not valid.</p> : look.error ? null : <p className="text-zinc-500">{look.error || 'VIES did not answer — fill it in yourself.'}</p>}
                  {look.odoo.length === 1 && <p className="text-zinc-700"><Pill tone="violet"><BrandMark brand="odoo" className="w-3 h-3" />Odoo</Pill> Already in Odoo as {look.odoo[0].name} — this customer is linked to it.</p>}
                  {look.odoo.length > 1 && <p className="text-amber-700">More than one Odoo contact has this number — pick one below.</p>}
                  {look.odoo.length === 0 && look.found?.valid && <p className="text-zinc-500">Not in Odoo yet — it will be made there.</p>}
                </div>
              )}
            </div>
          )}
          {!f.id && (
            <div className="rounded-2xl bg-zinc-50 p-3">
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-500 mb-1.5"><BrandMark brand="odoo" className="w-3.5 h-3.5" />Already in Odoo?</p>
              {link.picked ? (
                <p className="text-[13px] flex items-center gap-2"><Pill tone="green">Linked</Pill>{link.picked.name} <button type="button" className="text-zinc-400" onClick={() => setLink({ ...link, picked: null })}><X className="w-3.5 h-3.5" /></button></p>
              ) : (
                <div className="flex gap-2">
                  <input className={`${field} bg-white`} value={link.q} onChange={(e) => setLink({ ...link, q: e.target.value })} placeholder="Search name or e-mail in Odoo" />
                  <button type="button" className={softBtn} onClick={findOdoo}><Search className="w-4 h-4" /></button>
                </div>
              )}
              {!link.picked && !link.rows && look?.odoo?.length > 1 && look.odoo.map((p) => (
                <button key={p.id} type="button" className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-white text-[13px]" onClick={() => setLink({ ...link, picked: p })}>{p.name} <span className="text-zinc-400">{p.email || ''} {p.city || ''}</span></button>))}
              {!link.picked && link.rows && (link.rows.length ? link.rows.map((p) => (
                <button key={p.id} type="button" className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-white text-[13px]" onClick={() => { setLink({ ...link, picked: p }); setF({ ...f, name: f.name || p.name, email: f.email || p.email || '', vat: f.vat || p.vat || '', city: f.city || p.city || '' }); }}>
                  {p.name} <span className="text-zinc-400">{p.email || ''} {p.city || ''}</span></button>)) : <p className="text-[12px] text-zinc-400 px-1 pt-1">Not found — it will be made.</p>)}
            </div>
          )}
          <input className={field} value={f.name} onChange={set('name')} placeholder="Name" required minLength={2} data-testid="customer-name" />
          <div className="grid grid-cols-2 gap-3">
            <input className={field} type="email" value={f.email} onChange={set('email')} placeholder="E-mail (invoices)" />
            <input className={field} value={f.phone} onChange={set('phone')} placeholder="Phone" />
            {f.id && <input className={field} value={f.vat} onChange={set('vat')} placeholder="VAT, e.g. BE0123456789" />}
          </div>
          <div data-testid="customer-kind">
            <p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Customer type <span className="text-red-500">*</span></p>
            <div className="grid grid-cols-2 gap-2">
              {[['private', 'Private (Particulier)'], ['business', 'Business (Zakelijk)']].map(([k, label]) => (
                <button key={k} type="button" aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k, company: k === 'business' })}
                  className={`rounded-2xl px-3 py-2.5 text-[13px] font-medium border transition-colors ${f.kind === k ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'}`}>{label}</button>
              ))}
            </div>
            {!f.kind && <p className="text-[11.5px] text-zinc-400 mt-1 px-1">Required — it becomes the Particulier or Zakelijk tag on the Odoo contact.</p>}
          </div>
          <input className={field} value={f.street} onChange={set('street')} placeholder="Street and number" />
          <div className="grid grid-cols-[1fr_2fr_80px] gap-3">
            <input className={field} value={f.zip} onChange={set('zip')} placeholder="Postcode" />
            <input className={field} value={f.city} onChange={set('city')} placeholder="City" />
            <input className={field} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value.toUpperCase().slice(0, 2) })} placeholder="BE" />
          </div>
          {!f.id && (
            <div>
              <p className="text-[12px] font-medium text-zinc-500 mb-1 px-1">Products for the quote</p>
              <ProductPicker value={f.products || []} onChange={(v) => setF({ ...f, products: v })} testid="customer-products" />
              <p className="text-[11.5px] text-zinc-400 mt-1 px-1">A flow that starts on <b className="font-medium text-zinc-500">New customer</b> turns these into an Odoo quote and can send it.</p>
            </div>
          )}
          <div>
            <p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Platforms</p>
            {f.platforms.map((p, i) => (
              <div key={i} className="flex items-center gap-2 mb-2 rounded-2xl bg-zinc-50 vdc-soft-panel px-3 py-2" data-testid="customer-env">
                <PlatformPill platform={p.platform} name={p.tenant_name || '—'} />
                <span className="flex-1 min-w-0 text-[11.5px] text-zinc-500 font-mono truncate">{p.tenant_id}</span>
                <button type="button" className="text-[12px] text-[#5f6ca3] hover:underline" onClick={() => setEnvFor(i)}>Change</button>
                <button type="button" className="text-zinc-400 hover:text-zinc-700 px-1" onClick={() => setF({ ...f, platforms: f.platforms.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>
              </div>
            ))}
            <button type="button" className="text-[12.5px] text-[#5f6ca3] hover:underline px-1" onClick={() => setEnvFor('new')} data-testid="customer-env-add">+ Link an environment (Clara, Campaigns, VDC)</button>
            <EnvironmentPicker open={envFor !== null} platform={typeof envFor === 'number' ? f.platforms[envFor]?.platform : 'clara'} linked={f.platforms}
              onClose={() => setEnvFor(null)}
              onPick={(env) => { setF({ ...f, platforms: envFor === 'new' ? [...f.platforms, env] : f.platforms.map((x, j) => (j === envFor ? env : x)) }); setEnvFor(null); }} />
          </div>
          <label className="flex items-center justify-between rounded-2xl bg-zinc-50 px-4 py-3 text-[13px] text-zinc-700">
            <span><span className="block font-medium text-zinc-800">Never pause or stop automatically</span><span className="block text-[11.5px] text-zinc-500">Payment rules only propose for this customer (admins)</span></span>
            <Switch checked={f.no_auto_actions} onCheckedChange={(v) => setF({ ...f, no_auto_actions: v })} /></label>
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button><button type="submit" className={primary} data-testid="customer-save"><Check className="w-4 h-4" />Save</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* The customer's own people (Odoo contacts) and their accounts on Clara, Campaigns and VDC — to pick the logins of a service. */
const loginKey = (x) => `${x.email}|${x.platform || ''}|${x.tenant_id || ''}`;
function LoginPicker({ customerId, value, onChange }) {
  const [d, setD] = useState(null);
  useEffect(() => { api.get(`/customers/${customerId}/people`).then(({ data }) => setD(data)).catch(() => setD({ people: [], other_accounts: [] })); }, [customerId]);
  if (!d) return <div className="h-14 rounded-2xl clara-skel" />;
  const options = [];
  d.people.forEach((p) => {
    if (p.accounts.length === 0) options.push({ email: p.email, name: p.name, platform: '', tenant_id: '', tenant_name: '', label: p.name, sub: p.email });
    p.accounts.forEach((a) => options.push({ email: p.email, name: p.name, platform: a.platform, tenant_id: a.tenant_id, tenant_name: a.tenant_name || '', label: p.name, sub: p.email }));
  });
  (d.other_accounts || []).forEach((a) => options.push({ email: a.email, name: a.name || '', platform: a.platform, tenant_id: a.tenant_id, tenant_name: a.tenant_name || '', label: a.name || a.email, sub: a.email }));
  const chosen = new Set(value.map(loginKey));
  const toggle = (o) => {
    const k = loginKey(o);
    onChange(chosen.has(k) ? value.filter((x) => loginKey(x) !== k) : [...value, { email: o.email, name: o.name, platform: o.platform, tenant_id: o.tenant_id, tenant_name: o.tenant_name }]);
  };
  if (options.length === 0) return <p className="text-[12px] text-zinc-400 px-1">No Odoo contacts with an e-mail address for this customer yet.</p>;
  return (
    <ul className="max-h-44 overflow-y-auto rounded-2xl bg-zinc-100 p-1 space-y-0.5" data-testid="service-logins">
      {options.map((o) => (
        <li key={loginKey(o)}>
          <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer text-[12.5px] hover:bg-white/60">
            <input type="checkbox" checked={chosen.has(loginKey(o))} onChange={() => toggle(o)} className="accent-[#7380b6]" />
            <span className="flex-1 min-w-0"><span className="text-zinc-900">{o.label}</span> <span className="text-zinc-500">· {o.sub}</span></span>
            {o.platform ? <PlatformPill platform={o.platform} name={o.tenant_name || o.tenant_id} /> : <span className="text-[11px] text-zinc-400">no platform login yet</span>}
          </label>
        </li>
      ))}
    </ul>
  );
}

function LoginsDialog({ customer, service, onClose, onDone }) {
  const [v, setV] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(service?.logins || []); }, [service]);
  if (!service) return null;
  const save = async () => {
    setBusy(true);
    try { await api.put(`/customers/${customer.id}/services/${service.id}/logins`, { logins: v }); toast.success('Logins saved'); onDone(); onClose(); }
    catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!service} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Logins for {service.product_name}</DialogTitle>
          <DialogDescription className="text-zinc-500">Which of {customer.name}'s people use this service.</DialogDescription></DialogHeader>
        <div className="mt-2"><LoginPicker customerId={customer.id} value={v} onChange={setV} /></div>
        <div className="flex justify-end gap-2 mt-3"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
          <button type="button" className={primary} onClick={save} disabled={busy}>Save</button></div>
      </DialogContent>
    </Dialog>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

/* Proposals read live from the customer's Odoo invoices: the latest invoice says what runs, earlier ones the period and start. */
function DetectServices({ customer, onClose, onDone }) {
  const [d, setD] = useState(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!customer) return;
    setD(null);
    api.get(`/customers/${customer.id}/detect-services`)
      .then(({ data }) => { setD(data); setRows(data.services.map((s) => ({ ...s, pick: s.suggest }))); })
      .catch((e) => { toast.error(errText(e)); onClose(); });
  }, [customer]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!customer) return null;
  const set = (i, patch) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const picked = rows.filter((r) => r.pick && !r.already && r.known_product);
  const add = async () => {
    setBusy(true);
    let ok = 0;
    for (const r of picked) {
      try {
        await api.post(`/customers/${customer.id}/services`, { product_id: r.product_id, price: Number(r.price), period: r.period, existing: true, start_date: r.start_date,
          platform: r.platform, tenant_id: r.tenant_id, tenant_name: r.tenant_name, note: `Detected from ${r.last_invoice}`, logins: [] });
        ok += 1;
      } catch (e) { toast.error(`${r.product_name}: ${errText(e)}`); }
    }
    setBusy(false);
    if (ok) { toast.success(`${ok} service${ok > 1 ? 's' : ''} added — link the logins per service`); onDone(); onClose(); }
  };
  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-2xl rounded-[28px] p-6 max-h-[92vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
        <DialogHeader><DialogTitle className="font-display text-xl">Services from the invoices</DialogTitle>
          <DialogDescription className="text-zinc-500">{d?.invoice ? <>Based on the latest invoice <b className="text-zinc-800">{d.invoice.number}</b> ({d.invoice.date}) — earlier invoices give how often and since when. Check, adjust, then add.</> : 'Reading the invoices in Odoo…'}</DialogDescription></DialogHeader>
        {!d ? <div className="h-32 rounded-2xl clara-skel mt-2" /> : rows.length === 0 ? <p className="text-[13px] text-zinc-500 py-4">{d.note || 'No products on the invoices that look like a running service.'}</p> : (
          <ul className="mt-2 space-y-2" data-testid="detect-rows">
            {rows.map((r, i) => {
              const off = r.already || !r.known_product;
              return (
                <li key={r.product_id} className={`rounded-2xl bg-zinc-100 px-3 py-2.5 ${off ? 'opacity-60' : ''}`}>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input type="checkbox" className="accent-[#7380b6] mt-1" checked={!!r.pick && !off} disabled={off} onChange={(e) => set(i, { pick: e.target.checked })} />
                    <span className="flex-1 min-w-0">
                      <span className="text-[13px] text-zinc-900 font-medium">{r.product_name}</span>{r.code ? <span className="text-[12px] text-zinc-400"> [{r.code}]</span> : null}
                      <span className="block text-[11.5px] text-zinc-500">{r.next_invoice ? <>Next invoice <b className="text-zinc-700">{new Date(r.next_invoice).toLocaleDateString('nl-BE')}</b>{r.subscription ? ` (Odoo subscription ${r.subscription})` : ''} · </> : null}{r.why}{r.already ? ' · already in the services' : ''}{r.ignored ? ' · you removed this one before' : ''}{!r.known_product ? ' · not a product you sell in Odoo (sale_ok off), can\'t be added' : ''}</span>
                    </span>
                  </label>
                  {!off && r.pick && (
                    <div className="grid grid-cols-[1fr_1fr_1.2fr] gap-2 mt-2 pl-6">
                      <input className={field} type="number" step="0.01" min="0" value={r.price} onChange={(e) => set(i, { price: e.target.value })} title="Price per period" />
                      <Select value={r.period} onValueChange={(v) => set(i, { period: v, period_guessed: false })}>
                        <SelectTrigger className={`h-10 rounded-2xl border-0 text-[13px] ${r.period_guessed ? 'bg-amber-500/15' : 'bg-white/60'}`} title={r.period_guessed ? 'Guessed — only one invoice, check this' : ''}><SelectValue /></SelectTrigger>
                        <SelectContent>{Object.entries(PERIOD).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                      </Select>
                      <input className={field} type="date" value={r.start_date} onChange={(e) => set(i, { start_date: e.target.value })} title="Active since" />
                      {(customer.platforms || []).length > 0 && (
                        <div className="col-span-3">
                          <Select value={`${r.platform}|${r.tenant_id}`} onValueChange={(v) => { const p = customer.platforms.find((x) => `${x.platform}|${x.tenant_id}` === v); set(i, { platform: p?.platform || '', tenant_id: p?.tenant_id || '', tenant_name: p?.tenant_name || '' }); }}>
                            <SelectTrigger className="h-9 rounded-2xl bg-white/60 border-0 text-[12.5px]"><SelectValue placeholder="Platform (optional)" /></SelectTrigger>
                            <SelectContent><SelectItem value="|">No platform</SelectItem>{customer.platforms.map((p) => <SelectItem key={`${p.platform}|${p.tenant_id}`} value={`${p.platform}|${p.tenant_id}`}>{PLATFORM_LABEL[p.platform]} · {p.tenant_name}</SelectItem>)}</SelectContent>
                          </Select>
                        </div>
                      )}
                      {r.period_guessed && <p className="col-span-3 text-[11px] text-amber-600">Only on one invoice — the period is a guess, check it.</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex justify-end gap-2 mt-3"><button type="button" className={softBtn} onClick={onClose}>Close</button>
          <button type="button" className={primary} onClick={add} disabled={busy || picked.length === 0} data-testid="detect-add">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}Add {picked.length || ''} as running services</button></div>
        <p className="text-[11px] text-zinc-400 mt-1">Added as "customer already has it": no quote, active since the date shown.</p>
      </DialogContent>
    </Dialog>
  );
}

function AddService({ customer, onClose, onDone }) {
  const [chosen, setChosen] = useState([]);          // [{ odoo_id, name, price (Odoo), custom: '' }]
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [envOpen, setEnvOpen] = useState(false);
  const [platforms, setPlatforms] = useState([]);
  useEffect(() => {
    if (!customer) return;
    const p0 = customer.platforms?.[0];
    setPlatforms(customer.platforms || []);
    setChosen([]);
    setF({ platform: p0?.platform || '', tenant_id: p0?.tenant_id || '', tenant_name: p0?.tenant_name || '', period: 'quarterly', note: '',
      existing: false, start_date: '', logins: [] });
  }, [customer]);
  if (!customer || !f) return null;
  const toggle = (p) => setChosen((cs) => (cs.some((x) => x.odoo_id === p.odoo_id) ? cs.filter((x) => x.odoo_id !== p.odoo_id)
    : [...cs, { odoo_id: p.odoo_id, name: p.name, price: p.price, custom: '' }]));
  const total = chosen.reduce((sum, x) => sum + Number(x.custom === '' ? x.price || 0 : x.custom), 0);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/customers/${customer.id}/services/batch`, {
        ...f, start_date: f.start_date || null, items: chosen.map((x) => ({ product_id: x.odoo_id, price: x.custom === '' ? null : Number(x.custom) })) });
      toast.success(data.quote_name ? `${chosen.length} on quote ${data.quote_name} — waits for the Manager, switches on when signed` : `${chosen.length} service${chosen.length > 1 ? 's' : ''} added`);
      onDone(); onClose();
    } catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  const linkEnv = async (env) => {
    try {
      const { data } = await api.post(`/customers/${customer.id}/platforms`, env);
      setPlatforms(data.platforms); setF((x) => ({ ...x, ...env })); setEnvOpen(false); toast.success(`Linked to ${env.tenant_name}`); onDone();
    } catch (err) { toast.error(errText(err)); }
  };
  const mode = (existing) => setF({ ...f, existing, start_date: existing && !f.start_date ? today() : f.start_date });
  return (
    <Dialog open={!!customer} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-5xl h-[88vh] max-h-[860px] rounded-[28px] p-0 flex flex-col overflow-hidden" data-testid="service-dialog">
        <DialogHeader className="px-6 pt-6 pb-2 shrink-0">
          <DialogTitle className="font-display text-xl">Services for {customer.name}</DialogTitle>
          <DialogDescription className="text-zinc-500">Pick one or more products from Odoo — they get the same platform, period and date.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 min-h-0 grid md:grid-cols-[1.25fr_1fr] gap-5 px-6 pb-4 overflow-y-auto md:overflow-hidden">
            <div className="min-w-0 flex flex-col min-h-0 gap-3">
              <div className="grid grid-cols-2 gap-1 rounded-2xl bg-zinc-100 p-1 text-[12.5px] shrink-0" data-testid="service-mode">
                <button type="button" onClick={() => mode(false)} className={`h-9 rounded-xl ${!f.existing ? 'bg-[#7380b6] text-white' : 'text-zinc-600'}`}>New — goes on a quote</button>
                <button type="button" onClick={() => mode(true)} className={`h-9 rounded-xl ${f.existing ? 'bg-[#7380b6] text-white' : 'text-zinc-600'}`} data-testid="service-existing">Customer already has it</button>
              </div>
              <p className="text-[11.5px] text-zinc-500 px-1 shrink-0">{f.existing
                ? 'No quote. The services are active from the date on the right.'
                : customer.odoo_partner_id ? 'Noxdock makes one Odoo quote with all chosen products. The Manager approves it; the services switch on when the customer signs.'
                  : 'This customer is not in Odoo yet, so no quote can be made — choose "Customer already has it" or save them in Odoo first.'}</p>
              <div className="flex-1 min-h-[280px] min-w-0">
                <ProductSearch onPick={toggle} selected={chosen.map((x) => x.odoo_id)} height="max-h-[calc(88vh-330px)] min-h-[220px]" autoFocus testid="service-product" />
              </div>
            </div>
            <div className="min-w-0 flex flex-col gap-3 md:overflow-y-auto md:pr-1">
              <div>
                <span className="block text-[12px] text-zinc-500 px-1 mb-1">Chosen ({chosen.length}) — click a product again to remove it</span>
                {chosen.length === 0 ? <p className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3 py-3 text-[12.5px] text-zinc-400">Nothing yet — pick products on the left.</p> : (
                  <ul className="rounded-2xl bg-zinc-50 vdc-soft-panel p-1 space-y-0.5" data-testid="service-chosen">
                    {chosen.map((x) => (
                      <li key={x.odoo_id} className="flex items-center gap-2 px-2 py-1.5 rounded-xl">
                        <span className="flex-1 min-w-0 text-[12.5px] text-zinc-900 truncate" title={x.name}>{shortName(x.name)}</span>
                        <input className="w-[92px] h-8 px-2 rounded-xl bg-zinc-100 text-[12.5px] text-right tabular-nums outline-none" type="number" step="0.01" placeholder={String(x.price ?? '')}
                          value={x.custom} onChange={(e) => setChosen((cs) => cs.map((y) => (y.odoo_id === x.odoo_id ? { ...y, custom: e.target.value } : y)))} title="Price (empty: the Odoo price)" />
                        <button type="button" className="text-zinc-400 hover:text-zinc-700" onClick={() => toggle(x)} title="Remove"><X className="w-4 h-4" /></button>
                      </li>
                    ))}
                    <li className="flex justify-between px-2 py-1 text-[12px] text-zinc-500"><span>Together</span><span className="tabular-nums text-zinc-800">{eur(total)} {PERIOD_SHORT[f.period] || ''}</span></li>
                  </ul>
                )}
              </div>
              <div>
                <span className="block text-[12px] text-zinc-500 px-1 mb-1">Environment</span>
                <div className="flex gap-2">
                  <Select value={`${f.platform}|${f.tenant_id}`} onValueChange={(v) => { const p = platforms.find((x) => `${x.platform}|${x.tenant_id}` === v); setF({ ...f, platform: p?.platform || '', tenant_id: p?.tenant_id || '', tenant_name: p?.tenant_name || '' }); }}>
                    <SelectTrigger className="h-10 flex-1 min-w-0 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue placeholder={platforms.length ? 'Choose an environment' : 'No environment linked yet'} /></SelectTrigger>
                    <SelectContent><SelectItem value="|">No environment</SelectItem>{platforms.map((p) => <SelectItem key={`${p.platform}|${p.tenant_id}`} value={`${p.platform}|${p.tenant_id}`}>{PLATFORM_LABEL[p.platform]} · {p.tenant_name}</SelectItem>)}</SelectContent>
                  </Select>
                  <button type="button" className={softBtn} onClick={() => setEnvOpen(true)} data-testid="service-link-env"><Plus className="w-4 h-4" />Link</button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block"><span className="block text-[12px] text-zinc-500 px-1 mb-1">Period</span>
                  <Select value={f.period} onValueChange={(v) => setF({ ...f, period: v })}>
                    <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(PERIOD).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                  </Select></label>
                <label className="block"><span className="block text-[12px] text-zinc-500 px-1 mb-1">{f.existing ? 'Active since' : 'Start from (optional)'}</span>
                  <input className={field} type="date" value={f.start_date} required={f.existing} onChange={(e) => setF({ ...f, start_date: e.target.value })} data-testid="service-start" /></label>
              </div>
              <div>
                <span className="block text-[12px] text-zinc-500 px-1 mb-1">Customer logins</span>
                <LoginPicker customerId={customer.id} value={f.logins} onChange={(logins) => setF({ ...f, logins })} />
              </div>
            </div>
          </div>
          <div className="shrink-0 px-6 py-4 flex items-center justify-end gap-2 border-t border-zinc-100">
            <button type="button" className={softBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primary} disabled={busy || chosen.length === 0 || (f.existing && !f.start_date) || (!f.existing && !customer.odoo_partner_id)} data-testid="service-save">
              <Plus className="w-4 h-4" />{f.existing ? `Add ${chosen.length || ''}` : `Add ${chosen.length || ''} & make quote`}</button>
          </div>
        </form>
        <EnvironmentPicker open={envOpen} linked={platforms} onPick={linkEnv} onClose={() => setEnvOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function People({ customer, onLinked }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/customers/${customer.id}/people`).then(({ data }) => setD(data)).catch(() => setD({ people: [], other_accounts: [] })), [customer.id]);
  useLive(useCallback((m) => { if (m.t === 'odoo.synced') load(); }, [load]));
  useEffect(() => { setD(null); load(); }, [load]);
  const relink = async () => {
    setBusy(true);
    try { const { data } = await api.post(`/customers/${customer.id}/link-platforms`); toast.success(`${data.accounts || 0} accounts found on Clara, Campaigns and VDC${data.added ? ` · ${data.added} site(s) linked` : ''}`); load(); onLinked?.(); }
    catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <div className={card} data-testid="customer-people">
      <div className="flex items-center mb-1">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-900 flex-1">People<BrandMark brand="odoo-word" className="h-3.5 w-auto" /></p>
        <button type="button" className={softBtn} onClick={relink} disabled={busy} data-testid="people-relink">{busy ? 'Checking…' : 'Check Clara, Campaigns, VDC'}</button>
      </div>
      <p className="text-[12px] text-zinc-500 mb-2">The Odoo contacts of {customer.name} and their accounts on Clara, Clara Campaigns and VDC.{d?.checked_at ? ` Checked ${ago(d.checked_at)}.` : ''}{d?.error ? ` Not reachable: ${d.error}` : ''}</p>
      {!d ? <div className="h-16 rounded-2xl clara-skel" /> : d.people.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">No Odoo contacts with an e-mail address yet.</p> : (
        <ul className="divide-y divide-zinc-100">
          {d.people.map((p) => (
            <li key={p.odoo_id} className="py-2.5 flex items-start gap-3 flex-wrap">
              <div className="flex-1 min-w-[180px]">
                <p className="text-[13.5px] text-zinc-900">{p.name}{p.is_company ? <span className="text-[11.5px] text-zinc-400"> · company</span> : p.function ? <span className="text-[11.5px] text-zinc-400"> · {p.function}</span> : null}</p>
                <p className="text-[12px] text-zinc-500">{p.email}{p.phone ? ` · ${p.phone}` : ''}</p>
              </div>
              <div className="flex flex-wrap gap-1.5 justify-end">
                {p.accounts.length === 0 ? <span className="text-[11.5px] text-zinc-400">No platform account</span>
                  : p.accounts.map((a, i) => <PlatformPill key={i} platform={a.platform} name={`${a.tenant_name || a.tenant_id}${a.role ? ` · ${a.role}` : ''}`} />)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* The environments of a customer, one button per platform; its list names them and can unlink. */
const KIND = { private: 'Particulier', business: 'Zakelijk' };
function Environments({ rows, onUnlink }) {
  const by = {};
  rows.forEach((p) => { (by[p.platform] = by[p.platform] || []).push(p); });
  return Object.entries(by).map(([k, list]) => (
    <DropdownMenu key={k}>
      <DropdownMenuTrigger className="h-8 pl-3 pr-2.5 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[12.5px] text-zinc-500 inline-flex items-center gap-1.5 max-w-full" data-testid={`env-${k}`}>
        {PLATFORM_LABEL[k] || k}<span className="text-zinc-900 font-medium truncate">{list.length === 1 ? list[0].tenant_name : list.length}</span><ChevronDown className="w-3.5 h-3.5 shrink-0" /></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="rounded-2xl border-0 clara-soft bg-white p-1.5 min-w-[240px]">
        <DropdownMenuLabel className="px-3 py-1.5 text-[12px] font-medium text-zinc-500">{PLATFORM_LABEL[k] || k}</DropdownMenuLabel>
        {list.map((p) => (
          <DropdownMenuItem key={p.tenant_id} className="rounded-xl px-3 py-2 text-[13px]" onSelect={() => onUnlink(p)} data-testid="env-unlink">
            <span className="flex-1 min-w-0 truncate">{p.tenant_name || p.tenant_id}</span><span className="text-[12px] text-zinc-500">Unlink</span></DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  ));
}

/* The tabs of a customer; the open one is in the address (?tab=invoices), so a link can go straight to it. */
const TABS = [['overview', 'Overview'], ['invoices', 'Invoices'], ['quotes', 'Quotes'], ['subscriptions', 'Subscriptions'], ['domains', 'Domains & DNS'], ['conversation', 'Conversation']];
const chip = (on) => `h-8 px-3 rounded-full text-[12.5px] whitespace-nowrap ${on ? 'bg-[#7380b6]/[0.12] text-[#4f5c95] font-medium' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'}`;

function SearchBox({ value, onChange, placeholder, testid }) {
  return (
    <div className="relative flex-1 min-w-[200px]"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${field} pl-10`} data-testid={testid} /></div>
  );
}

const INV_VIEWS = { all: ['All', () => true], open: ['Open', (i) => i.kind !== 'refund' && i.open > 0], late: ['Late', (i) => i.days_late > 0], paid: ['Paid', (i) => i.kind !== 'refund' && i.open <= 0], credit: ['Credit notes', (i) => i.kind === 'refund'] };

function Invoices({ rows }) {
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const sum = (k) => rows.filter(INV_VIEWS[k][1]).reduce((n, i) => n + (i.open || 0), 0);
  const year = String(new Date().getFullYear());
  const words = q.trim().toLowerCase();
  const shown = rows.filter(INV_VIEWS[view][1]).filter((i) => !words || [i.number, i.date, i.origin, String(i.total), eur(i.total)].join(' ').toLowerCase().includes(words));
  const late = sum('late');
  return (
    <div className={card} data-testid="customer-invoices">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-900 mb-3">Invoices<BrandMark brand="odoo-word" className="h-3.5 w-auto" /></p>
      <div className="grid grid-cols-3 gap-3 mb-3">
        <StatTile label="Open" value={eur(sum('open'))} onClick={() => setView('open')} />
        <StatTile label="Late" value={eur(late)} tone={late ? 'danger' : 'default'} onClick={() => setView('late')} />
        <StatTile label={`Invoiced in ${year}`} value={eur(rows.filter((i) => (i.date || '').startsWith(year)).reduce((n, i) => n + (i.kind === 'refund' ? -i.total : i.total), 0))} onClick={() => setView('all')} />
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {Object.entries(INV_VIEWS).map(([k, [l, f]]) => {
          const n = rows.filter(f).length;
          return (n > 0 || ['all', view].includes(k)) && <button key={k} type="button" onClick={() => setView(k)} className={chip(view === k)} data-testid={`inv-${k}`}>{l} <span className="opacity-60">{n}</span></button>;
        })}
        <SearchBox value={q} onChange={setQ} placeholder="Number, date or amount" testid="inv-search" />
      </div>
      {shown.length === 0 ? <p className="text-[13px] text-zinc-400 py-3">{rows.length === 0 ? 'No invoices.' : 'No invoices match.'}</p> : <InvoiceList rows={shown} />}
    </div>
  );
}

function Detail({ id }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'overview';
  const go = (k) => setParams(k === 'overview' ? {} : { tab: k }, { replace: true });
  const confirm = useConfirm();
  const { staff } = useAuth();
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const [c, setC] = useState(null);
  const [edit, setEdit] = useState(null);
  const [svcFor, setSvcFor] = useState(null);
  const [loginsFor, setLoginsFor] = useState(null);
  const [svcOpen, setSvcOpen] = useState(null);
  const [editSvc, setEditSvc] = useState(null);
  const [envOpen, setEnvOpen] = useState(false);
  const [detectFor, setDetectFor] = useState(null);
  const load = useCallback(() => api.get(`/customers/${id}`).then(({ data }) => setC(data)).catch((e) => toast.error(errText(e))), [id]);
  useLive(useCallback((m) => { if (m.t === 'odoo.synced') load(); }, [load]));
  useEffect(() => { setC(null); load(); }, [load]);
  if (!c) return <div className={`${card} h-[60vh] clara-skel`} />;
  const state = async (s, status) => {
    if (status !== 'active' && !(await confirm({ title: `${status === 'paused' ? 'Pause' : 'Stop'} ${s.product_name}?`, description: `For ${c.name}${s.tenant_name ? ` (${s.tenant_name})` : ''}. Noxdock tells the platform; when it can't yet, a colleague gets a task.`, confirmLabel: status === 'paused' ? 'Pause' : 'Stop', destructive: true }))) return;
    try { const { data } = await api.put(`/customers/${c.id}/services/${s.id}`, { status }); toast.success(data.platform === 'done' ? 'Done on the platform' : `Saved — ${data.platform}`); load(); } catch (e) { toast.error(errText(e)); }
  };
  const pay = PAY[c.payment?.state];
  return (
    <div className="space-y-5" data-testid="customer-detail">
      <div className={`${card} !pb-3`}>
        <div className="flex items-start gap-3.5">
          <span className="w-12 h-12 rounded-2xl bg-[#7380b6]/[0.12] text-[#4f5c95] font-display text-[19px] font-semibold shrink-0 hidden sm:inline-flex items-center justify-center" aria-hidden="true">{(c.name || '?').trim().charAt(0).toUpperCase()}</span>
          <div className="flex-1 min-w-0">
            <p className="flex items-center gap-2.5 flex-wrap"><span className="font-display text-[22px] leading-tight font-semibold text-zinc-900">{c.name}</span>
              {pay && <Pill tone={pay[1]}>{pay[0]}{c.payment?.open ? ` · ${eur(c.payment.open)} open` : ''}{c.payment?.days_late ? ` · ${c.payment.days_late} days late` : ''}</Pill>}
              {!c.kind && <Pill tone="amber">Customer type missing: edit to choose</Pill>}
              {!c.odoo_partner_id && <Pill tone="amber">Not in Odoo yet{c.odoo_error ? `: ${c.odoo_error}` : ''}</Pill>}
              {c.no_auto_actions && <Pill>No automatic actions</Pill>}</p>
            <p className="mt-1 text-[13px] text-zinc-500 break-words">{[KIND[c.kind], c.email, c.phone, c.vat, [c.zip, c.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className={ghostBtn} onClick={() => setEdit(c)}><NotePencil className="w-4 h-4" />Edit</button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {c.odoo_partner_id && <span className="h-8 px-3 rounded-full bg-zinc-100 text-[12.5px] text-zinc-500 inline-flex items-center gap-1.5"><BrandMark brand="odoo" className="w-3.5 h-3.5" />Odoo<span className="text-zinc-900 font-medium">#{c.odoo_partner_id}</span></span>}
          <Environments rows={c.platforms || []} onUnlink={async (p) => {
            if (!(await confirm({ title: `Unlink ${p.tenant_name}?`, description: 'Only the link in Noxdock goes; nothing changes on the platform.', confirmLabel: 'Unlink' }))) return;
            try { await api.delete(`/customers/${c.id}/platforms/${p.platform}/${encodeURIComponent(p.tenant_id)}`); load(); } catch (e) { toast.error(errText(e)); }
          }} />
          <button type="button" className={`${iconBtn} !w-8 !h-8`} onClick={() => setEnvOpen(true)} title="Link an environment" aria-label="Link an environment" data-testid="env-link"><Plus className="w-4 h-4" /></button>
        </div>
        <LateNotice customerId={c.id} className="mt-4" />
        <div className="mt-4 pt-3 -mx-1.5 border-t border-zinc-100 flex gap-0.5 overflow-x-auto nx-scroll-x" role="tablist">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} className={chip(tab === k)} data-testid={`customer-tab-${k}`}>
              {l}{k === 'invoices' && c.invoices.length > 0 && <span className="opacity-60"> {c.invoices.length}</span>}</button>
          ))}
        </div>
      </div>
      {tab === 'invoices' && <Invoices rows={c.invoices} />}
      {tab === 'quotes' && <Quotes customerId={c.id} customer={c} />}
      {tab === 'subscriptions' && <CustomerSubscriptions customer={c} onChanged={load} />}
      {tab === 'domains' && <CustomerDomains customer={c} />}
      {tab === 'conversation' && <Conversation customer={c} />}
      {tab === 'overview' && <>
      <div className={card}>
        <div className="flex items-center mb-2"><p className="text-[14px] font-semibold text-zinc-900 flex-1">Services</p>
          {c.odoo_partner_id && <button type="button" className={`${softBtn} mr-2`} onClick={() => setDetectFor(c)} data-testid="service-detect"><Search className="w-4 h-4" />Detect from invoices</button>}
          <button type="button" className={softBtn} onClick={() => setSvcFor(c)} data-testid="service-add"><Plus className="w-4 h-4" />Service</button></div>
        {(c.services || []).length === 0 ? <p className="text-[13px] text-zinc-400 py-3">No services yet.{c.odoo_partner_id ? ' Use "Detect from invoices" to read them from the latest Odoo invoice.' : ''}</p> : (
          <ul className="divide-y divide-zinc-100" data-testid="service-list">
            {c.services.map((s) => {
              const open = svcOpen === s.id;
              const st = SVC[s.status] || SVC.active;
              const until = svcUntil(s);
              return (
                <li key={s.id} className={s.status === 'stopped' ? 'opacity-55' : ''}>
                  <button type="button" onClick={() => setSvcOpen(open ? null : s.id)} className="w-full grid grid-cols-[1fr_auto_auto_16px] items-center gap-4 py-2.5 text-left" data-testid="service-row">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${DOT[st[1]] || 'bg-zinc-300'}`} title={st[0]} />
                      <span className="text-[13.5px] font-medium text-zinc-900 truncate" title={s.product_name}>{shortName(s.product_name)}</span>
                      {s.detected && <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" title="Detected from an invoice — check it" />}
                    </span>
                    <span className="text-[13px] text-zinc-800 tabular-nums text-right whitespace-nowrap">{eur(s.price)}<span className="text-zinc-400 text-[12px]"> {PERIOD_SHORT[s.period] || ''}</span></span>
                    <span className="text-[12.5px] text-zinc-500 tabular-nums whitespace-nowrap w-[170px] text-right">{svcSince(s)} – {until || '…'}</span>
                    <ChevronDown className={`w-4 h-4 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>
                  {open && (
                    <div className="pb-3 pl-4 space-y-2" data-testid="service-details">
                      <p className="text-[12px] text-zinc-500">{s.product_name}{s.tenant_name ? ` · ${PLATFORM_LABEL[s.platform] || s.platform} — ${s.tenant_name}` : ''} · {st[0]}{s.quote_name ? ` ${s.quote_name}` : ''}{s.paused_by_rule ? ' · payment rule' : ''}</p>
                      {s.next_invoice && (
                        <p className={`text-[12px] ${s.next_invoice < new Date().toISOString().slice(0, 10) ? 'text-amber-600' : 'text-zinc-500'}`} data-testid="service-next">
                          Next invoice {new Date(s.next_invoice).toLocaleDateString('nl-BE')}
                          {s.next_source === 'noxdock' ? ' · on a subscription in Noxdock' : s.next_source === 'subscription' ? ` · Odoo subscription ${s.subscription}${s.plan ? ` (${s.plan})` : ''}` : ` · expected: ${s.last_invoice} + 1 period`}
                          {s.next_invoice < new Date().toISOString().slice(0, 10) ? ' · overdue?' : ''}</p>
                      )}
                      <p className="text-[12px] text-zinc-500">{(s.logins || []).length ? `Logins: ${s.logins.map((l) => `${l.name || l.email}${l.platform ? ` (${PLATFORM_LABEL[l.platform] || l.platform})` : ''}`).join(', ')}` : 'No logins linked'}</p>
                      {editSvc?.id === s.id && (
                        <form className="grid grid-cols-[1fr_1fr_1.2fr] gap-2 rounded-2xl bg-zinc-50 vdc-soft-panel p-2.5" data-testid="service-edit"
                          onSubmit={async (e) => {
                            e.preventDefault();
                            try {
                              await api.patch(`/customers/${c.id}/services/${s.id}`, { price: editSvc.price === '' ? null : Number(editSvc.price), period: editSvc.period, start_date: editSvc.start_date || null });
                              toast.success('Service changed'); setEditSvc(null); load();
                            } catch (err) { toast.error(errText(err)); }
                          }}>
                          <label className="text-[11px] text-zinc-500">Price
                            <input className={`${field} mt-0.5`} type="number" step="0.01" value={editSvc.price} onChange={(e) => setEditSvc({ ...editSvc, price: e.target.value })} /></label>
                          <label className="text-[11px] text-zinc-500">Period
                            <Select value={editSvc.period} onValueChange={(v) => setEditSvc({ ...editSvc, period: v })}>
                              <SelectTrigger className="h-10 mt-0.5 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
                              <SelectContent>{Object.entries(PERIOD).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
                            </Select></label>
                          <label className="text-[11px] text-zinc-500">Since
                            <input className={`${field} mt-0.5`} type="date" value={editSvc.start_date} onChange={(e) => setEditSvc({ ...editSvc, start_date: e.target.value })} /></label>
                          <div className="col-span-3 flex justify-end gap-2">
                            <button type="button" className={softBtn} onClick={() => setEditSvc(null)}>Cancel</button>
                            <button type="submit" className={primary} data-testid="service-edit-save">Save</button>
                          </div>
                        </form>
                      )}
                      <div className="flex items-center gap-2 flex-wrap pt-0.5">
                        <button type="button" className={softBtn} onClick={() => setLoginsFor(s)} data-testid="service-logins-edit">Logins</button>
                        {isAdmin && editSvc?.id !== s.id && (
                          <button type="button" className={softBtn} data-testid="service-edit-open"
                            onClick={() => setEditSvc({ id: s.id, price: s.price ?? '', period: s.period || 'quarterly', start_date: (s.starts_on || s.since || '').slice(0, 10) })}>Edit</button>
                        )}
                        {s.detected && (
                          <button type="button" className={softBtn} data-testid="service-detected" onClick={async () => { try { await api.post(`/customers/${c.id}/services/${s.id}/checked`); load(); } catch (e) { toast.error(errText(e)); } }}>
                            <Check className="w-4 h-4" />{s.period_guessed ? 'Period checked — looks right' : 'Looks right'}</button>
                        )}
                        {isAdmin && !['active', 'quoted'].includes(s.status) && <button type="button" className={softBtn} onClick={() => state(s, 'active')}>Switch on</button>}
                        {isAdmin && s.status === 'active' && <button type="button" className={softBtn} onClick={() => state(s, 'paused')}>Pause</button>}
                        {isAdmin && s.status !== 'stopped' && <button type="button" className="text-[12px] text-red-600 hover:underline px-2" onClick={() => state(s, 'stopped')}>Stop</button>}
                        {isAdmin && (
                          <button type="button" className="text-[12px] text-red-600 hover:underline px-2 ml-auto" data-testid="service-delete"
                            onClick={async () => {
                              const ok = await confirm({ title: `Remove ${shortName(s.product_name)}?`, destructive: true, confirmLabel: 'Remove',
                                description: 'For a line that isn\'t a service, like a discount or a one-off cost. It disappears from the services and isn\'t proposed again from this customer\'s invoices. Nothing changes in Odoo or on a platform — to end a real service, use Stop.' });
                              if (!ok) return;
                              try { await api.delete(`/customers/${c.id}/services/${s.id}`); toast.success('Removed'); setSvcOpen(null); load(); } catch (err) { toast.error(errText(err)); }
                            }}>Remove</button>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <People customer={c} onLinked={load} />
        <div className={card}>
          <p className="text-[14px] font-semibold text-zinc-900 mb-2">Tickets</p>
          {c.tickets.length === 0 ? <p className="text-[13px] text-zinc-400 py-3">No tickets.</p> : (
            <ul className="divide-y divide-zinc-100">{c.tickets.map((t) => <li key={t.id}><Link to={`/tickets/${t.id}`} className="py-2 flex items-center gap-2 text-[13px] hover:text-[#5f6ca3]"><Ticket className="w-3.5 h-3.5 text-zinc-400" />#{t.number} {t.subject}<span className="ml-auto text-[11.5px] text-zinc-400">{ago(t.updated_at)}</span></Link></li>)}</ul>
          )}
          {c.actions.length > 0 && <><p className="text-[12px] font-medium text-zinc-400 mt-4 mb-1">Payment actions</p>
            <ul className="space-y-1">{c.actions.map((a) => <li key={a.id} className="text-[12px] text-zinc-600">{ago(a.created_at)} · {a.action} ({a.days_late} days late) · {a.status}{a.decided_by ? ` by ${a.decided_by}` : ''}</li>)}</ul></>}
        </div>
      </>}
      <CustomerForm value={edit} onClose={() => setEdit(null)} onSaved={load} />
      <AddService customer={svcFor} onClose={() => setSvcFor(null)} onDone={load} />
      <LoginsDialog customer={c} service={loginsFor} onClose={() => setLoginsFor(null)} onDone={load} />
      <DetectServices customer={detectFor} onClose={() => setDetectFor(null)} onDone={load} />
      <EnvironmentPicker open={envOpen} linked={c.platforms || []} onClose={() => setEnvOpen(false)}
        onPick={async (env) => { try { await api.post(`/customers/${c.id}/platforms`, env); setEnvOpen(false); toast.success(`Linked to ${env.tenant_name}`); load(); } catch (e) { toast.error(errText(e)); } }} />
      <button type="button" className="hidden" onClick={() => navigate('/customers')} />
    </div>
  );
}

const QSTATE = { draft: ['Draft', 'zinc'], sent: ['Sent — waiting for the customer', 'blue'], signed: ['Signed', 'green'], cancelled: ['Cancelled', 'zinc'] };
const day = (v) => (v ? new Date(v.includes('T') ? v : v.replace(' ', 'T') + (v.length > 10 ? 'Z' : '')).toLocaleDateString('nl-BE', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const dt = (v) => (v ? new Date(v.includes('T') ? v : v.replace(' ', 'T') + 'Z').toLocaleString('nl-BE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

function FileChip({ f, signed }) {
  return (
    <span className="inline-flex items-center"><a href={`/api/customer-files/${f.id}`} target="_blank" rel="noopener noreferrer" data-testid={`qfile-${f.kind || 'att'}`}
      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] ${signed ? 'bg-emerald-500/[0.12] text-emerald-800 hover:bg-emerald-500/20' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}>
      {signed ? <Download className="w-3.5 h-3.5" /> : <Paperclip className="w-3.5 h-3.5" />}<span className="max-w-[220px] truncate">{f.name}</span>
    </a><FilePrint f={f} kind="customer-file" /></span>
  );
}

/* The conversation with the customer: posted in Odoo's chatter (Odoo e-mails it), replies come back from Odoo. */
function Conversation({ customer }) {
  const [data, setData] = useState(null);
  const [f, setF] = useState({ thread: 'customer', text: '', note: false, files: [] });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`/customers/${customer.id}/conversation`).then(({ data: d }) => setData(d)).catch(() => setData({ messages: [], threads: [] })), [customer.id]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if ((m.t === 'customer.message' || m.t?.startsWith('quote.')) && m.customer_id === customer.id) load(); }, [load, customer.id]));
  if (!data) return <div className={`${card} h-40 clara-skel`} />;
  const label = (id) => data.threads.find((x) => x.id === id)?.label || 'Customer';
  const upload = async (e) => {
    const list = [...(e.target.files || [])]; e.target.value = '';
    for (const file of list) {
      const fd = new FormData(); fd.append('file', file);
      try { const { data: up } = await api.post('/files', fd); setF((x) => ({ ...x, files: [...x.files, up] })); } catch (err) { toast.error(errText(err)); }
    }
  };
  const send = async (e) => {
    e.preventDefault();
    if (!f.text.trim()) return;
    setBusy(true);
    try {
      await api.post(`/customers/${customer.id}/messages`, { thread: f.thread, text: f.text, note: f.note, files: f.files.map((x) => x.id) });
      toast.success(f.note ? 'Note saved in Odoo' : `Sent to ${customer.email || customer.name} — also in Odoo`);
      setF({ ...f, text: '', files: [] }); load();
    } catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  const threadOf = (m) => (m.model === 'res.partner' ? 'customer' : data.threads.find((x) => x.label === m.thread)?.id || 'customer');
  return (
    <div className={card} data-testid="conversation">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-900 mb-1">Conversation<BrandMark brand="odoo-word" className="h-3.5 w-auto" /></p>
      <p className="text-[12px] text-zinc-500 mb-3">Everything here is in Odoo's chatter too. Odoo e-mails your message; the customer's answer comes back here.</p>
      {data.messages.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">No messages yet.</p> : (
        <ul className="space-y-2 mb-4 max-h-[520px] overflow-y-auto pr-1">
          {data.messages.map((m) => {
            const out = m.direction === 'out';
            return (
              <li key={m.id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 ${m.note ? 'nx-bubble-note' : out ? 'nx-bubble-out' : 'bg-zinc-50 vdc-soft-panel'}`}>
                  <p className="text-[11.5px] text-zinc-400 flex items-center gap-1.5 flex-wrap">
                    {m.note && <Lock className="w-3 h-3 text-amber-600" />}{m.author} · {dt(m.at)}
                    <span className="nx-bubble-tag rounded-full px-1.5 text-[10.5px]">{m.thread}</span>
                    {m.note && <span className="text-amber-700">internal note</span>}
                  </p>
                  <p className="text-[13px] text-zinc-800 whitespace-pre-wrap mt-0.5">{m.text}</p>
                  {(m.files || []).length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{m.files.map((x) => <FileChip key={x.id} f={x} />)}</div>}
                  {!out && <button type="button" className="mt-1 text-[12px] text-[#5f6ca3] hover:underline" data-testid={`reply-${m.id}`}
                    onClick={() => { setF((x) => ({ ...x, thread: threadOf(m), note: false })); document.getElementById(`compose-${customer.id}`)?.focus(); }}>Reply</button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {customer.odoo_partner_id ? (
        <form onSubmit={send} className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Select value={f.thread} onValueChange={(v) => setF({ ...f, thread: v })}>
              <SelectTrigger className="h-9 w-[190px] rounded-full bg-white border-0 text-[12.5px]" data-testid="compose-thread"><SelectValue>{`On: ${label(f.thread)}`}</SelectValue></SelectTrigger>
              <SelectContent>{data.threads.map((x) => <SelectItem key={x.id} value={x.id}>{x.id === 'customer' ? 'The customer (contact)' : x.label}</SelectItem>)}</SelectContent>
            </Select>
            <div className="flex rounded-full bg-white p-0.5 text-[12px]">
              <button type="button" onClick={() => setF({ ...f, note: false })} className={`h-8 px-3 rounded-full ${!f.note ? 'bg-[#7380b6] text-white' : 'text-zinc-500'}`}>E-mail to customer</button>
              <button type="button" onClick={() => setF({ ...f, note: true })} className={`h-8 px-3 rounded-full flex items-center gap-1 ${f.note ? 'bg-amber-500 text-white' : 'text-zinc-500'}`} data-testid="compose-note"><NotePencil className="w-3.5 h-3.5" />Internal note</button>
            </div>
            {!f.note && <TemplatePicker use="customer" context={{ customer_id: customer.id, quote_id: f.thread !== 'customer' && !f.thread.startsWith('invoice:') ? f.thread : '', invoice_id: f.thread.startsWith('invoice:') ? Number(f.thread.split(':')[1]) : null }}
              onPick={(x) => setF((cur) => ({ ...cur, text: cur.text.trim() ? `${cur.text}\n\n${x}` : x }))} />}
            {!f.note && <span className="text-[11.5px] text-zinc-400">to {customer.email || 'the e-mail in Odoo'}</span>}
          </div>
          <textarea id={`compose-${customer.id}`} className="w-full rounded-2xl bg-white px-3 py-2 text-[13px] min-h-[90px]" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })}
            placeholder={f.note ? 'Only for Koodh — stays in Odoo as a note' : `Dear ${customer.name}, …`} data-testid="compose-text" />
          {f.files.length > 0 && <div className="flex flex-wrap gap-1.5">{f.files.map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white text-[12px] text-zinc-700"><Paperclip className="w-3.5 h-3.5" />{x.name}
              <button type="button" onClick={() => setF({ ...f, files: f.files.filter((y) => y.id !== x.id) })} className="text-zinc-400"><X className="w-3 h-3" /></button></span>))}</div>}
          <div className="flex items-center justify-between">
            <label className={`${softBtn} cursor-pointer bg-white`}><Paperclip className="w-4 h-4" />Attach<input type="file" multiple className="hidden" onChange={upload} /></label>
            <button type="submit" className={primary} disabled={busy || !f.text.trim()} data-testid="compose-send">
              {f.note ? <><NotePencil className="w-4 h-4" />Save note</> : <><Send className="w-4 h-4" />Send</>}</button>
          </div>
        </form>
      ) : <p className="text-[12.5px] text-amber-700">This customer is not in Odoo yet — save them in Odoo first.</p>}
    </div>
  );
}

/* Quotes made in Odoo by Noxdock (flows): state, the customer's replies, the signed PDF. */
export function ApprovalPill({ q }) {
  const a = q.approval || {};
  if (q.from_odoo) return <Pill>Made in Odoo</Pill>;
  if (q.state === 'signed' || q.state === 'cancelled') return null;
  if (a.state === 'approved') return <Pill tone="green">Approved by {a.by}</Pill>;
  if (a.state === 'refused') return <Pill tone="red">Refused by {a.by}{a.comment ? `: ${a.comment}` : ''}</Pill>;
  return <Pill tone="amber">Waiting for the Manager{a.reason ? ' — changed in Odoo' : ''}</Pill>;
}

/* The Manager's buttons — and Send for everyone once a quote is approved. */
export function QuoteActions({ q, onDone }) {
  const { staff } = useAuth();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  if (q.from_odoo || q.state === 'signed' || q.state === 'cancelled') return null;
  const decide = async (approve, send = false) => {
    let comment = '';
    if (!approve) { comment = window.prompt(`Why is ${q.name} refused? (the colleague sees this)`) ?? null; if (comment === null) return; }
    else if (!(await confirm({ title: `Approve ${q.name}?`, description: `${q.customer_name} · ${eur(q.amount)} incl. VAT${send ? ' — and send it to the customer now' : ''}.`, confirmLabel: send ? 'Approve and send' : 'Approve' }))) return;
    setBusy(true);
    try { const { data } = await api.post(`/quotes/${q.id}/approve`, { approve, comment, send }); toast.success(approve ? (data.flows ? 'Approved — the flow sends it' : data.sent ? 'Approved and sent' : 'Approved') : 'Refused'); onDone?.(); }
    catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const send = async () => {
    if (!(await confirm({ title: `Send ${q.name} to ${q.customer_name}?`, description: 'Odoo e-mails the quote with the PDF and a link to sign online.', confirmLabel: 'Send' }))) return;
    setBusy(true);
    try { await api.post(`/quotes/${q.id}/send`); toast.success('Sent'); onDone?.(); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const a = q.approval || {};
  return (
    <span className="inline-flex items-center gap-1.5">
      {staff?.manager && a.state !== 'approved' && <>
        <button type="button" disabled={busy} onClick={() => decide(true)} className="h-8 px-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[12px]" data-testid={`approve-${q.id}`}>Approve</button>
        {q.state === 'draft' && <button type="button" disabled={busy} onClick={() => decide(true, true)} className="h-8 px-3 rounded-full bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-[12px]">Approve & send</button>}
        {a.state !== 'refused' && <button type="button" disabled={busy} onClick={() => decide(false)} className="h-8 px-3 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 text-[12px]">Refuse</button>}
      </>}
      {a.state === 'approved' && q.state === 'draft' && <button type="button" disabled={busy} onClick={send} className="h-8 px-3 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[12px] inline-flex items-center gap-1"><Send className="w-3.5 h-3.5" />Send</button>}
    </span>
  );
}

function NewQuote({ customer, open, onClose, onDone }) {
  const [f, setF] = useState({ products: [], validity_days: 30, note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setF({ products: (customer.quote_products || []).map((p) => ({ ...p })), validity_days: 30, note: '' }); }, [open, customer]);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/customers/${customer.id}/quotes`, { products: f.products.map((p) => ({ odoo_id: p.odoo_id, qty: Number(p.qty) || 1 })), validity_days: f.validity_days, note: f.note });
      toast.success(`${data.name} made in Odoo — waiting for the Manager's approval`); onDone(); onClose();
    } catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Quote for {customer.name}</DialogTitle>
          <DialogDescription className="text-zinc-500">Made in Odoo. The Manager approves it before it can go to the customer.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2 min-w-0">
          <ProductPicker value={f.products} onChange={(v) => setF({ ...f, products: v })} testid="quote-products" />
          <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Valid for (days)</span>
            <input type="number" min={1} max={365} className={field} value={f.validity_days} onChange={(e) => setF({ ...f, validity_days: Number(e.target.value) })} /></label>
          <textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Note on the quote (optional)" />
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primary} disabled={busy || !f.products.length} data-testid="quote-save"><Check className="w-4 h-4" />Make quote</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Quotes({ customerId, customer }) {
  const [rows, setRows] = useState(null);
  const [make, setMake] = useState(false);
  const [open, setOpen] = useState(null);
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const load = useCallback(() => api.get(`/customers/${customerId}/quotes`).then(({ data }) => setRows(data.quotes)).catch(() => setRows([])), [customerId]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if ((m.t?.startsWith('quote.') && m.customer_id === customerId) || m.t === 'odoo.synced') load(); }, [load, customerId]));
  if (!rows) return <div className={`${card} h-40 clara-skel`} />;
  const words = q.trim().toLowerCase();
  const shown = rows.filter((x) => view === 'all' || x.state === view)
    .filter((x) => !words || [x.name, x.created_by, eur(x.amount), ...(x.lines || []).map((l) => l.name)].join(' ').toLowerCase().includes(words));
  return (
    <div className={card} data-testid="quotes">
      <div className="flex items-center mb-2"><p className="flex items-center gap-2 text-[14px] font-semibold text-zinc-900 flex-1">Quotes<BrandMark brand="odoo-word" className="h-3.5 w-auto" /></p>
        {customer?.odoo_partner_id && <button type="button" className={softBtn} onClick={() => setMake(true)} data-testid="quote-new"><Plus className="w-4 h-4" />Quote</button>}</div>
      {customer && <NewQuote customer={customer} open={make} onClose={() => setMake(false)} onDone={load} />}
      <QuoteDialog id={open} onClose={() => setOpen(null)} onChanged={load} />
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-1">
          {[['all', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['signed', 'Signed'], ['cancelled', 'Cancelled']].map(([k, l]) => {
            const n = k === 'all' ? rows.length : rows.filter((x) => x.state === k).length;
            return (n > 0 || view === k) && <button key={k} type="button" onClick={() => setView(k)} className={chip(view === k)} data-testid={`quotes-${k}`}>{l} <span className="opacity-60">{n}</span></button>;
          })}
          <SearchBox value={q} onChange={setQ} placeholder="Number, product or amount" testid="quotes-search" />
        </div>
      )}
      {shown.length === 0 && <p className="text-[13px] text-zinc-400 py-2">{rows.length === 0 ? 'No quotes yet.' : 'No quotes match.'}</p>}
      <ul className="divide-y divide-zinc-100">
        {shown.map((q) => {
          const st = QSTATE[q.state] || QSTATE.draft;
          return (
            <li key={q.id} className="py-3 cursor-pointer hover:bg-zinc-50 rounded-xl px-1 -mx-1" role="button" tabIndex={0} data-testid={`quote-row-${q.id}`}
              onClick={(e) => { if (!e.target.closest('a,button,input,textarea')) setOpen(q.id); }} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen(q.id)}>
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono text-[12.5px] text-zinc-700">{q.name}</span>
                <span className="flex-1 min-w-[160px] text-[12.5px] text-zinc-500 truncate">{(q.lines || []).map((l) => `${l.qty} × ${l.name}`).join(', ')}</span>
                <span className="text-[13px] tabular-nums text-zinc-900">{eur(q.amount)}</span>
                <Pill tone={st[1]}>{st[0]}</Pill>
                <ApprovalPill q={q} />
                <QuoteActions q={q} onDone={load} />
                <a href={`https://koodh.odoo.com/odoo/sales/${q.odoo_id}`} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[#5f6ca3] hover:underline inline-flex items-center gap-1">Odoo<ExternalLink className="w-3 h-3" /></a>
              </div>
              <p className="text-[11.5px] text-zinc-400 mt-0.5">
                Made {q.from_odoo ? day(q.created_at) : ago(q.created_at)} by {q.created_by}{q.sent_at ? ` · sent ${ago(q.sent_at)}` : ''}{q.validity ? ` · valid until ${q.validity}` : ''}
                {q.signed_by ? ` · signed by ${q.signed_by}${q.signed_on ? ` on ${day(q.signed_on)}` : ''}` : ''}
              </p>
              {q.sent_unapproved && <p className="mt-1 text-[12px] text-red-600">Sent from Odoo without the Manager's approval.</p>}
              {q.approval?.reason && q.approval.state === 'pending' && <p className="mt-1 text-[12px] text-amber-700">{q.approval.reason}</p>}
              {(q.files || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{q.files.map((f) => <FileChip key={f.id} f={f} signed={f.kind === 'signed_pdf'} />)}</div>}
              {(q.messages || []).length > 0 && <p className="mt-1.5 text-[12px] text-zinc-500">{q.messages.length} {q.messages.length === 1 ? 'reply' : 'replies'} from the customer, under Conversation.</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* The invoice line's own text without the repeated "[CODE] product" line: e.g. "3 Maanden 25-07-2026 t/m 30-09-2026". */
const lineNote = (l) => {
  if (!l.product || !l.name || l.name === l.product) return '';
  return l.name.split('\n').map((x) => x.trim()).filter((x) => x && !/^\[[^\]]+\]/.test(x) && x !== l.product).join(' · ');
};
const vatShort = (taxes) => (taxes || []).map((x) => (String(x).match(/\d+(?:[.,]\d+)?\s*%/) || [x])[0].replace(/\s/g, '')).join(', ') || '—';

function InvoiceDialog({ id, onClose }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  useEffect(() => {
    if (!id) return;
    setD(null); setErr('');
    api.get(`/invoices/${id}`).then(({ data }) => setD(data)).catch((e) => setErr(errText(e)));
  }, [id]);
  const openPdf = async () => {
    setPdfBusy(true);
    const w = window.open('', '_blank');
    try {
      const { data } = await api.get(`/invoices/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      if (w) w.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (w) w.close();
      let msg = 'No PDF for this invoice';
      try { msg = JSON.parse(await e.response.data.text()).detail || msg; } catch { /* keep the default */ }
      toast.error(msg);
    } finally { setPdfBusy(false); }
  };
  const products = (d?.lines || []).filter((l) => l.kind === 'product');
  const paidAll = d && d.open <= 0;
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-3xl max-h-[88vh] rounded-[28px] p-0 flex flex-col overflow-hidden" data-testid="invoice-dialog">
        <DialogHeader className="px-6 pt-6 pb-3 shrink-0">
          <DialogTitle className="font-display text-xl flex items-center gap-2 flex-wrap pr-8">
            <BrandMark brand="odoo" className="w-4 h-4" />{d?.number || 'Invoice'}
            {d && (d.kind === 'refund' ? <Pill>Credit note</Pill> : paidAll ? <Pill tone="green">Paid</Pill> : (d.days_late || 0) > 0 ? <Pill tone="red">{eur(d.open)} · {d.days_late} d late</Pill> : <Pill tone="blue">{eur(d.open)} due {d.due}</Pill>)}
          </DialogTitle>
          <DialogDescription className="text-zinc-500">
            {d ? `${d.partner_name} · ${d.date || ''}${d.due ? ` · due ${d.due}` : ''}${d.origin ? ` · ${d.origin}` : ''}` : 'Reading from Odoo…'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-2">
          {err && <p className="text-[13px] text-red-600">{err}</p>}
          {!d && !err && <div className="h-40 rounded-2xl clara-skel" />}
          {d && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-zinc-50 vdc-soft-panel overflow-hidden">
                <table className="w-full table-fixed text-[13px]">
                  <colgroup><col /><col className="w-[52px]" /><col className="w-[96px]" /><col className="w-[60px]" /><col className="w-[104px]" /></colgroup>
                  <thead><tr className="text-[11.5px] text-zinc-500 text-left">
                    <th className="px-4 py-2.5 font-medium">Product</th><th className="px-2 py-2.5 font-medium text-right">Qty</th>
                    <th className="px-2 py-2.5 font-medium text-right">Price</th><th className="px-2 py-2.5 font-medium text-right">VAT</th><th className="px-4 py-2.5 font-medium text-right">Amount</th>
                  </tr></thead>
                  <tbody className="divide-y divide-zinc-100">
                    {d.lines.map((l, i) => (l.kind !== 'product' ? (
                      <tr key={i}><td colSpan={5} className={`px-4 py-2 text-[12px] ${l.kind === 'line_section' ? 'font-semibold text-zinc-800' : 'text-zinc-500 italic'}`}>{l.name}</td></tr>
                    ) : (
                      <tr key={i} className="bg-white align-top">
                        <td className="px-4 py-2.5 min-w-0">
                          <span className="block text-zinc-900 font-medium truncate" title={l.product || l.name}>{shortName(l.product || l.name)}</span>
                          {lineNote(l) && <span className="block text-[11.5px] text-zinc-500 truncate" title={l.name}>{lineNote(l)}</span>}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{l.qty}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(l.price)}{l.discount ? <span className="block text-[11px] text-zinc-500">−{l.discount}%</span> : null}</td>
                        <td className="px-2 py-2.5 text-right text-[12px] text-zinc-500 whitespace-nowrap" title={l.taxes.join(', ')}>{vatShort(l.taxes)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(l.subtotal)}</td>
                      </tr>
                    )))}
                    {products.length === 0 && <tr><td colSpan={5} className="px-4 py-3 text-zinc-500">No product lines.</td></tr>}
                  </tbody>
                </table>
                <div className="px-4 py-3 text-[13px] space-y-1 border-t border-zinc-200 bg-white">
                  <div className="flex justify-between text-zinc-500"><span>Excl. VAT</span><span className="tabular-nums">{eur(d.untaxed)}</span></div>
                  <div className="flex justify-between text-zinc-500"><span>VAT</span><span className="tabular-nums">{eur(d.tax)}</span></div>
                  <div className="flex justify-between font-semibold text-zinc-900 pt-1"><span>Total</span><span className="tabular-nums">{eur(d.total)}</span></div>
                </div>
              </div>
              <div>
                <p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Payments</p>
                {d.payments.length === 0 ? <p className="text-[13px] text-zinc-500 px-1">{paidAll ? 'Marked as paid in Odoo.' : 'Nothing paid yet.'}</p> : (
                  <ul className="rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100" data-testid="invoice-payments">
                    {d.payments.map((p, i) => (
                      <li key={i} className="px-4 py-2.5 grid grid-cols-[92px_1fr_auto] items-center gap-3 text-[13px]">
                        <span className="text-zinc-500 tabular-nums">{p.date}</span>
                        <span className="min-w-0 truncate" title={[p.journal, p.method, p.ref].filter(Boolean).join(' · ')}>{p.journal}{p.method ? ` · ${p.method}` : ''}{p.ref ? <span className="text-zinc-400"> · {p.ref}</span> : null}</span>
                        <span className="tabular-nums text-emerald-700">{eur(p.amount)}</span>
                      </li>
                    ))}
                    <li className="px-4 py-2.5 flex justify-between text-[13px] font-medium"><span>{paidAll ? 'Fully paid' : 'Still open'}</span><span className="tabular-nums">{eur(d.open)}</span></li>
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="shrink-0 px-6 py-4 flex justify-end gap-2 border-t border-zinc-100">
          <button type="button" className={softBtn} onClick={onClose}>Close</button>
          <PrintButton kind="invoice" id={id} name={d?.number} disabled={!d} />
          <button type="button" className={primary} onClick={openPdf} disabled={pdfBusy || !d} data-testid="invoice-pdf"><Download className="w-4 h-4" />{pdfBusy ? 'Getting PDF…' : 'Open PDF'}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* One quote with everything on it: lines, VAT, totals and terms live from Odoo, plus approval, replies, files and invoices. */
export function QuoteDialog({ id, onClose, onChanged }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [inv, setInv] = useState(null);
  const load = useCallback(() => {
    if (!id) return;
    setErr('');
    api.get(`/quotes/${id}`).then(({ data }) => setD(data)).catch((e) => setErr(errText(e)));
  }, [id]);
  useEffect(() => { setD(null); load(); }, [load]);
  const openPdf = async () => {
    setPdfBusy(true);
    const w = window.open('', '_blank');
    try {
      const { data } = await api.get(`/quotes/${id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
      if (w) w.location.href = url; else window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      if (w) w.close();
      let msg = 'No PDF for this quote';
      try { msg = JSON.parse(await e.response.data.text()).detail || msg; } catch { /* keep the default */ }
      toast.error(msg);
    } finally { setPdfBusy(false); }
  };
  const st = d ? (QSTATE[d.state] || QSTATE.draft) : null;
  const products = (d?.lines || []).filter((l) => l.kind === 'product');
  const a = d?.approval || {};
  const facts = d ? [
    ['Date', d.date ? day(d.date) : (d.from_odoo ? day(d.created_at) : ago(d.created_at))],
    ['Valid until', d.validity ? day(d.validity) : ''],
    ['Made by', d.created_by],
    ['Salesperson', d.salesperson],
    ['Payment terms', d.payment_terms],
    ['Customer reference', d.ref],
    ['Subscription', d.subscription ? [d.plan, d.next_invoice ? `next invoice ${day(d.next_invoice)}` : ''].filter(Boolean).join(' · ') || 'Yes' : ''],
    ['Sent', d.sent_at ? ago(d.sent_at) : ''],
    ['Signed', d.signed_by ? `${d.signed_by}${d.signed_on ? ` on ${day(d.signed_on)}` : ''}` : ''],
    ['Approval', a.state ? `${a.state === 'approved' ? 'Approved' : a.state === 'refused' ? 'Refused' : 'Waiting for the Manager'}${a.by ? ` by ${a.by}` : ''}${a.at ? ` · ${ago(a.at)}` : ''}${a.comment ? ` — ${a.comment}` : ''}` : (d.from_odoo ? 'Made in Odoo' : '')],
  ].filter(([, v]) => v) : [];
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 w-[calc(100vw-2rem)] max-w-3xl max-h-[88vh] rounded-[28px] p-0 flex flex-col overflow-hidden" data-testid="quote-dialog">
        <DialogHeader className="px-6 pt-6 pb-3 shrink-0">
          <DialogTitle className="font-display text-xl flex items-center gap-2 flex-wrap pr-8">
            <BrandMark brand="odoo" className="w-4 h-4" />{d?.name || 'Quote'}
            {st && <Pill tone={st[1]}>{st[0]}</Pill>}
            {d && <ApprovalPill q={d} />}
          </DialogTitle>
          <DialogDescription className="text-zinc-500">{d ? `${d.customer_name || ''} · ${eur(d.total ?? d.amount)} incl. VAT` : 'Reading from Odoo…'}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-2">
          {err && <p className="text-[13px] text-red-600">{err}</p>}
          {!d && !err && <div className="h-40 rounded-2xl clara-skel" />}
          {d && (
            <div className="space-y-5">
              {d.error && <p className="text-[12.5px] text-amber-700 px-1">Odoo didn't answer ({d.error}) — showing what Noxdock keeps.</p>}
              {d.sent_unapproved && <p className="text-[12.5px] text-red-600 px-1">Sent from Odoo without the Manager's approval.</p>}
              {a.reason && a.state === 'pending' && <p className="text-[12.5px] text-amber-700 px-1">{a.reason}</p>}
              <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-2 rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-3 text-[13px]" data-testid="quote-facts">
                {facts.map(([k, v]) => (
                  <div key={k} className="min-w-0"><dt className="text-[11.5px] text-zinc-500">{k}</dt><dd className="text-zinc-900 break-words">{v}</dd></div>
                ))}
              </dl>
              <div className="rounded-2xl bg-zinc-50 vdc-soft-panel overflow-hidden">
                <table className="w-full table-fixed text-[13px]">
                  <colgroup><col /><col className="w-[52px]" /><col className="w-[96px]" /><col className="w-[60px]" /><col className="w-[104px]" /></colgroup>
                  <thead><tr className="text-[11.5px] text-zinc-500 text-left">
                    <th className="px-4 py-2.5 font-medium">Product</th><th className="px-2 py-2.5 font-medium text-right">Qty</th>
                    <th className="px-2 py-2.5 font-medium text-right">Price</th><th className="px-2 py-2.5 font-medium text-right">VAT</th><th className="px-4 py-2.5 font-medium text-right">Amount</th>
                  </tr></thead>
                  <tbody className="divide-y divide-zinc-100">
                    {d.live ? d.lines.map((l, i) => (l.kind !== 'product' ? (
                      <tr key={i}><td colSpan={5} className={`px-4 py-2 text-[12px] ${l.kind === 'line_section' ? 'font-semibold text-zinc-800' : 'text-zinc-500 italic'}`}>{l.name}</td></tr>
                    ) : (
                      <tr key={i} className="bg-white align-top">
                        <td className="px-4 py-2.5 min-w-0">
                          <span className="block text-zinc-900 font-medium truncate" title={l.product || l.name}>{shortName(l.product || l.name)}</span>
                          {lineNote(l) && <span className="block text-[11.5px] text-zinc-500 truncate" title={l.name}>{lineNote(l)}</span>}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{l.qty}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(l.price)}{l.discount ? <span className="block text-[11px] text-zinc-500">−{l.discount}%</span> : null}</td>
                        <td className="px-2 py-2.5 text-right text-[12px] text-zinc-500 whitespace-nowrap" title={l.taxes.join(', ')}>{vatShort(l.taxes)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(l.subtotal)}</td>
                      </tr>
                    ))) : (d.lines || []).map((l, i) => (
                      <tr key={i} className="bg-white"><td className="px-4 py-2.5 truncate">{shortName(l.name)}</td><td className="px-2 py-2.5 text-right tabular-nums">{l.qty}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums">{l.price != null ? eur(l.price) : '—'}</td><td className="px-2 py-2.5" /><td className="px-4 py-2.5" /></tr>
                    ))}
                    {d.live && products.length === 0 && <tr><td colSpan={5} className="px-4 py-3 text-zinc-500">No product lines.</td></tr>}
                  </tbody>
                </table>
                <div className="px-4 py-3 text-[13px] space-y-1 border-t border-zinc-200 bg-white">
                  {d.untaxed != null && <div className="flex justify-between text-zinc-500"><span>Excl. VAT</span><span className="tabular-nums">{eur(d.untaxed)}</span></div>}
                  {d.tax != null && <div className="flex justify-between text-zinc-500"><span>VAT</span><span className="tabular-nums">{eur(d.tax)}</span></div>}
                  <div className="flex justify-between font-semibold text-zinc-900 pt-1"><span>Total</span><span className="tabular-nums">{eur(d.total ?? d.amount)}</span></div>
                </div>
              </div>
              {d.note && <div><p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Terms and notes</p><p className="text-[13px] text-zinc-700 whitespace-pre-line px-1">{d.note}</p></div>}
              {(d.invoices || []).length > 0 && (
                <div><p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Invoices from this quote</p>
                  <ul className="rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100">
                    {d.invoices.map((i) => (
                      <li key={i.odoo_id} role="button" tabIndex={0} onClick={() => setInv(i.odoo_id)} onKeyDown={(e) => e.key === 'Enter' && setInv(i.odoo_id)}
                        className="px-4 py-2.5 flex items-center gap-3 text-[13px] cursor-pointer hover:bg-white">
                        <span className="font-mono text-[12px] text-zinc-600">{i.number}</span><span className="text-zinc-500">{i.date || ''}</span>
                        <span className="flex-1 text-right tabular-nums">{eur(i.total)}</span>
                        {i.open <= 0 ? <Pill tone="green">Paid</Pill> : <Pill tone="blue">{eur(i.open)} open</Pill>}
                      </li>
                    ))}
                  </ul></div>
              )}
              {(d.deliveries || []).length > 0 && (
                <div><p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Delivery slips</p>
                  <ul className="rounded-2xl bg-zinc-50 vdc-soft-panel divide-y divide-zinc-100" data-testid="deliveries">
                    {d.deliveries.map((x) => (
                      <li key={x.odoo_id} className="pl-4 pr-2 py-1.5 flex items-center gap-3 text-[13px]">
                        <span className="font-mono text-[12px] text-zinc-600">{x.name}</span><span className="flex-1 text-zinc-500">{x.date}</span>
                        {x.done ? <Pill tone="green">Delivered</Pill> : <Pill tone="blue">Planned</Pill>}
                        <a href={`/api/deliveries/${x.odoo_id}/pdf`} target="_blank" rel="noopener noreferrer" className="text-[12px] text-[#5f6ca3] hover:underline">Open PDF</a>
                        <PrintButton small kind="delivery" id={x.odoo_id} name={x.name} />
                      </li>
                    ))}
                  </ul></div>
              )}
              {(d.files || []).length > 0 && (
                <div><p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Files</p>
                  <div className="flex flex-wrap gap-1.5">{d.files.map((f) => <FileChip key={f.id} f={f} signed={f.kind === 'signed_pdf'} />)}</div></div>
              )}
              {(d.messages || []).length > 0 && (
                <div><p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Replies from the customer</p>
                  <ul className="space-y-2">
                    {d.messages.map((m, i) => (
                      <li key={m.odoo_id || i} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-2.5">
                        <p className="text-[11.5px] text-zinc-500">{m.author}{m.at ? ` · ${ago(m.at)}` : ''}</p>
                        <p className="text-[13px] text-zinc-800 whitespace-pre-line break-words">{m.text}</p>
                        {(m.files || []).length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{m.files.map((f) => <FileChip key={f.id} f={f} />)}</div>}
                      </li>
                    ))}
                  </ul></div>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 px-6 py-4 flex items-center justify-end gap-2 border-t border-zinc-100 flex-wrap">
          {d && <span className="mr-auto"><QuoteActions q={d} onDone={() => { load(); onChanged?.(); }} /></span>}
          {d?.odoo_id && <a href={`https://koodh.odoo.com/odoo/sales/${d.odoo_id}`} target="_blank" rel="noopener noreferrer" className={softBtn}>Odoo<ExternalLink className="w-3.5 h-3.5" /></a>}
          <button type="button" className={softBtn} onClick={onClose}>Close</button>
          <PrintButton kind="quote" id={id} name={d?.name} disabled={!d?.odoo_id} />
          <button type="button" className={primary} onClick={openPdf} disabled={pdfBusy || !d?.odoo_id} data-testid="quote-pdf"><Download className="w-4 h-4" />{pdfBusy ? 'Getting PDF…' : 'Open PDF'}</button>
        </div>
        <InvoiceDialog id={inv} onClose={() => setInv(null)} />
      </DialogContent>
    </Dialog>
  );
}

export function InvoiceList({ rows, showCustomer = false }) {
  const [open, setOpen] = useState(null);
  return (
    <>
      <ul className="divide-y divide-zinc-100">
        {rows.map((i) => (
          <li key={i.odoo_id} onClick={() => setOpen(i.odoo_id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(i.odoo_id)}
            className="py-2.5 flex items-center gap-x-3 gap-y-1 text-[13px] flex-wrap cursor-pointer hover:bg-zinc-50 rounded-xl px-1 -mx-1" data-testid={`invoice-${i.odoo_id}`}>
            <span className="font-mono text-[12px] text-zinc-500 w-[120px] shrink-0">{i.number}</span>
            {showCustomer && (i.customer_id ? <Link to={`/customers/${i.customer_id}`} onClick={(e) => e.stopPropagation()} className="flex-1 min-w-[120px] truncate text-zinc-900 hover:text-[#5f6ca3]">{i.partner_name}</Link> : <span className="flex-1 min-w-[120px] truncate text-zinc-700">{i.partner_name}</span>)}
            <span className="text-zinc-500 shrink-0">{i.date || ''}</span>
            <span className={`${showCustomer ? 'w-[110px]' : 'flex-1'} shrink-0 text-right tabular-nums`}>{eur(i.total)}</span>
            <span className={`${showCustomer ? 'w-[160px]' : ''} shrink-0 text-right ml-auto`}>
              {i.kind === 'refund' ? <Pill>Credit note</Pill> : i.open <= 0 ? <Pill tone="green">Paid</Pill> : (i.days_late || 0) > 0 ? <Pill tone="red">{eur(i.open)} · {i.days_late} d late</Pill> : <Pill tone="blue">{eur(i.open)} due {i.due}</Pill>}
            </span>
          </li>
        ))}
      </ul>
      <InvoiceDialog id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function ToApprove() {
  const { staff } = useAuth();
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => (staff?.manager ? api.get('/quotes', { params: { approval: 'pending' } }).then(({ data }) => setRows(data.quotes)).catch(() => {}) : Promise.resolve()), [staff?.manager]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (m.t?.startsWith('quote.')) load(); }, [load]));
  if (!staff?.manager || rows.length === 0) return null;
  return (
    <div className={`${card} mb-5 ring-1 ring-amber-200`} data-testid="to-approve">
      <p className="text-[14px] font-semibold text-zinc-900 mb-1">Waiting for your approval</p>
      <p className="text-[12px] text-zinc-500 mb-2">Every quote needs the Manager's OK before it can go to a customer.</p>
      <ul className="divide-y divide-zinc-100">
        {rows.map((q) => (
          <li key={q.id} className="py-2.5 flex items-center gap-3 flex-wrap cursor-pointer hover:bg-zinc-50 rounded-xl px-1 -mx-1" role="button" tabIndex={0}
            onClick={(e) => { if (!e.target.closest('a,button,input,textarea')) setOpen(q.id); }} onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen(q.id)}>
            <span className="font-mono text-[12.5px] text-zinc-700">{q.name}</span>
            <Link to={`/customers/${q.customer_id}`} className="text-[13px] font-medium text-zinc-900 hover:text-[#5f6ca3]">{q.customer_name}</Link>
            <span className="flex-1 min-w-[160px] text-[12px] text-zinc-500 truncate">{q.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')} · by {q.created_by}{q.approval?.reason ? ` · ${q.approval.reason}` : ''}</span>
            <span className="text-[13px] tabular-nums">{eur(q.amount)}</span>
            <QuoteActions q={q} onDone={load} />
          </li>
        ))}
      </ul>
      <QuoteDialog id={open} onClose={() => setOpen(null)} onChanged={load} />
    </div>
  );
}

export default function CustomersPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(null);
  const load = useCallback(() => api.get('/customers', { params: { q } }).then(({ data }) => setRows(data.customers)).catch(() => {}), [q]);
  useLive(useCallback((m) => { if (m.t === 'odoo.synced') load(); }, [load]));
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const [params] = useSearchParams();
  const keep = ['invoices', 'quotes', 'subscriptions', 'domains'].includes(params.get('tab')) ? `?tab=${params.get('tab')}` : '';   // next customer, same tab
  const [only, setOnly] = useState('');
  const shown = (rows || []).filter((c) => !only || (only === 'sub' ? (c.services || []).some((s) => s.noxdock_sub) : c.payment?.state === only));
  return (
    <div data-testid="customers-page">
      <PageHeader title="Customers" subtitle="Koodh's customers — also in Odoo — with their platforms, services and invoices."
        actions={<button type="button" className={primary} onClick={() => setNewOpen({ ...blank })} data-testid="customer-new"><Plus className="w-4 h-4" />Customer</button>} />
      <ToApprove />
      <div className="grid grid-cols-[minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
        <div className={`${card} p-3`}>
          <div className="relative px-1.5 pt-1.5 pb-2"><Search className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, e-mail, site, invoice or quote" className={`${field} pl-10`} data-testid="customers-search" /></div>
          <div className="flex gap-1.5 px-1.5 pb-2 flex-wrap">{[['', 'All'], ['late', 'Late'], ['open', 'Open'], ['sub', 'Subscription']].map(([k, l]) => <button key={k} type="button" onClick={() => setOnly(k)} className={chip(only === k)} data-testid={`customers-${k || 'all'}`}>{l}</button>)}</div>
          {!rows ? <div className="h-40 rounded-2xl clara-skel" /> : shown.length === 0 ? <Empty icon={Users} title={q || only ? 'No customers match.' : 'No customers yet.'} /> : (
            <ul>
              {shown.map((c) => {
                const pay = PAY[c.payment?.state];
                return (
                  <li key={c.id}><button type="button" onClick={() => navigate(`/customers/${c.id}${keep}`)} className={`w-full text-left px-3 py-2.5 rounded-2xl hover:bg-zinc-50 ${c.id === id ? 'bg-zinc-100' : ''}`}>
                    <span className="flex items-center gap-2"><span className="flex-1 min-w-0 truncate text-[13.5px] font-medium text-zinc-900">{c.name}</span>{!c.kind && <Pill tone="amber">Type missing</Pill>}
                      {pay && (pay[0] === 'Paid' ? <span className="text-emerald-600 inline-flex" title="Everything is paid"><Check className="w-4 h-4" aria-label="Paid" /></span> : <Pill tone={pay[1]}>{pay[0]}</Pill>)}</span>
                    <span className="block text-[12px] text-zinc-500 truncate">{[KIND[c.kind], ((n) => n > 0 && `${n} ${n === 1 ? 'service' : 'services'}`)((c.services || []).filter((s) => s.status === 'active').length), (c.platforms || []).map((p) => p.tenant_name).join(', ')].filter(Boolean).join(' · ')}</span>
                  </button></li>
                );
              })}
            </ul>
          )}
        </div>
        {id ? <Detail id={id} /> : <div className={`${card} text-center py-16`}><Users className="w-8 h-8 text-zinc-300 mx-auto mb-2" /><p className="text-[13px] text-zinc-400">Pick a customer, or make a new one — it appears in Odoo too.</p>
          <a className="inline-flex items-center gap-1 mt-2 text-[12.5px] text-[#5f6ca3] hover:underline" href="https://koodh.odoo.com/odoo/contacts" target="_blank" rel="noopener noreferrer"><BrandMark brand="odoo" className="w-3.5 h-3.5" />Contacts in Odoo <ExternalLink className="w-3 h-3" /></a></div>}
      </div>
      <CustomerForm value={newOpen} onClose={() => setNewOpen(null)} onSaved={(c) => { load(); navigate(`/customers/${c.id}`); }} />
    </div>
  );
}
