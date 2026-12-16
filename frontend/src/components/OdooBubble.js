import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api, ago } from '../lib/api';
import { useLive } from '../lib/live';
import { RefreshCw, Check, X } from '../lib/icons';

/*
 * While Odoo syncs: a bubble (like the order bubble) with Odoo's logo and a turning sync icon, right above your photo.
 * Click it to see what is being synced, step by step. It stays a few seconds after the sync with a check, then goes.
 */
const STAY_AFTER = 6000;

function StepIcon({ state }) {
  if (state === 'running') return <RefreshCw className="w-3.5 h-3.5 text-[#714B67] animate-spin" />;
  if (state === 'done') return <Check className="w-3.5 h-3.5 text-emerald-600" />;
  if (state === 'failed') return <X className="w-3.5 h-3.5 text-red-500" />;
  return <span className={`w-1.5 h-1.5 rounded-full ${state === 'skipped' ? 'bg-zinc-300' : 'bg-zinc-400'}`} />;
}

export default function OdooBubble() {
  const [p, setP] = useState(null);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const hideT = useRef(null);

  const take = useCallback((d) => {
    setP(d);
    clearTimeout(hideT.current);
    if (d.running || d.error) setShown(true);                 // a failed sync stays until you've looked at it
    else if (d.finished_at) hideT.current = setTimeout(() => setShown(false), STAY_AFTER);
  }, []);
  useEffect(() => {
    api.get('/odoo/sync-status').then(({ data }) => { if (data.running) take(data); else setP(data); }).catch(() => {});
    return () => clearTimeout(hideT.current);
  }, [take]);
  useLive(useCallback((m) => { if (m.t === 'odoo.sync') take(m); }, [take]));

  if (!p || (!shown && !open)) return null;
  const steps = p.steps || [];
  const done = steps.filter((s) => s.state === 'done' || s.state === 'failed' || s.state === 'skipped').length;
  const failed = steps.filter((s) => s.state === 'failed').length;
  const now = steps.find((s) => s.state === 'running');
  const title = p.running ? `Syncing Odoo${now ? ` — ${now.label.toLowerCase()}` : '…'}` : p.error ? 'Odoo sync failed' : 'Odoo is up to date';
  return (
    <div className="relative" data-testid="odoo-bubble">
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, x: 12, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 12, scale: 0.96 }}
            className="absolute right-[68px] bottom-0 w-[320px] rounded-[22px] bg-white clara-soft shadow-[0_24px_60px_rgba(15,23,42,0.18)] p-3" data-testid="odoo-bubble-panel">
            <div className="flex items-start gap-2 px-1 pb-2">
              <div className="flex-1 min-w-0">
                <p className="text-[13.5px] font-semibold text-zinc-900">{title}</p>
                <p className="text-[11.5px] text-zinc-400 truncate">{p.reason || 'Odoo sync'}{p.started_at ? ` · started ${ago(p.started_at)}` : ''}</p>
              </div>
              <button type="button" onClick={() => { setOpen(false); if (!p.running) setShown(false); }} className="text-zinc-400"><X className="w-4 h-4" /></button>
            </div>
            <div className="h-1 rounded-full bg-zinc-100 mx-1 mb-2 overflow-hidden">
              <div className={`h-full rounded-full transition-all duration-500 ${failed ? 'bg-amber-500' : 'bg-[#714B67]'}`} style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
            </div>
            <ul className="space-y-0.5 max-h-[340px] overflow-y-auto">
              {steps.map((s) => (
                <li key={s.key} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${s.state === 'running' ? 'bg-[#714B67]/[0.07]' : ''}`}>
                  <span className="w-4 flex justify-center"><StepIcon state={s.state} /></span>
                  <span className={`flex-1 min-w-0 text-[12.5px] ${s.state === 'waiting' || s.state === 'skipped' ? 'text-zinc-400' : 'text-zinc-800'}`}>{s.label}</span>
                  <span className={`text-[11px] truncate max-w-[130px] ${s.state === 'failed' ? 'text-red-500' : 'text-zinc-400'}`} title={s.result}>
                    {s.state === 'skipped' ? 'skipped' : s.result}</span>
                </li>
              ))}
            </ul>
            {p.error && <p className="text-[11.5px] text-red-500 px-2 pt-1">{p.error}</p>}
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button type="button" onClick={() => setOpen(!open)} title={title} data-testid="odoo-bubble-button"
        initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        className="relative w-14 h-14 rounded-full bg-white shadow-[0_14px_34px_rgba(15,23,42,0.25)] ring-1 ring-zinc-200/70 flex items-center justify-center hover:scale-105 transition-transform">
        <img src="/brand/odoo-mark.png" alt="Odoo" className="w-7 h-7 object-contain" draggable={false} />
        <span className={`absolute -top-1 -right-1 w-[22px] h-[22px] rounded-full ring-2 ring-white flex items-center justify-center text-white
          ${p.running ? 'bg-[#714B67]' : p.error || failed ? 'bg-amber-500' : 'bg-emerald-500'}`}>
          {p.running ? <RefreshCw className="w-3 h-3 animate-spin" /> : p.error ? <X className="w-3 h-3" /> : <Check className="w-3 h-3" />}
        </span>
      </motion.button>
    </div>
  );
}
