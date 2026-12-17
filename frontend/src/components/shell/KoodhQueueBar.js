import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

/*
 * The Koodh Support Queue bar — Clara's bar, now fed by Noxdock, on Clara, Clara Campaigns, VDC and
 * Noxdock itself. It shows while your status is Online or Focus. Copied as-is into each app.
 *   <KoodhQueueBar load={async () => data | null} open={(path) => …} />
 * load() returns Noxdock's queue-bar data (or null when this account isn't linked);
 * open('/tickets/<id>') goes to Noxdock (a new tab on the platforms, a route inside Noxdock).
 */
const BLUE = '#004cb4';
const COLLAPSE_KEY = 'koodh-queue-bar-collapsed';
const POLL = 15000;
const DOT = { online: 'bg-emerald-500', away: 'bg-amber-500', focus: 'bg-violet-500', dnd: 'bg-[#f43f5e]' };
const LABEL = { online: 'Online', away: 'Away', focus: 'Focus', dnd: 'Do not disturb' };
const TICKET = { open: ['Open', 'bg-[#004cb4]/10 text-[#004cb4]'], in_progress: ['In progress', 'bg-amber-100 text-amber-800'], waiting: ['Waiting on customer', 'bg-zinc-100 text-zinc-600'] };

export function KoodhMark({ className = 'w-5 h-5', color = BLUE }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path d="M26 8 13.5 20 26 32" fill="none" stroke={color} strokeWidth="5" strokeLinecap="square" />
    </svg>
  );
}
const Chevron = ({ up }) => (
  <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} />
  </svg>
);
const Cross = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
);

function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

/** hh:mm:ss since a moment, ticking. */
function useSince(iso) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!iso) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return '';
  const s = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

function Avatar({ p, size = 'w-7 h-7', photos }) {
  if (photos && p.avatar) return <img src={p.avatar} alt="" className={`${size} rounded-full object-cover`} />;
  return (
    <span className={`${size} rounded-full inline-flex items-center justify-center text-white text-[11px] font-semibold`} style={{ background: p.avatar_color || '#7380b6' }}>
      {(p.name || '?').charAt(0).toUpperCase()}
    </span>
  );
}

