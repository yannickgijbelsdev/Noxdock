import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { Check, X } from '../lib/icons';

/*
 * Opening screen, like VDC's: Noxdock only opens on a device that is in KOODH NOXDOCK VPN *and* KOODH AUTH VPN.
 * Step 1 NOXDOCK VPN → step 2 AUTH VPN → step 3 the session. Each step stays up long enough to read;
 * a failed step says why and offers "Try again".
 */
function Step({ icon, title, detail, state }) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors ${state === 'active' ? 'bg-[#7380b6]/[0.07]' : ''}`}>
      <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 overflow-hidden">{icon}</span>
      <div className="min-w-0 flex-1 text-left">
        <p className={`text-[13.5px] font-medium ${state === 'waiting' ? 'text-zinc-400' : 'text-zinc-900'}`}>{title}</p>
        <p className="text-[12px] text-zinc-500 truncate">{detail}</p>
      </div>
      <span className="w-5 h-5 shrink-0 flex items-center justify-center">
        {state === 'active' && <span className="w-4 h-4 rounded-full border-2 border-[#7380b6]/25 border-t-[#7380b6] animate-spin" />}
        {state === 'done' && <span className="w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center nx-pop"><Check weight="bold" className="w-3 h-3" /></span>}
        {state === 'failed' && <span className="w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center"><X weight="bold" className="w-3 h-3" /></span>}
      </span>
    </div>
  );
}

const zt = <img src="/brand/zerotier.png" alt="ZeroTier" className="w-9 h-9 object-contain rounded-xl" />;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function VpnCheck({ children }) {
  const { staff, loading } = useAuth();
  const [s, setS] = useState({ access: 'active', auth: 'waiting', session: 'waiting', data: null, done: false });

  useEffect(() => {
    let gone = false;
    (async () => {
      const started = Date.now();
      let data = null;
      try { ({ data } = await api.get('/vpn-status', { timeout: 10000 })); }
      catch (e) { data = { ok: false, access: { ok: false }, also: [], reason: e.response?.data?.detail || 'Noxdock is only reachable over its VPNs' }; }
      await sleep(Math.max(0, 900 - (Date.now() - started)));
      if (gone) return;
      const accessOk = data.access?.ok === true;
      setS((x) => ({ ...x, data, access: accessOk ? 'done' : 'failed', auth: accessOk ? 'active' : 'waiting' }));
      if (!accessOk) return;
      await sleep(800);
      if (gone) return;
      const authOk = (data.also || []).every((a) => a.ok === true) && !data.reason;
      setS((x) => ({ ...x, auth: authOk ? 'done' : 'failed', session: authOk ? 'active' : 'waiting' }));
    })();
    return () => { gone = true; };
  }, []);

  // Step 3: the session, once both VPNs passed and the sign-in check is back.
  useEffect(() => {
    if (s.session !== 'active' || loading) return undefined;
    const t = setTimeout(() => setS((x) => ({ ...x, session: 'done' })), 700);
    return () => clearTimeout(t);
  }, [s.session, loading]);

  useEffect(() => {
    if (s.session !== 'done') return undefined;
    const t = setTimeout(() => setS((x) => ({ ...x, done: true })), 450);
    return () => clearTimeout(t);
  }, [s.session]);

  if (s.done) return children;

  const d = s.data || {};
  const authNet = (d.also || [])[0] || {};
  const failed = s.access === 'failed' || s.auth === 'failed';
  const single = d.enabled === false;                 // check switched off: only the gateway counts
  return (
    <div className="min-h-screen clara-canvas-bg flex items-center justify-center p-6" data-testid="vpn-check">
      <div className="bg-white rounded-[28px] shadow-[0_30px_80px_rgba(16,24,40,0.14)] px-7 py-8 w-[430px] max-w-full nx-card-in">
        <div className="flex flex-col items-center text-center">
          <div className="relative w-16 h-16 mb-4">
            <span className="absolute inset-0 rounded-full border-[3px] border-[#7380b6]/15" />
            <span className={`absolute inset-0 rounded-full border-[3px] border-transparent ${failed ? 'border-t-red-400' : 'border-t-[#7380b6]'} ${s.session === 'done' || failed ? '' : 'animate-spin'}`} />
            <span className="absolute inset-[10px] rounded-full bg-[#7380b6]/10 flex items-center justify-center">
              <img src="/brand/noxdock-mark.png" alt="" className="h-6 w-auto object-contain nx-logo" draggable="false" />
            </span>
          </div>
          <p className="text-[17px] font-semibold text-zinc-900 tracking-tight">
            {failed ? 'No access over the VPNs' : s.session === 'done' ? (staff ? `Welcome back${staff.name ? `, ${staff.name.split(' ')[0]}` : ''}` : 'Ready') : 'Opening Noxdock'}
          </p>
          <p className="mt-1 text-[13px] text-zinc-500">
            {failed ? (d.reason || 'Connect this device to both VPNs and try again.') : 'Noxdock checks both VPNs on this device.'}
          </p>
        </div>

        <div className="mt-5 space-y-1" data-testid="vpn-steps">
          <Step icon={zt}
            title={s.access === 'done' ? 'Connected via ZeroTier' : s.access === 'failed' ? 'Not in KOODH NOXDOCK VPN' : 'Checking KOODH NOXDOCK VPN'}
            detail={s.access === 'failed' ? 'Join network 3b19b3a7160c825a' : `KOODH NOXDOCK VPN${s.access === 'done' && d.ip ? ` · ${d.ip}` : ''}`}
            state={s.access} />
          {!single && (
            <Step icon={zt}
              title={s.auth === 'done' ? 'Also in KOODH AUTH VPN' : s.auth === 'failed' ? 'Not in KOODH AUTH VPN' : 'Checking KOODH AUTH VPN'}
              detail={s.auth === 'failed' ? 'Same device, network cf719fd540f3aeb4' : `KOODH AUTH VPN${s.auth === 'done' && authNet.ip ? ` · ${authNet.ip}` : ''}`}
              state={s.auth} />
          )}
          <Step icon={<img src="/brand/noxdock-mark.png" alt="" className="w-7 h-7 object-contain nx-logo" />}
            title={s.session === 'done' ? (staff ? 'Session verified' : 'Sign in to continue') : 'Checking your session'}
            detail={s.session === 'done' ? (staff ? 'Opening Noxdock…' : 'Opening the sign-in page…') : 'Secure sign-in'}
            state={s.session} />
        </div>

        {failed && (
          <button type="button" onClick={() => window.location.reload()}
            className="mt-5 w-full h-10 rounded-full bg-[#7380b6] hover:bg-[#5f6ca3] text-white text-sm font-medium" data-testid="vpn-retry">
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
