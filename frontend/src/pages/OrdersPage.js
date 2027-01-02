import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Empty, Pill, Avatar } from '../components/bits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { Switch } from '../components/ui/switch';
import { useConfirm } from '../components/ConfirmDialog';
import BrandMark from '../components/BrandMark';
import TemplatePicker from '../components/TemplatePicker';
import { FilePrint } from '../components/PrintButton';
import LateNotice from '../components/LateInvoices';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Package, Truck, Check, Clock, Calendar, Paperclip, Download, X, Send } from '../lib/icons';

/* Orders: a signed quote becomes a special ticket — assign it, keep a work log, tick everything off, deliver. */
export const ORDER_STATE = {
  new: ['Waiting to be assigned', 'red'], assigned: ['Assigned', 'blue'], in_progress: ['In progress', 'violet'],
  ready: ['Ready to deliver', 'amber'], delivered: ['Delivered', 'green'], cancelled: ['Cancelled', 'zinc'],
};
const eur = (n) => new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(n || 0);
const when = (v) => (v ? new Date(v).toLocaleString('nl-BE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}` : `${m} min`);

export function AssignDialog({ order, open, onClose, onDone }) {
  const [staff, setStaff] = useState([]);
  const [f, setF] = useState({ staff_id: '', due_at: '', note: '' });
  useEffect(() => {
    if (!open) return;
    setF({ staff_id: order?.assignee_id || '', due_at: order?.due_at ? order.due_at.slice(0, 10) : '', note: '' });
    api.get('/staff').then(({ data }) => setStaff(data.staff.filter((s) => !s.disabled && (!s.pages || s.pages.includes('orders'))))).catch(() => {});
  }, [open, order]);
  if (!order) return null;
  const save = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put(`/orders/${order.id}/assign`, { staff_id: f.staff_id, due_at: f.due_at || null, note: f.note });
      toast.success(`Order #${data.number} → ${data.assignee_name}${data.calendar?.assignee === 'made' ? ' · in their Outlook calendar' : ''}`);
      if (data.calendar?.assignee && data.calendar.assignee !== 'made') toast.warning(`No Outlook appointment: ${data.calendar.assignee}`);
      onDone?.(data); onClose();
    } catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Who sets up #{order.number}?</DialogTitle>
          <DialogDescription className="text-zinc-500">{order.title}. They get it in Noxdock and in their Outlook calendar.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          <Select value={f.staff_id} onValueChange={(v) => setF({ ...f, staff_id: v })}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="order-assignee"><SelectValue placeholder="Pick a colleague" /></SelectTrigger>
            <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
          <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Deadline (appointment at 09:00)</span>
            <input type="date" className={field} value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} /></label>
          <textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="What they need to know (optional)" />
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Later</button>
            <button type="submit" className={primary} disabled={!f.staff_id} data-testid="order-assign-save"><Check className="w-4 h-4" />Assign</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeliverDialog({ order, open, onClose, onDone }) {
  const [f, setF] = useState({ note: '', tell_customer: true, message: '' });
  useEffect(() => { if (open) setF({ note: '', tell_customer: true, message: '' }); }, [open]);
  const save = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post(`/orders/${order.id}/deliver`, f); toast.success(`Order #${data.number} delivered`); onDone?.(data); onClose(); }
    catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Deliver #{order.number}</DialogTitle>
          <DialogDescription className="text-zinc-500">{order.title}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          <textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })}
            placeholder="What was delivered (goes in the log)" required minLength={3} data-testid="deliver-note" />
          <label className="flex items-center justify-between rounded-2xl bg-zinc-50 vdc-soft-panel px-4 py-3 text-[13px] text-zinc-800">
            <span>Tell the customer <span className="text-zinc-400">(e-mail through Odoo, on {order.quote_name})</span></span>
            <Switch checked={f.tell_customer} onCheckedChange={(v) => setF({ ...f, tell_customer: v })} /></label>
          {f.tell_customer && <>
            <TemplatePicker use="order" context={{ order_id: order.id }} onPick={(text) => setF((x) => ({ ...x, message: text }))} />
            <textarea className="w-full rounded-2xl bg-zinc-100 px-3 py-2 text-[13px]" rows={6} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })}
              placeholder={`Beste ${order.customer_name}, …`} data-testid="deliver-message" />
          </>}
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={primary} data-testid="deliver-save"><Truck className="w-4 h-4" />Deliver</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ id, onChanged }) {
  const { staff } = useAuth();
  const confirm = useConfirm();
  const [o, setO] = useState(null);
  const [log, setLog] = useState({ text: '', minutes: '', files: [] });
  const [assign, setAssign] = useState(false);
  const [deliver, setDeliver] = useState(false);
  const load = useCallback(() => api.get(`/orders/${id}`).then(({ data }) => setO(data)).catch((e) => toast.error(errText(e))), [id]);
  useEffect(() => { setO(null); load(); }, [load]);
  useLive(useCallback((m) => { if (m.t?.startsWith('order.') && m.order?.id === id) load(); }, [load, id]));
  if (!o) return <div className={`${card} h-[60vh] clara-skel`} />;
  const boss = staff?.manager || ['owner', 'admin'].includes(staff?.role);
  const mine = boss || staff?.id === o.assignee_id;
  const open = !['delivered', 'cancelled'].includes(o.status);
  const st = ORDER_STATE[o.status];
  const done = o.items.filter((i) => i.done).length;
  const spent = o.logs.reduce((s, e) => s + (e.minutes || 0), 0);
  const changed = (d) => { setO(d); onChanged?.(); };
  const tick = async (it) => { try { const { data } = await api.put(`/orders/${o.id}/items/${it.id}`, { done: !it.done }); changed(data); } catch (e) { toast.error(errText(e)); } };
  const upload = async (e) => {
    for (const file of [...(e.target.files || [])]) {
      const fd = new FormData(); fd.append('file', file);
      try { const { data } = await api.post('/files', fd); setLog((x) => ({ ...x, files: [...x.files, data] })); } catch (err) { toast.error(errText(err)); }
    }
    e.target.value = '';
  };
  const write = async (e) => {
    e.preventDefault();
    try { const { data } = await api.post(`/orders/${o.id}/logs`, { text: log.text, minutes: Number(log.minutes) || 0, files: log.files.map((f) => f.id) }); setLog({ text: '', minutes: '', files: [] }); changed(data); }
    catch (err) { toast.error(errText(err)); }
  };
  const status = async (s) => {
    let reason = '';
    if (s === 'cancelled') { reason = window.prompt('Why is this order cancelled?') || ''; if (!reason.trim()) return; }
    else if (!(await confirm({ title: s === 'ready' ? 'Ready to deliver?' : 'Back to in progress?', confirmLabel: 'Yes' }))) return;
    try { const { data } = await api.put(`/orders/${o.id}/status`, { status: s, reason }); changed(data); } catch (err) { toast.error(errText(err)); }
  };
  return (
    <div className="space-y-5" data-testid="order-detail">
      <LateNotice customerId={o.customer_id} />
      <div className={card}>
        <div className="flex items-start gap-3 flex-wrap">
          <div className="flex-1 min-w-0">
            <p className="text-[12px] text-zinc-400 font-mono">Order #{o.number} · {ago(o.created_at)}</p>
            <p className="font-display text-[22px] font-semibold text-zinc-900">{o.title}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Pill tone={st[1]}>{st[0]}</Pill>
              <Link to={`/customers/${o.customer_id}`} className="text-[12.5px] text-[#5f6ca3] hover:underline">{o.customer_name}</Link>
              <span className="text-[12.5px] text-zinc-500">· {o.quote_name} · {eur(o.amount)}</span>
              {o.files.map((f) => <span key={f.id} className="inline-flex items-center"><a href={`/api/customer-files/${f.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-emerald-500/[0.12] text-emerald-800 text-[12px]"><Download className="w-3.5 h-3.5" />{f.name}</a><FilePrint f={f} kind="customer-file" /></span>)}
              <a href={`https://koodh.odoo.com/odoo/sales/${o.quote_odoo_id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-zinc-500 hover:text-zinc-800"><BrandMark brand="odoo" className="w-3.5 h-3.5" />Odoo</a>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {boss && open && <button type="button" className={o.status === 'new' ? primary : softBtn} onClick={() => setAssign(true)} data-testid="order-assign">{o.status === 'new' ? 'Assign' : 'Reassign'}</button>}
            {mine && ['in_progress', 'assigned'].includes(o.status) && <button type="button" className={softBtn} onClick={() => status('ready')}>Ready to deliver</button>}
            {mine && open && o.status !== 'new' && <button type="button" className={primary} onClick={() => setDeliver(true)} data-testid="order-deliver"><Truck className="w-4 h-4" />Deliver</button>}
            {staff?.manager && open && <button type="button" className="text-[12px] text-red-600 hover:underline" onClick={() => status('cancelled')}>Cancel</button>}
          </div>
        </div>
        <div className="mt-4 grid sm:grid-cols-3 gap-2.5 text-[12.5px]">
          <div className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5"><p className="text-zinc-400 text-[11.5px]">Who</p>
            {o.assignee_name ? <p className="flex items-center gap-2 text-zinc-800"><Avatar name={o.assignee_name} size="w-6 h-6 text-[10px]" />{o.assignee_name}</p> : <p className="text-red-600">Nobody yet</p>}</div>
          <div className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5"><p className="text-zinc-400 text-[11.5px]">Deadline</p>
            <p className={`flex items-center gap-1.5 ${o.due_at && new Date(o.due_at) < new Date() && open ? 'text-red-600' : 'text-zinc-800'}`}><Calendar className="w-3.5 h-3.5" />{o.due_at ? when(o.due_at) : '—'}</p></div>
          <div className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-2.5"><p className="text-zinc-400 text-[11.5px]">Time spent</p>
            <p className="flex items-center gap-1.5 text-zinc-800"><Clock className="w-3.5 h-3.5" />{spent ? hm(spent) : '—'}</p></div>
        </div>
        {(o.calendar?.manager && o.calendar.manager !== 'made') || (o.calendar?.assignee && o.calendar.assignee !== 'made')
          ? <p className="mt-2 text-[11.5px] text-amber-700">Outlook appointment not made: {o.calendar.assignee && o.calendar.assignee !== 'made' ? o.calendar.assignee : o.calendar.manager}</p> : null}
      </div>

      <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-5 items-start">
        <div className={card}>
          <p className="text-[14px] font-semibold text-zinc-900 mb-1">To set up <span className="text-zinc-400 font-normal">· {done}/{o.items.length}</span></p>
          <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden mb-3"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${o.items.length ? (done / o.items.length) * 100 : 0}%` }} /></div>
          <ul className="space-y-1.5">
            {o.items.map((it) => (
              <li key={it.id}>
                <button type="button" disabled={!mine || !open || o.status === 'new'} onClick={() => tick(it)} data-testid={`item-${it.id}`}
                  className="w-full flex items-start gap-3 rounded-2xl px-3 py-2.5 hover:bg-zinc-50 disabled:hover:bg-transparent text-left">
                  <span className={`mt-0.5 w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${it.done ? 'bg-emerald-500 text-white' : 'border-2 border-zinc-300'}`}>{it.done && <Check className="w-3.5 h-3.5" />}</span>
                  <span className="flex-1 min-w-0"><span className={`block text-[13.5px] ${it.done ? 'text-zinc-400 line-through' : 'text-zinc-900'}`}>{it.name}</span>
                    {it.done && <span className="block text-[11px] text-zinc-400">{it.done_by} · {ago(it.done_at)}</span>}</span>
                </button>
              </li>
            ))}
          </ul>
          {o.status === 'new' && <p className="mt-2 text-[12px] text-zinc-500">Assign the order first.</p>}
          {o.status === 'delivered' && <p className="mt-3 rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-[12.5px] text-emerald-800">Delivered by {o.delivered_by} {ago(o.delivered_at)} — {o.delivery_note}</p>}
        </div>

        <div className={card}>
          <p className="text-[14px] font-semibold text-zinc-900 mb-3">Work log</p>
          {mine && open && o.status !== 'new' && (
            <form onSubmit={write} className="rounded-2xl bg-zinc-50 vdc-soft-panel p-3 space-y-2 mb-4">
              <textarea className="w-full rounded-2xl bg-white px-3 py-2 text-[13px] min-h-[70px]" value={log.text} onChange={(e) => setLog({ ...log, text: e.target.value })}
                placeholder="What did you do?" required data-testid="log-text" />
              {log.files.length > 0 && <div className="flex flex-wrap gap-1.5">{log.files.map((f) => <span key={f.id} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white text-[12px]"><Paperclip className="w-3 h-3" />{f.name}
                <button type="button" onClick={() => setLog({ ...log, files: log.files.filter((x) => x.id !== f.id) })}><X className="w-3 h-3 text-zinc-400" /></button></span>)}</div>}
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[12px] text-zinc-500"><Clock className="w-3.5 h-3.5" />
                  <input type="number" min="0" max="1440" value={log.minutes} onChange={(e) => setLog({ ...log, minutes: e.target.value })} placeholder="0" className="w-16 h-8 rounded-lg bg-white px-2 text-[13px] text-right" />min</label>
                <label className={`${softBtn} cursor-pointer bg-white h-8`}><Paperclip className="w-3.5 h-3.5" />Attach<input type="file" multiple className="hidden" onChange={upload} /></label>
                <button type="submit" className={`${primary} ml-auto h-9`} data-testid="log-save"><Send className="w-4 h-4" />Write</button>
              </div>
            </form>
          )}
          <ul className="space-y-2">
            {[...o.logs].reverse().map((e) => (
              <li key={e.id} className={`rounded-2xl px-3.5 py-2.5 ${e.kind === 'log' ? 'bg-zinc-50 vdc-soft-panel' : ''}`}>
                <p className="text-[11.5px] text-zinc-400">{e.by} · {when(e.at)}{e.minutes ? ` · ${hm(e.minutes)}` : ''}</p>
                <p className={`text-[13px] whitespace-pre-wrap ${e.kind === 'log' ? 'text-zinc-800' : 'text-zinc-500'}`}>{e.text}</p>
                {(e.files || []).length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{e.files.map((f) => <span key={f.id} className="inline-flex items-center"><a href={`/api/files/${f.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-white text-[12px] text-zinc-700"><Paperclip className="w-3 h-3" />{f.name}</a><FilePrint f={f} /></span>)}</div>}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <AssignDialog order={o} open={assign} onClose={() => setAssign(false)} onDone={changed} />
      <DeliverDialog order={o} open={deliver} onClose={() => setDeliver(false)} onDone={changed} />
    </div>
  );
}

export default function OrdersPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState('open');
  const [data, setData] = useState(null);
  const load = useCallback(() => api.get('/orders', { params: { view } }).then(({ data: d }) => setData(d)).catch(() => {}), [view]);
  useEffect(() => { load(); }, [load]);
  useLive(useCallback((m) => { if (m.t?.startsWith('order.')) load(); }, [load]));
  const views = [['open', `Open · ${data?.counts.open ?? ''}`], ['new', `To assign · ${data?.counts.new ?? ''}`], ['mine', `Mine · ${data?.counts.mine ?? ''}`], ['delivered', 'Delivered'], ['all', 'All']];
  return (
    <div data-testid="orders-page">
      <PageHeader title="Orders" subtitle="Signed quotes to set up and deliver — assigned, logged step by step, then delivered." />
      <div className="grid xl:grid-cols-[360px_minmax(0,1fr)] gap-5 items-start">
        <div className={`${card} p-3`}>
          <div className="flex flex-wrap gap-1.5 p-1.5">
            {views.map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} className={`h-8 px-3 rounded-full text-[12.5px] ${view === k ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{l}</button>)}
          </div>
          {!data ? <div className="h-40 rounded-2xl clara-skel" /> : data.orders.length === 0 ? <Empty icon={Package} title="No orders here." /> : (
            <ul className="mt-1">
              {data.orders.map((o) => {
                const st = ORDER_STATE[o.status];
                const done = o.items.filter((i) => i.done).length;
                return (
                  <li key={o.id}><button type="button" onClick={() => navigate(`/orders/${o.id}`)} className={`w-full text-left px-3 py-2.5 rounded-2xl hover:bg-zinc-50 ${o.id === id ? 'bg-zinc-100' : ''}`}>
                    <span className="flex items-center gap-2"><span className="font-mono text-[12px] text-zinc-400">#{o.number}</span>
                      <span className="flex-1 min-w-0 truncate text-[13.5px] font-medium text-zinc-900">{o.customer_name}</span><Pill tone={st[1]}>{st[0]}</Pill></span>
                    <span className="block text-[11.5px] text-zinc-400 truncate">{o.quote_name} · {done}/{o.items.length} done · {o.assignee_name || 'nobody yet'}{o.due_at ? ` · due ${when(o.due_at)}` : ''}</span>
                  </button></li>
                );
              })}
            </ul>
          )}
        </div>
        {id ? <Detail id={id} onChanged={load} /> : <div className={`${card} text-center py-16`}><Package className="w-8 h-8 text-zinc-300 mx-auto mb-2" /><p className="text-[13px] text-zinc-400">Pick an order. A signed quote in Odoo becomes an order here by itself.</p></div>}
      </div>
    </div>
  );
}
