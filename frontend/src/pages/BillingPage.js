import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import StatTile from '../components/StatTile';
import { card, softBtn, primary, field, Empty, Pill, PlatformPill } from '../components/bits';
import { useConfirm } from '../components/ConfirmDialog';
import { api, ago, errText } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useLive } from '../lib/live';
import { InvoiceList, eur } from './CustomersPage';
import { Search, Receipt, AlertTriangle, Check, X, RotateCcw, Clock } from '../lib/icons';
import BrandMark from '../components/BrandMark';
import { Link } from 'react-router-dom';
import { SubInvoices } from '../components/CustomerSubscriptions';

/* Billing: Odoo's invoices, what is late, and the payment actions waiting for an admin. */
const VIEWS = [['open', 'Open'], ['overdue', 'Late'], ['paid', 'Paid'], ['all', 'All']];
const ACTION = { remind: 'Reminder', pause: 'Pause services', stop: 'Stop services' };

const PER = { monthly: '/ month', quarterly: '/ quarter', yearly: '/ year' };

/* Subscriptions of all customers, and the invoices of them that wait for an admin. */
function Subscriptions() {
  const [d, setD] = useState(null);
  const load = useCallback(() => api.get('/billing/subscriptions').then(({ data }) => setD(data)).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'subscription.invoice') load(); }, [load]));
  if (!d) return null;
  return (
    <>
      {d.waiting.length > 0 && <div className={`${card} mb-5 ring-1 ring-amber-200`} data-testid="billing-waiting">
        <p className="text-[14px] font-semibold text-zinc-900">Invoices of subscriptions that wait</p><SubInvoices rows={d.waiting} mayChange={d.may_change} onDone={load} showCustomer /></div>}
      <div className={`${card} mb-5`} data-testid="billing-subscriptions">
        <div className="flex items-baseline gap-3 flex-wrap"><p className="text-[14px] font-semibold text-zinc-900 flex-1">Subscriptions</p>
          {d.subscriptions.length > 0 && <p className="text-[12.5px] text-zinc-500"><span className="font-semibold text-zinc-900 tabular-nums">{eur(d.per_month)}</span> / month</p>}</div>
        {d.subscriptions.length === 0 ? <p className="text-[13px] text-zinc-400 py-2">None yet. Open a customer under <Link to="/customers" className="text-[#5f6ca3] hover:underline">Customers</Link> and choose Subscriptions.</p> : (
          <ul className="divide-y divide-zinc-100 mt-1">{d.subscriptions.map((s) => (
            <li key={s.id}><Link to={`/customers/${s.customer_id}?tab=subscriptions`} className="py-2.5 flex items-center gap-x-3 gap-y-1 flex-wrap text-[13px] hover:bg-zinc-50 rounded-xl px-1 -mx-1">
              <span className="flex-1 min-w-[150px] font-medium text-zinc-900 truncate">{s.customer_name}</span>
              <span className="flex gap-1 flex-wrap">{s.platforms.map((p) => <PlatformPill key={p} platform={p} />)}</span>
              {s.status === 'paused' ? <Pill tone="amber">Paused</Pill> : <span className="text-[12px] text-zinc-500">next {new Date(`${s.next_date}T12:00:00`).toLocaleDateString('nl-BE')}</span>}
              {s.auto_send && <Pill tone="green">Sent by itself</Pill>}
              <span className="w-[130px] text-right tabular-nums">{eur(s.total)} <span className="text-zinc-400 text-[12px]">{PER[s.period]}</span></span></Link></li>))}</ul>
        )}
      </div>
    </>
  );
}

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
      <Subscriptions />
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
