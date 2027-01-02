import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api, errText, PLATFORM_LABEL } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { card, Pill } from './bits';
import BrandMark from './BrandMark';
import LateNotice from './LateInvoices';
import { AddressBook, Ticket, Receipt, Search, X, MessageCircle } from '../lib/icons';

/*
 * Which Koodh customer a ticket, chat or call belongs to — with what matters right away:
 * open / late invoices, services and products, open quotes, earlier tickets, unanswered messages.
 */
const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
const MATCH = { platform: 'by platform', email: 'by e-mail', domain: 'by company domain', manual: 'linked by hand' };
const SVC = { active: 'green', paused: 'amber', stopped: 'zinc' };
const cache = new Map();

export function useAccount(id) {
  const [s, setS] = useState(id ? cache.get(id) || null : null);
  const load = useCallback(() => {
    if (!id) return;
    api.get(`/accounts/${id}/summary`).then(({ data }) => { cache.set(id, data); setS(data); }).catch(() => {});
  }, [id]);
  useEffect(() => { setS(id ? cache.get(id) || null : null); load(); }, [id, load]);
  return [s, load];
}

/* One line: the customer and whether they are behind on payments (ringing cards, chat windows, the call bar). */
export function AccountLine({ account, dark = false }) {
  const [s] = useAccount(account?.id);
  if (!account?.id) return null;
  const late = s?.invoices?.late > 0;
  return (
    <span className={`inline-flex items-center gap-1.5 min-w-0 text-[11.5px] ${dark ? 'text-white/80' : 'text-zinc-600'}`} data-testid="account-line">
      <AddressBook className="w-3.5 h-3.5 shrink-0" /><span className="truncate font-medium">{account.name}</span>
      {late && <span className={`shrink-0 rounded-full px-1.5 ${dark ? 'bg-red-500/80 text-white' : 'bg-red-50 text-red-700'}`}>{eur(s.invoices.late)} late</span>}
      {!late && s?.invoices?.open > 0 && <span className={`shrink-0 ${dark ? 'text-white/60' : 'text-zinc-400'}`}>{eur(s.invoices.open)} open</span>}
    </span>
  );
}