export default function KoodhQueueBar({ load, open, photos = false, pulse = 0 }) {
  const [data, setData] = useState(null);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } });
  const [list, setList] = useState(false);
  const refresh = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    Promise.resolve(load()).then((d) => setData(d && d.me ? d : null)).catch(() => {});
  }, [load]);
  // pulse changes when your status (or a colleague's) changes: Away takes you out of the queue right away, not after the next poll
  useEffect(() => { if (pulse) refresh(); }, [pulse]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); };
  }, [refresh]);

  const inQueue = !!data && ['online', 'focus'].includes(data.me.status);
  const since = useSince(inQueue ? data.me.since : null);
  useEffect(() => {
    document.documentElement.classList.toggle('clara-queue-on', inQueue);
    return () => document.documentElement.classList.remove('clara-queue-on');
  }, [inQueue]);
  if (!inQueue) return null;

  const { stats, tickets = [], colleagues = [], me } = data;
  const mine = tickets.filter((t) => t.assigned_to === me.id);
  const on = colleagues.filter((p) => p.connected && ['online', 'focus'].includes(p.status));
  const setCollapse = (v) => { setCollapsed(v); setList(false); try { localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0'); } catch { /* ignore */ } };
  const go = (path) => { setList(false); open(path, data.noxdock_url); };

  return createPortal(
    <div className={`fixed z-[96] top-3 [.clara-dev-on_&]:top-[68px] left-1/2 -translate-x-1/2 ${collapsed ? 'w-auto' : 'w-[calc(100vw-32px)] max-w-[880px]'}`} data-testid="support-queue-bar">
      <div className="rounded-full bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.16)] pl-2 pr-2 py-2 flex items-center gap-3">
        <button type="button" onClick={() => (collapsed ? setCollapse(false) : go('/'))}
          className="shrink-0 h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-[#004cb4]/10 text-[#004cb4] hover:bg-[#004cb4]/15">
          <KoodhMark className="w-3.5 h-3.5" />Koodh Support Queue
        </button>
        <span className="shrink-0 font-mono text-[13px] font-semibold text-zinc-800 tabular-nums" title={`${LABEL[me.status]} since`} data-testid="support-queue-bar-timer">{since}</span>
        <span className="shrink-0 h-8 px-3 rounded-full bg-zinc-100 text-zinc-700 text-xs font-medium inline-flex items-center gap-1.5" data-testid="support-queue-bar-status"
          title={me.takes?.length ? `You take ${me.takes.join(', ')}` : 'Nothing new comes to you'}>
          <span className={`w-1.5 h-1.5 rounded-full ${DOT[me.status]}`} />{LABEL[me.status]}
        </span>
        {!collapsed && (
          <>
            <button type="button" onClick={() => setList((v) => !v)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 ${stats.waiting ? 'bg-[#ffe4e6] text-[#be123c]' : 'bg-zinc-100 text-zinc-700'} hover:brightness-95`}
              data-testid="support-queue-bar-tickets">
              {stats.open} open{stats.waiting ? ` · ${stats.waiting} waiting` : ''}
              <Chevron up={list} />
            </button>
            {stats.mine > 0 && (
              <button type="button" onClick={() => go('/tickets')} className="shrink-0 h-8 px-3 rounded-full bg-[#004cb4]/10 text-[#004cb4] text-xs font-semibold inline-flex items-center" data-testid="support-queue-assigned">
                Ticket assigned · {stats.mine}
              </button>
            )}
            {stats.chats > 0 && (
              <button type="button" onClick={() => go('/')} className="shrink-0 h-8 px-3 rounded-full bg-[#7380b6] text-white text-xs font-semibold inline-flex items-center gap-1.5" data-testid="support-queue-chats">
                <span className="relative w-1.5 h-1.5 rounded-full bg-white"><span className="absolute inset-0 rounded-full bg-white clara-ping" /></span>
                {stats.chats} chat{stats.chats === 1 ? '' : 's'} waiting
              </button>
            )}
            {stats.calls > 0 && (
              <button type="button" onClick={() => go('/')} className="shrink-0 h-8 px-3 rounded-full bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5" data-testid="support-queue-calls">
                <span className="relative w-1.5 h-1.5 rounded-full bg-white"><span className="absolute inset-0 rounded-full bg-white clara-ping" /></span>
                {stats.calls} call{stats.calls === 1 ? '' : 's'} ringing
              </button>
            )}
            <div className="min-w-0 flex-1 hidden lg:flex items-center justify-end">
              {on.length > 0 ? (
                <div className="flex items-center -space-x-1.5" data-testid="support-queue-bar-colleagues">
                  {on.slice(0, 5).map((p) => <span key={p.id} title={`${p.name} · ${LABEL[p.status]}`} className="ring-2 ring-white rounded-full"><Avatar p={p} photos={photos} /></span>)}
                  {on.length > 5 && <span className="ml-2 text-[11px] text-zinc-400">+{on.length - 5}</span>}
                </div>
              ) : <span className="text-[11px] text-zinc-400 truncate">No colleagues on</span>}
            </div>
          </>
        )}
        {!collapsed && <span className="flex-1 lg:hidden" />}
        <button type="button" onClick={() => setCollapse(!collapsed)} className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:bg-zinc-100"
          aria-label={collapsed ? 'Expand' : 'Make smaller'} title={collapsed ? 'Expand' : 'Make smaller'}>
          {collapsed ? <Chevron /> : <Cross />}
        </button>
      </div>

      <AnimatePresence>
        {list && !collapsed && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
            className="mt-2 rounded-3xl bg-white clara-soft shadow-[0_18px_50px_rgba(16,24,40,0.18)] p-2 max-h-[60vh] overflow-y-auto" data-testid="support-queue-bar-list">
            {tickets.length ? (
              <ul>
                {tickets.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-zinc-50 cursor-pointer" onClick={() => go(`/tickets/${t.id}`)} data-testid={`queue-ticket-${t.id}`}>
                    <span className={`w-2 h-2 rounded-full shrink-0 ${t.unread_staff ? 'bg-[#f43f5e]' : 'bg-transparent'}`} title={t.unread_staff ? 'Waiting for a reply' : ''} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[13px] truncate ${t.unread_staff ? 'font-semibold text-zinc-900' : 'text-zinc-800'}`}>#{t.number} {t.subject}</span>
                      <span className="block text-[11px] text-zinc-400 truncate">{[t.platform_name, t.tenant_name, t.customer_name, `${ago(t.updated_at || t.created_at)} ago`].filter(Boolean).join(' · ')}</span>
                    </span>
                    {TICKET[t.status] && <span className={`shrink-0 h-5 px-2 rounded-full text-[10.5px] font-semibold inline-flex items-center ${TICKET[t.status][1]}`}>{TICKET[t.status][0]}</span>}
                    <span className="shrink-0 text-[11px] text-zinc-400 w-24 truncate text-right">{t.assigned_name || 'Nobody yet'}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-3 text-[13px] text-zinc-500">No open tickets.</p>}
            {colleagues.length > 0 && (
              <>
                <p className="px-3 pt-3 pb-1 text-[11px] font-semibold text-zinc-400 border-t border-zinc-100 mt-1">Colleagues</p>
                <ul className="px-3 pb-1 divide-y divide-zinc-100">
                  {colleagues.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <span className="relative"><Avatar p={p} size="w-8 h-8" photos={photos} /><span className={`absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${p.connected ? DOT[p.status] : 'bg-zinc-300'}`} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] text-zinc-900 truncate">{p.name}</span>
                        <span className="block text-[11px] text-zinc-400">{p.connected ? LABEL[p.status] : 'Offline'}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {mine.length > 0 && <p className="px-3 pt-2 pb-1 text-[11px] text-zinc-400">{mine.length} on your name — answer them in Noxdock.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
