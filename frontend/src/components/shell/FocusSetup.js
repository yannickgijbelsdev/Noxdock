import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

/*
 * Focus mode — the same dialog and breathing moment as Clara. Your status is kept in Noxdock and
 * follows you to Clara, Clara Campaigns, VDC and Noxdock, so starting focus here starts it everywhere.
 *   <FocusSetup open onClose status focus name channels onStart={(settings) => …} onStop={() => …} />
 * channels: [[id, label, hint]] that may still come through (in Noxdock: tickets, live chats, calls).
 */
const MEMORY = 'koodh-focus-last';

const DURATIONS = [
  { id: 30, label: '30 min' },
  { id: 60, label: '1 hour' },
  { id: 120, label: '2 hours' },
  { id: 0, label: 'Until I turn it off' },
];

function remembered() {
  try { return JSON.parse(localStorage.getItem(MEMORY) || 'null') || {}; } catch { return {}; }
}

function Toggle({ on, onClick, label, hint, testId }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-zinc-50 text-left" data-testid={testId}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-zinc-900">{label}</span>
        {hint && <span className="block text-[12px] text-zinc-500 truncate">{hint}</span>}
      </span>
      <span className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${on ? 'bg-violet-500' : 'bg-zinc-200'}`}>
        <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }} className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow ${on ? 'right-0.5' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

// One breath: four seconds in, four seconds out. Everything in the overlay follows it.
const BREATH = 8;
const breathe = { duration: BREATH, repeat: Infinity, ease: 'easeInOut' };

/** Big breathing figure used in the overlay. */
function Meditation() {
  return (
    <svg viewBox="0 0 200 200" className="w-56 h-56 sm:w-64 sm:h-64 overflow-visible" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <motion.circle key={i} cx="100" cy="112" r="60" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5"
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: [0.6, 1.6], opacity: [0.7, 0] }}
          transition={{ duration: 3.6, repeat: Infinity, delay: i * 1.2, ease: 'easeOut' }}
          style={{ transformOrigin: '100px 112px' }} />
      ))}
      <motion.circle cx="100" cy="112" r="58" fill="rgba(255,255,255,0.14)"
        animate={{ scale: [0.9, 1.12, 0.9] }} transition={breathe}
        style={{ transformOrigin: '100px 112px' }} />
      <motion.g
        animate={{ y: [0, -4, 0], scale: [1, 1.04, 1] }}
        transition={breathe}
        style={{ transformOrigin: '100px 150px' }}
        fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"
      >
        <circle cx="100" cy="62" r="13" fill="#ffffff" stroke="none" />
        <path d="M100 80 L100 118" />
        <path d="M100 90 Q78 100 66 122 Q82 128 94 124" />
        <path d="M100 90 Q122 100 134 122 Q118 128 106 124" />
        <path d="M54 142 Q74 124 100 134 Q126 124 146 142 Q124 152 100 146 Q76 152 54 142 Z" fill="rgba(255,255,255,0.9)" />
      </motion.g>
      {[[40, 70], [160, 64], [30, 130], [170, 128], [70, 30], [132, 34]].map(([x, y], i) => (
        <motion.circle key={`m${i}`} cx={x} cy={y} r={i % 2 ? 2.5 : 3.5} fill="#ffffff"
          animate={{ y: [0, -14, 0], opacity: [0.2, 0.9, 0.2] }}
          transition={{ duration: 3 + i * 0.4, repeat: Infinity, ease: 'easeInOut', delay: i * 0.3 }} />
      ))}
    </svg>
  );
}

/** Purple full-screen moment when focus starts. Click or wait to continue. */
function FocusOverlay({ show, onDone, until, name }) {
  const [inhale, setInhale] = useState(true);
  useEffect(() => {
    if (!show) return undefined;
    setInhale(true);
    const flip = setInterval(() => setInhale((v) => !v), (BREATH / 2) * 1000);
    return () => clearInterval(flip);
  }, [show]);
  useEffect(() => {
    if (!show) return undefined;
    const id = setTimeout(onDone, BREATH * 1000 + 600);
    const onKey = (e) => e.key === 'Escape' && onDone();
    window.addEventListener('keydown', onKey);
    return () => { clearTimeout(id); window.removeEventListener('keydown', onKey); };
  }, [show, onDone]);
  const hhmm = until ? new Date(until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null;
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-[2600] flex flex-col items-center justify-center text-center text-white cursor-pointer overflow-hidden"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.6 } }}
          onClick={onDone}
          data-testid="focus-overlay"
        >
          {/* The whole background breathes with the figure: it swells and brightens
              on the in-breath and settles back on the out-breath. */}
          <motion.div className="absolute -inset-[8%]"
            style={{ background: 'radial-gradient(120% 90% at 50% 40%, #8b5cf6 0%, #6d28d9 45%, #3b0764 100%)' }}
            initial={{ scale: 1.15 }} animate={{ scale: [1, 1.08, 1], filter: ['brightness(1)', 'brightness(1.18)', 'brightness(1)'] }}
            transition={breathe} />
          <motion.div className="absolute inset-0"
            style={{ background: 'radial-gradient(42% 42% at 50% 46%, rgba(221,214,254,0.55), transparent 72%)' }}
            animate={{ scale: [0.7, 1.25, 0.7], opacity: [0.35, 0.9, 0.35] }} transition={breathe} />
          <motion.div className="absolute inset-0 opacity-60"
            style={{ background: 'radial-gradient(40% 40% at 30% 70%, rgba(196,181,253,0.5), transparent 70%), radial-gradient(35% 35% at 75% 25%, rgba(244,114,182,0.35), transparent 70%)' }}
            animate={{ x: [0, 30, 0], y: [0, -20, 0], scale: [1, 1.1, 1] }} transition={breathe} />
          <motion.div className="relative" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.15, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
            <Meditation />
          </motion.div>
          <motion.p className="relative mt-4 font-display text-[34px] sm:text-[44px] font-semibold tracking-[-0.02em]"
            initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.45, duration: 0.6 }}>
            Keep focusing{name ? `, ${name}` : ''}
          </motion.p>
          <motion.p className="relative mt-2 text-[16px] text-white/75"
            initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.7, duration: 0.6 }}>
            Focus mode is on{hhmm ? ` until ${hhmm}` : ''}. Only what matters will reach you.
          </motion.p>
          <div className="relative mt-10 h-6">
            <AnimatePresence mode="wait">
              <motion.p key={inhale ? 'in' : 'out'} className="text-[15px] tracking-wide text-white/70"
                initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.8 }}>
                {inhale ? 'Breathe in…' : '…and breathe out'}
              </motion.p>
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Set up focus mode: how long and what still comes through. */
export default function FocusSetup({ open, onClose, status, focus, name = '', channels = [], onStart, onStop }) {
  const [intro, setIntro] = useState(false);
  const [introUntil, setIntroUntil] = useState(null);
  const endIntro = useCallback(() => setIntro(false), []);
  const [minutes, setMinutes] = useState(60);
  const [allow, setAllow] = useState([]);

  useEffect(() => {
    if (!open) return;
    const last = remembered();
    setMinutes(last.minutes ?? 60);
    const cur = status === 'focus' && focus ? channels.map(([k]) => k).filter((k) => focus[k]) : null;
    setAllow(cur || last.allow || []);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k) => setAllow((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]));
  const start = async () => {
    try { localStorage.setItem(MEMORY, JSON.stringify({ minutes, allow })); } catch { /* ignore */ }
    if (status !== 'focus') {
      setIntroUntil(minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null);
      setIntro(true);
    }
    onClose();
    await onStart({ focus_minutes: minutes || null, focus: Object.fromEntries(channels.map(([k]) => [k, allow.includes(k)])) });
  };
  const stop = async () => { await onStop(); onClose(); };

  return (
    <>
    <FocusOverlay show={intro} onDone={endIntro} until={introUntil} name={(name || '').split(' ')[0]} />
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[2100] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[3px]" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-label="Focus mode"
            initial={{ opacity: 0, y: 20, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className="relative w-full max-w-[520px] max-h-[88vh] overflow-hidden rounded-[30px] bg-white shadow-[0_32px_80px_-20px_rgba(15,23,42,0.4)] flex flex-col"
            data-testid="focus-setup"
          >
            <div className="relative shrink-0 px-7 pt-7 pb-5 overflow-hidden">
              <div className="absolute inset-0 clara-aurora opacity-70" style={{ '--c': '#8b5cf6' }} />
              <div className="relative">
                <h2 className="font-display text-[26px] leading-tight font-semibold tracking-[-0.02em] text-zinc-900">Focus mode</h2>
                <p className="text-[14px] text-zinc-600 mt-1">Stay with what you're doing. It's on in Clara, Clara Campaigns, VDC and Noxdock at once.</p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 pb-2 space-y-6">
              <section>
                <p className="px-2 mb-2 text-[12px] font-medium text-zinc-500">How long</p>
                <div className="flex flex-wrap gap-2 px-2">
                  {DURATIONS.map((d) => (
                    <button key={d.id} type="button" onClick={() => setMinutes(d.id)}
                      className={`h-9 px-4 rounded-full text-[13px] font-medium transition-colors ${minutes === d.id ? 'bg-violet-500 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
                      data-testid={`focus-duration-${d.id}`}>
                      {d.label}
                    </button>
                  ))}
                </div>
              </section>

              {channels.length > 0 && (
                <section>
                  <p className="px-2 mb-1 text-[12px] font-medium text-zinc-500">Koodh Support — still let through</p>
                  <div>
                    {channels.map(([k, label, hint]) => (
                      <Toggle key={k} on={allow.includes(k)} onClick={() => toggle(k)} label={label} hint={hint} testId={`focus-allow-${k}`} />
                    ))}
                  </div>
                </section>
              )}
            </div>

            <div className="shrink-0 flex items-center gap-2 px-6 py-4 border-t border-black/[0.05]">
              {status === 'focus' && (
                <button type="button" onClick={stop} className="h-11 px-4 rounded-full text-sm font-medium text-zinc-600 hover:bg-zinc-100" data-testid="focus-stop">Turn off focus</button>
              )}
              <span className="flex-1" />
              <button type="button" onClick={onClose} className="h-11 px-4 rounded-full text-sm font-medium text-zinc-600 hover:bg-zinc-100">Cancel</button>
              <button type="button" onClick={start} className="h-11 px-5 rounded-full text-sm font-medium bg-violet-500 hover:bg-violet-600 text-white shadow-[0_8px_20px_-8px_rgba(139,92,246,0.8)]" data-testid="focus-start">
                {status === 'focus' ? 'Update focus' : 'Start focus'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}
