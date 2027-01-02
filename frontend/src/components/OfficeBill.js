import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { useConfirm } from './ConfirmDialog';
import { field, primary, softBtn } from './bits';
import { api, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { AlertTriangle, Check, ChevronLeft, Clock, Loader2, Play, Receipt, Send, Users, X } from '../lib/icons';

/* Work for a customer: first a price (an estimate of the time of a person, times the price per hour in Odoo), then a quote or an invoice,
   and only then the agent starts (backend/office_bill.py). Nothing is sent before you saw the total of Odoo and pressed Send. */
const euro = (v) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(v || 0);
const long = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
const spent = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : `${Math.round(s / 60)} minutes`);
const label = 'block text-[12px] font-medium text-zinc-500 mb-1.5 px-1';
const WARN = 'Discuss it with the customer first, and make a quote.';
const plainText = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/* The customer whose name is in the text. The longest name wins; short ones would be found in ordinary words. */
const named = (text, list) => {
  const t = ` ${plainText(text).replace(/[^a-z0-9&]+/g, ' ')} `;
  return list.filter((c) => { const n = plainText(c.name).replace(/[^a-z0-9&]+/g, ' ').trim(); return n.length > 3 && t.includes(` ${n} `); }).sort((a, b) => b.name.length - a.name.length)[0];
};

export function useCustomers(active) {
  const [list, setList] = useState([]);
  useEffect(() => { if (active) api.get('/ai/bills/customers').then(({ data }) => setList(data.customers)).catch(() => {}); }, [active]);
  return list;
}

export function PickCustomer({ list, onPick }) {
  const [q, setQ] = useState('');
  const found = useMemo(() => list.filter((c) => plainText(`${c.name} ${c.email || ''}`).includes(plainText(q.trim()))).slice(0, 40), [list, q]);
  return (
    <div data-testid="pick-customer">
      <input autoFocus className={field} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) onPick(found[0]); } }} placeholder="Search a customer" aria-label="Search a customer" data-testid="pick-search" />
      <ul className="mt-1.5 max-h-[34vh] overflow-y-auto">{found.map((c) => (
        <li key={c.id}><button type="button" className="w-full min-h-[44px] px-3 py-1.5 rounded-xl text-left hover:bg-zinc-100" onClick={() => onPick(c)} data-testid="pick-one"><span className="block text-[13px] text-zinc-900 truncate">{c.name}</span>{c.email && <span className="block text-[11.5px] text-zinc-500 truncate">{c.email}</span>}</button></li>))}
        {!found.length && <li className="px-3 py-3 text-[13px] text-zinc-500">No customer found.</li>}</ul>
    </div>);
}

