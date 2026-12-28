import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errText } from '../lib/api';
import { useNfcReader, useUsbReader } from '../lib/badgeReader';
import { clockTime, hm, DONE } from '../lib/clock';
import FixShift from '../components/FixShift';
import { Check, Coffee, Contactless, LogIn, LogOut, X } from '../lib/icons';

/*
 * The time clock itself, on a tablet or PC by the door: hold your badge against it to clock in or out.
 * It is opened once with the link from Noxdock (/kiosk#token); after that the device remembers its token.
 */
const KEY = 'noxdock-kiosk';
const ICON = { in: LogIn, out: LogOut, break_start: Coffee, break_end: LogIn, already: Check };

function takeToken() {
  const t = window.location.hash.slice(1);
  if (t) {
    localStorage.setItem(KEY, t);
    window.history.replaceState(null, '', '/kiosk');      // not left behind in the address bar
  }
  return t || localStorage.getItem(KEY) || '';
}

export default function KioskPage() {
  const [token] = useState(takeToken);
  const [dev, setDev] = useState(null);
  const [problem, setProblem] = useState('');
  const [now, setNow] = useState(new Date());
  const [pause, setPause] = useState(false);
  const [result, setResult] = useState(null);     // {ok, title, sub, ...} shown for a few seconds
  const [fix, setFix] = useState(null);           // forgot to clock out last time: first ask when they stopped
  const busy = useRef(false);
  const timer = useRef(null);
  const headers = { Authorization: `Kiosk ${token}` };

  const check = useCallback(() => api.get('/clock/kiosk', { headers }).then(({ data }) => { setDev(data); setProblem(''); })
    .catch((e) => setProblem(errText(e, 'No connection to Noxdock. Trying again…'))), [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.title = 'Noxdock | Time clock'; check(); const t = setInterval(check, 30000); return () => clearInterval(t); }, [check]);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!pause) return undefined; const t = setTimeout(() => setPause(false), 15000); return () => clearTimeout(t); }, [pause]);

  // keep the screen on (the browser lets go of it whenever the page was hidden)
  useEffect(() => {
    let lock;
    const on = async () => { if (document.visibilityState === 'visible') { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed: the tablet's own setting counts */ } } };
    on();
    document.addEventListener('visibilitychange', on);
    return () => { document.removeEventListener('visibilitychange', on); lock?.release?.(); };
  }, []);

  const show = (data) => {
    if (data.done === 'fix') { setResult(null); setFix(data); return; }
    setFix(null); setResult({ ok: true, ...data });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(null), 4000);
  };
  useEffect(() => { if (!fix) return undefined; const t = setTimeout(() => setFix(null), 120000); return () => clearTimeout(t); }, [fix]);
  const saveFix = async (body) => {
    try { const { data } = await api.post('/clock/kiosk/fix', { token: fix.fix.token, ...body }, { headers, timeout: 10000 }); show(data); }
    catch (e) {
      if (![409, 410].includes(e.response?.status)) throw e;          // a wrong time: stays on the screen
      setFix(null); setResult({ ok: false, title: errText(e) });
      clearTimeout(timer.current); timer.current = setTimeout(() => setResult(null), 4000);
    }
  };
  const scan = async (uid) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { data } = await api.post('/clock/kiosk/scan', { uid, take_break: pause }, { headers, timeout: 10000 });
      show(data);
    } catch (e) { setFix(null); setResult({ ok: false, title: errText(e, 'No connection: you are not registered. Try again.') }); }
    finally {
      busy.current = false;
      setPause(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setResult(null), 4000);
    }
  };
  const ready = !!dev && dev.on && !problem;
  useUsbReader(ready && dev.reader !== 'nfc', scan);
  const nfc = useNfcReader(ready && dev.reader !== 'usb', scan);
  const nfcOnly = dev?.reader === 'nfc';

  const Icon = result ? (result.ok ? ICON[result.done] : X) : Contactless;
  const [title, sub] = result?.ok ? DONE[result.done] : [];
  const tone = !result ? '' : !result.ok ? 'bg-red-500' : result.done === 'out' ? 'bg-zinc-900' : result.done === 'break_start' ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <div className="min-h-[100dvh] clara-canvas-bg flex flex-col select-none" data-testid="kiosk">
      <header className="flex items-center justify-between px-8 pt-7">
        <img src="/brand/noxdock.png" alt="Noxdock" className="h-6 w-auto object-contain nx-logo" draggable="false" />
        <span className="text-[15px] font-medium text-zinc-500">{dev?.name}</span>
      </header>
      <main className="flex-1 flex flex-col items-center justify-center text-center px-6 py-8 gap-8">
        <div>
          <p className="font-display text-[clamp(64px,15vw,150px)] leading-none font-bold tracking-[-0.03em] text-zinc-900 tabular-nums">{clockTime(now)}</p>
          <p className="mt-3 text-[18px] text-zinc-500">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Brussels' })}</p>
        </div>

        {fix ? (
          <div className="w-full max-w-[600px] rounded-[32px] px-8 py-8 bg-white clara-soft" data-testid="kiosk-fix">
            <FixShift key={fix.fix.id} fix={fix.fix} name={fix.name} big save={saveFix} />
            <button type="button" className="mt-4 h-11 px-5 text-[15px] text-zinc-500" onClick={() => setFix(null)}>Cancel, don't clock in</button>
          </div>
        ) : <>
        <div className={`w-full max-w-[560px] rounded-[32px] px-8 py-9 transition-colors duration-200 ${result ? `${tone} text-white` : 'bg-white clara-soft text-zinc-900'}`} aria-live="polite" data-testid="kiosk-card">
          <Icon className={`w-14 h-14 mx-auto ${result ? 'text-white' : 'text-[#7380b6]'}`} />
          {result ? (
            <>
              <p className="mt-4 text-[28px] leading-tight font-bold">{result.ok ? `${title}, ${result.name}` : result.title}</p>
              {result.ok && <p className="mt-2 text-[17px] opacity-90">{result.done === 'already' ? sub : `${clockTime(result.at)} · ${result.done === 'in' && !result.today ? sub : `${hm(result.today)} worked today`}`}</p>}
            </>
          ) : problem || (dev && !dev.on) ? (
            <p className="mt-4 text-[20px] font-semibold" data-testid="kiosk-problem">{problem || 'Clocking with a badge is switched off in Noxdock'}</p>
          ) : (
            <>
              <p className="mt-4 text-[26px] leading-tight font-bold">{pause ? 'Hold your badge to start your break' : 'Hold your badge against the reader'}</p>
              <p className="mt-2 text-[16px] text-zinc-500">{pause ? 'Tap again later to go back to work.' : 'The same badge clocks you in and out.'}</p>
              {ready && nfcOnly && nfc.state === 'none' && <p className="mt-4 text-[14px] text-red-600">This browser can't read NFC. Use Chrome on an Android tablet with NFC, or choose a USB reader in Noxdock.</p>}
              {nfc.error && <p className="mt-4 text-[14px] text-red-600">{nfc.error}</p>}
              {ready && dev.reader !== 'usb' && ['ask', 'error'].includes(nfc.state) && (
                <button type="button" onClick={nfc.start} className="mt-5 h-12 px-6 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-[16px] font-medium" data-testid="kiosk-nfc">Turn on this tablet's NFC</button>
              )}
            </>
          )}
        </div>

        <button type="button" onClick={(e) => { e.currentTarget.blur(); setPause(!pause); }} disabled={!ready || !!result} aria-pressed={pause} data-testid="kiosk-break"
          className={`h-14 px-8 rounded-full text-[17px] font-medium inline-flex items-center gap-2.5 disabled:opacity-40 ${pause ? 'bg-amber-500 text-white' : 'bg-white clara-soft text-zinc-700'}`}>
          <Coffee className="w-5 h-5" />{pause ? 'Cancel the break' : 'I’m taking a break'}
        </button>
        </>}
      </main>
    </div>
  );
}
