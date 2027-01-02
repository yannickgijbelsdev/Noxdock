import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import KoodhGreeting from '../components/shell/KoodhGreeting';
import { STATUS_OPTIONS, shownStatus } from '../components/shell/KoodhStatus';
import StatTile from '../components/StatTile';
import { card, Avatar, Empty, PlatformPill, StatusPill, Pill } from '../components/bits';
import { CHANNELS, openFocus, teamStatus, usePresence } from '../components/Presence';
import { Switch } from '../components/ui/switch';
import { api, ago, PRIORITY_TONE } from '../lib/api';
import { send, useLive, useQueue } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import { Ticket, MessageCircle, PhoneIncoming, Inbox, Users, Clock, Phone, ListChecks } from '../lib/icons';
import { TaskRow } from './TasksPage';
import { callColleague } from '../components/TeamCallLayer';
import BrandMark from '../components/BrandMark';

/* Home: your place in the queue, what is waiting right now, your tickets, and who of Koodh Support is on. */
export default function QueuePage() {
  const { staff } = useAuth();
  const [p, setPresence, auto] = usePresence();
  const navigate = useNavigate();
  const q = useQueue();
  const [data, setData] = useState(null);
  const may = (pg) => !staff?.pages || staff.pages.includes(pg);
  const seeTickets = may('tickets');
  const load = useCallback(() => (seeTickets ? api.get('/tickets', { params: { status: 'active' } }).then(({ data: d }) => setData(d)).catch(() => {}) : Promise.resolve()), [seeTickets]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  useLive(useCallback((m) => { if (m.t?.startsWith('ticket.')) load(); }, [load]));

  const mine = (data?.tickets || []).filter((t) => t.assigned_to === staff?.id);
  const unassigned = (data?.tickets || []).filter((t) => !t.assigned_to);
  const team = [...(q.staff || [])].sort((a, b) => Number(b.connected) - Number(a.connected) || (a.name || '').localeCompare(b.name || ''));
  const cur = shownStatus(p.status, auto);
  const chosen = STATUS_OPTIONS.find((x) => x.id === p.status) || STATUS_OPTIONS[0];
  const focusing = p.status === 'focus';
  const takes = CHANNELS.filter(([k]) => (focusing ? p.focus?.[k] : p.status === 'online' && p[k] !== false)).map(([, l]) => l.toLowerCase());

  return (
    <div data-testid="queue-page">
      <div className="mb-8">
        <KoodhGreeting name={staff?.name} focusing={focusing} clock={false}
          focus={{ since: p.since, until: p.focus?.until }} onChangeFocus={openFocus} onFocusOff={() => setPresence({ status: 'online' })}
          actions={[{ label: 'Tickets', onClick: () => navigate('/tickets'), primary: true }, { label: 'Live chats', onClick: () => navigate('/live') }]} />
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-5">
        <div className={card}>
          <div className="flex items-center gap-4 flex-wrap">
            <span className={`w-12 h-12 rounded-2xl flex items-center justify-center ${p.status === 'online' ? 'bg-emerald-500/[0.12]' : focusing ? 'bg-violet-500/[0.12]' : 'bg-zinc-100'}`}>
              <span className={`w-3.5 h-3.5 rounded-full ${cur.dot} ${p.status === 'online' && !auto ? 'nx-pulse' : ''}`} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[16px] font-semibold text-zinc-900" data-testid="my-status">{cur.label}{cur.id !== chosen.id ? ` · ${chosen.label}` : ''}</p>
              <p className="text-[12.5px] text-zinc-500">
                {takes.length ? `You take ${takes.join(', ')}` : 'Nothing new comes to you'}{p.since ? ` · since ${ago(p.since)}` : ''} · also in Clara, Campaigns and VDC
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2" data-testid="status-chips">
            {STATUS_OPTIONS.map((o) => (
              <button key={o.id} type="button" onClick={() => (o.id === 'focus' ? openFocus() : setPresence({ status: o.id }))}
                className={`h-9 px-3.5 rounded-full text-[13px] font-medium inline-flex items-center gap-2 transition-colors ${p.status === o.id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                data-testid={`status-chip-${o.id}`}>
                <span className={`w-2 h-2 rounded-full ${o.dot}`} />{o.label}
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[['tickets', 'Tickets', Ticket], ['chat', 'Live chat', MessageCircle], ['calls', 'Calls', Phone]].map(([k, label, Icon]) => (
              <label key={k} className="rounded-2xl bg-zinc-50 vdc-soft-panel px-3.5 py-3 flex items-center gap-2.5 cursor-pointer" title={focusing ? 'In focus: change what still comes through with Change' : 'What you take when you are online'}>
                <Icon className="w-4 h-4 text-zinc-500" />
                <span className="flex-1 text-[13px] text-zinc-700">{label}</span>
                <Switch checked={focusing ? !!p.focus?.[k] : p[k] !== false} onCheckedChange={(v) => setPresence(focusing ? { focus: { [k]: v } } : { [k]: v })} />
              </label>
            ))}
          </div>
          {(seeTickets || may('live')) && <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {seeTickets && <StatTile icon={Inbox} label="Unassigned" value={data?.counts?.unassigned ?? '…'} tone={data?.counts?.unassigned ? 'warn' : 'default'} />}
            {seeTickets && <StatTile icon={Ticket} label="Mine, open" value={data?.counts?.mine ?? '…'} />}
            {may('live') && <StatTile icon={MessageCircle} label="Chats waiting" value={(q.chats || []).length} tone={(q.chats || []).length ? 'warn' : 'default'} />}
            {may('live') && <StatTile icon={PhoneIncoming} label="Calls ringing" value={(q.calls || []).length} tone={(q.calls || []).length ? 'danger' : 'default'} />}
          </div>}
        </div>

        <div className={card}>
          <div className="flex items-center gap-2 mb-3"><Users className="w-4 h-4 text-zinc-500" /><p className="text-[14px] font-semibold text-zinc-900">Koodh Support now</p></div>
          {team.length === 0 ? <p className="text-[13px] text-zinc-400 py-6 text-center">Nobody yet.</p> : (
            <ul className="space-y-1.5">
              {team.map((s) => {
                const pr = teamStatus(s);
                return (
                  <li key={s.id} className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 ${s.connected ? '' : 'opacity-60'}`}>
                    <span className="relative"><Avatar name={s.name} color={s.avatar_color} src={s.avatar} /><span className={`absolute -right-0.5 -bottom-0.5 w-3 h-3 rounded-full ring-2 ring-white ${pr.dot}`} /></span>
                    <span className="flex-1 min-w-0 text-[13px] text-zinc-800 truncate">{s.name}{s.id === staff?.id ? ' (you)' : ''}</span>
                    <span className="text-[11.5px] text-zinc-400">{pr.label}</span>
                    {s.id !== staff?.id && s.connected && s.presence?.status !== 'dnd' && (
                      <button type="button" onClick={() => callColleague(s.id)} title={`Call ${s.name}`} data-testid={`call-${s.id}`}
                        className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-emerald-500 hover:text-white text-zinc-500 flex items-center justify-center transition-colors">
                        <Phone className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      <YourDay showTasks={may('tasks')} />

      {((q.chats || []).length > 0 || (q.calls || []).length > 0) && (
        <div className={`${card} mt-5`}>
          <p className="text-[14px] font-semibold text-zinc-900 mb-3">Waiting right now</p>
          <ul className="divide-y divide-zinc-100">
            {[...(q.calls || []).map((c) => ['call', c]), ...(q.chats || []).map((c) => ['chat', c])].map(([kind, c]) => (
              <li key={kind + c.id} className="py-3 flex items-center gap-3">
                {kind === 'call' ? <PhoneIncoming className="w-4 h-4 text-emerald-600" /> : <MessageCircle className="w-4 h-4 text-[#7380b6]" />}
                <span className="flex-1 min-w-0 text-[13px] text-zinc-800 truncate">{c.customer_name || c.customer_email} <span className="text-zinc-400">· {c.tenant_name}</span></span>
                <PlatformPill platform={c.platform} name={c.platform_name} />
                <span className="text-[11.5px] text-zinc-400 w-20 text-right"><Clock className="w-3 h-3 inline mr-1" />{ago(c.created_at)}</span>
                <button type="button" onClick={() => send(kind === 'call' ? { t: 'call.accept', call_id: c.id } : { t: 'chat.accept', chat_id: c.id })}
                  className={`h-9 px-4 rounded-full text-white text-[12.5px] font-medium ${kind === 'call' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#7380b6] hover:bg-[#5f6ca3]'}`}>{kind === 'call' ? 'Answer' : 'Take'}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {seeTickets && <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <TicketList title="My tickets" items={mine} empty="Nothing open for you." />
        <TicketList title="Not picked up yet" items={unassigned} empty="Every ticket has someone." />
      </div>}
    </div>
  );
}

function TicketList({ title, items, empty }) {
  return (
    <div className={card}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[14px] font-semibold text-zinc-900">{title}</p>
        <Link to="/tickets" className="text-[12.5px] text-[#5f6ca3] hover:underline">All tickets</Link>
      </div>
      {items.length === 0 ? <Empty icon={Ticket} title={empty} /> : (
        <ul className="divide-y divide-zinc-100">
          {items.slice(0, 8).map((t) => (
            <li key={t.id}>
              <Link to={`/tickets/${t.id}`} className="py-3 flex items-center gap-3 hover:bg-zinc-50 -mx-2 px-2 rounded-xl">
                <span className="text-[12px] font-mono text-zinc-400 w-12">#{t.number}</span>
                <span className="flex-1 min-w-0">
                  <span className={`block text-[13px] truncate ${t.unread_staff ? 'font-semibold text-zinc-900' : 'text-zinc-800'}`}>{t.subject}</span>
                  <span className="block text-[11.5px] text-zinc-400 truncate">{t.customer_name}{t.tenant_name ? ` · ${t.tenant_name}` : ''} · {ago(t.updated_at)}</span>
                </span>
                {t.priority !== 'normal' && <span className={`text-[11px] font-medium ${PRIORITY_TONE[t.priority]}`}>{t.priority}</span>}
                <PlatformPill platform={t.platform} name={t.platform_name} />
                <StatusPill status={t.status} />
                {t.channel === 'call' && <Pill tone="green"><Phone className="w-3 h-3" /></Pill>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


/* Your day: today in your Outlook calendar and the tasks on your name. */
const hm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function YourDay({ showTasks = true }) {
  const [cal, setCal] = useState(null);
  const [tasks, setTasks] = useState(null);
  const loadTasks = useCallback(() => (showTasks ? api.get('/tasks', { params: { view: 'mine' } }).then(({ data }) => setTasks(data.tasks)).catch(() => setTasks([])) : Promise.resolve()), [showTasks]);
  useEffect(() => {
    const loadCal = () => api.get('/me/calendar').then(({ data }) => setCal(data)).catch(() => setCal({ events: [] }));
    loadCal(); loadTasks();
    const t = setInterval(loadCal, 60000);
    return () => clearInterval(t);
  }, [loadTasks]);
  useLive(useCallback((m) => { if (m.t === 'task.assigned') loadTasks(); }, [loadTasks]));
  const today = new Date().toDateString();
  const now = Date.now();
  const events = (cal?.events || []).filter((e) => new Date(e.start).toDateString() === today || (new Date(e.start) < new Date() && new Date(e.end) > new Date()));
  return (
    <div className={`grid ${showTasks ? 'lg:grid-cols-2' : ''} gap-5 mt-5`} data-testid="your-day">
      <div className={card}>
        <div className="flex items-center gap-2 mb-3"><BrandMark brand="microsoft" className="w-4 h-4" title="Outlook calendar" /><p className="text-[14px] font-semibold text-zinc-900">Your day</p>
          <span className="ml-auto text-[11.5px] text-zinc-400">{cal?.email ? `Outlook · ${cal.email}` : ''}</span></div>
        {!cal ? <div className="h-24 rounded-2xl clara-skel" /> : cal.error ? <p className="text-[12.5px] text-amber-700">Calendar not reachable: {cal.error}</p>
          : !cal.updated_at ? <p className="text-[12.5px] text-zinc-400">Your Outlook calendar shows up here once Microsoft 365 is connected (Settings).</p>
            : events.length === 0 ? <p className="text-[13px] text-zinc-400 py-4 text-center">Nothing in your calendar today.</p> : (
              <ul className="space-y-1.5">
                {events.map((e, i) => {
                  const live = new Date(e.start).getTime() <= now && now < new Date(e.end).getTime();
                  const past = new Date(e.end).getTime() <= now;
                  return (
                    <li key={i} className={`flex items-center gap-3 rounded-2xl px-3 py-2 ${live ? 'bg-orange-50' : ''} ${past ? 'opacity-50' : ''}`}>
                      <span className="w-[86px] shrink-0 font-mono text-[12px] text-zinc-500 tabular-nums">{e.all_day ? 'All day' : `${hm(e.start)}–${hm(e.end)}`}</span>
                      <span className={`w-1.5 h-6 rounded-full shrink-0 ${e.show_as === 'busy' || e.show_as === 'oof' ? 'bg-[#f97316]' : e.show_as === 'tentative' ? 'bg-amber-300' : 'bg-zinc-200'}`} />
                      <span className="flex-1 min-w-0"><span className="block text-[13px] text-zinc-900 truncate">{e.subject}</span>
                        {(e.location || e.online) && <span className="block text-[11.5px] text-zinc-400 truncate">{e.location || 'Online meeting'}</span>}</span>
                      {live && <span className="text-[11px] font-medium text-orange-700">Now</span>}
                    </li>
                  );
                })}
              </ul>
            )}
      </div>
      {showTasks && <div className={card}>
        <div className="flex items-center gap-2 mb-1"><ListChecks className="w-4 h-4 text-zinc-500" /><p className="text-[14px] font-semibold text-zinc-900">Your tasks</p>
          <Link to="/tasks" className="ml-auto text-[12.5px] text-[#5f6ca3] hover:underline">All tasks</Link></div>
        {!tasks ? <div className="h-24 rounded-2xl clara-skel" /> : tasks.length === 0 ? <Empty icon={ListChecks} title="Nothing on your list." /> : (
          <ul className="divide-y divide-zinc-100">{tasks.slice(0, 6).map((t) => <TaskRow key={t.id} t={t} onChange={loadTasks} showAssignee={false} />)}</ul>
        )}
      </div>}
    </div>
  );
}
