import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { primary, softBtn } from './bits';
import { useAuth } from '../contexts/AuthContext';
import { api, CLOCK_EVENT, errText } from '../lib/api';
import { DONE } from '../lib/clock';
import FixShift from './FixShift';
import { useLive } from '../lib/live';
import ClockPage from '../pages/ClockPage';
import { Clock, Loader2, LogIn, LogOut } from '../lib/icons';

/*
 * Nothing in Noxdock opens before you are clocked in; the server refuses it too (core.current_staff).
 * Clocking in with a badge or the tag on the wall opens it as well. Admins can still get to the time clock's own
 * pages, to correct hours or switch a way of clocking in back on.
 */
export default function ClockGate({ children }) {
  const { staff, logout } = useAuth();
  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);
  const running = useRef(false);
  const load = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try { const { data } = await api.get('/clock/me'); setMe(data); setError(''); if (data.state !== 'out') setManage(false); }
    catch (e) { setError(errText(e, 'No connection to Noxdock. Trying again…')); }
    finally { running.current = false; }
  }, []);
  const out = me?.state === 'out';
  useEffect(() => { load(); window.addEventListener(CLOCK_EVENT, load); return () => window.removeEventListener(CLOCK_EVENT, load); }, [load]);
  useEffect(() => { if (me && !out) return undefined; const t = setInterval(load, 4000); return () => clearInterval(t); }, [me, out, load]);   // a badge or the tag
  useLive(useCallback((m) => { if (m.t === 'clock.changed') load(); }, [load]));

  if (me && !out) return children;
  if (!me) return <div className="min-h-screen clara-canvas-bg flex flex-col items-center justify-center gap-3"><Loader2 className="w-5 h-5 animate-spin text-zinc-400" />{error && <p className="text-[13px] text-zinc-500">{error}</p>}</div>;

  const admin = ['owner', 'admin'].includes(staff?.role) || !!staff?.manager;
  const clockIn = async () => {
    setBusy(true);
    try { await api.post('/clock/me', { action: 'in' }); toast.success(DONE.in[0]); } catch (e) { toast.error(errText(e)); }
    await load(); setBusy(false);
  };
  const signOut = async () => { await logout(); navigate('/login'); };
  if (manage && admin) return (
    <main className="min-h-screen clara-canvas-bg" data-testid="clock-manage"><div className="max-w-[1400px] mx-auto px-6 py-8">
      <button type="button" className={`${softBtn} mb-6`} onClick={() => setManage(false)}>Back</button><ClockPage /></div></main>);
  const other = [me.ways.badge && 'your badge', me.ways.tag && 'your phone and the tag on the wall'].filter(Boolean).join(' or ');
  return (
    <div className="min-h-screen clara-canvas-bg flex items-center justify-center p-6">
      <div role="dialog" aria-modal="true" aria-label="Clock in first" className="bg-white rounded-[28px] shadow-[0_30px_80px_rgba(16,24,40,0.14)] px-7 py-8 w-[400px] max-w-full text-center" data-testid="clock-gate">
        <span className="w-14 h-14 mx-auto rounded-full bg-[#7380b6]/[0.12] text-[#5f6ca3] flex items-center justify-center"><Clock className="w-7 h-7" /></span>
        {me.fix ? <div className="mt-4"><FixShift key={me.fix.id} fix={me.fix} action={me.ways.web ? undefined : 'Save'} save={async (body) => {
          await api.post('/clock/me/fix', { id: me.fix.id, ...body });
          if (me.ways.web) await clockIn(); else await load();
        }} /></div> : <>
        <h1 className="mt-4 font-display text-[23px] font-semibold text-zinc-900">Clock in first, {staff?.name?.split(' ')[0]}</h1>
        <p className="mt-1.5 text-[13.5px] text-zinc-500">{me.ways.web ? 'Noxdock opens as soon as you are clocked in.' : `Noxdock opens as soon as you clock in with ${other}.`}</p>
        {me.ways.web && (
          <button type="button" onClick={clockIn} disabled={busy} autoFocus className={`${primary} !h-12 w-full justify-center text-[14.5px] mt-6`} data-testid="gate-clock-in">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <LogIn className="w-5 h-5" />}Clock in</button>)}
        </>}
        {error && <p className="mt-3 text-[12.5px] text-red-600">{error}</p>}
        <div className="mt-5 flex items-center justify-center gap-5 text-[13px] text-zinc-500">
          {admin && <button type="button" className="hover:text-zinc-900" onClick={() => setManage(true)} data-testid="gate-manage">Hours and settings</button>}
          <button type="button" className="inline-flex items-center gap-1.5 hover:text-zinc-900" onClick={signOut} data-testid="gate-sign-out"><LogOut className="w-4 h-4" />Sign out</button>
        </div>
      </div>
    </div>
  );
}