/* Above the text, always: is this for a customer? `value`: the customer, null: not chosen, false: not for a customer. */
export function ForCustomer({ text, list, value, onChange, onPick, className = '' }) {
  const guess = value === null ? named(text, list) : null;
  const tone = value || guess ? 'bg-amber-50 text-amber-900 border-amber-200' : 'text-zinc-500 border-zinc-100';
  return (
    <div className={`pl-4 pr-1.5 py-1 min-h-[44px] flex items-center gap-2 text-[12.5px] border-b ${tone} ${className}`} role="status" data-testid="for-customer">
      {value || guess ? <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" /> : <Users className="w-4 h-4 shrink-0" />}
      <span className="flex-1 min-w-0">{value ? <>For <strong className="font-semibold">{value.name}</strong>. {WARN} The agent starts after that.</> : guess ? <>Is this for <strong className="font-semibold">{guess.name}</strong>? {WARN}</> : <>For a customer? {WARN}</>}</span>
      {guess && <button type="button" className="h-9 px-3 rounded-full bg-white clara-soft font-medium text-zinc-800 shrink-0" onClick={() => onChange(guess)} data-testid="for-yes">Yes</button>}
      {guess && <button type="button" className="h-9 px-3 rounded-full hover:bg-amber-100 shrink-0" onClick={() => onChange(false)} data-testid="for-no">No</button>}
      {!value && !guess && list.length > 0 && <button type="button" className="h-9 px-3 rounded-full hover:bg-zinc-100 font-medium text-zinc-700 shrink-0" onClick={onPick} data-testid="for-pick">Choose</button>}
      {value && <button type="button" className="w-9 h-9 rounded-full inline-flex items-center justify-center hover:bg-amber-100 shrink-0" onClick={() => onChange(false)} title="Not for a customer" aria-label="Not for a customer" data-testid="for-off"><X className="w-4 h-4" /></button>}
    </div>);
}

/* The calculation. Step one: change what you want. Step two: what Odoo makes of it, and where it goes. */
export function BillDialog({ id, runId, onClose, onSent }) {
  const [b, setB] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState('');
  const [trouble, setTrouble] = useState('');
  const [look, setLook] = useState(false);
  const [pick, setPick] = useState(false);
  const customers = useCustomers(!!(id || runId));
  const take = useCallback((x) => {
    setB(x);
    setF({ customer_id: x.customer_id, customer_name: x.customer_name, kind: x.kind, hours: x.minutes ? String(Math.floor(x.minutes / 60)) : '', mins: x.minutes ? String(x.minutes % 60) : '', product: x.product || '', price: x.price ? String(x.price) : '', text: x.text || '' });
  }, []);
  const guess = useCallback(async (x) => {
    setBusy('guess'); setTrouble('');
    try { const { data } = await api.post(`/ai/bills/${x.id}/estimate`); take(data); } catch (e) { setTrouble(errText(e)); } finally { setBusy(''); }
  }, [take]);
  useEffect(() => {
    setB(null); setF(null); setLook(false); setPick(false); setTrouble('');
    if (!id && !runId) return undefined;
    let on = true;
    (id ? api.get(`/ai/bills/${id}`) : api.post(`/ai/bills/of-run/${runId}`)).then(({ data }) => { if (!on) return; take(data); setTrouble(data.error || ''); if (!data.minutes && data.status === 'draft') guess(data); if (data.doc && data.check) setLook(true); })
      .catch((e) => { toast.error(errText(e)); onClose(); });
    return () => { on = false; };
  }, [id, runId]);      // eslint-disable-line react-hooks/exhaustive-deps
  const minutes = f ? (Number(f.hours) || 0) * 60 + (Number(f.mins) || 0) : 0;
  const hours = Math.round((minutes / 60) * 100) / 100;
  const price = f ? Number(f.price) || 0 : 0;
  const set = (v) => setF((was) => ({ ...was, ...v }));
  const amount = (v) => { if (hours > 0 && Number(v) > 0) set({ price: (Number(v) / hours).toFixed(2) }); };
  const check = async (e) => {
    e.preventDefault(); setBusy('check'); setTrouble('');
    try { const { data } = await api.post(`/ai/bills/${b.id}/check`, { customer_id: f.customer_id, kind: f.kind, minutes, product: Number(f.product), price, text: f.text }); take(data); setLook(true); }
    catch (err) { setTrouble(errText(err)); } finally { setBusy(''); }
  };
  const send = async () => {
    setBusy('send'); setTrouble('');
    try {
      const { data } = await api.post(`/ai/bills/${b.id}/send`, { check: b.check.id });
      toast.success(data.status === 'manager' ? 'The quote waits for the Manager. Then it goes to the customer by itself' : `Sent to ${data.check.email}`);
      onSent(data); onClose();
    } catch (err) { const { data } = await api.get(`/ai/bills/${b.id}`).catch(() => ({})); if (data) { take(data); if (!data.check) setLook(false); } setTrouble(errText(err)); } finally { setBusy(''); }
  };
  const quote = f?.kind === 'quote';
  const num = (k, t, more) => <label className="flex-1 min-w-0"><span className={label}>{t}</span><input className={field} type="number" min="0" value={f[k]} onChange={(e) => set({ [k]: e.target.value })} {...more} data-testid={`bill-${k}`} /></label>;
  const ok = f?.customer_id && minutes > 0 && hours > 0 && f.product && price > 0 && f.text.trim().length > 2;
  const waits = b?.doc && quote && b.may && !b.may.approve;
  return (
    <Dialog open={!!(id || runId)} onOpenChange={(o) => !o && busy !== 'send' && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-xl rounded-[28px] p-6 max-h-[calc(100vh-100px)] overflow-y-auto" data-testid="bill-dialog">
        <DialogHeader><DialogTitle className="font-display text-xl">{look ? `Send the ${b?.kind}` : 'What does this cost?'}</DialogTitle>
          <DialogDescription className="text-zinc-500">{look ? 'This is what the customer gets. Nothing was sent yet.' : b?.run_id ? 'The work is done. Discuss the price with the customer before you send it.' : 'Discuss it with the customer first. The agent starts after the quote is signed, or after the invoice is sent.'}</DialogDescription></DialogHeader>
        {!f ? <div className="h-64 rounded-2xl clara-skel mt-2" /> : (<>
          {trouble && <p className="mt-2 rounded-2xl bg-red-50 px-4 py-3 text-[13px] text-red-700 flex gap-2.5" role="alert" data-testid="bill-trouble"><AlertTriangle className="w-[18px] h-[18px] shrink-0" />{trouble}</p>}
          {look && b.check ? (
            <div className="mt-2 space-y-4" data-testid="bill-check">
              <dl className="text-[14px] divide-y divide-zinc-100">
                {[['Customer', b.customer_name], ['E-mail', b.check.email], ['On the ' + b.kind, b.text], [`${b.check.hours} h × ${euro(b.price)}`, euro(b.check.untaxed)], ['VAT', euro(b.check.tax)]].map(([k, v]) => <div key={k} className="py-2.5 flex gap-4"><dt className="w-36 shrink-0 text-zinc-500">{k}</dt><dd className="flex-1 min-w-0 break-words text-zinc-900 whitespace-pre-wrap">{v}</dd></div>)}
                <div className="py-3 flex gap-4 items-baseline"><dt className="w-36 shrink-0 text-zinc-500">Total</dt><dd className="text-[22px] font-semibold tabular-nums" data-testid="bill-total">{euro(b.check.total)}</dd></div>
              </dl>
              {!b.may.approve && quote && <p className="text-[13px] text-zinc-600">The Manager approves the quote first. After that it goes to the customer by itself.</p>}
              <div className="flex gap-2">
                {!b.doc && <button type="button" className={softBtn} disabled={!!busy} onClick={() => setLook(false)} data-testid="bill-back"><ChevronLeft className="w-4 h-4" />Change</button>}<span className="flex-1" />
                <button type="button" className={primary} disabled={!!busy} onClick={send} data-testid="bill-send">{busy === 'send' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{waits || (!b.may.approve && quote) ? 'Give it to the Manager' : `Send ${quote ? 'quote' : 'invoice'} of ${euro(b.check.total)}`}</button></div>
            </div>
          ) : (
            <form onSubmit={check} className="mt-2 space-y-4">
              <div><span className={label}>Customer</span>
                {pick || !f.customer_id ? <PickCustomer list={customers} onPick={(c) => { set({ customer_id: c.id, customer_name: c.name }); setPick(false); }} />
                  : <div className="flex items-center gap-3 rounded-2xl bg-zinc-100 pl-4 pr-1 h-11 text-[14px]"><span className="flex-1 min-w-0 truncate" data-testid="bill-customer">{f.customer_name}</span><button type="button" className="h-9 px-3 rounded-full text-[13px] text-zinc-600 hover:bg-white" onClick={() => setPick(true)}>Change</button></div>}</div>
              <div className="rounded-2xl bg-zinc-50 p-4">
                <p className="flex items-center gap-2 text-[13.5px] font-medium text-zinc-900"><Clock className="w-4 h-4 text-zinc-500" />How long a person would work on this</p>
                {busy === 'guess' ? <p className="mt-2 h-[70px] flex items-center gap-2.5 text-[13px] text-zinc-600" data-testid="bill-guessing"><Loader2 className="w-4 h-4 animate-spin" />{b.agent_name} makes an estimate</p> : (<>
                  {b.why && <p className="mt-1 text-[13px] text-zinc-600" data-testid="bill-why">{b.agent_name}: about {long(b.minutes)}. {b.why}</p>}
                  <div className="mt-3 flex gap-2">{num('hours', 'Hours', { step: 1, max: 999 })}{num('mins', 'Minutes', { step: 1, max: 59 })}</div></>)}
                {b.worked != null && <p className="mt-2.5 text-[12.5px] text-zinc-500" data-testid="bill-worked">The agent itself was at work for {spent(b.worked)}.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="flex-[2] min-w-[180px]"><span className={label}>Price per hour, from Odoo</span>
                  <select className={field} value={f.product} onChange={(e) => { const p = b.rates.find((x) => x.odoo_id === Number(e.target.value)); set({ product: e.target.value, price: p ? String(p.price) : '' }); }} required data-testid="bill-product"><option value="" disabled>{b.rates.length ? 'Choose' : 'No product per hour in Odoo'}</option>{b.rates.map((p) => <option key={p.odoo_id} value={p.odoo_id}>{p.name} ({euro(p.price)})</option>)}</select></label>
                {num('price', '€ per hour', { step: '0.01', max: 10000, required: true })}
                <label className="flex-1 min-w-0"><span className={label}>€ without VAT</span><input key={`${hours}-${price}`} className={field} type="number" min="0" step="0.01" defaultValue={(hours * price).toFixed(2)} onBlur={(e) => e.target.value !== (hours * price).toFixed(2) && amount(e.target.value)} data-testid="bill-amount" /></label>
              </div>
              {!b.rates.length && <p className="text-[12.5px] text-amber-700 px-1">Add a product with the unit Hours in Odoo. Noxdock takes it over at the next sync.</p>}
              <label className="block"><span className={label}>What the customer reads</span><textarea className={`${field} h-auto py-3 min-h-[76px] resize-y`} value={f.text} onChange={(e) => set({ text: e.target.value })} maxLength={1000} required data-testid="bill-text" />
                <span className="block mt-1 px-1 text-[12px] text-zinc-500">Below it: “Vaste prijs voor deze opdracht, berekend op een geschatte tijd.”</span></label>
              <div><span className={label}>Send as</span>
                <div className="inline-flex p-1 rounded-full bg-zinc-100">{[['quote', 'Quote'], ['invoice', 'Invoice']].map(([k, l]) => <button key={k} type="button" className={`h-9 px-4 rounded-full text-[13px] font-medium disabled:opacity-40 ${f.kind === k ? 'bg-white clara-soft text-zinc-900' : 'text-zinc-500'}`} aria-pressed={f.kind === k} disabled={k === 'invoice' && !b.may.invoice} onClick={() => set({ kind: k })} title={k === 'invoice' && !b.may.invoice ? 'Only an admin sends an invoice' : undefined} data-testid={`bill-${k}`}>{l}</button>)}</div></div>
              <div className="flex justify-end"><button type="submit" className={primary} disabled={!ok || !!busy} data-testid="bill-next">{busy === 'check' && <Loader2 className="w-4 h-4 animate-spin" />}See the total with VAT</button></div>
            </form>)}
        </>)}
      </DialogContent>
    </Dialog>);
}

const STATE = { draft: 'No price yet', sending: 'Being sent', manager: 'Waits for the Manager', sent: 'Waits for the signature', ready: 'Can start', refused: 'Not accepted' };
/* Above the prompt: work that waits for its quote or invoice. */
export function Bills({ refresh, onOpen, onStarted }) {
  const [rows, setRows] = useState([]);
  const confirm = useConfirm();
  const load = useCallback(() => api.get('/ai/bills').then(({ data }) => setRows(data.bills)).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(() => !document.hidden && load(), 30000); return () => clearInterval(t); }, [load, refresh]);
  useLive(useCallback((m) => { if (m.t === 'office.bill') { load(); onStarted(); if (m.text) toast(m.text); } }, [load, onStarted]));
  const act = async (f) => { try { await f(); } catch (e) { toast.error(errText(e)); } finally { load(); } };
  const start = async (b) => {
    if (b.status === 'sent' && !(await confirm({ title: 'Start without a signature?', description: `${b.customer_name} didn't sign ${b.doc.name} yet. If they say no, the work is done and not paid.`, confirmLabel: 'Start anyway' }))) return;
    act(async () => { await api.post(`/ai/bills/${b.id}/start`); onStarted(); });
  };
  const away = async (b) => { if (await confirm({ title: 'Put this away?', description: `The work for ${b.customer_name || 'this customer'} isn't done.${b.doc ? ` ${b.doc.name} stays in Odoo.` : ''}`, confirmLabel: 'Put away' })) act(() => api.delete(`/ai/bills/${b.id}`)); };
  if (!rows.length) return null;
  return (
    <ul className="pointer-events-auto w-full max-w-[720px] lg:max-w-[clamp(440px,calc(100vw-800px),720px)] rounded-[24px] bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.2)] overflow-hidden divide-y divide-zinc-100" data-testid="office-bills">
      {rows.slice(0, 3).map((b) => (
        <li key={b.id} className="pl-4 pr-1.5 py-2 min-h-[56px] flex items-center gap-3">
          <Receipt className="w-5 h-5 shrink-0 text-zinc-500" />
          <span className="flex-1 min-w-0"><span className="block text-[13.5px] font-medium text-zinc-900 truncate">{b.title}</span>
            <span className={`block text-[12px] truncate ${b.error || b.status === 'refused' ? 'text-red-600' : 'text-zinc-500'}`} title={b.error || undefined}>{b.error || [b.customer_name, b.doc?.name, b.check && euro(b.check.total), STATE[b.status]].filter(Boolean).join(' · ')}</span></span>
          {b.status === 'draft' && <button type="button" className={`${primary} shrink-0`} onClick={() => onOpen(b.id)} data-testid="bill-open">{b.doc ? 'Look' : 'Make the price'}</button>}
          {b.status === 'sent' && !b.run_id && <button type="button" className={`${softBtn} shrink-0`} onClick={() => start(b)} data-testid="bill-start">Start anyway</button>}
          {b.status === 'ready' && <button type="button" className={`${primary} shrink-0`} onClick={() => start(b)} data-testid="bill-start"><Play className="w-4 h-4" />Start</button>}
          {b.status !== 'sending' && <button type="button" className="w-10 h-10 shrink-0 rounded-full inline-flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" onClick={() => away(b)} title="Put away" aria-label="Put away" data-testid="bill-away"><X className="w-4 h-4" /></button>}
        </li>))}
    </ul>);
}

/* Under a result: what the agent took, and the price of it. */
export function Charge({ r, onBill }) {
  if (r.status !== 'done') return null;
  const b = r.bill;
  if (b?.doc) return <span className="h-10 px-2 inline-flex items-center gap-1.5 text-[12.5px] text-zinc-500" data-testid="result-charged"><Check className="w-4 h-4 text-emerald-600" />{b.doc.name} for {b.customer_name}</span>;
  return <button type="button" className={softBtn} onClick={() => onBill({ run: r.id })} title={`The agent was at work for ${spent(r.worked || 0)}`} data-testid="result-bill"><Receipt className="w-4 h-4" />Send to Odoo</button>;
}
