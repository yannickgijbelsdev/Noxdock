import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import { card, softBtn, primary, field, Empty } from '../components/bits';
import { useConfirm } from '../components/ConfirmDialog';
import { api, ago, errText } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useLive } from '../lib/live';
import { InvoiceList, eur } from './CustomersPage';
import { Search, Receipt, AlertTriangle, Check, X, RotateCcw, Clock } from '../lib/icons';
import BrandMark from '../components/BrandMark';

/* Billing: Odoo's invoices, what is late, and the payment actions waiting for an admin. */
const VIEWS = [['open', 'Open'], ['overdue', 'Late'], ['paid', 'Paid'], ['all', 'All']];
const ACTION = { remind: 'Reminder', pause: 'Pause services', stop: 'Stop services' };

export default function BillingPage() {
  const confirm = useConfirm();
  const { staff } = useAuth();
  const isAdmin = ['owner', 'admin'].includes(staff?.role) || staff?.manager;
  const [view, setView] = useState('open');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/billing', { params: { view, q } }).then(({ data: d }) => setData(d)).catch(() => {}), [view, q]);
  useLive(useCallback((m) => { if (m.t === 'odoo.synced') load(); }, [load]));
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const decide = async (a, approve) => {
    if (approve && a.action !== 'remind' && !(await confirm({ title: `${ACTION[a.action]} for ${a.customer_name}?`, description: `${a.days_late} days late (${eur(a.amount)}). Services: ${a.service_names.join(', ')}. Paid again: paused services come back on by themselves.`, confirmLabel: ACTION[a.action], destructive: true }))) return;
    try { await api.post(`/billing/actions/${a.id}`, { approve }); toast.success(approve ? 'Done' : 'Declined'); load(); } catch (e) { toast.error(errText(e)); }
  };
  return (
    <div data-testid="billing-page">
      <PageHeader title="Billing" subtitle="Invoices from Odoo — open, late and paid — and what happens when a customer doesn't pay."
        actions={isAdmin && <button type="button" className={softBtn} disabled={busy} onClick={async () => { setBusy(true); try { const { data: d } = await api.post('/odoo/sync'); if (d.error) toast.error(d.error); else toast.success('Fetched from Odoo'); load(); } catch (e) { toast.error(errText(e)); } finally { setBusy(false); } }}>
          {busy ? <RotateCcw className="w-4 h-4 animate-spin" /> : <BrandMark brand="odoo" className="w-4 h-4" />}Fetch from Odoo</button>} />
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
        <StatTile icon={Receipt} label="Open" value={data ? eur(data.totals.open) : '…'} />
        <StatTile icon={AlertTriangle} label="Late" value={data ? eur(data.totals.overdue) : '…'} tone={data?.totals?.overdue ? 'danger' : 'default'} />
        <StatTile icon={Clock} label="Late invoices" value={data ? data.totals.overdue_count : '…'} tone={data?.totals?.overdue_count ? 'warn' : 'default'} />
      </div>
      {data?.proposed?.length > 0 && (
        <div className={`${card} mb-5 border border-amber-200`} data-testid="billing-proposed">
          <p className="text-[14px] font-semibold text-zinc-900 mb-1">Waiting for an admin</p>
          <p className="text-[12.5px] text-zinc-500 mb-2">Payment rules that propose. Nothing happens until someone approves.</p>
          <ul className="divide-y divide-zinc-100">
            {data.proposed.map((a) => (
              <li key={a.id} className="py-3 flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-[220px]"><p className="text-[13.5px] font-medium text-zinc-900">{ACTION[a.action]} · {a.customer_name}</p>
                  <p className="text-[12px] text-zinc-500">{a.days_late} days late · {eur(a.amount)} · {a.invoices.join(', ')}{a.service_names?.length ? ` · ${a.service_names.join(', ')}` : ''} · {ago(a.created_at)}</p></div>
                {isAdmin ? <>
                  <button type="button" className={softBtn} onClick={() => decide(a, false)}><X className="w-4 h-4" />Not now</button>
                  <button type="button" className={primary} onClick={() => decide(a, true)} data-testid={`approve-${a.id}`}><Check className="w-4 h-4" />{ACTION[a.action]}</button>
                </> : <span className="text-[12px] text-zinc-400">An admin decides</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={card}>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          {VIEWS.map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`h-8 px-3 rounded-full text-[12.5px] ${view === k ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{l}</button>)}
          <div className="relative flex-1 min-w-[220px]"><Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice number or customer" className={`${field} pl-10`} /></div>
        </div>
        {!data ? <div className="h-40 rounded-2xl clara-skel" /> : data.invoices.length === 0 ? (
          <div>
            <Empty icon={Receipt} title={view === 'open' ? 'Nothing open — every invoice is paid.' : view === 'overdue' ? 'Nothing late.' : 'No invoices here.'} />
            {view !== 'all' && <div className="text-center -mt-2"><button type="button" onClick={() => setView('all')} className={softBtn}>Show all invoices</button></div>}
          </div>
        ) : <InvoiceList rows={data.invoices} showCustomer />}
      </div>
    </div>
  );
}
