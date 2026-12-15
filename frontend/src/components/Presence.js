import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Switch } from './ui/switch';
import { api, errText } from '../lib/api';
import { send, useQueue } from '../lib/live';
import { useAuth } from '../contexts/AuthContext';
import FocusSetup from './shell/FocusSetup';
import { AUTO_STATES, STATUS_OPTIONS, StatusSection, shownStatus, watchIdle } from './shell/KoodhStatus';

/* Your status — the same as in Clara, kept by Noxdock and shown on every platform your account is linked to. */
export const PRESENCE = {
  ...Object.fromEntries(STATUS_OPTIONS.map((s) => [s.id, s])),
  ...Object.fromEntries(Object.entries(AUTO_STATES).map(([k, v]) => [k, { id: k, ...v }])),
};
export const CHANNELS = [
  ['tickets', 'New tickets', 'Tickets that are given to you'],
  ['chat', 'Live chats', 'Customers who start a chat'],
  ['calls', 'Calls', 'Customers who call from Clara, Campaigns or VDC'],
];

/** How someone in the team list shows: offline when Noxdock isn't open, then calls and inactivity over their status. */
export function teamStatus(s) {
  if (!s?.connected) return PRESENCE.offline;
  return shownStatus(s.presence?.status, s.auto);
}

export function usePresence() {
  const { staff, setStaff } = useAuth();
  const q = useQueue();
  const fromQueue = (q.staff || []).find((s) => s.id === staff?.id);
  // the queue snapshot is the freshest: a status set in Clara or VDC arrives there first
  useEffect(() => {
    if (fromQueue && JSON.stringify(fromQueue.presence) !== JSON.stringify(staff?.presence)) setStaff((s) => (s ? { ...s, presence: fromQueue.presence } : s));
  }, [fromQueue?.presence]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = staff?.presence || { status: 'online', tickets: true, chat: true, calls: true, focus: {} };
  const set = async (patch) => {
    try { const { data } = await api.put('/me/presence', patch); setStaff((s) => ({ ...s, presence: data.presence })); }
    catch (e) { toast.error(errText(e, 'Could not change your status')); }
  };
  return [p, set, fromQueue?.auto || null];
}

const FOCUS_EVENT = 'noxdock:focus-setup';
export const openFocus = () => window.dispatchEvent(new Event(FOCUS_EVENT));

/** Lives once in the layout: the focus dialog and the "not active" watcher. */
export function PresenceHost() {
  const { staff } = useAuth();
  const [p, set] = usePresence();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const o = () => setOpen(true);
    window.addEventListener(FOCUS_EVENT, o);
    return () => window.removeEventListener(FOCUS_EVENT, o);
  }, []);
  useEffect(() => watchIdle((idle) => send({ t: 'activity', idle })), []);
  return (
    <FocusSetup open={open} onClose={() => setOpen(false)} status={p.status} focus={{ ...(p.focus || {}) }} name={staff?.name}
      channels={CHANNELS} onStart={(s) => set({ status: 'focus', ...s })} onStop={() => set({ status: 'online' })} />
  );
}

/** Top of the profile menu: status (as in Clara) and what can reach you when you're online. */
export default function PresenceMenu({ closeMenu }) {
  const [p, set, auto] = usePresence();
  return (
    <>
      <StatusSection status={p.status} focus={p.focus} auto={auto} onPick={(id) => set({ status: id })}
        onFocus={() => { closeMenu?.(); setTimeout(openFocus, 80); }} note="Also in Clara, Clara Campaigns and VDC" />
      <div className="px-1 pb-1">
        <p className="px-2 pt-1 pb-0.5 text-[11px] font-medium text-zinc-400">When you're online, you take</p>
        {CHANNELS.map(([k, label]) => (
          <label key={k} className="flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-zinc-50 text-[13px] text-zinc-700 cursor-pointer">
            {label}
            <Switch checked={p[k] !== false} onCheckedChange={(v) => set({ [k]: v })} data-testid={`presence-ch-${k}`} />
          </label>
        ))}
      </div>
    </>
  );
}