/* The full card next to a ticket. */
export default function AccountCard({ ticket, onChanged }) {
  const { staff } = useAuth();
  const acc = ticket.account?.id ? ticket.account : null;
  const [s] = useAccount(acc?.id);
  const [pick, setPick] = useState(null);       // { q, rows }
  const mayLink = !staff?.pages || staff.pages.includes('customers');
  const link = async (customerId) => {
    try { await api.put(`/tickets/${ticket.id}/account`, { customer_id: customerId }); cache.clear(); setPick(null); onChanged?.(); toast.success(customerId ? 'Linked — next time Noxdock knows this address' : 'Unlinked'); }
    catch (e) { toast.error(errText(e)); }
  };
  const search = async (q) => {
    setPick({ q, rows: pick?.rows || null });
    try { const { data } = await api.get('/customers', { params: { q } }); setPick({ q, rows: data.customers.slice(0, 6) }); } catch { /* no access */ }
  };
  const picker = pick && (
    <div className="mt-2 rounded-2xl bg-zinc-50 vdc-soft-panel p-2">
      <div className="flex items-center gap-2"><Search className="w-3.5 h-3.5 text-zinc-400" />
        <input autoFocus value={pick.q} onChange={(e) => search(e.target.value)} placeholder="Search a customer" className="flex-1 h-8 bg-transparent text-[13px] outline-none" />
        <button type="button" onClick={() => setPick(null)} className="text-zinc-400"><X className="w-3.5 h-3.5" /></button></div>
      {(pick.rows || []).map((c) => <button key={c.id} type="button" onClick={() => link(c.id)} className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-white text-[13px]">{c.name}</button>)}
    </div>
  );
  if (!acc) {
    return (
      <div className={card} data-testid="account-card">
        <p className="text-[12px] font-medium text-zinc-400 mb-1">Koodh customer</p>
        <p className="text-[12.5px] text-zinc-500">Not recognised — no customer with this site, e-mail or company domain.</p>
        {mayLink && !pick && <button type="button" onClick={() => search('')} className="mt-2 text-[12.5px] text-[#5f6ca3] hover:underline" data-testid="account-link">Link to a customer</button>}
        {picker}
      </div>
    );
  }
  const inv = s?.invoices;
  return (
    <div className={card} data-testid="account-card">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[12px] font-medium text-zinc-400">Koodh customer <span className="text-zinc-300">· {MATCH[acc.match] || ''}</span></p>
          {s?.can_open ? <Link to={`/customers/${acc.id}`} className="block text-[15px] font-semibold text-zinc-900 hover:text-[#5f6ca3] truncate">{acc.name}</Link>
            : <p className="text-[15px] font-semibold text-zinc-900 truncate">{acc.name}</p>}
        </div>
        {mayLink && <button type="button" onClick={() => search('')} className="text-[11.5px] text-zinc-400 hover:text-[#5f6ca3]">Change</button>}
      </div>
      {picker}
      <LateNotice customerId={acc.id} className="mt-3" />
      {!s ? <div className="h-16 mt-2 rounded-2xl clara-skel" /> : <>
        {inv && (
          <div className="mt-3">
            <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-400 mb-1"><Receipt className="w-3.5 h-3.5" />Invoices<BrandMark brand="odoo" className="w-3 h-3" /></p>
            {inv.open <= 0 ? <Pill tone="green">Nothing open</Pill> : <>
              <div className="flex flex-wrap gap-1.5">
                {inv.late > 0 ? <Pill tone="red">{eur(inv.late)} late · {inv.max_days_late} days</Pill> : null}
                <Pill tone="blue">{eur(inv.open)} open</Pill>
              </div>
              <ul className="mt-1.5 space-y-0.5">{inv.rows.slice(0, 4).map((i) => (
                <li key={i.odoo_id} className="flex items-center gap-2 text-[12px]"><span className="font-mono text-zinc-500">{i.number}</span>
                  <span className={`ml-auto tabular-nums ${i.days_late > 0 ? 'text-red-600' : 'text-zinc-600'}`}>{eur(i.open)}{i.days_late > 0 ? ` · ${i.days_late} d` : ` · due ${i.due}`}</span></li>))}</ul>
            </>}
          </div>
        )}
        {s.services && (
          <div className="mt-3">
            <p className="text-[11.5px] font-medium text-zinc-400 mb-1">Services & products</p>
            {s.services.length === 0 ? <p className="text-[12px] text-zinc-400">None yet.</p> : (
              <ul className="space-y-1">{s.services.map((x) => (
                <li key={x.id} className="flex items-center gap-2 text-[12.5px]"><span className="flex-1 min-w-0 truncate text-zinc-800">{x.product_name}
                  {x.tenant_name && <span className="text-zinc-400"> · {PLATFORM_LABEL[x.platform] || x.platform} {x.tenant_name}</span>}</span>
                  <Pill tone={SVC[x.status]}>{x.status}</Pill></li>))}</ul>
            )}
            {(s.quotes || []).length > 0 && <p className="mt-1.5 text-[12px] text-zinc-500">Open quote{s.quotes.length > 1 ? 's' : ''}: {s.quotes.map((q) => `${q.name} (${eur(q.amount)}, ${q.state})`).join(', ')}</p>}
            {(s.orders || []).length > 0 && <div className="mt-1.5 space-y-0.5">{s.orders.map((x) => <Link key={x.id} to={`/orders/${x.id}`} className="flex items-center gap-1.5 text-[12px] text-zinc-700 hover:text-[#5f6ca3]">
              <span className="font-mono text-zinc-400">#{x.number}</span><span className="truncate">{x.title.split(' — ')[1] || x.title}</span><span className="ml-auto text-[11px] text-zinc-400">{x.assignee_name || 'to assign'}</span></Link>)}</div>}
            {s.unread > 0 && <Link to={`/customers/${acc.id}`} className="mt-1.5 inline-flex items-center gap-1 text-[12px] text-orange-700 hover:underline"><MessageCircle className="w-3.5 h-3.5" />{s.unread} unanswered message{s.unread > 1 ? 's' : ''}</Link>}
          </div>
        )}
        {(s.tickets || []).filter((x) => x.id !== ticket.id).length > 0 && (
          <div className="mt-3">
            <p className="text-[11.5px] font-medium text-zinc-400 mb-1">Other tickets</p>
            <ul className="space-y-0.5">{s.tickets.filter((x) => x.id !== ticket.id).slice(0, 5).map((x) => (
              <li key={x.id}><Link to={`/tickets/${x.id}`} className="flex items-center gap-1.5 text-[12.5px] text-zinc-700 hover:text-[#5f6ca3]"><Ticket className="w-3.5 h-3.5 text-zinc-400" /><span className="truncate">#{x.number} {x.subject}</span>
                <span className="ml-auto text-[11px] text-zinc-400">{x.status.replace('_', ' ')}</span></Link></li>))}</ul>
          </div>
        )}
      </>}
    </div>
  );
}
