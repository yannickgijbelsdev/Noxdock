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

export function TaskRow({ t, onChange, showAssignee = true, compact = false }) {
  const set = async (patch) => { try { const { data } = await api.patch(`/tasks/${t.id}`, patch); onChange?.(data); } catch (e) { toast.error(errText(e)); } };
  const [label, Icon, tone] = STATUS[t.status] || STATUS.todo;
  const next = t.status === 'todo' ? 'doing' : t.status === 'doing' ? 'done' : 'todo';
  return (
    <li className="py-3 flex items-start gap-3" data-testid={`task-${t.id}`}>
      <button type="button" onClick={() => set({ status: next })} title={`${label} — click: ${STATUS[next][0]}`}
        className={`mt-0.5 w-7 h-7 shrink-0 rounded-full flex items-center justify-center ${t.status === 'done' ? 'bg-emerald-500/12' : 'bg-zinc-100 hover:bg-zinc-200'}`}>
        <Icon className={`w-3.5 h-3.5 ${tone}`} />
      </button>
      <div className="flex-1 min-w-0">
        <p className={`text-[13.5px] ${t.status === 'done' || t.status === 'cancelled' ? 'line-through text-zinc-400' : 'text-zinc-900 font-medium'}`}>{t.title}</p>
        {t.notes && !compact && <p className="text-[12px] text-zinc-500 whitespace-pre-wrap line-clamp-2">{t.notes}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <CategoryPill name={t.category_name} color={t.category_color} />
          {due(t.due_at)}
          {compact && <span className="text-[11.5px] text-zinc-500">{t.assignee_name}</span>}
          {t.ticket_id && !compact && <Link to={`/tickets/${t.ticket_id}`} className="inline-flex items-center gap-1 text-[11.5px] text-[#5f6ca3] hover:underline"><Ticket className="w-3 h-3" />#{t.ticket_number}</Link>}
          {!compact && <span className="text-[11px] text-zinc-400">{t.created_by && t.created_by !== t.assignee_name ? `from ${t.created_by} · ` : ''}{ago(t.created_at)}</span>}
        </div>
      </div>
      {showAssignee && !compact && <span className="flex items-center gap-2 text-[12px] text-zinc-600 shrink-0"><Avatar name={t.assignee_name} size="w-6 h-6 text-[10px]" />{t.assignee_name}</span>}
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
          <ul className="divide-y divide-zinc-100">{tasks.map((t) => <TaskRow key={t.id} t={t} onChange={load} showAssignee={view !== 'mine'} />)}</ul>
        )}
      </div>
      <NewTaskDialog open={open} onOpenChange={setOpen} onDone={load} />
    </div>
  );
}
