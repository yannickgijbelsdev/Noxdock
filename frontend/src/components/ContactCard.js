import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, errText } from '../lib/api';
import { card, primary, softBtn, field } from './bits';
import BrandMark from './BrandMark';
import { Search, Plus, X, Check } from '../lib/icons';

/*
 * The person behind a ticket is an Odoo contact. Unknown address → a proposal to make the contact in Odoo
 * under the right customer (a colleague confirms). "Change" searches all Odoo contacts.
 */
export function ContactSearch({ onPick, autoFocus = true }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => api.get('/contacts', { params: { q } }).then(({ data }) => setRows(data.contacts)).catch(() => setRows([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="rounded-2xl bg-zinc-50 vdc-soft-panel p-2" data-testid="contact-search">
      <div className="flex items-center gap-2 rounded-xl bg-white px-2.5 h-9">
        <Search className="w-4 h-4 text-zinc-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} autoFocus={autoFocus} placeholder="Search Odoo contacts — name, e-mail, company"
          className="flex-1 min-w-0 bg-transparent text-[13px] outline-none" />
        <BrandMark brand="odoo" className="w-3.5 h-3.5" />
      </div>
      <ul className="mt-1.5 max-h-56 overflow-y-auto">
        {rows === null && <li className="h-9 rounded-xl clara-skel" />}
        {rows && rows.length === 0 && <li className="px-3 py-2.5 text-[12.5px] text-zinc-500">No Odoo contact found.</li>}
        {(rows || []).map((r) => (
          <li key={r.odoo_id}>
            <button type="button" onClick={() => onPick(r)} className="w-full text-left rounded-xl px-2.5 py-1.5 hover:bg-white">
              <span className="block text-[13px] text-zinc-900 truncate">{r.name}{r.function ? <span className="text-zinc-400"> · {r.function}</span> : null}</span>
              <span className="block text-[11.5px] text-zinc-500 truncate">{r.email}{r.company_name && !r.is_company ? ` · ${r.company_name}` : ''}{r.customer ? '' : ' · not a Noxdock customer'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ContactCard({ ticket, onChanged }) {
  const [d, setD] = useState(null);
  const [picking, setPicking] = useState(false);
  const [making, setMaking] = useState(null);
  const load = useCallback(() => api.get(`/tickets/${ticket.id}/contact`).then(({ data }) => setD(data)).catch(() => setD({ contact: null })), [ticket.id]);
  useEffect(() => { setD(null); setPicking(false); setMaking(null); load(); }, [load]);
  if (!d) return <div className={`${card} h-20 clara-skel`} />;

  const pick = async (r) => {
    try { await api.put(`/tickets/${ticket.id}/contact`, { odoo_id: r.odoo_id }); toast.success(`Contact: ${r.name}`); setPicking(false); load(); onChanged?.(); }
    catch (e) { toast.error(errText(e)); }
  };
  const create = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/contacts', making);
      await api.put(`/tickets/${ticket.id}/contact`, { odoo_id: data.odoo_id });
      toast.success(`${data.name} is now a contact in Odoo`);
      setMaking(null); load(); onChanged?.();
    } catch (err) { toast.error(errText(err)); }
  };
  const c = d.contact;
  const s = d.suggest;
  if (d.unverified) {
    const confirm = async () => {
      try { const { data } = await api.post(`/tickets/${ticket.id}/sender-verified`); toast.success(data.account ? `Linked to ${data.account.name}` : 'Sender confirmed'); load(); onChanged?.(); }
      catch (e) { toast.error(errText(e)); }
    };
    return (
      <div className={`${card} space-y-2 ring-1 ring-red-200`} data-testid="sender-unverified">
        <p className="text-[13px] font-semibold text-red-600">Sender not verified</p>
        <p className="text-[12px] text-zinc-600 leading-relaxed">
          This e-mail says it is from <b>{ticket.customer_email}</b>, but that couldn't be proven{typeof d.unverified === 'string' ? ` (${d.unverified})` : ''}.
          Anyone can put any address in "From". It is <b>not</b> linked to a customer or their accounts. Don't change accounts, passwords or e-mail addresses
          on the strength of this mail alone.</p>
        <button type="button" className={`${softBtn} w-full justify-center`} onClick={confirm} data-testid="sender-confirm">
          <Check className="w-4 h-4" />I checked it with the customer — link it</button>
      </div>
    );
  }
  return (
    <div className={`${card} space-y-2`} data-testid="contact-card">
      <div className="flex items-center gap-2">
        <BrandMark brand="odoo" className="w-4 h-4" />
        <p className="text-[13px] font-semibold text-zinc-900 flex-1">Odoo contact</p>
        <button type="button" onClick={() => setPicking(!picking)} className="text-[12px] text-zinc-500 hover:text-zinc-900" data-testid="contact-change">
          {picking ? <X className="w-4 h-4" /> : c ? 'Change' : 'Search'}
        </button>
      </div>
      {c && !picking && (
        <div>
          <p className="text-[13.5px] text-zinc-900 flex items-center gap-1.5"><Check className="w-3.5 h-3.5 text-emerald-600" />{c.name}{c.function ? <span className="text-zinc-400 text-[12px]">· {c.function}</span> : null}</p>
          <p className="text-[12px] text-zinc-500">{c.email}{c.phone ? ` · ${c.phone}` : ''}{c.company_name && !c.is_company ? ` · ${c.company_name}` : ''}</p>
        </div>
      )}
      {!c && s && !picking && !making && (
        <div className="rounded-xl bg-amber-500/10 ring-1 ring-amber-500/25 px-3 py-2.5 text-[12.5px] text-zinc-700 nx-suggest" data-testid="contact-suggest">
          <p><b className="text-zinc-900">{s.email}</b> is not an Odoo contact yet{s.customer ? <> — customer <b className="text-zinc-900">{s.customer.name}</b></> : ''}.</p>
          <div className="flex flex-col gap-1.5 mt-2">
            <button type="button" className={`${primary} w-full justify-center`} disabled={!s.customer} title={s.customer ? '' : 'Link the ticket to a customer first'}
              onClick={() => setMaking({ name: s.name, email: s.email, phone: '', function: '', customer_id: s.customer?.id })} data-testid="contact-make">
              <Plus className="w-4 h-4" />Make Odoo contact
            </button>
            <button type="button" className={`${softBtn} w-full justify-center`} onClick={() => setPicking(true)}>It's someone else</button>
          </div>
          {!s.customer && <p className="mt-1 text-[11.5px]">Link this ticket to a customer below, then make the contact there.</p>}
        </div>
      )}
      {!c && !s && !picking && <p className="text-[12.5px] text-zinc-500">No e-mail address on this ticket.</p>}
      {making && (
        <form onSubmit={create} className="space-y-2" data-testid="contact-form">
          <input className={field} value={making.name} onChange={(e) => setMaking({ ...making, name: e.target.value })} placeholder="Name" required minLength={2} />
          <div className="grid grid-cols-2 gap-2">
            <input className={field} value={making.phone} onChange={(e) => setMaking({ ...making, phone: e.target.value })} placeholder="Phone" />
            <input className={field} value={making.function} onChange={(e) => setMaking({ ...making, function: e.target.value })} placeholder="Job title" />
          </div>
          <p className="text-[11.5px] text-zinc-500">{making.email} · under {s?.customer?.name} in Odoo</p>
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => setMaking(null)}>Cancel</button>
            <button type="submit" className={primary}><Check className="w-4 h-4" />Make in Odoo</button></div>
        </form>
      )}
      {picking && <ContactSearch onPick={pick} />}
    </div>
  );
}
