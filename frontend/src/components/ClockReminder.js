import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { primary, softBtn } from './bits';
import { api, clockChanged, errText } from '../lib/api';
import { clockTime, DONE } from '../lib/clock';
import { useLive } from '../lib/live';
import { Clock, LogOut } from '../lib/icons';

/*
 * Still clocked in at the end of the day, or for many hours: a popup asks to clock out, and comes back every so often
 * (Time clock → NFC and settings). It never takes the keyboard or covers the page, so typing or a call just goes on.
 * "I'm still working" is remembered per entry and for all tabs of this browser.
 */
const KEY = 'noxdock-clock-snooze';
const snoozed = (id) => { const [e, until] = (localStorage.getItem(KEY) || '').split('|'); return e === id && Number(until) > Date.now(); };
const outWith = (ways) => [ways.badge && 'your badge', ways.tag && 'your phone and the tag on the wall'].filter(Boolean).join(' or ');

export default function ClockReminder() {
  const [me, setMe] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get('/clock/me').then(({ data }) => setMe(data)).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  useLive(useCallback((m) => { if (m.t === 'clock.changed') load(); }, [load]));
  if (!me?.entry || !me.remind.due || snoozed(me.entry.id)) return null;

  const later = () => { localStorage.setItem(KEY, `${me.entry.id}|${Date.now() + me.remind.every * 60000}`); setMe({ ...me }); };
  const clockOut = async () => {
    setBusy(true);
    try { await api.post('/clock/me', { action: 'out' }); toast.success(DONE.out[0]); clockChanged(); }
    catch (e) { toast.error(errText(e)); setBusy(false); load(); }
  };
  return (
    <div role="alertdialog" aria-labelledby="clock-reminder-title" data-testid="clock-reminder"
      className="fixed left-1/2 -translate-x-1/2 top-24 z-[95] w-[400px] max-w-[calc(100vw-32px)] rounded-[28px] bg-white clara-soft shadow-[0_30px_80px_rgba(15,23,42,0.28)] p-6 text-center">
      <span className="w-12 h-12 mx-auto rounded-full bg-amber-500/15 text-amber-700 flex items-center justify-center"><Clock className="w-6 h-6" /></span>
      <p id="clock-reminder-title" className="mt-3 font-display text-[20px] font-semibold text-zinc-900">{me.remind.due === 'end' ? 'Done for today?' : 'You have been in for a long time'}</p>
      <p className="mt-1 text-[13px] text-zinc-500">You are clocked in since {clockTime(me.entry.start)}. {me.ways.web ? 'Don’t forget to clock out.' : `Don’t forget to clock out with ${outWith(me.ways)}.`}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <button type="button" className={softBtn} onClick={later} data-testid="reminder-later">I’m still working</button>
        {me.ways.web && <button type="button" className={primary} disabled={busy} onClick={clockOut} data-testid="reminder-out"><LogOut className="w-4 h-4" />Clock out</button>}
      </div>
    </div>
  );
}

/* Signing out while still clocked in. Only signing out stays possible: someone may go on working elsewhere. */
export function SignOutDialog({ me, onClose, signOut }) {
  const [busy, setBusy] = useState(false);
  const both = async () => {
    setBusy(true);
    try { await api.post('/clock/me', { action: 'out' }); } catch (e) { toast.error(errText(e)); setBusy(false); return; }
    toast.success(DONE.out[0]);
    await signOut();
  };
  return (
    <Dialog open={!!me} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-sm rounded-[28px] p-7 text-center" data-testid="sign-out-dialog">
        <span className="w-12 h-12 mx-auto rounded-full bg-amber-500/15 text-amber-700 flex items-center justify-center"><Clock className="w-6 h-6" /></span>
        <DialogTitle className="font-display text-[20px]">You are still clocked in</DialogTitle>
        <DialogDescription className="text-[13px] text-zinc-500">
          Since {clockTime(me?.entry?.start)}. {me?.ways.web ? 'Is your work done? Then clock out as well.' : `Is your work done? Then clock out with ${me ? outWith(me.ways) : ''}.`}
        </DialogDescription>
        {me?.ways.web && <button type="button" className={`${primary} !h-11 w-full justify-center`} disabled={busy} onClick={both} data-testid="sign-out-both"><LogOut className="w-4 h-4" />Clock out and sign out</button>}
        <button type="button" className="text-[13px] text-zinc-500 hover:text-zinc-900" disabled={busy} onClick={signOut} data-testid="sign-out-only">Only sign out, I’m still working</button>
      </DialogContent>
    </Dialog>
  );
}
