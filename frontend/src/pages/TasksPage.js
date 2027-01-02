import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import PageHeader from '../components/PageHeader';
import { card, softBtn, primary, field, Avatar, Empty } from '../components/bits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { api, ago, errText } from '../lib/api';
import { useLive } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Plus, ListChecks, Check, Circle, Play, Clock, Ticket } from '../lib/icons';
import { Switch } from '../components/ui/switch';
import { useNavigate } from 'react-router-dom';
import BrandMark from '../components/BrandMark';

/* Tasks: work you give a colleague (or yourself) — with a due date, a category and optionally a ticket. */
const VIEWS = [['mine', 'Mine'], ['given', 'Given to others'], ['open', 'Everyone'], ['done', 'Done']];
const STATUS = { todo: ['To do', Circle, 'text-zinc-400'], doing: ['Doing', Play, 'text-[#7380b6]'], done: ['Done', Check, 'text-emerald-600'], cancelled: ['Cancelled', Check, 'text-zinc-400'] };

export function CategoryPill({ name, color }) {
  if (!name) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap" style={{ background: `${color || '#7380b6'}1f`, color: color || '#4f5c95' }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: color || '#7380b6' }} />{name}
    </span>
  );
}

function due(at) {
  if (!at) return null;
  const d = new Date(at);
  const late = d < new Date();
  const label = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return <span className={`inline-flex items-center gap-1 text-[11.5px] ${late ? 'text-red-600 font-medium' : 'text-zinc-500'}`}><Clock className="w-3 h-3" />{late ? 'Late · ' : ''}{label}</span>;
}

