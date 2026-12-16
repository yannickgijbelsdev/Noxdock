/*
 * Your status, the same on every Koodh platform (Clara, Clara Campaigns, VDC, Noxdock).
 * Noxdock keeps it: change it anywhere and every other platform follows.
 * Copied as-is into each app — keep the copies the same.
 */

export const STATUS_OPTIONS = [
  { id: 'online', label: 'Online', hint: 'All notifications, right away', dot: 'bg-emerald-500' },
  { id: 'away', label: 'Away', hint: 'Bundled, with one notice', dot: 'bg-amber-500' },
  { id: 'focus', label: 'Focus', hint: 'Only what matters, and calls you allow', dot: 'bg-violet-500' },
  { id: 'dnd', label: 'Do not disturb', hint: 'Bundled, no notice or sound', dot: 'bg-[#f43f5e]' },
];

/** Automatic states shown on top of the chosen status. */
export const AUTO_STATES = {
  in_call: { label: 'In a call', dot: 'bg-yellow-400', chip: 'bg-yellow-50 text-yellow-800' },
  in_meeting: { label: 'In a meeting — do not disturb', dot: 'bg-[#f43f5e]', chip: 'nx-chip-dnd' },
  idle: { label: 'Signed in, not active', dot: 'bg-zinc-400', chip: 'bg-zinc-100 text-zinc-600' },
  offline: { label: 'Offline', dot: 'bg-zinc-300', chip: 'bg-zinc-100 text-zinc-500' },
};

export const IDLE_MINUTES = 10;

export const statusOf = (id) => STATUS_OPTIONS.find((s) => s.id === id) || STATUS_OPTIONS[0];

/** What others see: a call or inactivity goes over the chosen status. */
export function shownStatus(status, auto) {
  if (auto && AUTO_STATES[auto] && !(auto === 'idle' && status !== 'online')) return { id: auto, ...AUTO_STATES[auto] };
  return statusOf(status);
}

function CheckMark() {
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5 text-zinc-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

/** The status block at the top of the profile menu — the same markup as Clara's ProfileDock. */
export function StatusSection({ status, focus, auto, onPick, onFocus, note }) {
  const chosen = statusOf(status);
  const current = shownStatus(status, auto);
  return (
    <div className="px-1 pt-1 pb-1.5" data-testid="presence-menu">
      {current.id !== chosen.id && (
        <div className={`mb-1 flex items-center gap-2.5 px-2 py-1.5 rounded-xl ${current.chip}`} data-testid="presence-auto">
          <span className={`w-2.5 h-2.5 rounded-full ${current.dot} shrink-0`} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold truncate">{current.label}</span>
            <span className="block text-[11.5px] leading-snug opacity-90">{auto === 'in_call' ? 'Colleagues see you are busy' : auto === 'in_meeting' ? 'Your Outlook calendar says you are in a meeting. Chats and calls don\'t ring until it ends.' : 'Move the mouse or type to be active again'}</span>
          </span>
        </div>
      )}
      {STATUS_OPTIONS.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => (s.id === 'focus' ? onFocus() : onPick(s.id))}
          className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left hover:bg-zinc-100 ${status === s.id ? 'bg-zinc-50' : ''}`}
          data-testid={`presence-${s.id}`}
        >
          <span className={`w-2.5 h-2.5 rounded-full ${s.dot} shrink-0`} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-zinc-900">{s.label}</span>
            <span className="block text-[11px] text-zinc-400">
              {s.id === 'focus' && status === 'focus' && focus?.until
                ? `Until ${new Date(focus.until).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · tap to change`
                : s.hint}
            </span>
          </span>
          {status === s.id && <CheckMark />}
        </button>
      ))}
      {note && <p className="px-2 pt-1 text-[10.5px] text-zinc-400" data-testid="presence-note">{note}</p>}
    </div>
  );
}

/** Reports "not active" after IDLE_MINUTES without mouse or keyboard; calls onChange(true/false). */
export function watchIdle(onChange) {
  let idle = false;
  let timer = null;
  const arm = () => {
    clearTimeout(timer);
    if (idle) { idle = false; onChange(false); }
    timer = setTimeout(() => { idle = true; onChange(true); }, IDLE_MINUTES * 60000);
  };
  const events = ['mousemove', 'keydown', 'pointerdown', 'wheel', 'touchstart'];
  let last = 0;
  const onAct = () => { const n = Date.now(); if (n - last > 5000 || idle) { last = n; arm(); } };
  events.forEach((e) => window.addEventListener(e, onAct, { passive: true }));
  arm();
  return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, onAct)); };
}
