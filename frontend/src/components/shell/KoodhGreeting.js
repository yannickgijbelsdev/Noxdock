import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { SkyIcon, SkyAmbience, FocusIcon, FocusAmbience } from './SkyScene';

/*
 * The dashboard greeting of every Koodh platform — sky by time of day (sun, stars, birds), and
 * "Keep focusing" with the focus bar while your status is Focus. Copied as-is into each app.
 */
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const greetingFor = (h) => (h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');

export default function KoodhGreeting({ name = '', kicker, focusing = false, focus, onChangeFocus, onFocusOff, actions = [], children, seconds = false, clock: showClock = true }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const firstName = (name || '').split(/[\s.@]/)[0].replace(/^./, (c) => c.toUpperCase());
  const clock = seconds ? `${hhmm(now)}:${pad(now.getSeconds())}` : hhmm(now);
  return (
    <motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
      className="relative flex flex-wrap items-end gap-5 px-1 pt-2" data-testid="dashboard-greeting">
      {focusing
        ? <FocusAmbience className="-inset-x-6 -top-6 -bottom-2" />
        : <SkyAmbience now={now} className="-inset-x-6 -top-6 -bottom-2" />}
      <div className="relative min-w-0">
        {kicker && <p className="text-[13px] font-medium text-zinc-500">{kicker}</p>}
        {focusing ? (
          <h1 className="mt-1 text-[34px] sm:text-[40px] leading-tight font-bold tracking-tight text-zinc-900" data-testid="focus-greeting">
            <FocusIcon />Keep focusing{firstName ? `, ${firstName}` : ''}
          </h1>
        ) : (
          <h1 className="mt-1 text-[34px] sm:text-[40px] leading-tight font-bold tracking-tight text-zinc-900">
            <SkyIcon now={now} />{greetingFor(now.getHours())}{firstName ? `, ${firstName}` : ''}
          </h1>
        )}
        {focusing && (
          <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="focus-bar">
            <span className="inline-flex items-center gap-1.5 h-7 px-3 rounded-full bg-violet-50 text-violet-700 text-[12px] font-medium">
              <span className="relative w-1.5 h-1.5 rounded-full bg-violet-500"><span className="absolute inset-0 rounded-full bg-violet-500 clara-ping" /></span>
              Focus mode{focus?.since ? ` since ${hhmm(new Date(focus.since))}` : ''}{focus?.until ? ` · until ${hhmm(new Date(focus.until))}` : ''}
            </span>
            {onChangeFocus && <button type="button" onClick={onChangeFocus} className="h-7 px-3 rounded-full text-[12px] font-medium text-zinc-600 hover:bg-zinc-100">Change</button>}
            {onFocusOff && <button type="button" onClick={onFocusOff} className="h-7 px-3 rounded-full text-[12px] font-medium bg-violet-500 hover:bg-violet-600 text-white" data-testid="focus-off">Turn off focus</button>}
          </div>
        )}
        {showClock && (
          <p className="mt-1 text-[15px] text-zinc-500" data-testid="dashboard-clock">
            {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} · {clock}
            {children}
          </p>
        )}
      </div>
      {actions.length > 0 && (
        <div className="relative ml-auto flex items-center gap-2">
          {actions.map((a) => (
            <button key={a.label} type="button" onClick={a.onClick}
              className={`h-11 px-4 rounded-full text-sm font-medium inline-flex items-center gap-2 transition-colors ${a.primary ? 'bg-[#7380b6] hover:bg-[#5f6ca3] text-white' : 'bg-white clara-soft text-zinc-700 hover:text-zinc-900'}`}
              data-testid={`dashboard-action-${a.label.toLowerCase().replace(/\s+/g, '-')}`}>
              {a.label}
            </button>
          ))}
        </div>
      )}
    </motion.header>
  );
}