export function NewTaskDialog({ open, onOpenChange, ticket, onDone }) {
  const { staff: me } = useAuth();
  const [staff, setStaff] = useState([]);
  const [cats, setCats] = useState([]);
  const [f, setF] = useState({ title: '', notes: '', assignee_id: '', category_id: '', due_at: '' });
  useEffect(() => {
    if (!open) return;
    setF({ title: ticket ? `#${ticket.number} ` : '', notes: '', assignee_id: me?.id || '', category_id: ticket?.category_id || '', due_at: '' });
    api.get('/staff').then(({ data }) => setStaff(data.staff.filter((s) => !s.disabled))).catch(() => {});
    api.get('/categories').then(({ data }) => setCats(data.categories.filter((c) => c.active !== false))).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/tasks', { ...f, assignee_id: f.assignee_id || null, category_id: f.category_id || null,
        due_at: f.due_at ? new Date(f.due_at).toISOString() : null, ticket_id: ticket?.id || null });
      toast.success(data.assignee_id === me?.id ? 'Task added' : `Task given to ${data.assignee_name}`);
      onOpenChange(false); onDone?.(data);
    } catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">New task</DialogTitle>
          <DialogDescription className="text-zinc-500">{ticket ? `For ticket #${ticket.number} — ${ticket.subject}` : 'For yourself or a colleague. They see it right away.'}</DialogDescription></DialogHeader>
        <form onSubmit={save} className="space-y-3 mt-2">
          <input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="What needs to happen" required minLength={2} autoFocus data-testid="task-title" />
          <textarea className="w-full rounded-2xl bg-zinc-100 px-4 py-3 text-[13px] outline-none focus:ring-1 focus:ring-[#7380b6]" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Notes (optional)" />
          <div className="grid grid-cols-2 gap-3">
            <Select value={f.assignee_id} onValueChange={(v) => setF({ ...f, assignee_id: v })}>
              <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]" data-testid="task-assignee"><SelectValue placeholder="Who" /></SelectTrigger>
              <SelectContent>{staff.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}{s.id === me?.id ? ' (you)' : ''}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={f.category_id || 'none'} onValueChange={(v) => setF({ ...f, category_id: v === 'none' ? '' : v })}>
              <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent><SelectItem value="none">No category</SelectItem>{cats.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <label className="block"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">Due (optional)</span>
            <input type="datetime-local" className={field} value={f.due_at} onChange={(e) => setF({ ...f, due_at: e.target.value })} /></label>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={softBtn} onClick={() => onOpenChange(false)}>Cancel</button>
            <button type="submit" className={primary} data-testid="task-save"><Plus className="w-4 h-4" />Add task</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function AgentDialog({ task, onClose, onChanged }) {
  const navigate = useNavigate();
  const [cons, setCons] = useState([]);
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!task) return;
    setA({ enabled: true, connector_ids: [], schedule: 'none', time: '08:00', weekday: 0, ...(task.agent || {}) });
    api.get('/connectors').then(({ data }) => setCons(data.connectors.filter((c) => c.enabled))).catch(() => {});
  }, [task]);
  if (!task || !a) return null;
  const save = async () => {
    try { const { data } = await api.put(`/tasks/${task.id}/agent`, a); onChanged?.(data); toast.success(a.enabled ? 'The agent takes this task' : 'Agent off for this task'); return true; }
    catch (e) { toast.error(errText(e)); return false; }
  };
  const runNow = async () => {
    setBusy(true);
    try { if (!(await save())) return; const { data } = await api.post(`/tasks/${task.id}/run`); onClose(); navigate(`/agent?run=${data.id}`); }
    catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!task} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-lg rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl flex items-center gap-2"><BrandMark brand="claude" className="w-5 h-5" />Give to the agent</DialogTitle>
          <DialogDescription className="text-zinc-500">“{task.title}” — the title and notes are the instructions. Changes wait for {task.assignee_name || 'the person responsible'} (tools on Ask).</DialogDescription></DialogHeader>
        <div className="space-y-4 mt-2">
          <label className="flex items-center justify-between text-[13px] text-zinc-800 px-1">The agent may carry out this task<Switch checked={a.enabled} onCheckedChange={(v) => setA({ ...a, enabled: v })} data-testid="task-agent-on" /></label>
          <div>
            <p className="text-[12px] font-medium text-zinc-500 mb-1.5 px-1">Connectors (none chosen: all)</p>
            <div className="flex flex-wrap gap-1.5">
              {cons.length === 0 && <p className="text-[12px] text-zinc-400 px-1">No connectors yet (Manager settings).</p>}
              {cons.map((c) => { const on = a.connector_ids.includes(c.id); return (
                <button key={c.id} type="button" onClick={() => setA({ ...a, connector_ids: on ? a.connector_ids.filter((x) => x !== c.id) : [...a.connector_ids, c.id] })}
                  className={`h-8 px-3 rounded-full text-[12px] ${on ? 'bg-[#7380b6] text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>{c.name}</button>); })}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Select value={a.schedule} onValueChange={(v) => setA({ ...a, schedule: v })}>
              <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px] col-span-3 sm:col-span-1"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="none">When I start it</SelectItem><SelectItem value="due">At the due time</SelectItem><SelectItem value="daily">Every day</SelectItem><SelectItem value="weekly">Every week</SelectItem></SelectContent>
            </Select>
            {['daily', 'weekly'].includes(a.schedule) && <input type="time" className={field} value={a.time || '08:00'} onChange={(e) => setA({ ...a, time: e.target.value })} />}
            {a.schedule === 'weekly' && (
              <Select value={String(a.weekday ?? 0)} onValueChange={(v) => setA({ ...a, weekday: Number(v) })}>
                <SelectTrigger className="h-10 rounded-2xl bg-zinc-100 border-0 text-[13px]"><SelectValue /></SelectTrigger>
                <SelectContent>{DAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </div>
          {task.agent_last && <p className="text-[12px] text-zinc-500 px-1">Last run {ago(task.agent_last.at)} · {task.agent_last.status}: {task.agent_last.summary}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={softBtn} onClick={async () => { if (await save()) onClose(); }}>Save</button>
            <button type="button" className={primary} disabled={!a.enabled || busy} onClick={runNow} data-testid="task-agent-run"><Play className="w-4 h-4" />Run now</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TaskRow({ t, onChange, showAssignee = true, compact = false, onAgent }) {
  const set = async (patch) => { try { const { data } = await api.patch(`/tasks/${t.id}`, patch); onChange?.(data); } catch (e) { toast.error(errText(e)); } };
  const [label, Icon, tone] = STATUS[t.status] || STATUS.todo;
  const next = t.status === 'todo' ? 'doing' : t.status === 'doing' ? 'done' : 'todo';
  return (
    <li className="py-3 flex items-start gap-3" data-testid={`task-${t.id}`}>
      <button type="button" onClick={() => set({ status: next })} title={`${label} — click: ${STATUS[next][0]}`}
        className={`mt-0.5 w-7 h-7 shrink-0 rounded-full flex items-center justify-center ${t.status === 'done' ? 'bg-emerald-500/[0.12]' : 'bg-zinc-100 hover:bg-zinc-200'}`}>
        <Icon className={`w-3.5 h-3.5 ${tone}`} />
      </button>
      <div className="flex-1 min-w-0">
        <p className={`text-[13.5px] ${t.status === 'done' || t.status === 'cancelled' ? 'line-through text-zinc-400' : 'text-zinc-900 font-medium'}`}>{t.title}</p>
        {t.notes && !compact && <p className="text-[12px] text-zinc-500 whitespace-pre-wrap line-clamp-2">{t.notes}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <CategoryPill name={t.category_name} color={t.category_color} />
          {t.agent?.enabled && <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium bg-[#7380b6]/[0.12] text-[#4f5c95]"><BrandMark brand="claude" className="w-3 h-3" />Agent{t.agent.next_run_at ? ` · next ${new Date(t.agent.next_run_at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</span>}
          {due(t.due_at)}
          {compact && <span className="text-[11.5px] text-zinc-500">{t.assignee_name}</span>}
          {t.ticket_id && !compact && <Link to={`/tickets/${t.ticket_id}`} className="inline-flex items-center gap-1 text-[11.5px] text-[#5f6ca3] hover:underline"><Ticket className="w-3 h-3" />#{t.ticket_number}</Link>}
          {!compact && <span className="text-[11px] text-zinc-400">{t.created_by && t.created_by !== t.assignee_name ? `from ${t.created_by} · ` : ''}{ago(t.created_at)}</span>}
        </div>
      </div>
      {showAssignee && !compact && <span className="flex items-center gap-2 text-[12px] text-zinc-600 shrink-0"><Avatar name={t.assignee_name} size="w-6 h-6 text-[10px]" />{t.assignee_name}</span>}
      {onAgent && !compact && <button type="button" onClick={() => onAgent(t)} className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-[#7380b6] hover:text-white text-zinc-500 flex items-center justify-center shrink-0" title="Give to the Noxdock agent" data-testid={`agent-${t.id}`}><BrandMark brand="claude" className="w-4 h-4" /></button>}
      {t.status !== 'done' && t.status !== 'cancelled' && !compact && (
        <button type="button" onClick={() => set({ status: 'cancelled' })} className="text-[11.5px] text-zinc-400 hover:text-zinc-700 shrink-0">Cancel</button>
      )}
    </li>
  );
}

export default function TasksPage() {
  const [view, setView] = useState('mine');
  const [cat, setCat] = useState('');
  const [cats, setCats] = useState([]);
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [agentFor, setAgentFor] = useState(null);
  const load = useCallback(() => api.get('/tasks', { params: { view, category: cat } }).then(({ data: d }) => setData(d)).catch(() => {}), [view, cat]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get('/categories').then(({ data: d }) => setCats(d.categories.filter((c) => c.active !== false))).catch(() => {}); }, []);
  useLive(useCallback((m) => { if (m.t === 'task.assigned') load(); }, [load]));
  const tasks = data?.tasks || [];
  return (
    <div data-testid="tasks-page">
      <PageHeader title="Tasks" subtitle="Work for yourself or a colleague — with a due date, a category and, if you like, a ticket."
        actions={<button type="button" className={primary} onClick={() => setOpen(true)} data-testid="new-task"><Plus className="w-4 h-4" />New task</button>} />
      <div className={card}>
        <div className="flex flex-wrap items-center gap-1.5 mb-2">
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setView(k)} className={`h-8 px-3 rounded-full text-[12.5px] ${view === k ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>
              {label}{k === 'mine' && data?.counts?.mine ? ` · ${data.counts.mine}` : ''}
            </button>
          ))}
          <span className="mx-1 h-5 w-px bg-zinc-200" />
          <button type="button" onClick={() => setCat('')} className={`h-7 px-2.5 rounded-full text-[11.5px] ${!cat ? 'bg-[#7380b6] text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}>All categories</button>
          {cats.map((c) => (
            <button key={c.id} type="button" onClick={() => setCat(c.id)} className={`h-7 px-2.5 rounded-full text-[11.5px] inline-flex items-center gap-1.5 ${cat === c.id ? 'bg-[#7380b6] text-white' : 'text-zinc-500 hover:bg-zinc-100'}`}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />{c.name}
            </button>
          ))}
        </div>
        {!data ? <div className="h-40 rounded-2xl clara-skel" /> : tasks.length === 0 ? <Empty icon={ListChecks} title={view === 'mine' ? 'Nothing on your list.' : 'No tasks here.'} /> : (
          <ul className="divide-y divide-zinc-100">{tasks.map((t) => <TaskRow key={t.id} t={t} onChange={load} showAssignee={view !== 'mine'} onAgent={setAgentFor} />)}</ul>
        )}
      </div>
      <NewTaskDialog open={open} onOpenChange={setOpen} onDone={load} />
      <AgentDialog task={agentFor} onClose={() => setAgentFor(null)} onChanged={load} />
    </div>
  );
}
