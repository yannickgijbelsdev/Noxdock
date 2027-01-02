import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Avatar, Empty, Pill, PlatformPill, StatusPill } from '../components/bits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { api, ago, errText, PLATFORM_LABEL, STATUS_LABEL, PRIORITY_TONE, API } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { CategoryPill, NewTaskDialog, TaskRow } from './TasksPage';
import AccountCard from '../components/AccountCard';
import ContactCard from '../components/ContactCard';
import TemplatePicker from '../components/TemplatePicker';
import { FilePrint } from '../components/PrintButton';
import {
  Search, Ticket, Plus, Send, Paperclip, NotePencil, ExternalLink, ShieldCheck, ShieldOff, Globe, User, Loader2, History, X, Phone, MessageCircle, Server, Mail,
} from '../lib/icons';

const VIEWS = [['active', 'Open'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['solved', 'Solved'], ['closed', 'Closed'], ['all', 'All']];
const CHANNEL_ICON = { chat: MessageCircle, call: Phone };

export default function TicketsPage() {
  const { id } = useParams();
  const [view, setView] = useState('active');
  const [platform, setPlatform] = useState('');
  const [queue, setQueue] = useState('all');      // All: everything · Payments: mail to payments@koodh.com
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [newOpen, setNewOpen] = useState(false);
  const load = useCallback(() => {
    const params = { q, platform, queue };
    if (view === 'mine' || view === 'unassigned') Object.assign(params, { view, status: 'active' });
    else if (view !== 'all') params.status = view;
    api.get('/tickets', { params }).then(({ data: d }) => setData(d)).catch(() => {});
  }, [view, platform, q, queue]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useLive(useCallback((m) => { if (m.t?.startsWith('ticket.')) load(); }, [load]));

  return (
    <div data-testid="tickets-page">
      <PageHeader title="Tickets" subtitle="Every question to Koodh Support, from every platform."
        actions={<button type="button" className={primary} onClick={() => setNewOpen(true)} data-testid="new-ticket"><Plus className="w-4 h-4" />New ticket</button>} />
      <div className="grid xl:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
        <div className={`${card} p-3`}>
          <div className="px-1.5 pt-1.5 pb-2 space-y-2.5">
            <div className="grid grid-cols-2 p-1 rounded-full bg-zinc-100" data-testid="ticket-queues">
              {[['all', 'All'], ['payments', 'Payments'], ['quotes', 'Quotes']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => setQueue(k)} data-testid={`queue-${k}`}
                  className={`h-8 rounded-full text-[12.5px] font-medium transition-colors ${queue === k ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-800'}`}>
                  {label}{k !== 'all' && data?.counts?.[k] ? ` · ${data.counts[k]}` : ''}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search number, subject, customer, site…" className={`${field} pl-10`} data-testid="ticket-search" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {VIEWS.map(([k, label]) => (
                <button key={k} type="button" onClick={() => setView(k)}
                  className={`h-8 px-3 rounded-full text-[12.5px] ${view === k ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>
                  {label}{k === 'active' && data?.counts?.active ? ` · ${data.counts.active}` : ''}{k === 'unassigned' && data?.counts?.unassigned ? ` · ${data.counts.unassigned}` : ''}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1">
              {[['', 'All'], ['clara', 'Clara'], ['campaigns', 'Campaigns'], ['vdc', 'VDC'], ['email', 'Mail']].map(([k, label]) => (
                <button key={k} type="button" onClick={() => setPlatform(k)}
                  className={`h-7 px-2.5 rounded-full text-[11.5px] ${platform === k ? 'bg-[#7380b6] text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}>{label}</button>
              ))}
            </div>
          </div>
          {!data ? <div className="space-y-2 p-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-2xl clara-skel" />)}</div>
            : data.tickets.length === 0 ? <Empty icon={Ticket} title="No tickets here" />
              : (
                <ul className="max-h-[calc(100vh-330px)] overflow-y-auto pr-1" data-testid="ticket-list">
                  {data.tickets.map((t) => {
                    const ChIcon = CHANNEL_ICON[t.channel];
                    return (
                      <li key={t.id}>
                        <Link to={`/tickets/${t.id}`} className={`block rounded-2xl px-3 py-2.5 mb-0.5 ${id === t.id ? 'bg-[#7380b6]/10' : 'hover:bg-zinc-50'}`}>
                          <div className="flex items-center gap-2">
                            <span className="text-[11.5px] font-mono text-zinc-400">#{t.number}</span>
                            {ChIcon && <ChIcon className="w-3.5 h-3.5 text-zinc-400" />}
                            <span className={`flex-1 min-w-0 truncate text-[13px] ${t.unread_staff ? 'font-semibold text-zinc-900' : 'text-zinc-800'}`}>{t.subject}</span>
                            {t.unread_staff && <span className="w-2 h-2 rounded-full bg-[#7380b6]" />}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5">
                            <span className="flex-1 min-w-0 truncate text-[11.5px] text-zinc-400">{t.account?.id && <span className="font-medium text-[#5f6ca3]">{t.account.name} · </span>}{t.customer_name || t.customer_email || '—'}{t.tenant_name ? ` · ${t.tenant_name}` : ''}</span>
                            {t.priority !== 'normal' && <span className={`text-[10.5px] font-semibold uppercase ${PRIORITY_TONE[t.priority]}`}>{t.priority}</span>}
                            <PlatformPill platform={t.platform} name={t.platform_name} />
                            <CategoryPill name={t.category_name} color={t.category_color} />
                            <StatusPill status={t.status} />
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">{t.assigned_name ? `${t.assigned_name} · ` : 'Unassigned · '}{ago(t.updated_at)}</p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
        </div>
        {id ? <TicketDetail key={id} id={id} onChanged={load} /> : (
          <div className={`${card} hidden xl:block`}><Empty icon={Ticket} title="Pick a ticket" text="Open a ticket on the left to read and answer it." /></div>
        )}
      </div>
      <NewTicketDialog open={newOpen} onOpenChange={setNewOpen} />
    </div>
  );
}

function FileChip({ f }) {
  return (
    <span className="inline-flex items-center max-w-full"><a href={`${API}/api/files/${f.id}`} target="_blank" rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-xl bg-black/5 px-2.5 py-1.5 text-[12px] hover:bg-black/10 max-w-full">
      {f.type?.startsWith('image/') ? <img src={`${API}/api/files/${f.id}`} alt="" className="w-10 h-10 rounded-lg object-cover" /> : <Paperclip className="w-3.5 h-3.5" />}
      <span className="truncate">{f.name}</span>
    </a><FilePrint f={f} /></span>
  );
}

export function TicketDetail({ id, onChanged }) {
  const { staff } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [t, setT] = useState(null);
  const [colleagues, setColleagues] = useState([]);
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState('');
  const [platforms, setPlatforms] = useState([]);
  const [cats, setCats] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [taskOpen, setTaskOpen] = useState(false);
  const end = useRef(null);
  const fileInput = useRef(null);

  const load = useCallback(() => api.get(`/tickets/${id}`).then(({ data }) => setT(data)).catch((e) => toast.error(errText(e, 'Ticket not found'))), [id]);
  useEffect(() => { load(); api.get('/staff').then(({ data }) => setColleagues(data.staff.filter((s) => !s.disabled))).catch(() => {}); api.get('/platforms').then(({ data }) => setPlatforms(data.platforms)).catch(() => {}); }, [load]);
  const seeTasks = !staff?.pages || staff.pages.includes('tasks');
  const loadTasks = useCallback(() => (seeTasks ? api.get('/tasks', { params: { ticket: id } }).then(({ data }) => setTasks(data.tasks)).catch(() => {}) : Promise.resolve()), [id, seeTasks]);
  useEffect(() => { loadTasks(); api.get('/categories').then(({ data }) => setCats(data.categories.filter((c) => c.active !== false))).catch(() => {}); }, [loadTasks]);
  useLive(useCallback((m) => { if (m.ticket?.id === id) load(); }, [id, load]));
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [t?.messages?.length]);

  if (!t) return <div className={`${card} h-[60vh] clara-skel`} />;

  const act = async (key, fn, ok) => { setBusy(key); try { await fn(); if (ok) toast.success(ok); await load(); onChanged?.(); } catch (e) { toast.error(errText(e)); } finally { setBusy(''); } };
  const upload = async (list) => {
    for (const f of Array.from(list).slice(0, 5)) {
      const fd = new FormData(); fd.append('file', f);
      try { const { data } = await api.post('/files', fd); setFiles((x) => [...x, data]); } catch (e) { toast.error(errText(e, `Could not attach ${f.name}`)); }
    }
  };
  const reply = (e) => {
    e?.preventDefault();
    if (!text.trim() && !files.length) return;
    act('reply', async () => { await api.post(`/tickets/${id}/messages`, { text, internal, attachments: files.map((f) => ({ id: f.id })) }); setText(''); setFiles([]); });
  };
  const openRights = async (pid) => {
    const p = platforms.find((x) => x.id === pid);
    if (!(await confirm({ title: `Open ${t.tenant_name || t.customer_name || 'this customer'} in ${p?.name || pid}?`,
      description: `You get admin rights on this customer in ${p?.name || pid} for as long as ticket #${t.number} is open (at most 8 hours). Everything you do is logged in this ticket and in the audit log, and the customer can see that Koodh Support was there.`,
      confirmLabel: 'Open with support rights' }))) return;
    setBusy('rights');
    try { const { data } = await api.post(`/tickets/${id}/rights/${pid}`); window.open(data.url, '_blank', 'noopener'); await load(); }
    catch (e) { toast.error(errText(e)); } finally { setBusy(''); }
  };
  const activeGrants = (t.grants || []).filter((g) => g.active);
  const ChIcon = CHANNEL_ICON[t.channel];

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] gap-5 items-start" data-testid="ticket-detail">
      <div className={`${card} p-0 overflow-hidden flex flex-col`}>
        <div className="p-5 border-b border-zinc-100">
          <div className="flex items-start gap-3">
            <button type="button" onClick={() => navigate('/tickets')} className="xl:hidden w-9 h-9 rounded-full bg-zinc-100 flex items-center justify-center"><X className="w-4 h-4" /></button>
            <div className="flex-1 min-w-0">
              <p className="text-[12px] text-zinc-400 flex items-center gap-1.5">#{t.number}{ChIcon && <><ChIcon className="w-3.5 h-3.5" />{t.channel}</>} · opened {ago(t.created_at)}</p>
              <h2 className="mt-0.5 font-display text-[22px] font-bold tracking-tight text-zinc-900 break-words">{t.subject}</h2>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Select value={t.status} onValueChange={(v) => act('status', () => api.put(`/tickets/${id}/status`, { status: v }))}>
              <SelectTrigger className="h-9 w-auto min-w-[150px] rounded-full bg-zinc-100 border-0 text-[12.5px]" data-testid="ticket-status"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(STATUS_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={t.assigned_to || 'none'} onValueChange={(v) => act('assign', () => api.put(`/tickets/${id}/assign`, { staff_id: v === 'none' ? null : v }))}>
              <SelectTrigger className="h-9 w-auto min-w-[170px] rounded-full bg-zinc-100 border-0 text-[12.5px]" data-testid="ticket-assign"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {colleagues.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}{s.id === staff?.id ? ' (me)' : ''}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={t.priority} onValueChange={(v) => act('prio', () => api.put(`/tickets/${id}/priority`, { priority: v }))}>
              <SelectTrigger className={`h-9 w-auto min-w-[110px] rounded-full bg-zinc-100 border-0 text-[12.5px] ${PRIORITY_TONE[t.priority]}`}><SelectValue /></SelectTrigger>
              <SelectContent>{['low', 'normal', 'high', 'urgent'].map((k) => <SelectItem key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</SelectItem>)}</SelectContent>
            </Select>
            {!t.assigned_to && <button type="button" className={primary} onClick={() => act('take', () => api.put(`/tickets/${id}/assign`, { staff_id: staff.id }), 'Ticket is yours')}>Take it</button>}
          </div>
        </div>

        <div className="px-5 py-4 space-y-3 max-h-[calc(100vh-430px)] min-h-[260px] overflow-y-auto bg-zinc-50/50" data-testid="ticket-thread">
          {(t.messages || []).map((m) => {
            const mineSide = m.by_kind === 'staff';
            if (m.by_kind === 'system') return <p key={m.id} className="text-center text-[11.5px] text-zinc-400">{m.text}</p>;
            return (
              <div key={m.id} className={`flex gap-2.5 ${mineSide ? 'flex-row-reverse' : ''}`}>
                <Avatar name={m.by_name} color={mineSide ? '#7380b6' : '#94a3b8'} src={mineSide ? colleagues.find((x) => x.id === m.by_id)?.avatar : undefined} />
                <div className={`max-w-[78%] ${mineSide ? 'items-end' : 'items-start'} flex flex-col`}>
                  <p className="text-[11px] text-zinc-400 mb-1">{m.by_name}{m.internal ? ' · internal note' : ''} · {ago(m.at)}</p>
                  <div className={`rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words ${m.internal ? 'bg-amber-100 text-amber-900 border border-amber-200' : mineSide ? 'bg-[#7380b6] text-white' : 'bg-white text-zinc-800 border border-zinc-100'}`}>
                    {m.text}
                    {(m.attachments || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{m.attachments.map((f, i) => (f.id ? <FileChip key={f.id} f={f} /> : <span key={i} className="text-[11.5px] opacity-70">{f.name}</span>))}</div>}
                  </div>
                  {m.unverified && <p className="mt-1 text-[11px] text-red-600" data-testid="msg-unverified" title={m.auth}>⚠ Sender of this e-mail not verified{m.auth ? ` — ${m.auth}` : ''}</p>}
                  {m.mail && <p className={`mt-1 text-[11px] ${m.mail.sent ? 'text-zinc-400' : 'text-amber-700'}`} data-testid="mail-note"><Mail className="w-3 h-3 inline mr-1" />{m.mail.note}</p>}
                </div>
              </div>
            );
          })}
          <div ref={end} />
        </div>

        {t.status !== 'closed' && (
          <form onSubmit={reply} className={`p-3 border-t ${internal ? 'border-amber-200 bg-amber-50' : 'border-zinc-100'}`}>
            {files.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{files.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-[11.5px]">{f.name}<X className="w-3 h-3 cursor-pointer" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} /></span>))}</div>}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} data-testid="reply-text"
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) reply(e); }}
              placeholder={internal ? 'Internal note — only Koodh Support sees this' : ['email', 'website'].includes(t.channel) ? `E-mail to ${t.customer_email} — sent from ${t.mail?.mailbox || 'info@koodh.com'}…` : `Reply to ${t.customer_name || 'the customer'}…`}
              className="w-full resize-none rounded-2xl bg-white px-4 py-3 text-[13.5px] outline-none focus:ring-1 focus:ring-[#7380b6] border border-zinc-100" />
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <input ref={fileInput} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
              <button type="button" onClick={() => fileInput.current?.click()} className="h-9 w-9 rounded-full bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center" title="Attach"><Paperclip className="w-4 h-4" /></button>
              <button type="button" onClick={() => setInternal(!internal)} data-testid="internal-toggle"
                className={`h-9 px-3 rounded-full text-[12.5px] inline-flex items-center gap-1.5 ${internal ? 'bg-amber-200 text-amber-900' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}><NotePencil className="w-4 h-4" />Internal note</button>
              <TemplatePicker use="ticket" context={{ ticket_id: id }} className="bg-zinc-100" onPick={(x) => setText((cur) => (cur.trim() ? `${cur}\n\n${x}` : x))} />
              <span className="flex-1 text-[11px] text-zinc-400 hidden md:block">Ctrl + Enter sends</span>
              {!internal && t.status !== 'solved' && <button type="button" disabled={busy === 'reply'} className={softBtn}
                onClick={async () => { await reply(); await act('status', () => api.put(`/tickets/${id}/status`, { status: 'waiting' })); }}>Send & wait on customer</button>}
              <button type="submit" disabled={busy === 'reply' || (!text.trim() && !files.length)} className={internal ? 'h-10 px-4 rounded-full bg-amber-500 hover:bg-amber-600 text-white text-[13px] font-medium inline-flex items-center gap-2' : primary} data-testid="reply-send">
                {busy === 'reply' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}{internal ? 'Add note' : 'Send'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="space-y-5">
        <ContactCard ticket={t} onChanged={load} />
        <AccountCard ticket={t} onChanged={load} />
        <div className={card}>
          <p className="text-[12px] font-medium text-zinc-400 mb-2">Category</p>
          <Select value={t.category_id || 'none'} onValueChange={(v) => act('cat', () => api.put(`/tickets/${id}/category`, { category_id: v === 'none' ? null : v }), 'Category changed')}>
            <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="ticket-category"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No category</SelectItem>
              {cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}{c.assignee_name ? ` → ${c.assignee_name}` : ''}</SelectItem>)}
            </SelectContent>
          </Select>
          {seeTasks && <><div className="mt-4 flex items-center justify-between">
            <p className="text-[12px] font-medium text-zinc-400">Tasks</p>
            <button type="button" onClick={() => setTaskOpen(true)} className="text-[12px] text-[#5f6ca3] hover:underline" data-testid="ticket-add-task">+ Task</button>
          </div>
          {tasks.length ? <ul className="divide-y divide-zinc-100">{tasks.map((x) => <TaskRow key={x.id} t={x} onChange={loadTasks} compact />)}</ul>
            : <p className="text-[12px] text-zinc-400 py-1">No tasks for this ticket.</p>}
          <NewTaskDialog open={taskOpen} onOpenChange={setTaskOpen} ticket={t} onDone={() => { loadTasks(); load(); }} /></>}
        </div>
        <div className={card}>
          <p className="text-[12px] font-medium text-zinc-400 mb-2">Customer</p>
          <div className="flex items-center gap-3">
            <Avatar name={t.customer_name || t.customer_email} color="#94a3b8" size="w-10 h-10 text-[14px]" />
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-zinc-900 truncate">{t.customer_name || '—'}</p>
              <p className="text-[12px] text-zinc-500 truncate">{t.customer_email}</p>
            </div>
          </div>
          <div className="mt-3 space-y-1.5 text-[12.5px]">
            <p className="flex items-center gap-2 text-zinc-600"><Globe className="w-3.5 h-3.5 text-zinc-400" />{t.tenant_name || 'No site/workspace'} <PlatformPill platform={t.platform} name={t.platform_name} /></p>
            {t.page_url && <p className="flex items-center gap-2 text-zinc-600 min-w-0"><ExternalLink className="w-3.5 h-3.5 text-zinc-400 shrink-0" /><span className="truncate">{t.page_url}</span></p>}
            {t.diagnostics?.summary && <p className="flex items-center gap-2 text-zinc-600"><User className="w-3.5 h-3.5 text-zinc-400" />{t.diagnostics.summary.pages} pages · {t.diagnostics.summary.failed_requests} failed requests · {t.diagnostics.summary.errors} errors</p>}
          </div>
        </div>

        {t.platform !== 'email' && <div className={card}>
          <div className="flex items-center gap-2 mb-1"><ShieldCheck className="w-4 h-4 text-[#5f6ca3]" /><p className="text-[14px] font-semibold text-zinc-900">Support rights</p></div>
          <p className="text-[12px] text-zinc-500 mb-3">Admin rights on this customer while the ticket is open. Logged.</p>
          <div className="space-y-2">
            {platforms.filter((p) => p.enabled !== false).map((p) => (
              <button key={p.id} type="button" disabled={busy === 'rights' || ['solved', 'closed'].includes(t.status)} onClick={() => openRights(p.id)} data-testid={`rights-${p.id}`}
                className={`w-full ${p.id === t.platform ? primary : softBtn} justify-center`}>
                {p.id === 'vdc' ? <Server className="w-4 h-4" /> : <ExternalLink className="w-4 h-4" />}
                {p.id === 'vdc' ? 'VDC support mode' : `Open in ${p.name}`}
              </button>
            ))}
            {platforms.length === 0 && <p className="text-[12px] text-zinc-400">No platform connected yet.</p>}
          </div>
          {activeGrants.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {activeGrants.map((g) => (
                <li key={g.id} className="flex items-center gap-2 rounded-2xl bg-emerald-500/[0.08] px-3 py-2 text-[12px] text-emerald-800">
                  <ShieldCheck className="w-3.5 h-3.5" /><span className="flex-1 min-w-0 truncate">{g.staff_name} · {PLATFORM_LABEL[g.platform] || g.platform}</span>
                  <button type="button" title="Take the rights away now" onClick={() => act('revoke', () => api.post(`/tickets/${id}/rights/${g.id}/revoke`), 'Rights ended')}><ShieldOff className="w-3.5 h-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>}

        <div className={card}>
          <div className="flex items-center gap-2 mb-2"><History className="w-4 h-4 text-zinc-500" /><p className="text-[14px] font-semibold text-zinc-900">History</p></div>
          <ul className="space-y-1.5 max-h-60 overflow-y-auto">
            {[...(t.events || [])].reverse().map((e, i) => (
              <li key={i} className="text-[12px] text-zinc-600"><span className="text-zinc-400">{ago(e.at)}</span> · {e.text}{e.by ? <span className="text-zinc-400"> — {e.by}</span> : null}</li>
            ))}
          </ul>
          {(t.history || []).length > 0 && (
            <>
              <p className="mt-4 mb-1.5 text-[12px] font-medium text-zinc-400">Earlier tickets of this customer</p>
              {t.history.map((h) => <Link key={h.id} to={`/tickets/${h.id}`} className="flex items-center gap-2 py-1 text-[12.5px] text-zinc-700 hover:text-[#5f6ca3]"><span className="font-mono text-zinc-400">#{h.number}</span><span className="flex-1 truncate">{h.subject}</span><StatusPill status={h.status} /></Link>)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function NewTicketDialog({ open, onOpenChange }) {
  const navigate = useNavigate();
  const [f, setF] = useState({ subject: '', text: '', platform: '', tenant_name: '', customer_name: '', customer_email: '', priority: 'normal' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target ? e.target.value : e });
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const { data } = await api.post('/tickets', f); onOpenChange(false); navigate(`/tickets/${data.id}`); }
    catch (err) { toast.error(errText(err)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-xl rounded-[28px] p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">New ticket</DialogTitle>
          <DialogDescription className="text-zinc-500">For a question that came in by phone or email. It is assigned to you.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3 mt-2">
          <input className={field} value={f.subject} onChange={set('subject')} placeholder="Subject" required minLength={2} />
          <div className="grid grid-cols-2 gap-2.5">
            <input className={field} value={f.customer_name} onChange={set('customer_name')} placeholder="Customer name" />
            <input className={field} type="email" value={f.customer_email} onChange={set('customer_email')} placeholder="Customer email" />
            <Select value={f.platform || 'none'} onValueChange={(v) => setF({ ...f, platform: v === 'none' ? '' : v })}>
              <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">No platform</SelectItem><SelectItem value="clara">Clara</SelectItem><SelectItem value="campaigns">Clara Campaigns</SelectItem><SelectItem value="vdc">VDC</SelectItem></SelectContent>
            </Select>
            <input className={field} value={f.tenant_name} onChange={set('tenant_name')} placeholder="Site / workspace" />
          </div>
          <textarea value={f.text} onChange={set('text')} rows={5} placeholder="What is the question?" className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" />
          <div className="flex justify-end gap-2"><button type="button" className={softBtn} onClick={() => onOpenChange(false)}>Cancel</button><button type="submit" disabled={busy} className={primary}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}Create</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
