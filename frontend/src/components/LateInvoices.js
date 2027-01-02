import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api, errText } from '../lib/api';
import { loadLate, useLate } from '../lib/late';
import { useAuth } from '../contexts/AuthContext';
import { AlertTriangle, ChevronDown, RefreshCw } from '../lib/icons';

/* An invoice past its due date shows up everywhere: a bar on every page, and a notice wherever that customer is open.
   Until it's paid no agent starts for that customer (the server refuses it, see billing.py). */
const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

function PaidButton({ customerId, className = '' }) {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/customers/${customerId}/recheck-payment`);
      await loadLate();
      if (data.blocked) toast('Odoo still shows it as not paid', { description: 'Register the payment in Odoo first, then check again.' });
      else toast.success('Paid. Agents can start again for this customer');
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={check} disabled={busy} data-testid="late-recheck"
      className={`h-9 px-3.5 rounded-full bg-white text-red-700 text-[12.5px] font-medium inline-flex items-center gap-1.5 shrink-0 hover:bg-red-50 disabled:opacity-60 ${className}`}>
      <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />It's paid, check again</button>
  );
}

export function LateBar({ floating = false }) {
  const { customers, money } = useLate();
  const { staff } = useAuth();
  const [open, setOpen] = useState(false);
  if (!customers.length) return null;
  const mayOpen = !staff?.pages || staff.pages.includes('customers');
  const total = customers.reduce((n, c) => n + (c.amount || 0), 0);
  const first = customers[0];
  const text = customers.length === 1
    ? `${first.name} has ${first.count === 1 ? 'an overdue invoice' : `${first.count} overdue invoices`}${money ? ` of ${eur(total)}` : ''}, ${days(first.days_late)} late`
    : `${customers.length} customers have overdue invoices${money ? `, ${eur(total)} in total` : ''}`;
  return (
    <div className={floating ? 'fixed top-[76px] left-1/2 -translate-x-1/2 z-[45] w-[460px] max-w-[calc(100vw-180px)]' : 'max-w-[1400px] mx-auto px-6 mb-3'} data-testid="late-bar">
      <div className={`rounded-[20px] bg-red-600 text-white ${floating ? 'shadow-[0_14px_34px_rgba(15,23,42,0.25)]' : ''}`} role="status">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full min-h-[40px] px-4 py-2 flex items-center gap-2.5 text-left">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className={`flex-1 min-w-0 text-[13px] font-medium ${floating ? 'truncate' : ''}`}>{text}{!floating && <span className="font-normal text-white/80">. No agent starts for {customers.length === 1 ? 'this customer' : 'them'} until it's paid.</span>}</span>
          <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && (
          <ul className="px-2 pb-2 max-h-[50vh] overflow-y-auto" data-testid="late-list">
            {customers.map((c) => (
              <li key={c.customer_id} className="flex items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-white/10 flex-wrap">
                <span className="flex-1 min-w-[140px] text-[13px]">
                  {mayOpen ? <Link to={`/customers/${c.customer_id}?tab=invoices`} onClick={() => setOpen(false)} className="font-medium hover:underline">{c.name}</Link> : <span className="font-medium">{c.name}</span>}
                  <span className="block text-[11.5px] text-white/80">{money ? `${eur(c.amount)} · ${c.numbers.join(', ')} · ` : ''}{days(c.days_late)} late</span></span>
                <PaidButton customerId={c.customer_id} className="h-8" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* Wherever this customer is open. */
export default function LateNotice({ customerId, className = '' }) {
  const b = useLate(customerId || null);
  if (!b) return null;
  return (
    <div className={`rounded-[22px] bg-red-500/10 ring-1 ring-red-500/25 p-3.5 flex items-center gap-3 flex-wrap ${className}`} role="status" data-testid="late-notice">
      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" />
      <div className="flex-1 min-w-[180px]">
        <p className="text-[13.5px] font-semibold text-red-700">{b.count === 1 ? 'An invoice is' : `${b.count} invoices are`} overdue{b.amount ? ` · ${eur(b.amount)}` : ''}</p>
        <p className="text-[12px] text-red-700/80">{days(b.days_late)} past the due date. No agent starts for {b.name} until it's paid.</p>
      </div>
      <PaidButton customerId={b.customer_id} />
    </div>
  );
}
