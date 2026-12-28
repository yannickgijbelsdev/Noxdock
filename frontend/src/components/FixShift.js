import { useState } from 'react';
import { primary, field } from './bits';
import { errText } from '../lib/api';
import { clockTime, dayName } from '../lib/clock';
import { Loader2, LogIn } from '../lib/icons';

/*
 * Forgotten to clock out: when did you stop? Asked before the next clock-in, in Noxdock, after the tag on the wall and
 * on the time clock itself. There (big) it works with large buttons, because a tablet by the door has no keyboard.
 * save({end, break_end}) fills it in and clocks in.
 */
const shift = (hm, min) => { const [h, m] = hm.split(':').map(Number); const t = (h * 60 + m + min + 1440) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

function Time({ label, value, onChange, big, testid }) {
  if (!big) return <label className="block text-left"><span className="block text-[12px] font-medium text-zinc-500 mb-1 px-1">{label}</span><input type="time" className={`${field} !h-12 text-[16px]`} value={value} onChange={(e) => onChange(e.target.value)} required data-testid={testid} /></label>;
  const btn = 'h-14 min-w-[64px] px-3 rounded-2xl bg-zinc-100 active:bg-zinc-200 text-[17px] font-medium text-zinc-700';
  const step = (min, text, name) => <button type="button" className={btn} aria-label={name} onClick={() => onChange(shift(value, min))}>{text}</button>;
  return (
    <div role="group" aria-label={label}>
      <p className="text-[15px] text-zinc-500 mb-2">{label}</p>
      <div className="flex items-center justify-center gap-2 flex-wrap">
        {step(-60, '−1 h', 'One hour earlier')}{step(-5, '−5', 'Five minutes earlier')}
        <span className="w-[130px] text-[40px] font-bold tabular-nums text-zinc-900" data-testid={testid}>{value}</span>
        {step(5, '+5', 'Five minutes later')}{step(60, '+1 h', 'One hour later')}
      </div>
    </div>);
}

export default function FixShift({ fix, name, big, save, action = 'Save and clock in' }) {
  const [end, setEnd] = useState(fix.end);
  const [back, setBack] = useState(fix.break_end || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await save({ end, break_end: fix.break_start ? back : null }); }
    catch (err) { setError(errText(err, 'No connection. Try again.')); }
    setBusy(false);
  };
  return (
    <form onSubmit={submit} data-testid="fix-shift">
      <h1 className={`font-display font-semibold text-zinc-900 ${big ? 'text-[28px]' : 'text-[22px]'}`}>When did you stop{name ? `, ${name}` : ''}?</h1>
      <p className={`mt-1.5 text-zinc-500 ${big ? 'text-[16px]' : 'text-[13.5px]'}`}>You forgot to clock out on {dayName(fix.day)}. You clocked in at {clockTime(fix.start)}.</p>
      <div className="mt-5 space-y-4">
        {fix.break_start && <Time big={big} label={`Your break started at ${clockTime(fix.break_start)}. Back to work at`} value={back} onChange={setBack} testid="fix-break" />}
        <Time big={big} label="Stopped working at" value={end} onChange={setEnd} testid="fix-end" />
      </div>
      {error && <p role="alert" className={`mt-3 text-red-600 ${big ? 'text-[15px]' : 'text-[12.5px]'}`}>{error}</p>}
      <button type="submit" disabled={busy} className={`${primary} w-full justify-center mt-5 ${big ? '!h-16 text-[19px]' : '!h-12 text-[14.5px]'}`} data-testid="fix-save">
        {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <LogIn className="w-5 h-5" />}{action}</button>
    </form>
  );
}
